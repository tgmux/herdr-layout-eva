import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  claudeRate,
  codexRate,
  opencodeRate,
  catalogPath,
  catalogQuery,
  CATALOG_BASE_QUERY,
  CATALOG_BASE_FILTER,
  CATALOG_BASE_SCRIPT,
  rememberFound,
  lsofCwd,
  elapsedMs,
  countCompacts,
  formatSize,
  claudeVersion,
  isOlder,
  windowsReading,
} from "../mods/eva-agents/sync.js";

const line = (o) => JSON.stringify(o);
const assistant = (usage, extra = {}) => line({ type: "assistant", message: { model: "claude-opus-5-5", usage }, ...extra });

describe("claudeRate", () => {
  it("用最後一則主線 assistant 訊息算出剩餘比例", () => {
    const text = [
      assistant({ input_tokens: 10, cache_read_input_tokens: 0 }),
      assistant({ input_tokens: 100000, cache_read_input_tokens: 150000, cache_creation_input_tokens: 0 }),
    ].join("\n");
    expect(claudeRate(text, {})).toBeCloseTo(75);
  });

  it("略過 sidechain 與 synthetic 訊息", () => {
    const text = [
      assistant({ input_tokens: 500000 }),
      assistant({ input_tokens: 900000 }, { isSidechain: true }),
      line({ type: "assistant", message: { model: "<synthetic>", usage: { input_tokens: 999999 } } }),
    ].join("\n");
    expect(claudeRate(text, {})).toBeCloseTo(50);
  });

  it("尊重 settings 的 autoCompactWindow", () => {
    const text = assistant({ input_tokens: 100000 });
    expect(claudeRate(text, { autoCompactWindow: 200000 })).toBeCloseTo(50);
    expect(claudeRate(text, { modelSettings: { "claude-opus-5-5": { autoCompactWindow: 400000 } } })).toBeCloseTo(75);
  });

  it('autoCompactWindow 不是正數（例如 "auto"）時往下退回預設 window', () => {
    const text = assistant({ input_tokens: 250000 });
    expect(
      claudeRate(text, {
        modelSettings: { "claude-opus-5-5": { autoCompactWindow: "auto" } },
      }),
    ).toBeCloseTo(75);
    expect(
      claudeRate(text, {
        modelSettings: { "claude-opus-5-5": { autoCompactWindow: "auto" } },
        autoCompactWindow: 500000,
      }),
    ).toBeCloseTo(50);
    expect(claudeRate(text, { autoCompactWindow: null })).toBeCloseTo(75);
  });

  it("usage 缺欄位時回傳 null，不是 NaN", () => {
    expect(claudeRate(assistant({ output_tokens: 10 }), {})).toBeNull();
  });

  it("沒有可用資料或壞掉的行時回傳 null", () => {
    expect(claudeRate("not json\n{}", {})).toBeNull();
  });

  it("超過 window 時夾在 0", () => {
    expect(claudeRate(assistant({ input_tokens: 2000000 }), {})).toBe(0);
  });
});

describe("codexRate", () => {
  it("用最後一個 token_count 事件", () => {
    const ev = (used) => line({ payload: { type: "token_count", info: { last_token_usage: { input_tokens: used }, model_context_window: 200000 } } });
    expect(codexRate([ev(10000), ev(50000)].join("\n"))).toBeCloseTo(75);
  });
});


describe("opencodeRate", () => {
  it("用 input + cache 算已用 context", () => {
    const tokens = { input: 3, output: 53, reasoning: 0, cache: { write: 535, read: 262462 } };
    expect(opencodeRate(tokens, 1050000)).toBeCloseTo(75, 0);
  });

  it("沒有 tokens 或 window 時回傳 null", () => {
    expect(opencodeRate(null, 1050000)).toBeNull();
    expect(opencodeRate({ input: 10 }, null)).toBeNull();
  });
});

describe("catalogPath", () => {
  it("組出 models.dev catalog 的 json_extract 路徑", () => {
    expect(catalogPath("zai-coding-plan", "glm-5.3-flash")).toBe(
      '$."zai-coding-plan".models."glm-5.3-flash".limit.context',
    );
  });

  it("跳脫 id 裡的單引號，好放進 SQL 字串", () => {
    expect(catalogPath("it's", "mo'del")).toBe(
      "$.\"it''s\".models.\"mo''del\".limit.context",
    );
  });
});

describe("rememberFound", () => {
  it("查到才記住，查不到下一輪再查", async () => {
    const answers = [null, 200000];
    let calls = 0;
    const window = rememberFound(async () => answers[calls++]);
    expect(await window("p", "m")).toBe(null);
    expect(await window("p", "m")).toBe(200000);
    expect(await window("p", "m")).toBe(200000);
    expect(calls).toBe(2);
  });

  it("每個 provider/model 各記各的", async () => {
    const window = rememberFound(async (p, m) => `${p}:${m}`);
    expect(await window("a", "x")).toBe("a:x");
    expect(await window("b", "y")).toBe("b:y");
  });
});

describe("catalogQuery", () => {
  const catalog = (context) =>
    JSON.stringify({
      updatedAt: 1,
      body: JSON.stringify({
        "zai-coding-plan": { models: { "glm-5.3-flash": { limit: { context } } } },
      }),
    });
  const row = {
    v2: `insert into kv values ('models-dev:v2:catalog', '${catalog(200000)}', 1, 1);`,
    meta: `insert into kv values ('models-dev:v3:catalog:meta', '{"updatedAt":3,"etag":"x"}', 2, 3);`,
    v3: `insert into kv values ('models-dev:v3:catalog', '${catalog(1000000)}', 2, 2);`,
  };
  const run = (model, ...rows) =>
    execFileSync(
      "sqlite3",
      [
        ":memory:",
        `create table kv (key text primary key, value text not null,
          time_created integer not null, time_updated integer not null);`,
        ...rows,
        catalogQuery("zai-coding-plan", model),
      ],
      { encoding: "utf8" },
    ).trim();

  it("讀得到 opencode 2.4.1 的 models-dev:v3:catalog", () => {
    expect(run("glm-5.3-flash", row.meta, row.v3)).toBe("1000000");
  });

  it("舊版 opencode 的 models-dev:v2:catalog 一樣讀得到", () => {
    expect(run("glm-5.3-flash", row.v2)).toBe("200000");
  });

  it("兩個版本都快取時只回最新那一列；查不到的 model 回空", () => {
    expect(run("glm-5.3-flash", row.v2, row.meta, row.v3)).toBe("1000000");
    expect(run("no-such-model", row.v2, row.meta, row.v3)).toBe("");
  });
});

describe("lsofCwd", () => {
  it("從 lsof -Fn 的 n 行讀出工作資料夾", () => {
    expect(lsofCwd("p907167\nfcwd\nn/home/me/repo\n")).toBe("/home/me/repo");
    expect(lsofCwd("p1\nfcwd\nn/home/me/my (old) repo\n")).toBe("/home/me/my (old) repo");
  });

  it("Linux 上 Codex 的程序不可 dump，讀不到 cwd 時回 null，改用 Herdr 回報的資料夾", () => {
    expect(lsofCwd("p907171\nfcwd\nn/proc/907171/cwd (readlink: Permission denied)\n")).toBeNull();
    expect(lsofCwd("")).toBeNull();
  });
});

describe("CATALOG_BASE_SCRIPT", () => {
  const MODEL = "deepseek-v4.1-flash-free";
  const KV = `create table kv (key text primary key, value text not null,
    time_created integer not null, time_updated integer not null);`;
  // opencode 2.5: the providers array, gzipped and base64-encoded under `base`.
  const v5 = (context) =>
    JSON.stringify({
      updatedAt: 1,
      digest: "x",
      version: "2.5.0",
      base: gzipSync(
        JSON.stringify([
          { info: { id: "other" }, models: [{ id: MODEL, limit: { context: 1 } }] },
          { info: { id: "opencode" }, models: [{ id: MODEL, limit: { context } }] },
        ]),
      ).toString("base64"),
    });
  const db = (...rows) => {
    const file = join(mkdtempSync(join(tmpdir(), "eva-catalog-")), "opencode.db");
    execFileSync("sqlite3", [file, KV, ...rows]);
    return file;
  };
  const run = (file, model) =>
    execFileSync("sh", ["-c", CATALOG_BASE_SCRIPT, "sh", file, CATALOG_BASE_QUERY, "opencode", model, CATALOG_BASE_FILTER], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const row = (key, value) => `insert into kv values ('${key}', '${value}', 1, 1);`;

  it("讀得到 opencode 2.5 用 gzip 壓縮的 models-dev:v5:catalog，只看指定 provider", () => {
    expect(run(db(row("models-dev:v5:catalog", v5(200000))), MODEL)).toBe("200000");
  });

  it("v5 的 catalog 沒有 body，catalogQuery 讀不到，才輪到這裡", () => {
    const file = db(row("models-dev:v5:catalog", v5(200000)));
    expect(execFileSync("sqlite3", ["-readonly", file, catalogQuery("opencode", MODEL)], { encoding: "utf8" }).trim()).toBe("");
  });

  it("查不到的 model，或舊格式（沒有 base）的 catalog 都回空", () => {
    expect(run(db(row("models-dev:v5:catalog", v5(200000))), "no-such-model")).toBe("");
    expect(run(db(row("models-dev:v3:catalog", JSON.stringify({ updatedAt: 1, body: "{}" }))), MODEL)).toBe("");
  });
});

describe("elapsedMs", () => {
  it("解析 macOS ps 的 etime 格式", () => {
    expect(elapsedMs("00:27")).toBe(27000);
    expect(elapsedMs("01:02:03")).toBe(3723000);
    expect(elapsedMs("2-01:00:00")).toBe((2 * 86400 + 3600) * 1000);
    expect(elapsedMs("  05:00\n")).toBe(300000);
  });
});

describe("countCompacts", () => {
  it("只算真正的 compact_boundary 系統訊息", () => {
    const text = [
      line({
        type: "system",
        subtype: "compact_boundary",
        compactMetadata: { trigger: "auto", preTokens: 414391 },
      }),
      line({
        type: "user",
        message: { content: 'grep "subtype":"compact_boundary"' },
      }),
      line({
        type: "system",
        subtype: "compact_boundary",
        compactMetadata: { trigger: "manual" },
      }),
      '{"type":"system","subtype":"compact_bou', // a line cut by the scan window
    ].join("\n");
    expect(countCompacts(text)).toBe(2);
  });

  it("沒有就是 0", () => {
    expect(countCompacts("")).toBe(0);
  });
});

describe("formatSize", () => {
  it("用 K / M / G 縮寫檔案大小", () => {
    expect(formatSize(980 * 1024)).toBe("980K");
    expect(formatSize(46979688)).toBe("45M");
    expect(formatSize(489 * 1024 ** 2)).toBe("489M");
    expect(formatSize(4.7 * 1024 ** 3)).toBe("4.7G");
  });
});

describe("claudeVersion", () => {
  it("從 claude --version 的輸出取出版本號", () => {
    expect(claudeVersion("2.1.323 (Claude Code)\n")).toBe("2.1.323");
  });

  it("沒有版本號就回 null", () => {
    expect(claudeVersion("")).toBeNull();
    expect(claudeVersion("command not found: claude")).toBeNull();
  });
});

describe("isOlder", () => {
  it("逐段用數字比，不是字串比", () => {
    expect(isOlder("2.1.99", "2.1.323")).toBe(true);
    expect(isOlder("2.1.323", "2.1.99")).toBe(false);
    expect(isOlder("1.9.0", "2.0.0")).toBe(true);
  });

  it("同版不算舊", () => {
    expect(isOlder("2.1.323", "2.1.323")).toBe(false);
  });

  it("任一邊不知道就不算舊", () => {
    expect(isOlder("2.1.1", null)).toBe(false);
    expect(isOlder(undefined, "2.1.1")).toBe(false);
  });
});

// Windows: win.ps1 returns the raw lines for one agent; windowsReading parses them.
describe("windowsReading", () => {
  const compact = line({ type: "system", subtype: "compact_boundary" });
  const claude = (extra = {}) => ({
    kind: "claude",
    usage: assistant({ input_tokens: 250000 }),
    settings: "{}",
    size: 5000,
    from: 0,
    compacts: "",
    ...extra,
  });
  const count = (extra, seen) => windowsReading(claude(extra), seen).counts.compacts;

  it("Codex 只回剩餘比例，沒有壓縮與大小", () => {
    const usage = line({ payload: { type: "token_count", info: { last_token_usage: { input_tokens: 50000 }, model_context_window: 200000 } } });
    const r = windowsReading({ kind: "codex", usage }, undefined);
    expect(r.rate).toBeCloseTo(75);
    expect(r.counts).toBeNull();
  });

  it("Claude 第一次掃描：算出剩餘比例、壓縮次數與記錄大小", () => {
    const r = windowsReading(claude({ compacts: [compact, compact].join("\n") }), undefined);
    expect(r.rate).toBeCloseTo(75);
    expect(r.counts).toEqual({ compacts: 2, bytes: 5000 });
  });

  it("之後只掃新增的位元組：加上上次次數；沒新增就沿用；從頭重掃（from 為 0）就重算", () => {
    expect(count({ from: 4000, compacts: compact }, { size: 4000, compacts: 3 })).toBe(4);
    expect(count({ from: 5000, compacts: null }, { size: 5000, compacts: 3 })).toBe(3);
    expect(count({ from: 0, compacts: compact }, { size: 9000, compacts: 3 })).toBe(1);
  });

  it("超大檔案跳過掃描（from 為 0 又沒有結果）時不顯示次數，之後也維持不顯示，不沿用舊值", () => {
    expect(count({ from: 0, compacts: null }, undefined)).toBeNull();
    expect(count({ from: 0, compacts: null }, { size: 9000, compacts: 3 })).toBeNull();
    expect(count({ from: 5000, compacts: compact }, { size: 5000, compacts: null })).toBeNull();
  });

  it("settings 空字串當作沒有設定；有 autoCompactWindow 時照它算", () => {
    expect(windowsReading(claude({ settings: "" }), undefined).rate).toBeCloseTo(75);
    expect(windowsReading(claude({ settings: JSON.stringify({ autoCompactWindow: 500000 }) }), undefined).rate).toBeCloseTo(50);
  });
});

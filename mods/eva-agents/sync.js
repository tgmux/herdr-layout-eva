// SYNC RATE: the percent of an agent's context window still free, read from
// its own session files every 15 s. Local Claude Code, Codex and OpenCode; any
// other agent (or one it can't read) has no rate (null).
// Adapted from FunnyQ/herdr-layout-p5's sp-context.js.
//
// Reads: ~/.claude/sessions/<pid>.json, the session's jsonl (its last few MB,
// plus a compaction count over bytes appended since the last poll), ~/.claude/settings.json; for Codex, ~/.codex/state_*.sqlite and its
// rollout file; for OpenCode, ~/.local/share/opencode/opencode.db (read-only)
// and ~/.cache/opencode/models.json. Runs pgrep, ps, lsof, sqlite3, grep, jq,
// and `claude --version` (every 10 min) to flag Claude Code sessions older than
// the installed CLI.
// Nothing leaves the machine.
//
// Windows: one PowerShell run of win.ps1 per poll does the same reads (Claude Code and Codex;
// Codex via its rollout files, no sqlite3; OpenCode isn't read) and hands back the raw lines,
// which the parsers below turn into a rate. Windows pids, so a fish.exe that nests more fish.exe
// still leads to its agent.

import { terminals, exec, home, readTextFile, window, appHome } from "herdr";
import { remember } from "./history.js";

const POLL = 15000;
// A PowerShell run costs 1-2 s.
const WINDOWS_POLL = 20000;
const WINDOWS_READERS = new Set(["claude", "codex"]);
const isWindows = () => window()?.platform === "windows";
// A file's size in bytes: GNU stat (Linux) takes -c %s, BSD stat (macOS) -f %z.
const statSize = (file) => (window()?.platform === "linux" ? ["-c", "%s", file] : ["-f", "%z", file]);
const CLAUDE_WINDOW = 1000000;
const rates = new Map();
const stats = new Map();
const versions = new Map();
const histories = new Map();

const rows = (text) =>
  text.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });

const left = (used, window) =>
  Math.max(0, Math.min(100, 100 - (used / window) * 100));

export function claudeRate(text, settings) {
  const last = rows(text)
    .filter(
      (r) =>
        r.type === "assistant" &&
        r.message?.usage &&
        r.message.model !== "<synthetic>" &&
        !r.isSidechain,
    )
    .at(-1);
  if (!last) return null;
  const { model, usage } = last.message;
  const used =
    usage.input_tokens +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0);
  // autoCompactWindow can be "auto" or null: only a positive number overrides.
  const window =
    [
      settings?.modelSettings?.[model]?.autoCompactWindow,
      settings?.autoCompactWindow,
    ].find((w) => typeof w === "number" && w > 0) ?? CLAUDE_WINDOW;
  const rate = left(used, window);
  return Number.isFinite(rate) ? rate : null;
}

export function codexRate(text) {
  const info = rows(text)
    .filter((r) => r.payload?.type === "token_count" && r.payload.info)
    .at(-1)?.payload.info;
  if (!info) return null;
  return left(info.last_token_usage.input_tokens, info.model_context_window);
}

export function opencodeRate(tokens, window) {
  if (!tokens || !window) return null;
  const used =
    (tokens.input ?? 0) +
    (tokens.cache?.read ?? 0) +
    (tokens.cache?.write ?? 0);
  return left(used, window);
}

// Each compaction writes one system line; tool output that merely mentions the
// subtype is escaped inside a string, and a line cut by a scan window doesn't parse.
export const countCompacts = (text) =>
  rows(text).filter(
    (r) => r.type === "system" && r.subtype === "compact_boundary",
  ).length;

export function formatSize(bytes) {
  const k = bytes / 1024;
  if (k < 1000) return `${Math.round(k)}K`;
  if (k < 1024 * 1000) return `${Math.round(k / 1024)}M`;
  return `${(k / 1024 / 1024).toFixed(1)}G`;
}

export const claudeVersion = (text) =>
  text.match(/\d+\.\d+\.\d+/)?.[0] ?? null;

// Numeric per segment; an unknown side is never older.
export function isOlder(running, installed) {
  if (!running || !installed) return false;
  const a = running.split(".").map(Number);
  const b = installed.split(".").map(Number);
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] < b[i];
}

// macOS `ps -o etime`: [[dd-]hh:]mm:ss.
export function elapsedMs(etime) {
  const [days, clock] = etime.trim().includes("-")
    ? etime.trim().split("-")
    : ["0", etime.trim()];
  const parts = clock.split(":").map(Number);
  while (parts.length < 3) parts.unshift(0);
  const [h, m, sec] = parts;
  return (((Number(days) * 24 + h) * 60 + m) * 60 + sec) * 1000;
}

const sh = async (command, args, options) =>
  (await exec(command, args, options)).stdout.trim();
// Transcripts reach gigabytes: grep only their last few MB, wider only when that
// window holds nothing usable (a huge tool result or image after the last turn).
const WINDOWS = [4e6, 64e6, 0];
async function lastMatching(file, needle, parse) {
  for (const bytes of WINDOWS) {
    const source = bytes
      ? `tail -c ${bytes} "$2" | grep -F -- "$1"`
      : 'grep -F -- "$1" "$2"';
    const value = parse(
      await sh("sh", [
        "-c",
        `${source} | tail -n 20`,
        "sh",
        needle,
        file,
      ]),
    );
    if (value != null) return value;
  }
  return null;
}

// Compactions and transcript size, scanning only the bytes appended since the last
// poll. The file only grows; a smaller size means a new file, so scan it whole.
// The whole-file scan is a plain grep (BSD `head -c` is ~5x slower) with exec's
// longest timeout: a 4.6 GB transcript takes about 40 s. If even that fails, the
// file shows no count rather than rescanning every poll.
const COMPACT = '"subtype":"compact_boundary"';
const FIRST_SCAN = 600000;
const scans = new Map();
export async function transcript(file) {
  const size = Number(await sh("stat", statSize(file)));
  if (!size) return null;
  const seen = scans.get(file);
  if (seen?.compacts === null) return { compacts: null, bytes: size };
  if (seen?.size === size) return { compacts: seen.compacts, bytes: size };
  const from = seen && size > seen.size ? seen.size : 0;
  try {
    const text = from
      ? await sh("sh", [
          "-c",
          'tail -c +"$1" "$2" | head -c "$3" | grep -F -- "$4" || true',
          "sh",
          String(from + 1),
          file,
          String(size - from),
          COMPACT,
        ])
      : await sh("sh", ["-c", 'grep -F -- "$1" "$2" || true', "sh", COMPACT, file], {
          timeout: FIRST_SCAN,
        });
    const compacts = (from ? seen.compacts : 0) + countCompacts(text);
    scans.set(file, { size, compacts });
    return { compacts, bytes: size };
  } catch {
    if (from) return { compacts: seen.compacts, bytes: size };
    scans.set(file, { size, compacts: null });
    return { compacts: null, bytes: size };
  }
}

// Herdr starts agents inside an interactive shell (sometimes a login shell
// around it), so the agent can be a few levels below the terminal's pid.
const children = async (pid) =>
  (await sh("pgrep", ["-P", String(pid)])).split("\n").filter(Boolean);
async function descendants(pid, depth = 4) {
  const kids = await children(pid);
  if (depth <= 1) return kids;
  return [
    ...kids,
    ...(await Promise.all(kids.map((k) => descendants(k, depth - 1)))).flat(),
  ];
}

async function claude(pid, address) {
  const session = JSON.parse(
    (await readTextFile(`${home()}/.claude/sessions/${pid}.json`)) ?? "null",
  );
  if (!session) return null;
  session.version ? versions.set(address, session.version) : versions.delete(address);
  const folder = session.cwd.replace(/[^A-Za-z0-9]/g, "-");
  const file = `${home()}/.claude/projects/${folder}/${session.sessionId}.jsonl`;
  const settings = JSON.parse(
    (await readTextFile(`${home()}/.claude/settings.json`)) ?? "{}",
  );
  const counts = await transcript(file).catch(() => null);
  counts ? stats.set(address, counts) : stats.delete(address);
  return lastMatching(file, '"usage"', (text) => claudeRate(text, settings));
}

// The agent's working folder, from lsof's `-Fn` output. On Linux Codex makes its process
// non-dumpable, so not even its own user may read /proc/<pid>/cwd: lsof then prints
// "/proc/<pid>/cwd (readlink: Permission denied)" where the path would be. Such a line is no
// folder (null), and the caller falls back to the one Herdr reports for the terminal.
export const lsofCwd = (text) => {
  const name = text.split("\n").find((l) => l.startsWith("n"))?.slice(1);
  return name?.startsWith("/") && !/ \([a-z]+: [^)]*\)$/.test(name) ? name : null;
};
const cwdOf = async (pid, folder) =>
  lsofCwd(await sh("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]).catch(() => "")) ?? folder ?? null;

// Codex sessions are written by a shared app-server, not the codex process: find the
// thread by its resume id, else the newest interactive thread in the agent's folder.
async function codex(pid, _address, folder) {
  const argv = await sh("ps", ["-o", "command=", "-p", pid]);
  if (!/\bcodex\b/.test(argv)) return null; // a shell between the terminal and codex
  const id = argv.match(/\bresume\s+([0-9a-f-]{36})\b/)?.[1];
  const cwd = id ? null : await cwdOf(pid, folder);
  if (!id && !cwd) return null;
  const where = id
    ? `id = '${id}'`
    : `cwd = '${cwd.replaceAll("'", "''")}' and source in ('cli', 'vscode')`;
  const file = await sh("sh", [
    "-c",
    'sqlite3 "$(ls "$HOME"/.codex/state_*.sqlite | tail -n 1)" "$1"',
    "sh",
    `select rollout_path from threads where ${where} order by updated_at_ms desc limit 1`,
  ]);
  if (!file) return null;
  return lastMatching(file, '"token_count"', codexRate);
}

// OpenCode keeps everything in one sqlite file. The agent's session is the newest
// top-level one in its folder touched since the process started (a fresh start
// has none until the first message). The window comes from its models cache.
// v1 writes `session` + `message`; v2 writes `session_v2` + `session_message`.
const OPENCODE_QUERIES = {
  v2: (
    dir,
    since,
  ) => `select json_extract(m.data, '$.model.providerID') as provider, json_extract(m.data, '$.model.id') as model,
      json_extract(m.data, '$.tokens') as tokens, m.time_created as at
    from session_message m join session_v2 s on s.id = m.session_id
    where s.directory = ${dir} and s.parent_id is null and s.time_updated >= ${since}
      and m.type = 'assistant' and json_extract(m.data, '$.tokens.input') is not null
    order by m.time_created desc limit 1`,
  v1: (
    dir,
    since,
  ) => `select json_extract(m.data, '$.providerID') as provider, json_extract(m.data, '$.modelID') as model,
      json_extract(m.data, '$.tokens') as tokens, m.time_created as at
    from message m join session s on s.id = m.session_id
    where s.directory = ${dir} and s.parent_id is null and s.time_updated >= ${since}
      and json_extract(m.data, '$.role') = 'assistant' and json_extract(m.data, '$.tokens.input') is not null
    order by m.time_created desc limit 1`,
};

// Model context windows: the models cache file, then the catalog OpenCode keeps
// in its db (kv, a models-dev:v<N>:catalog key) now that the cache file no
// longer exists. The catalog row is ~12 MB, so a found window is remembered per
// model; a miss (db locked, catalog not written yet) is retried on the next poll.
// The path goes inside a single-quoted SQL literal, hence the doubled quotes.
const sqlQuote = (s) => s.replaceAll("'", "''");
export const catalogPath = (provider, model) =>
  `$."${sqlQuote(provider)}".models."${sqlQuote(model)}".limit.context`;

// OpenCode numbers the key (v2, v3, ...) and drops rows cached under older
// names, so read whichever is there. The key is a glob, so name a single row:
// the highest version, in case two are cached. A :meta sibling never matches.
export const catalogQuery = (provider, model) =>
  `select json_extract(json_extract(value, '$.body'), '${catalogPath(provider, model)}')
    from kv where key glob 'models-dev:v*:catalog' order by key desc limit 1`;

// OpenCode 2.5 (models-dev:v5:catalog) keeps the catalog gzipped instead:
// {updatedAt, digest, version, base}, where base is base64 of a gzipped JSON array of
// providers, [{info: {id}, models: [{id, limit: {context}}]}]. sqlite can't gunzip, so a
// pipeline decodes it: $1 db, $2 CATALOG_BASE_QUERY, $3 provider, $4 model, $5 the jq filter.
export const CATALOG_BASE_QUERY = `select json_extract(value, '$.base')
    from kv where key glob 'models-dev:v*:catalog' order by key desc limit 1`;
export const CATALOG_BASE_FILTER =
  "first(.[] | select(.info.id == $p) | .models[] | select(.id == $m) | .limit.context) // empty";
export const CATALOG_BASE_SCRIPT =
  'sqlite3 -readonly "$1" "$2" | base64 --decode | gunzip | jq -r --arg p "$3" --arg m "$4" "$5"';

export const rememberFound = (lookup) => {
  const found = new Map();
  return async (...args) => {
    const key = args.join("/");
    if (found.has(key)) return found.get(key);
    const value = await lookup(...args);
    if (value) found.set(key, value);
    return value;
  };
};

const opencodeWindow = rememberFound(
  async (provider, model) =>
    Number(
      await sh("jq", [
        "-r",
        "--arg",
        "p",
        provider,
        "--arg",
        "m",
        model,
        ".[$p].models[$m].limit.context // empty",
        `${home()}/.cache/opencode/models.json`,
      ]).catch(() => ""),
    ) ||
    Number(
      await sh("sqlite3", [
        "-readonly",
        `${home()}/.local/share/opencode/opencode.db`,
        catalogQuery(provider, model),
      ]).catch(() => ""),
    ) ||
    Number(
      await sh("sh", [
        "-c",
        CATALOG_BASE_SCRIPT,
        "sh",
        `${home()}/.local/share/opencode/opencode.db`,
        CATALOG_BASE_QUERY,
        provider,
        model,
        CATALOG_BASE_FILTER,
      ]).catch(() => ""),
    ) ||
    null,
);

async function opencode(pid, _address, folder) {
  const argv = await sh("ps", ["-o", "command=", "-p", pid]);
  if (!/\bopencode\b/.test(argv) || /\bserve\b/.test(argv)) return null;
  const cwd = await cwdOf(pid, folder);
  if (!cwd) return null;
  const started = Math.floor(
    Date.now() - elapsedMs(await sh("ps", ["-o", "etime=", "-p", pid])),
  );
  const dir = `'${cwd.replaceAll("'", "''")}'`;
  const db = `${home()}/.local/share/opencode/opencode.db`;
  // Each query alone: a missing table (older or newer OpenCode) only empties its own result.
  const found = await Promise.all(
    Object.values(OPENCODE_QUERIES).map(async (query) => {
      const out = await sh("sqlite3", [
        "-readonly",
        "-json",
        db,
        query(dir, started),
      ]);
      try {
        return out ? JSON.parse(out)[0] : null;
      } catch {
        return null;
      }
    }),
  );
  const row = found.filter(Boolean).sort((a, b) => b.at - a.at)[0];
  if (!row) return null;
  return opencodeRate(JSON.parse(row.tokens), await opencodeWindow(row.provider, row.model));
}

// A login shell, so PATH finds claude however it was installed. On Windows claude is usually a
// .cmd shim, which only cmd can start.
const INSTALLED_EVERY = 600000;
let installed = { version: null, at: -Infinity };
async function installedClaude() {
  if (Date.now() - installed.at < INSTALLED_EVERY) return;
  installed.at = Date.now();
  installed.version = claudeVersion(
    await (isWindows() ? sh("cmd", ["/c", "claude", "--version"]) : sh("sh", ["-lc", "claude --version"])).catch(() => ""),
  );
}

const READERS = { claude, codex, opencode };

// A failed read clears the rate but keeps the history: the strip shows the last known line.
const record = (address, rate) => {
  if (rate == null) rates.delete(address);
  else {
    rates.set(address, rate);
    histories.set(address, remember(histories.get(address) ?? [], rate, Date.now()));
  }
};

/** The agent's sync rate (0–100), or null when unknown. */
export const syncRate = (address) => rates.get(address) ?? null;

/** Change points [at, rate] of the agent's sync rate over the last SPAN, or []. */
export const syncHistory = (address) => histories.get(address) ?? [];

/** A Claude Code agent's compaction count and transcript bytes, or null. */
export const transcriptStats = (address) => stats.get(address) ?? null;

/** A Claude Code agent's version, and whether the installed CLI is newer; or null. */
export function agentVersion(address) {
  const version = versions.get(address);
  return version
    ? { version, stale: isOlder(version, installed.version) }
    : null;
}

// What win.ps1 returned for one agent -> its rate, and for Claude Code its transcript stats.
// `from` is where the PowerShell scan started counting compactions and `compacts` the lines it
// found. No lines (null) with `from` past 0 means nothing was appended since the last poll, so
// the count stands; with `from` at 0 the file was too big to scan, so there is no count.
export function windowsReading(r, seen) {
  if (r.kind === "codex") return { rate: codexRate(r.usage ?? ""), counts: null };
  let compacts;
  if (seen?.compacts === null) compacts = null; // too big once: no count
  else if (r.compacts == null) compacts = r.from ? seen.compacts : null;
  else compacts = (r.from ? seen.compacts : 0) + countCompacts(r.compacts);
  return {
    rate: claudeRate(r.usage ?? "", JSON.parse(r.settings || "{}")),
    counts: { compacts, bytes: r.size },
  };
}

async function pollWindows(live) {
  const args = [
    ...live.map((t) => `T|${t.address}|${t.pid}|${t.program.key}|${t.foreground?.cwd ?? t.cwd ?? ""}`),
    ...[...scans].map(([file, v]) => `S|${file}|${v.size}`),
  ];
  const r = await exec(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `${appHome()}/mods/eva-agents/win.ps1`, ...args],
    { timeout: 120000 }, // the first scan of a big transcript can take a while
  );
  if (r.code !== 0) throw new Error(r.stderr || "win.ps1 failed");
  const found = JSON.parse(r.stdout.trim() || "{}");
  const active = new Set();
  for (const t of live) {
    const raw = found[t.address];
    if (!raw) {
      rates.delete(t.address);
      stats.delete(t.address);
      versions.delete(t.address);
      continue;
    }
    raw.version ? versions.set(t.address, raw.version) : versions.delete(t.address);
    const { rate, counts } = windowsReading(raw, scans.get(raw.file));
    record(t.address, rate);
    if (counts) {
      active.add(raw.file);
      scans.set(raw.file, { size: counts.bytes, compacts: counts.compacts });
      stats.set(t.address, counts);
    } else stats.delete(t.address);
  }
  // Only live agents' transcripts go back to win.ps1 as S| arguments: a command line holds about
  // 32K characters, and the map would otherwise keep every transcript ever seen.
  for (const file of scans.keys()) if (!active.has(file)) scans.delete(file);
}

async function poll() {
  const onWindows = isWindows();
  const reads = (key) => (onWindows ? WINDOWS_READERS.has(key) : Boolean(READERS[key]));
  const live = terminals().filter(
    (t) => reads(t.program?.key) && !t.address.includes("/"),
  );
  if (live.some((t) => t.program.key === "claude")) await installedClaude();
  // One failed run (PowerShell busy, a file mid-write) keeps the last readings.
  if (onWindows && live.length) await pollWindows(live).catch(() => {});
  for (const t of onWindows ? [] : live) {
    try {
      let value = null;
      for (const pid of await descendants(t.pid)) {
        // The folder Herdr reports, for when the agent's own cwd can't be read.
        value = await READERS[t.program.key](pid, t.address, t.foreground?.cwd ?? t.cwd).catch(() => null);
        if (value != null) break;
      }
      record(t.address, value);
    } catch {
      rates.delete(t.address);
    }
  }
  const alive = new Set(live.map((t) => t.address));
  for (const map of [rates, stats, versions, histories])
    for (const address of map.keys())
      if (!alive.has(address)) map.delete(address);
}

export function startSync(cx) {
  cx.spawn(async (cx) => {
    for (;;) {
      await poll();
      cx.notify();
      await cx.sleep(isWindows() ? WINDOWS_POLL : POLL);
    }
  });
}

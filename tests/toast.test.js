import { describe, it, expect } from "vitest";
import {
  look,
  loginCommand,
  repost,
  countsDown,
  shareLeft,
} from "../mods/eva-toast/look.js";

describe("look", () => {
  it("error 是會閃的紅色警告", () => {
    expect(look("error")).toEqual({
      kanji: "警告",
      word: "ALERT",
      plate: "red",
      ink: "white",
      blink: true,
    });
  });

  it("warning 是不閃的紅色注意", () => {
    expect(look("warning")).toEqual({
      kanji: "注意",
      word: "CAUTION",
      plate: "red",
      ink: "white",
      blink: false,
    });
  });

  it("success 是綠色完了，字用墨色", () => {
    expect(look("success")).toEqual({
      kanji: "完了",
      word: "CLEAR",
      plate: "green",
      ink: "ink",
      blink: false,
    });
  });

  it("info 是紫色通報", () => {
    expect(look("info")).toEqual({
      kanji: "通報",
      word: "NOTICE",
      plate: "purple",
      ink: "white",
      blink: false,
    });
  });

  it("不認得或沒給 level 時當成 info", () => {
    expect(look("debug")).toEqual(look("info"));
    expect(look(undefined)).toEqual(look("info"));
  });
});

describe("loginCommand", () => {
  it("從 Herdr 的登入提示取出指令", () => {
    expect(
      loginCommand("devbox needs login; run hc machine login devbox"),
    ).toEqual({
      machine: "devbox",
      command: "hc machine login devbox",
    });
  });

  it("兩個機器名稱不一致時不算", () => {
    expect(
      loginCommand("devbox needs login; run hc machine login other"),
    ).toBeNull();
  });

  it("一般內文或沒有內文時是 null", () => {
    expect(loginCommand("herdr-layout-eva / tb2")).toBeNull();
    expect(loginCommand(undefined)).toBeNull();
  });
});

describe("repost", () => {
  it.each([
    ["error", 15000],
    ["warning", 15000],
    ["success", 10000],
    ["info", 10000],
    [undefined, 10000],
  ])("%s 沒給 timeout 時重貼成 %i 毫秒", (level, timeout) => {
    expect(repost({ title: "t", level, overlay: "o1" }).timeout).toBe(timeout);
  });

  it("保留內容和點擊動作，但不帶舊的 overlay id", () => {
    const action = { name: "agent.focus", args: { terminal: "t7" } };
    expect(
      repost({
        title: "t",
        body: "b",
        level: "info",
        icon: "i.svg",
        action,
        overlay: "o1",
      }),
    ).toEqual({
      title: "t",
      body: "b",
      level: "info",
      icon: "i.svg",
      action,
      timeout: 10000,
    });
  });

  it("自己有 timeout 的不重貼，所以重貼過的不會再重貼", () => {
    expect(repost({ title: "t", timeout: 12000, overlay: "o1" })).toBeNull();
    expect(repost({ ...repost({ title: "t" }), overlay: "o2" })).toBeNull();
  });
});

describe("countsDown", () => {
  it("一般通知會倒數", () => {
    expect(countsDown(10000)).toBe(true);
    expect(countsDown(15000)).toBe(true);
  });

  it("留到手動關閉的更新通知（30 天）和沒有 timeout 的不倒數", () => {
    expect(countsDown(30 * 24 * 3600000)).toBe(false);
    expect(countsDown(undefined)).toBe(false);
  });
});

describe("shareLeft", () => {
  it("回傳還剩下的時間比例", () => {
    expect(shareLeft(10000, 0)).toBe(1);
    expect(shareLeft(10000, 2500)).toBe(0.75);
  });

  it("過了時間就是 0，不會變負的", () => {
    expect(shareLeft(10000, 12000)).toBe(0);
  });
});

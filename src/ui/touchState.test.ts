import { describe, expect, it } from "vitest";
import { DEFAULT_BENDER } from "../live/bender";
import { AUTO_COLS, colsRange, colsStore, parseCols, shownCols, shownLayout, slidePosition, slideState } from "./touchState";

describe("タッチで弾く画面", () => {
  it("上下の量を効果の位置にする。120pxで端まで", () => {
    expect([60, 240, -240].map((up) => slidePosition("pitch", up))).toEqual([0.5, 1, -1]);
    // 増えるだけの効果は、上だけ
    expect(slidePosition("vibrato", -60)).toBe(0);
  });

  it("選んだ効果だけを、ベンダーの設定の幅で変える", () => {
    expect(slideState(DEFAULT_BENDER, "pitch", 120)).toMatchObject({ pitch: DEFAULT_BENDER.amounts.pitch.range, wah: 0 });
    expect(slideState(DEFAULT_BENDER, "volume", -120).volume).toBe(0);
  });

  it("パッドの列は、自動なら大きさに合わせ、選んだ数は指で押せる幅までにする", () => {
    expect(shownCols(AUTO_COLS, "medium", 351)).toBe(5);
    expect(shownCols(AUTO_COLS, "medium", 2000)).toBe(16);
    expect(colsRange(351)).toEqual({ min: 3, max: 9 });
    expect([4, 9, 12].map((cols) => shownCols(cols, "medium", 351))).toEqual([4, 9, 9]);
  });

  it("パッドの列は、縦長と横長で別々に覚える", () => {
    const tall = colsStore({ width: 351, height: 600 });
    const wide = colsStore({ width: 700, height: 276 });
    tall.set(6);
    expect([tall.get(), wide.get()]).toEqual([6, AUTO_COLS]);
    tall.set(AUTO_COLS);
    expect(["0", "5", "24", "2", "25", "5.5", "x"].map(parseCols)).toEqual([0, 5, 24, null, null, null, null]);
  });

  it("演奏面に入らない並べ方は、鍵盤1段で出す", () => {
    expect(shownLayout("keys2", { width: 700, height: 239 })).toBe("keys");
    expect(shownLayout("keys2", { width: 700, height: 240 })).toBe("keys2");
    // 横長なら左右に並べるので、高さは要らない
    expect(shownLayout("keysDrums", { width: 700, height: 200 })).toBe("keysDrums");
    expect(shownLayout("keysDrums", { width: 300, height: 299 })).toBe("keys");
    expect(shownLayout("keysDrums", { width: 335, height: 600 })).toBe("keysDrums");
    expect(shownLayout("pads", { width: 100, height: 100 })).toBe("pads");
  });
});

import { describe, expect, it } from "vitest";
import { AUTO, parseSize, shownSize, sizeLimits, sizeStores } from "./touchSizes";

const PHONE = { width: 335, height: 600 };

describe("タッチで弾く画面の大きさ", () => {
  it("初期値は画面に合わせ、上限は指で押せる幅まで", () => {
    const limits = sizeLimits("pads", PHONE, 35);
    expect(limits.cols).toEqual({ min: 3, max: 9, auto: 5 });
    expect(limits.rows).toEqual({ min: 1, max: 12, auto: 10 });
    expect(limits.whites).toEqual({ min: 3, max: 13, auto: 7 });
    expect(sizeLimits("pads", { width: 2000, height: 1200 }, 35).cols).toEqual({ min: 3, max: 24, auto: 16 });
  });

  it("2段の鍵盤は、2段でC1〜C8に収まる数まで", () => {
    expect(sizeLimits("keys2", { width: 4000, height: 900 }, 35).whites.max).toBe(25);
  });

  it("横長でドラムと並べるときは、残りの幅で鍵盤の数を決める", () => {
    const box = { width: 700, height: 276 };
    expect(sizeLimits("keysDrums", box, 35).whites.max).toBe(18);
    expect(sizeLimits("keysDrums", box, 75).whites.max).toBeLessThan(18);
    expect(sizeLimits("keysDrums", PHONE, 75).whites.max).toBe(13);
  });

  it("入らない間は範囲の中に寄せる", () => {
    const limit = { min: 3, max: 9, auto: 5 };
    expect([AUTO, 2, 6, 12].map((size) => shownSize(size, limit))).toEqual([5, 3, 6, 9]);
  });

  it("縦長と横長で別々に覚え、読めない値は使わない", () => {
    const tall = sizeStores(PHONE).rows;
    tall.set(4);
    expect([tall.get(), sizeStores({ width: 700, height: 276 }).rows.get()]).toEqual([4, AUTO]);
    tall.set(AUTO);
    expect(["0", "5", "13", "5.5", "x"].map((text) => parseSize("rows", text))).toEqual([0, 5, null, null, null]);
  });
});

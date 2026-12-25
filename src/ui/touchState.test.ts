import { describe, expect, it } from "vitest";
import { DEFAULT_BENDER } from "../live/bender";
import { shownLayout, slidePosition, slideState } from "./touchState";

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

import { describe, expect, it } from "vitest";
import { PITCHES } from "../core/song";
import { DEFAULT_START, canShift, revealStart, shiftStart, windowPitches } from "./keyWindow";

describe("せまい画面の鍵盤", () => {
  it("最初はC4からF5まで", () => {
    const shown = windowPitches(DEFAULT_START);
    expect([shown[0], shown.at(-1)]).toEqual(["C4", "F5"]);
  });

  it("端より先には動かない", () => {
    let start = DEFAULT_START;
    for (let i = 0; i < 4; i++) start = shiftStart(start, 1);
    expect(windowPitches(start).at(-1)).toBe("C6");
    expect(canShift(start, 1)).toBe(false);
    for (let i = 0; i < 4; i++) start = shiftStart(start, -1);
    expect(windowPitches(start)[0]).toBe("C3");
    expect(canShift(start, -1)).toBe(false);
  });

  it("どこからでも、弾いた音が出る位置へ動く", () => {
    for (let start = 0; start <= 11; start++) {
      for (const pitch of PITCHES) expect(windowPitches(revealStart(start, pitch))).toContain(pitch);
    }
  });

  it("見えている音では動かない", () => {
    expect(revealStart(DEFAULT_START, "C#4")).toBe(DEFAULT_START);
  });
});

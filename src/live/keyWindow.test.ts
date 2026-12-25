import { describe, expect, it } from "vitest";
import { PITCHES } from "../core/song";
import { DEFAULT_START, canShift, offsetPitches, revealStart, shiftStart, windowPitches } from "./keyWindow";

describe("せまい画面の鍵盤", () => {
  it("最初はC4からF5まで", () => {
    const shown = windowPitches(DEFAULT_START);
    expect([shown[0], shown.at(-1)]).toEqual(["C4", "F5"]);
  });

  it("端より先には動かない", () => {
    let start = DEFAULT_START;
    for (let i = 0; i < 8; i++) start = shiftStart(start, 1);
    expect(windowPitches(start).at(-1)).toBe("C8");
    expect(canShift(start, 1)).toBe(false);
    for (let i = 0; i < 8; i++) start = shiftStart(start, -1);
    expect(windowPitches(start)[0]).toBe("C1");
    expect(canShift(start, -1)).toBe(false);
  });

  it("どこからでも、弾いた音が出る位置へ動く", () => {
    for (let start = 0; start <= 39; start++) {
      for (const pitch of PITCHES) expect(windowPitches(revealStart(start, pitch))).toContain(pitch);
    }
  });

  it("見えている音では動かない", () => {
    expect(revealStart(DEFAULT_START, "C#4")).toBe(DEFAULT_START);
  });
});

describe("広い画面の鍵盤", () => {
  it("弾く高さを四捨五入したオクターブだけ動かす", () => {
    const ends = (offset: number) => [offsetPitches(offset)[0], offsetPitches(offset).at(-1)];
    expect(ends(0)).toEqual(["C3", "C6"]);
    expect(ends(5)).toEqual(["C3", "C6"]);
    expect(ends(12)).toEqual(["C4", "C7"]);
    expect(ends(-24)).toEqual(["C1", "C4"]);
    expect(ends(24)).toEqual(["C5", "C8"]);
    expect(ends(-18)).toEqual(["C1", "C4"]);
  });
});

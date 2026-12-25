import { describe, expect, it } from "vitest";
import { PITCHES, type Note, type Pitch } from "../core/song";
import { countOutside, fitRange, MAX_LOW, MIN_LOW, rangePitches, revealAdded, revealRange } from "./melodyRange";

const notes = (...pitches: Pitch[]): Note[] => pitches.map((pitch, start) => ({ pitch, start, length: 1 }));

describe("打ち込み画面の音域", () => {
  it("3オクターブを、C1〜C4からC5〜C8まで", () => {
    expect([rangePitches(MIN_LOW)[0], rangePitches(MIN_LOW).at(-1)]).toEqual(["C1", "C4"]);
    expect([rangePitches(MAX_LOW)[0], rangePitches(MAX_LOW).at(-1)]).toEqual(["C5", "C8"]);
    expect(rangePitches(3)).toHaveLength(37);
  });
  it("外にある音符を数える", () => {
    expect(countOutside(notes("B2", "C3", "C6", "C#6", "C8"), 3)).toEqual({ below: 1, above: 2 });
  });
  it("開いたときは、C3〜C6に収まるか無ければC3〜C6。そうでなければ一番多く入る範囲", () => {
    expect(fitRange([])).toBe(3);
    expect(fitRange(notes("C3", "C6"))).toBe(3);
    expect(fitRange(notes("C1", "D1", "C4"))).toBe(1);
    expect(fitRange(notes("C7", "C8"))).toBe(5);
    // 同じ数ならC3〜C6に近い方
    expect(fitRange(notes("C7"))).toBe(4);
  });
  it("見える所まで最小限だけ動かす", () => {
    expect(revealRange(3, "C4")).toBe(3);
    expect(revealRange(3, "C#6")).toBe(4);
    expect(revealRange(3, "B2")).toBe(2);
    expect(revealRange(3, "C8")).toBe(5);
    expect(revealRange(5, "C1")).toBe(1);
    for (let low = MIN_LOW; low <= MAX_LOW; low++) {
      for (const pitch of PITCHES) expect(rangePitches(revealRange(low, pitch))).toContain(pitch);
    }
  });
  it("足された音符だけを見る", () => {
    const before = notes("C1");
    expect(revealAdded(3, before, before)).toBe(3);
    expect(revealAdded(3, before, [{ pitch: "C1", start: 0, length: 4 }])).toBe(3);
    expect(revealAdded(3, before, [...before, { pitch: "C7", start: 4, length: 1 }])).toBe(4);
    expect(revealAdded(3, before, [])).toBe(3);
  });
});

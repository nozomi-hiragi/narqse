import { describe, expect, it } from "vitest";
import type { PitchFrame } from "./model";
import { findNotes } from "./segment";

/** [長さ（フレーム数）, 高さ, 大きさ] の並び。 */
function frames(parts: [number, number | null | ((i: number) => number), number][]): PitchFrame[] {
  const out: PitchFrame[] = [];
  for (const [count, midi, level] of parts) {
    for (let i = 0; i < count; i++) {
      out.push({ time: out.length / 100, midi: typeof midi === "function" ? midi(i) : midi, clarity: 0.9, level });
    }
  }
  return out;
}
const pitches = (input: PitchFrame[]) => findNotes(input).map((n) => Math.round(n.midi));

describe("findNotes", () => {
  it("同じ高さは、深い落ち込みでだけ区切る", () => {
    expect(pitches(frames([[30, 60, 0.1], [5, 60, 0.03], [30, 60, 0.1]]))).toEqual([60, 60]);
    expect(pitches(frames([[30, 60, 0.1], [5, 60, 0.07], [30, 60, 0.1]]))).toEqual([60]);
    expect(pitches(frames([[30, 60, 0.1], [2, null, 0], [30, 60, 0.1]]))).toEqual([60]);
    expect(pitches(frames([[30, 60, 0.1], [8, null, 0], [30, 60, 0.1]]))).toEqual([60, 60]);
  });
  it("ビブラートでは切り替わらず、隣の音へは切り替わる", () => {
    const vibrato = (i: number) => 60 + Math.sin((2 * Math.PI * 5.5 * i) / 100);
    expect(pitches(frames([[100, vibrato, 0.1]]))).toEqual([60]);
    expect(pitches(frames([[30, 60, 0.1], [16, 61, 0.1], [30, 60, 0.1]]))).toEqual([60, 61, 60]);
    expect(pitches(frames([[30, 60, 0.1], [10, 61, 0.1]]))).toEqual([60, 61]);
  });
  it("しゃくり、終わりの落ち、一瞬のオクターブ違いは音にしない", () => {
    const scoop = (i: number) => 58 + i / 5;
    expect(pitches(frames([[10, scoop, 0.1], [30, 60, 0.1], [7, 58, 0.1]]))).toEqual([60]);
    expect(pitches(frames([[20, 60, 0.1], [4, 72, 0.1], [20, 60, 0.1]]))).toEqual([60]);
  });
  it("全体のずれを直し、短い音は捨てる", () => {
    const notes = findNotes(frames([[30, 59.6, 0.1], [10, null, 0], [5, 70, 0.1], [10, null, 0], [30, 61.6, 0.1]]));
    expect(notes.map((n) => n.midi)).toEqual([expect.closeTo(60, 1), expect.closeTo(62, 1)]);
  });
  it("カウント中は雑音の大きさを知るのに使い、音符にしない", () => {
    const input = frames([[50, 76, 0.02], [20, 60, 0.02], [30, 62, 0.2]]).map((f) => ({ ...f, time: f.time - 0.5 }));
    expect(pitches(input)).toEqual([62]);
  });
});

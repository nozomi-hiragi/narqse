import { describe, expect, it } from "vitest";
import { PITCHES, type Note, type Pitch, type SongKey } from "../core/song";
import { addedNotes, shownRows, usedRange } from "./melodyRange";

const notes = (...pitches: Pitch[]): Note[] => pitches.map((pitch, start) => ({ pitch, start, length: 1 }));
const C: SongKey = { start: 0, key: "C", scale: "major" };
const D: SongKey = { start: 16, key: "D", scale: "major" };

describe("打ち込み画面の行", () => {
  it("スケールのみを外すと、C0〜G9の全部を高い順に出す", () => {
    const rows = shownRows([C], false, new Set());
    expect(rows).toHaveLength(PITCHES.length);
    expect([rows[0], rows.at(-1)]).toEqual(["G9", "C0"]);
  });
  it("スケールのみは、外れた音を隠す。転調した先の音と、音符のある行は隠さない", () => {
    expect(shownRows([C], true, new Set())).not.toContain("F#4");
    expect(shownRows([C, D], true, new Set())).toEqual(expect.arrayContaining(["F4", "F#4", "C4", "C#4"]));
    expect(shownRows([C, D], true, new Set())).not.toContain("G#4");
    const kept = shownRows([C], true, new Set<Pitch>(["G#4"]));
    expect(kept).toContain("G#4");
    expect(kept).not.toContain("G#5");
  });
  it("音のある高さ。音符がなければC4〜G4", () => {
    const names = (list: Note[]) => {
      const { low, high } = usedRange(list);
      return [PITCHES[low], PITCHES[high]];
    };
    expect(names(notes("E4", "C2", "A5"))).toEqual(["C2", "A5"]);
    expect(names([])).toEqual(["C4", "G4"]);
  });
  it("足された音符だけを返す。長さを変えただけの音符は入らない", () => {
    const before = notes("C1");
    expect(addedNotes(before, [{ pitch: "C1", start: 0, length: 4 }])).toEqual([]);
    const added = { pitch: "C7" as const, start: 4, length: 1 };
    expect(addedNotes(before, [...before, added])).toEqual([added]);
  });
});

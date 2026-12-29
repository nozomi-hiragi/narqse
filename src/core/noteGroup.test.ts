import { describe, expect, it } from "vitest";
import { changeGroup, semitones } from "./noteGroup";
import type { Note } from "./song";

const notes: Note[] = [
  { pitch: "C4", start: 0, length: 2 },
  { pitch: "E4", start: 4, length: 4 },
  { pitch: "C4", start: 6, length: 2 },
];

describe("選んだ音符をまとめて変える", () => {
  it("高さと場所を、形のまま動かす", () => {
    expect(semitones("C4", "D4")).toBe(2);
    expect(changeGroup(notes, { up: 2, by: 3 }, 32)).toEqual([
      { pitch: "D4", start: 3, length: 2 },
      { pitch: "F#4", start: 7, length: 4 },
      { pitch: "D4", start: 9, length: 2 },
    ]);
  });
  it("端に当たったら、全部がそこで止まる", () => {
    expect(changeGroup(notes, { by: -5 }, 32)).toEqual(notes);
    expect(changeGroup(notes, { by: 100 }, 32).map(({ start }) => start)).toEqual([24, 28, 30]);
    const top = changeGroup(notes, { up: 127 }, 32);
    expect(semitones(top[0]!.pitch, top[1]!.pitch)).toBe(4);
  });
  it("動かしながらのばしても、曲の終わりを越えない", () => {
    expect(changeGroup([{ pitch: "C4", start: 0, length: 2 }], { by: 10, longer: 10 }, 16)).toEqual([{ pitch: "C4", start: 10, length: 6 }]);
  });
  it("長さは、次に選んだ音符の手前までのばし、1より短くしない", () => {
    expect(changeGroup(notes, { longer: 10 }, 16).map(({ length }) => length)).toEqual([6, 12, 10]);
    expect(changeGroup(notes, { longer: -9 }, 16).map(({ length }) => length)).toEqual([1, 1, 1]);
  });
});

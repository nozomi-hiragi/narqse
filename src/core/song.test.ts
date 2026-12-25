import { describe, expect, it } from "vitest";
import { EXAMPLE_SONG, PITCHES, pitchName, songSchema } from "./song";

describe("音の範囲", () => {
  it("C3〜C6の半音37音", () => {
    expect(PITCHES).toHaveLength(37);
    expect([PITCHES[0], PITCHES[1], PITCHES.at(-1)]).toEqual(["C3", "C#3", "C6"]);
    expect(pitchName("C#4")).toBe("ド#（C#4）");
  });
  it("白鍵だけのころに保存した曲は、そのまま開ける", () => {
    const whites = ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5", "D5", "E5", "F5", "G5", "A5", "B5", "C6"];
    const melody = whites.map((pitch, start) => ({ pitch, start, length: 1 }));
    expect(songSchema.parse({ ...EXAMPLE_SONG, melody }).melody).toEqual(melody);
  });
});

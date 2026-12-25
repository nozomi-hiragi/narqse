import { describe, expect, it } from "vitest";
import type { Pitch } from "../core/song";
import {
  CHORD_KEYS, CHORD_TYPES, chordAt, chordName, chordPitches, keyChords,
  type ChordBook, type ChordKey, type ChordType, type TypedChord,
} from "./chords";
import { MY_CHORD_BASE } from "./playKind";

const typed = (root: number, type: ChordType, more: Partial<TypedChord> = {}): TypedChord =>
  ({ root, type, inversion: 0, octave: 3, ...more });
const free = (...pitches: Pitch[]) => ({ pitches });
const key = (root: number, minor = false, sevenths = false): ChordKey => ({ root, minor, sevenths });
const names = (of: ChordKey) => keyChords(of).map((chord) => chordName(chord, of));

describe("chordPitches", () => {
  it("種類ごとの音になる", () => {
    expect(CHORD_TYPES.map((type) => chordPitches(typed(0, type)).join(" "))).toEqual([
      "C3 E3 G3", "C3 D#3 G3", "C3 E3 G3 A#3", "C3 E3 G3 B3", "C3 D#3 G3 A#3", "C3 F3 G3",
      "C3 D3 G3", "C3 D#3 F#3", "C3 D#3 F#3 A#3", "C3 E3 G#3", "C3 E3 G3 A3", "C3 E3 G3 D4",
    ]);
  });

  it("転回は、低い音を上へ移す", () => {
    expect(chordPitches(typed(0, "major", { inversion: 1 }))).toEqual(["E3", "G3", "C4"]);
    expect(chordPitches(typed(0, "major", { inversion: 2 }))).toEqual(["G3", "C4", "E4"]);
  });

  it("鍵盤で選んだ音は、低い順で重なりをなくす", () => {
    expect(chordPitches(free("G3", "C3", "G3"))).toEqual(["C3", "G3"]);
  });
});

describe("keyChords", () => {
  it("ハ長調とイ短調", () => {
    expect(names(key(0))).toEqual(["C", "Dm", "Em", "F", "G", "Am", "Bdim"]);
    expect(names(key(9, true))).toEqual(["Am", "Bdim", "C", "Dm", "Em", "F", "G"]);
  });

  it("4つの音", () => {
    expect(names(key(0, false, true))).toEqual(["Cmaj7", "Dm7", "Em7", "Fmaj7", "G7", "Am7", "Bm7-5"]);
    expect(names(key(9, true, true))).toEqual(["Am7", "Bm7-5", "Cmaj7", "Dm7", "Em7", "Fmaj7", "G7"]);
  });

  it("キーの音階のつづりにする", () => {
    expect(names(key(5))).toEqual(["F", "Gm", "Am", "B♭", "C", "Dm", "Edim"]);
    expect(names(key(4))).toEqual(["E", "F#m", "G#m", "A", "B", "C#m", "D#dim"]);
  });

  it("どのキーでも7つとも音が鳴る", () => {
    for (const { root, minor } of CHORD_KEYS) {
      for (const chord of keyChords(key(root, minor, true))) expect(chordPitches(chord)).toHaveLength(4);
    }
  });
});

describe("chordName", () => {
  it("自分で付けた名前を使い、空白だけなら自動", () => {
    expect(chordName(typed(0, "major", { name: " サビ " }))).toBe("サビ");
    expect(chordName(typed(0, "major", { name: "  " }))).toBe("C");
  });

  it("転回形と、キーがないときのつづり", () => {
    expect(chordName(typed(0, "major", { inversion: 1 }))).toBe("C/E");
    expect(chordName(typed(4, "major", { inversion: 1 }))).toBe("E/G#");
    expect(chordName(typed(8, "major"))).toBe("A♭");
    expect(chordName(typed(8, "minor"))).toBe("G#m");
    expect(chordName(typed(10, "major"))).toBe("B♭");
  });

  it("鍵盤で選んだ音の名前", () => {
    expect(chordName(free("C3", "E3", "G3"))).toBe("C");
    expect(chordName(free("E3", "G3", "C4"))).toBe("C/E");
    expect(chordName(free("C3", "E3", "G3", "A3"))).toBe("C6");
    expect(chordName(free("A2", "C3", "E3", "G3"))).toBe("Am7");
    expect(chordName(free("C3", "D3", "E3"))).toBe("C・D・E");
    expect(chordName(free("F#3", "F#4"))).toBe("F#");
    expect(chordName(free("A#3", "D4", "F4"), key(5))).toBe("B♭");
  });
});

describe("chordAt", () => {
  const mine = typed(2, "sus4");
  const book: ChordBook = { key: key(0), mine: [null, mine] };

  it("番号でキーのコードと自分のコードを分ける", () => {
    expect(chordName(chordAt(book, 4)!)).toBe("G");
    expect(chordAt(book, MY_CHORD_BASE + 1)).toBe(mine);
    expect(chordAt(book, MY_CHORD_BASE)).toBeNull();
    expect(chordAt(book, 7)).toBeNull();
    expect(chordAt(book, MY_CHORD_BASE + 10)).toBeNull();
  });
});

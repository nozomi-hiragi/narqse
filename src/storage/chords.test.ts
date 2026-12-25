import { describe, expect, it } from "vitest";
import { CHORDS_KEY, createChordStore } from "./chords";

const storage = (saved?: unknown) => {
  const items = new Map<string, string>();
  if (saved !== undefined) items.set(CHORDS_KEY, JSON.stringify(saved));
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
};
const chord = { root: 0, type: "major", inversion: 0, octave: 3 };
const empty = Array.from({ length: 10 }, () => null);
const cMajor = { root: 0, minor: false, sevenths: false };

describe("createChordStore", () => {
  it("保存がなければ、ハ長調で全部空き", () => {
    expect(createChordStore(storage()).get()).toEqual({ key: cMajor, mine: empty });
  });

  it("保存して読み直せる", () => {
    const saved = storage();
    const book = { key: { root: 9, minor: true, sevenths: true }, mine: [chord, { pitches: ["C3"], name: "あ" }, ...empty.slice(2)] };
    createChordStore(saved).set(book as never);
    expect(createChordStore(saved).get()).toEqual(book);
  });

  it("低い音も保存でき、前の保存もそのまま読める", () => {
    const mine = [{ ...chord, bass: 4 }, chord, { ...chord, bass: 12 }];
    expect(createChordStore(storage({ key: cMajor, mine })).get().mine.slice(0, 3)).toEqual([{ ...chord, bass: 4 }, chord, null]);
  });

  it("壊れた所だけを捨てる", () => {
    const mine = [
      chord, { ...chord, type: "x" }, { pitches: [] }, { pitches: Array(9).fill("C3") },
      { ...chord, name: "あ".repeat(21) }, { ...chord, name: "あ".repeat(20) },
    ];
    expect(createChordStore(storage({ key: { root: 12 }, mine })).get()).toEqual({
      key: cMajor,
      mine: [chord, null, null, null, null, { ...chord, name: "あ".repeat(20) }, null, null, null, null],
    });
  });

  it("数が違えば10個にそろえる", () => {
    expect(createChordStore(storage({ key: cMajor, mine: Array(12).fill(chord) })).get().mine).toHaveLength(10);
    expect(createChordStore(storage({ key: cMajor })).get().mine).toEqual(empty);
  });
});

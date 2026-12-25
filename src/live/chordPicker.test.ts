import { describe, expect, it } from "vitest";
import { createPickStore } from "../ui/useChords";
import {
  BASS_SLOT, createChordPicker, INITIAL_PICK, MORE_SLOT, pickerKeymap, ROOT_SLOT, typeSlot, type Pick,
} from "./chordPicker";
import { MORE_TYPES, type ChordBook } from "./chords";
import { KEY_SETS, PAD_ACTION_BASE } from "./playKind";

const book: ChordBook = { key: { root: 0, minor: false, sevenths: false }, mine: [] };

function setup(transform?: Parameters<typeof createChordPicker>[0]["transform"]) {
  const log: string[] = [];
  const slots: (number | null)[] = [];
  let pick: Pick = INITIAL_PICK;
  const picker = createChordPicker({
    player: {
      press: (_, pitch) => log.push(pitch),
      releasePrefix: () => log.push("off"),
    },
    book: () => book,
    pick: { get: () => pick, set: (next) => void (pick = next) },
    onChange: (slot) => slots.push(slot),
    transform,
  });
  return { log, slots, picker, pick: () => pick, set: (next: Partial<Pick>) => void (pick = { ...pick, ...next }) };
}
const root = (pc: number) => ROOT_SLOT + pc;

describe("コードを選ぶ", () => {
  it("ルートは選ぶだけで、種類を押すと鳴る", () => {
    const { log, picker, pick } = setup();
    picker.press("touch:1", root(9));
    expect(log).toEqual([]);
    picker.press("touch:2", typeSlot("minor"));
    expect(log).toEqual(["A3", "C4", "E4"]);
    expect(pick()).toMatchObject({ root: 9, type: "minor" });
  });

  it("押さえたままルートを変えると鳴り直し、同じルートでは鳴り直さない", () => {
    const { log, slots, picker, set } = setup();
    set({ bass: 4 });
    picker.press("touch:1", typeSlot("major"));
    log.length = 0;
    picker.press("touch:2", root(0));
    expect(log).toEqual([]);
    picker.press("touch:2", root(2));
    expect(log).toEqual(["off", "D3", "F#3", "A3"]);
    // ルートの指を離しても、種類の音は止めない
    picker.release("touch:2");
    expect(log).toHaveLength(4);
    picker.release("touch:1");
    expect(slots.at(-1)).toBeNull();
    picker.press("touch:2", root(5));
    expect(log).toHaveLength(5);
  });

  it("種類を鳴らしていた指がルートへ移ると、止める", () => {
    const { log, picker } = setup();
    picker.press("touch:1", typeSlot("major"));
    log.length = 0;
    picker.press("touch:1", root(7));
    expect(log).toEqual(["off"]);
  });

  it("低い音を選ぶと1回だけ効き、ルートを変えると消える", () => {
    const { log, picker, pick, set } = setup();
    picker.press("touch:1", typeSlot("major"));
    set({ choosingBass: true });
    log.length = 0;
    picker.press("touch:2", root(4));
    expect(pick()).toMatchObject({ root: 0, bass: 4, choosingBass: false });
    expect(log).toEqual(["off", "E2", "C3", "E3", "G3"]);
    set({ choosingBass: true });
    picker.press("touch:2", root(0));
    expect(pick()).toMatchObject({ root: 0, bass: null });
    set({ bass: 4 });
    picker.press("touch:2", root(2));
    expect(pick()).toMatchObject({ root: 2, bass: null });
  });

  it("ほかの番号は、今まで通りのコード。音の変換もかける", () => {
    const { log, picker } = setup((pitches) => pitches.slice(0, 1));
    picker.press("key:KeyG", 4);
    picker.press("key:KeyQ", 10);
    expect(log).toEqual(["G3"]);
  });
});

describe("コードを選ぶのキー", () => {
  it("Qの段がC〜B、Aの段が種類", () => {
    const keymap = pickerKeymap(false, {});
    expect(keymap).toMatchObject({
      Digit1: ROOT_SLOT, Digit0: ROOT_SLOT + 9, Equal: ROOT_SLOT + 11, KeyA: typeSlot("major"), Semicolon: typeSlot("6"),
      Quote: MORE_SLOT, Backslash: BASS_SLOT,
    });
    expect(Object.keys(keymap)).toHaveLength(12 + 10 + 2);
  });

  it("もっと見るの28種類は、重ならないキーに置く", () => {
    const slots = Object.values(pickerKeymap(true, {}));
    expect(slots).toHaveLength(12 + 28 + 2);
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toEqual(expect.arrayContaining(MORE_TYPES.map(typeSlot)));
    expect(pickerKeymap(true, {})).toMatchObject({ KeyQ: typeSlot(MORE_TYPES[0]!), KeyA: typeSlot(MORE_TYPES[10]!), Comma: typeSlot(MORE_TYPES[27]!) });
  });

  it("上げ下げと戻すだけを引き継ぎ、同じキーは固定が勝つ。元の配置は変えない", () => {
    const base = { ...KEY_SETS.chord.defaults, Digit1: PAD_ACTION_BASE + 2, KeyZ: 0, Period: PAD_ACTION_BASE + 3 };
    const before = { ...base };
    const keymap = pickerKeymap(false, base);
    expect(keymap).toMatchObject({
      ShiftLeft: PAD_ACTION_BASE, Backspace: PAD_ACTION_BASE + 4, Period: PAD_ACTION_BASE + 3, Digit1: ROOT_SLOT,
    });
    expect(keymap).not.toHaveProperty("KeyZ");
    expect(base).toEqual(before);
  });

  it("2つの切り替えは、鳴っている音を止めずに選び直すだけ", () => {
    const { log, picker, pick } = setup();
    picker.press("key:KeyA", typeSlot("major"));
    log.length = 0;
    picker.press("key:Quote", MORE_SLOT);
    picker.press("key:Backslash", BASS_SLOT);
    expect(pick()).toMatchObject({ more: true, choosingBass: true });
    picker.release("key:Quote");
    picker.press("key:Quote", MORE_SLOT);
    picker.press("key:Backslash", BASS_SLOT);
    expect(pick()).toMatchObject({ more: false, choosingBass: false });
    expect(log).toEqual([]);
  });
});

describe("選んでいるものの保存", () => {
  const storage = (saved?: string) => {
    let value = saved ?? null;
    return { getItem: () => value, setItem: (_: string, next: string) => void (value = next) };
  };

  it("ルート、種類、「もっと見る」だけを読み直す", () => {
    const saved = storage();
    createPickStore(saved).set({ root: 3, bass: 7, type: "m9", more: true, choosingBass: true });
    expect(createPickStore(saved).get()).toEqual({ ...INITIAL_PICK, root: 3, type: "m9", more: true });
  });

  it("壊れていたら、Cのメジャー", () => {
    expect(createPickStore(storage('{"root":12}')).get()).toEqual(INITIAL_PICK);
    expect(createPickStore(storage("{")).get()).toEqual(INITIAL_PICK);
  });
});

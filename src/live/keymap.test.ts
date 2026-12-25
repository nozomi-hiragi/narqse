import { describe, expect, it } from "vitest";
import { KEY_PITCHES, type Pitch } from "../core/song";
import {
  actionOf,
  applyPreset,
  DEFAULT_KEYMAP,
  isPreset,
  keymapGuide,
  keymapSchema,
  moveKey,
  NOTE_SLOTS,
  PAD_KEYMAPS,
  PIANO_KEYMAP,
  PRESETS,
  putSlot,
  rejectReason,
  removeKey,
  removeSlot,
  sameKeymap,
  slotOf,
  SYMBOL_KEYMAP,
  type Keymap,
} from "./keymap";
import { keyToPitch } from "./pitch";

const slot = (pitch: Pitch) => KEY_PITCHES.indexOf(pitch);
const DOWN = NOTE_SLOTS;
const HALF = NOTE_SLOTS + 2;
const put = (keymap: Keymap, value: number, code: string) => putSlot(keymap, value, code).keymap;

describe("割り当て", () => {
  it("足すと、同じ音のほかのキーは残る", () => {
    const { keymap, replaced } = putSlot(DEFAULT_KEYMAP, 0, "Comma");
    expect([keymap.KeyZ, keymap.Comma, replaced]).toEqual([0, 0, null]);
    expect(DEFAULT_KEYMAP.Comma).toBeUndefined();
  });
  it("キーにあった別のものは置き換える。同じものなら変化なし", () => {
    const { keymap, replaced } = putSlot(DEFAULT_KEYMAP, 0, "KeyX");
    expect([keymap.KeyX, keymap.KeyZ, replaced]).toEqual([0, 0, 1]);
    expect(putSlot(DEFAULT_KEYMAP, 0, "KeyZ")).toEqual({ keymap: DEFAULT_KEYMAP, replaced: null });
  });
  it("移す。移る先に何かあれば入れ替える", () => {
    const moved = moveKey(DEFAULT_KEYMAP, "KeyZ", "Comma");
    expect([slotOf("KeyZ", moved.keymap), moved.keymap.Comma, moved.swapped]).toEqual([null, 0, null]);
    const swapped = moveKey(DEFAULT_KEYMAP, "KeyZ", "KeyX");
    expect([swapped.keymap.KeyZ, swapped.keymap.KeyX, swapped.swapped]).toEqual([1, 0, 1]);
    expect(moveKey(DEFAULT_KEYMAP, "Comma", "KeyZ").keymap).toBe(DEFAULT_KEYMAP);
    expect(moveKey(DEFAULT_KEYMAP, "KeyZ", "Space").keymap).toBe(DEFAULT_KEYMAP);
  });
  it("キーだけ外すか、音の全部のキーを外す", () => {
    const two = put(DEFAULT_KEYMAP, 0, "Comma");
    expect(sameKeymap(removeKey(two, "Comma"), DEFAULT_KEYMAP)).toBe(true);
    const none = removeSlot(two, 0);
    expect([slotOf("KeyZ", none), slotOf("Comma", none), slotOf("KeyX", none)]).toEqual([null, null, 1]);
  });
  it("使えないキーは割り当てない", () => {
    const blocked = [
      "Space", "Enter", "NumpadEnter", "Escape", "Tab", "ArrowUp", "ControlRight", "AltLeft",
      "MetaLeft", "CapsLock", "Fn", "FnLock", "Lang1", "Lang2", "Convert", "NonConvert", "KanaMode", "",
    ];
    for (const code of blocked) {
      expect(rejectReason(code), code).not.toBeNull();
      expect(putSlot(DEFAULT_KEYMAP, 0, code).keymap).toBe(DEFAULT_KEYMAP);
    }
    for (const code of ["KeyF", "IntlRo", "IntlYen", "Digit1", "Numpad5", "Backspace", "ShiftLeft", "Slash", "F1", "F12", "F24"]) {
      expect(rejectReason(code), code).toBeNull();
    }
  });
});

describe("検証", () => {
  it("中身で比べ、順は見ない", () => {
    expect(sameKeymap({ KeyA: 1, KeyB: 2 }, { KeyB: 2, KeyA: 1 })).toBe(true);
    expect(sameKeymap({ KeyA: 1 }, { KeyA: 1, KeyB: 2 })).toBe(false);
  });
  it("用意した配置は通り、壊れた配置は通らない", () => {
    for (const { keymaps } of PRESETS) {
      for (const keymap of [keymaps.us, keymaps.jis]) expect(keymapSchema.safeParse(keymap).success).toBe(true);
    }
    for (const value of [{ Space: 0 }, { KeyA: -1 }, { KeyA: 0.5 }, { KeyA: 42 }, { KeyA: "KeyB" }, { notes: [] }, 1]) {
      expect(keymapSchema.safeParse(value).success, JSON.stringify(value)).toBe(false);
    }
  });
});

describe("機能とプリセット", () => {
  it("キーから音や機能を引く", () => {
    expect(slotOf("KeyZ", DEFAULT_KEYMAP)).toBe(0);
    expect(slotOf("Comma", DEFAULT_KEYMAP)).toBeNull();
    expect(slotOf("toString", DEFAULT_KEYMAP)).toBeNull();
    expect(actionOf("ShiftLeft", DEFAULT_KEYMAP)).toEqual({ type: "shift", semitones: -12 });
    expect(actionOf("ShiftRight", DEFAULT_KEYMAP)).toEqual({ type: "shift", semitones: 12 });
    expect(actionOf("Backspace", DEFAULT_KEYMAP)).toEqual({ type: "reset" });
    expect(actionOf("KeyZ", DEFAULT_KEYMAP)).toBeNull();
  });
  it("記号の配置はG5まで", () => {
    expect(["BracketLeft", "Equal", "BracketRight"].map((code) => SYMBOL_KEYMAP[code])).toEqual([29, 30, 31]);
    expect(Object.values(SYMBOL_KEYMAP)).not.toContain(32);
  });
  it("パッドの並びは、段の左端から右へ半音ずつ、上の段は半音5つ分高い", () => {
    const ends = (kind: "us" | "jis", codes: string[]) => codes.map((code) => keyToPitch(code, PAD_KEYMAPS[kind]));
    expect(ends("us", ["KeyZ", "Slash", "KeyA", "Quote", "KeyQ", "Backslash", "Digit1", "Equal", "F1", "F12"])).toEqual(
      ["C3", "A3", "F3", "D#4", "A#3", "A#4", "D#4", "D5", "G#4", "G5"],
    );
    expect(ends("jis", ["KeyZ", "IntlRo", "KeyA", "Backslash", "KeyQ", "BracketRight", "Digit1", "IntlYen", "F1", "F12"])).toEqual(
      ["C3", "A#3", "F3", "E4", "A#3", "A4", "D#4", "D#5", "G#4", "G5"],
    );
    // ShiftとBackspaceは、機能のまま
    expect(["Backquote", "ShiftLeft", "ShiftRight", "Backspace"].map((code) => slotOf(code, PAD_KEYMAPS.us))).toEqual(
      [null, DOWN, DOWN + 1, DOWN + 4],
    );
    for (const keymap of [DEFAULT_KEYMAP, PIANO_KEYMAP, SYMBOL_KEYMAP]) {
      expect(Object.keys(keymap).filter((code) => /^F\d/.test(code))).toEqual([]);
    }
  });
  it("プリセットは利用者の機能のキーを残し、その音を弾けるキーがほかにないときは外す", () => {
    const mine = put(put(removeSlot(DEFAULT_KEYMAP, HALF), HALF, "Comma"), HALF + 1, "BracketLeft");
    expect(applyPreset(mine, PIANO_KEYMAP)).toMatchObject({ Comma: HALF, BracketLeft: HALF + 1, ShiftLeft: DOWN });
    const symbols = applyPreset(mine, SYMBOL_KEYMAP);
    expect(symbols.BracketLeft).toBe(slot("F5"));
    expect(Object.values(symbols)).not.toContain(HALF + 1);
    expect(isPreset(symbols, SYMBOL_KEYMAP)).toBe(true);
  });
  it("同じ音がほかのキーにあれば、機能を残す", () => {
    // USのパッドで、KeyAとKeyNはどちらもF3
    const pad = applyPreset(put(DEFAULT_KEYMAP, HALF, "KeyA"), PAD_KEYMAPS.us);
    expect([pad.KeyA, pad.KeyN]).toEqual([HALF, slot("F3")]);
    expect(isPreset(pad, PAD_KEYMAPS.us)).toBe(true);
    expect(isPreset(pad, PAD_KEYMAPS.jis)).toBe(false);
  });
  it("複数の機能が同じ音のキーを全部ふさぐときは、弾ける音を残す", () => {
    const mine = put(put(DEFAULT_KEYMAP, HALF, "KeyN"), HALF + 1, "KeyA");
    const pad = applyPreset(mine, PAD_KEYMAPS.us);
    expect(Object.values(pad)).toContain(slot("F3"));
    expect(Object.values(pad).filter((value) => value === HALF || value === HALF + 1)).toHaveLength(1);
    expect(isPreset(pad, PAD_KEYMAPS.us)).toBe(true);
  });
  it("弾き方の説明は、選んでいるプリセットで決める", () => {
    const name = (code: string) => code;
    expect(keymapGuide(removeSlot(DEFAULT_KEYMAP, DOWN), name)).not.toBeNull();
    expect(keymapGuide(SYMBOL_KEYMAP, name)?.[2]).toEqual({
      keys: ["KeyQ〜KeyP", "BracketLeft", "BracketRight"],
      sound: "C4〜G5の白鍵",
    });
    expect(keymapGuide(PAD_KEYMAPS.jis, name)?.[0]).toEqual({ keys: ["KeyZ〜IntlRo"], sound: "C3から右へ半音ずつ" });
    expect(keymapGuide(removeSlot(PIANO_KEYMAP, 0), name)).toBeNull();
  });
});

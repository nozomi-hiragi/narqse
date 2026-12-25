import { describe, expect, it } from "vitest";
import {
  actionOf,
  applyPreset,
  assignKey,
  DEFAULT_KEYMAP,
  keymapGuide,
  keymapSchema,
  NOTE_SLOTS,
  PIANO_KEYMAP,
  PRESETS,
  rejectReason,
  sameNotes,
  slotOf,
  SYMBOL_KEYMAP,
} from "./keymap";

describe("割り当て", () => {
  it("使っていないキーは、そのまま割り当てる", () => {
    const { keymap, swapped } = assignKey(DEFAULT_KEYMAP, 0, "Comma");
    expect(keymap[0]).toBe("Comma");
    expect(swapped).toBeNull();
    expect(DEFAULT_KEYMAP[0]).toBe("KeyZ");
  });
  it("使っているキーは入れ替える", () => {
    const { keymap, swapped } = assignKey(DEFAULT_KEYMAP, 0, "KeyX");
    expect(swapped).toBe(1);
    expect([keymap[0], keymap[1]]).toEqual(["KeyX", "KeyZ"]);
    expect(assignKey(DEFAULT_KEYMAP, 0, "KeyZ")).toEqual({ keymap: DEFAULT_KEYMAP, swapped: null });
  });
  it("キーなしにできる。キーなしの音に使用中のキーを移すと、元の音がキーなしになる", () => {
    const cleared = assignKey(DEFAULT_KEYMAP, 0, null).keymap;
    expect(cleared[0]).toBeNull();
    expect(keymapSchema.safeParse(assignKey(cleared, 1, null).keymap).success).toBe(true);
    const moved = assignKey(DEFAULT_KEYMAP, 36, "KeyZ");
    expect([moved.keymap[36], moved.keymap[0], moved.swapped]).toEqual(["KeyZ", null, 0]);
  });
  it("使えないキーは割り当てない", () => {
    const blocked = [
      "Space", "Enter", "NumpadEnter", "Escape", "Tab", "ArrowUp", "ControlRight", "AltLeft",
      "MetaLeft", "CapsLock", "F1", "F12", "Lang1", "Lang2", "Convert", "NonConvert", "KanaMode", "",
    ];
    for (const code of blocked) {
      expect(rejectReason(code), code).not.toBeNull();
      expect(assignKey(DEFAULT_KEYMAP, 0, code).keymap).toBe(DEFAULT_KEYMAP);
    }
    for (const code of ["KeyF", "IntlRo", "IntlYen", "Digit1", "Numpad5", "Backspace", "ShiftLeft", "ShiftRight", "Slash"]) {
      expect(rejectReason(code), code).toBeNull();
    }
  });
});

describe("検証と表示名", () => {
  it("用意した配置は通り、壊れた配置は通らない", () => {
    for (const preset of PRESETS) expect(keymapSchema.safeParse(preset.keymap).success).toBe(true);
    const bad = [
      PIANO_KEYMAP.slice(1),
      [...PIANO_KEYMAP.slice(0, -1), "KeyZ"],
      [...PIANO_KEYMAP.slice(0, -1), "Space"],
      [...PIANO_KEYMAP.slice(0, -1), 1],
      { notes: [] },
    ];
    for (const value of bad) expect(keymapSchema.safeParse(value).success).toBe(false);
  });
});

describe("機能とプリセット", () => {
  it("キーから音や機能を引く", () => {
    expect(slotOf("KeyZ", DEFAULT_KEYMAP)).toBe(0);
    expect(slotOf("Comma", DEFAULT_KEYMAP)).toBeNull();
    expect(actionOf("ShiftLeft", DEFAULT_KEYMAP)).toEqual({ type: "shift", semitones: -12 });
    expect(actionOf("ShiftRight", DEFAULT_KEYMAP)).toEqual({ type: "shift", semitones: 12 });
    expect(actionOf("Backspace", DEFAULT_KEYMAP)).toEqual({ type: "reset" });
    expect(actionOf("KeyZ", DEFAULT_KEYMAP)).toBeNull();
    expect(actionOf("Comma", DEFAULT_KEYMAP)).toBeNull();
    expect(assignKey(DEFAULT_KEYMAP, NOTE_SLOTS + 2, "Comma").keymap[NOTE_SLOTS + 2]).toBe("Comma");
  });
  it("記号の配置はG5まで", () => {
    expect([29, 30, 31, 32].map((slot) => SYMBOL_KEYMAP[slot])).toEqual(["BracketLeft", "Equal", "BracketRight", null]);
  });
  it("プリセットは、利用者の機能のキーを残す。音が使うキーの機能は外す", () => {
    let mine = assignKey(DEFAULT_KEYMAP, NOTE_SLOTS + 2, "Comma").keymap;
    mine = assignKey(mine, NOTE_SLOTS + 3, "BracketLeft").keymap;
    expect(applyPreset(mine, PIANO_KEYMAP).slice(NOTE_SLOTS)).toEqual(["ShiftLeft", "ShiftRight", "Comma", "BracketLeft", "Backspace"]);
    const symbols = applyPreset(mine, SYMBOL_KEYMAP);
    expect(symbols.slice(NOTE_SLOTS)).toEqual(["ShiftLeft", "ShiftRight", "Comma", null, "Backspace"]);
    expect(sameNotes(symbols, SYMBOL_KEYMAP)).toBe(true);
    expect(keymapSchema.safeParse(symbols).success).toBe(true);
  });
  it("弾き方の説明は、音だけで決める", () => {
    const name = (code: string) => code;
    expect(keymapGuide(assignKey(DEFAULT_KEYMAP, NOTE_SLOTS, null).keymap, name)).not.toBeNull();
    expect(keymapGuide(SYMBOL_KEYMAP, name)?.[2]).toEqual({
      keys: ["KeyQ〜KeyP", "BracketLeft", "BracketRight"],
      sound: "C4〜G5の白鍵",
    });
    expect(keymapGuide(assignKey(PIANO_KEYMAP, 0, null).keymap, name)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  assignKey,
  DEFAULT_KEYMAP,
  keymapSchema,
  keyName,
  PIANO_KEYMAP,
  PRESETS,
  rejectReason,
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
      "Space", "Enter", "NumpadEnter", "Escape", "Tab", "ArrowUp", "ShiftLeft", "ControlRight", "AltLeft",
      "MetaLeft", "CapsLock", "F1", "F12", "Lang1", "Lang2", "Convert", "NonConvert", "KanaMode", "Slash", "",
    ];
    for (const code of blocked) {
      expect(rejectReason(code), code).not.toBeNull();
      expect(assignKey(DEFAULT_KEYMAP, 0, code).keymap).toBe(DEFAULT_KEYMAP);
    }
    for (const code of ["KeyF", "IntlRo", "IntlYen", "Digit1", "Numpad5", "Backspace"]) {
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
  it("刻印の表があればその文字、なければcodeから作る", () => {
    expect(keyName("KeyA")).toBe("A");
    expect(keyName("KeyA", new Map([["KeyA", "q"]]))).toBe("Q");
    expect(keyName("Digit1")).toBe("1");
    expect(keyName("Comma", null)).toBe(",");
    expect(keyName("IntlYen")).toBe("¥");
    expect(keyName("Numpad3")).toBe("テンキー3");
    expect(keyName("Backspace")).toBe("Backspace");
  });
});

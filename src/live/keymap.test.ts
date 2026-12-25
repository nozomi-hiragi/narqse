import { describe, expect, it } from "vitest";
import {
  assignKey,
  DEFAULT_KEYMAP,
  keymapSchema,
  keyName,
  LOWER_KEYMAP,
  PRESETS,
  rejectReason,
} from "./keymap";

describe("割り当て", () => {
  it("使っていないキーは、そのまま割り当てる", () => {
    const { keymap, swapped } = assignKey(DEFAULT_KEYMAP, 0, "KeyQ");
    expect(keymap[0]).toBe("KeyQ");
    expect(swapped).toBeNull();
    expect(DEFAULT_KEYMAP[0]).toBe("KeyA");
  });
  it("使っているキーは入れ替える", () => {
    const { keymap, swapped } = assignKey(DEFAULT_KEYMAP, 0, "KeyX");
    expect(swapped).toBe(9);
    expect([keymap[0], keymap[9]]).toEqual(["KeyX", "KeyA"]);
    expect(assignKey(DEFAULT_KEYMAP, 0, "KeyA")).toEqual({ keymap: DEFAULT_KEYMAP, swapped: null });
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
    for (const preset of PRESETS) expect(keymapSchema.safeParse(preset).success).toBe(true);
    const bad = [
      LOWER_KEYMAP.slice(1),
      [...LOWER_KEYMAP.slice(0, 9), "KeyZ"],
      [...LOWER_KEYMAP.slice(0, 9), "Space"],
      [...LOWER_KEYMAP.slice(0, 9), 1],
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

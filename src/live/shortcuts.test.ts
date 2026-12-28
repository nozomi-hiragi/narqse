import { describe, expect, it } from "vitest";
import {
  assignStroke,
  defaultShortcuts,
  parseShortcuts,
  resetCommand,
  SHORTCUT_COMMANDS,
  strokeLabel,
  strokeOf,
  strokeProblem,
  type KeyLike,
} from "./shortcuts";

const press = (key: string, code: string, mods: Partial<KeyLike> = {}) =>
  strokeOf({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe("キーの読み取り", () => {
  it("日本語入力中でも、位置から同じキーにする", () => {
    expect(press("　", "Space")).toBe("Space");
    expect(press("Process", "Space")).toBe("Space");
    expect(press("ち", "KeyA")).toBe("a");
    expect(press("Process", "KeyZ", { ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+z");
    expect(press("、", "Comma")).toBe(",");
    expect(press("Process", "Period")).toBe(".");
    expect(press("Ω", "KeyZ", { altKey: true })).toBe("Alt+z");
    expect(press("!", "Digit1", { altKey: true, shiftKey: true })).toBe("Alt+Shift+1");
  });
  it("記号はShiftを付けず、英字と名前のキーは残す", () => {
    expect(press("?", "Slash", { shiftKey: true })).toBe("?");
    expect(press("Z", "KeyZ", { shiftKey: true, metaKey: true })).toBe("Shift+Meta+z");
    expect(press("Home", "Home", { shiftKey: true })).toBe("Shift+Home");
    expect(press("Shift", "ShiftLeft", { shiftKey: true })).toBeNull();
  });
  it("表示名。「+」のキーも扱える", () => {
    expect(strokeLabel("Shift+Meta+z", true)).toBe("⇧⌘Z");
    expect(strokeLabel("Ctrl++", false)).toBe("Ctrl++");
  });
});

describe("割り当て", () => {
  const base = defaultShortcuts(false);
  it("ほかの操作のキーは移し、同じ操作で重なれば1つにする", () => {
    const moved = assignStroke(base, "settings", 0, "Ctrl+z");
    expect([moved.settings, moved.undo]).toEqual([["Ctrl+z"], []]);
    expect(assignStroke(base, "redo", 1, "Ctrl+Shift+z").redo).toEqual(["Ctrl+Shift+z"]);
    const back = resetCommand(moved, "undo", false);
    expect([back.shortcuts.undo, back.shortcuts.settings]).toEqual([["Ctrl+z"], []]);
    expect(back.taken).toEqual([{ id: "settings", stroke: "Ctrl+z" }]);
  });
  it("使えないキー", () => {
    const both = ["Escape", "Tab", "Shift+Enter", "Shift+ArrowUp", "Backspace", "F5", "Process", "Ctrl+Space", "あ"];
    for (const mac of [true, false]) {
      for (const stroke of both) expect(strokeProblem(stroke, mac), stroke).not.toBeNull();
    }
    for (const stroke of ["Ctrl+w", "Ctrl+Shift+t", "Ctrl+1", "Ctrl++", "Meta+k"]) {
      expect(strokeProblem(stroke, false), stroke).not.toBeNull();
    }
    for (const stroke of ["Meta+q", "Meta+h", "Meta+-"]) expect(strokeProblem(stroke, true), stroke).not.toBeNull();
    expect(strokeProblem("Shift+Space", true)).toBeNull();
    expect(strokeProblem("Ctrl+w", true)).toBeNull();
  });
  it("初期値はどれも使える", () => {
    for (const mac of [true, false]) {
      for (const { defaults } of SHORTCUT_COMMANDS) {
        for (const stroke of defaults(mac)) expect(strokeProblem(stroke, mac), stroke).toBeNull();
      }
    }
  });
});

describe("保存した値の読み込み", () => {
  const base = defaultShortcuts(false);
  it("壊れた操作は初期値にし、ほかは残す", () => {
    for (const value of [null, 1, "x", []]) expect(parseShortcuts(value, false)).toEqual(base);
    const read = parseShortcuts({ play: ["p"], undo: ["Escape"], redo: ["a", "b", "c"], help: [], old: ["x"] }, false);
    expect(read).toEqual({ ...base, play: ["p"], help: [] });
  });
  it("重なりは保存した値を優先し、その中では先の操作を優先する", () => {
    // playは保存していない操作。初期値のSpaceは、保存したundoが使う
    const read = parseShortcuts({ undo: ["Space"], redo: ["Space", "?"] }, false);
    expect([read.play, read.undo, read.redo, read.help]).toEqual([[], ["Space"], ["?"], []]);
  });
});

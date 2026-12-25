import { describe, expect, it } from "vitest";
import { capRejectReason, initialKind, keyName, keyPositions, offBoardCodes } from "./keyboards";
import { PRESETS } from "./keymap";

describe("キーボードの絵", () => {
  it("どの組み合わせでも、キーは1つずつで、重ならず、絵の幅に収まる", () => {
    for (const kind of ["us", "jis"] as const) {
      const codes = keyPositions(kind, "row").map((key) => key.code).sort();
      expect(new Set(codes).size).toBe(codes.length);
      for (const stagger of ["row", "column", "grid"] as const) {
        const keys = keyPositions(kind, stagger);
        expect(keys.map((key) => key.code).sort()).toEqual(codes);
        const width = stagger === "column" ? 16 : 15;
        for (const [index, a] of keys.entries()) {
          expect(a.x >= 0 && a.x + a.width <= width + 1e-9, `${kind} ${stagger} ${a.code}`).toBe(true);
          for (const b of keys.slice(index + 1)) {
            const overlaps =
              a.x < b.x + b.width - 1e-9 && b.x < a.x + a.width - 1e-9 &&
              a.y < b.y + (b.height ?? 1) - 1e-9 && b.y < a.y + (a.height ?? 1) - 1e-9;
            expect(overlaps, `${kind} ${stagger} ${a.code} ${b.code}`).toBe(false);
          }
        }
      }
    }
  });
  it("格子は列がそろい、縦ずれは左右に分かれて列ごとに下がる", () => {
    const at = (stagger: "grid" | "column", code: string) =>
      keyPositions("jis", stagger).find((key) => key.code === code)!;
    expect(["Digit1", "KeyQ", "KeyA", "KeyZ"].map((code) => at("grid", code).x)).toEqual([1, 1, 1, 1]);
    expect([at("grid", "IntlYen").x, at("grid", "Backspace").x, at("grid", "ShiftRight").x]).toEqual([13, 14, 14]);
    expect(at("column", "KeyY").x - at("column", "KeyT").x).toBe(2);
    expect(at("column", "KeyE").y).toBe(1);
    expect(at("column", "KeyQ").y).toBeCloseTo(1.45);
    expect(at("column", "BracketLeft").y).toBeCloseTo(1.45);
  });
  it("用意した配置のキーは、どちらの絵にもある", () => {
    for (const { keymap } of PRESETS) {
      expect(offBoardCodes(keymap, "us")).toEqual([]);
      expect(offBoardCodes(keymap, "jis")).toEqual([]);
    }
  });
  it("絵にないキーと、置けないキー", () => {
    expect(offBoardCodes(["IntlYen", "Numpad1", "KeyA", null], "us")).toEqual(["IntlYen", "Numpad1"]);
    expect(offBoardCodes(["Backquote", "IntlYen"], "jis")).toEqual(["Backquote"]);
    expect(capRejectReason("Backquote", "us")).toBeNull();
    expect(capRejectReason("Backquote", "jis")).not.toBeNull();
    expect(capRejectReason("Enter", "jis")).not.toBeNull();
    expect(capRejectReason("ContextMenu", "us")).not.toBeNull();
    expect(capRejectReason("ShiftLeft", "jis")).toBeNull();
    expect(capRejectReason("Numpad1", "jis")).toBeNull();
  });
  it("種類の初期値は、言語で決める", () => {
    expect(initialKind("ja")).toBe("jis");
    expect(initialKind("ja-JP")).toBe("jis");
    expect(initialKind("en-US")).toBe("us");
    expect(initialKind("")).toBe("us");
  });
});

describe("キーの名前", () => {
  it("記号は種類の表から", () => {
    expect(keyName("KeyA", "us")).toBe("A");
    expect(keyName("Digit1", "us")).toBe("1");
    expect(keyName("BracketLeft", "us")).toBe("[");
    expect(keyName("BracketLeft", "jis")).toBe("@");
    expect(keyName("Equal", "jis")).toBe("^");
    expect(keyName("ShiftLeft", "us")).toBe("左Shift");
    expect(keyName("ShiftRight", "jis")).toBe("右Shift");
    expect(keyName("Numpad3", "us")).toBe("テンキー3");
    expect(keyName("Backspace", "us")).toBe("Backspace");
  });
  it("刻印の表は、QWERTYと違うときだけ使う", () => {
    const qwerty = new Map([["KeyQ", "q"], ["BracketLeft", "["]]);
    expect(keyName("BracketLeft", "jis", qwerty)).toBe("@");
    const azerty = new Map([["KeyQ", "a"], ["KeyA", "q"]]);
    expect(keyName("KeyA", "us", azerty)).toBe("Q");
    expect(keyName("ShiftLeft", "us", azerty)).toBe("左Shift");
  });
});

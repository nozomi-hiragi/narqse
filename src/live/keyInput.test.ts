import { describe, expect, it } from "vitest";
import { createKeyInput, offsetLabel, type KeyStroke } from "./keyInput";
import { KEY_SETS } from "./playKind";
import { DEFAULT_KEYMAP, NOTE_SLOTS, putSlot, removeSlot, type Keymap } from "./keymap";

const stroke = (code: string, extra: Partial<KeyStroke> = {}): KeyStroke => ({
  code, shiftKey: code.startsWith("Shift"), ctrlKey: false, altKey: false, metaKey: false, repeat: false, ...extra,
});
const SHIFT = { shiftKey: true };
/** 半音の上げ下げを、カンマとピリオドに置く。 */
/** その音や機能を、code のキーだけに置く。 */
const only = (keymap: Keymap, slot: number, code: string) => putSlot(removeSlot(keymap, slot), slot, code).keymap;

const KEYMAP = only(only(DEFAULT_KEYMAP, NOTE_SLOTS + 2, "Comma"), NOTE_SLOTS + 3, "Period");

describe("弾くときのキー", () => {
  it("オクターブと半音を変えて鳴らす", () => {
    const input = createKeyInput();
    expect(input.keydown(stroke("KeyZ"), KEYMAP).pitch).toBe("C3");
    input.keydown(stroke("ShiftRight"), KEYMAP);
    input.keyup({ code: "ShiftRight", shiftKey: false });
    input.keydown(stroke("Period"), KEYMAP);
    expect(input.offset()).toBe(13);
    expect(input.keydown(stroke("KeyZ"), KEYMAP)).toMatchObject({ used: true, base: "C3", pitch: "C#4" });
    expect(input.keydown(stroke("Digit0"), KEYMAP)).toMatchObject({ used: true, base: "B5", pitch: "C7" });
    input.keydown(stroke("Comma"), KEYMAP);
    expect(input.offset()).toBe(12);
  });
  it("いちばん低くても高くても、置いた音は全部鳴る", () => {
    const input = createKeyInput();
    input.setOffset(-24);
    expect(input.keydown(stroke("KeyZ"), KEYMAP).pitch).toBe("C1");
    input.setOffset(24);
    const top = only(KEYMAP, 36, "Slash");
    expect(input.keydown(stroke("Slash"), top).pitch).toBe("C8");
  });
  it("押しっぱなしのくり返しでは変えない。±24で止まる", () => {
    const input = createKeyInput();
    input.keydown(stroke("Period"), KEYMAP);
    input.keydown(stroke("Period", { repeat: true }), KEYMAP);
    expect(input.offset()).toBe(1);
    for (let i = 0; i < 3; i++) {
      input.keydown(stroke("ShiftRight"), KEYMAP);
      input.keyup({ code: "ShiftRight", shiftKey: false });
    }
    expect(input.offset()).toBe(24);
  });
  it("覚えているShiftのkeydownは無視し、両方押してkeyupが欠けても離せる", () => {
    const input = createKeyInput();
    input.keydown(stroke("ShiftLeft"), KEYMAP);
    input.keydown(stroke("ShiftRight"), KEYMAP);
    input.keydown(stroke("ShiftLeft"), KEYMAP);
    expect(input.offset()).toBe(0);
    // 左のkeyupが届かず、右だけ届く
    expect(input.keyup({ code: "ShiftRight", shiftKey: false })).toEqual(["ShiftRight", "ShiftLeft"]);
    input.keydown(stroke("ShiftLeft"), KEYMAP);
    expect(input.offset()).toBe(-12);
    expect(input.keydown(stroke("KeyZ"), KEYMAP).released).toEqual(["ShiftLeft"]);
  });
  it("Shift+Tabや矢印、⌘との組み合わせに使ったら、高さを戻す", () => {
    for (const next of [stroke("Tab", SHIFT), stroke("ArrowRight", SHIFT), stroke("KeyZ", { ...SHIFT, metaKey: true })]) {
      const input = createKeyInput();
      input.keydown(stroke("ShiftLeft"), KEYMAP);
      expect(input.offset()).toBe(-12);
      expect(input.keydown(next, KEYMAP).used).toBe(false);
      expect(input.offset()).toBe(0);
    }
  });
  it("⌘⇧Zは、どちらを先に押しても高さを変えない", () => {
    const shiftFirst = createKeyInput();
    shiftFirst.keydown(stroke("ShiftLeft"), KEYMAP);
    shiftFirst.keydown(stroke("MetaLeft", { ...SHIFT, metaKey: true }), KEYMAP);
    shiftFirst.keydown(stroke("KeyZ", { ...SHIFT, metaKey: true }), KEYMAP);
    expect(shiftFirst.offset()).toBe(0);
    const metaFirst = createKeyInput();
    metaFirst.keydown(stroke("MetaLeft", { metaKey: true }), KEYMAP);
    expect(metaFirst.keydown(stroke("ShiftLeft", { metaKey: true }), KEYMAP).used).toBe(false);
    metaFirst.keydown(stroke("KeyZ", { ...SHIFT, metaKey: true }), KEYMAP);
    expect(metaFirst.offset()).toBe(0);
  });
  it("Shiftを押したままでも鳴り、途中で高さを変えても離せる", () => {
    const input = createKeyInput();
    input.keydown(stroke("ShiftRight"), KEYMAP);
    expect(input.keydown(stroke("KeyZ", SHIFT), KEYMAP).pitch).toBe("C4");
    input.keydown(stroke("Period", SHIFT), KEYMAP);
    expect(input.keyup({ code: "KeyZ", shiftKey: true })).toEqual(["KeyZ"]);
    expect(input.offset()).toBe(13);
    input.resetOffset();
    expect(input.offset()).toBe(0);
  });
  it("元の高さに戻すキー。Shiftに置いてショートカットに使ったら、戻す前の高さになる", () => {
    const input = createKeyInput();
    input.keydown(stroke("Period"), KEYMAP);
    expect(input.keydown(stroke("Backspace"), KEYMAP)).toMatchObject({ used: true, reset: true, pitch: null });
    expect(input.keydown(stroke("Backspace", { repeat: true }), KEYMAP).reset).toBe(false);
    input.resetOffset("Backspace");
    expect(input.offset()).toBe(0);
    const keymap = only(KEYMAP, NOTE_SLOTS + 4, "ShiftLeft");
    input.keydown(stroke("Period"), keymap);
    expect(input.keydown(stroke("ShiftLeft"), keymap).reset).toBe(true);
    input.resetOffset("ShiftLeft");
    input.keydown(stroke("Tab", SHIFT), keymap);
    expect(input.offset()).toBe(1);
  });
  it("Shiftに音を置いたときは、離したことにできる", () => {
    const keymap = only(DEFAULT_KEYMAP, 0, "ShiftLeft");
    const input = createKeyInput();
    expect(input.keydown(stroke("ShiftLeft"), keymap).pitch).toBe("C3");
    expect(input.releaseShifts()).toEqual(["ShiftLeft"]);
  });
  it("高さの言い方", () => {
    expect([0, 12, -24, 1, -11, 13, -13, 6].map(offsetLabel)).toEqual([
      "±0", "+1オクターブ", "-2オクターブ", "+半音1", "-半音11", "+1オクターブ+半音1",
      "-1オクターブ-半音1", "+半音6",
    ]);
  });
});

describe("押している間だけ", () => {
  const down = (input: ReturnType<typeof createKeyInput>, code: string, extra: Partial<KeyStroke> = {}, keymap = KEYMAP) =>
    input.keydown(stroke(code, extra), keymap, "hold");
  const up = (input: ReturnType<typeof createKeyInput>, code: string, shiftKey = false) =>
    input.keyup({ code, shiftKey });

  it("押している間だけ効く。左右同時は足し合わせ、くり返しでは増えない", () => {
    const input = createKeyInput();
    down(input, "ShiftLeft");
    down(input, "ShiftLeft", { repeat: true });
    expect(input.offset()).toBe(-12);
    down(input, "ShiftRight");
    expect(input.offset()).toBe(0);
    up(input, "ShiftLeft", true);
    expect(input.offset()).toBe(12);
    up(input, "ShiftRight");
    expect(input.offset()).toBe(0);
    // Shift以外のキーも同じ
    down(input, "Period");
    down(input, "Period", { repeat: true });
    expect(input.offset()).toBe(1);
    up(input, "Period");
    expect(input.offset()).toBe(0);
  });
  it("鳴っている音は、高さを戻したあとも同じキーで離せる", () => {
    const input = createKeyInput();
    down(input, "ShiftRight");
    expect(down(input, "KeyZ", SHIFT).pitch).toBe("C4");
    expect(up(input, "ShiftRight")).toEqual(["ShiftRight"]);
    expect(up(input, "KeyZ")).toEqual(["KeyZ"]);
    expect(down(input, "KeyZ").pitch).toBe("C3");
  });
  it("Shiftを押したままの数字と記号も、同じキーの音に高さを足す", () => {
    const keymap = only(KEYMAP, 30, "Slash");
    const input = createKeyInput();
    down(input, "ShiftRight", {}, keymap);
    expect(down(input, "Digit1", SHIFT, keymap)).toMatchObject({ used: true, base: "D5", pitch: "D6" });
    expect(down(input, "Slash", SHIFT, keymap)).toMatchObject({ used: true, base: "F#5", pitch: "F#6" });
  });
  it("keyupが届かなくても、shiftKeyがfalseのイベントや解除で戻る", () => {
    const input = createKeyInput();
    down(input, "ShiftLeft");
    down(input, "Period", SHIFT);
    down(input, "KeyZ");
    // Shiftだけ離れたとみなす
    expect(input.offset()).toBe(1);
    input.releaseHolds();
    expect(input.offset()).toBe(0);
    down(input, "ShiftLeft");
    expect(input.releaseShifts()).toEqual(["ShiftLeft"]);
    expect(input.offset()).toBe(0);
    down(input, "Period");
    down(input, "Period", { repeat: true });
    input.releaseHolds();
    down(input, "Period", { repeat: true });
    expect(input.offset()).toBe(0);
  });
  it("もとの高さに足す。元の高さに戻すキーは、もとの高さだけを0にする", () => {
    const input = createKeyInput();
    input.setOffset(12);
    down(input, "Period");
    expect([input.offset(), input.base()]).toEqual([13, 12]);
    input.setOffset(input.base() - 12);
    expect(input.offset()).toBe(1);
    input.setOffset(12);
    expect(down(input, "Backspace").reset).toBe(true);
    input.resetOffset("Backspace");
    expect([input.offset(), input.base()]).toEqual([1, 0]);
  });
  it("±24の端でも、離すと正しく戻る", () => {
    const input = createKeyInput();
    input.setOffset(24);
    down(input, "ShiftRight");
    expect(input.offset()).toBe(24);
    up(input, "ShiftRight");
    expect(input.offset()).toBe(24);
    input.setOffset(-18);
    down(input, "ShiftLeft");
    expect(input.offset()).toBe(-24);
    up(input, "ShiftLeft");
    expect(input.offset()).toBe(-18);
  });
});

describe("ファンクションキー", () => {
  it("置いてあるキーだけ使い、Ctrl、Alt、⌘と一緒のときは通す", () => {
    const input = createKeyInput();
    const keymap = only(DEFAULT_KEYMAP, 0, "F4");
    expect(input.keydown(stroke("F4"), keymap)).toMatchObject({ used: true, pitch: "C3" });
    expect(input.keydown(stroke("F5"), keymap).used).toBe(false);
    for (const extra of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      expect(input.keydown(stroke("F4", extra), keymap).used).toBe(false);
    }
  });
});

describe("コードとドラムの番号", () => {
  it("番号を返し、機能の番号の始まりを変えられる", () => {
    const input = createKeyInput();
    const { defaults, actionBase } = KEY_SETS.chord;
    expect(input.keydown(stroke("KeyQ"), defaults, "step", actionBase)).toMatchObject({ used: true, slot: 10 });
    expect(input.keydown(stroke("ShiftRight"), defaults, "step", actionBase)).toMatchObject({ used: true, slot: null });
    expect(input.offset()).toBe(12);
    expect(input.keydown(stroke("Backspace"), defaults, "step", actionBase).reset).toBe(true);
    expect(input.keydown(stroke("KeyZ"), defaults, "step", actionBase)).toMatchObject({ used: false, slot: null });
  });
  it("単音でも番号を返す", () => {
    const input = createKeyInput();
    expect(input.keydown(stroke("KeyZ"), DEFAULT_KEYMAP)).toMatchObject({ slot: 0, pitch: "C3" });
  });
});

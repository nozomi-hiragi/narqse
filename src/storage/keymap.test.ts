import { describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYMAP, NOTE_SLOTS, PIANO_KEYMAP } from "../live/keymap";
import { createKeyboardStore, createKeymapStore, KEYBOARD_KEY, KEYMAP_KEY } from "./keymap";

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[KEYMAP_KEY, initial]]);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("キー配置の保存", () => {
  it("変えたら保存して知らせ、次に開くと読める", () => {
    const storage = memory();
    const store = createKeymapStore(storage);
    expect(store.get()).toEqual(DEFAULT_KEYMAP);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.set(PIANO_KEYMAP);
    off();
    store.set(PIANO_KEYMAP);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(createKeymapStore(storage).get()).toEqual(PIANO_KEYMAP);
  });
  it("壊れている、重複、使えないキーは初期値にする", () => {
    const duplicated = [...PIANO_KEYMAP.slice(0, -1), "KeyZ"];
    const blocked = [...PIANO_KEYMAP.slice(0, -1), "Space"];
    for (const raw of ["{", "null", "[]", JSON.stringify(duplicated), JSON.stringify(blocked)]) {
      expect(createKeymapStore(memory(raw)).get()).toEqual(DEFAULT_KEYMAP);
    }
  });
  it("前の形（10個の配列）は初期値にする", () => {
    const old = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyZ", "KeyX"];
    expect(createKeymapStore(memory(JSON.stringify(old))).get()).toEqual(DEFAULT_KEYMAP);
  });
  it("音だけの前の配置は、機能を足して読む", () => {
    const notes = PIANO_KEYMAP.slice(0, NOTE_SLOTS);
    expect(createKeymapStore(memory(JSON.stringify(notes))).get()).toEqual(PIANO_KEYMAP);
    const four = PIANO_KEYMAP.slice(0, -1);
    expect(createKeymapStore(memory(JSON.stringify(four))).get()).toEqual(PIANO_KEYMAP);
    // 補うキーが使われていたら、キーなしにする
    const used = ["Backspace", ...notes.slice(1)];
    expect(createKeymapStore(memory(JSON.stringify(used))).get()).toEqual([...used, "ShiftLeft", "ShiftRight", null, null, null]);
    const broken = [...notes.slice(0, -1), "Space"];
    expect(createKeymapStore(memory(JSON.stringify(broken))).get()).toEqual(DEFAULT_KEYMAP);
  });
  it("読み書きできなくても、その場では使える", () => {
    const fail = () => {
      throw new Error("使えない");
    };
    for (const storage of [null, { getItem: fail, setItem: fail }]) {
      const store = createKeymapStore(storage);
      expect(store.get()).toEqual(DEFAULT_KEYMAP);
      store.set(PIANO_KEYMAP);
      expect(store.get()).toEqual(PIANO_KEYMAP);
    }
  });
});

describe("キーボードの見せ方の保存", () => {
  it("選んでいなければ言語で決め、選んだら残る", () => {
    const storage = memory();
    const store = createKeyboardStore(storage, "ja-JP");
    expect(store.get()).toEqual({ kind: "jis", stagger: "row", press: "step" });
    store.set({ kind: "us", stagger: "grid", press: "hold" });
    expect(createKeyboardStore(storage, "ja").get()).toEqual({ kind: "us", stagger: "grid", press: "hold" });
  });
  it("無い項目や壊れた項目だけ、初期値にする", () => {
    const load = (raw: string) => {
      const storage = memory();
      storage.setItem(KEYBOARD_KEY, raw);
      return createKeyboardStore(storage, "en-US").get();
    };
    expect(load('{"stagger":"column"}')).toEqual({ kind: "us", stagger: "column", press: "step" });
    expect(load('{"kind":"jis","stagger":"wave","press":"hold"}')).toEqual({ kind: "jis", stagger: "row", press: "hold" });
    expect(load('{"press":"toggle"}')).toEqual({ kind: "us", stagger: "row", press: "step" });
    for (const raw of ["{", '"jis"', "null"]) expect(load(raw)).toEqual({ kind: "us", stagger: "row", press: "step" });
  });
});

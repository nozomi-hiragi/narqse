import { describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYMAP, fromList, NOTE_SLOTS, PAD_KEYMAPS, PIANO_KEYMAP, SLOT_NAMES, type Keymap } from "../live/keymap";
import { KEY_SETS } from "../live/playKind";
import { createKeyboardStore, createKeymapStore, KEYBOARD_KEY, KEYMAP_KEY } from "./keymap";

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[KEYMAP_KEY, initial]]);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

/** 前の形の配列にする。 */
const list = (keymap: Keymap) =>
  SLOT_NAMES.map((_, slot) => Object.keys(keymap).find((code) => keymap[code] === slot) ?? null);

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
    const duplicated = [...list(PIANO_KEYMAP).slice(0, -1), "KeyZ"];
    const blocked = [...list(PIANO_KEYMAP).slice(0, -1), "Space"];
    const values = [duplicated, blocked, [], { Space: 0 }, { KeyA: 99 }];
    for (const raw of ["{", "null", ...values.map((value) => JSON.stringify(value))]) {
      expect(createKeymapStore(memory(raw)).get()).toEqual(DEFAULT_KEYMAP);
    }
  });
  it("前の形（10個の配列）は初期値にする", () => {
    const old = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyZ", "KeyX"];
    expect(createKeymapStore(memory(JSON.stringify(old))).get()).toEqual(DEFAULT_KEYMAP);
  });
  it("前の形（音37個、機能まで42個の配列）を読む", () => {
    const load = (value: unknown) => createKeymapStore(memory(JSON.stringify(value))).get();
    const notes = list(PIANO_KEYMAP).slice(0, NOTE_SLOTS);
    expect(list(PIANO_KEYMAP)).toHaveLength(42);
    expect(load(list(PIANO_KEYMAP))).toEqual(PIANO_KEYMAP);
    expect(load(notes)).toEqual(PIANO_KEYMAP);
    expect(load(list(PIANO_KEYMAP).slice(0, -1))).toEqual(PIANO_KEYMAP);
    // 補うキーが使われていたら、キーなしにする
    const used = ["Backspace", ...notes.slice(1)];
    expect(load(used)).toEqual(fromList([...used, "ShiftLeft", "ShiftRight", null, null, null]));
    expect(load([...notes.slice(0, -1), "Space"])).toEqual(DEFAULT_KEYMAP);
  });
  it("同じ音がいくつものキーにある配置も読む", () => {
    const storage = memory();
    createKeymapStore(storage).set(PAD_KEYMAPS.jis);
    expect(createKeymapStore(storage).get()).toEqual(PAD_KEYMAPS.jis);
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

describe("コードとドラムのキー配置の保存", () => {
  it("単音とは別の場所に覚える", () => {
    const storage = memory();
    const chord = createKeymapStore(storage, "chord");
    expect(chord.get()).toEqual(KEY_SETS.chord.defaults);
    chord.set({ KeyZ: 0, KeyX: 19, KeyC: 100 });
    expect(createKeymapStore(storage, "chord").get()).toEqual({ KeyZ: 0, KeyX: 19, KeyC: 100 });
    expect(storage.getItem("narqse:keymap:chord")).not.toBeNull();
    expect(createKeymapStore(storage).get()).toEqual(DEFAULT_KEYMAP);
    expect(createKeymapStore(storage, "drum").get()).toEqual(KEY_SETS.drum.defaults);
  });
  it("無い番号や置けないキーがあれば初期値にする。空の配置は残す", () => {
    const load = (kind: "chord" | "drum", value: unknown) => {
      const storage = memory();
      storage.setItem(`${KEYMAP_KEY}:${kind}`, JSON.stringify(value));
      return createKeymapStore(storage, kind).get();
    };
    for (const value of [{ KeyA: 7 }, { KeyA: 105 }, { Space: 0 }, ["KeyA"], null]) {
      expect(load("chord", value)).toEqual(KEY_SETS.chord.defaults);
    }
    for (const value of [{ KeyA: 13 }, { KeyA: 100 }]) expect(load("drum", value)).toEqual(KEY_SETS.drum.defaults);
    expect(load("drum", {})).toEqual({});
    // 音が4つだった版の配置は、そのまま読める
    const old = { KeyF: 0, KeyJ: 0, KeyD: 1, KeyK: 1, KeyS: 2, KeyL: 2, KeyA: 3, Semicolon: 3 };
    expect(load("drum", old)).toEqual(old);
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

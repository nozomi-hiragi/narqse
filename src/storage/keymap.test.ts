import { describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYMAP, PIANO_KEYMAP } from "../live/keymap";
import { createKeymapStore, KEYMAP_KEY } from "./keymap";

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
    const blocked = [...PIANO_KEYMAP.slice(0, -1), "Slash"];
    for (const raw of ["{", "null", "[]", JSON.stringify(duplicated), JSON.stringify(blocked)]) {
      expect(createKeymapStore(memory(raw)).get()).toEqual(DEFAULT_KEYMAP);
    }
  });
  it("前の形（10個の配列）は初期値にする", () => {
    const old = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyZ", "KeyX"];
    expect(createKeymapStore(memory(JSON.stringify(old))).get()).toEqual(DEFAULT_KEYMAP);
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

import { describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYMAP, LOWER_KEYMAP } from "../live/keymap";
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
    store.set(LOWER_KEYMAP);
    off();
    store.set(LOWER_KEYMAP);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(createKeymapStore(storage).get()).toEqual(LOWER_KEYMAP);
  });
  it("壊れている、重複、使えないキーは初期値にする", () => {
    const duplicated = [...LOWER_KEYMAP.slice(0, 9), "KeyZ"];
    const blocked = [...LOWER_KEYMAP.slice(0, 9), "Slash"];
    for (const raw of ["{", "null", "[]", JSON.stringify(duplicated), JSON.stringify(blocked)]) {
      expect(createKeymapStore(memory(raw)).get()).toEqual(DEFAULT_KEYMAP);
    }
  });
  it("読み書きできなくても、その場では使える", () => {
    const fail = () => {
      throw new Error("使えない");
    };
    for (const storage of [null, { getItem: fail, setItem: fail }]) {
      const store = createKeymapStore(storage);
      expect(store.get()).toEqual(DEFAULT_KEYMAP);
      store.set(LOWER_KEYMAP);
      expect(store.get()).toEqual(LOWER_KEYMAP);
    }
  });
});

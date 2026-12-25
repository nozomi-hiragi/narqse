import { describe, expect, it } from "vitest";
import { defaultShortcuts } from "../live/shortcuts";
import { createShortcutsStore, SHORTCUTS_KEY } from "./shortcuts";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("ショートカットキーの保存", () => {
  it("変えたら、次に開くと読める。壊れていれば初期値", () => {
    const storage = memory();
    const next = { ...defaultShortcuts(true), settings: ["Meta+,"] };
    createShortcutsStore(storage, true).set(next);
    expect(createShortcutsStore(storage, true).get()).toEqual(next);
    storage.setItem(SHORTCUTS_KEY, "{");
    expect(createShortcutsStore(storage, true).get()).toEqual(defaultShortcuts(true));
  });
});

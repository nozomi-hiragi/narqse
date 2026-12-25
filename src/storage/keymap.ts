import { DEFAULT_KEYMAP, keymapSchema, type Keymap } from "../live/keymap";
import { defaultStorage, type SongStorage } from "./autosave";

export const KEYMAP_KEY = "narqse:keymap";

function load(storage: SongStorage | null): Keymap {
  try {
    const raw = storage?.getItem(KEYMAP_KEY);
    if (raw == null) return DEFAULT_KEYMAP;
    const result = keymapSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : DEFAULT_KEYMAP;
  } catch {
    return DEFAULT_KEYMAP;
  }
}

/** 今のキー配置。変えると保存して、購読している画面に知らせる。 */
export function createKeymapStore(storage: SongStorage | null = defaultStorage()) {
  let keymap = load(storage);
  const listeners = new Set<() => void>();
  return {
    get: (): Keymap => keymap,
    set(next: Keymap): void {
      keymap = next;
      try {
        storage?.setItem(KEYMAP_KEY, JSON.stringify(next));
      } catch {
        // 保存できなくても、ページを開いている間は使える
      }
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

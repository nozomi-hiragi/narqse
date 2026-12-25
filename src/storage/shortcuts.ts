import { defaultShortcuts, parseShortcuts, type Shortcuts } from "../live/shortcuts";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const SHORTCUTS_KEY = "narqse:shortcuts";

/** 今のショートカットキー。初期値はMacかどうかで違う。 */
export function createShortcutsStore(storage: SongStorage | null = defaultStorage(), mac = false) {
  return createStore<Shortcuts>(storage, SHORTCUTS_KEY, defaultShortcuts(mac), (value) => parseShortcuts(value, mac));
}

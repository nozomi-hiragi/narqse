import { z } from "zod";
import { initialKind, type KeyboardKind, type Stagger } from "../live/keyboards";
import type { PressMode } from "../live/keyInput";
import { DEFAULT_KEYMAP, keymapSchema, NOTE_SLOTS, withDefaultActions, type Keymap } from "../live/keymap";
import { defaultStorage, type SongStorage } from "./autosave";

export const KEYMAP_KEY = "narqse:keymap";

export const KEYBOARD_KEY = "narqse:keyboard";

/** 1つの値を保存する入れ物。変えると保存して、購読している画面に知らせる。 */
export function createStore<T>(storage: SongStorage | null, key: string, initial: T, parse: (value: unknown) => T | undefined) {
  const load = () => {
    try {
      const raw = storage?.getItem(key);
      return raw == null ? initial : (parse(JSON.parse(raw)) ?? initial);
    } catch {
      return initial;
    }
  };
  let current = load();
  const listeners = new Set<() => void>();
  return {
    get: (): T => current,
    set(next: T): void {
      current = next;
      try {
        storage?.setItem(key, JSON.stringify(next));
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

/** 今のキー配置。 */
export function createKeymapStore(storage: SongStorage | null = defaultStorage()) {
  return createStore<Keymap>(storage, KEYMAP_KEY, DEFAULT_KEYMAP, (value) => {
    // 機能が増える前の配置には、足りない機能を補う
    const list = Array.isArray(value) && value.length >= NOTE_SLOTS ? withDefaultActions(value) : value;
    return keymapSchema.safeParse(list).data;
  });
}

/** キーボードの絵の見せ方と、上げ下げのキーの効き方。 */
export interface KeyboardView {
  kind: KeyboardKind;
  stagger: Stagger;
  press: PressMode;
}

/** 選んでいる設定。選んでいない、または壊れた項目は、種類は言語から、ずれ方は横ずれ、効き方は押すたびにする。 */
export function createKeyboardStore(
  storage: SongStorage | null = defaultStorage(),
  language: string = globalThis.navigator?.language ?? "",
) {
  const initial: KeyboardView = { kind: initialKind(language), stagger: "row", press: "step" };
  const schema = z.object({
    kind: z.enum(["us", "jis"]).catch(initial.kind),
    stagger: z.enum(["row", "column", "grid"]).catch(initial.stagger),
    press: z.enum(["step", "hold"]).catch(initial.press),
  });
  return createStore<KeyboardView>(storage, KEYBOARD_KEY, initial, (value) => schema.safeParse(value).data);
}

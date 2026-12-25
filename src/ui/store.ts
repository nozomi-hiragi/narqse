import { useSyncExternalStore } from "react";
import { defaultStorage } from "../storage/autosave";

export interface Store<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
}

/** 画面の部品どうしで分け合う値。key を渡すと、ブラウザに覚えておく。 */
export function createStore<T extends string | number | boolean>(initial: T, key?: string, parse?: (text: string) => T | null): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  if (key && parse) {
    try {
      const text = defaultStorage()?.getItem(key);
      if (text != null) value = parse(text) ?? initial;
    } catch {
      // 読めなければ、最初の値で始める
    }
  }
  return {
    get: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      try {
        if (key) defaultStorage()?.setItem(key, String(next));
      } catch {
        // 保存できなくても、ページを開いている間は使える
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

import { useSyncExternalStore } from "react";
import { keyName } from "../live/keyboards";
import type { PlayKind } from "../live/playKind";
import { createKeyboardStore, createKeymapStore } from "../storage/keymap";

/** 鍵盤とキー配置の画面で共有する、弾き方ごとの今のキー配置。 */
export const keymapStores: Record<PlayKind, ReturnType<typeof createKeymapStore>> = {
  note: createKeymapStore(),
  chord: createKeymapStore(undefined, "chord"),
  drum: createKeymapStore(undefined, "drum"),
};

/** 単音の配置。ヘルプもこれを見る。 */
export const keymapStore = keymapStores.note;

export function useKeymap(kind: PlayKind = "note") {
  const store = keymapStores[kind];
  return useSyncExternalStore(store.subscribe, store.get);
}

export const keyboardStore = createKeyboardStore();

export function useKeyboardView() {
  return useSyncExternalStore(keyboardStore.subscribe, keyboardStore.get);
}

type Layout = ReadonlyMap<string, string> | null;
let layout: Layout = null;
let asked = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  // 刻印の表は1回だけ聞く。使えないブラウザでは、codeから作った名前のままにする
  if (!asked) {
    asked = true;
    const keyboard = (navigator as { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }).keyboard;
    void keyboard?.getLayoutMap?.().then(
      (map) => {
        layout = map;
        for (const each of [...listeners]) each();
      },
      () => {},
    );
  }
  return () => {
    listeners.delete(listener);
  };
}

function useKeyLayout(): Layout {
  return useSyncExternalStore(subscribe, () => layout);
}

/** 画面に出すキーの名前を作る。選んでいるキーボードと、その刻印に合わせる。 */
export function useKeyName(): (code: string) => string {
  const { kind } = useKeyboardView();
  const layout = useKeyLayout();
  return (code) => keyName(code, kind, layout);
}

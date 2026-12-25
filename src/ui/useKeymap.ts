import { useSyncExternalStore } from "react";
import { createKeymapStore } from "../storage/keymap";

/** 鍵盤とヘルプで共有する、今のキー配置。 */
export const keymapStore = createKeymapStore();

export function useKeymap() {
  return useSyncExternalStore(keymapStore.subscribe, keymapStore.get);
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

export function useKeyLayout(): Layout {
  return useSyncExternalStore(subscribe, () => layout);
}

import { useSyncExternalStore } from "react";
import { createChordStore } from "../storage/chords";

/** 鍵盤とキー配置の画面で共有する、登録したコード。 */
export const chordStore = createChordStore();

export function useChords() {
  return useSyncExternalStore(chordStore.subscribe, chordStore.get);
}

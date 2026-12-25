import { useSyncExternalStore } from "react";
import { z } from "zod";
import { INITIAL_PICK, type Pick } from "../live/chordPicker";
import { CHORD_TYPES } from "../live/chords";
import { defaultStorage, type SongStorage } from "../storage/autosave";
import { createChordStore } from "../storage/chords";
import { createStore } from "../storage/keymap";

/** 鍵盤とキー配置の画面で共有する、登録したコード。 */
export const chordStore = createChordStore();

export function useChords() {
  return useSyncExternalStore(chordStore.subscribe, chordStore.get);
}

/** 「全部のコード」で選んでいるもの。覚えておくのは、ルート、種類、「もっと見る」だけ。 */
export function createPickStore(storage: SongStorage | null = defaultStorage()) {
  const schema = z.object({ root: z.int().min(0).max(11), type: z.enum(CHORD_TYPES), more: z.boolean() });
  return createStore<Pick>(storage, "narqse:chord-pick", INITIAL_PICK, (value) => {
    const saved = schema.safeParse(value).data;
    return saved && { ...INITIAL_PICK, ...saved };
  });
}
export const pickStore = createPickStore();
export const usePick = () => useSyncExternalStore(pickStore.subscribe, pickStore.get);

/** コードの画面の出し方。fit はおすすめ（キーに合うコードと自分のコード）、all は全部のコード。 */
export type ChordView = "fit" | "all";
export const chordViewStore = createStore<ChordView>(defaultStorage(), "narqse:chord-view", "fit", (value) =>
  value === "fit" || value === "all" ? value : undefined,
);
export const useChordView = () => useSyncExternalStore(chordViewStore.subscribe, chordViewStore.get);

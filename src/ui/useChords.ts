import { useSyncExternalStore } from "react";
import { z } from "zod";
import { INITIAL_PICK, pickerKeymap, type Pick } from "../live/chordPicker";
import { CHORD_TYPES } from "../live/chords";
import type { PlayKind } from "../live/playKind";
import { defaultStorage, type SongStorage } from "../storage/autosave";
import { createChordStore } from "../storage/chords";
import { createStore } from "../storage/keymap";
import { keymapStores, useKeymap } from "./useKeymap";

/** 鍵盤とキー配置の画面で共有する、登録したコード。 */
export const chordStore = createChordStore();

export function useChords() {
  return useSyncExternalStore(chordStore.subscribe, chordStore.get);
}

/** 「コードを選ぶ」で選んでいるもの。覚えておくのは、ルート、種類、「もっと見る」だけ。 */
export function createPickStore(storage: SongStorage | null = defaultStorage()) {
  const schema = z.object({ root: z.int().min(0).max(11), type: z.enum(CHORD_TYPES), more: z.boolean() });
  return createStore<Pick>(storage, "narqse:chord-pick", INITIAL_PICK, (value) => {
    const saved = schema.safeParse(value).data;
    return saved && { ...INITIAL_PICK, ...saved };
  });
}
export const pickStore = createPickStore();
export const usePick = () => useSyncExternalStore(pickStore.subscribe, pickStore.get);

/** コードの画面の出し方。fit は曲に合うコード（キーに合うコードと自分のコード）、all はコードを選ぶ。 */
export type ChordView = "fit" | "all";
export const chordViewStore = createStore<ChordView>(defaultStorage(), "narqse:chord-view", "fit", (value) =>
  value === "fit" || value === "all" ? value : undefined,
);
export const useChordView = () => useSyncExternalStore(chordViewStore.subscribe, chordViewStore.get);

/** 今の弾き方で、キーを押したときに使う配置。「コードを選ぶ」の間は固定の配置。 */
export const playedKeymap = (kind: PlayKind) =>
  kind === "chord" && chordViewStore.get() === "all"
    ? pickerKeymap(pickStore.get().more, keymapStores.chord.get())
    : keymapStores[kind].get();

/** playedKeymap の、画面に出す方。 */
export function usePlayedKeymap(kind: PlayKind) {
  const keymap = useKeymap(kind);
  const view = useChordView();
  const { more } = usePick();
  return kind === "chord" && view === "all" ? pickerKeymap(more, keymap) : keymap;
}

import { z } from "zod";
import { chordBeatSchema, type ChordBeat } from "../core/song";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const CHORD_BEATS_KEY = "narqse:chord-beats";
/** 覚えておく刻みの数。 */
export const CHORD_BEATS_MAX = 50;

/** 自分で保存した、コードの刻み。コードの何番目の音かで覚えるので、どのコードでも使える。 */
export function createChordBeatStore(storage: SongStorage | null = defaultStorage()) {
  // 1つが壊れていても、ほかの刻みは残す
  const schema = z.array(chordBeatSchema.nullable().catch(null));
  return createStore<readonly ChordBeat[]>(storage, CHORD_BEATS_KEY, [], (value) =>
    schema.safeParse(value).data?.filter((each) => each !== null),
  );
}

/** 「マイ刻み 1」から順に、使っていない名前。 */
export function nextChordBeatName(saved: readonly ChordBeat[]): string {
  const used = new Set(saved.map(({ name }) => name));
  let n = 1;
  while (used.has(`マイ刻み ${n}`)) n++;
  return `マイ刻み ${n}`;
}

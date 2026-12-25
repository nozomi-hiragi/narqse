import { benderSchema, DEFAULT_BENDER, type BenderSettings } from "../live/bender";
import { defaultStorage, type SongStorage } from "./autosave";
import { createStore } from "./keymap";

export const BENDER_KEY = "narqse:bender";

/** ベンダーの割り当てと効き方。壊れていたら初期値にする。 */
export function createBenderStore(storage: SongStorage | null = defaultStorage()) {
  return createStore<BenderSettings>(storage, BENDER_KEY, DEFAULT_BENDER, (value) => benderSchema.safeParse(value).data);
}

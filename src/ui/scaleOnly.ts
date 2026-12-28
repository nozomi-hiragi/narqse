import type { NotePart } from "../core/song";
import { defaultStorage } from "../storage/autosave";
import { createStore, useStore } from "./store";

const parse = (text: string) => text === "1" || text === "true";

/** 「ドレミだけ表示」だった版で選んだもの。選んでいなければ、スケールの音だけを出す。 */
function firstValue(): boolean {
  try {
    const old = defaultStorage()?.getItem("narqse:major-only");
    return old == null || parse(old);
  } catch {
    return true;
  }
}

/** 「スケールのみ」の設定。メロディとベースで別々に、ブラウザに覚えておく。 */
export const scaleOnlyStores = {
  melody: createStore<boolean>(firstValue(), "narqse:scale-only-melody", parse),
  bass: createStore<boolean>(firstValue(), "narqse:scale-only-bass", parse),
} as const;

export function useScaleOnly(part: NotePart): [boolean, (on: boolean) => void] {
  return [useStore(scaleOnlyStores[part]), scaleOnlyStores[part].set];
}

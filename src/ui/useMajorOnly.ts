import { createStore, useStore } from "./store";

/** 「ドレミだけ表示」の設定。メニューとメロディの両方から変えられる。ブラウザに覚えておく。 */
// 低い画面では、選んだことがない人には黒鍵の行を畳んで出し、全部の行が見えるようにする
const lowScreen = typeof window !== "undefined" && window.matchMedia?.("(min-width: 801px) and (max-height: 820px)").matches;
export const majorOnlyStore = createStore<boolean>(lowScreen, "narqse:major-only", (text) => text === "1" || text === "true");

export function useMajorOnly(): [boolean, (on: boolean) => void] {
  return [useStore(majorOnlyStore), majorOnlyStore.set];
}

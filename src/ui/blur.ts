import type { MouseEvent } from "react";

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
export const blurOnMouse = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

/** ポインターを離してから、そのクリックが届くまでの時間（ms）。 */
const CLICK_MS = 100;
/** 離したあとの描き直しが終わった時刻。終わるまでは Infinity。描き直しが長引いても、続くクリックを取り違えないため。 */
let released = -Infinity;
if (typeof window !== "undefined") {
  window.addEventListener("pointerup", () => {
    released = Infinity;
    setTimeout(() => { released = performance.now(); });
  }, true);
}

/**
 * キーボードや読み上げソフトからのクリックか。
 * detail が0でも、マウスを押したまま動かして離したクリックのことがある（Macなど）ので、離した直後なら除く。
 */
export const clickedByKey = (event: { detail: number; timeStamp: number }) =>
  event.detail === 0 && event.timeStamp - released > CLICK_MS;

/** 置いた音符をすぐにもう一度押したとき、消さずに残す時間（ms）。ダブルクリックや、マウスのボタンの跳ね返りで消えないように。 */
export const AGAIN_MS = 300;

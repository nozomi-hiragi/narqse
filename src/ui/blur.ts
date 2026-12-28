import type { MouseEvent } from "react";

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
export const blurOnMouse = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

/** ポインターを離してから、そのクリックが届くまでの時間（ms）。 */
const CLICK_MS = 100;
let released = -Infinity;
if (typeof window !== "undefined") {
  window.addEventListener("pointerup", (event) => { released = event.timeStamp; }, true);
}

/**
 * キーボードや読み上げソフトからのクリックか。
 * detail が0でも、マウスを押したまま動かして離したクリックのことがある（Macなど）ので、離した直後なら除く。
 */
export const clickedByKey = (event: { detail: number; timeStamp: number }) =>
  event.detail === 0 && event.timeStamp - released > CLICK_MS;

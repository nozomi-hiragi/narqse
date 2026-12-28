import type { MouseEvent } from "react";

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
export const blurOnMouse = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

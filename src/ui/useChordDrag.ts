import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { clickedByKey } from "./blur";
import { createEdgeScroll } from "./edgeScroll";

/** 指で長く押したと見なすまでの時間と、スクロールと見なす動き。 */
const LONG_PRESS_MS = 350;
const SLOP_PX = 10;
/** マウスでこれより動いたら、つかんで動かしたと見なす。 */
const MOVE_PX = 4;

/** start のコードの、頭から grab ステップの所をつかんで、to ステップへ持っていく。 */
export interface ChordMove {
  start: number;
  grab: number;
  to: number;
}

/** コードやキーの札を、つかんで動かす。cells はマスの入れ物、chip は札（data-start を持つ）。moving は今の行き先で、動かしていなければ null。 */
export function useChordDrag(
  scrollRef: RefObject<HTMLElement | null>,
  open: boolean,
  steps: number,
  drop: (move: ChordMove) => Promise<unknown>,
  { cells, chip: chipSelector }: { cells: string; chip: string },
) {
  const [moving, setMoving] = useState<ChordMove | null>(null);
  const latest = useRef({ open, steps, drop });
  latest.current = { open, steps, drop };
  const ref = useRef<ReturnType<typeof create>>(undefined);

  function create() {
    let held: { pointerId: number; start: number; grab: number; x: number; y: number; waiting: boolean; to: number | null } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let swallow = false;
    let x = 0;
    const stepAt = (at: number) => {
      const box = scrollRef.current!.querySelector(cells)!.getBoundingClientRect();
      const { steps } = latest.current;
      return Math.min(steps - 1, Math.max(0, Math.floor(((at - box.left) / box.width) * steps)));
    };
    const aim = () => {
      if (!held) return;
      const to = stepAt(x);
      if (to === held.to) return;
      held.to = to;
      setMoving({ start: held.start, grab: held.grab, to });
    };
    const edge = createEdgeScroll(aim);
    const stop = () => {
      clearTimeout(timer);
      edge.stop();
      held = null;
    };
    return {
      holding: () => held !== null && !held.waiting,
      cancel() {
        stop();
        setMoving(null);
      },
      down(event: PointerEvent<HTMLElement>) {
        swallow = false;
        const chip = (event.target as HTMLElement).closest<HTMLElement>(chipSelector);
        if (held || !chip || event.button !== 0 || !latest.current.open) return;
        const start = Number(chip.dataset.start);
        const touch = event.pointerType !== "mouse";
        held = {
          pointerId: event.pointerId, start, grab: Math.max(0, stepAt(event.clientX) - start), x: event.clientX, y: event.clientY,
          waiting: touch, to: null,
        };
        x = event.clientX;
        if (!touch) return;
        timer = setTimeout(() => {
          if (!held) return;
          held.waiting = false;
          aim();
        }, LONG_PRESS_MS);
      },
      move(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        const far = Math.hypot(event.clientX - held.x, event.clientY - held.y);
        if (held.waiting) {
          if (far > SLOP_PX) stop();
          return;
        }
        if (held.to === null && far <= MOVE_PX) return;
        x = event.clientX;
        edge.at(scrollRef.current, event.clientX, event.clientY);
        aim();
      },
      up(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        const { start, grab, to } = held;
        stop();
        if (to === null) return;
        swallow = true;
        void latest.current.drop({ start, grab, to }).finally(() => setMoving(null));
      },
      lost(event: globalThis.PointerEvent) {
        if (held?.pointerId !== event.pointerId) return;
        stop();
        setMoving(null);
      },
      /** 動かしたあとのクリックで、進行を選ぶ画面を開かない。 */
      click(event: MouseEvent<HTMLElement>) {
        if (!swallow || clickedByKey(event)) return;
        swallow = false;
        event.stopPropagation();
        event.preventDefault();
      },
    };
  }
  ref.current ??= create();
  const drag = ref.current;

  useEffect(() => {
    const element = scrollRef.current;
    const onTouchMove = (event: TouchEvent) => {
      if (drag.holding()) event.preventDefault();
    };
    window.addEventListener("pointermove", drag.move);
    window.addEventListener("pointerup", drag.up);
    window.addEventListener("pointercancel", drag.lost);
    element?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      drag.cancel();
      window.removeEventListener("pointermove", drag.move);
      window.removeEventListener("pointerup", drag.up);
      window.removeEventListener("pointercancel", drag.lost);
      element?.removeEventListener("touchmove", onTouchMove);
    };
  }, [drag, scrollRef]);

  return { moving, dragProps: { onPointerDown: drag.down, onClickCapture: drag.click } };
}

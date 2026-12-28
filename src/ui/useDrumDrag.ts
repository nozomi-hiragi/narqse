import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { clickedByKey } from "./blur";
import { createEdgeScroll } from "./edgeScroll";

/** 指で長く押したと見なすまでの時間と、スクロールと見なす動き。 */
const LONG_PRESS_MS = 350;
const SLOP_PX = 10;
/** マウスでこれより動いたら、つかんで動かしたと見なす。 */
const MOVE_PX = 4;

export interface DrumPlace {
  row: number;
  step: number;
}

interface Drag {
  pointerId: number;
  from: DrumPlace;
  to: DrumPlace;
  cell: HTMLElement;
  x: number;
  y: number;
  /** 指で押した直後。タップかスクロールか、まだ分からない。 */
  waiting: boolean;
  moved: boolean;
}

/** 付いているドラムのマスを、つかんで別のマスへ動かす。返す値を .body に付ける。 */
export function useDrumDrag(scrollRef: RefObject<HTMLElement | null>, open: boolean, drop: (from: DrumPlace, to: DrumPlace) => void) {
  const latest = useRef({ open, drop });
  latest.current = { open, drop };
  const ref = useRef<ReturnType<typeof create>>(undefined);

  function create() {
    let drag: Drag | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let swallow = false;
    let marked: HTMLElement | null = null;
    let last = { x: 0, y: 0 };
    const rows = () => [...(scrollRef.current?.querySelectorAll<HTMLElement>(".body > .row") ?? [])];
    const mark = (cell: HTMLElement | null) => {
      if (marked === cell) return;
      marked?.removeAttribute("data-drop");
      marked = cell;
      marked?.setAttribute("data-drop", "");
    };
    const placeAt = (x: number, y: number): { place: DrumPlace; cell: HTMLElement } | null => {
      const all = rows();
      const found = all.findIndex((row) => y < row.getBoundingClientRect().bottom);
      const row = found < 0 ? all.length - 1 : found;
      const cells = all[row]?.querySelector<HTMLElement>(".cells");
      if (!cells) return null;
      const box = cells.getBoundingClientRect();
      const count = cells.querySelectorAll(".cell").length;
      const step = Math.min(count - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * count)));
      return { place: { row, step }, cell: cells.querySelectorAll<HTMLElement>(".cell")[step]! };
    };
    const update = () => {
      if (!drag?.moved) return;
      const target = placeAt(last.x, last.y);
      if (!target) return;
      drag.to = target.place;
      mark(target.cell);
    };
    const edge = createEdgeScroll(update);
    const end = () => {
      clearTimeout(timer);
      edge.stop();
      mark(null);
      drag?.cell.removeAttribute("data-lift");
      drag = null;
    };
    return {
      end,
      holding: () => drag !== null && !drag.waiting,
      down(event: PointerEvent<HTMLElement>) {
        swallow = false;
        if (drag || event.button !== 0 || !latest.current.open) return;
        const cell = (event.target as HTMLElement).closest<HTMLElement>('.cell[aria-pressed="true"]');
        const at = cell && placeAt(event.clientX, event.clientY);
        if (!cell || !at) return;
        const touch = event.pointerType !== "mouse";
        const { pointerId, clientX: x, clientY: y } = event;
        drag = { pointerId, from: at.place, to: at.place, cell, x, y, waiting: touch, moved: false };
        if (touch) {
          timer = setTimeout(() => {
            if (!drag) return;
            drag.waiting = false;
            drag.cell.setAttribute("data-lift", "");
          }, LONG_PRESS_MS);
        }
      },
      move(event: globalThis.PointerEvent) {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const far = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
        if (drag.waiting) {
          if (far > SLOP_PX) end();
          return;
        }
        if (!drag.moved && far <= MOVE_PX) return;
        drag.moved = true;
        drag.cell.setAttribute("data-lift", "");
        last = { x: event.clientX, y: event.clientY };
        edge.at(scrollRef.current, last.x, last.y);
        update();
      },
      up(event: globalThis.PointerEvent) {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const { moved, from, to } = drag;
        end();
        if (!moved) return;
        swallow = true;
        if (from.row !== to.row || from.step !== to.step) latest.current.drop(from, to);
      },
      cancel(event: globalThis.PointerEvent) {
        if (drag?.pointerId === event.pointerId) end();
      },
      /** 動かしたあとのクリックで、マスを消さない。 */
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
    window.addEventListener("pointercancel", drag.cancel);
    element?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      drag.end();
      window.removeEventListener("pointermove", drag.move);
      window.removeEventListener("pointerup", drag.up);
      window.removeEventListener("pointercancel", drag.cancel);
      element?.removeEventListener("touchmove", onTouchMove);
    };
  }, [drag, scrollRef]);

  return { onPointerDown: drag.down, onClickCapture: drag.click };
}

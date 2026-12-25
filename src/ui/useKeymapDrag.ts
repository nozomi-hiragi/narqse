import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** 運んでいるもの。音や機能の番号か、置いてあるキー。 */
export type DragSource = { slot: number } | { code: string };
/** 落とした先。gap はキーボードの絵の中の、キーではない所。 */
export type DropTarget = { type: "key"; code: string } | { type: "gap" } | { type: "outside" };
export interface Drag {
  source: DragSource;
  x: number;
  y: number;
  target: DropTarget;
}

/** これだけ動いたら、ドラッグとみなす。 */
const START_DISTANCE = 5;
/** この幅より狭いと、横にスクロールする枠の中はドラッグしない（keymap.cssと合わせる）。 */
const SCROLLING = "(max-width: 639px)";

function targetAt(x: number, y: number): DropTarget {
  const element = document.elementFromPoint(x, y);
  const code = element?.closest<HTMLElement>("[data-cap]")?.dataset.cap;
  if (code) return { type: "key", code };
  return { type: element?.closest("[data-board]") ? "gap" : "outside" };
}

/** Pointer Eventsでのドラッグ。マウス、タッチ、ペンで同じように動く。 */
export function useKeymapDrag(onDrop: (source: DragSource, target: DropTarget) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const latest = useRef(onDrop);
  latest.current = onDrop;
  const session = useRef<{ active: boolean; cancelled: boolean; dispose(): void } | null>(null);
  // ドラッグの直後に届くclickで、選択が動かないようにする
  const dragged = useRef(false);

  const dispose = () => {
    session.current?.dispose();
    session.current = null;
    setDrag(null);
  };
  useEffect(() => () => session.current?.dispose(), []);

  const start = (source: DragSource) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || session.current) return;
    if (window.matchMedia(SCROLLING).matches && event.currentTarget.closest(".keymap-scroll")) return;
    const { pointerId, clientX, clientY } = event;

    const move = (moved: PointerEvent) => {
      const current = session.current;
      if (!current || moved.pointerId !== pointerId || current.cancelled) return;
      if (!current.active && Math.hypot(moved.clientX - clientX, moved.clientY - clientY) < START_DISTANCE) return;
      current.active = true;
      setDrag({ source, x: moved.clientX, y: moved.clientY, target: targetAt(moved.clientX, moved.clientY) });
    };
    const end = (ended: PointerEvent) => {
      const current = session.current;
      if (!current || ended.pointerId !== pointerId) return;
      dispose();
      if (!current.active) return;
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      if (!current.cancelled && ended.type === "pointerup") latest.current(source, targetAt(ended.clientX, ended.clientY));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    session.current = {
      active: false,
      cancelled: false,
      dispose() {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
      },
    };
  };

  /** ドラッグ中なら取りやめてtrue。 */
  const cancel = () => {
    const current = session.current;
    if (!current?.active || current.cancelled) return false;
    current.cancelled = true;
    setDrag(null);
    return true;
  };

  return { drag, start, cancel, dispose, justDragged: () => dragged.current };
}

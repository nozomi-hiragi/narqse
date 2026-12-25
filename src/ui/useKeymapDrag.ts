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
/** 枠の左右の端からこの幅に寄せたら、枠をスクロールする。 */
const EDGE = 40;
/** スクロールの速さ（px/秒）。 */
const SPEED = 600;

/** 枠のどちらの端に寄せているか。左なら-1、右なら1。 */
export function edgeDirection(x: number, y: number, frame: { left: number; right: number; top: number; bottom: number }) {
  if (y < frame.top || y > frame.bottom) return 0;
  // 少し外へ出ても続ける
  if (Math.abs(x - frame.left) <= EDGE) return -1;
  return Math.abs(x - frame.right) <= EDGE ? 1 : 0;
}

/** その位置にある端へ向かって、枠をスクロールする。動いたらtrue。 */
function scrollAt(x: number, y: number, distance: number): boolean {
  let moved = false;
  for (const frame of document.querySelectorAll(".keymap-scroll")) {
    const direction = edgeDirection(x, y, frame.getBoundingClientRect());
    if (direction === 0) continue;
    const before = frame.scrollLeft;
    frame.scrollLeft += direction * distance;
    moved ||= frame.scrollLeft !== before;
  }
  return moved;
}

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
  const session = useRef<{ active: boolean; cancelled: boolean; stopScroll(): void; dispose(): void } | null>(null);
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
    // はみ出している枠の中では、指やペンはスクロールに使う（押して選んで置く）。マウスはドラッグできる
    const frame = event.currentTarget.closest(".keymap-scroll");
    if (event.pointerType !== "mouse" && frame && frame.scrollWidth > frame.clientWidth) return;
    const { pointerId, clientX, clientY } = event;
    let point = { x: clientX, y: clientY };
    let animation = 0;
    const follow = () => setDrag({ source, ...point, target: targetAt(point.x, point.y) });
    // 端に寄せて止めていても、スクロールを続ける
    const autoScroll = (last: number) => (time: number) => {
      // 描画が止まっていたあとは、一度に大きく動かさない
      const elapsed = Math.min(50, Math.max(0, time - last));
      if (scrollAt(point.x, point.y, (SPEED * elapsed) / 1000)) follow();
      animation = requestAnimationFrame(autoScroll(time));
    };
    const stopScroll = () => cancelAnimationFrame(animation);

    const move = (moved: PointerEvent) => {
      const current = session.current;
      if (!current || moved.pointerId !== pointerId || current.cancelled) return;
      if (!current.active && Math.hypot(moved.clientX - clientX, moved.clientY - clientY) < START_DISTANCE) return;
      if (!current.active) animation = requestAnimationFrame(autoScroll(performance.now()));
      current.active = true;
      point = { x: moved.clientX, y: moved.clientY };
      follow();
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
      stopScroll,
      dispose() {
        stopScroll();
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
    current.stopScroll();
    setDrag(null);
    return true;
  };

  return { drag, start, cancel, dispose, justDragged: () => dragged.current };
}

/** 1つの箱の中の指を追う。中の [data-value] を押したり、滑らせて移ったりする。 */
import { lockPoint, slideAmount, upDistance, type Point } from "./slide";
import type { Turn } from "./turn";

export type Kind = "note" | "chord" | "drum";
/** 上向きの移動量を受け取る。nullは、動かしていた指が離れた。 */
export type OnSlide = (up: number | null) => void;

export interface FingerHandlers {
  /** 指が、その鍵やドラムに入った。音の指は、ここで次の音へ移す。 */
  enter(finger: string, value: number, kind: Kind): void;
  /** 指が、鳴らしている音から外れた（離れたときも呼ぶ）。 */
  leave(finger: string): void;
  /** 上下の動きを使うときだけ返す。動くたびに読む。 */
  slide?(): OnSlide | null;
  turn?(): Turn;
}

interface Finger {
  target: HTMLElement | null;
  start: Point;
  /** 鍵やマスから触れ始めた指だけが、上下の動きを使える。 */
  note: boolean;
}

const kindOf = (element: HTMLElement | null): Kind => ((element?.dataset.kind as Kind | undefined) ?? "note");
const mark = (element: HTMLElement) => `${kindOf(element)}:${element.dataset.value}`;

export function trackFingers(box: HTMLElement, handlers: FingerHandlers) {
  const fingers = new Map<number, Finger>();
  let slider: { id: number; report: OnSlide } | null = null;

  /** 同じ音のマスは、全部を光らせる。 */
  function paint(): void {
    const down = new Set([...fingers.values()].flatMap(({ target }) => (target ? [mark(target)] : [])));
    for (const element of box.querySelectorAll<HTMLElement>("[data-value]")) {
      element.setAttribute("data-held", String(down.has(mark(element))));
    }
  }

  function endSlide(): void {
    slider?.report(null);
    slider = null;
  }

  function move(event: PointerEvent): void {
    const state = fingers.get(event.pointerId);
    if (!state) return;
    let point: Point = { x: event.clientX, y: event.clientY };
    const report = state.note ? (handlers.slide?.() ?? null) : null;
    if (report) {
      const turn = handlers.turn?.() ?? "none";
      const amount = slideAmount(upDistance(turn, state.start, point));
      // 効かせる指は1本だけ。先に大きく動かした指
      if (!slider && amount !== 0) slider = { id: event.pointerId, report };
      if (slider?.id === event.pointerId) report(amount);
      point = lockPoint(turn, state.start, point);
    }
    const hit = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>("[data-value]") ?? null;
    const target = hit && box.contains(hit) ? hit : null;
    const previous = state.target;
    if (previous === target) return;
    state.target = target;
    const finger = String(event.pointerId);
    // ドラムは叩いたら終わりなので、外れても知らせない
    if (previous && kindOf(previous) !== "drum" && (!target || kindOf(target) === "drum")) handlers.leave(finger);
    if (target) handlers.enter(finger, Number(target.dataset.value), kindOf(target));
    paint();
  }

  function down(event: PointerEvent): void {
    event.preventDefault();
    box.setPointerCapture(event.pointerId);
    const state: Finger = { target: null, start: { x: event.clientX, y: event.clientY }, note: false };
    fingers.set(event.pointerId, state);
    move(event);
    state.note = state.target !== null && kindOf(state.target) !== "drum";
  }

  function lift(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) return;
    // 先に音を止める。逆にすると、離す直前に元の高さへ戻るのが聞こえる
    handlers.leave(String(event.pointerId));
    if (slider?.id === event.pointerId) endSlide();
    paint();
  }

  /** 指を全部忘れる。音を止めるのは、呼ぶ側。 */
  function releaseAll(): void {
    fingers.clear();
    endSlide();
    paint();
  }

  const listeners = { pointerdown: down, pointermove: move, pointerup: lift, pointercancel: lift } as const;
  for (const [type, listener] of Object.entries(listeners)) box.addEventListener(type, listener as EventListener);

  return {
    releaseAll,
    dispose(): void {
      releaseAll();
      for (const [type, listener] of Object.entries(listeners)) box.removeEventListener(type, listener as EventListener);
    },
  };
}

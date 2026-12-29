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

/** 四角で囲んでいる所。.body の中の位置（px）。 */
export interface DrumBox {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Handlers {
  open: boolean;
  /** 今選んでいる音。 */
  chosen: readonly DrumPlace[];
  /** Shiftを押しながら押した所の音を、選択に足すか外す。音のない所ならnull。 */
  toggle(place: DrumPlace | null): void;
  /** 四角に入った音を選ぶ。 */
  choose(places: readonly DrumPlace[]): void;
  box(box: DrumBox | null): void;
  drop(from: DrumPlace, to: DrumPlace): void;
  dropAll(by: { step: number; row: number }): void;
}

/**
 * 付いているドラムのマスを、つかんで別のマスへ動かす。Shiftを押しながらのドラッグは、四角で囲んで選ぶ。
 * 返す値を .body に付ける。
 */
export function useDrumDrag(scrollRef: RefObject<HTMLElement | null>, handlers: Handlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const ref = useRef<ReturnType<typeof create>>(undefined);

  function create() {
    let drag: Drag | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let swallow = false;
    let marked: HTMLElement[] = [];
    /** 四角で囲み始めた所。.body の中の位置（px）。 */
    let frame: { pointerId: number; x: number; y: number; clientX: number; clientY: number; place: DrumPlace | null; moved: boolean } | null = null;
    const body = () => scrollRef.current?.querySelector<HTMLElement>(".body");
    let last = { x: 0, y: 0 };
    const rows = () => [...(scrollRef.current?.querySelectorAll<HTMLElement>(".body > .row") ?? [])];
    const mark = (cells: HTMLElement[]) => {
      if (marked.length === cells.length && marked.every((cell, i) => cell === cells[i])) return;
      for (const cell of marked) cell.removeAttribute("data-drop");
      marked = cells;
      for (const cell of marked) cell.setAttribute("data-drop", "");
    };
    const cellAt = ({ row, step }: DrumPlace) => rows()[row]?.querySelectorAll<HTMLElement>(".cells .cell")[step];
    const same = (a: DrumPlace, b: DrumPlace) => a.row === b.row && a.step === b.step;
    /** つかんだ音と一緒に動く全部。選んでいない音をつかんだら、それだけ。 */
    const group = (from: DrumPlace) => (latest.current.chosen.some((each) => same(each, from)) ? latest.current.chosen : [from]);
    /** 四角に少しでも入っている音を選ぶ。 */
    const enclose = () => {
      const base = body()?.getBoundingClientRect();
      if (!frame || !base) return;
      const to = { x: last.x - base.left, y: last.y - base.top };
      const box = { left: Math.min(frame.x, to.x), top: Math.min(frame.y, to.y), width: Math.abs(to.x - frame.x), height: Math.abs(to.y - frame.y) };
      latest.current.box(box);
      const [left, top] = [box.left + base.left, box.top + base.top];
      const places = rows().flatMap((element, row) => {
        const line = element.getBoundingClientRect();
        if (line.bottom <= top || line.top >= top + box.height) return [];
        return [...element.querySelectorAll<HTMLElement>(".cells .cell")].flatMap((cell, step) => {
          if (cell.getAttribute("aria-pressed") !== "true") return [];
          const at = cell.getBoundingClientRect();
          return at.left < left + box.width && at.right > left ? [{ row, step }] : [];
        });
      });
      latest.current.choose(places);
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
      if (frame) enclose();
      if (!drag?.moved) return;
      const target = placeAt(last.x, last.y);
      if (!target) return;
      const { from } = drag;
      const all = group(from);
      if (all.length === 1) {
        drag.to = target.place;
        mark([target.cell]);
        return;
      }
      // 形を崩さずに動かし、端に当たったら全部をそこで止める
      const inside = (by: number, places: readonly number[], count: number) => Math.min(count - 1 - Math.max(...places), Math.max(-Math.min(...places), by));
      const step = inside(target.place.step - from.step, all.map((each) => each.step), target.cell.parentElement!.querySelectorAll(".cell").length);
      const row = inside(target.place.row - from.row, all.map((each) => each.row), rows().length);
      drag.to = { row: from.row + row, step: from.step + step };
      mark(all.flatMap((each) => cellAt({ row: each.row + row, step: each.step + step }) ?? []));
    };
    const edge = createEdgeScroll(update);
    let lifted: HTMLElement[] = [];
    const lift = () => {
      if (!drag || lifted.length > 0) return;
      lifted = group(drag.from).flatMap((place) => cellAt(place) ?? []);
      for (const cell of lifted) cell.setAttribute("data-lift", "");
    };
    const end = () => {
      clearTimeout(timer);
      edge.stop();
      mark([]);
      for (const cell of lifted) cell.removeAttribute("data-lift");
      lifted = [];
      drag = null;
      if (frame) latest.current.box(null);
      frame = null;
    };
    return {
      end,
      holding: () => drag !== null && !drag.waiting,
      down(event: PointerEvent<HTMLElement>) {
        swallow = false;
        if (drag || frame || event.button !== 0 || !latest.current.open) return;
        const target = event.target as HTMLElement;
        const cell = target.closest<HTMLElement>('.cell[aria-pressed="true"]');
        const base = body()?.getBoundingClientRect();
        if (event.shiftKey && event.pointerType === "mouse" && base && !target.closest(".label")) {
          const { pointerId, clientX, clientY } = event;
          const place = (cell && placeAt(clientX, clientY)?.place) || null;
          frame = { pointerId, x: clientX - base.left, y: clientY - base.top, clientX, clientY, place, moved: false };
          return;
        }
        const at = cell && placeAt(event.clientX, event.clientY);
        // 選んでいない所を押したら、選択をやめる
        if (!at || !latest.current.chosen.some((each) => same(each, at.place))) latest.current.choose([]);
        if (!cell || !at) return;
        const touch = event.pointerType !== "mouse";
        const { pointerId, clientX: x, clientY: y } = event;
        drag = { pointerId, from: at.place, to: at.place, cell, x, y, waiting: touch, moved: false };
        if (touch) {
          timer = setTimeout(() => {
            if (!drag) return;
            drag.waiting = false;
            lift();
          }, LONG_PRESS_MS);
        }
      },
      move(event: globalThis.PointerEvent) {
        if (frame?.pointerId === event.pointerId) {
          if (!frame.moved && Math.hypot(event.clientX - frame.clientX, event.clientY - frame.clientY) <= MOVE_PX) return;
          frame.moved = true;
          last = { x: event.clientX, y: event.clientY };
          edge.at(scrollRef.current, last.x, last.y);
          enclose();
          return;
        }
        if (!drag || drag.pointerId !== event.pointerId) return;
        const far = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
        if (drag.waiting) {
          if (far > SLOP_PX) end();
          return;
        }
        if (!drag.moved && far <= MOVE_PX) return;
        drag.moved = true;
        lift();
        last = { x: event.clientX, y: event.clientY };
        edge.at(scrollRef.current, last.x, last.y);
        update();
      },
      up(event: globalThis.PointerEvent) {
        if (frame?.pointerId === event.pointerId) {
          const { moved, place } = frame;
          end();
          // このあとのクリックで、マスを付けたり消したりしない
          swallow = true;
          if (!moved) latest.current.toggle(place);
          return;
        }
        if (!drag || drag.pointerId !== event.pointerId) return;
        const { moved, from, to } = drag;
        const many = group(from).length > 1;
        end();
        if (!moved) return;
        swallow = true;
        if (same(from, to)) return;
        if (many) latest.current.dropAll({ step: to.step - from.step, row: to.row - from.row });
        else latest.current.drop(from, to);
      },
      cancel(event: globalThis.PointerEvent) {
        if (drag?.pointerId === event.pointerId || frame?.pointerId === event.pointerId) end();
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

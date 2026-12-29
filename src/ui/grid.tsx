import {
  memo, type CSSProperties, useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
} from "react";
import { STEPS_PER_BAR, STEPS_PER_BEAT, type VolumeTarget } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { createEdgeScroll } from "./edgeScroll";
import { barMark, barName, barNumber, inBar, usePhase } from "./phase";
import { useRange } from "./range";
import { RangeMark, SpareBars } from "./RangeMark";

export function stepName(step: number, phase: number): string {
  const at = inBar(step, phase);
  const beat = Math.floor(at / STEPS_PER_BEAT) + 1;
  return `${barName(step, phase)} ${beat}拍目 ${(at % STEPS_PER_BEAT) + 1}`;
}

/** phase は、曲の頭が1小節目の頭から数えて何マス目か。 */
export function cellClass(step: number, phase: number): string {
  if (inBar(step, phase) === 0) return "cell bar-start";
  if (inBar(step, phase) % STEPS_PER_BEAT === 0) return "cell beat-start";
  return "cell";
}

export function columns(steps: number) {
  return { gridTemplateColumns: `repeat(${steps}, minmax(0, 1fr))` };
}

/**
 * マス目の台。1マスが狭くなりすぎないように、長い曲は横にスクロールする。
 * 曲の外は、始まりか終わりの印をつかんでいる間だけ出す。その間は、マスの幅が変わらないように止めておく。
 */
export function Sheet({ steps, children }: { steps: number; children: ReactNode }) {
  const { held } = useRange();
  const before = held?.side === "start" ? held.room : 0;
  const after = held?.side === "end" ? held.room : 0;
  const total = before + steps + after;
  const style = {
    minWidth: `calc(var(--label) + ${total * (held?.width ?? 26)}px)`,
    ...(held && { width: `calc(var(--label) + ${total * held.width}px)` }),
    "--step-w": held ? `${held.width}px` : `calc((100% - var(--label)) / ${total})`,
    "--before": before,
    "--after": after,
  } as CSSProperties;
  return <div className="sheet" style={style}>{children}</div>;
}

/** 利用者が自分で横に動かしたあと、再生列を追いかけるのを休む時間。 */
const USER_SCROLL_PAUSE_MS = 3000;
/** なめらかに動かしている間は、次の指示を出さない。 */
const FOLLOW_MS = 600;

// ドラムとメロディで横スクロールをそろえるための、共通の状態
const scrollers = new Set<HTMLElement>();
/** そろえるために書き込んだ位置。その通知は、もう一方へ送り返さない。 */
const echoes = new WeakMap<HTMLElement, number>();
let userMovedAt = -Infinity;
let followedAt = -Infinity;
let pointerHeld = false;

/** 横スクロールする要素に付ける ref を返す。 */
export function useSyncedScroll() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let onBar = false;
    let lastLeft = element.scrollLeft;
    let touch = { x: 0, y: 0 };
    // あとから出た画面は、今ある画面の横の位置に合わせる
    const [first] = scrollers;
    if (first) {
      element.scrollLeft = first.scrollLeft;
      lastLeft = element.scrollLeft;
      echoes.set(element, lastLeft);
    }
    const moved = () => {
      userMovedAt = performance.now();
      followedAt = -Infinity;
    };
    const onScroll = () => {
      // 縦に動いただけのときは、横の位置をそろえたり、追いかけを休んだりしない
      if (element.scrollLeft === lastLeft) return;
      lastLeft = element.scrollLeft;
      if (onBar) moved();
      const echo = echoes.get(element);
      echoes.delete(element);
      if (echo !== undefined && Math.abs(element.scrollLeft - echo) <= 1) return;
      for (const other of scrollers) {
        if (other === element || Math.abs(other.scrollLeft - element.scrollLeft) <= 1) continue;
        other.scrollLeft = element.scrollLeft;
        echoes.set(other, other.scrollLeft);
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) moved();
    };
    const onTouchStart = (event: TouchEvent) => {
      const point = event.touches[0];
      if (point) touch = { x: point.clientX, y: point.clientY };
    };
    const onTouchMove = (event: TouchEvent) => {
      const point = event.touches[0];
      if (point && Math.abs(point.clientX - touch.x) > Math.abs(point.clientY - touch.y)) moved();
    };
    const onPointerDown = (event: PointerEvent) => {
      // 音符をドラッグしている間に画面が動かないようにする
      pointerHeld = true;
      // スクロールバーを押したときは、要素そのものが対象になる。右側の縦のバーは数えない
      onBar = event.target === element && event.offsetX <= element.clientWidth;
      if (onBar) moved();
    };
    const onPointerEnd = () => {
      pointerHeld = false;
      if (onBar) moved();
      onBar = false;
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key.startsWith("Arrow") || event.key === "Tab") moved();
    };
    scrollers.add(element);
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: true });
    element.addEventListener("pointerdown", onPointerDown, true);
    element.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    return () => {
      scrollers.delete(element);
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("pointerdown", onPointerDown, true);
      element.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
    };
  }, []);
  return ref;
}

/** 並んでいる段を全部、同じ横の位置に動かす。 */
export function scrollAll(left: number): void {
  for (const element of scrollers) {
    element.scrollLeft = left;
    echoes.set(element, element.scrollLeft);
  }
}

/** 曲の頭が、見出しのすぐ右に来るときの、横の位置。 */
function headLeft(scroller: HTMLElement): number {
  const cells = scroller.querySelector<HTMLElement>(".ruler .cells");
  const label = scroller.querySelector<HTMLElement>(".ruler .label");
  return cells && label ? cells.offsetLeft - label.offsetWidth : 0;
}

/** 再生列が見える範囲から出たら、その列が左端に来るように動かす。 */
function follow(track: HTMLElement, step: number, steps: number, force = false): void {
  const [scroller] = scrollers;
  if (!scroller || pointerHeld) return;
  const now = performance.now();
  if (!force && (now - userMovedAt < USER_SCROLL_PAUSE_MS || now - followedAt < FOLLOW_MS)) return;
  const cell = track.clientWidth / steps;
  const left = scroller.scrollLeft;
  // 左の見出しは固定されているので、その分を引いた幅が見える範囲
  const head = headLeft(scroller);
  const visible = scroller.clientWidth - (track.offsetLeft - head);
  const at = head + step * cell;
  if (at >= left - 1 && at + cell <= left + visible + 1) return;
  const target = Math.min(at, scroller.scrollWidth - scroller.clientWidth);
  if (Math.abs(target - left) <= 1) return;
  followedAt = now;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({ left: target, behavior: still ? "auto" : "smooth" });
}

/** 線で描いた小さい絵。 */
export function Icon({ size, paths }: { size: number; paths: readonly string[] }) {
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {paths.map((path) => <path key={path} d={path} />)}
    </svg>
  );
}

/** 音量のつまみ。スピーカーの絵の下に、小さく数字を出す。 */
export function VolumeSlider({ label, target, value, act }: {
  label: string;
  target: VolumeTarget;
  value: number;
  act: Act;
}) {
  return (
    <label className="control volume" title={label} data-hint={`${label}を変えます。`}>
      <span className="volume-mark">
        <Icon size={11} paths={["M11 5 6 9H2v6h4l5 4z", "M15.5 8.5a5 5 0 0 1 0 7", "M19 5a10 10 0 0 1 0 14"]} />
        <span className="value">{value}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        min={0}
        max={100}
        value={value}
        onChange={(event) => void act("set_volume", { target, volume: Number(event.target.value) })}
      />
    </label>
  );
}

/** 再生の棒を1小節動かす。戻るときは、小節の途中ならその頭へ。 */
export function seekBar(engine: Engine, direction: 1 | -1, steps: number, phase: number): void {
  const step = Math.floor(engine.currentStep() ?? engine.startStep()) + phase;
  const bar = Math.floor(step / STEPS_PER_BAR);
  if (direction > 0) {
    const next = (bar + 1) * STEPS_PER_BAR - phase;
    if (next < steps) engine.seek(next);
    return;
  }
  // 鳴っている間は進み続けるので、頭を過ぎたばかりなら前の小節へ
  const near = inBar(step, 0) < (engine.isPlaying() ? STEPS_PER_BEAT : 1);
  engine.seek(Math.max(0, (bar - (near ? 1 : 0)) * STEPS_PER_BAR - phase));
}

/** 再生中に、目盛りをつまんで動かしている所。離すまでは、棒だけをここに出す。 */
let dragged: number | null = null;

/** 目盛りを押すか、つまんで動かすと、再生の棒がそこへ移る。 */
function useSeek(engine: Engine, steps: number) {
  const latest = useRef({ engine, steps });
  latest.current = { engine, steps };
  const [seek] = useState(() => {
    let cells: HTMLElement | null = null;
    let x = 0;
    const move = () => {
      if (!cells) return;
      const { left, width } = cells.getBoundingClientRect();
      const { engine, steps } = latest.current;
      // 録音中は、つまんでも棒を動かさない
      if (!engine.canSeek()) {
        dragged = null;
        return;
      }
      const step = Math.min(steps - 1, Math.max(0, Math.floor(((x - left) / width) * steps)));
      if (engine.isPlaying()) dragged = step;
      else engine.seek(step);
    };
    const edge = createEdgeScroll(move);
    const end = (commit: boolean) => {
      if (!cells) return;
      cells = null;
      edge.stop();
      if (dragged !== null && commit) latest.current.engine.seek(dragged);
      dragged = null;
    };
    return {
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        if (event.button !== 0 || cells) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        cells = event.currentTarget;
        x = event.clientX;
        move();
      },
      onPointerMove(event: ReactPointerEvent<HTMLElement>) {
        if (!cells) return;
        x = event.clientX;
        move();
        const scroller = event.currentTarget.closest<HTMLElement>(".scroll");
        if (!scroller) return;
        // 横だけを動かすので、縦は真ん中にいることにする
        const box = scroller.getBoundingClientRect();
        edge.at(scroller, x, box.top + box.height / 2);
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
      onLostPointerCapture: () => end(false),
      onMouseDown(event: MouseEvent<HTMLElement>) {
        // 選んだマスにフォーカスが残ると、次のSpaceが再生にならない
        event.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      },
      end,
    };
  });
  useEffect(() => () => seek.end(false), [seek]);
  const { end: _, ...props } = seek;
  return props;
}

export const Ruler = memo(function Ruler({ steps, engine, playing, act }: { steps: number; engine: Engine; playing: boolean; act: Act }) {
  const seek = useSeek(engine, steps);
  const phase = usePhase();
  /** 目盛りに出す文字。 */
  const mark = (step: number) => {
    const at = inBar(step, phase);
    if (at === 0 || (step === 0 && barNumber(step, phase) < 1)) return <b>{barMark(step, phase)}</b>;
    return at % STEPS_PER_BEAT === 0 ? at / STEPS_PER_BEAT + 1 : "";
  };
  // 印をつかんでいる間は、広げられる所にも小節の番号を出す
  const { held } = useRange();
  const outside: number[] = [];
  if (held) {
    const [first, last] = held.side === "start" ? [-held.room, 0] : [steps, steps + held.room];
    for (let step = first + inBar(-first, -phase); step < last; step += STEPS_PER_BAR) outside.push(step);
  }
  return (
    <div className="row ruler">
      <SpareBars steps={steps} />
      <div className="label" />
      <div
        className="cells" style={columns(steps)} {...seek}
        data-hint="押すか、つまんで動かすと、再生の棒がそこへ移ります。"
      >
        {Array.from({ length: steps }, (_, step) => (
          <div key={step} className={cellClass(step, phase)} aria-hidden="true">{mark(step)}</div>
        ))}
        {outside.map((step) => (
          <span key={step} className="room-mark" aria-hidden="true" style={{ left: `calc(var(--step-w) * ${step})` }}>{barMark(step, phase)}</span>
        ))}
        <Playhead engine={engine} playing={playing} steps={steps} knob />
        <RangeMark side="start" steps={steps} engine={engine} act={act} />
        <RangeMark side="end" steps={steps} engine={engine} act={act} />
      </div>
    </div>
  );
});

/** 鳴らし始めてから音が出るまでの短い間は、鳴らし始める所。録音のカウント中はnull。 */
function waitingStep(engine: Engine): number | null {
  const position = engine.position();
  return position !== null && position >= 0 ? Math.floor(position) : null;
}

/** 再生の棒。knob なら、目盛りに出すつまみの方。止まっている間は、鳴らし始める所に出す。マスは再描画せず、この要素だけを動かす。 */
export function Playhead({ engine, playing, steps, knob = false }: { engine: Engine; playing: boolean; steps: number; knob?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const placed = useSyncExternalStore(engine.subscribe, engine.startStep);
  const stopped = useRef(false);
  useEffect(() => {
    const element = ref.current;
    const moved = stopped.current;
    stopped.current = !playing;
    if (playing || !element) return;
    element.style.visibility = "visible";
    element.style.transform = `translateX(${placed * 100}%)`;
    // 止まっている間にキーで動かしたら、見える所まで画面も動かす
    if (moved && !knob && element.parentElement) follow(element.parentElement, placed, steps, true);
  }, [placed, playing, steps, knob]);
  useEffect(() => {
    const element = ref.current;
    if (!playing || !element) return;
    let frame = 0;
    let last: number | null = null;
    const tick = () => {
      // 曲を短くした直後は、予約ずみの位置が曲の外を指すことがある
      const current = dragged ?? engine.currentStep() ?? waitingStep(engine);
      const step = current !== null && current < steps ? current : null;
      element.style.visibility = step === null ? "hidden" : "visible";
      if (step !== null) {
        element.style.transform = `translateX(${step * 100}%)`;
        if (step !== last && !knob && element.parentElement) follow(element.parentElement, step, steps);
      }
      last = step;
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine, playing, steps, knob]);
  return (
    <>
      {!knob && <SpareBars steps={steps} />}
      <div className={knob ? "playhead-track knob" : "playhead-track"} aria-hidden="true">
        <div ref={ref} className="playhead" data-still={playing ? undefined : ""} style={{ width: `${100 / steps}%` }} />
      </div>
    </>
  );
}

/** Tabで止まるマスの指定と、フォーカスの通知。行ごとに描き直せるように、行が持つ値だけで作る。 */
export function rovingCell(row: number, col: number, cursorCol: number, onCursor: (row: number, col: number) => void) {
  return {
    "data-row": row,
    "data-col": col,
    tabIndex: cursorCol === col ? 0 : -1,
    onFocus: () => onCursor(row, col),
  };
}

/** マス目全体でTabの止まる場所を1つにし、矢印キーで移動する。 */
export function useRovingGrid(rows: number, cols: number) {
  const [cursor, setCursor] = useState({ row: 0, col: 0 });
  // 曲を短くしたときに、止まるマスがなくならないようにする
  const current = { row: Math.min(cursor.row, rows - 1), col: Math.min(cursor.col, cols - 1) };
  const onCursor = useCallback((row: number, col: number) => setCursor({ row, col }), []);
  /** その行でTabが止まる列。止まらない行は-1。 */
  const cursorCol = (row: number) => (current.row === row ? current.col : -1);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    const move: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const delta = move[event.key];
    if (!delta) return;
    event.preventDefault();
    // 行が増減してもずれないように、フォーカスのあるマスから数える
    const from = (event.target as HTMLElement).dataset;
    const row = Math.min(rows - 1, Math.max(0, Number(from.row ?? current.row) + delta[0]));
    const col = Math.min(cols - 1, Math.max(0, Number(from.col ?? current.col) + delta[1]));
    event.currentTarget.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)?.focus();
  };
  // マウスで押したマスにフォーカスが残ると、次のSpaceが再生ではなくマスの切り替えになる
  const onMouseDown = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  return { cursorCol, onCursor, gridProps: { onKeyDown, onMouseDown } };
}

/** 行が見えていなければ、真ん中に出す。 */
export function showRow(scroller: HTMLElement, row: HTMLElement): void {
  const height = scroller.clientHeight - bodyTop(scroller, row.parentElement!);
  if (row.offsetTop >= scroller.scrollTop && row.offsetTop + row.offsetHeight <= scroller.scrollTop + height) return;
  scroller.scrollTop = row.offsetTop - (height - row.offsetHeight) / 2;
}

/** 縦にスクロールしても上に残る、目盛りの高さ。offsetTop は、ドラムと並ぶ表示では基準が変わるので使わない。 */
export function bodyTop(scroller: HTMLElement, body: HTMLElement): number {
  return body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

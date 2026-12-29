import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { BARS_MAX, STEPS_PER_BAR, STEPS_PER_BEAT, type Length } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { createEdgeScroll } from "./edgeScroll";
import { scrollAll } from "./grid";
import { noteSelection } from "./noteSelection";
import { inBar, lengthName, usePhase } from "./phase";
import { fitEdge, rangeStore, useRange, type Side } from "./range";

const NAMES = { start: "曲の始まり", end: "曲の終わり" } as const;
/** 画面の端で待っているとき、続けて1マスずつ広げる間隔。 */
const REPEAT_MS = 90;
const EDGE_PX = 24;
const MOVE_PX = 4;

/** ステップ数と、頭の位置から、長さの形に戻す。 */
function lengthOf(steps: number, phase: number): Length {
  const headCut = inBar(0, phase);
  const bars = Math.ceil((steps + headCut) / STEPS_PER_BAR);
  return { bars, headCut: headCut || undefined, tailCut: bars * STEPS_PER_BAR - headCut - steps || undefined };
}

/** 曲の始まりと終わりの印。1マスずつ動く。外へ引くと空のマスが増え、内へ寄せると端が消える。離したときに1回で変える。 */
export function RangeMark({ side, steps, engine, act }: { side: Side; steps: number; engine: Engine; act: Act }) {
  const range = useRange();
  const length = lengthOf(steps, usePhase());
  const latest = useRef({ length, engine, act });
  latest.current = { length, engine, act };
  const [drag] = useState(() => {
    let mark: HTMLElement | null = null;
    let x = 0;
    let from = 0;
    /** つかんだときの、横のスクロールの位置。 */
    let left = 0;
    /** 画面の端で待って広げた分。 */
    let waited = 0;
    /** 動かし始めたか。始めたら、印の外を1マス見せる。 */
    let started = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const scrollerOf = () => mark?.closest<HTMLElement>(".scroll");
    const put = (by: number) => {
      const { held } = rangeStore.get();
      const at = fitEdge(latest.current.length, side, by);
      if (held) flushSync(() => rangeStore.set({ start: 0, end: 0, held, [side]: at }));
      return at;
    };
    /** 終わりの印の外が、ちょうど1マス見える横の位置。 */
    const endLeft = (scroller: HTMLElement, at: number, width: number) => {
      const label = scroller.querySelector<HTMLElement>(".ruler .label")?.offsetWidth ?? 0;
      return Math.max(left, label + (steps0() + at + 1) * width - scroller.clientWidth);
    };
    const move = () => {
      const { held } = rangeStore.get();
      const scroller = scrollerOf();
      if (!held || !scroller) return;
      started ||= Math.abs(x - from) > MOVE_PX;
      if (!started) return;
      const { width, room } = held;
      let px = side === "start" ? from - x : x - from;
      // 終わりを内へ寄せて画面の左の端まで来たら、横に送った分も数える
      if (side === "end" && px < 0) px += Math.min(0, scroller.scrollLeft - endLeft(scroller, 0, width));
      const pulled = Math.round(px / width);
      const at = put(pulled + waited);
      waited = Math.min(waited, Math.max(0, at - pulled));
      // 外へ引いている間は、印の外がいつも1マスだけ見えているようにする
      if (side === "start") scrollAll(left + (room - Math.max(0, at) - 1) * width);
      else if (px >= 0 || at >= 0) scrollAll(endLeft(scroller, at, width));
    };
    /** 外へ引いて、画面の端まで来ているか。 */
    const atEdge = (box: DOMRect) =>
      side === "start"
        ? x <= from - MOVE_PX && x <= box.left + EDGE_PX
        : x >= from + MOVE_PX && x >= Math.min(box.right + EDGE_PX, window.innerWidth - MOVE_PX);
    const wait = () => {
      const scroller = scrollerOf();
      if (!scroller || !atEdge(scroller.getBoundingClientRect())) return;
      waited++;
      move();
    };
    const edgeScroll = createEdgeScroll(move);
    const end = (commit: boolean) => {
      if (!mark) return;
      mark = null;
      clearInterval(timer);
      edgeScroll.stop();
      const by = rangeStore.get()[side];
      // 曲の変更と同じ回に描く
      flushSync(() => {
        if (commit && by !== 0) shift(by);
        rangeStore.set(null);
      });
      if (!commit || by === 0) scrollAll(left);
      else if (side === "start") scrollAll(0);
    };
    const shift = (by: number) => {
      // 始まりを動かすと音の位置がずれるので、選択はやめる
      noteSelection.setKeys("drums", []);
      void latest.current.act("move_edge", { side, by });
    };
    return {
      shift,
      end,
      props: {
        onPointerDown(event: ReactPointerEvent<HTMLElement>) {
          // 目盛りの、再生の棒を動かす操作にしない
          event.stopPropagation();
          if (event.button !== 0 || mark || !latest.current.engine.canSeek()) return;
          const own = event.currentTarget;
          const cells = own.closest<HTMLElement>(".cells")!.getBoundingClientRect();
          const { length } = latest.current;
          own.setPointerCapture(event.pointerId);
          mark = own;
          x = from = event.clientX;
          left = scrollerOf()?.scrollLeft ?? 0;
          waited = 0;
          started = false;
          const width = cells.width / steps0();
          const room = fitEdge(length, side, BARS_MAX * STEPS_PER_BAR);
          flushSync(() => rangeStore.set({ start: 0, end: 0, held: { side, width, room } }));
          // 左に場所ができた分だけ送って、見えている所を変えない
          if (side === "start") scrollAll(left + room * width);
          timer = setInterval(wait, REPEAT_MS);
        },
        onPointerMove(event: ReactPointerEvent<HTMLElement>) {
          if (!mark) return;
          x = event.clientX;
          move();
          const scroller = scrollerOf();
          if (side === "start" || !scroller) return;
          if (x >= from - MOVE_PX) {
            edgeScroll.stop();
            return;
          }
          const box = scroller.getBoundingClientRect();
          edgeScroll.at(scroller, x, box.top + box.height / 2);
        },
        onPointerUp: () => end(true),
        onPointerCancel: () => end(false),
        onLostPointerCapture: () => end(false),
      },
    };
    function steps0() {
      const { bars, headCut = 0, tailCut = 0 } = latest.current.length;
      return bars * STEPS_PER_BAR - headCut - tailCut;
    }
  });
  useEffect(() => () => drag.end(false), [drag]);

  const added = range[side];
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!way || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    const by = side === "start" ? -way : way;
    if (engine.canSeek() && fitEdge(length, side, by) === by) drag.shift(by);
  };
  const at = side === "start" ? -added / steps : 1 + added / steps;
  return (
    <div
      className="range-mark"
      data-side={side}
      style={{ left: `${at * 100}%` }}
      role="slider"
      tabIndex={0}
      aria-label={NAMES[side]}
      aria-valuemin={1}
      aria-valuemax={BARS_MAX * STEPS_PER_BAR}
      aria-valuenow={steps + added}
      aria-valuetext={lengthName(lengthOf(steps + added, 0))}
      data-hint={`${NAMES[side]}。つまんで動かすと、1マスずつ長さが変わります。`}
      onMouseDown={(event) => {
        event.stopPropagation();
        // フォーカスが残ると、次のSpaceが再生にならない
        event.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
      {...drag.props}
    >
      {side === "start" ? "始" : "終"}
    </div>
  );
}

/** 広げられる所のマスの線。背景の繰り返しで描くと、1マスの幅の端数が丸められて少しずつずれるので、1本ずつ置く。 */
const RoomLines = memo(function RoomLines({ first, count }: { first: number; count: number }) {
  const phase = usePhase();
  return Array.from({ length: count }, (_, index) => {
    const at = inBar(first + index, phase);
    const line = at === 0 ? "bar" : at % STEPS_PER_BEAT === 0 ? "beat" : undefined;
    return <i key={index} className="room-line" data-line={line} style={{ left: `calc(var(--step-w) * ${index})` }} />;
  });
});

/** 曲の外。印をつかんでいる間だけ見せる。 */
export function SpareBars({ steps }: { steps: number }) {
  const range = useRange();
  const { held } = range;
  if (!held) return null;
  const { side, room } = held;
  const added = range[side];
  return (
    <>
      <div className="room" data-side={side} aria-hidden="true">
        <RoomLines first={side === "start" ? -room : steps} count={room} />
        <div className="room-out" style={{ width: `calc(100% - var(--step-w) * ${Math.max(0, added)})` }} />
      </div>
      {added < 0 && (
        <div
          className="spare-cut"
          data-side={side}
          aria-hidden="true"
          style={{ width: `calc(var(--step-w) * ${-added})` }}
        />
      )}
    </>
  );
}

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { DRUM_SOUNDS, PITCHES } from "../core/song";
import { NEUTRAL_BENDER, type Engine } from "../core/types";
import { getLiveInput } from "../live/liveInput";
import { drawGrid, drawKeys, drawPads } from "../touch/draw";
import { trackFingers } from "../touch/fingers";
import { gridCells, isBlackNote, keyRange } from "../touch/layout";
import type { Turn } from "../touch/turn";
import { benderStore } from "./useBender";
import { WHITE_TOTAL, type Sizes } from "./touchSizes";
import { hasKeys, isWide, shownLayout, slideState, type Box, type Layout, type Slide } from "./touchState";

/** 番号0（PITCHESの先頭）は1オクターブ目。 */
const FIRST_OCTAVE = 1;
/** 白鍵14個以上ならC3、せまければC4から（白鍵の番号）。 */
const WIDE_WHITES = 14;
const WIDE_START = 14;
const NARROW_START = 21;
/** これよりせまい鍵とパッドは、字を小さくする（px）。 */
const DENSE_KEY = 36;
const DENSE_PAD = 48;

/** 今出している音の様子。 */
export interface Drawn {
  /** 出している音の番号。 */
  notes: number[];
  /** 今の最初の位置。鍵盤は白鍵の番号、格子は音の番号。 */
  start: number;
  atLow: boolean;
  atHigh: boolean;
}

interface Props {
  engine: Engine;
  layout: Layout;
  sizes: Sizes;
  /** 初期値の白鍵の数。最初の位置は、大きさを変えても動かないように、これで決める。 */
  autoWhites: number;
  slide: Slide;
  turn: Turn;
  /** nullは、幅に合わせた最初の位置。 */
  keyStart: number | null;
  gridStart: number;
  onDrawn(drawn: Drawn): void;
  onMeasure(box: Box): void;
}

/** 演奏面。中のボタンは命令的に作り、Reactの再描画で作り直して音が切れないようにする。 */
export function TouchSurface({ engine, layout, sizes, autoWhites, slide, turn, keyStart, gridStart, onDrawn, onMeasure }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const drums = useRef<HTMLDivElement>(null);
  const lower = useRef<HTMLDivElement>(null);
  const upper = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const tracker = useRef<ReturnType<typeof trackFingers> | null>(null);
  // 回転の影響を受けない大きさ
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  const latest = useRef({ slide, turn });
  latest.current = { slide, turn };
  const shown = shownLayout(layout, box);
  const rows = shown === "keys2" ? 2 : 1;

  const releaseAll = () => {
    tracker.current?.releaseAll();
    getLiveInput()?.releasePrefix("touch:");
  };

  useLayoutEffect(() => {
    const element = stage.current!;
    const current = trackFingers(element, {
      enter(finger, value, kind) {
        if (kind === "drum") getLiveInput()?.drum(DRUM_SOUNDS[value]!);
        else getLiveInput()?.press(`touch:${finger}`, PITCHES[value]!);
      },
      leave: (finger) => getLiveInput()?.release(`touch:${finger}`),
      slide() {
        const effect = latest.current.slide;
        if (effect === "none") return null;
        return (up) => engine.setBender(up === null ? NEUTRAL_BENDER : slideState(benderStore.get(), effect, up));
      },
      turn: () => latest.current.turn,
    });
    tracker.current = current;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      current.dispose();
      getLiveInput()?.releasePrefix("touch:");
    };
  }, [engine]);

  useEffect(() => {
    if (box.width > 0) onMeasure(box);
  }, [box]);

  useLayoutEffect(() => {
    if (box.width === 0) return;
    releaseAll();
    const options = { octave: FIRST_OCTAVE };
    if (drums.current) drawPads(drums.current);
    if (lower.current) {
      const { whites } = sizes;
      const dense = String(lower.current.clientWidth / whites < DENSE_KEY);
      for (const row of [lower.current, upper.current]) if (row) row.dataset.dense = dense;
      const wanted = keyStart ?? (autoWhites >= WIDE_WHITES ? WIDE_START : NARROW_START);
      const start = Math.min(wanted, WHITE_TOTAL - whites * rows);
      const low = keyRange(start, whites, PITCHES.length);
      let notes = low.notes;
      let atHigh = low.start >= WHITE_TOTAL - whites * rows;
      if (upper.current) {
        // 段の境目の黒鍵は、下の段の右端に出す
        const seam = notes.at(-1)! + 1;
        if (isBlackNote(seam)) notes = [...notes, seam];
        const high = keyRange(low.start + whites, whites, PITCHES.length);
        drawKeys(upper.current, high, whites, options);
        drawKeys(lower.current, { notes }, whites, options);
        notes = [...notes, ...high.notes];
      } else drawKeys(lower.current, low, whites, options);
      onDrawn({ notes, start: low.start, atLow: low.start === 0, atHigh });
    }
    if (grid.current) {
      const { start, max, cells } = gridCells(
        gridStart,
        sizes.cols,
        sizes.rows,
        PITCHES.length,
      );
      drawGrid(grid.current, cells, options);
      // せまい列でも「ファ#」が切れないようにする
      grid.current.dataset.dense = String(grid.current.clientWidth / sizes.cols < DENSE_PAD);
      const notes = [...new Set(cells.flat().filter((note) => note !== null))].sort((a, b) => a - b);
      onDrawn({ notes, start, atLow: start === 0, atHigh: start === max });
    }
    if (!lower.current && !grid.current) onDrawn({ notes: [], start: 0, atLow: true, atHigh: true });
  }, [shown, box.width, box.height, sizes.whites, sizes.cols, sizes.rows, keyStart, gridStart, turn]);

  // 上下の動きを使う間だけ、ベンダーを有効にしておく
  useEffect(() => {
    if (slide === "none") return;
    engine.setBender(NEUTRAL_BENDER);
    return () => engine.setBender(null);
  }, [engine, slide]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div
      ref={stage}
      className="touch-stage"
      data-layout={shown} data-wide={isWide(box)}
      style={{ "--keys-height": `${sizes.height}%`, "--drums-share": `${sizes.drums}%` } as CSSProperties}
    >
      {(shown === "drums" || shown === "keysDrums") && (
        <div ref={drums} className="surface surface-pads" role="group" aria-label="ドラム" />
      )}
      {hasKeys(shown) && (
        <div className="touch-rows" role="group" aria-label="鍵盤">
          {rows === 2 && <div ref={upper} className="surface surface-keys" />}
          <div ref={lower} className="surface surface-keys" />
        </div>
      )}
      {shown === "pads" && <div ref={grid} className="surface surface-grid" role="group" aria-label="パッド" />}
    </div>
  );
}

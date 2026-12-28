import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { DRUM_SOUNDS, PITCHES, type DrumSound } from "../core/song";
import { createChordPicker, pickedChord, ROOT_SLOT, ROOT_SOUNDS, typeSlot, type Pick } from "../live/chordPicker";
import { chordName, chordPitches, COMMON_TYPES, keyChords, MORE_TYPES, typeFeel, typeLabel } from "../live/chords";
import { MY_CHORD_BASE } from "../live/playKind";
import { NEUTRAL_BENDER, type Engine } from "../core/types";
import { getLiveInput } from "../live/liveInput";
import { drawChords, drawGrid, drawKeys, drawPads, drawPicker } from "../touch/draw";
import { trackFingers } from "../touch/fingers";
import { gridCells, isBlackNote, keyRange } from "../touch/layout";
import type { Turn } from "../touch/turn";
import { pad } from "./ChordPads";
import { benderStore } from "./useBender";
import { chordStore, pickStore, useChords, useChordView, usePick } from "./useChords";
import { WHITE_TOTAL, type Sizes } from "./touchSizes";
import { hasKeys, isWide, shownLayout, slideState, type Box, type Layout, type Slide } from "./touchState";

/** 番号0（PITCHESの先頭）は0オクターブ目。 */
const FIRST_OCTAVE = 0;
/** 白鍵14個以上ならC3、せまければC4から（白鍵の番号）。 */
const WIDE_WHITES = 14;
const WIDE_START = 21;
const NARROW_START = 28;
/** これよりせまい鍵とパッドは、字を小さくする（px）。 */
const DENSE_KEY = 36;
const DENSE_PAD = 48;
/** 横に並べるコードの数。横長では、キーに合う7つを1段に出す。 */
const CHORD_COLS = { tall: { key: 3, mine: 3 }, wide: { key: 7, mine: 5 } };
/** 全部のコードの、横に並べる数。 */
const PICKER_COLS = { tall: { root: 2, common: 2, more: 3 }, wide: { root: 4, common: 5, more: 7 } };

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
  drumSounds: readonly DrumSound[];
  onDrawn(drawn: Drawn): void;
  onMeasure(box: Box): void;
}

/** 選んでいるルートと低い音に印を付ける。 */
function markPick(element: HTMLElement, { root, bass, choosingBass }: Pick): void {
  element.dataset.choosing = String(choosingBass);
  for (const each of element.querySelectorAll<HTMLElement>("[data-value]")) {
    const value = Number(each.dataset.value) - ROOT_SLOT;
    if (value >= 12) continue;
    each.dataset.selected = String(value === root);
    each.dataset.bass = String(value === bass);
  }
}

/** 演奏面。中のボタンは命令的に作り、Reactの再描画で作り直して音が切れないようにする。 */
export function TouchSurface({ engine, layout, sizes, autoWhites, slide, turn, keyStart, gridStart, drumSounds, onDrawn, onMeasure }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const drums = useRef<HTMLDivElement>(null);
  const lower = useRef<HTMLDivElement>(null);
  const upper = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const chordBox = useRef<HTMLDivElement>(null);
  const book = useChords();
  const view = useChordView();
  const pick = usePick();
  // 曲への記録も含めて、鍵盤の「コード」と同じ鳴らし方にする
  const [chords] = useState(() =>
    createChordPicker({
      player: {
        press: (source, pitch) => getLiveInput()?.press(source, pitch),
        releasePrefix: (prefix) => getLiveInput()?.releasePrefix(prefix),
      },
      book: chordStore.get,
      pick: pickStore,
    }),
  );
  const tracker = useRef<ReturnType<typeof trackFingers> | null>(null);
  // 回転の影響を受けない大きさ
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  const latest = useRef({ slide, turn });
  latest.current = { slide, turn };
  const shown = shownLayout(layout, box);
  const rows = shown === "keys2" ? 2 : 1;

  const releaseAll = () => {
    tracker.current?.releaseAll();
    chords.releaseAll();
    getLiveInput()?.releasePrefix("touch:");
  };

  useLayoutEffect(() => {
    const element = stage.current!;
    const current = trackFingers(element, {
      enter(finger, value, kind) {
        if (kind === "drum") getLiveInput()?.drum(DRUM_SOUNDS[value]!);
        else if (kind === "chord") chords.press(`touch:${finger}`, value);
        else getLiveInput()?.press(`touch:${finger}`, PITCHES[value]!);
      },
      leave(finger) {
        getLiveInput()?.release(`touch:${finger}`);
        chords.release(`touch:${finger}`);
      },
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
      chords.releaseAll();
      getLiveInput()?.releasePrefix("touch:");
    };
  }, [engine, chords]);

  useEffect(() => {
    if (box.width > 0) onMeasure(box);
  }, [box]);

  useLayoutEffect(() => {
    if (box.width === 0) return;
    releaseAll();
    const options = { octave: FIRST_OCTAVE };
    if (drums.current) drawPads(drums.current, drumSounds.map((sound) => DRUM_SOUNDS.indexOf(sound)));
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
    if (chordBox.current && view === "all") {
      const cols = PICKER_COLS[isWide(box) ? "wide" : "tall"];
      const more = pickStore.get().more;
      drawPicker(chordBox.current, [
        {
          label: "ルート",
          cols: cols.root,
          chords: ROOT_SOUNDS.map((sound, root) => ({
            value: ROOT_SLOT + root,
            name: chordName({ root, type: "major", inversion: 0, octave: 3 }),
            sub: sound,
          })),
        },
        {
          label: "コードの種類",
          cols: more ? cols.more : cols.common,
          chords: (more ? MORE_TYPES : COMMON_TYPES).map((type) => ({
            value: typeSlot(type),
            name: typeLabel(type),
            sub: more ? "" : typeFeel(type),
          })),
        },
      ]);
      markPick(chordBox.current, pickStore.get());
    } else if (chordBox.current) {
      const cols = CHORD_COLS[isWide(box) ? "wide" : "tall"];
      const mine = book.mine.flatMap((chord, index) => (chord ? [{ slot: MY_CHORD_BASE + index, chord }] : []));
      const key = keyChords(book.key).map((chord, slot) => ({ slot, chord }));
      const buttons = (list: typeof mine) =>
        list.map(({ slot, chord }) => {
          const { name, sub = "" } = pad(slot, chord, book.key);
          return { value: slot, name, sub };
        });
      drawChords(chordBox.current, [
        { label: "キーに合うコード", cols: cols.key, chords: buttons(key) },
        {
          label: mine.length > 0 ? "自分のコード" : "自分のコードは、上の「キーと登録」から足せます",
          cols: cols.mine,
          chords: buttons(mine),
        },
      ]);
      const pitches = [...key, ...mine].flatMap(({ chord }) => chordPitches(chord));
      onDrawn({ notes: [...new Set(pitches)].map((pitch) => PITCHES.indexOf(pitch)), start: 0, atLow: true, atHigh: true });
    }
    if (shown === "drums") onDrawn({ notes: [], start: 0, atLow: true, atHigh: true });
  }, [
    shown, box.width, box.height, sizes.whites, sizes.cols, sizes.rows, keyStart, gridStart, turn,
    // 全部のコードでは、場所に置いても作り直さない
    shown === "chords" && view, shown === "chords" && view === "fit" && book, shown === "chords" && pick.more,
    drumSounds.join(),
  ]);

  // 選び直しても作り直さず（指の追跡と音が切れる）、印と、先に作る音だけを変える
  useLayoutEffect(() => {
    const element = chordBox.current;
    if (!element || view !== "all" || box.width === 0) return;
    markPick(element, pick);
    const types = pick.more ? MORE_TYPES : COMMON_TYPES;
    const pitches = types.flatMap((type) => chordPitches(pickedChord(pick, type)));
    onDrawn({ notes: [...new Set(pitches)].map((pitch) => PITCHES.indexOf(pitch)), start: 0, atLow: true, atHigh: true });
  }, [shown, view, pick.root, pick.bass, pick.more, pick.choosingBass, box.width, box.height, turn]);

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
      {shown === "chords" && <div ref={chordBox} className={view === "all" ? "surface surface-picker" : "surface surface-chords"} />}
      {shown === "pads" && <div ref={grid} className="surface surface-grid" role="group" aria-label="パッド" />}
    </div>
  );
}

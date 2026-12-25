/** タッチで弾く画面の、覚えておく選び方と、そこからの計算。 */
import { benderState, EFFECT_IDS, EFFECTS, HOME, type BenderSettings, type EffectId } from "../live/bender";
import { whiteCount } from "../touch/layout";
import { parseTurn, type Turn } from "../touch/turn";
import { createStore } from "./store";

export const LAYOUTS = ["keys", "keys2", "pads", "drums", "keysDrums"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { keys: "鍵盤", keys2: "鍵盤2段", pads: "パッド", drums: "ドラム", keysDrums: "鍵盤とドラム" };

/** 鍵の幅と、出す白鍵の下限、格子のマスの大きさ（px）。縦向きのスマホでも、「中」までは1オクターブ出す。 */
export const SIZES = {
  small: { key: 36, whites: 7, cell: 48 },
  medium: { key: 52, whites: 7, cell: 60 },
  large: { key: 72, whites: 5, cell: 80 },
} as const;
export type Size = keyof typeof SIZES;
export const SIZE_NAMES: Record<Size, string> = { small: "小", medium: "中", large: "大" };

export const SLIDES = ["none", ...EFFECT_IDS] as const;
export type Slide = (typeof SLIDES)[number];
export const slideName = (slide: Slide) => (slide === "none" ? "変えない" : EFFECTS[slide].name);

const oneOf = <T extends string>(list: readonly T[]) => (text: string): T | null => list.find((each) => each === text) ?? null;

export const layoutStore = createStore<Layout>("keys", "narqse:touch-layout", oneOf(LAYOUTS));
export const sizeStore = createStore<Size>("medium", "narqse:touch-size", oneOf(Object.keys(SIZES) as Size[]));
export const slideStore = createStore<Slide>("none", "narqse:touch-slide", oneOf(SLIDES));
export const turnStore = createStore<Turn>("none", "narqse:touch-turn", parseTurn);

/** 演奏面の大きさ（px）。 */
export interface Box {
  width: number;
  height: number;
}
export const hasKeys = (layout: Layout) => layout === "keys" || layout === "keys2" || layout === "keysDrums";
/** ドラムと鍵盤を、上下でなく左右に並べるか。 */
export const isWide = ({ width, height }: Box) => width > height;
/** その並べ方が、指で押せる大きさで入るか。 */
export function fits(layout: Layout, box: Box): boolean {
  if (layout === "keys2") return box.height >= 240;
  if (layout === "keysDrums") return isWide(box) ? box.width >= 540 : box.height >= 300;
  return true;
}
/** パッドの列の数。0は、大きさの設定に合わせて自動。縦長と横長の画面で、別々に覚える。 */
export const AUTO_COLS = 0;
const MIN_COLS = 3;
const MAX_COLS = 24;
/** 自動のときの下限と上限。 */
const AUTO_RANGE = { min: 5, max: 16 };
/** 指で押せる、いちばんせまい列の幅と、列のすき間（px）。 */
const NARROWEST_COL = 32;
const COL_GAP = 4;

export function parseCols(text: string): number | null {
  const cols = Number(text);
  return cols === AUTO_COLS || (Number.isInteger(cols) && cols >= MIN_COLS && cols <= MAX_COLS) ? cols : null;
}
const tallColsStore = createStore<number>(AUTO_COLS, "narqse:touch-cols-tall", parseCols);
const wideColsStore = createStore<number>(AUTO_COLS, "narqse:touch-cols-wide", parseCols);
export const colsStore = (box: Box) => (isWide(box) ? wideColsStore : tallColsStore);

/** この幅で選べる列の数。 */
export const colsRange = (width: number) => ({
  min: MIN_COLS,
  max: Math.max(MIN_COLS, Math.min(MAX_COLS, Math.floor((width + COL_GAP) / (NARROWEST_COL + COL_GAP)))),
});
/** 実際に出す列の数。入らない間は減らして出し、選んだ数は変えない。 */
export function shownCols(chosen: number, size: Size, width: number): number {
  if (chosen === AUTO_COLS) return whiteCount(width, { keyWidth: SIZES[size].cell, ...AUTO_RANGE });
  const { min, max } = colsRange(width);
  return Math.min(max, Math.max(min, chosen));
}

/** 入らない間は鍵盤1段で出す。選んだものは変えない。 */
export const shownLayout = (layout: Layout, box: Box): Layout => (fits(layout, box) ? layout : "keys");

/** この移動量で、効果の端まで。 */
const SLIDE_RANGE_PX = 120;

/** 指の上下の量から、効果の位置へ。増えるだけの効果は上だけ。 */
export function slidePosition(effect: EffectId, up: number): number {
  return Math.min(1, Math.max(EFFECTS[effect].oneWay ? 0 : -1, up / SLIDE_RANGE_PX));
}

/** 効果の幅は、ベンダーの設定を使う。 */
export const slideState = (settings: BenderSettings, effect: EffectId, up: number) =>
  benderState({ ...settings, vertical: effect, horizontal: null }, { ...HOME, vertical: slidePosition(effect, up) });

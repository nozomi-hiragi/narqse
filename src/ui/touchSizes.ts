/** タッチで弾く画面の、鍵盤とパッドの大きさ。数を決めたら、いつも画面いっぱいに合わせる。 */
import { PITCHES } from "../core/song";
import { whiteCount } from "../touch/layout";
import { createStore, useStore, type Store } from "./store";
import { isWide, type Box, type Layout } from "./touchState";

export const WHITE_TOTAL = PITCHES.filter((pitch) => !pitch.includes("#")).length;

/** 白鍵の数、鍵盤の高さ（%）、パッドの横と縦の数、鍵盤と並べたドラムの広さ（%）。 */
export const SIZE_KINDS = ["whites", "height", "cols", "rows", "drums"] as const;
export type SizeKind = (typeof SIZE_KINDS)[number];
export type Sizes = Record<SizeKind, number>;

/** 0は、画面に合わせた初期値。 */
export const AUTO = 0;
/** 画面によらない下限と上限。 */
const BOUNDS: Record<SizeKind, { min: number; max: number }> = {
  whites: { min: 3, max: WHITE_TOTAL },
  height: { min: 30, max: 100 },
  cols: { min: 3, max: 24 },
  rows: { min: 1, max: 12 },
  drums: { min: 15, max: 75 },
};
/** 指で押せる、いちばんせまい白鍵とパッドの幅。すき間も（px）。 */
const NARROWEST_KEY = 24;
const NARROWEST_PAD = 32;
const PAD_GAP = 4;
const STAGE_GAP = 8;
/** 初期値を決めるときの、白鍵とパッドの幅（px）。 */
const KEY_WIDTH = 52;
const PAD_WIDTH = 60;
/** 鍵盤と並べたドラムの、初めの広さ（%）。 */
const DRUMS_SHARE = 35;

export function parseSize(kind: SizeKind, text: string): number | null {
  const { min, max } = BOUNDS[kind];
  const size = Number(text);
  return size === AUTO || (Number.isInteger(size) && size >= min && size <= max) ? size : null;
}
const storesOf = (direction: "tall" | "wide") =>
  Object.fromEntries(
    SIZE_KINDS.map((kind) => [kind, createStore<number>(AUTO, `narqse:touch-${kind}-${direction}`, (text) => parseSize(kind, text))]),
  ) as Record<SizeKind, Store<number>>;
const tall = storesOf("tall");
const wide = storesOf("wide");
/** 縦長と横長の画面で、別々に覚える。 */
export const sizeStores = (box: Box) => (isWide(box) ? wide : tall);

export interface Limit {
  min: number;
  max: number;
  auto: number;
}
/** この画面で選べる範囲と、初期値。drums は今のドラムの広さ。 */
export function sizeLimits(layout: Layout, box: Box, drums: number): Record<SizeKind, Limit> {
  // 横長でドラムと並べるときは、残りの幅が鍵盤になる
  const keysWidth = layout === "keysDrums" && isWide(box) ? (box.width * (100 - drums)) / 100 - STAGE_GAP : box.width;
  const pads = (length: number, kind: "cols" | "rows") =>
    Math.max(BOUNDS[kind].min, Math.min(BOUNDS[kind].max, Math.floor((length + PAD_GAP) / (NARROWEST_PAD + PAD_GAP))));
  const whites = {
    min: BOUNDS.whites.min,
    max: whiteCount(keysWidth, { keyWidth: NARROWEST_KEY, min: 7, max: layout === "keys2" ? Math.floor(WHITE_TOTAL / 2) : WHITE_TOTAL }),
  };
  const cols = { min: BOUNDS.cols.min, max: pads(box.width, "cols") };
  const rows = { min: BOUNDS.rows.min, max: pads(box.height, "rows") };
  return {
    whites: { ...whites, auto: whiteCount(keysWidth, { keyWidth: KEY_WIDTH, min: 7, max: whites.max }) },
    height: { ...BOUNDS.height, auto: 100 },
    cols: { ...cols, auto: whiteCount(box.width, { keyWidth: PAD_WIDTH, min: Math.min(5, cols.max), max: Math.min(16, cols.max) }) },
    rows: { ...rows, auto: whiteCount(box.height, { keyWidth: PAD_WIDTH, min: Math.min(3, rows.max), max: Math.min(10, rows.max) }) },
    drums: { ...BOUNDS.drums, auto: DRUMS_SHARE },
  };
}
/** 実際に出す大きさ。入らない間は範囲の中に寄せ、選んだものは変えない。 */
export const shownSize = (chosen: number, { min, max, auto }: Limit) =>
  chosen === AUTO ? auto : Math.min(max, Math.max(min, chosen));

export function useSizes(layout: Layout, box: Box): { sizes: Sizes; limits: Record<SizeKind, Limit> } {
  const stores = sizeStores(box);
  const chosen: Sizes = {
    whites: useStore(stores.whites),
    height: useStore(stores.height),
    cols: useStore(stores.cols),
    rows: useStore(stores.rows),
    drums: useStore(stores.drums),
  };
  const drums = shownSize(chosen.drums, { ...BOUNDS.drums, auto: DRUMS_SHARE });
  const limits = sizeLimits(layout, box, drums);
  const sizes = Object.fromEntries(SIZE_KINDS.map((kind) => [kind, shownSize(chosen[kind], limits[kind])])) as Sizes;
  return { sizes, limits };
}

/** その並べ方で変えられるもの。コードとドラムだけのときは、いつも画面いっぱい。 */
export const SIZES_OF: Record<Layout, readonly SizeKind[]> = {
  keys: ["whites", "height"],
  keys2: ["whites", "height"],
  pads: ["cols", "rows"],
  chords: [],
  drums: [],
  keysDrums: ["whites", "drums"],
};

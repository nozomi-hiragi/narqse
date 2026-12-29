// 選んだ音符をまとめて動かす。画面の仮表示と命令で、同じ計算を使う。
import { PITCHES, type Note, type Pitch } from "./song";

export interface GroupChange {
  /** 高さを動かす半音の数。上が正。 */
  up?: number;
  /** 後ろへ動かすステップ数。 */
  by?: number;
  /** のばすステップ数。負なら縮める。 */
  longer?: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** PITCHES の並びで、上へ1半音動いたときの番号の増え方。 */
const UP = PITCHES.indexOf("C5") > PITCHES.indexOf("C4") ? 1 : -1;
const height = (pitch: Pitch) => PITCHES.indexOf(pitch) * UP;

/** from から to までの半音の数。 */
export const semitones = (from: Pitch, to: Pitch): number => height(to) - height(from);

/** 形を崩さずに動かす。端に当たる音符があれば、全部をそこで止める。total は曲のステップ数。 */
export function changeGroup(notes: readonly Note[], { up = 0, by = 0, longer = 0 }: GroupChange, total: number): Note[] {
  if (notes.length === 0) return [];
  const heights = notes.map(({ pitch }) => height(pitch));
  const [first, last] = [height(PITCHES[0]!), height(PITCHES.at(-1)!)];
  const rise = clamp(up, Math.min(first, last) - Math.min(...heights), Math.max(first, last) - Math.max(...heights));
  const shift = clamp(by, -Math.min(...notes.map(({ start }) => start)), total - Math.max(...notes.map(({ start, length }) => start + length)));
  return notes.map((note) => {
    // のばした音符が、一緒に選んだ次の音符にかからず、動かした先で曲の終わりも越えないようにする
    const next = Math.min(total - shift, ...notes.filter((each) => each.pitch === note.pitch && each.start > note.start).map(({ start }) => start));
    const length = longer === 0 ? note.length : clamp(note.length + longer, 1, next - note.start);
    return { pitch: PITCHES[(height(note.pitch) + rise) * UP]!, start: note.start + shift, length };
  });
}

export interface Hit {
  row: string;
  step: number;
}
/** 選んだドラムの音をまとめて動かす。端に当たる音があれば、全部をそこで止める。 */
export function changeHits(hits: readonly Hit[], { by = 0, down = 0 }: { by?: number; down?: number }, rows: readonly { id: string }[], total: number): Hit[] {
  if (hits.length === 0) return [];
  const rowOf = (hit: Hit) => rows.findIndex(({ id }) => id === hit.row);
  const lines = hits.map(rowOf);
  const steps = hits.map(({ step }) => step);
  const shift = clamp(by, -Math.min(...steps), total - 1 - Math.max(...steps));
  const drop = clamp(down, -Math.min(...lines), rows.length - 1 - Math.max(...lines));
  return hits.map((hit, i) => ({ row: rows[lines[i]! + drop]!.id, step: hit.step + shift }));
}

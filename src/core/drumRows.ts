// ドラムの行とキットの出し入れ。行とキットは曲に1組で、どのパターンでも同じ。
// 打った位置は行のIDで覚えているので、行の音やキットを替えても動かない。
import { DRUM_SHORT_NAMES } from "./drums";
import {
  DRUM_ROWS_MAX, KIT_SLOTS, STEPS_PER_BAR,
  type DrumHits, type DrumKit, type DrumRow, type DrumSound, type KitSlot, type Pattern, type Song,
} from "./song";

/** 打った位置を、行の順、早い順にそろえる。空の行と、曲にない行は残さない。 */
export function tidyHits(rows: readonly DrumRow[], hits: DrumHits): DrumHits {
  return Object.fromEntries(
    rows
      .map(({ id }) => [id, [...new Set(hits[id] ?? [])].sort((a, b) => a - b)] as const)
      .filter(([, steps]) => steps.length > 0),
  );
}

/** 全部の行の打った位置を変える。 */
export function mapHits(hits: DrumHits, change: (steps: readonly number[]) => readonly number[]): DrumHits {
  return Object.fromEntries(
    Object.entries(hits)
      .map(([id, steps]) => [id, change(steps)] as const)
      .filter(([, steps]) => steps.length > 0),
  );
}

export const countAllHits = (hits: DrumHits): number => Object.values(hits).reduce((sum, steps) => sum + steps.length, 0);

/** 全部のパターンで、その行に打ってある数。 */
export function countHits(song: Song, id: string): number {
  return [song, ...song.otherPatterns].reduce((sum, p) => sum + (p.drums[id]?.length ?? 0), 0);
}

/** 登録してあるキットの番号。小さい順。 */
export const kitSlots = (song: Pick<Song, "kits">): KitSlot[] => KIT_SLOTS.filter((slot) => song.kits[slot] !== undefined);

/** 番号を選ばないときに使うキット。 */
export const firstSlot = (song: Pick<Song, "kits">): KitSlot => kitSlots(song)[0]!;

export const kitOfRow = (song: Pick<Song, "kits">, row: DrumRow): DrumKit => song.kits[row.slot]!;

/** 音だけを指して鳴らすとき（鍵盤やスマホ）のキット。その音の、一番上の行に合わせる。 */
export function kitForSound(song: Pick<Song, "kits" | "drumRows">, sound: DrumSound): DrumKit {
  const row = song.drumRows.find((each) => each.sound === sound);
  return song.kits[row?.slot ?? firstSlot(song)]!;
}

/** 行にある音の種類。同じ音の行がいくつあっても1つ。 */
export const rowSounds = (song: Pick<Song, "drumRows">): DrumSound[] => [...new Set(song.drumRows.map(({ sound }) => sound))];

/** 行の名前。同じ音の行が2つ目からは番号を付けて、重ならないようにする。 */
export function drumRowNames(rows: readonly DrumRow[], names: Record<DrumSound, string> = DRUM_SHORT_NAMES): Map<string, string> {
  const count = new Map<DrumSound, number>();
  return new Map(
    rows.map(({ id, sound }) => {
      const n = (count.get(sound) ?? 0) + 1;
      count.set(sound, n);
      return [id, n === 1 ? names[sound] : `${names[sound]} ${n}`];
    }),
  );
}

/** 1回打つ音。どのキットで鳴らすかまで決まっている。 */
export interface DrumHit {
  row: string;
  sound: DrumSound;
  kit: DrumKit;
  step: number;
}

/** パターンのドラムを、打つ順に並べる。 */
export function drumHits(song: Pick<Song, "kits" | "drumRows">, pattern: Pick<Pattern, "drums">): DrumHit[] {
  return song.drumRows
    .flatMap((row) =>
      (pattern.drums[row.id] ?? []).map((step) => ({ row: row.id, sound: row.sound, kit: kitOfRow(song, row), step })),
    )
    .sort((a, b) => a.step - b.step);
}

const nextRowId = (song: Song) => `r${Math.max(0, ...song.drumRows.map(({ id }) => Number(id.slice(1)))) + 1}`;

/** 一番下に行を足す。同じ音の行が何本あってもよい。 */
export function addDrumRow(song: Song, sound: DrumSound, slot: KitSlot = firstSlot(song)): Song {
  if (song.drumRows.length >= DRUM_ROWS_MAX) return song;
  return { ...song, drumRows: [...song.drumRows, { id: nextRowId(song), sound, slot }] };
}

/** その音の、一番上の行のID。なければ行を下に足す。 */
export function rowForSound(song: Song, sound: DrumSound): { song: Song; id: string | undefined } {
  const find = (from: Song) => from.drumRows.find((row) => row.sound === sound)?.id;
  const next = find(song) ? song : addDrumRow(song, sound);
  return { song: next, id: find(next) };
}

/** 行と、そこに打ったドラムを、全部のパターンから消す。最後の1行は消さない。 */
export function removeDrumRow(song: Song, id: string): Song {
  const drumRows = song.drumRows.filter((row) => row.id !== id);
  if (drumRows.length === song.drumRows.length || drumRows.length === 0) return song;
  return {
    ...song,
    drumRows,
    drums: tidyHits(drumRows, song.drums),
    otherPatterns: song.otherPatterns.map((p) => ({ ...p, drums: tidyHits(drumRows, p.drums) })),
  };
}

/** 行の音か、使うキットを変える。打った位置はそのまま。 */
export function changeDrumRow(song: Song, id: string, patch: { sound?: DrumSound; slot?: KitSlot }): Song {
  return {
    ...song,
    drumRows: song.drumRows.map((row) =>
      row.id === id ? { id, sound: patch.sound ?? row.sound, slot: patch.slot ?? row.slot } : row,
    ),
  };
}

/** 番号にキットを登録する。もうある番号なら替わり、その番号の行の音がまとめて変わる。 */
export function setKit(song: Song, slot: KitSlot, kit: DrumKit): Song {
  return { ...song, kits: { ...song.kits, [slot]: kit } };
}

/** 番号を外す。使っていた行は、残った一番小さい番号に移す。最後の1つは外さない。 */
export function removeKit(song: Song, slot: KitSlot): Song {
  if (song.kits[slot] === undefined || kitSlots(song).length === 1) return song;
  const { [slot]: _, ...kits } = song.kits;
  const next = firstSlot({ kits });
  return {
    ...song,
    kits,
    drumRows: song.drumRows.map((row) => (row.slot === slot ? { ...row, slot: next } : row)),
  };
}

/** 曲から切り離したリズム。行ごとの音と、打つ位置。 */
export interface Rhythm {
  bars: number;
  rows: readonly { sound: DrumSound; steps: readonly number[] }[];
}

/** 今のドラムを、小節の頭から数えたリズムとして取り出す。打っていない行は入れない。 */
export function rhythmOf(song: Song): Rhythm {
  return {
    bars: song.bars,
    rows: song.drumRows.flatMap(({ id, sound }) => (song.drums[id] ? [{ sound, steps: song.drums[id].map((step) => step + (song.headCut ?? 0)) }] : [])),
  };
}

/**
 * 選んでいるパターンのドラムを、リズムに置き換える。曲の長さまでくり返し、はみ出す分は切る。
 * 同じ音の行は上から順に当てはめ、足りない行は下に足す。
 */
export function applyRhythm(song: Song, rhythm: Rhythm): Song {
  const total = song.bars * STEPS_PER_BAR;
  const once = rhythm.bars * STEPS_PER_BAR;
  let next = song;
  const used = new Set<string>();
  const drums: Record<string, number[]> = {};
  for (const { sound, steps } of rhythm.rows) {
    const free = () => next.drumRows.find((row) => row.sound === sound && !used.has(row.id));
    if (!free()) next = addDrumRow(next, sound);
    const row = free();
    // 行がいっぱいで足せない音は、あきらめる
    if (!row) continue;
    used.add(row.id);
    drums[row.id] = Array.from({ length: Math.ceil(total / once) }, (_, i) => i * once)
      .flatMap((offset) => steps.map((step) => step + offset))
      .filter((step) => step < total);
  }
  return { ...next, drums: tidyHits(next.drumRows, drums) };
}

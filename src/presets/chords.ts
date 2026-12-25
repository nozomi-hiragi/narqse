import { notesOverlap, sortNotes, STEPS_PER_BAR, type Note, type Pitch } from "../core/song";

/** 鳴らす高さ。メロディを上に足せるように、低めにまとめる。 */
const CHORDS = {
  C: ["C3", "E3", "G3"],
  Dm: ["D3", "F3", "A3"],
  E: ["E3", "G#3", "B3"],
  Em: ["E3", "G3", "B3"],
  F: ["F3", "A3", "C4"],
  G: ["G3", "B3", "D4"],
  Am: ["A3", "C4", "E4"],
} as const satisfies Record<string, readonly Pitch[]>;

export const PROGRESSION_IDS = ["bright", "royal", "sad", "pop", "nostalgic", "stylish", "dark"] as const;
export type ProgressionId = (typeof PROGRESSION_IDS)[number];

interface Progression {
  name: string;
  chords: readonly (keyof typeof CHORDS)[];
}

export const PROGRESSIONS: Record<ProgressionId, Progression> = {
  bright: { name: "明るい", chords: ["C", "F", "G", "C"] },
  royal: { name: "王道", chords: ["F", "G", "Em", "Am"] },
  sad: { name: "切ない", chords: ["Am", "F", "C", "G"] },
  pop: { name: "前向き", chords: ["C", "G", "Am", "F"] },
  nostalgic: { name: "なつかしい", chords: ["C", "Am", "F", "G"] },
  stylish: { name: "おしゃれ", chords: ["Dm", "G", "C", "Am"] },
  dark: { name: "暗い", chords: ["Am", "Dm", "E", "Am"] },
};

/**
 * 曲の長さを、コードが鳴る区切りに分ける。2小節では半小節ごと、4小節以上では1小節ごとに次のコードへ進み、
 * 余る分は進行の頭からくり返す。ベースも同じ区切りを使う。
 */
export function chordSlots(id: ProgressionId, bars: number) {
  const { chords } = PROGRESSIONS[id];
  const total = bars * STEPS_PER_BAR;
  const length = Math.min(STEPS_PER_BAR, total / chords.length);
  return Array.from({ length: total / length }, (_, i) => ({
    // 低い音から並んでいるので、先頭が根の音
    pitches: CHORDS[chords[i % chords.length]!],
    start: i * length,
    length,
  }));
}

/** 曲の長さぶんの和音。 */
export function chordNotes(id: ProgressionId, bars: number): Note[] {
  return sortNotes(
    chordSlots(id, bars).flatMap(({ pitches, start, length }) => pitches.map((pitch) => ({ pitch, start, length }))),
  );
}

/** 今のメロディに和音を足す。同じ高さで重なる古い音符は取り除く。 */
export function addChordNotes(melody: readonly Note[], chords: readonly Note[]): Note[] {
  return sortNotes([...melody.filter((old) => !chords.some((note) => notesOverlap(old, note))), ...chords]);
}

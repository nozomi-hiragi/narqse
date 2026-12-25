import { sortDrums, STEPS_PER_BAR, type DrumHit, type DrumSound } from "../core/song";

export const DRUM_PATTERN_IDS = ["eight_beat", "four_on_floor", "rock", "hiphop", "bossa_nova", "ballad", "ska"] as const;
export type DrumPatternId = (typeof DRUM_PATTERN_IDS)[number];

interface DrumPattern {
  name: string;
  detail: string;
  /** 1小節ぶん（16ステップ）の、鳴らすステップ。 */
  bar: Partial<Record<DrumSound, readonly number[]>>;
}

const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];
const OFFBEATS = [2, 6, 10, 14];
const BACKBEAT = [4, 12];

export const DRUM_PATTERNS: Record<DrumPatternId, DrumPattern> = {
  eight_beat: {
    name: "8ビート",
    detail: "いちばん基本の形。どんな曲にも合います",
    bar: { kick: [0, 8, 10], snare: BACKBEAT, hihat: EIGHTHS },
  },
  four_on_floor: {
    name: "4つ打ち",
    detail: "バスドラムが1拍ずつ。ダンス向き",
    bar: { kick: [0, 4, 8, 12], clap: BACKBEAT, hihat: OFFBEATS },
  },
  rock: {
    name: "ロック風",
    detail: "力強くまっすぐ進む形",
    bar: { kick: [0, 6, 8], snare: BACKBEAT, hihat: [0, 4, 8, 12] },
  },
  hiphop: {
    name: "ヒップホップ風",
    detail: "はねる感じの重いノリ。遅めのテンポが合います",
    bar: { kick: [0, 3, 10, 11], snare: BACKBEAT, hihat: [...EIGHTHS, 15] },
  },
  bossa_nova: {
    name: "ボサノバ風",
    detail: "ゆったりした南米風のリズム",
    bar: { kick: [0, 3, 4, 7, 8, 11, 12, 15], snare: [0, 3, 6, 10, 13], hihat: EIGHTHS },
  },
  ballad: {
    name: "バラード風",
    detail: "音が少なめで落ち着いた形",
    bar: { kick: [0, 10], snare: [8], hihat: EIGHTHS },
  },
  ska: {
    name: "スカ風",
    detail: "裏拍を刻む軽快な形。速めのテンポが合います",
    bar: { kick: [0, 8], snare: BACKBEAT, hihat: OFFBEATS, clap: OFFBEATS },
  },
};

/** パターンを曲の長さぶんくり返したドラム。 */
export function drumPatternHits(id: DrumPatternId, bars: number): DrumHit[] {
  const entries = Object.entries(DRUM_PATTERNS[id].bar) as [DrumSound, readonly number[]][];
  return sortDrums(
    Array.from({ length: bars }, (_, bar) => bar * STEPS_PER_BAR).flatMap((offset) =>
      entries.flatMap(([sound, steps]) => steps.map((step) => ({ sound, step: step + offset }))),
    ),
  );
}

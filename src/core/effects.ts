import { z } from "zod";
import { MIX_TRACKS, type MixTrack } from "./mixer";

/** 響き（ミキサーの reverb）が、どんな場所の響きに聞こえるか。 */
export const SPACES = ["room", "hall", "church"] as const;
export type Space = (typeof SPACES)[number];
export const SPACE_NAMES: Record<Space, string> = { room: "部屋", hall: "ホール", church: "教会" };

export const spaceSchema = z.enum(SPACES);
/** 0が「変えない」で、両側に動かせるつまみ。 */
export const balanceSchema = z.int().min(-100).max(100);
/** 0が「かけない」のつまみ。 */
export const amountSchema = z.int().min(0).max(100);

/** 列ごとの音の加工。左右、響き、やまびこの量はミキサー（mixer.ts）にある。 */
export const trackEffectsSchema = z.strictObject({
  /** 明るさ。マイナスでこもり、プラスではっきりする。 */
  tone: balanceSchema,
  /** 低音の量。 */
  low: balanceSchema,
  /** 迫力。太く、少しざらついた音になる。 */
  drive: amountSchema,
  /** 広がり。左右に広げる。 */
  width: amountSchema,
});
export const effectsSchema = z.strictObject({
  space: spaceSchema,
  drums: trackEffectsSchema,
  chords: trackEffectsSchema,
  bass: trackEffectsSchema,
  melody: trackEffectsSchema,
  recording: trackEffectsSchema,
});

export type TrackEffects = Readonly<z.infer<typeof trackEffectsSchema>>;
export type Effects = Readonly<Record<MixTrack, TrackEffects> & { space: Space }>;

export const NO_EFFECTS: TrackEffects = { tone: 0, low: 0, drive: 0, width: 0 };
export const DEFAULT_EFFECTS: Effects = {
  space: "hall",
  drums: NO_EFFECTS,
  chords: NO_EFFECTS,
  bass: NO_EFFECTS,
  melody: NO_EFFECTS,
  recording: NO_EFFECTS,
};

/** 専門用語を知らなくても選べる、まとめて変える設定。響きの場所と、ミキサーの設定は変えない。 */
export const EFFECT_PRESET_IDS = ["plain", "warm", "clear", "power", "retro"] as const;
export type EffectPresetId = (typeof EFFECT_PRESET_IDS)[number];

export const EFFECT_PRESETS: Record<EffectPresetId, { name: string; detail: string; tracks: Record<MixTrack, TrackEffects> }> = {
  plain: {
    name: "そのまま",
    detail: "加工を全部やめる",
    tracks: { drums: NO_EFFECTS, chords: NO_EFFECTS, bass: NO_EFFECTS, melody: NO_EFFECTS, recording: NO_EFFECTS },
  },
  warm: {
    name: "あたたかい",
    detail: "角が取れて、やさしい音",
    tracks: {
      drums: { tone: -35, low: 20, drive: 15, width: 0 },
      bass: { tone: -20, low: 10, drive: 15, width: 0 },
      chords: { tone: -30, low: 20, drive: 15, width: 30 },
      melody: { tone: -30, low: 20, drive: 15, width: 30 },
      recording: { tone: -15, low: 15, drive: 10, width: 0 },
    },
  },
  clear: {
    name: "くっきり",
    detail: "明るく、聞き取りやすい音",
    tracks: {
      drums: { tone: 35, low: 0, drive: 0, width: 0 },
      bass: { tone: 25, low: 0, drive: 0, width: 0 },
      chords: { tone: 40, low: -15, drive: 0, width: 25 },
      melody: { tone: 40, low: -15, drive: 0, width: 25 },
      recording: { tone: 35, low: -25, drive: 0, width: 0 },
    },
  },
  power: {
    name: "迫力",
    detail: "太くて力強い音",
    tracks: {
      drums: { tone: 15, low: 40, drive: 50, width: 0 },
      bass: { tone: 15, low: 15, drive: 40, width: 0 },
      chords: { tone: 10, low: 15, drive: 45, width: 40 },
      melody: { tone: 10, low: 15, drive: 45, width: 40 },
      recording: { tone: 15, low: 0, drive: 25, width: 0 },
    },
  },
  retro: {
    name: "レトロ",
    detail: "古いラジオのような音",
    tracks: {
      drums: { tone: -75, low: -45, drive: 60, width: 0 },
      bass: { tone: -50, low: -30, drive: 40, width: 0 },
      chords: { tone: -70, low: -50, drive: 45, width: 0 },
      melody: { tone: -70, low: -50, drive: 45, width: 0 },
      recording: { tone: -60, low: -70, drive: 40, width: 0 },
    },
  },
};

/** まとめて変える設定のどれと同じか。手で変えていて、どれとも違えばnull。 */
export function effectPresetOf(effects: Effects): EffectPresetId | null {
  const same = (a: TrackEffects, b: TrackEffects) =>
    a.tone === b.tone && a.low === b.low && a.drive === b.drive && a.width === b.width;
  return (
    EFFECT_PRESET_IDS.find((id) => MIX_TRACKS.every((track) => same(effects[track], EFFECT_PRESETS[id].tracks[track]))) ?? null
  );
}

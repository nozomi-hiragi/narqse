import { z } from "zod";

/** 左右やエフェクトを持つ列。全体（master）には付けない。 */
export const MIX_TRACKS = ["drums", "chords", "melody", "bass", "recording"] as const;
export type MixTrack = (typeof MIX_TRACKS)[number];
export const MIX_TRACK_NAMES: Record<MixTrack, string> = {
  drums: "ドラム", chords: "コード", melody: "メロディ", bass: "ベース", recording: "録音",
};

export const mixTrackSchema = z.enum(MIX_TRACKS);
export const panSchema = z.int().min(-100).max(100);
export const effectSchema = z.int().min(0).max(100);

export const trackMixSchema = z.strictObject({
  mute: z.boolean(),
  solo: z.boolean(),
  pan: panSchema,
  reverb: effectSchema,
  delay: effectSchema,
});
export const mixSchema = z.strictObject({
  drums: trackMixSchema,
  chords: trackMixSchema,
  melody: trackMixSchema,
  bass: trackMixSchema,
  recording: trackMixSchema,
});

export type TrackMix = Readonly<z.infer<typeof trackMixSchema>>;
export type Mix = Readonly<Record<MixTrack, TrackMix>>;

const DEFAULT_TRACK_MIX: TrackMix = { mute: false, solo: false, pan: 0, reverb: 0, delay: 0 };
export const DEFAULT_MIX: Mix = {
  drums: DEFAULT_TRACK_MIX,
  chords: DEFAULT_TRACK_MIX,
  melody: DEFAULT_TRACK_MIX,
  bass: DEFAULT_TRACK_MIX,
  recording: DEFAULT_TRACK_MIX,
};

/** ミュートはソロより優先する。どれかがソロなら、ソロでない列は鳴らさない。 */
export function isAudible(mix: Mix, track: MixTrack): boolean {
  return !mix[track].mute && (mix[track].solo || !MIX_TRACKS.some((other) => mix[other].solo));
}

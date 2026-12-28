import { z } from "zod";
import { DEFAULT_DRUM_ROWS, DRUM_SOUNDS, type DrumSound } from "./drums";
import { DEFAULT_EFFECTS, effectsSchema } from "./effects";
import { DEFAULT_MIX, mixSchema } from "./mixer";

export const STEPS_PER_BEAT = 4;
export const BEATS_PER_BAR = 4;
export const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR;
/** 曲の長さ（小節数）として選べる値。 */
export const BARS_OPTIONS = [2, 4, 8] as const;
export const DEFAULT_BARS = 2;
/** 一番長い曲のステップ数。今の曲のステップ数は songSteps で調べる。 */
export const MAX_STEPS = 8 * STEPS_PER_BAR;

export const TEMPO_MIN = 40;
export const TEMPO_MAX = 240;

export { DEFAULT_DRUM_ROWS, DRUM_NAMES, DRUM_SHORT_NAMES, DRUM_SOUNDS, type DrumSound } from "./drums";
/** ドラムの音色の組。どれを選んでも、鳴らせる音の種類は DRUM_SOUNDS のまま。 */
export const DRUM_KITS = ["standard", "electro", "live", "retro"] as const;
export const DRUM_KIT_NAMES: Record<(typeof DRUM_KITS)[number], string> = {
  standard: "標準",
  electro: "エレクトロ",
  live: "生ドラム風",
  retro: "レトロ",
};

/** 1オクターブの音の名前。C=0〜B=11の順。 */
export const KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const OCTAVES = [1, 2, 3, 4, 5, 6, 7] as const;
type PitchText = `${(typeof KEY_NAMES)[number]}${(typeof OCTAVES)[number]}` | "C8";

/** 低い音から順の、C1〜C8の半音ぜんぶ。黒鍵の名前はシャープだけを使う。 */
export const PITCHES: readonly PitchText[] = [
  ...OCTAVES.flatMap((octave) => KEY_NAMES.map((name) => `${name}${octave}` as const)),
  "C8",
];
/** C3〜C6の37音。キー配置の置き場所、画面の鍵盤の基準、スマホの鍵盤。 */
export const KEY_PITCHES: readonly PitchText[] = PITCHES.slice(PITCHES.indexOf("C3"), PITCHES.indexOf("C6") + 1);

export const VOLUME_TARGETS = ["master", "drums", "bass", "melody", "recording"] as const;

export const MELODY_SOUNDS = [
  "soft", "piano", "epiano", "organ", "guitar", "strings", "lead", "bell", "bass", "synthbass",
] as const;
export const MELODY_SOUND_NAMES: Record<(typeof MELODY_SOUNDS)[number], string> = {
  soft: "やわらかい",
  piano: "ピアノ風",
  epiano: "エレピ",
  organ: "オルガン風",
  guitar: "ギター風",
  strings: "ストリングス",
  lead: "シンセ",
  bell: "ベル",
  bass: "ベース",
  synthbass: "シンセベース",
};

/** 音符を置ける列。どちらも同じ高さの範囲を使い、ベースは1オクターブ低く鳴る。 */
export const NOTE_PARTS = ["melody", "bass"] as const;
export const NOTE_PART_NAMES: Record<(typeof NOTE_PARTS)[number], string> = { melody: "メロディ", bass: "ベース" };
/** ベースの列で選べる音色。 */
export const BASS_SOUNDS = ["bass", "synthbass"] as const satisfies readonly (typeof MELODY_SOUNDS)[number][];

export const barsSchema = z.literal(BARS_OPTIONS);
export const melodySoundSchema = z.enum(MELODY_SOUNDS);
export const bassSoundSchema = z.enum(BASS_SOUNDS);
export const notePartSchema = z.enum(NOTE_PARTS);
export const drumSoundSchema = z.enum(DRUM_SOUNDS);
export const drumKitSchema = z.enum(DRUM_KITS);
export const pitchSchema = z.enum(PITCHES);
export const volumeTargetSchema = z.enum(VOLUME_TARGETS);
export const stepSchema = z.int().min(0).max(MAX_STEPS - 1);
export const lengthSchema = z.int().min(1).max(MAX_STEPS);
export const tempoSchema = z.int().min(TEMPO_MIN).max(TEMPO_MAX);
export const volumeSchema = z.int().min(0).max(100);

export const drumHitSchema = z.strictObject({ sound: drumSoundSchema, step: stepSchema });
export const noteSchema = z
  .strictObject({ pitch: pitchSchema, start: stepSchema, length: lengthSchema })
  .refine((note) => note.start + note.length <= MAX_STEPS, "音符が曲の終わりをはみ出しています");

/** パターンの記号。最大8つ。 */
export const PATTERN_IDS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export const patternIdSchema = z.enum(PATTERN_IDS);
export type PatternId = z.infer<typeof patternIdSchema>;
export const PATTERN_NAME_MAX = 20;
/** 並びに置けるパターンの数。 */
export const ARRANGEMENT_MAX = 32;

/** 録音の情報。音の本体は大きいので曲には入れず、id で IndexedDB に置く。 */
export const recordingSchema = z.strictObject({
  id: z.string().min(1).max(100),
  durationSec: z.number().positive().max(60),
  /** 録ったときのテンポ。 */
  tempo: tempoSchema,
  /** 録ったときのパターン。パターンがなかった版の録音には無く、Aを指す。 */
  pattern: patternIdSchema.optional(),
});
export const DEFAULT_RECORDING_VOLUME = 80;
/** ベースは耳に大きく届くので、ドラムとそろう大きさにする。 */
export const DEFAULT_BASS_VOLUME = 65;

export type Recording = Readonly<z.infer<typeof recordingSchema>>;
export type Bars = z.infer<typeof barsSchema>;
export type MelodySound = z.infer<typeof melodySoundSchema>;
export type BassSound = z.infer<typeof bassSoundSchema>;
export type NotePart = z.infer<typeof notePartSchema>;
export type DrumKit = z.infer<typeof drumKitSchema>;
export type Pitch = z.infer<typeof pitchSchema>;
export type VolumeTarget = z.infer<typeof volumeTargetSchema>;
export type DrumHit = Readonly<z.infer<typeof drumHitSchema>>;
export type Note = Readonly<z.infer<typeof noteSchema>>;

/** パターンの中身が、長さに収まっているか。 */
function fitsBars(p: { bars: number; drums: readonly DrumHit[]; melody: readonly Note[]; bass: readonly Note[] }): boolean {
  return (
    p.drums.every((hit) => hit.step < p.bars * STEPS_PER_BAR) &&
    [...p.melody, ...p.bass].every((n) => n.start + n.length <= p.bars * STEPS_PER_BAR)
  );
}

export const patternSchema = z
  .strictObject({
    id: patternIdSchema,
    name: z.string().max(PATTERN_NAME_MAX),
    bars: barsSchema,
    drums: z.array(drumHitSchema).readonly(),
    melody: z.array(noteSchema).readonly(),
    bass: z.array(noteSchema).readonly(),
  })
  .refine(fitsBars, "パターンの長さをはみ出しています")
  .refine((p) => !hasDuplicateHits(p.drums), "同じドラムが重なっています")
  .refine((p) => !hasOverlap(p.melody) && !hasOverlap(p.bass), "同じ高さの音符が重なっています");

export type Pattern = Readonly<z.infer<typeof patternSchema>>;

export const songSchema = z
  .strictObject({
    version: z.literal(1),
    bars: barsSchema,
    tempo: tempoSchema,
    volumes: z.strictObject({
      master: volumeSchema,
      drums: volumeSchema,
      bass: volumeSchema,
      melody: volumeSchema,
      recording: volumeSchema,
    }),
    recording: recordingSchema.nullable(),
    mixer: mixSchema,
    effects: effectsSchema,
    drumKit: drumKitSchema,
    melodySound: melodySoundSchema,
    bassSound: bassSoundSchema,
    /** ドラムのマス目の行。上から順の、音の種類。どのパターンでも同じで、同じ音は1行だけ。 */
    drumRows: z.array(drumSoundSchema).min(1).readonly(),
    drums: z.array(drumHitSchema).readonly(),
    melody: z.array(noteSchema).readonly(),
    bass: z.array(noteSchema).readonly(),
    // bars / drums / melody / bass は、選んでいるパターンの中身。ほかのパターンは otherPatterns に置く。
    patternId: patternIdSchema,
    patternName: z.string().max(PATTERN_NAME_MAX),
    otherPatterns: z.array(patternSchema).max(PATTERN_IDS.length - 1).readonly(),
    arrangement: z.array(patternIdSchema).min(1).max(ARRANGEMENT_MAX).readonly(),
  })
  .refine(fitsBars, "曲の長さをはみ出しています")
  .refine((song) => {
    const ids = [song.patternId, ...song.otherPatterns.map((p) => p.id)];
    return new Set(ids).size === ids.length && song.arrangement.every((id) => ids.includes(id));
  }, "パターンか並びが正しくありません")
  .refine((song) => !hasDuplicateHits(song.drums), "同じドラムが重なっています")
  .refine((song) => {
    const rows = new Set(song.drumRows);
    return (
      rows.size === song.drumRows.length &&
      [song, ...song.otherPatterns].every((p) => p.drums.every((hit) => rows.has(hit.sound)))
    );
  }, "ドラムの行が正しくありません")
  .refine((song) => !hasOverlap(song.melody) && !hasOverlap(song.bass), "同じ高さの音符が重なっています");

export type Song = Readonly<z.infer<typeof songSchema>>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 録音や音色の選択、ミキサー、エフェクト、パターン、ベース、ドラムの行がなかった版で保存した曲に、足りない項目を補う。
 * 版の番号は1のまま。検証（songSchema）の前に通す。
 */
export function fillMissingSongFields(data: unknown): unknown {
  if (!isObject(data) || !isObject(data.volumes)) return data;
  const { mixer, effects, otherPatterns } = data;
  return {
    recording: null,
    melodySound: "soft",
    bassSound: "bass",
    bass: [],
    drumKit: "standard",
    drumRows: DEFAULT_DRUM_ROWS,
    patternId: "A",
    patternName: "",
    arrangement: ["A"],
    ...data,
    volumes: { recording: DEFAULT_RECORDING_VOLUME, bass: DEFAULT_BASS_VOLUME, ...data.volumes },
    mixer: isObject(mixer) ? { ...DEFAULT_MIX, ...mixer } : (mixer ?? DEFAULT_MIX),
    effects: isObject(effects) ? { ...DEFAULT_EFFECTS, ...effects } : (effects ?? DEFAULT_EFFECTS),
    otherPatterns: Array.isArray(otherPatterns)
      ? otherPatterns.map((pattern) => (isObject(pattern) ? { bass: [], ...pattern } : pattern))
      : (otherPatterns ?? []),
  };
}

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SOLFEGE: Record<string, string> = { C: "ド", D: "レ", E: "ミ", F: "ファ", G: "ソ", A: "ラ", B: "シ" };

export function isBlackKey(pitch: Pitch): boolean {
  return pitch.includes("#");
}

/** MIDIのノート番号。C4 = 60。 */
export function pitchMidi(pitch: Pitch): number {
  return (Number(pitch.at(-1)) + 1) * 12 + SEMITONES[pitch.charAt(0)]! + (isBlackKey(pitch) ? 1 : 0);
}

/** 画面に出す音名（ド、ド#、レ…）。 */
export function solfege(pitch: Pitch): string {
  return `${SOLFEGE[pitch.charAt(0)]}${isBlackKey(pitch) ? "#" : ""}`;
}

/** 読み上げや一覧で使う名前。例: ド#（C#4） */
export function pitchName(pitch: Pitch): string {
  return `${solfege(pitch)}（${pitch}）`;
}

export function songSteps(song: Song): number {
  return song.bars * STEPS_PER_BAR;
}

export function notesOverlap(a: Note, b: Note): boolean {
  return a.pitch === b.pitch && a.start < b.start + b.length && b.start < a.start + a.length;
}

function hasDuplicateHits(hits: readonly DrumHit[]): boolean {
  return new Set(hits.map((hit) => `${hit.sound}:${hit.step}`)).size !== hits.length;
}

function hasOverlap(notes: readonly Note[]): boolean {
  return notes.some((note, i) => notes.slice(i + 1).some((other) => notesOverlap(note, other)));
}

export function sortDrums(hits: readonly DrumHit[]): DrumHit[] {
  return [...hits].sort(
    (a, b) => a.step - b.step || DRUM_SOUNDS.indexOf(a.sound) - DRUM_SOUNDS.indexOf(b.sound),
  );
}

export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort(
    (a, b) => a.start - b.start || PITCHES.indexOf(a.pitch) - PITCHES.indexOf(b.pitch),
  );
}

const hits = (sound: DrumSound, steps: number[]): DrumHit[] => steps.map((step) => ({ sound, step }));
const note = (pitch: Pitch, start: number, length: number): Note => ({ pitch, start, length });

/** 初めて開いたときの見本。再生を押すだけで音が鳴るようにする。 */
export const EXAMPLE_SONG: Song = {
  version: 1,
  bars: DEFAULT_BARS,
  tempo: 110,
  volumes: { master: 80, drums: 80, bass: DEFAULT_BASS_VOLUME, melody: 70, recording: DEFAULT_RECORDING_VOLUME },
  recording: null,
  melodySound: "soft",
  bassSound: "bass",
  mixer: DEFAULT_MIX,
  effects: DEFAULT_EFFECTS,
  drumKit: "standard",
  drumRows: DEFAULT_DRUM_ROWS,
  drums: sortDrums([
    ...hits("kick", [0, 8, 10, 16, 24, 26]),
    ...hits("snare", [4, 12, 20, 28]),
    ...hits("hihat", [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]),
    ...hits("clap", [28]),
  ]),
  melody: sortNotes([
    note("E4", 0, 2), note("G4", 3, 2), note("A4", 6, 2), note("C5", 8, 4), note("A4", 13, 2),
    note("G4", 16, 3), note("D4", 20, 2), note("E4", 22, 2), note("C4", 24, 6),
  ]),
  bass: [],
  patternId: "A",
  patternName: "",
  otherPatterns: [],
  arrangement: ["A"],
};

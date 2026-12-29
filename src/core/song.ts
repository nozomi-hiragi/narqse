import { z } from "zod";
import { CHORD_INTERVALS, CHORD_TYPES } from "./chordTypes";
import { DEFAULT_DRUM_ROWS, DRUM_SOUNDS } from "./drums";
import { DEFAULT_EFFECTS, effectsSchema } from "./effects";
import { DEFAULT_MIX, mixSchema } from "./mixer";

export const STEPS_PER_BEAT = 4;
export const BEATS_PER_BAR = 4;
export const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR;
/** 曲の長さ（小節数）として選べる値。 */
/** お手本を入れるときなどに、のばす先の長さ。曲の長さは1〜BARS_MAX小節で自由に決められる。 */
export const BARS_OPTIONS = [2, 4, 8] as const;
export const BARS_MAX = 16;
export const DEFAULT_BARS = 2;
/** 一番長い曲のステップ数。今の曲のステップ数は songSteps で調べる。 */
export const MAX_STEPS = BARS_MAX * STEPS_PER_BAR;

export const TEMPO_MIN = 40;
export const TEMPO_MAX = 240;

export {
  DEFAULT_DRUM_ROWS, DRUM_INFO, DRUM_NAMES, DRUM_ROLE_NAMES, DRUMS_BY_ROLE, DRUM_SHORT_NAMES, DRUM_SOUNDS, type DrumSound,
} from "./drums";
/** ドラムの音色の組。どれを選んでも、鳴らせる音の種類は DRUM_SOUNDS のまま。 */
export const DRUM_KITS = ["standard", "electro", "live", "retro"] as const;
export const DRUM_KIT_NAMES: Record<(typeof DRUM_KITS)[number], string> = {
  standard: "標準",
  electro: "エレクトロ",
  live: "生ドラム風",
  retro: "レトロ",
};
/** キットを登録できる番号。 */
export const KIT_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export const DRUM_ROWS_MAX = 32;

/** 1オクターブの音の名前。C=0〜B=11の順。 */
export const KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const OCTAVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
type PitchText = `${(typeof KEY_NAMES)[number]}${(typeof OCTAVES)[number]}`;

/** 低い音から順の、C0〜G9の半音ぜんぶ。G9はMIDIの一番高い音。黒鍵の名前はシャープだけを使う。 */
export const PITCHES: readonly PitchText[] = OCTAVES
  .flatMap((octave) => KEY_NAMES.map((name) => `${name}${octave}` as const))
  .slice(0, 9 * KEY_NAMES.length + KEY_NAMES.indexOf("G") + 1);
/** C3〜C6の37音。キー配置の置き場所、画面の鍵盤の基準、スマホの鍵盤。 */
export const KEY_PITCHES: readonly PitchText[] = PITCHES.slice(PITCHES.indexOf("C3"), PITCHES.indexOf("C6") + 1);

export const VOLUME_TARGETS = ["master", "drums", "chords", "melody", "bass", "recording"] as const;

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
/** 音の高さがある段。コードは、メロディの音色で鳴る。 */
export const PITCHED_PARTS = [...NOTE_PARTS, "chords"] as const;
export type PitchedPart = (typeof PITCHED_PARTS)[number];
/** ベースの列で選べる音色。 */
export const BASS_SOUNDS = ["bass", "synthbass"] as const satisfies readonly (typeof MELODY_SOUNDS)[number][];

export const barsSchema = z.int().min(1).max(BARS_MAX);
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

export const kitSlotSchema = z.literal(KIT_SLOTS);
export const drumRowIdSchema = z.string().regex(/^r[1-9]\d{0,5}$/);
/** ドラムのマス目の1行。どの音を、何番のキットで鳴らすか。役割や名前は DRUM_INFO にある。 */
export const drumRowSchema = z.strictObject({ id: drumRowIdSchema, sound: drumSoundSchema, slot: kitSlotSchema });
/** 打った位置。行のIDごとの、鳴らすステップ。 */
export const drumHitsSchema = z
  .record(drumRowIdSchema, z.array(stepSchema).readonly())
  .refine((hits) => Object.values(hits).every((steps) => new Set(steps).size === steps.length), "同じドラムが重なっています");
export const noteSchema = z
  .strictObject({ pitch: pitchSchema, start: stepSchema, length: lengthSchema })
  .refine((note) => note.start + note.length <= MAX_STEPS, "音符が曲の終わりをはみ出しています");

export const SCALES = ["major", "minor"] as const;
export const SCALE_NAMES: Record<(typeof SCALES)[number], string> = { major: "メジャー", minor: "マイナー" };
export const keyNameSchema = z.enum(KEY_NAMES);
export const scaleSchema = z.enum(SCALES);
/** 曲のキー。start から、次のキーの手前まで続く。 */
export const songKeySchema = z.strictObject({ start: stepSchema, key: keyNameSchema, scale: scaleSchema });
const keysSchema = z
  .array(songKeySchema)
  .min(1)
  .readonly()
  .refine((keys) => keys[0]?.start === 0, "最初のキーは曲の頭に置いてください")
  .refine((keys) => keys.every((key, i) => i === 0 || keys[i - 1]!.start < key.start), "キーが前から順に並んでいません");

/** 長調の音階での番号（主音が1）と、半音のずれ。短調のキーでは、同じ音を使う長調で数える。 */
const degreeShape = { degree: z.int().min(1).max(7), shift: z.literal([-1, 1]).optional() };
const chordShape = {
  ...degreeShape,
  type: z.enum(CHORD_TYPES),
  /** 一番低い音。なければルート。 */
  bass: z.strictObject(degreeShape).optional(),
};
/** 進行の中のコード1つ。キーの中の番号で覚えるので、キーを変えると名前と音も変わる。 */
export const trackChordSchema = z.strictObject(chordShape);
export type TrackChord = Readonly<z.infer<typeof trackChordSchema>>;
/** コードの中に打ち込んだ音。コードの何番目の音かで覚えるので、別のコードに替わっても、そのコードの音で鳴る。 */
export const chordHitSchema = z.strictObject({
  /** コードの低いほうから数えた番号。0が一番下。 */
  tone: z.int().min(0).max(7),
  /** もとの高さから、何オクターブずらすか。 */
  octave: z.int().min(-1).max(1),
  /** コードの頭から数えたステップ。 */
  start: stepSchema,
  length: lengthSchema,
});
export type ChordHit = Readonly<z.infer<typeof chordHitSchema>>;
export const chordHitsSchema = z.array(chordHitSchema).max(512).readonly();
/** コードの弾き方。hold は伸ばす。dandadun は、左でルートを1音、右で和音を刻む。 */
export const CHORD_STYLES = ["hold", "quarter", "eighth", "offbeat", "dotted", "zuncha", "dandadun", "drive", "arp-up", "arp-turn"] as const;
export const CHORD_STYLE_NAMES: Record<(typeof CHORD_STYLES)[number], string> = {
  hold: "伸ばす", quarter: "1拍ずつ", eighth: "8分で刻む", offbeat: "裏で鳴らす", dotted: "3・3・2",
  zuncha: "ズンチャ", dandadun: "ダンダドゥン", drive: "左で8分、右は伸ばす", "arp-up": "アルペジオ（上がる）", "arp-turn": "アルペジオ（上がって下がる）",
};
export const chordStyleSchema = z.enum(CHORD_STYLES);
/** 自分で作った刻み。length ステップごとにくり返す。 */
export const chordBeatSchema = z.strictObject({ name: z.string().min(1).max(30), length: lengthSchema, hits: chordHitsSchema });
export type ChordBeat = Readonly<z.infer<typeof chordBeatSchema>>;
/** コードの段のトラックの番号。 */
export const trackIdSchema = z.int().min(0).max(99);
/** コードの段のトラック。進行を1つ持ち、ノートへ前から順にコードを付ける。 */
export const chordTrackSchema = z.strictObject({
  id: trackIdSchema,
  name: z.string().max(30),
  progression: z.array(trackChordSchema).max(64).readonly(),
  /** 1小節目の最初のノートに付ける、進行の何番目か。省略すると1番目。 */
  from: z.int().min(1).max(64).optional(),
  /** ノートの置き方を変えたか。変えていれば、進行を選び直しても置き方を残す。 */
  edited: z.boolean().optional(),
  /** 弾き方。省略すると伸ばす。 */
  style: chordStyleSchema.optional(),
  /** 自分で作った刻み。あれば、弾き方の代わりに使う。 */
  beat: chordBeatSchema.optional(),
});
export type ChordTrack = Readonly<z.infer<typeof chordTrackSchema>>;
const chordTracksSchema = z
  .array(chordTrackSchema)
  .max(6)
  .readonly()
  .refine((tracks) => new Set(tracks.map(({ id }) => id)).size === tracks.length)
  .optional();
/** 次のコードへのつなぎ方。 */
export const CHORD_LINKS = ["walk", "early", "twofive"] as const;
export const CHORD_LINK_NAMES: Record<(typeof CHORD_LINKS)[number], string> = { walk: "ウォーキング", early: "先取り", twofive: "ツーファイブ" };
/** つなぎを選んだときの長さ（1拍）。あとから端をつまんで変えられる。 */
export const CHORD_LINK_LENGTH = 4;
export const chordLinkSchema = z.strictObject({
  kind: z.enum(CHORD_LINKS),
  length: lengthSchema,
  /** 音を直したときの長さ。あとでこれより長くした所は、コードの音のまま鳴らす。 */
  made: lengthSchema.optional(),
  /** 自分で直した音。省略すると、種類に合わせて作る。 */
  notes: z
    .array(
      z.strictObject({
        /** 次のコードのルート（オクターブ3）から、何半音上か。 */
        offset: z.int().min(-60).max(84),
        /** 次のコードの何ステップ前に鳴らすか。 */
        before: lengthSchema,
        length: lengthSchema,
      }),
    )
    .max(512)
    .readonly()
    .optional(),
});
export type ChordLink = Readonly<z.infer<typeof chordLinkSchema>>;
/** コードの段のノート1つと、付いているコード。 */
export const chordBlockSchema = z.strictObject({
  ...chordShape,
  /** 入っているトラック。省略すると0。 */
  track: trackIdSchema.optional(),
  /** このコードだけの刻み。どちらもなければ、トラックの刻みで鳴る。 */
  style: chordStyleSchema.optional(),
  beat: chordBeatSchema.optional(),
  /** 自分で打ち込んだ音。あれば、刻みの代わりに鳴る。 */
  hits: chordHitsSchema.optional(),
  /** 次のコードへのつなぎ。すぐ後ろにコードが続くときだけ鳴る。 */
  link: chordLinkSchema.optional(),
  start: stepSchema,
  length: lengthSchema,
});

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
  durationSec: z.number().positive().max(100),
  /** 録ったときのテンポ。 */
  tempo: tempoSchema,
  /** 録ったときのパターン。パターンがなかった版の録音には無く、Aを指す。 */
  pattern: patternIdSchema.optional(),
  /** 録音が始まるステップ。録ったあとで曲の頭を動かすと変わる。省略すると0。負の数なら、頭が切れている。 */
  start: z.int().optional(),
});
export const DEFAULT_RECORDING_VOLUME = 80;
/** ベースは耳に大きく届くので、ドラムとそろう大きさにする。 */
export const DEFAULT_BASS_VOLUME = 65;
export const DEFAULT_CHORDS_VOLUME = 70;

export type Recording = Readonly<z.infer<typeof recordingSchema>>;
export type Bars = z.infer<typeof barsSchema>;
export type MelodySound = z.infer<typeof melodySoundSchema>;
export type BassSound = z.infer<typeof bassSoundSchema>;
export type NotePart = z.infer<typeof notePartSchema>;
export type DrumKit = z.infer<typeof drumKitSchema>;
export type Pitch = z.infer<typeof pitchSchema>;
export type VolumeTarget = z.infer<typeof volumeTargetSchema>;
export type KitSlot = z.infer<typeof kitSlotSchema>;
export type DrumRow = Readonly<z.infer<typeof drumRowSchema>>;
export type DrumHits = Readonly<z.infer<typeof drumHitsSchema>>;
export type Scale = z.infer<typeof scaleSchema>;
export type SongKey = Readonly<z.infer<typeof songKeySchema>>;
export type ChordBlock = Readonly<z.infer<typeof chordBlockSchema>>;
export type Note = Readonly<z.infer<typeof noteSchema>>;

/** 曲の頭と終わりをマス単位で決めるための、はじめの小節の頭と、最後の小節の終わりから切るステップ数。省略すると0。 */
const cutSchema = z.int().min(1).max(STEPS_PER_BAR - 1).optional();
export interface Length {
  readonly bars: number;
  readonly headCut?: number | undefined;
  readonly tailCut?: number | undefined;
  /** 最初の小節の番号。頭を動かしても1小節目の場所が変わらないように、増減した分だけずれる。1小節目より前は0以下。 */
  readonly firstBar?: number | undefined;
}
/** 番号のない短い小節は、1小節目の手前とみなす。 */
const defaultFirstBar = (headCut: number | undefined) => (headCut ? 0 : 1);
/** 曲の頭が、1小節目の頭から数えて何ステップ目か。手前なら負。 */
export const startPhase = ({ headCut, firstBar = defaultFirstBar(headCut) }: Pick<Length, "headCut" | "firstBar">): number => (firstBar - 1) * STEPS_PER_BAR + (headCut ?? 0);
/** 一番短い曲のステップ数。 */
export const STEPS_MIN = STEPS_PER_BEAT;
/** パターンのステップ数。 */
export const patternSteps = ({ bars, headCut = 0, tailCut = 0 }: Length): number => bars * STEPS_PER_BAR - headCut - tailCut;

/** 頭と終わりを、それぞれステップ数だけ外へ広げる（負なら縮める）。長すぎるか短すぎれば null。 */
export function stretch(length: Length, { start = 0, end = 0 }: { start?: number; end?: number }): Length | null {
  const side = (cut: number, by: number) => {
    const bars = Math.ceil((by - cut) / STEPS_PER_BAR);
    return { bars, cut: bars * STEPS_PER_BAR + cut - by };
  };
  const head = side(length.headCut ?? 0, start);
  const tail = side(length.tailCut ?? 0, end);
  const bars = length.bars + head.bars + tail.bars;
  const headCut = head.cut || undefined;
  const firstBar = (length.firstBar ?? defaultFirstBar(length.headCut)) - head.bars;
  const next = { bars, headCut, tailCut: tail.cut || undefined, firstBar: firstBar === defaultFirstBar(headCut) ? undefined : firstBar };
  return bars >= 1 && bars <= BARS_MAX && patternSteps(next) >= STEPS_MIN ? next : null;
}

/** パターンの中身が、長さに収まっているか。 */
function fitsBars(p: Length & {
  drums: DrumHits;
  keys: readonly SongKey[];
  chords: readonly ChordBlock[];
  melody: readonly Note[];
  bass: readonly Note[];
}): boolean {
  const total = patternSteps(p);
  return (
    total >= STEPS_MIN &&
    Object.values(p.drums).every((steps) => steps.every((step) => step < total)) &&
    p.keys.every(({ start }) => start < total) &&
    [...p.chords, ...p.melody, ...p.bass].every((n) => n.start + n.length <= total)
  );
}

export const patternSchema = z
  .strictObject({
    id: patternIdSchema,
    name: z.string().max(PATTERN_NAME_MAX),
    bars: barsSchema,
    headCut: cutSchema,
    tailCut: cutSchema,
    firstBar: z.int().min(-BARS_MAX * 100).max(BARS_MAX * 100).optional(),
    drums: drumHitsSchema,
    keys: keysSchema,
    chords: z.array(chordBlockSchema).readonly(),
    chordTracks: chordTracksSchema,
    melody: z.array(noteSchema).readonly(),
    bass: z.array(noteSchema).readonly(),
  })
  .refine(fitsBars, "パターンの長さをはみ出しています")
  .refine((p) => inOrder(p.chords), "コードが重なっています")
  .refine((p) => !hasOverlap(p.melody) && !hasOverlap(p.bass), "同じ高さの音符が重なっています");

export type Pattern = Readonly<z.infer<typeof patternSchema>>;

export const songSchema = z
  .strictObject({
    version: z.literal(1),
    bars: barsSchema,
    headCut: cutSchema,
    tailCut: cutSchema,
    firstBar: z.int().min(-BARS_MAX * 100).max(BARS_MAX * 100).optional(),
    tempo: tempoSchema,
    volumes: z.strictObject({
      master: volumeSchema,
      drums: volumeSchema,
      chords: volumeSchema,
      melody: volumeSchema,
      bass: volumeSchema,
      recording: volumeSchema,
    }),
    recording: recordingSchema.nullable(),
    mixer: mixSchema,
    effects: effectsSchema,
    /** 番号を付けて登録したドラムのキット。替えると、その番号の行の音がまとめて変わる。 */
    kits: z.partialRecord(z.enum(["1", "2", "3", "4", "5", "6", "7", "8"]), drumKitSchema).readonly(),
    melodySound: melodySoundSchema,
    bassSound: bassSoundSchema,
    /** ドラムのマス目の行。上から順。どのパターンでも同じ。 */
    drumRows: z.array(drumRowSchema).min(1).max(DRUM_ROWS_MAX).readonly(),
    drums: drumHitsSchema,
    /** キーと転調。いつも頭に1つある。 */
    keys: keysSchema,
    chords: z.array(chordBlockSchema).readonly(),
    chordTracks: chordTracksSchema,
    melody: z.array(noteSchema).readonly(),
    bass: z.array(noteSchema).readonly(),
    // bars / drums / keys / chords / melody / bass は、選んでいるパターンの中身。ほかのパターンは otherPatterns に置く。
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
  .refine((song) => inOrder(song.chords), "コードが重なっています")
  .refine((song) => {
    const rows = new Set(song.drumRows.map((row) => row.id));
    return (
      rows.size === song.drumRows.length &&
      song.drumRows.every((row) => song.kits[row.slot] !== undefined) &&
      [song, ...song.otherPatterns].every((p) => Object.keys(p.drums).every((id) => rows.has(id)))
    );
  }, "ドラムの行かキットが正しくありません")
  .refine((song) => !hasOverlap(song.melody) && !hasOverlap(song.bass), "同じ高さの音符が重なっています");

export type Song = Readonly<z.infer<typeof songSchema>>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 前の形: drumKit（曲に1つ）、drumRows（音の種類の一覧。もっと前の版にはない）、drums（{ sound, step } の一覧）。
 * 読めない中身はそのまま残し、検証で断らせる。
 */
function withDrumSlots(data: Record<string, unknown>): Record<string, unknown> {
  if ("kits" in data) return data;
  const { drumKit = "standard", drumRows = DEFAULT_DRUM_ROWS, ...rest } = data;
  const patterns = [data, ...(Array.isArray(data.otherPatterns) ? data.otherPatterns : [])].filter(isObject);
  const isOldHits = (hits: unknown): hits is { sound: string; step: number }[] =>
    Array.isArray(hits) && hits.every((hit) => isObject(hit) && typeof hit.sound === "string" && typeof hit.step === "number");
  if (!Array.isArray(drumRows) || !patterns.every((p) => isOldHits(p.drums))) return data;
  // 行がないのに打ってある音も、なくさない
  const sounds: unknown[] = [...drumRows];
  for (const p of patterns) for (const { sound } of p.drums as { sound: string }[]) if (!sounds.includes(sound)) sounds.push(sound);
  const convert = (hits: { sound: string; step: number }[]) =>
    Object.fromEntries(
      sounds
        .map((sound, i) => [
          `r${i + 1}`,
          hits.filter((hit) => hit.sound === sound).map((hit) => hit.step).sort((a, b) => a - b),
        ] as const)
        .filter(([, steps]) => steps.length > 0),
    );
  return {
    ...rest,
    kits: { 1: drumKit },
    drumRows: sounds.map((sound, i) => ({ id: `r${i + 1}`, sound, slot: 1 })),
    drums: convert(data.drums as { sound: string; step: number }[]),
    ...(Array.isArray(data.otherPatterns) && {
      otherPatterns: data.otherPatterns.map((p) => (isObject(p) ? { ...p, drums: convert(p.drums as { sound: string; step: number }[]) } : p)),
    }),
  };
}

/** 半音の数から、長調の音階での番号へ。 */
const DEGREES = [
  { degree: 1 }, { degree: 2, shift: -1 }, { degree: 2 }, { degree: 3, shift: -1 }, { degree: 3 }, { degree: 4 },
  { degree: 4, shift: 1 }, { degree: 5 }, { degree: 6, shift: -1 }, { degree: 6 }, { degree: 7, shift: -1 }, { degree: 7 },
] as const;

/** 前の形のコード（名前と高さの一覧）を、Cメジャーでの番号に直す。鳴る高さは変わらない。 */
function withChordDegrees(chords: unknown): unknown {
  if (!Array.isArray(chords)) return chords;
  return chords.map((chord) => {
    if (!isObject(chord) || !Array.isArray(chord.pitches)) return chord;
    const { name: _, pitches, ...rest } = chord;
    const wanted = pitches.map((pitch) => (pitchSchema.safeParse(pitch).success ? pitchMidi(pitch) : NaN)).join();
    for (let root = 0; root < 12; root++) {
      for (const type of CHORD_TYPES) {
        const notes = CHORD_INTERVALS[type].map((step) => 48 + root + step);
        if (notes.join() === wanted) return { ...DEGREES[root], type, ...rest };
        for (let down = 1; down <= 12; down++) {
          if ([notes[0]! - down, ...notes].join() !== wanted) continue;
          return { ...DEGREES[root], type, bass: DEGREES[(root - down + 24) % 12], ...rest };
        }
      }
    }
    return chord;
  });
}

/** 初めのキー。キーがなかった版の曲も、これにする。 */
export const DEFAULT_KEYS: readonly SongKey[] = [{ start: 0, key: "C", scale: "major" }];

/**
 * 録音や音色の選択、ミキサー、エフェクト、パターン、ベース、コードの段、キーがなかった版で保存した曲に、足りない項目を補う。
 * ドラムを音の種類で覚えていた版の曲は、行のIDで覚える形に直す。
 * 版の番号は1のまま。検証（songSchema）の前に通す。
 */
export function fillMissingSongFields(saved: unknown): unknown {
  if (!isObject(saved) || !isObject(saved.volumes)) return saved;
  const data = withDrumSlots(saved);
  const { volumes } = saved;
  const { mixer, effects, otherPatterns } = data;
  return {
    recording: null,
    melodySound: "soft",
    bassSound: "bass",
    bass: [],
    keys: DEFAULT_KEYS,
    patternId: "A",
    patternName: "",
    arrangement: ["A"],
    ...data,
    chords: withChordDegrees(data.chords ?? []),
    volumes: { recording: DEFAULT_RECORDING_VOLUME, bass: DEFAULT_BASS_VOLUME, chords: DEFAULT_CHORDS_VOLUME, ...volumes },
    mixer: isObject(mixer) ? { ...DEFAULT_MIX, ...mixer } : (mixer ?? DEFAULT_MIX),
    // コードは、前の版ではメロディと同じ加工で鳴っていた
    effects: isObject(effects) ? { ...DEFAULT_EFFECTS, chords: effects.melody ?? DEFAULT_EFFECTS.chords, ...effects } : (effects ?? DEFAULT_EFFECTS),
    otherPatterns: Array.isArray(otherPatterns)
      ? otherPatterns.map((pattern) => (isObject(pattern) ? { bass: [], keys: DEFAULT_KEYS, ...pattern, chords: withChordDegrees(pattern.chords ?? []) } : pattern))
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
  return patternSteps(song);
}

export function notesOverlap(a: Note, b: Note): boolean {
  return a.pitch === b.pitch && a.start < b.start + b.length && b.start < a.start + a.length;
}

/** 前から順に並んでいて、重なっていないか。 */
function inOrder(chords: readonly ChordBlock[]): boolean {
  return chords.every((chord, i) => {
    const before = chords[i - 1];
    return !before || (before.track ?? 0) !== (chord.track ?? 0) || before.start + before.length <= chord.start;
  });
}

function hasOverlap(notes: readonly Note[]): boolean {
  return notes.some((note, i) => notes.slice(i + 1).some((other) => notesOverlap(note, other)));
}

export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort(
    (a, b) => a.start - b.start || PITCHES.indexOf(a.pitch) - PITCHES.indexOf(b.pitch),
  );
}

/** 初めの行。 */
export const FIRST_DRUM_ROWS: readonly DrumRow[] = DEFAULT_DRUM_ROWS.map((sound, i) => ({ id: `r${i + 1}`, sound, slot: 1 }));
const note = (pitch: Pitch, start: number, length: number): Note => ({ pitch, start, length });

/** 初めて開いたときの見本。再生を押すだけで音が鳴るようにする。 */
export const EXAMPLE_SONG: Song = {
  version: 1,
  bars: DEFAULT_BARS,
  tempo: 110,
  volumes: { master: 80, drums: 80, chords: DEFAULT_CHORDS_VOLUME, melody: 70, bass: DEFAULT_BASS_VOLUME, recording: DEFAULT_RECORDING_VOLUME },
  recording: null,
  melodySound: "soft",
  bassSound: "bass",
  mixer: DEFAULT_MIX,
  effects: DEFAULT_EFFECTS,
  kits: { 1: "standard" },
  drumRows: FIRST_DRUM_ROWS,
  drums: {
    r1: [0, 8, 10, 16, 24, 26],
    r2: [4, 12, 20, 28],
    r3: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30],
    r4: [28],
  },
  keys: DEFAULT_KEYS,
  chords: [],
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

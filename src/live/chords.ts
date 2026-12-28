import { CHORD_INTERVALS, CHORD_TYPES, type ChordType } from "../core/chordTypes";
import { PITCHES, pitchMidi, type Pitch } from "../core/song";
import { KEY_CHORDS, MY_CHORD_BASE, MY_CHORDS } from "./playKind";

export { CHORD_TYPES, type ChordType };

/** 「全部のコード」で最初に出す種類と、「もっと見る」の種類（近いものを隣に）。 */
export const COMMON_TYPES: readonly ChordType[] = ["major", "minor", "7", "maj7", "m7", "sus4", "dim", "aug", "add9", "6"];
export const MORE_TYPES: readonly ChordType[] = [
  "5", "sus2", "madd9", "m6", "69", "m69", "7sus4", "9sus4", "dim7", "m7b5", "mMaj7", "mMaj9", "augMaj7", "aug7",
  "9", "maj9", "m9", "11", "m11", "maj7#11", "13", "maj13", "m13", "7b5", "7b9", "7#9", "7#11", "7b13",
];

/** ルートと種類で決めるコード。 */
export interface TypedChord {
  /** ルート。C=0〜B=11。 */
  root: number;
  type: ChordType;
  /** 転回。0は基本の形、1は一番低い音を1オクターブ上へ、2は低い方から2つを上へ。 */
  inversion: number;
  /** ルートのオクターブ（2〜5）。C3がふつう。 */
  octave: number;
  /** オンコードの低い音。C=0〜B=11。和音の一番低い音のすぐ下に足す。 */
  bass?: number;
  /** 自分で付けた名前。なければ自動の名前。 */
  name?: string;
}
/** 鍵盤で押さえて登録したコード。 */
export interface FreeChord {
  pitches: readonly Pitch[];
  name?: string;
}
export type Chord = TypedChord | FreeChord;

/** 曲のキー。 */
export interface ChordKey {
  root: number;
  minor: boolean;
  /** 4つの音（7th）にする。 */
  sevenths: boolean;
}

/** 覚えておくコード全部。mine は MY_CHORDS 個で、空きはnull。 */
export interface ChordBook {
  key: ChordKey;
  mine: readonly (Chord | null)[];
}

/** 自分で付ける名前の長さと、鍵盤で選べる音の数の上限。 */
export const CHORD_NAME_MAX = 20;
export const FREE_CHORD_MAX = 8;

export const CHORD_TYPE_NAMES: Record<ChordType, string> = {
  major: "メジャー（明るい）",
  minor: "マイナー（暗い）",
  "7": "セブンス（次へ進みたくなる）",
  maj7: "メジャーセブン（おしゃれ）",
  m7: "マイナーセブン（やわらかく切ない）",
  sus4: "サスフォー（落ち着かない）",
  sus2: "サスツー（すっきり）",
  dim: "ディミニッシュ（不安）",
  m7b5: "マイナーセブンフラットファイブ（大人っぽく切ない）",
  aug: "オーギュメント（ふしぎ）",
  "6": "シックス（あたたかい）",
  add9: "アドナイン（きらきら）",
  "5": "パワーコード（力強い）",
  m6: "マイナーシックス（大人の哀愁）",
  madd9: "マイナーアドナイン（透きとおる影）",
  "69": "シックスナイン（明るく華やか）",
  m69: "マイナーシックスナイン（しゃれた影）",
  dim7: "ディミニッシュセブン（どきどき）",
  mMaj7: "マイナーメジャーセブン（なぞめく）",
  augMaj7: "オーギュメントメジャーセブン（夢みたい）",
  "7sus4": "セブンサスフォー（じらす）",
  "9": "ナインス（おしゃれに進む）",
  maj9: "メジャーナインス（ゆったり優雅）",
  m9: "マイナーナインス（都会の夜）",
  mMaj9: "マイナーメジャーナインス（映画の謎）",
  "9sus4": "ナインサスフォー（ふわっと浮く）",
  "11": "イレブンス（広がる）",
  m11: "マイナーイレブンス（深い霧）",
  "maj7#11": "シャープイレブン（きらめく浮遊）",
  "13": "サーティーンス（ごきげん）",
  maj13: "メジャーサーティーンス（ぜいたく）",
  m13: "マイナーサーティーンス（ほの明るい）",
  "7b5": "セブンフラットファイブ（ひねくれ）",
  aug7: "オーグセブン（ぐっと引く）",
  "7b9": "フラットナイン（あやしい）",
  "7#9": "シャープナイン（ロックで濃い）",
  "7#11": "セブンシャープイレブン（とんがり）",
  "7b13": "フラットサーティーン（切なく進む）",
};

const SUFFIXES: Record<ChordType, string> = {
  major: "", minor: "m", "7": "7", maj7: "maj7", m7: "m7", sus4: "sus4", sus2: "sus2",
  dim: "dim", m7b5: "m7-5", aug: "aug", "6": "6", add9: "add9",
  "5": "5", m6: "m6", madd9: "madd9", "69": "6(9)", m69: "m6(9)", dim7: "dim7", mMaj7: "mM7", augMaj7: "augM7",
  "7sus4": "7sus4", "9": "9", maj9: "maj9", m9: "m9", mMaj9: "mM9", "9sus4": "9sus4", "11": "11", m11: "m11",
  "maj7#11": "maj7+11", "13": "13", maj13: "maj13", m13: "m13", "7b5": "7-5", aug7: "aug7", "7b9": "7-9",
  "7#9": "7+9", "7#11": "7+11", "7b13": "7-13",
};

/** 種類のボタンに書く名前と、その響き。 */
export const typeLabel = (type: ChordType) =>
  SUFFIXES[type] || CHORD_TYPE_NAMES[type].replace(/（.*/, "");
export const typeFeel = (type: ChordType) => CHORD_TYPE_NAMES[type].replace(/^.*（|）$/g, "");

const MAJOR_ROOTS = ["C", "C#", "D", "E♭", "E", "F", "F#", "G", "A♭", "A", "B♭", "B"] as const;
const MINOR_ROOTS = ["C", "C#", "D", "E♭", "E", "F", "F#", "G", "G#", "A", "B♭", "B"] as const;
const MINOR_TYPES: ReadonlySet<ChordType> = new Set([
  "minor", "m7", "m7b5", "dim", "m6", "madd9", "m69", "dim7", "mMaj7", "m9", "mMaj9", "m11", "m13",
]);

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const NATURALS = [0, 2, 4, 5, 7, 9, 11] as const;
/** ルートから何文字先の音名で書くか（3度の音は2文字先）。 */
const LETTER_STEPS: Record<number, number> = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6, 13: 1, 14: 1, 15: 1, 17: 3, 18: 3, 20: 5, 21: 5 };

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** 文字（Cなら0）を決めて音を書く。♭♭や##になるならnull。 */
function spellAs(pc: number, letter: number): string | null {
  const index = mod(letter, 7);
  const accidental = mod(pc - NATURALS[index]! + 6, 12) - 6;
  return Math.abs(accidental) > 1 ? null : `${LETTERS[index]}${accidental === 1 ? "#" : accidental === -1 ? "♭" : ""}`;
}

export const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10] as const;

/** そのキーの音階にある音なら、音階での書き方。 */
function scaleName(pc: number, key: ChordKey): string | null {
  const degree = (key.minor ? MINOR_SCALE : MAJOR_SCALE).findIndex((step) => mod(key.root + step, 12) === pc);
  if (degree < 0) return null;
  const tonic = (key.minor ? MINOR_ROOTS : MAJOR_ROOTS)[key.root]!;
  return spellAs(pc, LETTERS.indexOf(tonic.charAt(0) as (typeof LETTERS)[number]) + degree);
}

const rootName = (pc: number, type: ChordType | null, key?: ChordKey): string =>
  (key && scaleName(pc, key)) ?? (type && MINOR_TYPES.has(type) ? MINOR_ROOTS : MAJOR_ROOTS)[pc]!;

/** 「C」「C/E」の形の名前。分母は、ルートの文字から数えて書く（EのコードはG#で、A♭にしない）。 */
function symbol(root: number, type: ChordType, bass: number, key?: ChordKey): string {
  const name = rootName(root, type, key);
  const base = `${name}${SUFFIXES[type]}`;
  if (bass === root) return base;
  // オンコードの低い音は、和音にない音のこともある
  const interval = CHORD_INTERVALS[type].find((step) => mod(root + step, 12) === bass);
  const letter = LETTERS.indexOf(name.charAt(0) as (typeof LETTERS)[number]);
  const spelled = interval === undefined ? null : spellAs(bass, letter + LETTER_STEPS[interval]!);
  return `${base}/${(key && scaleName(bass, key)) ?? spelled ?? rootName(bass, null)}`;
}

/** 選べる曲のキー。メジャー12と、マイナー12。 */
export const CHORD_KEYS: readonly { root: number; minor: boolean; name: string }[] = [
  ...["ハ", "変ニ", "ニ", "変ホ", "ホ", "ヘ", "嬰ヘ", "ト", "変イ", "イ", "変ロ", "ロ"].map((japanese, root) => ({
    root, minor: false, name: `${MAJOR_ROOTS[root]}（${japanese}長調）`,
  })),
  ...["ハ", "嬰ハ", "ニ", "変ホ", "ホ", "ヘ", "嬰ヘ", "ト", "嬰ト", "イ", "変ロ", "ロ"].map((japanese, root) => ({
    root, minor: true, name: `${MINOR_ROOTS[root]}m（${japanese}短調）`,
  })),
];

const TRIADS = {
  major: ["major", "minor", "minor", "major", "major", "minor", "dim"],
  minor: ["minor", "dim", "major", "minor", "minor", "major", "major"],
} as const satisfies Record<string, readonly ChordType[]>;
const SEVENTHS = {
  major: ["maj7", "m7", "m7", "maj7", "7", "m7", "m7b5"],
  minor: ["m7", "m7b5", "maj7", "m7", "m7", "maj7", "7"],
} as const satisfies Record<string, readonly ChordType[]>;

/** キーに合う7つのコード。 */
export function keyChords(key: ChordKey): TypedChord[] {
  const mode = key.minor ? "minor" : "major";
  const types = (key.sevenths ? SEVENTHS : TRIADS)[mode];
  const scale = key.minor ? MINOR_SCALE : MAJOR_SCALE;
  return Array.from({ length: KEY_CHORDS }, (_, degree) => ({
    root: mod(key.root + scale[degree]!, 12),
    type: types[degree]!,
    inversion: 0,
    octave: 3,
  }));
}

/** キーの中の音。degree は長調の音階で数え、主音が1。shift は半音のずれ（-1で下げ、1で上げ）。 */
export interface Degree {
  degree: number;
  shift?: -1 | 1;
}
/** 度数で書いたコード。 */
export interface DegreeChord extends Degree {
  type: ChordType;
  /** 一番低い音。なければルート。 */
  bass?: Degree;
}

/** 度数の音。C=0〜B=11。keyRoot は長調のキーの主音。 */
const degreePitch = ({ degree, shift }: Degree, keyRoot: number) => mod(keyRoot + MAJOR_SCALE[degree - 1]! + (shift ?? 0), 12);

/** 度数の音名。文字は度数だけで決めて、高さは♭と#で合わせる（E♭キーの♭6はBではなくC♭）。♭♭や##になることもある。 */
function degreeName(at: Degree, keyRoot: number): string {
  const letter = mod(LETTERS.indexOf(MAJOR_ROOTS[keyRoot]!.charAt(0) as (typeof LETTERS)[number]) + at.degree - 1, 7);
  const accidental = mod(degreePitch(at, keyRoot) - NATURALS[letter]! + 6, 12) - 6;
  return LETTERS[letter]! + (accidental < 0 ? "♭" : "#").repeat(Math.abs(accidental));
}

export function chordOfDegree(chord: DegreeChord, keyRoot: number): TypedChord {
  return {
    root: degreePitch(chord, keyRoot),
    type: chord.type,
    inversion: 0,
    octave: 3,
    ...(chord.bass && { bass: degreePitch(chord.bass, keyRoot) }),
  };
}

/** 度数で書いたコードの名前。chordName と違い、キーの音階にない音も度数どおりの文字で書く。 */
export function chordNameByDegree(chord: DegreeChord, keyRoot: number): string {
  const base = `${degreeName(chord, keyRoot)}${SUFFIXES[chord.type]}`;
  const { bass } = chord;
  return !bass || degreePitch(bass, keyRoot) === degreePitch(chord, keyRoot) ? base : `${base}/${degreeName(bass, keyRoot)}`;
}

/** キーの短い名前（「C」「Am」）。短調の文字は、同じ音を使う長調の6番目として書き、コードの名前とそろえる。 */
export const keyLabel = (root: number, minor: boolean): string =>
  minor ? `${degreeName({ degree: 6 }, mod(root + 3, 12))}m` : degreeName({ degree: 1 }, root);

/** 番号（playKind.ts のコードの番号）のコード。空きならnull。 */
export function chordAt(book: ChordBook, slot: number): Chord | null {
  if (slot >= 0 && slot < KEY_CHORDS) return keyChords(book.key)[slot] ?? null;
  return slot >= MY_CHORD_BASE && slot < MY_CHORD_BASE + MY_CHORDS ? (book.mine[slot - MY_CHORD_BASE] ?? null) : null;
}

const LOWEST = pitchMidi(PITCHES[0]!);

/** 鳴らす音。低い順で、重なりなし。使える音（C0〜G9）の外は除く。 */
export function chordPitches(chord: Chord): Pitch[] {
  let numbers: number[];
  if ("pitches" in chord) numbers = chord.pitches.map(pitchMidi);
  else {
    const base = (chord.octave + 1) * 12 + chord.root;
    const notes = CHORD_INTERVALS[chord.type].map((step) => base + step).sort((a, b) => a - b);
    for (let turn = 0; turn < Math.min(chord.inversion, notes.length - 1); turn++) notes.push(notes.shift()! + 12);
    if (chord.bass !== undefined) notes.unshift(notes[0]! - (mod(notes[0]! - chord.bass, 12) || 12));
    numbers = notes;
  }
  return [...new Set(numbers)].sort((a, b) => a - b).flatMap((midi) => PITCHES[midi - LOWEST] ?? []);
}

/** 鍵盤で選んだ音の並びの、自動の名前。 */
function freeName(pitches: readonly Pitch[], key?: ChordKey): string {
  const classes = [...new Set(pitches.map((pitch) => pitchMidi(pitch) % 12))];
  const bass = classes[0];
  if (bass === undefined) return "";
  // 同じ音の組が2つの名前を持つとき（C6とAm7など）は、一番低い音をルートにする
  for (const root of classes) {
    const type = CHORD_TYPES.find((each) => {
      const wanted = new Set(CHORD_INTERVALS[each].map((step) => (root + step) % 12));
      return wanted.size === classes.length && classes.every((pc) => wanted.has(pc));
    });
    if (type) return symbol(root, type, bass, key);
  }
  return classes.map((pc) => rootName(pc, null, key)).join("・");
}

/** 画面に出す名前。自分で付けた名前か、自動の名前。key を渡すと、そのキーに合う♭と#の書き方にする。 */
export function chordName(chord: Chord, key?: ChordKey): string {
  const own = chord.name?.trim();
  if (own) return own;
  if ("pitches" in chord) return freeName(chordPitches(chord), key);
  const lowest = chordPitches(chord)[0];
  return symbol(chord.root, chord.type, lowest ? pitchMidi(lowest) % 12 : chord.root, key);
}

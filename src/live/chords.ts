import { PITCHES, pitchMidi, type Pitch } from "../core/song";
import { KEY_CHORDS, MY_CHORD_BASE, MY_CHORDS } from "./playKind";

/** コードの種類。 */
export const CHORD_TYPES = ["major", "minor", "7", "maj7", "m7", "sus4", "sus2", "dim", "m7b5", "aug", "6", "add9"] as const;
export type ChordType = (typeof CHORD_TYPES)[number];

/** ルートと種類で決めるコード。 */
export interface TypedChord {
  /** ルート。C=0〜B=11。 */
  root: number;
  type: ChordType;
  /** 転回。0は基本の形、1は一番低い音を1オクターブ上へ、2は低い方から2つを上へ。 */
  inversion: number;
  /** ルートのオクターブ（2〜5）。C3がふつう。 */
  octave: number;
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
};

const INTERVALS: Record<ChordType, readonly number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  "7": [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  dim: [0, 3, 6],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  "6": [0, 4, 7, 9],
  add9: [0, 4, 7, 14],
};

const SUFFIXES: Record<ChordType, string> = {
  major: "", minor: "m", "7": "7", maj7: "maj7", m7: "m7", sus4: "sus4", sus2: "sus2",
  dim: "dim", m7b5: "m7-5", aug: "aug", "6": "6", add9: "add9",
};

const MAJOR_ROOTS = ["C", "C#", "D", "E♭", "E", "F", "F#", "G", "A♭", "A", "B♭", "B"] as const;
const MINOR_ROOTS = ["C", "C#", "D", "E♭", "E", "F", "F#", "G", "G#", "A", "B♭", "B"] as const;
const MINOR_TYPES: ReadonlySet<ChordType> = new Set(["minor", "m7", "m7b5", "dim"]);

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const NATURALS = [0, 2, 4, 5, 7, 9, 11] as const;
/** ルートから何文字先の音名で書くか（3度の音は2文字先）。 */
const LETTER_STEPS: Record<number, number> = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6, 14: 1 };

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** 文字（Cなら0）を決めて音を書く。♭♭や##になるならnull。 */
function spellAs(pc: number, letter: number): string | null {
  const index = mod(letter, 7);
  const accidental = mod(pc - NATURALS[index]! + 6, 12) - 6;
  return Math.abs(accidental) > 1 ? null : `${LETTERS[index]}${accidental === 1 ? "#" : accidental === -1 ? "♭" : ""}`;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11] as const;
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
  const interval = INTERVALS[type].find((step) => mod(root + step, 12) === bass)!;
  const letter = LETTERS.indexOf(name.charAt(0) as (typeof LETTERS)[number]) + LETTER_STEPS[interval]!;
  return `${base}/${(key && scaleName(bass, key)) ?? spellAs(bass, letter) ?? rootName(bass, null)}`;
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

/** 番号（playKind.ts のコードの番号）のコード。空きならnull。 */
export function chordAt(book: ChordBook, slot: number): Chord | null {
  if (slot >= 0 && slot < KEY_CHORDS) return keyChords(book.key)[slot] ?? null;
  return slot >= MY_CHORD_BASE && slot < MY_CHORD_BASE + MY_CHORDS ? (book.mine[slot - MY_CHORD_BASE] ?? null) : null;
}

const LOWEST = pitchMidi(PITCHES[0]!);

/** 鳴らす音。低い順で、重なりなし。使える音（C1〜C8）の外は除く。 */
export function chordPitches(chord: Chord): Pitch[] {
  let numbers: number[];
  if ("pitches" in chord) numbers = chord.pitches.map(pitchMidi);
  else {
    const base = (chord.octave + 1) * 12 + chord.root;
    const notes = INTERVALS[chord.type].map((step) => base + step).sort((a, b) => a - b);
    for (let turn = 0; turn < Math.min(chord.inversion, notes.length - 1); turn++) notes.push(notes.shift()! + 12);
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
      const wanted = new Set(INTERVALS[each].map((step) => (root + step) % 12));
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

import { DRUM_SOUNDS, type DrumSound } from "../core/song";
import { ACTIONS, DEFAULT_KEYMAP, NOTE_SLOTS, type Keymap } from "./keymap";

/*
 * 鍵盤の弾き方（単音、コード、ドラム）と、弾き方ごとのキーの置き方。
 * どの弾き方でも、キー（event.code）に番号を1つ置く。番号の意味だけが弾き方で違う。
 */

export const PLAY_KINDS = ["note", "chord", "drum"] as const;
export type PlayKind = (typeof PLAY_KINDS)[number];
export const PLAY_KIND_NAMES: Record<PlayKind, string> = { note: "単音", chord: "コード", drum: "ドラム" };

/** 曲のキーに合うコードの数。番号は0から。 */
export const KEY_CHORDS = 7;
/** 自分で登録するコードの番号の始まりと、数。 */
export const MY_CHORD_BASE = 10;
export const MY_CHORDS = 10;
/** コードとドラムの配置での、機能（ACTIONS）の番号の始まり。コードを増やしても、保存した番号が変わらないように離す。 */
export const PAD_ACTION_BASE = 100;

const range = (start: number, length: number) => Array.from({ length }, (_, index) => start + index);

export interface KeySet {
  /** 音、コード、ドラムの番号。 */
  sounds: readonly number[];
  /** 置ける機能（ACTIONS）の番号。actionBase から順に並ぶ。 */
  actions: readonly number[];
  actionBase: number;
  defaults: Keymap;
}

/** 同じ番号を、続けて並べたキーに置く。 */
const row = (text: string, base: number): Keymap =>
  Object.fromEntries([...text].map((char, index) => [`Key${char}`, base + index]));

export const KEY_SETS: Record<PlayKind, KeySet> = {
  note: {
    sounds: range(0, NOTE_SLOTS),
    actions: range(NOTE_SLOTS, ACTIONS.length),
    actionBase: NOTE_SLOTS,
    defaults: DEFAULT_KEYMAP,
  },
  chord: {
    sounds: [...range(0, KEY_CHORDS), ...range(MY_CHORD_BASE, MY_CHORDS)],
    actions: range(PAD_ACTION_BASE, ACTIONS.length),
    actionBase: PAD_ACTION_BASE,
    defaults: {
      ...row("ASDFGHJ", 0),
      ...row("QWERTYUIOP", MY_CHORD_BASE),
      ShiftLeft: PAD_ACTION_BASE,
      ShiftRight: PAD_ACTION_BASE + 1,
      Backspace: PAD_ACTION_BASE + 4,
    },
  },
  // 高さがないので、上げ下げは置けない。左右の手で同じ音を交互に叩けるように、中央から対称に並べる
  drum: {
    sounds: range(0, DRUM_SOUNDS.length),
    actions: [],
    actionBase: PAD_ACTION_BASE,
    defaults: {
      KeyF: 0, KeyJ: 0, KeyD: 1, KeyK: 1, KeyS: 2, KeyL: 2, KeyA: 3, Semicolon: 3,
      // あとから足した音は、1つずつ
      KeyG: 4, KeyH: 4, KeyW: 5, KeyE: 6, KeyR: 7, KeyT: 8, KeyU: 9, KeyI: 10, KeyO: 11, KeyP: 12, KeyQ: 13,
    },
  },
};

export const drumOf = (slot: number): DrumSound | null => DRUM_SOUNDS[slot] ?? null;

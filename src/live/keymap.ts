import { z } from "zod";
import { isBlackKey, KEY_PITCHES, pitchName } from "../core/song";

/*
 * パソコンのキー配置の規則。キーは event.code（刻印や日本語入力に左右されない位置の名前）で持つ。
 * KEY_PITCHES（C3〜C6）と同じ順に音ごとのキーを並べ、その後ろにACTIONSのキーを並べる。nullはキーなし。
 */

/** 機能の働き。今の高さに半音数を足すか、元の高さに戻す。 */
export type ActionEffect = { type: "shift"; semitones: number } | { type: "reset" };

/** 音の高さを変える機能。音と同じように好きなキーに置く。 */
export const ACTIONS: readonly { name: string; short: string; effect: ActionEffect }[] = [
  { name: "1オクターブ下げる", short: "オク↓", effect: { type: "shift", semitones: -12 } },
  { name: "1オクターブ上げる", short: "オク↑", effect: { type: "shift", semitones: 12 } },
  { name: "半音下げる", short: "半音↓", effect: { type: "shift", semitones: -1 } },
  { name: "半音上げる", short: "半音↑", effect: { type: "shift", semitones: 1 } },
  { name: "元の高さに戻す", short: "戻す", effect: { type: "reset" } },
];

/** 配置の先頭から、この数までが音。 */
export const NOTE_SLOTS = KEY_PITCHES.length;

export const SLOT_NAMES: readonly string[] = [...KEY_PITCHES.map(pitchName), ...ACTIONS.map(({ name }) => name)];

export type Keymap = readonly (string | null)[];

/** 文字と数字を並べた文字列を、event.codeにする。 */
const codes = (text: string) => [...text].map((char) => (/\d/.test(char) ? `Digit${char}` : `Key${char}`));

/** 最初の機能の置き場所。ACTIONSと同じ順。 */
const DEFAULT_ACTION_KEYS: Keymap = ["ShiftLeft", "ShiftRight", null, null, "Backspace"];

/** 足りない機能を、最初の置き場所で補う。そのキーを使っていたら、キーなしにする。 */
export function withDefaultActions<T>(list: readonly T[]): (T | string | null)[] {
  const next: (T | string | null)[] = [...list];
  for (const code of DEFAULT_ACTION_KEYS.slice(next.length - NOTE_SLOTS)) {
    next.push((next as unknown[]).includes(code) ? null : code);
  }
  return next;
}

/** A〜Zと数字の36キーを、下の段から半音ずつ。 */
export const DEFAULT_KEYMAP: Keymap = (() => {
  const all = codes("ZXCVBNMASDFGHJKLQWERTYUIOP1234567890");
  return [...KEY_PITCHES.map((_, index) => all[index] ?? null), ...DEFAULT_ACTION_KEYS];
})();

/** ピアノのように、下の段が白鍵、その上の段が黒鍵。 */
export const PIANO_KEYMAP: Keymap = (() => {
  const white = codes("ZXCVBNMQWERTYUIOP");
  const black = codes("SDGHJ2356790");
  return [...KEY_PITCHES.map((pitch) => (isBlackKey(pitch) ? black : white).shift() ?? null), ...DEFAULT_ACTION_KEYS];
})();

/** ピアノの並びに記号のキーを足して、G5まで。 */
export const SYMBOL_KEYMAP: Keymap = (() => {
  const extra: Partial<Record<string, string>> = { F5: "BracketLeft", "F#5": "Equal", G5: "BracketRight" };
  return PIANO_KEYMAP.map((code, slot) => extra[KEY_PITCHES[slot] ?? ""] ?? code);
})();

export const PRESETS: readonly { name: string; detail: string; keymap: Keymap }[] = [
  { name: "文字と数字ぜんぶ（初期値）", detail: "下の段から半音ずつ（C3〜B5）", keymap: DEFAULT_KEYMAP },
  { name: "ピアノの並び", detail: "下の段が白鍵、その上の段が黒鍵（C3〜E5）", keymap: PIANO_KEYMAP },
  { name: "ピアノの並び＋記号", detail: "記号のキーも使う（C3〜G5）", keymap: SYMBOL_KEYMAP },
];

const BLOCKED: readonly { reason: string; codes: RegExp }[] = [
  { reason: "Spaceは再生と停止に使うため、割り当てられません。", codes: /^Space$/ },
  { reason: "Enterはボタンを押すのに使うため、割り当てられません。", codes: /^(Numpad)?Enter$/ },
  { reason: "Escは取りやめやモードを終えるのに使うため、割り当てられません。", codes: /^Escape$/ },
  { reason: "Tabは次の部品へ移るのに使うため、割り当てられません。", codes: /^Tab$/ },
  { reason: "矢印キーはマス目の移動に使うため、割り当てられません。", codes: /^Arrow/ },
  {
    reason: "Ctrlなどの組み合わせ用のキーは割り当てられません。",
    codes: /^((Control|Alt|Meta|OS)(Left|Right)|CapsLock|Fn|FnLock)$/,
  },
  { reason: "ファンクションキーはブラウザやPCが使うため、割り当てられません。", codes: /^F\d+$/ },
  {
    reason: "日本語入力の切り替えに使うキーは、割り当てられません。",
    codes: /^(Lang\d|Convert|NonConvert|KanaMode|Hiragana|Katakana)$/,
  },
  { reason: "このキーは種類が分からないため、割り当てられません。", codes: /^(Unidentified)?$/ },
];

/** 割り当てられないときは、その理由。割り当てられるならnull。 */
export function rejectReason(code: string): string | null {
  return BLOCKED.find(({ codes }) => codes.test(code))?.reason ?? null;
}

/** そのキーに置いてある音や機能の番号。なければnull。 */
export function slotOf(code: string, keymap: Keymap): number | null {
  const slot = keymap.indexOf(code);
  return slot < 0 ? null : slot;
}

/** そのキーに置いた機能の働き。機能でなければnull。 */
export function actionOf(code: string, keymap: Keymap): ActionEffect | null {
  const slot = slotOf(code, keymap);
  return slot === null ? null : (ACTIONS[slot - NOTE_SLOTS]?.effect ?? null);
}

/**
 * slot に code を割り当てる（nullはキーなし）。ほかで使っていたキーなら入れ替えて、相手の番号を swapped に返す。
 */
export function assignKey(
  keymap: Keymap,
  slot: number,
  code: string | null,
): { keymap: Keymap; swapped: number | null } {
  if (code !== null && rejectReason(code) !== null) return { keymap, swapped: null };
  const other = code === null ? -1 : keymap.indexOf(code);
  const next = [...keymap];
  if (other >= 0) next[other] = keymap[slot]!;
  next[slot] = code;
  return { keymap: next, swapped: other >= 0 && other !== slot ? other : null };
}

export const keymapSchema = z
  .array(z.string().refine((code) => rejectReason(code) === null).nullable())
  .length(SLOT_NAMES.length)
  .refine((list) => {
    const used = list.filter((code) => code !== null);
    return new Set(used).size === used.length;
  });

export function sameKeymap(a: Keymap, b: Keymap): boolean {
  return a.length === b.length && a.every((code, index) => code === b[index]);
}

/** 音の置き場所が同じか（機能のキーは見ない）。 */
export function sameNotes(a: Keymap, b: Keymap): boolean {
  return sameKeymap(a.slice(0, NOTE_SLOTS), b.slice(0, NOTE_SLOTS));
}

/** 音を用意した配置にする。機能のキーは残すが、そのキーを音が使うなら機能はキーなしにする。 */
export function applyPreset(keymap: Keymap, preset: Keymap): Keymap {
  const notes = preset.slice(0, NOTE_SLOTS);
  return [...notes, ...keymap.slice(NOTE_SLOTS).map((code) => (notes.includes(code) ? null : code))];
}

/** 用意した配置のときの、弾くキーのまとめ。自分で変えた配置ならnull。name はキーの表示名。 */
export function keymapGuide(keymap: Keymap, name: (code: string) => string): { keys: string[]; sound: string }[] | null {
  const range = (text: string) => {
    const list = codes(text);
    return `${name(list[0]!)}〜${name(list.at(-1)!)}`;
  };
  if (sameNotes(keymap, DEFAULT_KEYMAP)) {
    return [
      { keys: [range("ZM")], sound: "C3〜F#3（半音ずつ）" },
      { keys: [range("AL")], sound: "G3〜D#4（半音ずつ）" },
      { keys: [range("QP")], sound: "E4〜C#5（半音ずつ）" },
      { keys: [range("10")], sound: "D5〜B5（半音ずつ）" },
    ];
  }
  const symbols = sameNotes(keymap, SYMBOL_KEYMAP);
  if (symbols || sameNotes(keymap, PIANO_KEYMAP)) {
    const high = symbols ? "C4〜G5" : "C4〜E5";
    return [
      { keys: [range("ZM")], sound: "C3〜B3の白鍵" },
      { keys: codes("SDGHJ").map(name), sound: "C3〜B3の黒鍵" },
      { keys: [range("QP"), ...(symbols ? ["BracketLeft", "BracketRight"].map(name) : [])], sound: `${high}の白鍵` },
      { keys: [...codes("2356790"), ...(symbols ? ["Equal"] : [])].map(name), sound: `${high}の黒鍵` },
    ];
  }
  return null;
}

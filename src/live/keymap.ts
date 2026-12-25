import { z } from "zod";
import { isBlackKey, KEY_PITCHES, pitchName } from "../core/song";
import type { KeyboardKind } from "./keyboards";

/*
 * パソコンのキー配置の規則。キーは event.code（刻印や日本語入力に左右されない位置の名前）で持つ。
 * キーごとに、音か機能の番号を置く。番号はKEY_PITCHES（C3〜C6）の順で、その後ろにACTIONSが続く。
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

/** キー（event.code）ごとに置いた音か機能の番号。1つのキーには1つだけで、同じ番号はいくつのキーにあってもよい。 */
export type Keymap = Readonly<Record<string, number>>;

/** 番号の順にキーを並べた形（前の保存の形）から作る。 */
export function fromList(list: readonly (string | null)[]): Keymap {
  return Object.fromEntries(list.flatMap((code, slot) => (code === null ? [] : [[code, slot]])));
}

/** 文字と数字を並べた文字列を、event.codeにする。 */
const codes = (text: string) => [...text].map((char) => (/\d/.test(char) ? `Digit${char}` : `Key${char}`));

/** 最初の機能の置き場所。ACTIONSと同じ順。 */
const DEFAULT_ACTION_KEYS: readonly (string | null)[] = ["ShiftLeft", "ShiftRight", null, null, "Backspace"];

/** 足りない機能を、最初の置き場所で補う。そのキーを使っていたら、キーなしにする。 */
export function withDefaultActions<T>(list: readonly T[]): (T | string | null)[] {
  const next: (T | string | null)[] = [...list];
  for (const code of DEFAULT_ACTION_KEYS.slice(next.length - NOTE_SLOTS)) {
    next.push((next as unknown[]).includes(code) ? null : code);
  }
  return next;
}

/** 音ごとのキー（KEY_PITCHESの順）に、最初の機能を足す。 */
const withActions = (notes: readonly (string | null)[]) => fromList([...notes, ...DEFAULT_ACTION_KEYS]);

/** A〜Zと数字の36キーを、下の段から半音ずつ。 */
export const DEFAULT_KEYMAP: Keymap = (() => {
  const all = codes("ZXCVBNMASDFGHJKLQWERTYUIOP1234567890");
  return withActions(KEY_PITCHES.map((_, index) => all[index] ?? null));
})();

/** ピアノのように、下の段が白鍵、その上の段が黒鍵。 */
const PIANO_NOTES = (() => {
  const white = codes("ZXCVBNMQWERTYUIOP");
  const black = codes("SDGHJ2356790");
  return KEY_PITCHES.map((pitch) => (isBlackKey(pitch) ? black : white).shift() ?? null);
})();
export const PIANO_KEYMAP: Keymap = withActions(PIANO_NOTES);

/** ピアノの並びに記号のキーを足して、G5まで。 */
export const SYMBOL_KEYMAP: Keymap = (() => {
  const extra: Partial<Record<string, string>> = { F5: "BracketLeft", "F#5": "Equal", G5: "BracketRight" };
  return withActions(PIANO_NOTES.map((code, slot) => extra[KEY_PITCHES[slot] ?? ""] ?? code));
})();

const FUNCTION_ROW = Array.from({ length: 12 }, (_, index) => `F${index + 1}`);

/** パッドの並びの段（下から）。右端の記号のキーは、キーボードの種類で違う。 */
const PAD_ROWS: Record<KeyboardKind, readonly (readonly string[])[]> = {
  us: [
    [...codes("ZXCVBNM"), "Comma", "Period", "Slash"],
    [...codes("ASDFGHJKL"), "Semicolon", "Quote"],
    [...codes("QWERTYUIOP"), "BracketLeft", "BracketRight", "Backslash"],
    [...codes("1234567890"), "Minus", "Equal"],
    FUNCTION_ROW,
  ],
  jis: [
    [...codes("ZXCVBNM"), "Comma", "Period", "Slash", "IntlRo"],
    [...codes("ASDFGHJKL"), "Semicolon", "Quote", "Backslash"],
    [...codes("QWERTYUIOP"), "BracketLeft", "BracketRight"],
    [...codes("1234567890"), "Minus", "Equal", "IntlYen"],
    FUNCTION_ROW,
  ],
};

/** 右へ1つで半音、上の段へ1つで半音5つ分（4度）。一番下の段の左端がC3。 */
function padKeymap(kind: KeyboardKind): Keymap {
  const notes = PAD_ROWS[kind].flatMap((row, y) => row.map((code, x) => [code, y * 5 + x] as const));
  return { ...withActions(KEY_PITCHES.map(() => null)), ...Object.fromEntries(notes) };
}
export const PAD_KEYMAPS: Record<KeyboardKind, Keymap> = { us: padKeymap("us"), jis: padKeymap("jis") };

const same = (keymap: Keymap): Record<KeyboardKind, Keymap> => ({ us: keymap, jis: keymap });

export const PRESETS: readonly { name: string; detail: string; keymaps: Record<KeyboardKind, Keymap> }[] = [
  { name: "文字と数字ぜんぶ（初期値）", detail: "下の段から半音ずつ（C3〜B5）", keymaps: same(DEFAULT_KEYMAP) },
  { name: "ピアノの並び", detail: "下の段が白鍵、その上の段が黒鍵（C3〜E5）", keymaps: same(PIANO_KEYMAP) },
  { name: "ピアノの並び＋記号", detail: "記号のキーも使う（C3〜G5）", keymaps: same(SYMBOL_KEYMAP) },
  {
    name: "パッドの並び（4度）",
    detail: "右へ1つで半音、上の段へ1つで半音5つ分（4度）上がる。F1〜F12も使い、同じ音がいくつかのキーに出ます",
    keymaps: PAD_KEYMAPS,
  },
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
  return Object.hasOwn(keymap, code) ? keymap[code]! : null;
}

/** そのキーに置いた機能の働き。機能でなければnull。actionBase は、その配置での機能の番号の始まり。 */
export function actionOf(code: string, keymap: Keymap, actionBase = NOTE_SLOTS): ActionEffect | null {
  const slot = slotOf(code, keymap);
  return slot === null ? null : (ACTIONS[slot - actionBase]?.effect ?? null);
}

/** slot をキーに足す。ほかのキーの同じ番号は残す。キーにあった別の番号は replaced に返す。 */
export function putSlot(keymap: Keymap, slot: number, code: string): { keymap: Keymap; replaced: number | null } {
  const previous = slotOf(code, keymap);
  if (rejectReason(code) !== null || previous === slot) return { keymap, replaced: null };
  return { keymap: { ...keymap, [code]: slot }, replaced: previous };
}

/** キーからキーへ移す。移る先に別の番号があれば入れ替えて、swapped に返す。 */
export function moveKey(keymap: Keymap, from: string, to: string): { keymap: Keymap; swapped: number | null } {
  const slot = slotOf(from, keymap);
  const target = slotOf(to, keymap);
  if (slot === null || slot === target || rejectReason(to) !== null) return { keymap, swapped: null };
  const next = { ...removeKey(keymap, from), [to]: slot };
  if (target !== null) next[from] = target;
  return { keymap: next, swapped: target };
}

/** そのキーだけ外す。 */
export function removeKey(keymap: Keymap, code: string): Keymap {
  return Object.fromEntries(Object.entries(keymap).filter(([each]) => each !== code));
}

/** その音や機能を、全部のキーから外す。 */
export function removeSlot(keymap: Keymap, slot: number): Keymap {
  return Object.fromEntries(Object.entries(keymap).filter(([, each]) => each !== slot));
}

export const keymapSchema = z.record(
  z.string().refine((code) => rejectReason(code) === null),
  z.number().int().min(0).max(SLOT_NAMES.length - 1),
);

export function sameKeymap(a: Keymap, b: Keymap): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((code) => slotOf(code, b) === a[code]);
}

/**
 * 音を用意した配置にする。機能のキーは残す。音のキーと重なったら、その音がほかのキーでも弾けるときは機能を残し、
 * そうでなければ音を置いて、機能はそのキーから外す。
 */
export function applyPreset(keymap: Keymap, preset: Keymap): Keymap {
  const next = Object.fromEntries(Object.entries(preset).filter(([, slot]) => slot < NOTE_SLOTS));
  // 1つずつ決めて、同じ音のキーを機能が全部ふさがないようにする。順は番号でそろえる
  const actions = Object.entries(keymap)
    .filter(([, slot]) => slot >= NOTE_SLOTS)
    .sort(([a, x], [b, y]) => x - y || a.localeCompare(b));
  for (const [code, slot] of actions) {
    const note = slotOf(code, next);
    if (note === null || Object.entries(next).some(([other, each]) => other !== code && each === note)) next[code] = slot;
  }
  return next;
}

/** その配置を選んでいるか。選び直しても何も変わらないこと。 */
export function isPreset(keymap: Keymap, preset: Keymap): boolean {
  return sameKeymap(applyPreset(keymap, preset), keymap);
}

/** 用意した配置のときの、弾くキーのまとめ。自分で変えた配置ならnull。name はキーの表示名。 */
export function keymapGuide(keymap: Keymap, name: (code: string) => string): { keys: string[]; sound: string }[] | null {
  const range = (text: string) => {
    const list = codes(text);
    return `${name(list[0]!)}〜${name(list.at(-1)!)}`;
  };
  if (isPreset(keymap, DEFAULT_KEYMAP)) {
    return [
      { keys: [range("ZM")], sound: "C3〜F#3（半音ずつ）" },
      { keys: [range("AL")], sound: "G3〜D#4（半音ずつ）" },
      { keys: [range("QP")], sound: "E4〜C#5（半音ずつ）" },
      { keys: [range("10")], sound: "D5〜B5（半音ずつ）" },
    ];
  }
  const symbols = isPreset(keymap, SYMBOL_KEYMAP);
  if (symbols || isPreset(keymap, PIANO_KEYMAP)) {
    const high = symbols ? "C4〜G5" : "C4〜E5";
    return [
      { keys: [range("ZM")], sound: "C3〜B3の白鍵" },
      { keys: codes("SDGHJ").map(name), sound: "C3〜B3の黒鍵" },
      { keys: [range("QP"), ...(symbols ? ["BracketLeft", "BracketRight"].map(name) : [])], sound: `${high}の白鍵` },
      { keys: [...codes("2356790"), ...(symbols ? ["Equal"] : [])].map(name), sound: `${high}の黒鍵` },
    ];
  }
  const pad = (["us", "jis"] as const).find((kind) => isPreset(keymap, PAD_KEYMAPS[kind]));
  if (pad) {
    return [
      { keys: [`${name("KeyZ")}〜${name(PAD_ROWS[pad][0]!.at(-1)!)}`], sound: "C3から右へ半音ずつ" },
      { keys: ["上の段"], sound: "半音5つ分高い音" },
    ];
  }
  return null;
}

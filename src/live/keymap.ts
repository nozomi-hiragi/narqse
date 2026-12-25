import { z } from "zod";

/*
 * パソコンのキー配置の規則。キーは event.code（刻印や日本語入力に左右されない位置の名前）で持つ。
 * 並びは、ド〜高いドの8つ、オクターブを下げる、オクターブを上げる、の計10個。
 */

export const SLOT_NAMES = [
  "ド", "レ", "ミ", "ファ", "ソ", "ラ", "シ", "高いド", "オクターブを下げる", "オクターブを上げる",
] as const;
export const NOTE_SLOTS = 8;
export const OCTAVE_DOWN = 8;
export const OCTAVE_UP = 9;

export type Keymap = readonly string[];

export const DEFAULT_KEYMAP: Keymap = [
  "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyZ", "KeyX",
];
/** 下の段で弾く配置。 */
export const LOWER_KEYMAP: Keymap = [
  "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "KeyA", "KeyS",
];
export const PRESETS: readonly Keymap[] = [DEFAULT_KEYMAP, LOWER_KEYMAP];

const BLOCKED: readonly { reason: string; codes: RegExp }[] = [
  { reason: "Spaceは再生と停止に使うため、割り当てられません。", codes: /^Space$/ },
  { reason: "Enterはボタンを押すのに使うため、割り当てられません。", codes: /^(Numpad)?Enter$/ },
  { reason: "Escは取りやめやモードを終えるのに使うため、割り当てられません。", codes: /^Escape$/ },
  { reason: "Tabは次の部品へ移るのに使うため、割り当てられません。", codes: /^Tab$/ },
  { reason: "矢印キーはマス目の移動に使うため、割り当てられません。", codes: /^Arrow/ },
  {
    reason: "Shift、Ctrlなどの組み合わせ用のキーは割り当てられません。",
    codes: /^((Shift|Control|Alt|Meta|OS)(Left|Right)|CapsLock|Fn|FnLock)$/,
  },
  { reason: "ファンクションキーはブラウザやPCが使うため、割り当てられません。", codes: /^F\d+$/ },
  {
    reason: "日本語入力の切り替えに使うキーは、割り当てられません。",
    codes: /^(Lang\d|Convert|NonConvert|KanaMode|Hiragana|Katakana)$/,
  },
  { reason: "「/」のキーは「?」でヘルプを開くのに使うため、割り当てられません。", codes: /^Slash$/ },
  { reason: "このキーは種類が分からないため、割り当てられません。", codes: /^(Unidentified)?$/ },
];

/** 割り当てられないときは、その理由。割り当てられるならnull。 */
export function rejectReason(code: string): string | null {
  return BLOCKED.find(({ codes }) => codes.test(code))?.reason ?? null;
}

/** slot に code を割り当てる。ほかで使っていたキーなら入れ替えて、相手の番号を swapped に返す。 */
export function assignKey(keymap: Keymap, slot: number, code: string): { keymap: Keymap; swapped: number | null } {
  if (rejectReason(code) !== null) return { keymap, swapped: null };
  const other = keymap.indexOf(code);
  const next = [...keymap];
  if (other >= 0) next[other] = keymap[slot]!;
  next[slot] = code;
  return { keymap: next, swapped: other >= 0 && other !== slot ? other : null };
}

export const keymapSchema = z
  .array(z.string().refine((code) => rejectReason(code) === null))
  .length(SLOT_NAMES.length)
  .refine((codes) => new Set(codes).size === codes.length);

export function sameKeymap(a: Keymap, b: Keymap): boolean {
  return a.length === b.length && a.every((code, index) => code === b[index]);
}

const SYMBOLS: Record<string, string> = {
  Comma: ",", Period: ".", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]",
  Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`", IntlRo: "ろ", IntlYen: "¥", IntlBackslash: "\\",
  NumpadAdd: "テンキー+", NumpadSubtract: "テンキー-", NumpadMultiply: "テンキー*", NumpadDivide: "テンキー/",
  NumpadDecimal: "テンキー.",
};

/** 画面に出すキーの名前。layout はキーボードの刻印の表（使えないブラウザでは渡さない）。 */
export function keyName(code: string, layout?: ReadonlyMap<string, string> | null): string {
  const printed = layout?.get(code)?.trim();
  if (printed) return printed.toUpperCase();
  const simple = /^(?:Key|Digit)(.)$/.exec(code);
  if (simple) return simple[1]!;
  const numpad = /^Numpad(\d)$/.exec(code);
  if (numpad) return `テンキー${numpad[1]}`;
  return SYMBOLS[code] ?? code;
}

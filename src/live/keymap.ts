import { z } from "zod";
import { isBlackKey, PITCHES, pitchName } from "../core/song";

/*
 * パソコンのキー配置の規則。キーは event.code（刻印や日本語入力に左右されない位置の名前）で持つ。
 * PITCHESと同じ順に、音ごとのキーを並べる。nullはキーなし。
 */

export const SLOT_NAMES: readonly string[] = PITCHES.map(pitchName);

export type Keymap = readonly (string | null)[];

/** 文字と数字を並べた文字列を、event.codeにする。 */
const codes = (text: string) => [...text].map((char) => (/\d/.test(char) ? `Digit${char}` : `Key${char}`));

/** A〜Zと数字の36キーを、下の段から半音ずつ。 */
export const DEFAULT_KEYMAP: Keymap = (() => {
  const all = codes("ZXCVBNMASDFGHJKLQWERTYUIOP1234567890");
  return PITCHES.map((_, index) => all[index] ?? null);
})();

/** ピアノのように、下の段が白鍵、その上の段が黒鍵。 */
export const PIANO_KEYMAP: Keymap = (() => {
  const white = codes("ZXCVBNMQWERTYUIOP");
  const black = codes("SDGHJ2356790");
  return PITCHES.map((pitch) => (isBlackKey(pitch) ? black : white).shift() ?? null);
})();

export const PRESETS: readonly { name: string; detail: string; keymap: Keymap }[] = [
  { name: "文字と数字ぜんぶ（初期値）", detail: "下の段から半音ずつ（C3〜B5）", keymap: DEFAULT_KEYMAP },
  { name: "ピアノの並び", detail: "下の段が白鍵、その上の段が黒鍵（C3〜E5）", keymap: PIANO_KEYMAP },
];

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

/** 用意した配置のときの、弾くキーのまとめ。自分で変えた配置ならnull。name はキーの表示名。 */
export function keymapGuide(keymap: Keymap, name: (code: string) => string): { keys: string[]; sound: string }[] | null {
  const range = (text: string) => {
    const list = codes(text);
    return `${name(list[0]!)}〜${name(list.at(-1)!)}`;
  };
  if (sameKeymap(keymap, DEFAULT_KEYMAP)) {
    return [
      { keys: [range("ZM")], sound: "C3〜F#3（半音ずつ）" },
      { keys: [range("AL")], sound: "G3〜D#4（半音ずつ）" },
      { keys: [range("QP")], sound: "E4〜C#5（半音ずつ）" },
      { keys: [range("10")], sound: "D5〜B5（半音ずつ）" },
    ];
  }
  if (sameKeymap(keymap, PIANO_KEYMAP)) {
    return [
      { keys: [range("ZM")], sound: "C3〜B3の白鍵" },
      { keys: codes("SDGHJ").map(name), sound: "C3〜B3の黒鍵" },
      { keys: [range("QP")], sound: "C4〜E5の白鍵" },
      { keys: codes("2356790").map(name), sound: "C4〜E5の黒鍵" },
    ];
  }
  return null;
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

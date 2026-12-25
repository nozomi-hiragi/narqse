import { rejectReason, type Keymap } from "./keymap";

/*
 * 画面に描くキーボードの形と、キーの名前。
 */

export type KeyboardKind = "us" | "jis";
/** キーのずれ方。表示だけが変わる。横ずれ（普通）、縦ずれ（左右分割）、ずれなし（格子）。 */
export type Stagger = "row" | "column" | "grid";

export interface KeyCap {
  code: string;
  label: string;
  /** 横幅（ユニット）。 */
  width: number;
  /** 左に空ける幅。 */
  gap?: number;
  /** 何段ぶんか。省くと1段。 */
  height?: number;
  /** 飾りや日本語入力のキー。音を置けない。 */
  fixed?: boolean;
}

const key = (code: string, label: string, width = 1): KeyCap => ({ code, label, width });
const fixed = (code: string, label: string, width = 1): KeyCap => ({ code, label, width, fixed: true });
const letters = (text: string) => [...text].map((char) => key(`Key${char}`, char));
const digits = [..."1234567890"].map((char) => key(`Digit${char}`, char));

/** F1〜F12の段の高さ。全体が高くならないように低くする。 */
const FN_HEIGHT = 0.75;
/** 実物のように、EscとF1、F4とF5、F8とF9の間を空ける。 */
const FUNCTION_KEYS: readonly KeyCap[] = [
  { ...fixed("Escape", "Esc", 1.5), height: FN_HEIGHT },
  ...Array.from({ length: 12 }, (_, index) => ({
    ...key(`F${index + 1}`, `F${index + 1}`),
    height: FN_HEIGHT,
    ...(index % 4 === 0 && { gap: 0.5 }),
  })),
];

export const KEYBOARDS: Record<KeyboardKind, readonly (readonly KeyCap[])[]> = {
  us: [
    FUNCTION_KEYS,
    [key("Backquote", "`"), ...digits, key("Minus", "-"), key("Equal", "="), key("Backspace", "Backspace", 2)],
    [
      key("Tab", "Tab", 1.5), ...letters("QWERTYUIOP"), key("BracketLeft", "["), key("BracketRight", "]"),
      key("Backslash", "\\", 1.5),
    ],
    [
      key("CapsLock", "Caps", 1.75), ...letters("ASDFGHJKL"), key("Semicolon", ";"), key("Quote", "'"),
      key("Enter", "Enter", 2.25),
    ],
    [
      key("ShiftLeft", "左Shift", 2.25), ...letters("ZXCVBNM"), key("Comma", ","), key("Period", "."),
      key("Slash", "/"), key("ShiftRight", "右Shift", 2.75),
    ],
    [
      fixed("ControlLeft", "Ctrl", 1.25), fixed("MetaLeft", "Win", 1.25), fixed("AltLeft", "Alt", 1.25),
      fixed("Space", "Space", 6.25), fixed("AltRight", "Alt", 1.25), fixed("MetaRight", "Win", 1.25),
      fixed("ContextMenu", "Menu", 1.25), fixed("ControlRight", "Ctrl", 1.25),
    ],
  ],
  jis: [
    FUNCTION_KEYS,
    [
      fixed("Backquote", "半/全"), ...digits, key("Minus", "-"), key("Equal", "^"), key("IntlYen", "¥"),
      key("Backspace", "BS"),
    ],
    [
      key("Tab", "Tab", 1.5), ...letters("QWERTYUIOP"), key("BracketLeft", "@"), key("BracketRight", "["),
      { ...key("Enter", "Enter", 1.25), gap: 0.25, height: 2 },
    ],
    [
      key("CapsLock", "Caps", 1.75), ...letters("ASDFGHJKL"), key("Semicolon", ";"), key("Quote", ":"),
      key("Backslash", "]"),
    ],
    [
      key("ShiftLeft", "左Shift", 2.25), ...letters("ZXCVBNM"), key("Comma", ","), key("Period", "."),
      key("Slash", "/"), key("IntlRo", "ろ"), key("ShiftRight", "右Shift", 1.75),
    ],
    [
      fixed("ControlLeft", "Ctrl", 1.25), fixed("MetaLeft", "Win", 1.25), fixed("AltLeft", "Alt", 1.25),
      fixed("NonConvert", "無変換", 1.25), fixed("Space", "Space", 4), fixed("Convert", "変換", 1.25),
      fixed("KanaMode", "かな", 1.25), fixed("AltRight", "Alt", 1.25), fixed("MetaRight", "Win"),
      fixed("ControlRight", "Ctrl", 1.25),
    ],
  ],
};

export interface KeyPosition {
  code: string;
  label: string;
  /** 左上の位置と大きさ（ユニット）。 */
  x: number;
  y: number;
  width: number;
  height?: number;
}

/** 横ずれ。段の左から、幅の順に並べる。 */
function rowPositions(row: readonly KeyCap[], y: number): KeyPosition[] {
  let right = 0;
  return row.map(({ code, label, width, gap = 0, height }) => {
    const x = right + gap;
    right = x + width;
    return { code, label, x, y, width, ...(height && { height }) };
  });
}

/** 格子の右端の列。 */
const LAST_COLUMN = 14;
const RIGHT_EDGE = /^(Backspace|Enter|ShiftRight)$/;
/** 縦ずれで、左手に入る最後の列と、左右の間に空ける幅。 */
const LEFT_LAST = 5;
const SPLIT_GAP = 1;
/** 列ごとの下げ幅（左端の列から）。指の長さに合わせる。これより右は小指と同じ。 */
const DROPS = [0.45, 0.45, 0.12, 0, 0.12, 0.2, 0.2, 0.12, 0, 0.12, 0.45];

/**
 * 絵のキーの位置。格子と縦ずれは、どのキーも1ユニット幅で、左端の列から順に並べる。
 */
export function keyPositions(kind: KeyboardKind, stagger: Stagger): KeyPosition[] {
  const rows = KEYBOARDS[kind];
  /** 段の上端。一番上のFの段だけ低い。 */
  const top = (index: number) => (index === 0 ? 0 : index - 1 + FN_HEIGHT);
  if (stagger === "row") return rows.flatMap((row, index) => rowPositions(row, top(index)));
  const split = stagger === "column";
  const shift = (column: number) => column + (split && column > LEFT_LAST ? SPLIT_GAP : 0);
  // Fの段は4つごとに1列空けて、右端をほかの段にそろえる。下げ幅は付けない
  const functions = rows[0]!.map(({ code, label }, index) => {
    const column = index === 0 ? 0 : index + Math.floor((index - 1) / 4);
    return { code, label, x: shift(column), y: 0, width: 1, height: FN_HEIGHT };
  });
  const main = rows.slice(1, -1).flatMap((row, y) =>
    row.map(({ code, label }, index) => {
      // Enterは、手を置く段（A の段）に置く
      const line = code === "Enter" ? 2 : y;
      const column = RIGHT_EDGE.test(code) ? LAST_COLUMN : index;
      return {
        code,
        label,
        x: shift(column),
        y: FN_HEIGHT + line + (split ? (DROPS[column] ?? DROPS.at(-1)!) : 0),
        width: 1,
      };
    }),
  );
  const bottom = rows.at(-1)!;
  if (!split) return [...functions, ...main, ...rowPositions(bottom, top(rows.length - 1))];
  // 親指の位置。左右に4ユニットずつ
  const half = Math.ceil(bottom.length / 2);
  const thumbs = bottom.map(({ code, label }, index) => {
    const right = index >= half;
    const width = 4 / (right ? bottom.length - half : half);
    return { code, label, x: right ? 7 + (index - half) * width : 2 + index * width, y: FN_HEIGHT + 4.25, width };
  });
  return [...functions, ...main, ...thumbs];
}

/** そのキーボードの絵で、音を置けないときの理由。置けるならnull（絵にないキーも含む）。 */
export function capRejectReason(code: string, kind: KeyboardKind): string | null {
  const reason = rejectReason(code);
  if (reason !== null) return reason;
  const cap = KEYBOARDS[kind].flat().find((each) => each.code === code);
  if (!cap?.fixed) return null;
  return code === "Backquote"
    ? "日本語入力の切り替えに使うキーは、割り当てられません。"
    : "このキーは割り当てられません。";
}

/** 置いてあるキーのうち、絵で置ける場所がないもの。 */
export function offBoardCodes(keymap: Keymap, kind: KeyboardKind): string[] {
  const shown = new Set(placeable(kind));
  return Object.keys(keymap).filter((code) => !shown.has(code));
}

/** 絵で置けるキー。上の段から、左から。Fの段は最後にする。 */
function placeable(kind: KeyboardKind): string[] {
  const [functions, ...rows] = KEYBOARDS[kind];
  return [...rows.flat(), ...functions!].filter((cap) => !cap.fixed).map((cap) => cap.code);
}

/** その音や機能を置いた全部のキー。絵の並びの順で、絵にないものは最後。 */
export function slotKeys(keymap: Keymap, slot: number, kind: KeyboardKind): string[] {
  const order = placeable(kind);
  const rank = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
  return Object.keys(keymap)
    .filter((code) => keymap[code] === slot)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** 鍵に出す短い書き方。3つまで全部、4つ以上は2つと「…」。 */
export function shortKeys(names: readonly string[]): string {
  return (names.length > 3 ? [...names.slice(0, 2), "…"] : names).join(" ");
}

/** 最初に選ぶキーボードの種類。 */
export function initialKind(language: string): KeyboardKind {
  return language.toLowerCase().startsWith("ja") ? "jis" : "us";
}

const NAMES: Record<string, string> = {
  ShiftLeft: "左Shift", ShiftRight: "右Shift",
  Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Minus: "-", IntlRo: "ろ", IntlYen: "¥", IntlBackslash: "\\",
  NumpadAdd: "テンキー+", NumpadSubtract: "テンキー-", NumpadMultiply: "テンキー*", NumpadDivide: "テンキー/",
  NumpadDecimal: "テンキー.",
};

/** 種類によって刻印が違う記号。 */
const KIND_NAMES: Record<KeyboardKind, Record<string, string>> = {
  us: { Backquote: "`", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Quote: "'" },
  jis: { Backquote: "半/全", Equal: "^", BracketLeft: "@", BracketRight: "[", Backslash: "]", Quote: ":" },
};

type Layout = ReadonlyMap<string, string>;

/** 文字の並びがQWERTYと違うか（AZERTY、Dvorakなど）。 */
function isOtherLayout(layout: Layout): boolean {
  return [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].some((char) => {
    const printed = layout.get(`Key${char}`);
    return printed !== undefined && printed.toUpperCase() !== char;
  });
}

/** 画面に出すキーの名前。layout はキーボードの刻印の表（使えないブラウザでは渡さない）。 */
export function keyName(code: string, kind: KeyboardKind, layout?: Layout | null): string {
  if (layout && isOtherLayout(layout)) {
    const printed = layout.get(code)?.trim();
    if (printed) return printed.toUpperCase();
  }
  const simple = /^(?:Key|Digit)(.)$/.exec(code);
  if (simple) return simple[1]!;
  const numpad = /^Numpad(\d)$/.exec(code);
  if (numpad) return `テンキー${numpad[1]}`;
  return KIND_NAMES[kind][code] ?? NAMES[code] ?? code;
}

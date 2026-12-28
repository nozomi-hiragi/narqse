/*
 * 操作のショートカットキーの規則。キーは "Ctrl+Alt+Shift+Meta+<key>"（この順、付いている物だけ）の文字列で持つ。
 * 「?」のような記号はキーボードの種類で場所が違うので、event.code ではなく打てる文字で持つ。
 */

export type CommandId = "play" | "barBack" | "barForward" | "undo" | "redo" | "typing" | "help" | "settings";

export const SHORTCUT_COMMANDS: readonly { id: CommandId; name: string; defaults(mac: boolean): readonly string[] }[] = [
  { id: "play", name: "再生・停止", defaults: () => ["Space"] },
  { id: "barBack", name: "1小節戻る", defaults: () => [","] },
  { id: "barForward", name: "1小節進む", defaults: () => ["."] },
  { id: "undo", name: "元に戻す", defaults: (mac) => [mac ? "Meta+z" : "Ctrl+z"] },
  { id: "redo", name: "やり直す", defaults: (mac) => [mac ? "Shift+Meta+z" : "Ctrl+Shift+z", "Ctrl+y"] },
  // 終えるのはEsc。演奏中は効かなくてよいので、押しやすい1文字にする
  { id: "typing", name: "キーボードで弾くのを始める", defaults: () => ["k"] },
  { id: "help", name: "ヘルプを開く", defaults: () => ["?"] },
  { id: "settings", name: "設定を開く", defaults: () => [] },
];

/** 1つの操作に置けるキーの数。 */
export const MAX_STROKES = 2;

export type Shortcuts = Readonly<Record<CommandId, readonly string[]>>;

export function defaultShortcuts(mac: boolean): Shortcuts {
  return Object.fromEntries(SHORTCUT_COMMANDS.map(({ id, defaults }) => [id, defaults(mac)])) as unknown as Shortcuts;
}

/** KeyboardEventのうち、使う所。 */
export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIER_KEYS = /^(Control|Alt|AltGraph|Shift|Meta|OS|Super|Hyper)$/;

/** 押されたキーを文字列にする。修飾キーだけのときはnull。 */
export function strokeOf(event: KeyLike): string | null {
  if (MODIFIER_KEYS.test(event.key)) return null;
  let key = event.key;
  let shift = event.shiftKey;
  const physical = /^(?:Key([A-Z])|Digit(\d))$/.exec(event.code);
  if (event.code === "Space") {
    // 日本語入力だと、event.keyが全角の空白やProcessになる
    key = "Space";
  } else if (physical && (event.altKey || !/^[\x21-\x7e]$/.test(key))) {
    key = physical[1]?.toLowerCase() ?? physical[2]!;
  } else if (!event.shiftKey && /^(、|。|，|．|Process)$/.test(key) && /^(Comma|Period)$/.test(event.code)) {
    // 日本語入力だと「、」「。」になる
    key = event.code === "Comma" ? "," : ".";
  } else if (/^[a-z]$/i.test(key)) {
    key = key.toLowerCase();
  } else if (key.length === 1) {
    // 記号と数字は打てた文字で区別する。Shiftが要るかはキーボードで違う
    shift = false;
  }
  return `${event.ctrlKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${shift ? "Shift+" : ""}${event.metaKey ? "Meta+" : ""}${key}`;
}

function parseStroke(stroke: string) {
  const [, ctrl, alt, shift, meta, key = ""] = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?(.*)$/s.exec(stroke)!;
  return { ctrl: !!ctrl, alt: !!alt, shift: !!shift, meta: !!meta, key };
}

/** 画面に出すキーを、1つずつに分ける。 */
export function strokeParts(stroke: string, mac: boolean): string[] {
  const { ctrl, alt, shift, meta, key } = parseStroke(stroke);
  return [
    ...(ctrl ? [mac ? "⌃" : "Ctrl"] : []),
    ...(alt ? [mac ? "⌥" : "Alt"] : []),
    ...(shift ? [mac ? "⇧" : "Shift"] : []),
    ...(meta ? [mac ? "⌘" : "Meta"] : []),
    /^[a-z]$/.test(key) ? key.toUpperCase() : key,
  ];
}

export function strokeLabel(stroke: string, mac: boolean): string {
  return strokeParts(stroke, mac).join(mac ? "" : "+");
}

const BLOCKED: readonly { reason: string; keys: RegExp }[] = [
  { reason: "Escは取りやめや画面を閉じるのに使うため、割り当てられません。", keys: /^Escape$/ },
  { reason: "Tabは次の部品へ移るのに使うため、割り当てられません。", keys: /^Tab$/ },
  { reason: "Enterはボタンを押すのに使うため、割り当てられません。", keys: /^Enter$/ },
  { reason: "矢印キーはマス目の移動に使うため、割り当てられません。", keys: /^Arrow/ },
  { reason: "BackspaceとDeleteは文字やものを消すのに使うため、割り当てられません。", keys: /^(Backspace|Delete)$/ },
  { reason: "ファンクションキーはブラウザやPCが使うため、割り当てられません。", keys: /^F\d+$/ },
  { reason: "CapsLockやFnは割り当てられません。", keys: /^(CapsLock|Fn|FnLock)$/ },
  {
    reason: "日本語入力の切り替えに使うキーは、割り当てられません。",
    keys: /^(Lang\d|Convert|NonConvert|KanaMode|KanjiMode|Hiragana|Katakana|HiraganaKatakana|Romaji|Zenkaku|Hankaku|ZenkakuHankaku|HankakuZenkaku|Eisu|Alphanumeric)$/,
  },
  { reason: "このキーは種類が分からないため、割り当てられません。", keys: /^(Process|Dead|Unidentified|.+\+.*|)$/ },
  { reason: "組み合わせ用のキーだけでは割り当てられません。", keys: MODIFIER_KEYS },
  // ASCIIでない1文字
  { reason: "英数字や記号にならないキーは、割り当てられません。", keys: /^[^\x00-\x7f]$/u },
];

/** 使えないときは、その理由。使えるならnull。 */
export function strokeProblem(stroke: string, mac: boolean): string | null {
  const { ctrl, alt, shift, meta, key } = parseStroke(stroke);
  const blocked = BLOCKED.find(({ keys }) => keys.test(key));
  if (blocked) return blocked.reason;
  if (key === "Space" && (ctrl || alt || meta)) return "この組み合わせはOSや日本語入力が使うため、割り当てられません。";
  if (!mac && meta) return "WindowsキーはOSが使うため、割り当てられません。";
  const primary = mac ? meta : ctrl;
  const other = alt || (mac ? ctrl : meta);
  const reserved = mac ? /^[wtnqrlcvxahm0-9+\-=_]$/ : /^[wtnqrlcvxa0-9+\-=_]$/;
  // やり直すの初期値（Shift付きのZ）は、ここに含まれない
  if (primary && !other && reserved.test(shift ? key.toLowerCase() : key)) {
    return "この組み合わせはブラウザやOSが使うため、割り当てられません。";
  }
  return null;
}

/** 使えるが、注意があるときはその文。 */
export function strokeWarning(stroke: string, mac: boolean): string | null {
  const { ctrl, meta, key } = parseStroke(stroke);
  return (mac ? meta : ctrl) && /^[spfdgojkeubih,.[\]]$/.test(key) ? "ブラウザも使うキーなので、効かないことがあります。" : null;
}

/** そのキーを使っている操作。なければnull。 */
export function ownerOf(shortcuts: Shortcuts, stroke: string): CommandId | null {
  return SHORTCUT_COMMANDS.find(({ id }) => shortcuts[id].includes(stroke))?.id ?? null;
}

/** すべての操作から、条件に合うキーだけを残す。 */
function keep(shortcuts: Shortcuts, test: (stroke: string) => boolean): Record<CommandId, readonly string[]> {
  return Object.fromEntries(SHORTCUT_COMMANDS.map(({ id }) => [id, shortcuts[id].filter(test)])) as unknown as Record<
    CommandId,
    readonly string[]
  >;
}

/** idのindex番目をstrokeにする（今の数と同じなら足す）。ほかの操作が使っていれば、そちらから外す。 */
export function assignStroke(shortcuts: Shortcuts, id: CommandId, index: number, stroke: string): Shortcuts {
  const list = [...shortcuts[id]];
  list[index] = stroke;
  return { ...keep(shortcuts, (each) => each !== stroke), [id]: [...new Set(list)].slice(0, MAX_STROKES) };
}

export function removeStroke(shortcuts: Shortcuts, id: CommandId, index: number): Shortcuts {
  return { ...shortcuts, [id]: shortcuts[id].filter((_, at) => at !== index) };
}

/** idを初期値に戻す。ほかの操作から外したキーは taken に返す。 */
export function resetCommand(
  shortcuts: Shortcuts,
  id: CommandId,
  mac: boolean,
): { shortcuts: Shortcuts; taken: { id: CommandId; stroke: string }[] } {
  const defaults = defaultShortcuts(mac)[id];
  const taken = defaults.flatMap((stroke) => {
    const owner = ownerOf(shortcuts, stroke);
    return owner === null || owner === id ? [] : [{ id: owner, stroke }];
  });
  return { shortcuts: { ...keep(shortcuts, (each) => !defaults.includes(each)), [id]: defaults }, taken };
}

/** 保存した値を読む。壊れた操作や、後から増えた操作は初期値にする。 */
export function parseShortcuts(value: unknown, mac: boolean): Shortcuts {
  const saved = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const valid = (list: unknown): list is string[] =>
    Array.isArray(list) &&
    list.length <= MAX_STROKES &&
    list.every((each) => typeof each === "string" && strokeProblem(each, mac) === null);
  const result = { ...defaultShortcuts(mac) } as Record<CommandId, readonly string[]>;
  const used = new Set<string>();
  const claim = (id: CommandId, list: readonly string[]) => {
    result[id] = [...new Set(list)].filter((stroke) => !used.has(stroke));
    for (const stroke of result[id]) used.add(stroke);
  };
  // 保存してあるキーを先に取り、残りを初期値の操作に配る
  for (const { id } of SHORTCUT_COMMANDS) if (valid(saved[id])) claim(id, saved[id]);
  for (const { id } of SHORTCUT_COMMANDS) if (!valid(saved[id])) claim(id, result[id]);
  return result;
}

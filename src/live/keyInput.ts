import { KEY_PITCHES, type Pitch } from "../core/song";
import { actionOf, NOTE_SLOTS, slotOf, type Keymap } from "./keymap";
import { clampOffset, shiftPitch } from "./pitch";

/*
 * 「キーボードで弾く」のときの、キーの受け方。もとの高さ、押しているShift、押している上げ下げのキーを覚える。
 * キーは event.code で見る。Shiftを押したままでも、ほかのキーは同じように鳴らせる。
 */

/** 上げ下げのキーの効き方。押すたびに変える、押している間だけ。 */
export type PressMode = "step" | "hold";

export interface KeyStroke {
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  repeat: boolean;
}

export interface KeyResult {
  /** 音か機能のキーとして使った。ブラウザやほかの部品には渡さない。 */
  used: boolean;
  /** 置いてある音、コード、ドラムの番号。機能ならnull。 */
  slot: number | null;
  /** 置いてある音（高さを変える前）。単音のときだけ使う。 */
  base: Pitch | null;
  /** 鳴らす音。範囲の外ならnull。 */
  pitch: Pitch | null;
  /** 「元の高さに戻す」が押された。呼んだ側で resetOffset する。 */
  reset: boolean;
  /** keyupが届かなかったとみなして、離すキー。 */
  released: string[];
}

const isShift = (code: string) => code === "ShiftLeft" || code === "ShiftRight";

export function createKeyInput() {
  /** もとの高さ。「押している間だけ」のキーの分は含まない。 */
  let offset = 0;
  /** 「押している間だけ」で押しているキーと、その半音の数。 */
  const holds = new Map<string, number>();
  const actual = () => clampOffset([...holds.values()].reduce((sum, each) => sum + each, offset));
  /** 押している間だけのキーを、全部離したことにする。 */
  const releaseHolds = () => holds.clear();
  /** 押しているShiftと、それで変えた半音の数。 */
  const shifts = new Map<string, number>();

  const releaseShifts = () => {
    const codes = [...shifts.keys()];
    for (const code of codes) holds.delete(code);
    shifts.clear();
    return codes;
  };
  /** Shiftはショートカットに使われたので、それで変えた高さを戻す。 */
  const revert = () => {
    for (const [code, changed] of shifts) {
      offset = clampOffset(offset - changed);
      shifts.set(code, 0);
    }
  };

  return {
    /** 今弾く高さ。 */
    offset: actual,
    base: () => offset,
    /** もとの高さを変える。 */
    setOffset(next: number): void {
      offset = clampOffset(next);
      for (const code of shifts.keys()) shifts.set(code, 0);
    },
    keydown(event: KeyStroke, keymap: Keymap, press: PressMode = "step", actionBase = NOTE_SLOTS): KeyResult {
      const { code } = event;
      const result: KeyResult = { used: false, slot: null, base: null, pitch: null, reset: false, released: [] };
      if (!event.shiftKey) result.released = releaseShifts();
      // 覚えているShiftがもう一度来ても、何もしない
      if (shifts.has(code)) return { ...result, used: true };
      const slot = slotOf(code, keymap);
      if (event.ctrlKey || event.altKey || event.metaKey || slot === null) {
        if (event.shiftKey && !isShift(code)) revert();
        return result;
      }
      result.used = true;
      if (isShift(code)) shifts.set(code, 0);
      const action = actionOf(code, keymap, actionBase);
      if (action === null) {
        result.slot = slot;
        result.base = KEY_PITCHES[slot] ?? null;
        result.pitch = result.base && shiftPitch(result.base, actual());
      } else if (!event.repeat) {
        if (action.type === "reset") result.reset = true;
        else if (press === "hold") holds.set(code, action.semitones);
        else {
          const before = offset;
          offset = clampOffset(offset + action.semitones);
          if (isShift(code)) shifts.set(code, offset - before);
        }
      }
      return result;
    },
    /** 離すキーを返す。 */
    keyup(event: Pick<KeyStroke, "code" | "shiftKey">): string[] {
      shifts.delete(event.code);
      holds.delete(event.code);
      return [event.code, ...(event.shiftKey ? [] : releaseShifts())];
    },
    releaseShifts,
    releaseHolds,
    /** 元の高さに戻す。code が押しているShiftなら、戻した分を覚える。 */
    resetOffset(code?: string): void {
      const before = offset;
      offset = 0;
      for (const each of shifts.keys()) shifts.set(each, each === code ? -before : 0);
    },
  };
}

/** 今の高さの表し方。例: ±0、+1オクターブ、-1オクターブ-半音1 */
export function offsetLabel(offset: number): string {
  if (offset === 0) return "±0";
  const octaves = Math.trunc(offset / 12);
  const rest = offset % 12;
  const sign = (value: number) => (value > 0 ? "+" : "-");
  return [
    octaves === 0 ? "" : `${sign(octaves)}${Math.abs(octaves)}オクターブ`,
    rest === 0 ? "" : `${sign(rest)}半音${Math.abs(rest)}`,
  ].join("");
}

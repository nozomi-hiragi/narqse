// 鼻歌を音符にする機能で、部品どうしが受け渡す形。

import type { Note } from "../core/song";
import type { ChordKey } from "../live/chords";

/** 約10ミリ秒ごとの、声の高さと大きさ。声そのものは残さない。 */
export interface PitchFrame {
  /** 歌い始め（曲の先頭）からの秒。カウント中は負。 */
  readonly time: number;
  /** 小数のMIDI番号。高さが分からなければnull。 */
  readonly midi: number | null;
  /** 高さの確かさ。0〜1。 */
  readonly clarity: number;
  /** 音の大きさ（RMS）。0〜1。 */
  readonly level: number;
}

/** 歌った音1つ。まだマス目にそろえていない。 */
export interface SungNote {
  readonly start: number;
  readonly end: number;
  /** 小数のMIDI番号。全体のずれ（みんな少し低いなど）は直してある。 */
  readonly midi: number;
}

export type HumKey = Pick<ChordKey, "root" | "minor">;

/** マス目へのそろえ方。 */
export interface FitSettings {
  /** そろえる細かさ（ステップ数）。4=1拍、2=半拍、1=4分の1拍。 */
  readonly grid: 1 | 2 | 4;
  /** 音を寄せるキー。nullなら、いちばん近い半音にするだけ。 */
  readonly key: HumKey | null;
  /** 全体の上げ下げ（半音）。キーに寄せる前に足す。 */
  readonly shift: number;
  /** 全体を後ろへずらすステップ数。負なら前へ。 */
  readonly nudge: number;
}

/** 音符1つへの手直し。そろえたあとに足すので、そろえ方を変えても残る。 */
export interface NoteEdit {
  readonly removed?: boolean;
  /** 半音。 */
  readonly pitch: number;
  /** ステップ数。 */
  readonly length: number;
}

/** 曲に入れる前の音符。id は SungNote の番号で、手直しの対応に使う。 */
export interface Candidate extends Note {
  readonly id: number;
}

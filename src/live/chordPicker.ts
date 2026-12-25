/*
 * 「コードを選ぶ」。ルートを選んでから、種類を押して弾く。
 * ルートと種類は、playKind.ts の番号とは別の番号にする（保存するキー配置には入らない）。
 * 「コードを選ぶ」のキーは固定で、pickerKeymap で作る。
 */

import type { Pitch } from "../core/song";
import { createChordPlayer } from "./chordPlayer";
import {
  CHORD_TYPES, chordAt, chordPitches, COMMON_TYPES, MORE_TYPES,
  type Chord, type ChordBook, type ChordType, type TypedChord,
} from "./chords";
import type { Keymap } from "./keymap";
import { PAD_ACTION_BASE } from "./playKind";

/** ルートの番号は ROOT_SLOT+0〜11、種類の番号は TYPE_SLOT+CHORD_TYPES の添字。 */
export const ROOT_SLOT = 1000;
export const TYPE_SLOT = 1100;
/** 「もっと見る」と「低い音を変える」の切り替え。 */
export const MORE_SLOT = 1200;
export const BASS_SLOT = 1201;

export const ROOT_SOUNDS = ["ド", "ド#", "レ", "ミ♭", "ミ", "ファ", "ファ#", "ソ", "ラ♭", "ラ", "シ♭", "シ"] as const;

export const typeSlot = (type: ChordType) => TYPE_SLOT + CHORD_TYPES.indexOf(type);

export interface Pick {
  root: number;
  /** 低い音。nullはルートのまま。 */
  bass: number | null;
  type: ChordType;
  /** 「もっと見る」の種類を出す。 */
  more: boolean;
  /** 次に押すルートを、低い音にする。 */
  choosingBass: boolean;
}

export const INITIAL_PICK: Pick = { root: 0, bass: null, type: "major", more: false, choosingBass: false };

/** 選んでいるルートと低い音で作るコード。 */
export const pickedChord = ({ root, bass, type: last }: Pick, type: ChordType = last): TypedChord =>
  ({ root, type, inversion: 0, octave: 3, ...(bass !== null && { bass }) });

/** C〜Bを置く、数字の段の12個。 */
const ROOT_CODES = [..."1234567890"].map((char) => `Digit${char}`).concat("Minus", "Equal");
/** よく使う種類は、手を置くAの段。「もっと見る」は、画面の3段と同じQ、A、Zの段。 */
const HOME_CODES = [...[..."ASDFGHJKL"].map((char) => `Key${char}`), "Semicolon"];
const MORE_CODES = [
  ...[..."QWERTYUIOP"].map((char) => `Key${char}`), ...HOME_CODES, ...[..."ZXCVBNM"].map((char) => `Key${char}`), "Comma",
];

/** 「コードを選ぶ」で使う固定の配置。base（自分のコードのキー配置）からは、上げ下げと戻すのキーだけを引き継ぐ。 */
export function pickerKeymap(more: boolean, base: Keymap): Keymap {
  const types = more ? MORE_TYPES : COMMON_TYPES;
  const codes = more ? MORE_CODES : HOME_CODES;
  return {
    ...Object.fromEntries(Object.entries(base).filter(([, slot]) => slot >= PAD_ACTION_BASE)),
    ...Object.fromEntries(ROOT_CODES.map((code, root) => [code, ROOT_SLOT + root])),
    ...Object.fromEntries(types.map((type, index) => [codes[index]!, typeSlot(type)])),
    Quote: MORE_SLOT,
    Backslash: BASS_SLOT,
  };
}

/** createChordPlayer に、ルートと種類の番号を足したもの。鳴るのは、最後に押した1つだけ。 */
export function createChordPicker({ player, book, pick, onChange, transform = (pitches) => pitches }: {
  player: Parameters<typeof createChordPlayer>[0];
  book(): ChordBook;
  pick: { get(): Pick; set(next: Pick): void };
  onChange?(slot: number | null): void;
  /** 鳴らす直前の音の変換（半音の上げ下げ）。 */
  transform?(pitches: Pitch[]): Pitch[];
}) {
  let sounding: { source: string; slot: number } | null = null;
  const chords = createChordPlayer(player, (slot) => {
    if (slot === null) sounding = null;
    onChange?.(slot);
  });
  const play = (source: string, slot: number, chord: Chord) => {
    sounding = { source, slot };
    chords.press(source, slot, transform(chordPitches(chord)));
  };
  /** 種類を押さえている間にルートが変わったら、新しいコードで鳴らし直す。 */
  const replay = () => {
    const type = sounding && CHORD_TYPES[sounding.slot - TYPE_SLOT];
    if (sounding && type) play(sounding.source, sounding.slot, pickedChord(pick.get(), type));
  };
  const chooseRoot = (source: string, root: number) => {
    // 種類から滑ってきた指の音は止める
    chords.release(source);
    const now = pick.get();
    if (now.choosingBass) {
      const bass = root === now.root ? null : root;
      pick.set({ ...now, bass, choosingBass: false });
      if (bass !== now.bass) replay();
    } else if (root !== now.root) {
      pick.set({ ...now, root, bass: null });
      replay();
    }
  };

  return {
    press(source: string, slot: number): void {
      if (slot >= ROOT_SLOT && slot < ROOT_SLOT + 12) {
        chooseRoot(source, slot - ROOT_SLOT);
        return;
      }
      if (slot === MORE_SLOT || slot === BASS_SLOT) {
        const now = pick.get();
        pick.set(slot === MORE_SLOT ? { ...now, more: !now.more } : { ...now, choosingBass: !now.choosingBass });
        return;
      }
      const type = CHORD_TYPES[slot - TYPE_SLOT];
      const chord = type ? pickedChord(pick.get(), type) : chordAt(book(), slot);
      // 音が遅れないように、保存と描き直しより先に鳴らす
      if (chord) play(source, slot, chord);
      if (type && type !== pick.get().type) pick.set({ ...pick.get(), type });
    },
    release: chords.release,
    releasePrefix: chords.releasePrefix,
    releaseAll: chords.releaseAll,
  };
}

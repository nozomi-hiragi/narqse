import { PITCHES, sortNotes, type Note, type Pitch } from "../core/song";
import { chordSlots, type ProgressionId } from "./chords";

export const BASS_STYLE_IDS = ["root", "eighth", "octave"] as const;
export type BassStyleId = (typeof BASS_STYLE_IDS)[number];

export const BASS_STYLES: Record<BassStyleId, { name: string; detail: string }> = {
  root: { name: "のばす", detail: "コードの根の音を長く鳴らす" },
  eighth: { name: "8分で刻む", detail: "同じ音を8分でそろえて刻む" },
  octave: { name: "オクターブ", detail: "根の音と1オクターブ上を8分で交互に" },
};

/** 8分音符の長さ（ステップ数）。 */
const EIGHTH = 2;

const octaveUp = (pitch: Pitch): Pitch => PITCHES[PITCHES.indexOf(pitch) + 12]!;

/** 曲の長さぶんのベース。コードの切り替わりは apply_chords と同じで、根の音を使う。 */
export function bassNotes(progression: ProgressionId, style: BassStyleId, bars: number): Note[] {
  return sortNotes(
    chordSlots(progression, bars).flatMap(({ pitches: [root], start, length }) => {
      if (style === "root") return [{ pitch: root, start, length }];
      return Array.from({ length: length / EIGHTH }, (_, i) => ({
        pitch: style === "octave" && i % 2 === 1 ? octaveUp(root) : root,
        start: start + i * EIGHTH,
        length: EIGHTH,
      }));
    }),
  );
}

import { PITCHES, type Pitch } from "../core/song";

/** C4〜C6の白鍵のMIDI番号。PITCHESと同じ順。C4 = 60。 */
const MIDI_NOTES = PITCHES.map(
  (pitch) => (Number(pitch[1]) + 1) * 12 + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[pitch[0] as "C"],
);
const LOW = MIDI_NOTES[0]!;
const HIGH = MIDI_NOTES.at(-1)!;
const BLACK = new Set([1, 3, 6, 8, 10]);

/** どのMIDI番号も、曲で使える15音のどれかにする。黒鍵は1つ下の白鍵、範囲外はオクターブ単位で中に入れる。 */
export function midiToPitch(midi: number): Pitch {
  let note = BLACK.has(midi % 12) ? midi - 1 : midi;
  while (note < LOW) note += 12;
  while (note > HIGH) note -= 12;
  return PITCHES[MIDI_NOTES.indexOf(note)]!;
}

/** event.code の順。左からド〜高いド。 */
export const KEY_CODES = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK"] as const;
/** 0はC4〜C5、1はC5〜C6。 */
export type Octave = 0 | 1;

export function keyToPitch(code: string, octave: Octave): Pitch | null {
  const index = (KEY_CODES as readonly string[]).indexOf(code);
  return index < 0 ? null : PITCHES[index + octave * 7]!;
}

/** 画面の鍵盤の上に出すキーの名前。割り当てがなければnull。 */
export function keyLabel(pitch: Pitch, octave: Octave): string | null {
  return KEY_CODES[PITCHES.indexOf(pitch) - octave * 7]?.slice(3) ?? null;
}

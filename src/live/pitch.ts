import { PITCHES, pitchMidi, type Pitch } from "../core/song";
import type { Keymap } from "./keymap";

const LOW = pitchMidi(PITCHES[0]);
const HIGH = pitchMidi(PITCHES.at(-1)!);

/** どのMIDI番号も、曲で使える音のどれかにする。範囲外だけをオクターブ単位で中に入れる。 */
export function midiToPitch(midi: number): Pitch {
  let note = midi;
  while (note < LOW) note += 12;
  while (note > HIGH) note -= 12;
  // PITCHESは半音ずつ並んでいる
  return PITCHES[note - LOW]!;
}

/** そのキー（event.code）に割り当てた音。なければnull。 */
export function keyToPitch(code: string, keymap: Keymap): Pitch | null {
  return PITCHES[keymap.indexOf(code)] ?? null;
}

/** その音に割り当てたキー（event.code）。割り当てがなければnull。 */
export function keyCodeFor(pitch: Pitch, keymap: Keymap): string | null {
  return keymap[PITCHES.indexOf(pitch)] ?? null;
}

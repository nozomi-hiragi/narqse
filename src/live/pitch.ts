import { KEY_PITCHES, PITCHES, pitchMidi, type Pitch } from "../core/song";
import { slotKeys, type KeyboardKind } from "./keyboards";
import { slotOf, type Keymap } from "./keymap";

const LOW = pitchMidi(PITCHES[0]!);
const HIGH = pitchMidi(PITCHES.at(-1)!);
/** 弾く高さを変えられる幅（半音）。 */
const MAX_OFFSET = 24;

/** 半音ずらした音。曲で使える範囲の外はnull。 */
export function shiftPitch(pitch: Pitch, semitones: number): Pitch | null {
  return PITCHES[PITCHES.indexOf(pitch) + semitones] ?? null;
}

export function clampOffset(semitones: number): number {
  return Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, semitones));
}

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
  const slot = slotOf(code, keymap);
  return slot === null ? null : (KEY_PITCHES[slot] ?? null);
}

/** その音に割り当てたキー（event.code）を、絵の並びの順で。 */
export function keyCodesFor(pitch: Pitch, keymap: Keymap, kind: KeyboardKind): string[] {
  return slotKeys(keymap, KEY_PITCHES.indexOf(pitch), kind);
}

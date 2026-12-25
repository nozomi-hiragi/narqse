/** 最初の1音が遅れないように、波形を少しずつ先に作る。 */
import { DEFAULT_DRUM_ROWS, DRUM_SOUNDS, type DrumKit, type MelodySound, type Pitch } from "../core/song";
import { prepareDrum, prepareNote } from "./voices";

/** kit を渡すと、ドラムも作る。戻り値を呼ぶと、残りを取りやめる。 */
export function warmSounds(ctx: BaseAudioContext, sound: MelodySound, pitches: readonly Pitch[], kit?: DrumKit): () => void {
  // 弾き始めが遅れないように、初めの4音、音符、残りのドラムの順にする
  const drums = kit ? DRUM_SOUNDS.map((drum) => () => prepareDrum(ctx, kit, drum)) : [];
  const tasks = [
    ...drums.slice(0, DEFAULT_DRUM_ROWS.length),
    ...pitches.map((pitch) => () => prepareNote(ctx, sound, pitch)),
    ...drums.slice(DEFAULT_DRUM_ROWS.length),
  ];
  const next = () => {
    tasks.shift()?.();
    if (tasks.length > 0) timer = setTimeout(next, 0);
  };
  let timer = setTimeout(next, 0);
  return () => clearTimeout(timer);
}

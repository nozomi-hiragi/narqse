import type { Pitch, PitchedPart } from "../core/song";
import type { Engine } from "../core/types";
import { playSequence } from "../live/sequence";

/** 置いた音を聞かせる長さ（秒）。 */
export const NOTE_SECONDS = 0.3;
/** 短く押しても、これだけは鳴らす。 */
const KEY_MIN_MS = 250;

let stop: (() => void) | null = null;

/** 置いた音を短く鳴らす。再生中も鳴る。声を録っている間は、マイクに入るので鳴らさない。 */
export function listen(engine: Engine, pitches: readonly Pitch[], part: PitchedPart, seconds = NOTE_SECONDS): void {
  if (!engine.canSeek()) return;
  stop?.();
  stop = playSequence([{ pitches, start: 0, length: seconds }], (pitch) => engine.noteOn(pitch, part), () => {});
}

/** 左の音名を、鍵盤のように押している間だけ鳴らす。離して音が止まると onEnd を呼ぶ。鳴らしたらtrue。 */
export function pressKey(engine: Engine, pitch: Pitch, part: PitchedPart, event: { button: number; pointerId: number }, onEnd?: () => void): boolean {
  if (event.button !== 0 || !engine.canSeek()) return false;
  stop?.();
  const { pointerId } = event;
  const off = engine.noteOn(pitch, part);
  const began = performance.now();
  const forget = () => {
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    window.removeEventListener("blur", release);
  };
  let ended = false;
  const end = () => {
    // 次の音に止められたあとで、離したときの後始末が届くことがある
    if (ended) return;
    ended = true;
    forget();
    off();
    if (stop === end) stop = null;
    onEnd?.();
  };
  const release = (up: Event) => {
    if ("pointerId" in up && up.pointerId !== pointerId) return;
    forget();
    setTimeout(end, Math.max(0, KEY_MIN_MS - (performance.now() - began)));
  };
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  window.addEventListener("blur", release);
  stop = end;
  return true;
}

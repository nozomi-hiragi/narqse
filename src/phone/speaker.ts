/** スマホで鳴らす。PCと同じ声を使い、遅れを増やさないようにエフェクトとミキサーは通さない。 */
import { LIMIT_RANGE, limitCurve } from "../audio/curves";
import { holdNote, playDrum, prepareDrum, prepareNote } from "../audio/voices";
import { DRUM_KITS, DRUM_SOUNDS, MELODY_SOUNDS, KEY_PITCHES, type DrumKit, type MelodySound } from "../core/song";
import type { Speaker } from "./output";
import { MAX_HELD } from "./protocol";

/** 重ねて鳴らすドラムの上限。 */
const MAX_DRUMS = 12;
/** 音を出せるようになるのがこれより遅れた叩きは、今さら鳴らさない。 */
const LATE_MS = 500;

export function createSpeaker(ctx: AudioContext): Speaker {
  // PCの出口と同じ曲線で、和音が重なっても音割れしないようにする
  const limiter = ctx.createWaveShaper();
  limiter.curve = limitCurve();
  limiter.connect(ctx.destination);
  const out = ctx.createGain();
  out.gain.value = 1 / LIMIT_RANGE;
  out.connect(limiter);

  let sound: MelodySound = "soft";
  let kit: DrumKit = "standard";
  /** 指ごとの音。鳴り始める前に離したら、鳴らさない。 */
  const notes = new Map<string, { stop?: () => void }>();
  let drums = 0;
  let warming: ReturnType<typeof setTimeout> | undefined;

  function whenRunning(run: () => void): void {
    if (ctx.state === "running") run();
    else void ctx.resume().then(run, () => {});
  }

  /** 最初の1音が遅れないように、波形を少しずつ先に作る。 */
  function warm(): void {
    clearTimeout(warming);
    const tasks = [
      ...DRUM_SOUNDS.map((drum) => () => prepareDrum(ctx, kit, drum)),
      ...KEY_PITCHES.map((pitch) => () => prepareNote(ctx, sound, pitch)),
    ];
    const next = () => {
      tasks.shift()?.();
      if (tasks.length > 0) warming = setTimeout(next, 0);
    };
    warming = setTimeout(next, 0);
  }

  function release(finger: string): void {
    notes.get(finger)?.stop?.();
    notes.delete(finger);
  }

  warm();
  return {
    press(finger, note) {
      release(finger);
      const pitch = KEY_PITCHES[note];
      if (!pitch || notes.size >= MAX_HELD) return;
      const entry: { stop?: () => void } = {};
      notes.set(finger, entry);
      whenRunning(() => {
        if (notes.get(finger) === entry) entry.stop = holdNote(ctx, out, pitch, sound);
      });
    },
    release,
    releaseAll() {
      for (const finger of [...notes.keys()]) release(finger);
    },
    drum(index) {
      const drum = DRUM_SOUNDS[index];
      if (!drum) return;
      const at = performance.now();
      whenRunning(() => {
        if (drums >= MAX_DRUMS || performance.now() - at > LATE_MS) return;
        drums++;
        playDrum(ctx, out, drum, ctx.currentTime, kit)[0]!.addEventListener("ended", () => drums--);
      });
    },
    setTimbre(nextSound, nextKit) {
      // 知らない名前は、標準の音にする
      const knownSound = MELODY_SOUNDS.find((name) => name === nextSound) ?? "soft";
      const knownKit = DRUM_KITS.find((name) => name === nextKit) ?? "standard";
      if (knownSound === sound && knownKit === kit) return;
      sound = knownSound;
      kit = knownKit;
      warm();
    },
  };
}

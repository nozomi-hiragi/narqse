import type { NotePart } from "../core/song";
import { NEUTRAL_BENDER, type BenderState } from "../core/types";
import { createBend, glide, type Bend } from "./bend";

/** 変化をならす速さ（秒）。 */
const GLIDE_SEC = 0.015;
const OPEN_HZ = 20000;

/** こもらせるローパスの高さ。0で素通し、少し動かすと耳に分かる所まで下り、-1で一番こもる。 */
export function wahCutoff(wah: number): number {
  const closed = Math.max(0, -wah);
  return closed < 0.1 ? OPEN_HZ * (5000 / OPEN_HZ) ** (closed / 0.1) : 5000 * (250 / 5000) ** ((closed - 0.1) / 0.9);
}

/** 弾いた音だけを通す、ベンダーの加工。列ごとに input へつなぐ。 */
export interface Bender {
  bend: Bend;
  input: Record<NotePart, AudioNode>;
  /** nullは使っていない状態で、元の音に戻る。 */
  set(state: BenderState | null): void;
}

export interface BenderOut {
  out: AudioNode;
  /** 響きへ送る口。 */
  reverb: AudioNode;
}

/** ワウ（こもらせるローパス → 持ち上げるピーク）→ 音量 → ミキサー。響きへは音量のあとから送る。 */
export function createBender(ctx: BaseAudioContext, outs: Record<NotePart, BenderOut>): Bender {
  const bend = createBend(ctx);
  const chain = ({ out, reverb }: BenderOut) => {
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = OPEN_HZ;
    lowpass.Q.value = 0;
    const peak = ctx.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 1000;
    peak.Q.value = 2;
    peak.gain.value = 0;
    const volume = ctx.createGain();
    volume.gain.value = 1;
    const send = ctx.createGain();
    send.gain.value = 0;
    lowpass.connect(peak).connect(volume);
    volume.connect(out);
    volume.connect(send).connect(reverb);
    return { lowpass, peak, volume, send };
  };
  const chains = { melody: chain(outs.melody), bass: chain(outs.bass) };

  return {
    bend,
    input: { melody: chains.melody.lowpass, bass: chains.bass.lowpass },
    set(state) {
      const { pitch, vibrato, wah, volume, reverb } = state ?? NEUTRAL_BENDER;
      bend.setActive(state !== null);
      bend.set(pitch, vibrato);
      const set = (param: AudioParam, value: number) => glide(ctx, param, value, GLIDE_SEC);
      for (const nodes of Object.values(chains)) {
        set(nodes.lowpass.frequency, wahCutoff(wah));
        set(nodes.lowpass.Q, 9 * Math.min(1, Math.max(0, -wah) / 0.3));
        set(nodes.peak.frequency, 1000 * 3.5 ** Math.max(0, wah));
        set(nodes.peak.gain, 14 * Math.min(1, Math.max(0, wah) / 0.4));
        set(nodes.volume.gain, volume);
        set(nodes.send.gain, reverb);
      }
    },
  };
}

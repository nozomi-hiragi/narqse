import type { DrumSound, MelodySound, Pitch } from "../core/song";
import { PITCH_FREQUENCIES } from "./timing";
import type { RecordedAudio } from "../storage/recordings";

/** 鳴らし始めた音源を返す。呼び出し側は停止のためにこれを持っておく。 */
export type Voice = AudioScheduledSourceNode[];

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate / 2), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

/** source → (filter) → 音量の包絡 → out とつなぎ、鳴り終わったら外す。 */
function connect(
  ctx: BaseAudioContext,
  source: AudioScheduledSourceNode,
  out: AudioNode,
  filter?: BiquadFilterNode,
): GainNode {
  const envelope = ctx.createGain();
  envelope.gain.value = 0;
  if (filter) source.connect(filter).connect(envelope);
  else source.connect(envelope);
  envelope.connect(out);
  source.addEventListener("ended", () => {
    source.disconnect();
    filter?.disconnect();
    envelope.disconnect();
  });
  return envelope;
}

function decay(param: AudioParam, peak: number, time: number, seconds: number): void {
  param.setValueAtTime(0, time);
  param.linearRampToValueAtTime(peak, time + 0.002);
  param.exponentialRampToValueAtTime(0.001, time + seconds);
}

function noise(
  ctx: BaseAudioContext,
  out: AudioNode,
  time: number,
  seconds: number,
  type: BiquadFilterType,
  frequency: number,
): { source: AudioBufferSourceNode; gain: AudioParam } {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  const envelope = connect(ctx, source, out, filter);
  source.start(time);
  source.stop(time + seconds);
  return { source, gain: envelope.gain };
}

export function playDrum(ctx: BaseAudioContext, out: AudioNode, sound: DrumSound, time: number): Voice {
  switch (sound) {
    case "kick": {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(45, time + 0.12);
      decay(connect(ctx, osc, out).gain, 1, time, 0.35);
      osc.start(time);
      osc.stop(time + 0.36);
      return [osc];
    }
    case "snare": {
      const { source, gain } = noise(ctx, out, time, 0.2, "highpass", 1200);
      decay(gain, 0.6, time, 0.18);
      return [source];
    }
    case "hihat": {
      const { source, gain } = noise(ctx, out, time, 0.07, "highpass", 7000);
      decay(gain, 0.35, time, 0.06);
      return [source];
    }
    case "clap": {
      const { source, gain } = noise(ctx, out, time, 0.22, "bandpass", 1300);
      // 短い破裂を3回重ねると手拍子らしくなる。
      gain.setValueAtTime(0, time);
      for (const offset of [0, 0.012, 0.024]) {
        gain.setValueAtTime(0.9, time + offset);
        gain.exponentialRampToValueAtTime(0.1, time + offset + 0.01);
      }
      gain.setValueAtTime(0.9, time + 0.036);
      gain.exponentialRampToValueAtTime(0.001, time + 0.2);
      return [source];
    }
  }
}

interface Tone {
  /** 波形。数の並びは、基音から順の倍音の強さ。 */
  wave: OscillatorType | readonly number[];
  /** 鳴らす高さの倍率。 */
  ratio?: number;
  /** ローパスの周波数。無ければ通さない。 */
  cutoff?: number;
  /** 音色どうしが同じくらいの大きさに聞こえるように決めた音量。 */
  peak: number;
  attack: number;
  /** 伸ばしたときに落ち着く音量（peakに対する割合）。 */
  sustain: number;
  /** 小さくなる速さ（秒）。無ければ、押している間は変わらない。 */
  decay?: number;
  release: number;
  /** 音符の終わりのあとに残す余韻（秒）。0なら音符の中で消える。 */
  tail: number;
  /** 2つ目のサイン波。ベルの金属らしい響きに使う。 */
  partial?: { ratio: number; level: number; decay: number };
}

const TONES: Record<MelodySound, Tone> = {
  soft: { wave: "triangle", cutoff: 2500, peak: 0.35, attack: 0.012, sustain: 1, release: 0.06, tail: 0 },
  piano: {
    wave: [1, 0.5, 0.3, 0.15, 0.08, 0.04], cutoff: 3500,
    peak: 0.45, attack: 0.005, sustain: 0.08, decay: 0.45, release: 0.08, tail: 0.1,
  },
  organ: {
    wave: [1, 0.7, 0.4, 0.45, 0, 0.2, 0, 0.2], cutoff: 4000,
    peak: 0.24, attack: 0.02, sustain: 1, release: 0.07, tail: 0,
  },
  bass: {
    wave: [1, 0.6, 0.35, 0.2, 0.1], ratio: 0.5, cutoff: 900,
    peak: 0.55, attack: 0.01, sustain: 0.7, decay: 0.25, release: 0.07, tail: 0,
  },
  bell: {
    wave: "sine", peak: 0.32, attack: 0.003, sustain: 0, decay: 0.7, release: 0.2, tail: 0.3,
    partial: { ratio: 2.76, level: 0.45, decay: 0.25 },
  },
};

/** 音符の終わりのあとに残る余韻（秒）。 */
export function noteTail(sound: MelodySound): number {
  return TONES[sound].tail;
}

const periodicWaves = new WeakMap<BaseAudioContext, Map<MelodySound, PeriodicWave>>();

function periodicWave(ctx: BaseAudioContext, sound: MelodySound, harmonics: readonly number[]): PeriodicWave {
  let waves = periodicWaves.get(ctx);
  if (!waves) periodicWaves.set(ctx, (waves = new Map()));
  let wave = waves.get(sound);
  if (!wave) {
    // 添字0は直流なので0。サインの成分（imag）だけを使う。
    const imag = Float32Array.from([0, ...harmonics]);
    waves.set(sound, (wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag)));
  }
  return wave;
}

/** メロディの音源。鳴らし方（音量の包絡）は呼び出し側で決める。 */
function melodyTone(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch, sound: MelodySound) {
  const tone = TONES[sound];
  const frequency = PITCH_FREQUENCIES[pitch] * (tone.ratio ?? 1);
  const osc = ctx.createOscillator();
  if (typeof tone.wave === "string") osc.type = tone.wave;
  else osc.setPeriodicWave(periodicWave(ctx, sound, tone.wave));
  osc.frequency.value = frequency;
  let filter: BiquadFilterNode | undefined;
  if (tone.cutoff) {
    filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = tone.cutoff;
  }
  const envelope = connect(ctx, osc, out, filter);
  const sources: OscillatorNode[] = [osc];
  let partialGain: AudioParam | undefined;
  if (tone.partial) {
    const partial = ctx.createOscillator();
    partial.frequency.value = frequency * tone.partial.ratio;
    const level = ctx.createGain();
    level.gain.value = tone.partial.level;
    partial.connect(level).connect(envelope);
    partial.addEventListener("ended", () => {
      partial.disconnect();
      level.disconnect();
    });
    sources.push(partial);
    partialGain = level.gain;
  }
  return { tone, sources, gain: envelope.gain, partialGain };
}

/** 離すまで鳴り続ける音（ピアノ風やベルは自然に小さくなる）。戻り値を呼ぶと止まる。 */
export function holdNote(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch, sound: MelodySound): () => void {
  const { tone, sources, gain, partialGain } = melodyTone(ctx, out, pitch, sound);
  const start = ctx.currentTime;
  gain.setTargetAtTime(tone.peak, start, tone.attack / 3);
  if (tone.decay) gain.setTargetAtTime(tone.peak * tone.sustain, start + tone.attack * 2, tone.decay);
  if (tone.partial) partialGain?.setTargetAtTime(0, start, tone.partial.decay);
  for (const source of sources) source.start();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const now = ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0, now, tone.release / 3);
    for (const source of sources) source.stop(now + tone.release * 3);
  };
}

export function playNote(
  ctx: BaseAudioContext,
  out: AudioNode,
  pitch: Pitch,
  time: number,
  seconds: number,
  sound: MelodySound,
): Voice {
  const { tone, sources, gain, partialGain } = melodyTone(ctx, out, pitch, sound);

  // クリックノイズが出ないように、0から立ち上げて0まで下げる。
  const releaseStart = tone.tail ? time + seconds : time + seconds - Math.min(tone.release, seconds / 2);
  const end = tone.tail ? releaseStart + tone.tail : time + seconds;
  const attackEnd = time + tone.attack;
  const floor = tone.peak * tone.sustain;
  gain.setValueAtTime(0, time);
  gain.linearRampToValueAtTime(tone.peak, attackEnd);
  if (tone.decay) {
    gain.setTargetAtTime(floor, attackEnd, tone.decay);
    // 下げ始める時点の音量を計算して固定する。そうしないと音が飛ぶ。
    const level = floor + (tone.peak - floor) * Math.exp(-Math.max(0, releaseStart - attackEnd) / tone.decay);
    gain.setValueAtTime(level, Math.max(attackEnd, releaseStart));
  } else {
    // 伸びる音色のうち、やわらかい音だけは少しずつ下げる。
    gain.linearRampToValueAtTime(sound === "soft" ? 0.25 : floor, releaseStart);
  }
  gain.linearRampToValueAtTime(0, end);
  if (tone.partial) partialGain?.setTargetAtTime(0, time, tone.partial.decay);

  for (const source of sources) {
    source.start(time);
    source.stop(end + 0.01);
  }
  return sources;
}

/** 録音を time から鳴らす。endAt（次の周の頭）で切れる。 */
export function playRecording(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, time: number) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const fade = ctx.createGain();
  source.connect(fade).connect(out);
  source.addEventListener("ended", () => {
    source.disconnect();
    fade.disconnect();
  });
  source.start(time);
  return {
    source,
    endAt(end: number) {
      // 切れ目で雑音が出ないように、直前で下げる。
      fade.gain.setValueAtTime(1, Math.max(time, end - 0.005));
      fade.gain.linearRampToValueAtTime(0, end);
      source.stop(end);
    },
  };
}

/** 録った音（モノラル）を AudioBuffer にする。 */
export function toAudioBuffer(ctx: BaseAudioContext, audio: RecordedAudio): AudioBuffer {
  const buffer = ctx.createBuffer(1, audio.samples.length, audio.sampleRate);
  buffer.copyToChannel(audio.samples, 0);
  return buffer;
}

/** 録音前のカウントのクリック音。 */
export function playClick(ctx: BaseAudioContext, out: AudioNode, time: number, accent: boolean): Voice {
  const osc = ctx.createOscillator();
  osc.frequency.value = accent ? 1600 : 1100;
  decay(connect(ctx, osc, out).gain, 0.5, time, 0.05);
  osc.start(time);
  osc.stop(time + 0.06);
  return [osc];
}

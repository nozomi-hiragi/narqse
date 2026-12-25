import type { DrumSound, Pitch } from "../core/song";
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

const ATTACK_SEC = 0.012;
const PEAK = 0.35;
const RELEASE_SEC = 0.06;

/** メロディの音色。鳴らし方（音量の包絡）は呼び出し側で決める。 */
function melodyTone(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch) {
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = PITCH_FREQUENCIES[pitch];
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2500;
  return { osc, gain: connect(ctx, osc, out, filter).gain };
}

/** 離すまで鳴り続ける音。戻り値を呼ぶと止まる。 */
export function holdNote(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch): () => void {
  const { osc, gain } = melodyTone(ctx, out, pitch);
  gain.setTargetAtTime(PEAK, ctx.currentTime, ATTACK_SEC / 3);
  osc.start();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const now = ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0, now, RELEASE_SEC / 3);
    osc.stop(now + RELEASE_SEC * 3);
  };
}

export function playNote(
  ctx: BaseAudioContext,
  out: AudioNode,
  pitch: Pitch,
  time: number,
  seconds: number,
): Voice {
  const { osc, gain } = melodyTone(ctx, out, pitch);

  // クリックノイズが出ないように、0から立ち上げて0まで下げる。
  const release = Math.min(RELEASE_SEC, seconds / 2);
  gain.setValueAtTime(0, time);
  gain.linearRampToValueAtTime(PEAK, time + ATTACK_SEC);
  gain.linearRampToValueAtTime(0.25, time + seconds - release);
  gain.linearRampToValueAtTime(0, time + seconds);

  osc.start(time);
  osc.stop(time + seconds + 0.01);
  return [osc];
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

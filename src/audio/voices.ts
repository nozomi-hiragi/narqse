import { chordLaneNotes } from "../core/chordLane";
import { drumHits } from "../core/drumRows";
import { allPatterns } from "../core/patterns";
import type { DrumKit, DrumSound, MelodySound, Pitch, Song } from "../core/song";
import type { Bend } from "./bend";
import { DRUM_MAX_SEC, drumSeconds, renderDrum, SAMPLE_RATE } from "./drumKits";
import { renderPlucked, type PluckedSound } from "./plucked";
import { PITCH_FREQUENCIES } from "./timing";
import type { RecordedAudio } from "../storage/recordings";

export { DRUM_MAX_SEC, drumSeconds };

/** 鳴らし始めた音源を返す。呼び出し側は停止のためにこれを持っておく。 */
export type Voice = AudioScheduledSourceNode[];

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

const buffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/** JSで作った波形は、ctxごとに1回だけ作って使い回す。 */
function cachedBuffer(ctx: BaseAudioContext, key: string, render: () => Float32Array<ArrayBuffer>): AudioBuffer {
  let cache = buffers.get(ctx);
  if (!cache) buffers.set(ctx, (cache = new Map()));
  let buffer = cache.get(key);
  if (!buffer) {
    const samples = render();
    buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    cache.set(key, buffer);
  }
  return buffer;
}

const drumBuffer = (ctx: BaseAudioContext, kit: DrumKit, sound: DrumSound) =>
  cachedBuffer(ctx, `${kit}:${sound}`, () => renderDrum(kit, sound));

const pluckedBuffer = (ctx: BaseAudioContext, sound: PluckedSound, pitch: Pitch) =>
  cachedBuffer(ctx, `${sound}:${pitch}`, () => renderPlucked(sound, PITCH_FREQUENCIES[pitch]));

function startDrum(ctx: BaseAudioContext, out: AudioNode, sound: DrumSound, time: number, kit: DrumKit) {
  const source = ctx.createBufferSource();
  source.buffer = drumBuffer(ctx, kit, sound);
  // 包絡は波形に入っているので、音量はそのまま通す。
  const envelope = connect(ctx, source, out);
  envelope.gain.value = 1;
  source.start(time);
  source.stop(time + drumSeconds(sound));
  return { source, gain: envelope.gain };
}

/** 開いたハイハットを止めるときの下げる時間（秒）。 */
const CHOKE_SEC = 0.015;

/**
 * ドラムを鳴らす関数を作る。ハイハットは止め合う。閉じた音か次の開いた音が鳴る時刻に、
 * それより前に鳴り始めた開いた音を止める。同じ時刻の音と、予約してある先の音は止めない。
 */
export function createDrums() {
  type Open = { source: AudioScheduledSourceNode; gain: AudioParam; time: number; stopAt: number };
  const ringing = new Set<Open>();

  function choke(now: number, time: number): void {
    for (const open of ringing) {
      if (open.stopAt <= now) ringing.delete(open);
      else if (open.time < time && time + CHOKE_SEC < open.stopAt) {
        open.stopAt = time + CHOKE_SEC;
        open.gain.setValueAtTime(1, time);
        open.gain.linearRampToValueAtTime(0, open.stopAt);
        open.source.stop(open.stopAt);
      }
    }
  }

  return (ctx: BaseAudioContext, out: AudioNode, sound: DrumSound, time: number, kit: DrumKit): Voice => {
    if (sound === "hihat" || sound === "openhat") choke(ctx.currentTime, time);
    const { source, gain } = startDrum(ctx, out, sound, time, kit);
    if (sound === "openhat") {
      const open = { source, gain, time, stopAt: time + drumSeconds(sound) };
      ringing.add(open);
      source.addEventListener("ended", () => ringing.delete(open));
    }
    return [source];
  };
}

interface Layer {
  /** 波形。数の並びは、基音から順の倍音の強さ。 */
  wave: OscillatorType | readonly number[];
  /** 鳴らす高さの倍率。 */
  ratio?: number;
  /** ずらす幅（セント）。 */
  detune?: number;
  level?: number;
}

interface Envelope {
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
}

interface Synth extends Envelope {
  /** 先頭の層は音量1のまま鳴らす。 */
  layers: readonly Layer[];
  /** ローパスの周波数。音の高さの times 倍を、min〜max に収める。 */
  cutoff: { times: number; min: number; max: number };
  /** 鳴り始めはcutoffの from 倍で、decay秒の速さで戻る。 */
  sweep?: { from: number; decay: number };
  /** 遅れて深くなるビブラート。depthはセント。 */
  vibrato?: { rate: number; depth: number; delay: number };
  /** 伸びる音が、音符の終わりに向けて下がる先の音量。 */
  fadeTo?: number;
}

type Tone = Synth | (Envelope & { plucked: PluckedSound });

/** 弾いて減衰する音色。減衰は波形に入っているので、包絡は離すところだけ効く。 */
const plucked = (sound: PluckedSound, peak: number, release: number, tail: number): Tone => ({
  plucked: sound, peak, attack: 0.002, sustain: 1, release, tail,
});

export const TONES: Record<MelodySound, Tone> = {
  soft: {
    layers: [{ wave: "triangle" }], cutoff: { times: 8, min: 2500, max: 4000 },
    peak: 0.35, attack: 0.012, sustain: 1, release: 0.06, tail: 0, fadeTo: 0.25,
  },
  piano: plucked("piano", 0.8, 0.09, 0.1),
  epiano: plucked("epiano", 0.38, 0.1, 0.12),
  organ: {
    layers: [{ wave: [1, 0.8, 0.55, 0.5, 0, 0.3, 0, 0.25] }], cutoff: { times: 12, min: 3000, max: 6000 },
    peak: 0.26, attack: 0.012, sustain: 1, release: 0.07, tail: 0,
  },
  guitar: plucked("guitar", 0.82, 0.09, 0.1),
  strings: {
    layers: [
      { wave: "sawtooth" },
      { wave: "sawtooth", detune: 8, level: 0.55 },
      { wave: "sawtooth", detune: -7, level: 0.55 },
    ],
    cutoff: { times: 6, min: 1500, max: 5000 }, vibrato: { rate: 5.2, depth: 12, delay: 0.25 },
    peak: 0.26, attack: 0.08, sustain: 1, release: 0.15, tail: 0,
  },
  lead: {
    layers: [{ wave: "sawtooth" }, { wave: "square", detune: 6, level: 0.5 }],
    cutoff: { times: 9, min: 2500, max: 8000 }, vibrato: { rate: 5.6, depth: 16, delay: 0.3 },
    peak: 0.24, attack: 0.008, sustain: 0.8, decay: 0.2, release: 0.08, tail: 0,
  },
  bell: plucked("bell", 0.55, 0.3, 0.3),
  bass: {
    layers: [{ wave: [1, 0.6, 0.35, 0.22, 0.12, 0.07], ratio: 0.5 }],
    cutoff: { times: 6, min: 600, max: 1800 }, sweep: { from: 2.5, decay: 0.08 },
    peak: 0.45, attack: 0.006, sustain: 0.35, decay: 0.35, release: 0.07, tail: 0,
  },
  synthbass: {
    layers: [{ wave: "sawtooth", ratio: 0.5 }, { wave: "sine", ratio: 0.5, level: 1.2 }],
    cutoff: { times: 4, min: 350, max: 1500 }, sweep: { from: 5, decay: 0.12 },
    peak: 0.2, attack: 0.006, sustain: 0.75, decay: 0.3, release: 0.07, tail: 0,
  },
};

/** 音符の終わりのあとに残る余韻（秒）。 */
export function noteTail(sound: MelodySound): number {
  return TONES[sound].tail;
}

/** 手で弾いた音を離してから、完全に止まるまで（秒）。 */
export function releaseTail(sound: MelodySound): number {
  return TONES[sound].release * 3;
}

const periodicWaves = new WeakMap<BaseAudioContext, Map<readonly number[], PeriodicWave>>();

function periodicWave(ctx: BaseAudioContext, harmonics: readonly number[]): PeriodicWave {
  let waves = periodicWaves.get(ctx);
  if (!waves) periodicWaves.set(ctx, (waves = new Map()));
  let wave = waves.get(harmonics);
  if (!wave) {
    // 添字0は直流なので0。サインの成分（imag）だけを使う。
    const imag = Float32Array.from([0, ...harmonics]);
    waves.set(harmonics, (wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag)));
  }
  return wave;
}

/** ローパスの周波数。高い音が削れて消えないように、基音の1.2倍より下げない。 */
export function cutoffFrequency({ times, min, max }: Synth["cutoff"], frequency: number): number {
  return Math.max(frequency * 1.2, Math.min(max, Math.max(min, frequency * times)));
}

/** 層を重ねたオシレーターの音源。start は鳴り始める時刻。 */
function synthTone(ctx: BaseAudioContext, out: AudioNode, frequency: number, tone: Synth, start: number) {
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  const cutoff = cutoffFrequency(tone.cutoff, frequency);
  if (tone.sweep) {
    filter.frequency.setValueAtTime(cutoff * tone.sweep.from, start);
    filter.frequency.setTargetAtTime(cutoff, start, tone.sweep.decay);
  } else {
    filter.frequency.value = cutoff;
  }

  const oscillators = tone.layers.map((layer) => {
    const osc = ctx.createOscillator();
    if (typeof layer.wave === "string") osc.type = layer.wave;
    else osc.setPeriodicWave(periodicWave(ctx, layer.wave));
    osc.frequency.value = frequency * (layer.ratio ?? 1);
    if (layer.detune) osc.detune.value = layer.detune;
    return osc;
  });
  // 1層目の後片付けで、フィルタと包絡も外す。どの層も同じ時刻に止まる。
  const envelope = connect(ctx, oscillators[0]!, out, filter);
  for (let i = 1; i < oscillators.length; i++) {
    const osc = oscillators[i]!;
    const level = ctx.createGain();
    level.gain.value = tone.layers[i]!.level ?? 1;
    osc.connect(level).connect(filter);
    osc.addEventListener("ended", () => {
      osc.disconnect();
      level.disconnect();
    });
  }

  const sources: AudioScheduledSourceNode[] = [...oscillators];
  if (tone.vibrato) {
    const { rate, depth, delay } = tone.vibrato;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const amount = ctx.createGain();
    amount.gain.value = 0;
    amount.gain.setValueAtTime(0, start + delay);
    amount.gain.linearRampToValueAtTime(depth, start + delay + 0.3);
    lfo.connect(amount);
    for (const osc of oscillators) amount.connect(osc.detune);
    lfo.addEventListener("ended", () => {
      lfo.disconnect();
      amount.disconnect();
    });
    sources.push(lfo);
  }
  /** 高さを bend に合わせる。一緒に鳴らす音源が増えたら返す。 */
  const attach = (bend: Bend): AudioScheduledSourceNode[] => {
    // 一番低く鳴る層を、音の高さとみなす
    bend.attachSynth(oscillators, filter, frequency * Math.min(...tone.layers.map((layer) => layer.ratio ?? 1)));
    return [];
  };
  return { sources, attach, gain: envelope.gain };
}

/** メロディの音源。鳴らし方（音量の包絡）は呼び出し側で決める。 */
function melodyTone(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch, sound: MelodySound, start: number) {
  const tone = TONES[sound];
  const frequency = PITCH_FREQUENCIES[pitch];
  if (!("plucked" in tone)) return { tone, ...synthTone(ctx, out, frequency, tone, start) };
  const source = ctx.createBufferSource();
  source.buffer = pluckedBuffer(ctx, tone.plucked, pitch);
  const envelope = connect(ctx, source, out);
  const attach = (bend: Bend): AudioScheduledSourceNode[] => bend.attachBuffer(source, envelope, frequency);
  return { tone, sources: [source] as AudioScheduledSourceNode[], attach, gain: envelope.gain };
}

/**
 * 曲で使う波形を先に作っておく。鳴らす直前に作ると、遅いスマホでは最初の和音が遅れるため。
 * 2回目からは作ってあるので、すぐ終わる。
 */
export function prepareSounds(ctx: BaseAudioContext, song: Song): void {
  const tone = TONES[song.melodySound];
  for (const pattern of allPatterns(song)) {
    for (const { sound, kit } of drumHits(song, pattern)) drumBuffer(ctx, kit, sound);
    if ("plucked" in tone) for (const { pitch } of [...pattern.melody, ...chordLaneNotes(pattern)]) pluckedBuffer(ctx, tone.plucked, pitch);
  }
}

/** 1音・1打の波形を先に作る。スマホで鳴らすとき、曲がなくても準備できるようにする。 */
export function prepareNote(ctx: BaseAudioContext, sound: MelodySound, pitch: Pitch): void {
  const tone = TONES[sound];
  if ("plucked" in tone) pluckedBuffer(ctx, tone.plucked, pitch);
}

export function prepareDrum(ctx: BaseAudioContext, kit: DrumKit, sound: DrumSound): void {
  drumBuffer(ctx, kit, sound);
}

/** 離すまで鳴り続ける音（ピアノ風やベルは自然に小さくなる）。bend を渡すと、高さがそれに合わせてずれる。戻り値を呼ぶと止まる。 */
export function holdNote(ctx: BaseAudioContext, out: AudioNode, pitch: Pitch, sound: MelodySound, bend?: Bend): () => void {
  const start = ctx.currentTime;
  const { tone, sources, attach, gain } = melodyTone(ctx, out, pitch, sound, start);
  if (bend) sources.push(...attach(bend));
  gain.setTargetAtTime(tone.peak, start, tone.attack / 3);
  if (tone.decay) gain.setTargetAtTime(tone.peak * tone.sustain, start + tone.attack * 2, tone.decay);
  for (const source of sources) source.start();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const now = ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0, now, tone.release / 3);
    for (const source of sources) source.stop(now + releaseTail(sound));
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
  const { tone, sources, gain } = melodyTone(ctx, out, pitch, sound, time);

  // クリックノイズが出ないように、0から立ち上げて0まで下げる。
  const releaseStart = tone.tail ? time + seconds : time + seconds - Math.min(tone.release, seconds / 2);
  const end = tone.tail ? releaseStart + tone.tail : time + seconds;
  // 短い音符では、立ち上がりを縮めて下げ始めに間に合わせる。
  const attackEnd = Math.min(time + tone.attack, releaseStart);
  const floor = tone.peak * tone.sustain;
  gain.setValueAtTime(0, time);
  gain.linearRampToValueAtTime(tone.peak, attackEnd);
  if (tone.decay) {
    gain.setTargetAtTime(floor, attackEnd, tone.decay);
    // 下げ始める時点の音量を計算して固定する。そうしないと音が飛ぶ。
    const level = floor + (tone.peak - floor) * Math.exp(-(releaseStart - attackEnd) / tone.decay);
    gain.setValueAtTime(level, releaseStart);
  } else {
    // 伸びる音色のうち、やわらかい音だけは少しずつ下げる。
    gain.linearRampToValueAtTime(("fadeTo" in tone && tone.fadeTo) || floor, releaseStart);
  }
  gain.linearRampToValueAtTime(0, end);

  for (const source of sources) {
    source.start(time);
    source.stop(end + 0.01);
  }
  return sources;
}

/** 録音の offset 秒の所からを、time に鳴らす。endAt（次の周の頭）で切れる。 */
export function playRecording(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, time: number, offset = 0) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const fade = ctx.createGain();
  source.connect(fade).connect(out);
  source.addEventListener("ended", () => {
    source.disconnect();
    fade.disconnect();
  });
  source.start(time, offset);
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

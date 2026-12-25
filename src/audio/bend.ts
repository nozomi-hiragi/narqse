import { MAX_BEND } from "../core/types";
import { curve } from "./curves";
import { LEVEL_COUNT, LEVEL_RATES, levelWeight, renderLevels } from "./levels";

/** 高さの変化をならす速さ（秒）。指の動きには遅れず、段差の雑音は出ない長さ。 */
const GLIDE_SEC = 0.012;
const VIBRATO_HZ = 5.5;
/** ずらした音は、この高さ（Hz）で止める。小さなスピーカーでも聞こえる範囲に収める。 */
const LOWEST_HZ = 30;
const HIGHEST_HZ = 10000;

/** 変化を始めるまでの余裕（秒）。すでに計算が済んだ時刻を渡すと、Firefoxでは値が飛んで雑音になる。 */
const AHEAD_SEC = 0.01;

/** 値を滑らかに動かす。動かしている途中で、次の値を渡してもよい。 */
export function glide(ctx: BaseAudioContext, param: AudioParam, value: number, seconds: number): void {
  param.setTargetAtTime(value, ctx.currentTime + AHEAD_SEC, seconds);
}

export interface Bend {
  /** 上下のずれ（半音）と、ビブラートの深さ（半音）。つないだ音がすべて、滑らかに移る。 */
  set(semitones: number, vibrato: number): void;
  /** 使い始めと使い終わり。使っている間に始まった音は、高くずらしても濁らないように鳴らす。 */
  setActive(active: boolean): void;
  /** オシレーターの音を合わせる。高くした分は、フィルタも一緒に開く。 */
  attachSynth(oscillators: readonly OscillatorNode[], filter: BiquadFilterNode, frequency: number): void;
  /** 波形の音を合わせる。source は out につないであるもの。一緒に鳴らして止める音源を返す。 */
  attachBuffer(source: AudioBufferSourceNode, out: AudioNode, frequency: number): AudioBufferSourceNode[];
}

const levels = new WeakMap<AudioBuffer, AudioBuffer[]>();

function levelBuffers(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBuffer[] {
  let list = levels.get(buffer);
  if (!list) {
    list = renderLevels(buffer.getChannelData(0)).map((samples, i) => {
      const level = ctx.createBuffer(1, samples.length, buffer.sampleRate * LEVEL_RATES[i]!);
      level.copyToChannel(samples, 0);
      return level;
    });
    levels.set(buffer, list);
  }
  return list;
}

/**
 * 手で弾いた音の高さを、まとめてずらす部品。
 * もとになる信号は -1〜1 で MAX_BEND 半音を表す。音ごとの曲線で、止める高さや速さの倍率に直す。
 */
export function createBend(ctx: BaseAudioContext): Bend {
  const position = ctx.createConstantSource();
  position.offset.value = 0;
  position.start();
  const signal = ctx.createGain();
  position.connect(signal);
  let vibratoDepth: AudioParam | undefined;
  let active = false;

  /** 揺れは使うときに初めて作る。 */
  const vibratoParam = () => {
    if (!vibratoDepth) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = VIBRATO_HZ;
      const depth = ctx.createGain();
      depth.gain.value = 0;
      lfo.connect(depth).connect(signal);
      lfo.start();
      vibratoDepth = depth.gain;
    }
    return vibratoDepth;
  };

  /** 今のずれ（オクターブ）から決まる値を params に足す。until が鳴り終わったら外す。shape(0) は0にする。 */
  function drive(params: readonly AudioParam[], until: AudioScheduledSourceNode, frequency: number, shape: (octaves: number) => number): void {
    const lowest = Math.min(0, Math.log2(LOWEST_HZ / frequency));
    const highest = Math.max(0, Math.log2(HIGHEST_HZ / frequency));
    const shaper = ctx.createWaveShaper();
    shaper.curve = curve((x) => shape(Math.min(highest, Math.max(lowest, (x * MAX_BEND) / 12))), 1025);
    signal.connect(shaper);
    for (const param of params) shaper.connect(param);
    until.addEventListener("ended", () => {
      signal.disconnect(shaper);
      shaper.disconnect();
    });
  }

  return {
    set(semitones, vibrato) {
      glide(ctx, position.offset, semitones / MAX_BEND, GLIDE_SEC);
      if (vibrato > 0 || vibratoDepth) glide(ctx, vibratoParam(), vibrato / MAX_BEND, GLIDE_SEC);
    },
    setActive(next) {
      active = next;
    },
    attachSynth(oscillators, filter, frequency) {
      const until = oscillators[0]!;
      drive(oscillators.map((osc) => osc.detune), until, frequency, (octaves) => octaves * 1200);
      drive([filter.detune], until, frequency, (octaves) => Math.max(0, octaves) * 1200);
    },
    attachBuffer(source, out, frequency) {
      const sources = [source];
      if (active) {
        source.disconnect();
        const buffers = [source.buffer!, ...levelBuffers(ctx, source.buffer!)];
        for (let level = 0; level <= LEVEL_COUNT; level++) {
          const each = level === 0 ? source : ctx.createBufferSource();
          if (level > 0) {
            each.buffer = buffers[level]!;
            sources.push(each);
          }
          const amount = ctx.createGain();
          const rest = level === 0 ? 1 : 0;
          amount.gain.value = rest;
          each.connect(amount).connect(out);
          drive([amount.gain], each, frequency, (octaves) => levelWeight(level, octaves) - rest);
          each.addEventListener("ended", () => {
            each.disconnect();
            amount.disconnect();
          });
        }
      }
      // どの段も同じ速さで回して、位置をそろえる
      drive(sources.map((each) => each.playbackRate), source, frequency, (octaves) => 2 ** octaves - 1);
      return sources.slice(1);
    },
  };
}

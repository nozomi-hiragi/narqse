import { isAudible, MIX_TRACKS, type MixTrack } from "../core/mixer";
import type { Song } from "../core/song";
import { stepSeconds } from "./timing";

export interface Mixer {
  master: GainNode;
  drums: GainNode;
  melody: GainNode;
  recording: GainNode;
  /** 曲の音量とミキサーの設定を反映する。time を渡すと、雑音が出ないように少しずつ変える。 */
  update(song: Song, time?: number): void;
}

/** やまびこの間隔（ステップ数）。付点8分音符。 */
const DELAY_STEPS = 3;
/** やまびこがくり返すたびに小さくなる割合。 */
const DELAY_FEEDBACK = 0.35;
/** 響きの長さ。この間に60dB小さくなる。 */
const REVERB_SEC = 2;
/** つまみが100のときに、エフェクトへ送る量。 */
const SEND_MAX = 0.8;
const SMOOTH_SEC = 0.02;

/** 響きのもとになるインパルス応答。同じ種から作るので、再生と書き出しで同じ響きになる。 */
function impulseResponse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * REVERB_SEC);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 1;
  // mulberry32
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * 10 ** ((-3 * i) / length);
  }
  return buffer;
}

/** 曲の終わりのあと、響きとやまびこが消えるまでに足す長さ（秒）。どちらも使わなければ0。 */
export function effectTailSec(song: Song): number {
  const used = (effect: "reverb" | "delay") =>
    MIX_TRACKS.some((track) => isAudible(song.mixer, track) && song.mixer[track][effect] > 0);
  // 最初のやまびこから、さらに60dB小さくなるまでの回数
  const echoes = 1 + Math.ceil(Math.log(0.001) / Math.log(DELAY_FEEDBACK));
  return Math.max(
    used("reverb") ? REVERB_SEC : 0,
    used("delay") ? echoes * DELAY_STEPS * stepSeconds(song.tempo) : 0,
  );
}

/**
 * 各トラックのGain（音量）→ ミュートとソロ → 左右 → masterのGain → DynamicsCompressor → 出力。
 * 左右のあとから、みんなで使う響きとやまびこにも送る。
 * 再生と書き出しで音が変わらないように、両方がこれを使う。
 */
export function createMixer(ctx: BaseAudioContext, song: Song): Mixer {
  const compressor = ctx.createDynamicsCompressor();
  compressor.connect(ctx.destination);
  const gain = (value: number, out: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(out);
    return node;
  };
  const master = gain(0, compressor);

  const reverb = ctx.createConvolver();
  reverb.buffer = impulseResponse(ctx);
  reverb.connect(master);
  // 一番遅いテンポでも間隔が収まる長さにする
  const delay = ctx.createDelay(2);
  delay.connect(master);
  delay.connect(gain(DELAY_FEEDBACK, delay));

  const track = () => {
    // 左右の中央で -3dB になる分を、後ろの √2 倍で戻す。中央なら、左右を通さないのと同じ音になる。
    const output = gain(Math.SQRT2, master);
    const panner = ctx.createStereoPanner();
    panner.connect(output);
    const gate = gain(0, panner);
    gate.channelCount = 1;
    gate.channelCountMode = "explicit";
    const reverbSend = gain(0, reverb);
    const delaySend = gain(0, delay);
    output.connect(reverbSend);
    output.connect(delaySend);
    return { input: gain(0, gate), gate, panner, reverbSend, delaySend };
  };
  const tracks: Record<MixTrack, ReturnType<typeof track>> = {
    drums: track(),
    melody: track(),
    recording: track(),
  };

  function update(next: Song, time?: number): void {
    const set = (param: AudioParam, value: number) => {
      if (time === undefined) param.value = value;
      else param.setTargetAtTime(value, time, SMOOTH_SEC);
    };
    set(master.gain, next.volumes.master / 100);
    set(delay.delayTime, DELAY_STEPS * stepSeconds(next.tempo));
    for (const name of MIX_TRACKS) {
      const { input, gate, panner, reverbSend, delaySend } = tracks[name];
      const mix = next.mixer[name];
      set(input.gain, next.volumes[name] / 100);
      set(gate.gain, isAudible(next.mixer, name) ? 1 : 0);
      set(panner.pan, mix.pan / 100);
      set(reverbSend.gain, (mix.reverb / 100) * SEND_MAX);
      set(delaySend.gain, (mix.delay / 100) * SEND_MAX);
    }
  }
  update(song);

  return {
    master,
    drums: tracks.drums.input,
    melody: tracks.melody.input,
    recording: tracks.recording.input,
    update,
  };
}

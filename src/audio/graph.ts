import type { Space } from "../core/effects";
import { isAudible, MIX_TRACKS, type MixTrack } from "../core/mixer";
import type { Song } from "../core/song";
import { createCompressor } from "./compressor";
import { driveCurve, LIMIT_RANGE, limitCurve } from "./curves";
import { impulseResponse, reverbSec } from "./reverb";
import { stepSeconds } from "./timing";

export interface Mixer {
  master: GainNode;
  drums: GainNode;
  chords: GainNode;
  bass: GainNode;
  melody: GainNode;
  recording: GainNode;
  /** 列の音量とミュートに従って、響きへ直接送る口。 */
  reverbFor: Record<MixTrack, GainNode>;
  /** 曲の音量とミキサーの設定を反映する。time を渡すと、雑音が出ないように少しずつ変える。 */
  update(song: Song, time?: number): void;
}

/** やまびこの間隔（ステップ数）。付点8分音符。 */
const DELAY_STEPS = 3;
/** やまびこがくり返すたびに小さくなる割合。 */
const DELAY_FEEDBACK = 0.35;
/** つまみが100のときに、エフェクトへ送る量。 */
const SEND_MAX = 0.8;
const SMOOTH_SEC = 0.02;

/** 迫力の曲線。列ごとに、入ってくる音の大きさに合わせる。 */
const DRIVE: Record<MixTrack, { amount: number; level: number }> = {
  drums: { amount: 4, level: 0.6 },
  chords: { amount: 5, level: 0.33 },
  bass: { amount: 5, level: 0.33 },
  melody: { amount: 5, level: 0.33 },
  recording: { amount: 5, level: 0.33 },
};
/** 広がりに使う、左右へ逆向きに足す音の遅れと大きさ。モノラルで聞くと打ち消し合って、元の音に戻る。 */
const WIDTH_DELAY_SEC = 0.013;
const WIDTH_MAX = 0.45;
/** これより低い音は真ん中に残す。低音が左右に散ると、ぼやけるため。 */
const WIDTH_LOW_HZ = 250;

/** つまみ（-100〜100）を音量の差（dB）にする。 */
const shelfDb = (value: number, down: number, up: number) => (value / 100) * (value < 0 ? down : up);

/** 曲の終わりのあと、響きとやまびこが消えるまでに足す長さ（秒）。どちらも使わなければ0。 */
export function effectTailSec(song: Song): number {
  const used = (effect: "reverb" | "delay") =>
    MIX_TRACKS.some((track) => isAudible(song.mixer, track) && song.mixer[track][effect] > 0);
  // 最初のやまびこから、さらに60dB小さくなるまでの回数
  const echoes = 1 + Math.ceil(Math.log(0.001) / Math.log(DELAY_FEEDBACK));
  return Math.max(
    used("reverb") ? reverbSec(song.effects.space) : 0,
    used("delay") ? echoes * DELAY_STEPS * stepSeconds(song.tempo) : 0,
  );
}

/**
 * 各トラックの音の加工（迫力 → 低音と明るさ）→ 音量 → ミュートとソロ → 左右と広がり → 全体の音量
 * → まとめ役（大きい所を下げてそろえる）→ 音割れ防止 → 出力。
 * 左右のあとから、みんなで使う響きとやまびこにも送る。
 * 再生と書き出しで音が変わらないように、両方がこれを使う。
 */
export function createMixer(ctx: BaseAudioContext, song: Song): Mixer {
  const gain = (value: number, out: AudioNode) => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(out);
    return node;
  };
  const filter = (type: BiquadFilterType, frequency: number, out: AudioNode) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(out);
    return node;
  };
  const shaper = (curve: Float32Array<ArrayBuffer>, out: AudioNode) => {
    const node = ctx.createWaveShaper();
    node.curve = curve;
    node.connect(out);
    return node;
  };

  // まとめ役は立ち上がりの鋭い音を通してしまうので、最後の曲線で必ず上限に収める
  const limiter = gain(1 / LIMIT_RANGE, shaper(limitCurve(), ctx.destination));
  const master = gain(0, createCompressor(ctx, limiter));

  // 場所を変えたときに雑音が出ないように、場所ごとに響きを作り、送る先を切り替える
  const reverb = ctx.createGain();
  const spaces = new Map<Space, GainNode>();
  const spaceInput = (space: Space) => {
    let input = spaces.get(space);
    if (!input) {
      const convolver = ctx.createConvolver();
      const [left, right] = impulseResponse(space, ctx.sampleRate);
      const buffer = ctx.createBuffer(2, left!.length, ctx.sampleRate);
      buffer.copyToChannel(left!, 0);
      buffer.copyToChannel(right!, 1);
      convolver.buffer = buffer;
      convolver.connect(master);
      input = gain(0, convolver);
      reverb.connect(input);
      spaces.set(space, input);
    }
    return input;
  };

  // 一番遅いテンポでも間隔が収まる長さにする
  const delay = ctx.createDelay(2);
  delay.connect(master);
  delay.connect(gain(DELAY_FEEDBACK, delay));

  const track = (name: MixTrack) => {
    // 左右の中央で -3dB になる分を、後ろの √2 倍で戻す。中央なら、左右を通さないのと同じ音になる。
    const output = gain(Math.SQRT2, master);
    const panner = ctx.createStereoPanner();
    panner.connect(output);
    const gate = gain(0, panner);

    // 広がり: 少し遅らせた音を、左には足し、右からは引く
    const sides = ctx.createChannelMerger(2);
    sides.connect(output);
    const width = ctx.createGain();
    width.gain.value = 0;
    width.connect(sides, 0, 0);
    const inverted = ctx.createGain();
    inverted.gain.value = -1;
    width.connect(inverted);
    inverted.connect(sides, 0, 1);
    const late = ctx.createDelay(0.1);
    late.delayTime.value = WIDTH_DELAY_SEC;
    late.connect(width);
    gate.connect(filter("highpass", WIDTH_LOW_HZ, late));

    const volume = gain(0, gate);
    // 高い方は2段にして、こもる側でもはっきり変わるようにする。0ならどれも素通しになる。
    const high = filter("highshelf", 5000, volume);
    const middle = filter("highshelf", 2000, high);
    const low = filter("lowshelf", 200, middle);
    const dry = gain(1, low);
    const wet = gain(0, low);
    const drive = shaper(driveCurve(DRIVE[name].amount, DRIVE[name].level), wet);
    const input = ctx.createGain();
    input.channelCount = 1;
    input.channelCountMode = "explicit";
    input.connect(dry);
    input.connect(drive);

    const reverbSend = gain(0, reverb);
    const directReverb = gain(0, reverb);
    const delaySend = gain(0, delay);
    output.connect(reverbSend);
    output.connect(delaySend);
    return { input, dry, wet, low, middle, high, volume, gate, panner, width, reverbSend, directReverb, delaySend };
  };
  const tracks: Record<MixTrack, ReturnType<typeof track>> = {
    drums: track("drums"),
    chords: track("chords"),
    bass: track("bass"),
    melody: track("melody"),
    recording: track("recording"),
  };

  function update(next: Song, time?: number): void {
    const set = (param: AudioParam, value: number) => {
      if (time === undefined) param.value = value;
      else param.setTargetAtTime(value, time, SMOOTH_SEC);
    };
    set(master.gain, next.volumes.master / 100);
    set(delay.delayTime, DELAY_STEPS * stepSeconds(next.tempo));
    spaceInput(next.effects.space);
    for (const [space, input] of spaces) set(input.gain, space === next.effects.space ? 1 : 0);
    for (const name of MIX_TRACKS) {
      const nodes = tracks[name];
      const mix = next.mixer[name];
      const { tone, low, drive, width } = next.effects[name];
      set(nodes.dry.gain, 1 - drive / 100);
      set(nodes.wet.gain, drive / 100);
      set(nodes.low.gain, shelfDb(low, 14, 7));
      set(nodes.middle.gain, shelfDb(tone, 14, 5));
      set(nodes.high.gain, shelfDb(tone, 14, 5));
      set(nodes.width.gain, (width / 100) * WIDTH_MAX * Math.SQRT1_2);
      set(nodes.volume.gain, next.volumes[name] / 100);
      set(nodes.gate.gain, isAudible(next.mixer, name) ? 1 : 0);
      set(nodes.panner.pan, mix.pan / 100);
      set(nodes.reverbSend.gain, (mix.reverb / 100) * SEND_MAX);
      set(nodes.directReverb.gain, isAudible(next.mixer, name) ? (next.volumes[name] / 100) * SEND_MAX : 0);
      set(nodes.delaySend.gain, (mix.delay / 100) * SEND_MAX);
    }
  }
  update(song);

  return {
    master,
    drums: tracks.drums.input,
    chords: tracks.chords.input,
    bass: tracks.bass.input,
    melody: tracks.melody.input,
    recording: tracks.recording.input,
    reverbFor: {
      drums: tracks.drums.directReverb,
      chords: tracks.chords.directReverb,
      bass: tracks.bass.directReverb,
      melody: tracks.melody.directReverb,
      recording: tracks.recording.directReverb,
    },
    update,
  };
}

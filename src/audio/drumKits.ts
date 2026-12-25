import { DRUM_KITS, DRUM_SOUNDS, type DrumKit, type DrumSound } from "../core/song";
import { seededRandom } from "./random";

export const SAMPLE_RATE = 44100;
/** 一番長い音（エレクトロのキック）の秒数。 */
export const DRUM_MAX_SEC = 0.85;

type Samples = Float32Array<ArrayBuffer>;

const samplesOf = (seconds: number): Samples => new Float32Array(Math.floor(seconds * SAMPLE_RATE));

/** RBJの式の2次フィルタ。Web Audioを使わずに帯域を分ける。中身を書き換えて返す。 */
export function biquad(data: Samples, type: "lowpass" | "highpass" | "bandpass", frequency: number, q = 0.707): Samples {
  const w = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const b0 = type === "lowpass" ? (1 - cos) / 2 : type === "highpass" ? (1 + cos) / 2 : alpha;
  const b1 = type === "lowpass" ? 1 - cos : type === "highpass" ? -1 - cos : 0;
  const b2 = type === "bandpass" ? -alpha : b0;
  const a0 = 1 + alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i]!;
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    data[i] = y;
  }
  return data;
}

/** start秒から tau秒で小さくなる雑音を足す。 */
function burst(out: Samples, random: () => number, start: number, tau: number, level: number): Samples {
  for (let i = Math.floor(start * SAMPLE_RATE); i < out.length; i++) {
    out[i]! += level * Math.exp(-(i / SAMPLE_RATE - start) / tau) * (random() * 2 - 1);
  }
  return out;
}

function mix(out: Samples, part: Samples, level = 1): void {
  for (let i = 0; i < out.length; i++) out[i]! += level * part[i]!;
}

interface Kick {
  seconds: number;
  /** 落ちきった高さ（Hz）。 */
  base: number;
  /** 速い落下と遅い落下の、上乗せする高さ（Hz）。 */
  fast: number;
  slow: number;
  slowTau: number;
  tau: number;
  click: number;
  /** tanhの強さ。倍音を足して、小さなスピーカーでも聞こえるようにする。 */
  drive: number;
}

const KICKS: Record<DrumKit, Kick> = {
  standard: { seconds: 0.45, base: 52, fast: 150, slow: 85, slowTau: 0.05, tau: 0.095, click: 0.35, drive: 2 },
  electro: { seconds: DRUM_MAX_SEC, base: 46, fast: 160, slow: 70, slowTau: 0.06, tau: 0.22, click: 0.2, drive: 1.5 },
  live: { seconds: 0.3, base: 62, fast: 110, slow: 65, slowTau: 0.03, tau: 0.075, click: 0.45, drive: 1.4 },
  retro: { seconds: 0.35, base: 55, fast: 150, slow: 80, slowTau: 0.035, tau: 0.09, click: 0.25, drive: 2.4 },
};

function kick(k: Kick, random: () => number): Samples {
  const out = samplesOf(k.seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    phase += (2 * Math.PI * (k.base + k.fast * Math.exp(-t / 0.008) + k.slow * Math.exp(-t / k.slowTau))) / SAMPLE_RATE;
    // 2倍音は短く鳴らして、胴の輪郭だけ出す。
    const body = Math.sin(phase) * Math.exp(-t / k.tau) + 0.2 * Math.sin(2 * phase) * Math.exp(-t / (k.tau / 2));
    out[i] = Math.tanh(k.drive * body);
  }
  mix(out, biquad(burst(samplesOf(k.seconds), random, 0, 0.002, 1), "lowpass", 5000), k.click);
  return out;
}

interface Snare {
  seconds: number;
  body: number;
  bodyTau: number;
  noiseTau: number;
  noise: number;
  /** ノイズの帯域。 */
  low: number;
  high: number;
  /** 部屋鳴りの音量。 */
  room: number;
}

const SNARES: Record<DrumKit, Snare> = {
  standard: { seconds: 0.25, body: 0.45, bodyTau: 0.045, noiseTau: 0.055, noise: 1.3, low: 1500, high: 11000, room: 0 },
  electro: { seconds: 0.3, body: 0.4, bodyTau: 0.035, noiseTau: 0.08, noise: 1.3, low: 2500, high: 14000, room: 0 },
  live: { seconds: 0.4, body: 0.55, bodyTau: 0.06, noiseTau: 0.065, noise: 1.1, low: 1200, high: 9000, room: 0.12 },
  retro: { seconds: 0.2, body: 0.45, bodyTau: 0.035, noiseTau: 0.045, noise: 1.3, low: 1000, high: 6000, room: 0 },
};

function snare(s: Snare, random: () => number): Samples {
  const out = samplesOf(s.seconds);
  let low = 0;
  let high = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    // 打った直後だけ少し高くする。
    const bend = 1 + 0.25 * Math.exp(-t / 0.01);
    low += (2 * Math.PI * 182 * bend) / SAMPLE_RATE;
    high += (2 * Math.PI * 331 * bend) / SAMPLE_RATE;
    out[i] = s.body * (Math.sin(low) * Math.exp(-t / s.bodyTau) + 0.6 * Math.sin(high) * Math.exp(-t / (s.bodyTau * 0.7)));
  }
  const wires = biquad(burst(samplesOf(s.seconds), random, 0, s.noiseTau, 1), "highpass", s.low);
  mix(out, biquad(wires, "lowpass", s.high), s.noise);
  if (s.room) mix(out, biquad(burst(samplesOf(s.seconds), random, 0.018, 0.12, 1), "bandpass", 900, 0.6), s.room);
  return out;
}

/** 808の金属音に使われる、整数比にならない6つの高さ。 */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];

interface Hihat {
  seconds: number;
  tau: number;
  /** METALの高さの倍率。 */
  scale: number;
  cutoff: number;
  noise: number;
}

const HIHATS: Record<DrumKit, Hihat> = {
  standard: { seconds: 0.09, tau: 0.018, scale: 1.3, cutoff: 7000, noise: 0.8 },
  electro: { seconds: 0.14, tau: 0.03, scale: 1.55, cutoff: 8000, noise: 0.35 },
  live: { seconds: 0.12, tau: 0.024, scale: 1.15, cutoff: 6000, noise: 1.3 },
  retro: { seconds: 0.08, tau: 0.016, scale: 1, cutoff: 5000, noise: 0.9 },
};

function hihat(h: Hihat, random: () => number): Samples {
  const metal = samplesOf(h.seconds);
  // 矩形波をそのまま作ると折り返すので、残したい帯域の奇数倍音だけをサインで足す。
  for (const base of METAL) {
    const fundamental = base * h.scale;
    for (let n = 1; n * fundamental < 17000; n += 2) {
      if (n * fundamental < h.cutoff * 0.7) continue;
      const w = (2 * Math.PI * n * fundamental) / SAMPLE_RATE;
      const turn = 2 * Math.cos(w);
      let current = 0;
      let previous = -Math.sin(w);
      for (let i = 0; i < metal.length; i++) {
        metal[i]! += current / n;
        const next = turn * current - previous;
        previous = current;
        current = next;
      }
    }
  }
  for (let i = 0; i < metal.length; i++) metal[i]! *= 2 * Math.exp(-i / SAMPLE_RATE / h.tau);
  mix(metal, burst(samplesOf(h.seconds), random, 0, h.tau, h.noise));
  return biquad(biquad(metal, "highpass", h.cutoff), "highpass", h.cutoff);
}

interface Clap {
  seconds: number;
  /** 破裂を始める時刻（秒）。 */
  starts: number[];
  tail: number;
  frequency: number;
  room: number;
}

const CLAPS: Record<DrumKit, Clap> = {
  standard: { seconds: 0.25, starts: [0, 0.011, 0.023, 0.035], tail: 0.05, frequency: 1300, room: 0 },
  electro: { seconds: 0.35, starts: [0, 0.01, 0.02, 0.03], tail: 0.085, frequency: 1500, room: 0 },
  live: { seconds: 0.35, starts: [0, 0.014, 0.029], tail: 0.055, frequency: 1150, room: 0.2 },
  retro: { seconds: 0.2, starts: [0, 0.012, 0.025], tail: 0.04, frequency: 1200, room: 0 },
};

function clap(c: Clap, random: () => number): Samples {
  const out = samplesOf(c.seconds);
  c.starts.forEach((start, index) => {
    // 最後の1回だけ長く残して、余韻にする。
    const last = index === c.starts.length - 1;
    const end = last ? c.seconds : c.starts[index + 1]!;
    burst(out.subarray(0, Math.floor(end * SAMPLE_RATE)), random, start, last ? c.tail : 0.004, last ? 0.8 : 1);
  });
  biquad(out, "bandpass", c.frequency, 1.1);
  if (c.room) mix(out, biquad(burst(samplesOf(c.seconds), random, 0.04, 0.09, 1), "bandpass", 1800, 0.7), c.room);
  return out;
}

const PEAKS: Record<DrumSound, number> = { kick: 0.7, snare: 0.8, hihat: 0.36, clap: 0.6 };

/** 粗い標本化と12bitで、古い機械の音にする。 */
function crush(data: Samples): void {
  let held = 0;
  for (let i = 0; i < data.length; i++) {
    if (i % 3 === 0) held = Math.round(data[i]! * 2048) / 2048;
    data[i] = held;
  }
}

/** ドラム1打の波形（モノラル、SAMPLE_RATE固定）。同じ引数なら毎回同じになる。 */
export function renderDrum(kit: DrumKit, sound: DrumSound): Samples {
  const random = seededRandom(1 + DRUM_KITS.indexOf(kit) * DRUM_SOUNDS.length + DRUM_SOUNDS.indexOf(sound));
  const out =
    sound === "kick" ? kick(KICKS[kit], random)
    : sound === "snare" ? snare(SNARES[kit], random)
    : sound === "hihat" ? hihat(HIHATS[kit], random)
    : clap(CLAPS[kit], random);
  if (kit === "retro") biquad(out, "lowpass", sound === "hihat" ? 9000 : 6500);

  // 頭と末尾を0につないで、プチッと鳴らさない。
  const rise = Math.floor(0.0005 * SAMPLE_RATE);
  const fall = Math.floor(out.length / 8);
  for (let i = 0; i < rise; i++) out[i]! *= i / rise;
  for (let i = 0; i < fall; i++) out[out.length - 1 - i]! *= i / fall;

  let peak = 0;
  for (const value of out) peak = Math.max(peak, Math.abs(value));
  for (let i = 0; i < out.length; i++) out[i]! *= PEAKS[sound] / peak;
  if (kit === "retro") crush(out);
  // 掛け算で残る -0 も、きっちり0にする。
  out[out.length - 1] = 0;
  return out;
}

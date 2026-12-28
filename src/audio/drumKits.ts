import { DEFAULT_DRUM_ROWS, DRUM_KITS, DRUM_SOUNDS, type DrumKit, type DrumSound } from "../core/song";
import { seededRandom } from "./random";

export const SAMPLE_RATE = 44100;
/** エレクトロのキックの秒数。crash と ride と noise のほかは、この長さに収まる。 */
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

/** 矩形波をそのまま作ると折り返すので、残したい帯域（lowest以上）の奇数倍音だけをサインで足す。 */
function squares(seconds: number, bases: readonly number[], lowest: number, highest = 17000): Samples {
  const out = samplesOf(seconds);
  for (const fundamental of bases) {
    for (let n = 1; n * fundamental < highest; n += 2) {
      if (n * fundamental < lowest) continue;
      const w = (2 * Math.PI * n * fundamental) / SAMPLE_RATE;
      const turn = 2 * Math.cos(w);
      let current = 0;
      let previous = -Math.sin(w);
      for (let i = 0; i < out.length; i++) {
        out[i]! += current / n;
        const next = turn * current - previous;
        previous = current;
        current = next;
      }
    }
  }
  return out;
}

/** tau秒で小さくする。 */
function fade(data: Samples, tau: number, level: number): Samples {
  for (let i = 0; i < data.length; i++) data[i]! *= level * Math.exp(-i / SAMPLE_RATE / tau);
  return data;
}

function hihat(h: Hihat, random: () => number): Samples {
  const metal = fade(squares(h.seconds, METAL.map((base) => base * h.scale), h.cutoff * 0.7), h.tau, 2);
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

/** 開いたハイハットは、閉じた音の余韻を長くしたもの。 */
const OPENHATS: Record<DrumKit, Pick<Hihat, "seconds" | "tau">> = {
  standard: { seconds: 0.6, tau: 0.15 },
  electro: { seconds: 0.7, tau: 0.19 },
  live: { seconds: 0.65, tau: 0.17 },
  retro: { seconds: 0.5, tau: 0.12 },
};

interface Tom {
  seconds: number;
  /** 高さの倍率。 */
  tune: number;
  /** 打った直後に上乗せする高さ（割合）。 */
  drop: number;
  tau: number;
  click: number;
  drive: number;
}

const TOMS: Record<DrumKit, Tom> = {
  standard: { seconds: 0.45, tune: 1, drop: 0.35, tau: 0.11, click: 0.2, drive: 1.3 },
  electro: { seconds: 0.6, tune: 0.95, drop: 0.8, tau: 0.16, click: 0.08, drive: 1.2 },
  live: { seconds: 0.45, tune: 1.05, drop: 0.25, tau: 0.1, click: 0.45, drive: 1.5 },
  retro: { seconds: 0.35, tune: 1, drop: 0.5, tau: 0.085, click: 0.15, drive: 2 },
};

function tom(t: Tom, frequency: number, random: () => number): Samples {
  const out = samplesOf(t.seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const time = i / SAMPLE_RATE;
    phase += (2 * Math.PI * frequency * t.tune * (1 + t.drop * Math.exp(-time / 0.03))) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-time / t.tau) + 0.15 * Math.sin(2 * phase) * Math.exp(-time / (t.tau / 2));
    out[i] = Math.tanh(t.drive * body);
  }
  mix(out, biquad(burst(samplesOf(t.seconds), random, 0, 0.004, 1), "lowpass", 3000), t.click);
  return out;
}

interface Rim {
  seconds: number;
  frequency: number;
  tau: number;
}

const RIMS: Record<DrumKit, Rim> = {
  standard: { seconds: 0.08, frequency: 1700, tau: 0.009 },
  electro: { seconds: 0.07, frequency: 2100, tau: 0.007 },
  live: { seconds: 0.1, frequency: 1500, tau: 0.012 },
  retro: { seconds: 0.07, frequency: 1600, tau: 0.008 },
};

function rim(r: Rim, random: () => number): Samples {
  const out = samplesOf(r.seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const w = 2 * Math.PI * r.frequency * t;
    out[i] = (Math.sin(w) + 0.6 * Math.sin(0.29 * w)) * Math.exp(-t / r.tau);
  }
  return biquad(burst(out, random, 0, 0.0015, 1), "highpass", 350);
}

interface Crash {
  seconds: number;
  tau: number;
  scale: number;
  cutoff: number;
  noise: number;
}

const CRASHES: Record<DrumKit, Crash> = {
  standard: { seconds: 1.5, tau: 0.38, scale: 1.45, cutoff: 3500, noise: 1.1 },
  electro: { seconds: 1.6, tau: 0.42, scale: 1.7, cutoff: 4500, noise: 0.8 },
  live: { seconds: 1.7, tau: 0.45, scale: 1.25, cutoff: 3000, noise: 1.4 },
  retro: { seconds: 1.3, tau: 0.32, scale: 1.1, cutoff: 3000, noise: 1.2 },
};

function crash(c: Crash, random: () => number): Samples {
  const out = fade(squares(c.seconds, METAL.map((base) => base * c.scale), c.cutoff * 0.7), c.tau, 1.5);
  return biquad(burst(out, random, 0, c.tau, c.noise), "highpass", c.cutoff);
}

interface Ride {
  seconds: number;
  tau: number;
  scale: number;
  /** 「チーン」と鳴る高さ（Hz）。 */
  ping: number;
}

const RIDES: Record<DrumKit, Ride> = {
  standard: { seconds: 1.2, tau: 0.3, scale: 1.2, ping: 3140 },
  electro: { seconds: 1.2, tau: 0.32, scale: 1.45, ping: 3700 },
  live: { seconds: 1.3, tau: 0.35, scale: 1.05, ping: 2750 },
  retro: { seconds: 1, tau: 0.24, scale: 0.95, ping: 2500 },
};

function ride(r: Ride, random: () => number): Samples {
  const out = fade(squares(r.seconds, METAL.map((base) => base * r.scale), 3500), r.tau, 0.6);
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const w = 2 * Math.PI * r.ping * t;
    out[i]! += 0.5 * (Math.sin(w) + 0.6 * Math.sin(1.483 * w)) * Math.exp(-t / r.tau);
  }
  // 打点のスティックの音
  burst(out, random, 0, 0.004, 1.2);
  return biquad(out, "highpass", 2200);
}

interface Cowbell {
  seconds: number;
  tau: number;
  cutoff: number;
}

const COWBELLS: Record<DrumKit, Cowbell> = {
  standard: { seconds: 0.4, tau: 0.09, cutoff: 4000 },
  electro: { seconds: 0.45, tau: 0.11, cutoff: 6000 },
  live: { seconds: 0.35, tau: 0.07, cutoff: 3500 },
  retro: { seconds: 0.3, tau: 0.06, cutoff: 3000 },
};

function cowbell(c: Cowbell): Samples {
  const out = squares(c.seconds, [540, 800], 0, 9000);
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    out[i]! *= 0.6 * Math.exp(-t / 0.015) + 0.4 * Math.exp(-t / c.tau);
  }
  return biquad(biquad(out, "highpass", 400), "lowpass", c.cutoff);
}

interface Shaker {
  seconds: number;
  attack: number;
  tau: number;
  cutoff: number;
}

const SHAKERS: Record<DrumKit, Shaker> = {
  standard: { seconds: 0.16, attack: 0.01, tau: 0.03, cutoff: 6000 },
  electro: { seconds: 0.13, attack: 0.008, tau: 0.022, cutoff: 8000 },
  live: { seconds: 0.2, attack: 0.012, tau: 0.04, cutoff: 5000 },
  retro: { seconds: 0.13, attack: 0.01, tau: 0.025, cutoff: 5000 },
};

function shaker(s: Shaker, random: () => number): Samples {
  const out = samplesOf(s.seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    out[i] = (random() * 2 - 1) * (t < s.attack ? t / s.attack : Math.exp(-(t - s.attack) / s.tau));
  }
  return biquad(biquad(out, "highpass", s.cutoff), "highpass", s.cutoff);
}

interface Noise {
  seconds: number;
  tau: number;
  /** 打った直後と、落ちきったあとの明るさ（Hz）。 */
  from: number;
  to: number;
}

const NOISES: Record<DrumKit, Noise> = {
  standard: { seconds: 1.5, tau: 0.4, from: 9000, to: 500 },
  electro: { seconds: 1.6, tau: 0.45, from: 14000, to: 300 },
  live: { seconds: 1.4, tau: 0.35, from: 6000, to: 700 },
  retro: { seconds: 1.2, tau: 0.3, from: 5000, to: 400 },
};

/** 「シャー」と鳴り、だんだんこもって消える雑音。場面の切り替わりに使う。 */
function noise(n: Noise, random: () => number): Samples {
  const out = samplesOf(n.seconds);
  let a = 0;
  let b = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    const cutoff = n.to + (n.from - n.to) * Math.exp(-t / (n.seconds / 4));
    const k = 1 - Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE);
    a += k * (random() * 2 - 1 - a);
    b += k * (a - b);
    out[i] = b * Math.exp(-t / n.tau);
  }
  return biquad(out, "highpass", 200);
}

/** 打った音を途中で切らないための、音ごとの長さ（秒）。どの組の波形もこの中に収まる。 */
export function drumSeconds(sound: DrumSound): number {
  const table = sound === "crash" ? CRASHES : sound === "ride" ? RIDES : sound === "noise" ? NOISES : undefined;
  return Math.max(DRUM_MAX_SEC, ...Object.values(table ?? {}).map(({ seconds }) => seconds));
}

const SOUNDS: Record<DrumSound, (kit: DrumKit, random: () => number) => Samples> = {
  kick: (kit, random) => kick(KICKS[kit], random),
  snare: (kit, random) => snare(SNARES[kit], random),
  hihat: (kit, random) => hihat(HIHATS[kit], random),
  clap: (kit, random) => clap(CLAPS[kit], random),
  openhat: (kit, random) => hihat({ ...HIHATS[kit], ...OPENHATS[kit] }, random),
  tomhigh: (kit, random) => tom(TOMS[kit], 200, random),
  tommid: (kit, random) => tom(TOMS[kit], 145, random),
  tomlow: (kit, random) => tom(TOMS[kit], 100, random),
  rim: (kit, random) => rim(RIMS[kit], random),
  crash: (kit, random) => crash(CRASHES[kit], random),
  ride: (kit, random) => ride(RIDES[kit], random),
  cowbell: (kit) => cowbell(COWBELLS[kit]),
  shaker: (kit, random) => shaker(SHAKERS[kit], random),
  noise: (kit, random) => noise(NOISES[kit], random),
};

const PEAKS: Record<DrumSound, number> = {
  kick: 0.7, snare: 0.8, hihat: 0.36, clap: 0.6, openhat: 0.32, tomhigh: 0.7, tommid: 0.7, tomlow: 0.7,
  rim: 0.5, crash: 0.45, ride: 0.3, cowbell: 0.4, shaker: 0.25, noise: 0.35,
};

/** レトロで高い所を残す音。ほかはもっと低く切る。 */
const BRIGHT: readonly DrumSound[] = ["hihat", "openhat", "crash", "ride", "shaker", "noise"];

/**
 * 乱数の種。音を足しても前からある音の波形が変わらないように、足した時期ごとに後ろの番号を使う。
 * 初めの4音、次の9音、その後ろの順。
 */
const SEED_GROUPS = [DEFAULT_DRUM_ROWS.length, 9, DRUM_SOUNDS.length - DEFAULT_DRUM_ROWS.length - 9];
function seedOf(kit: DrumKit, sound: DrumSound): number {
  let i = DRUM_SOUNDS.indexOf(sound);
  let base = 1;
  for (const count of SEED_GROUPS) {
    if (i < count) return base + DRUM_KITS.indexOf(kit) * count + i;
    i -= count;
    base += DRUM_KITS.length * count;
  }
  return base;
}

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
  const out = SOUNDS[sound](kit, seededRandom(seedOf(kit, sound)));
  if (kit === "retro") biquad(out, "lowpass", BRIGHT.includes(sound) ? 9000 : 6500);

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

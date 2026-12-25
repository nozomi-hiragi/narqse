import { biquad, SAMPLE_RATE } from "./drumKits";
import { seededRandom } from "./random";

/** 弾いたら自然に小さくなる音色。 */
export type PluckedSound = "piano" | "epiano" | "guitar" | "bell";

type Samples = Float32Array<ArrayBuffer>;

const PEAK = 0.9;
const TWO_PI = 2 * Math.PI;

/** 低い音ほど長く鳴らすための入れ物。atC3はC3の秒数。 */
function emptyNote(frequency: number, atC3: number): Samples {
  const seconds = Math.min(4, Math.max(1.5, atC3 * (130.81 / frequency) ** 0.25));
  return new Float32Array(Math.floor(seconds * SAMPLE_RATE));
}

/** tau秒で小さくなるサインを足す。漸化式なので速い。聞こえなくなったら打ち切る。 */
function addSine(out: Samples, frequency: number, level: number, tau: number): void {
  if (frequency >= 20000) return;
  const w = (TWO_PI * frequency) / SAMPLE_RATE;
  const r = Math.exp(-1 / (tau * SAMPLE_RATE));
  const turn = 2 * r * Math.cos(w);
  const shrink = r * r;
  const end = Math.min(out.length, Math.ceil(7 * tau * SAMPLE_RATE));
  let current = 0;
  let previous = (-level * Math.sin(w)) / r;
  for (let i = 0; i < end; i++) {
    out[i]! += current;
    const next = turn * current - shrink * previous;
    previous = current;
    current = next;
  }
}

function piano(frequency: number): Samples {
  const out = emptyNote(frequency, 3.5);
  const long = out.length / SAMPLE_RATE / 3;
  // 弦の硬さで、倍音が少し高い方へずれる。基音は指定の高さに合わせる。
  const stiffness = 0.0004;
  for (let n = 1; n <= 24; n++) {
    const partial = n * frequency * Math.sqrt((1 + stiffness * n * n) / (1 + stiffness));
    if (partial >= 16000) break;
    // 叩く位置で弱まる倍音を作る。高い倍音ほど速く消える。
    const level = (0.25 + Math.abs(Math.sin((Math.PI * n) / 8))) / n ** 1.2;
    const tau = long / (1 + 0.45 * (n - 1));
    addSine(out, partial, level * 0.65, tau * 0.18);
    addSine(out, partial, level * 0.35, tau);
  }
  const random = seededRandom(11);
  const hammer = new Float32Array(Math.floor(0.012 * SAMPLE_RATE));
  for (let i = 0; i < hammer.length; i++) hammer[i] = (random() * 2 - 1) * Math.exp(-i / SAMPLE_RATE / 0.002);
  biquad(hammer, "lowpass", Math.min(6000, frequency * 8));
  for (let i = 0; i < hammer.length; i++) out[i]! += 0.15 * hammer[i]!;
  return out;
}

function epiano(frequency: number): Samples {
  const out = emptyNote(frequency, 3);
  const w = (TWO_PI * frequency) / SAMPLE_RATE;
  const tau = out.length / SAMPLE_RATE / 3.5;
  const bodyFall = Math.exp(-1 / (0.45 * SAMPLE_RATE));
  const tineFall = Math.exp(-1 / (0.045 * SAMPLE_RATE));
  const ampFall = Math.exp(-1 / (tau * SAMPLE_RATE));
  // 高い音は変調を浅くして、耳に刺さらないようにする。
  const depth = Math.min(1, Math.sqrt(261.63 / frequency));
  let body = 1.3 * depth;
  let tine = 0.5 * depth;
  let amp = 1;
  const turn = 2 * Math.cos(w);
  let mod = 0;
  let previous = -Math.sin(w);
  for (let i = 0; i < out.length; i++) {
    let phase = w * i + (body + 0.25 * depth) * mod;
    if (tine > 0.001) phase += tine * Math.sin(14 * w * i);
    out[i] = amp * Math.sin(phase);
    const next = turn * mod - previous;
    previous = mod;
    mod = next;
    body *= bodyFall;
    tine *= tineFall;
    amp *= ampFall;
  }
  return out;
}

/** Karplus-Strong。長さ1周期の雑音を回しながら、少しずつ丸める。 */
function guitar(frequency: number): Samples {
  const out = emptyNote(frequency, 3);
  const w = (TWO_PI * frequency) / SAMPLE_RATE;
  const blend = 0.3;
  // 丸めるフィルタの遅れを引いた残りを、整数の遅延と全域通過で作ると音程が合う。
  const lowpassDelay = Math.atan2(blend * Math.sin(w), 1 - blend + blend * Math.cos(w)) / w;
  const rest = SAMPLE_RATE / frequency - lowpassDelay;
  const size = Math.floor(rest - 0.1);
  const fraction = rest - size;
  const allpass = Math.sin(((1 - fraction) * w) / 2) / Math.sin(((1 + fraction) * w) / 2);
  const gain = 10 ** (-3 / (frequency * (out.length / SAMPLE_RATE) * 1.2));

  const random = seededRandom(23);
  const noise = new Float32Array(size);
  for (let i = 0; i < size; i++) noise[i] = random() * 2 - 1;
  biquad(noise, "lowpass", 5000);
  // はじく位置（端から18%）の倍音が抜ける。
  const pick = Math.max(1, Math.round(size * 0.18));
  const line = new Float32Array(size);
  let mean = 0;
  for (let i = 0; i < size; i++) {
    line[i] = noise[i]! - noise[(i - pick + size) % size]!;
    mean += line[i]! / size;
  }
  for (let i = 0; i < size; i++) line[i]! -= mean;

  let at = 0;
  let last = 0;
  let input = 0;
  let output = 0;
  for (let i = 0; i < out.length; i++) {
    const value = line[at]!;
    out[i] = value;
    const rounded = gain * ((1 - blend) * value + blend * last);
    last = value;
    output = allpass * (rounded - output) + input;
    input = rounded;
    line[at] = output;
    at = (at + 1) % size;
  }
  // 胴の共鳴を薄く足す。
  const low = biquad(out.slice(), "bandpass", 110, 3);
  const high = biquad(out.slice(), "bandpass", 230, 3);
  for (let i = 0; i < out.length; i++) out[i]! += 0.5 * low[i]! + 0.35 * high[i]!;
  return out;
}

/** 部分音の [倍率, 音量, 消える速さの割合]。 */
const BELL = [[1, 1, 1], [2, 0.3, 0.7], [2.76, 0.4, 0.45], [5.4, 0.22, 0.2], [8.9, 0.1, 0.1]] as const;

function bell(frequency: number): Samples {
  const out = emptyNote(frequency, 2.8);
  const tau = out.length / SAMPLE_RATE / 4;
  for (const [ratio, level, speed] of BELL) addSine(out, frequency * ratio, level, tau * speed);
  return out;
}

const RENDERERS: Record<PluckedSound, (frequency: number) => Samples> = { piano, epiano, guitar, bell };

/** 1音の波形（モノラル、44100Hz）。同じ引数なら毎回同じになる。 */
export function renderPlucked(sound: PluckedSound, frequency: number): Samples {
  const out = RENDERERS[sound](frequency);
  const rise = Math.floor(0.002 * SAMPLE_RATE);
  const fall = Math.floor(0.15 * SAMPLE_RATE);
  for (let i = 0; i < rise; i++) out[i]! *= i / rise;
  for (let i = 0; i < fall; i++) out[out.length - 1 - i]! *= i / fall;
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  for (let i = 0; i < out.length; i++) out[i]! *= PEAK / peak;
  // 掛け算で残る -0 も、きっちり0にする。
  out[out.length - 1] = 0;
  return out;
}

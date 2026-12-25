// テスト用の、声に似た音の合成。テストからだけ使う。
import { seededRandom } from "../audio/random";

export interface SynthNote {
  /** 曲の先頭からの秒。 */
  readonly start: number;
  readonly end: number;
  readonly midi: number;
}

export interface Voice {
  /** 音ごとの切り方。legato は高さが変わるだけ、ta は子音、hum は浅い落ち込み。 */
  readonly style?: "legato" | "ta" | "hum";
  /** ビブラートの深さ（半音）と速さ（Hz）。 */
  readonly vibrato?: number;
  readonly vibratoHz?: number;
  /** しゃくり。下から約2半音、約100msで入る。 */
  readonly scoop?: boolean;
  /** 音ごとの音程のずれの幅と、全体のずれ（半音）。 */
  readonly detune?: number;
  readonly offset?: number;
  /** 入りの時間のばらつき（秒、標準偏差）。 */
  readonly jitter?: number;
  /** 全部の音が遅れる時間（秒）。 */
  readonly delay?: number;
  /** 部屋の雑音（RMS、大きさ1の声に対する比）。 */
  readonly noise?: number;
  /** 声の大きさ（ピークのおおよそ）。 */
  readonly gain?: number;
  /** カウント音がマイクに入る大きさ。テンポが要る。 */
  readonly click?: number;
}

export interface Rendered {
  readonly samples: Float32Array;
  /** samples のうち、曲の先頭（time 0）の番号。 */
  readonly origin: number;
}

/** 「あ」に近いフォルマント（周波数、幅、強さ）。 */
const FORMANTS = [
  [700, 130, 1],
  [1200, 180, 0.5],
  [2600, 250, 0.25],
] as const;

export function renderVoice(
  notes: readonly SynthNote[],
  { sampleRate, tempo, seed, ...voice }: Voice & { sampleRate: number; tempo: number; seed: number },
): Rendered {
  const {
    style = "legato", vibrato = 0, vibratoHz = 5.5, scoop = false, detune = 0, offset = 0,
    jitter = 0, delay = 0, noise = 0, gain = 0.3, click = 0,
  } = voice;
  const random = seededRandom(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const beat = 60 / tempo;
  const origin = Math.round(4 * beat * sampleRate);
  const end = Math.max(...notes.map((n) => n.end)) + 0.5;
  const out = new Float32Array(origin + Math.round(end * sampleRate));
  const at = (seconds: number) => origin + Math.round(seconds * sampleRate);

  const starts = notes.map((n) => n.start + delay + gauss() * jitter);
  notes.forEach((note, i) => {
    const next = notes[i + 1];
    const touching = next !== undefined && next.start - note.end < 0.01;
    const repeated = touching && next.midi === note.midi;
    let from = starts[i]!;
    let to = touching ? starts[i + 1]! : note.end + delay + gauss() * jitter;
    // 同じ高さが続くときは、切れ目がないと1音になる。
    if (style === "ta" && touching) to -= 0.04 + 0.02 * random();
    else if (style === "legato" && repeated) to -= 0.05;
    const midi = note.midi + offset + detune * (2 * random() - 1);
    const hz = 440 * 2 ** ((midi - 69) / 12);
    const amps: number[] = [];
    for (let k = 1; k <= 24 && k * hz < sampleRate * 0.45 && k * hz < 4000; k++) {
      const shape = FORMANTS.reduce((sum, [f, width, g]) => sum + g / (1 + ((k * hz - f) / width) ** 2), 0.08);
      // 低い声は、基音が弱いことがある。
      amps.push((shape / k ** 0.6) * (k === 1 && hz < 180 ? 0.4 : 1));
    }
    const norm = gain / Math.sqrt(amps.reduce((sum, a) => sum + a * a, 0)) / 1.6;
    const joinedBefore = i > 0 && note.start - notes[i - 1]!.end < 0.01;
    const attack = style === "ta" ? 0.008 : 0.02;
    // ハミングの音の間は、切らずに8〜14dBだけ弱める。
    const dip = 1 - 10 ** (-(8 + 6 * random()) / 20);
    const soft = style === "hum" && (joinedBefore || touching);
    let phase = random();
    const wobble = random() * 2 * Math.PI;
    const first = at(from);
    const last = Math.min(out.length, at(to));
    for (let s = Math.max(0, first); s < last; s++) {
      const t = (s - first) / sampleRate;
      const left = (last - s) / sampleRate;
      let pitch = 0;
      if (scoop && t < 0.1) pitch -= 2 * (1 - t / 0.1) ** 1.5;
      if (vibrato && t > 0.1) pitch += vibrato * Math.sin(2 * Math.PI * vibratoHz * t + wobble);
      phase += (hz * 2 ** (pitch / 12)) / sampleRate;
      // ビブラートには、3dBほどの大きさの揺れが付く。
      let envelope = vibrato ? 0.85 + 0.15 * Math.sin(2 * Math.PI * vibratoHz * t + wobble) : 1;
      if (soft && joinedBefore && t < 0.05) envelope *= 1 - dip * (1 - t / 0.05);
      else if (!(soft || (style === "legato" && joinedBefore)) && t < attack) envelope *= t / attack;
      if (soft && touching && left < 0.05) envelope *= 1 - dip * (1 - left / 0.05);
      else if (!(touching && (soft || (style === "legato" && !repeated))) && left < 0.02) envelope *= left / 0.02;
      // sin(kθ) は漸化式で作る。
      const angle = 2 * Math.PI * phase;
      const twice = 2 * Math.cos(angle);
      let before = 0;
      let current = Math.sin(angle);
      let sum = 0;
      for (const amp of amps) {
        sum += amp * current;
        [before, current] = [current, twice * current - before];
      }
      // 息の雑音
      out[s] = out[s]! + norm * envelope * (sum + 0.03 * gauss());
    }
    if (style === "ta") {
      // 子音の「t」
      for (let s = Math.max(0, first - Math.round(0.012 * sampleRate)); s < first; s++) {
        out[s] = out[s]! + gain * 0.08 * gauss();
      }
    }
  });

  for (let b = -4; click && b < 0; b++) {
    const hz = b === -4 ? 1600 : 1100;
    for (let s = at(b * beat), i = 0; i < 0.2 * sampleRate; s++, i++) {
      out[s] = out[s]! + click * Math.exp((-i / sampleRate) * (Math.log(1000) / 0.05)) * Math.sin((2 * Math.PI * hz * i) / sampleRate);
    }
  }
  // 部屋の雑音は、低い方に寄せる。
  let low = 0;
  for (let s = 0; noise && s < out.length; s++) {
    low = 0.7 * low + 0.3 * gauss();
    out[s] = out[s]! + gain * noise * 2.4 * low;
  }
  return { samples: out, origin };
}

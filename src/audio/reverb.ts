import type { Space } from "../core/effects";
import { seededRandom } from "./random";

interface Room {
  /** 響きの長さ（秒）。この間に60dB小さくなる。 */
  sec: number;
  /** 音が鳴ってから、響きが返り始めるまでの間（秒）。広い場所ほど長い。 */
  preDelay: number;
  /** 響きの明るさ（Hz）。高い音ほど早く消えるように、始まりから終わりへ下げる。 */
  brightness: readonly [start: number, end: number];
}

const ROOMS: Record<Space, Room> = {
  room: { sec: 0.6, preDelay: 0.004, brightness: [9000, 3000] },
  hall: { sec: 2, preDelay: 0.018, brightness: [9000, 1500] },
  church: { sec: 4, preDelay: 0.035, brightness: [6500, 1000] },
};

export function reverbSec(space: Space): number {
  return ROOMS[space].sec;
}

/** 響きのもとになるインパルス応答（左、右）。同じ種から作るので、再生と書き出しで同じ響きになる。 */
export function impulseResponse(space: Space, sampleRate: number): Float32Array<ArrayBuffer>[] {
  const { sec, preDelay, brightness } = ROOMS[space];
  const length = Math.ceil(sampleRate * sec);
  const start = Math.floor(sampleRate * preDelay);
  const decay = 10 ** (-3 / length);
  const darken = (brightness[1] / brightness[0]) ** (1 / length);
  return [1, 2].map((seed) => {
    const random = seededRandom(seed);
    const data = new Float32Array(length);
    let level = 1;
    let cutoff = brightness[0];
    let smooth = 0;
    for (let i = start; i < length; i++) {
      const amount = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
      smooth += amount * (random() * 2 - 1 - smooth);
      // 帯域が狭くなると小さくなる分を戻して、長さを保つ
      data[i] = smooth * level * Math.sqrt((2 - amount) / amount);
      level *= decay;
      cutoff *= darken;
    }
    return data;
  });
}

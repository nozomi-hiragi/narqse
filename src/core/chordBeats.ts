// コードの刻み方のお手本。どれも1小節分で、コードの頭から数えて、ノートの長さの中でくり返す。
import type { ChordHit, ChordTrack } from "./song";

type Style = NonNullable<ChordTrack["style"]>;
/** left は低いルートを1音、right は和音。数字は、コードの音を下から順に数えた番号で、最後まで行くと上のルートへ続く。 */
interface Strike {
  play: "left" | "right" | number;
  start: number;
  length: number;
}

const every = (step: number, play: Strike["play"], length = step, from = 0): Strike[] =>
  Array.from({ length: Math.ceil((16 - from) / step) }, (_, i) => ({ play, start: from + i * step, length }));
const at = (play: Strike["play"], ...places: readonly (readonly [start: number, length: number])[]): Strike[] =>
  places.map(([start, length]) => ({ play, start, length }));

/** hold はコードの長さだけ伸ばすので、ここにはない。 */
const BEATS: Record<Exclude<Style, "hold" | "arp-up" | "arp-turn">, readonly Strike[]> = {
  quarter: every(4, "right", 3),
  eighth: every(2, "right"),
  offbeat: every(4, "right", 2, 2),
  dotted: at("right", [0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]),
  zuncha: [...at("left", [0, 3], [8, 3]), ...at("right", [4, 3], [12, 3])],
  dandadun: [...at("left", [0, 2], [4, 2], [10, 2], [15, 1]), ...at("right", [0, 2], [2, 2], [6, 2], [8, 2], [12, 2], [14, 1])],
  drive: [...every(2, "left"), ...at("right", [0, 16])],
};

/** 1音ずつ。arp-up は上のルートまで上がって頭へ戻り、arp-turn は上がって下がる。 */
const arp = (style: "arp-up" | "arp-turn", tones: number): Strike[] => {
  const round = style === "arp-up" ? tones + 1 : tones * 2;
  return Array.from({ length: 8 }, (_, i) => {
    const place = i % round;
    return { play: place <= tones ? place : round - place, start: i * 2, length: 2 };
  });
};

/** お手本の刻みを、コード1つ分の音にする。bass は分数コードで、一番下の音がもう低い。 */
export function strikesOf(style: Style, count: number, bass: boolean, length: number): ChordHit[] {
  const tones = Array.from({ length: count }, (_, tone) => tone);
  if (style === "hold") return tones.map((tone) => ({ tone, octave: 0, start: 0, length }));
  const strikes = style === "arp-up" || style === "arp-turn" ? arp(style, count) : BEATS[style];
  const left = { tone: 0, octave: bass ? 0 : -1 };
  const usesLeft = strikes.some(({ play }) => play === "left");
  const right = (bass && usesLeft ? tones.slice(1) : tones).map((tone) => ({ tone, octave: 0 }));
  return strikes.flatMap(({ play, start, length: long }) =>
    (play === "left" ? [left] : play === "right" ? right : [{ tone: play % count, octave: Math.floor(play / count) }]).map((tone) => ({ ...tone, start, length: long })),
  );
}

/** 刻みを、コードの長さまでくり返す。はみ出す所は切る。 */
export const fillBeat = (hits: readonly ChordHit[], every: number, length: number): ChordHit[] =>
  Array.from({ length: Math.ceil(length / every) }, (_, i) => hits.map((hit) => ({ ...hit, start: hit.start + i * every })))
    .flat()
    .filter(({ start }) => start < length)
    .map((hit) => ({ ...hit, length: Math.min(hit.length, length - hit.start) }));

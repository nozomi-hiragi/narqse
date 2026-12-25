/**
 * 演奏の伝文。スマホからできるのは演奏だけで、知らない形は捨てる。
 *
 * 順序も再送も保証しない道を通るので、差分ではなく「今の状態」を送る。
 */

import { DRUM_SOUNDS } from "../core/drums";

/** C3〜C6の半音の数。音は、低い方から数えた番号で送る。 */
export const NOTE_COUNT = 37;
export const DRUM_COUNT = DRUM_SOUNDS.length;
export const MAX_HELD = 10;
/** 抜けに備えて、1通にくり返し入れる直近の叩きの数。 */
export const MAX_RECENT = 8;
export const MAX_MESSAGE_LENGTH = 1024;
/** 押している間などに送り直す間隔。 */
export const SEND_INTERVAL_MS = 50;
/** この時間なにも届かなければ、全部離す。 */
export const SILENCE_TIMEOUT_MS = 300;
export const PING_INTERVAL_MS = 1000;

/** 触れてから送るまでの経過（ミリ秒）の上限。 */
export const MAX_AGE_MS = 1000;
const MAX_NAME_LENGTH = 32;

/** [押し始めの通し番号, 音の番号またはドラムの番号, 触れてから送るまでの経過（ミリ秒）] */
export type Hit = [id: number, value: number, age: number];

export type Message =
  /** muteは、スマホだけで鳴らすとき。PCは鳴らさず、記録だけする。 */
  | { t: "play"; seq: number; mute: boolean; held: Hit[]; taps: Hit[]; drums: Hit[] }
  /** rttは、スマホが前に測った往復の遅延（ミリ秒）。 */
  | { t: "ping"; at: number; rtt: number | null }
  /** soundとkitは、PCで選んでいる音色の名前。抜けても次で直るように毎回入れる。 */
  | { t: "pong"; at: number; sound: string; kit: string }
  /** 曲のドラムの行（上から順の番号）。pongのすぐあとに毎回送る。古いスマホは捨てる。 */
  | { t: "rows"; drums: number[] };

const KEYS = { play: "drums,held,mute,seq,t,taps", ping: "at,rtt,t", pong: "at,kit,sound,t", rows: "drums,t" };

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < 2 ** 31;
const isTime = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;

const isHits = (value: unknown, max: number, limit: number): value is Hit[] =>
  Array.isArray(value) &&
  value.length <= max &&
  value.every(
    (hit) =>
      Array.isArray(hit) && hit.length === 3 && isCount(hit[0]) && isCount(hit[1]) && hit[1] < limit &&
      isCount(hit[2]) && hit[2] <= MAX_AGE_MS,
  );
const isRows = (value: unknown) =>
  Array.isArray(value) && value.length >= 1 && value.length <= DRUM_COUNT &&
  new Set(value).size === value.length && value.every((drum) => isCount(drum) && drum < DRUM_COUNT);
const isName = (value: unknown) => typeof value === "string" && value.length <= MAX_NAME_LENGTH;

export function parseMessage(data: unknown): Message | null {
  if (typeof data !== "string" || data.length > MAX_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const message = value as Record<string, unknown>;
  const type = message.t;
  if (type !== "play" && type !== "ping" && type !== "pong" && type !== "rows") return null;
  if (Object.keys(message).sort().join() !== KEYS[type]) return null;
  const valid =
    type === "rows"
      ? isRows(message.drums)
      : type === "play"
      ? isCount(message.seq) &&
        typeof message.mute === "boolean" &&
        isHits(message.held, MAX_HELD, NOTE_COUNT) &&
        isHits(message.taps, MAX_RECENT, NOTE_COUNT) &&
        isHits(message.drums, MAX_RECENT, DRUM_COUNT)
      : isTime(message.at) &&
        (type === "pong"
          ? isName(message.sound) && isName(message.kit)
          : message.rtt === null || isTime(message.rtt));
  return valid ? (message as unknown as Message) : null;
}

// 約10ミリ秒ごとの高さと大きさを、歌った音に分ける。
import type { PitchFrame, SungNote } from "./model";

/** スマホのマイクは小さく届くので、下限はごく低くする。 */
export const FLOOR = 0.0005;
const HOP = 0.01;
/** 以下の長さは、約10ミリ秒のフレームの数。 */
const MAX_GAP = 2;
const MAX_BREATHY_GAP = 10;
const DIP_REACH = 15;
const HALF_VIBRATO = 9;
const MIN_PART = 9;
const MAX_SLIDE = 13;
const MIN_NOTE = 8;
/** 「タタタ」とみなす落ち込み。約6dB（ビブラートの揺れは2〜4dB）。 */
const DIP_RATIO = 10 ** (-6 / 20);
const SWITCH_COST = 7;
const MAX_COST = 4;

interface Voiced {
  readonly time: number;
  midi: number;
  readonly level: number;
  readonly clarity: number;
}
/** 同じ高さが続く区間。from から to の手前まで。 */
interface Part {
  from: number;
  to: number;
  state: number;
}

const quantile = (values: readonly number[], q: number): number =>
  [...values].sort((a, b) => a - b)[Math.floor(q * (values.length - 1))] ?? 0;
const median = (values: readonly number[]) => quantile(values, 0.5);
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function gateLevel(frames: readonly PitchFrame[]): number {
  const before = frames.filter((f) => f.time < 0).map((f) => f.level);
  // カウントのカチッという音は短いので、中央値には入らない。
  const noise = before.length ? median(before) : quantile(frames.map((f) => f.level), 0.1);
  const loud = quantile(frames.filter((f) => f.time >= 0).map((f) => f.level), 0.95);
  return Math.max(FLOOR, Math.min(noise * 3, loud * 0.5), loud * 0.05);
}

/** 声の続く区間に分ける。短い途切れと、息っぽくて高さが取れないだけの所はつなぐ。 */
function regions(frames: readonly PitchFrame[], gate: number): Voiced[][] {
  const found: Voiced[][] = [];
  let current: Voiced[] = [];
  let gap: PitchFrame[] = [];
  for (const frame of frames) {
    if (frame.time < 0) continue;
    const { midi, level } = frame;
    if (midi === null || level < gate) {
      gap.push(frame);
      continue;
    }
    const last = current.at(-1);
    if (last) {
      const held = Math.min(last.level, level) / 2;
      const joined = gap.length <= MAX_GAP || (gap.length <= MAX_BREATHY_GAP && gap.every((f) => f.level > held));
      if (!joined) {
        found.push(current);
        current = [];
      } else {
        for (const f of gap) current.push({ time: f.time, midi: last.midi, level: f.level, clarity: f.clarity });
      }
    }
    gap = [];
    current.push({ time: frame.time, midi, level, clarity: frame.clarity });
  }
  if (current.length) found.push(current);
  return found;
}

/** 前後の中央値で、とがった値と、一瞬のオクターブ違いを直す。 */
function smooth(region: readonly Voiced[]): void {
  const raw = region.map((f) => f.midi);
  const wide = raw.map((_, i) => median(raw.slice(Math.max(0, i - 10), i + 11)));
  const fixed = raw.map((midi, i) => {
    const octaves = Math.round((midi - wide[i]!) / 12);
    return octaves && Math.abs(midi - wide[i]! - octaves * 12) < 1.5 ? midi - octaves * 12 : midi;
  });
  region.forEach((f, i) => (f.midi = median(fixed.slice(Math.max(0, i - 2), i + 3))));
}

/** 大きさが短く落ち込んだ所で区切る。 */
function splitDips(region: Voiced[]): Voiced[][] {
  const levels = region.map((f) => f.level);
  const deep = levels.map((level, i) => {
    const left = Math.max(...levels.slice(Math.max(0, i - DIP_REACH), i + 1));
    const right = Math.max(...levels.slice(i, i + DIP_REACH + 1));
    return level <= Math.min(left, right) * DIP_RATIO;
  });
  const parts: Voiced[][] = [];
  let from = 0;
  for (let i = 0; i < region.length; i++) {
    if (!deep[i]) continue;
    let end = i;
    while (deep[end + 1]) end++;
    // 2フレームまでの落ち込みは、音の途切れとみなして区切らない。
    if (end > i + 1) {
      parts.push(region.slice(from, i));
      from = end + 1;
    }
    i = end;
  }
  parts.push(region.slice(from));
  return parts.filter((part) => part.length);
}

/** ビブラートの山と谷で半音の端数がずれないよう、1周期ほどの平均でならす。 */
const flatten = (midis: readonly number[]) =>
  midis.map((_, i) => mean(midis.slice(Math.max(0, i - HALF_VIBRATO), i + HALF_VIBRATO + 1)));

/** 全体が何半音ずれているか（-0.5〜0.5）。安定した所の、半音の端数の円周平均。 */
function tuningOffset(all: readonly Voiced[][]): number {
  let x = 0, y = 0, n = 0;
  for (const region of all) {
    const flat = flatten(region.map((f) => f.midi));
    for (let i = 3; i < flat.length - 3; i++) {
      if (Math.abs(flat[i + 3]! - flat[i - 3]!) > 0.3) continue;
      const angle = 2 * Math.PI * flat[i]!;
      x += Math.cos(angle);
      y += Math.sin(angle);
      n++;
    }
  }
  return Math.hypot(x, y) > 0.2 * n ? Math.atan2(y, x) / (2 * Math.PI) : 0;
}

/** ビタビで、フレームごとの半音を決める。ビブラートでは切り替わらない。 */
function viterbi(midis: readonly number[]): number[] {
  const low = Math.floor(Math.min(...midis));
  const states = Math.ceil(Math.max(...midis)) - low + 1;
  const frameCost = (i: number, s: number) => Math.min(MAX_COST, (midis[i]! - low - s) ** 2);
  let cost = Array.from({ length: states }, (_, s) => frameCost(0, s));
  const back: number[][] = [];
  for (let i = 1; i < midis.length; i++) {
    const best = cost.indexOf(Math.min(...cost));
    const from = cost.map((value, s) => (value <= cost[best]! + SWITCH_COST ? s : best));
    cost = from.map((p, s) => frameCost(i, s) + cost[p]! + (p === s ? 0 : SWITCH_COST));
    back.push(from);
  }
  let state = cost.indexOf(Math.min(...cost));
  const path = [state + low];
  for (let i = back.length - 1; i >= 0; i--) {
    state = back[i]![state]!;
    path.push(state + low);
  }
  return path.reverse();
}

/** しゃくり、終わりの落ち、つなぎの滑りでできた短い区間を、隣の音に入れる。 */
function absorb(parts: Part[], region: readonly Voiced[]): void {
  const size = (p: Part) => p.to - p.from;
  /** 端の区間が、隣の音へ向かって滑っているだけか。 */
  const slides = (p: Part, to: Part, sign: number) =>
    size(p) < MAX_SLIDE &&
    size(p) < size(to) &&
    sign * (to.state - p.state) > 0 &&
    Math.abs(to.state - p.state) <= 3 &&
    sign * (region[p.to - 1]!.midi - region[p.from]!.midi) > 0.6;
  while (parts.length > 1) {
    const first = slides(parts[0]!, parts[1]!, 1);
    const last = slides(parts.at(-1)!, parts.at(-2)!, -1);
    let i = first ? 0 : last ? parts.length - 1 : -1;
    if (i < 0) {
      const shortest = parts.reduce((a, b) => (size(b) < size(a) ? b : a));
      if (size(shortest) >= MIN_PART) return;
      i = parts.indexOf(shortest);
    }
    const part = parts[i]!;
    const before = parts[i - 1];
    const after = parts[i + 1];
    const near = (p: Part) => Math.abs(p.state - part.state);
    const into = !before || (after && near(after) <= near(before)) ? after! : before;
    into.from = Math.min(into.from, part.from);
    into.to = Math.max(into.to, part.to);
    parts.splice(i, 1);
    // 両隣が同じ高さになったら1つの音
    for (let k = parts.length - 1; k > 0; k--) {
      if (parts[k]!.state !== parts[k - 1]!.state) continue;
      parts[k - 1]!.to = parts[k]!.to;
      parts.splice(k, 1);
    }
  }
}

export function findNotes(frames: readonly PitchFrame[]): SungNote[] {
  const voiced = regions(frames, gateLevel(frames));
  voiced.forEach(smooth);
  const offset = tuningOffset(voiced);
  const notes: SungNote[] = [];
  for (const region of voiced.flatMap(splitDips)) {
    for (const frame of region) frame.midi -= offset;
    const parts: Part[] = [];
    viterbi(region.map((f) => f.midi)).forEach((state, i) => {
      const last = parts.at(-1);
      if (last?.state === state) last.to = i + 1;
      else parts.push({ from: i, to: i + 1, state });
    });
    absorb(parts, region);
    for (const { from, to } of parts) {
      const body = region.slice(from, to);
      // 短すぎる音と、はっきりしない音（息）は捨てる
      if (body.length < MIN_NOTE || median(body.map((f) => f.clarity)) < 0.6) continue;
      const trim = Math.floor(body.length * 0.2);
      notes.push({
        start: body[0]!.time,
        end: body.at(-1)!.time + HOP,
        // ビブラートの途中で切れても偏りにくいよう、中央値でなく平均
        midi: mean(body.slice(trim, body.length - trim).map((f) => f.midi)),
      });
    }
  }
  return notes;
}

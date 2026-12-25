import { z } from "zod";
import { NEUTRAL_BENDER, type BenderState } from "../core/types";

/*
 * ベンダーの規則。トラックパッドの縦と横に効果を1つずつ割り当て、動かした分だけ、弾いている音を変える。
 * 位置は上と右がプラスで、0がいつも元の音。両方向の効果は真ん中が0で -1〜1、
 * 増えるだけの効果（oneWay）は下や左の端が0で 0〜1。
 * 効果を足すときは、BenderState に値を、EFFECTS に1つ、src/audio/bender.ts に鳴らし方を足す。
 */

export const EFFECT_IDS = ["pitch", "wah", "vibrato", "volume", "reverb"] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

interface Effect {
  name: string;
  /** 何が変わるかの、短い説明。 */
  about: string;
  /** 増えるだけで、下や左の端から始める。 */
  oneWay?: true;
  /** 下や左、上や右の端の呼び名。 */
  ends: readonly [string, string];
  /** 選べる幅。 */
  ranges: readonly { value: number; label: string }[];
  /** 最初の幅。 */
  range: number;
  /** 0から端まで動かすのに要る、マウスの移動量（px）。 */
  travel(range: number): number;
  /** 0の近くで効き始めない幅。もう一方の軸だけを動かしたいときに、混ざらないようにする。 */
  rest: number;
  state(position: number, range: number): Partial<BenderState>;
  /** 今の値の表示。 */
  show(position: number, range: number): string;
}

/** 両方向の効果の、真ん中から端までの移動量。1方向の効果は、端から端までなので2倍になる。 */
const TRAVEL = 200;
const STRENGTHS = [{ value: 0.5, label: "ひかえめ" }, { value: 0.75, label: "ふつう" }, { value: 1, label: "たっぷり" }];
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** 今のずれの表示。0に丸まるときは符号を付けない。 */
export function bendLabel(semitones: number): string {
  const rounded = Math.round(semitones * 10) / 10;
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}

/** 音量の倍率。下の端は無音まで、上の端は2倍まで。 */
const loudness = (amount: number) => (amount < 0 ? (1 + amount) ** 2 : 1 + amount);

export const EFFECTS: Record<EffectId, Effect> = {
  pitch: {
    name: "音程",
    about: "音の高さをなめらかに変えます。",
    ends: ["低い", "高い"],
    ranges: [
      { value: 2, label: "±2半音" },
      { value: 7, label: "±7半音" },
      { value: 12, label: "±1オクターブ" },
      { value: 24, label: "±2オクターブ" },
      { value: 36, label: "±3オクターブ" },
      { value: 48, label: "±4オクターブ" },
    ],
    range: 2,
    // 幅が広いほど大きく動かすようにして、狙った高さで止めやすくする
    travel: (range) => TRAVEL + (Math.max(0, range - 12) * 100) / 12,
    rest: 0,
    state: (position, range) => ({ pitch: position * range }),
    show: (position, range) => `${bendLabel(position * range)}半音`,
  },
  wah: {
    name: "ワウ",
    about: "音をこもらせたり、明るくしたりします。行き来させると「ワウワウ」と鳴ります。",
    ends: ["こもる", "明るい"],
    ranges: STRENGTHS,
    range: 1,
    travel: () => TRAVEL,
    rest: 0.08,
    state: (position, range) => ({ wah: position * range }),
    show: (position) => (position === 0 ? "そのまま" : `${position < 0 ? "こもる" : "明るい"} ${percent(Math.abs(position))}`),
  },
  vibrato: {
    name: "ビブラート",
    about: "音を細かく揺らします。端から動かすほど、深く揺れます。",
    oneWay: true,
    ends: ["揺れなし", "揺れる"],
    ranges: [{ value: 0.5, label: "浅い" }, { value: 1, label: "ふつう" }, { value: 2, label: "深い" }],
    range: 1,
    travel: () => TRAVEL * 2,
    rest: 0.04,
    state: (position, range) => ({ vibrato: position * range }),
    show: percent,
  },
  volume: {
    name: "音量",
    about: "音の大きさを変えます。",
    ends: ["小さい", "大きい"],
    ranges: STRENGTHS,
    range: 1,
    travel: () => TRAVEL,
    rest: 0.08,
    state: (position, range) => ({ volume: loudness(position * range) }),
    show: (position, range) => percent(loudness(position * range)),
  },
  reverb: {
    name: "響き",
    about: "お風呂やホールのような響きを足します。端から動かすほど、多くなります。",
    oneWay: true,
    ends: ["響きなし", "響く"],
    ranges: STRENGTHS,
    range: 0.75,
    travel: () => TRAVEL * 2,
    rest: 0.04,
    state: (position, range) => ({ reverb: position * range }),
    show: percent,
  },
};

/** 動きに対する効き方。数が大きいほど、少しの動きで大きく変わる。 */
export const SENSES = [{ value: 0.5, label: "ゆっくり" }, { value: 1, label: "ふつう" }, { value: 2, label: "はやい" }] as const;

export const AXES = ["vertical", "horizontal"] as const;
export type Axis = (typeof AXES)[number];
export const AXIS_NAMES: Record<Axis, string> = { vertical: "縦（上下）", horizontal: "横（左右）" };

const effectSchema = z.enum(EFFECT_IDS).nullable();
export const benderSchema = z
  .object({
    /** nullは、その向きには何も割り当てない。 */
    vertical: effectSchema,
    horizontal: effectSchema,
    /** 1回の動きでは、縦と横の片方だけを動かす。 */
    straight: z.boolean(),
    amounts: z.record(z.enum(EFFECT_IDS), z.object({ range: z.number(), sense: z.number() })),
  })
  .refine(({ vertical, horizontal }) => vertical === null || vertical !== horizontal)
  .refine(({ amounts }) =>
    EFFECT_IDS.every(
      (id) =>
        EFFECTS[id].ranges.some(({ value }) => value === amounts[id].range) &&
        SENSES.some(({ value }) => value === amounts[id].sense),
    ),
  );
export type BenderSettings = z.infer<typeof benderSchema>;

export const DEFAULT_BENDER: BenderSettings = {
  vertical: "pitch",
  horizontal: "wah",
  straight: false,
  amounts: Object.fromEntries(EFFECT_IDS.map((id) => [id, { range: EFFECTS[id].range, sense: 1 }])) as BenderSettings["amounts"],
};

/** 向きに効果を割り当てる。もう一方で使っている効果なら、入れ替える。 */
export function assignEffect(settings: BenderSettings, axis: Axis, effect: EffectId | null): BenderSettings {
  const other = axis === "vertical" ? "horizontal" : "vertical";
  const next = { ...settings, [axis]: effect };
  if (effect !== null && settings[other] === effect) next[other] = settings[axis];
  return next;
}

export type BenderPosition = Record<Axis, number>;
/** 元の音の位置。どの効果でも0。 */
export const HOME: BenderPosition = { vertical: 0, horizontal: 0 };

/** パッドの中での場所（0〜1、下や左が0）。割り当てがなければ真ん中。 */
export function padPlace(settings: BenderSettings, axis: Axis, position: number): number {
  const id = settings[axis];
  return id && EFFECTS[id].oneWay ? position : 0.5 + position / 2;
}

/** 0の近くの、効かない幅を除いた位置。 */
function effective(effect: Effect, position: number): number {
  const amount = Math.max(0, Math.abs(position) - effect.rest) / (1 - effect.rest);
  return amount === 0 ? 0 : Math.sign(position) * amount;
}

export function benderState(settings: BenderSettings, position: BenderPosition): BenderState {
  const state = { ...NEUTRAL_BENDER };
  for (const axis of AXES) {
    const id = settings[axis];
    if (id) Object.assign(state, EFFECTS[id].state(effective(EFFECTS[id], position[axis]), settings.amounts[id].range));
  }
  return state;
}

export function showValue(settings: BenderSettings, id: EffectId, position: number): string {
  return EFFECTS[id].show(effective(EFFECTS[id], position), settings.amounts[id].range);
}

/** これより長く止まったら、次は別の動きとみなす（ミリ秒）。 */
const PAUSE_MS = 180;
/** 縦か横かを決めるまでの移動量（px）。 */
const DECIDE_PX = 5;

/** マウスの動きを位置にする。 */
export function createBenderMotion() {
  let position = HOME;
  let last = -Infinity;
  let locked: Axis | null = null;
  let sum = { vertical: 0, horizontal: 0 };

  return {
    position: () => position,
    reset(): void {
      position = HOME;
    },
    /** 画面の座標なので、movementY は下がプラス。now はミリ秒。 */
    move(settings: BenderSettings, movementX: number, movementY: number, now: number): void {
      let moved: BenderPosition = { vertical: -movementY, horizontal: movementX };
      if (settings.straight) {
        if (now - last > PAUSE_MS) {
          locked = null;
          sum = { vertical: 0, horizontal: 0 };
        }
        last = now;
        if (!locked) {
          sum = { vertical: sum.vertical + moved.vertical, horizontal: sum.horizontal + moved.horizontal };
          if (Math.max(Math.abs(sum.vertical), Math.abs(sum.horizontal)) < DECIDE_PX) return;
          locked = Math.abs(sum.vertical) >= Math.abs(sum.horizontal) ? "vertical" : "horizontal";
          moved = sum;
        }
        moved = { ...HOME, [locked]: moved[locked] };
      }
      const next = { ...position };
      for (const axis of AXES) {
        const id = settings[axis];
        if (!id) continue;
        const { range, sense } = settings.amounts[id];
        next[axis] = Math.min(1, Math.max(EFFECTS[id].oneWay ? 0 : -1, position[axis] + (moved[axis] * sense) / EFFECTS[id].travel(range)));
      }
      position = next;
    },
  };
}

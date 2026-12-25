import { describe, expect, it } from "vitest";
import { NEUTRAL_BENDER } from "../core/types";
import {
  assignEffect, benderSchema, benderState, bendLabel, createBenderMotion, DEFAULT_BENDER, EFFECT_IDS, EFFECTS, padPlace,
  type BenderSettings,
} from "./bender";

const settings = (change: Partial<BenderSettings>): BenderSettings => ({ ...DEFAULT_BENDER, ...change });

describe("効果", () => {
  it.each(EFFECT_IDS)("%s は、0では元の音のまま", (id) => {
    const each = settings({ vertical: id, horizontal: null });
    expect(benderState(each, { vertical: 0, horizontal: 1 })).toEqual(NEUTRAL_BENDER);
    expect(benderState(each, { vertical: 1, horizontal: 0 })).not.toEqual(NEUTRAL_BENDER);
  });

  it("縦と横が同時に効く", () => {
    const state = benderState(DEFAULT_BENDER, { vertical: 0.5, horizontal: -1 });
    expect(state).toEqual({ ...NEUTRAL_BENDER, pitch: 1, wah: -1 });
  });

  it("増えるだけの効果は、端から始まって1方向に動く", () => {
    const each = settings({ vertical: "reverb", horizontal: "vibrato" });
    const motion = createBenderMotion();
    motion.move(each, -50, 50, 0);
    expect(motion.position()).toEqual({ vertical: 0, horizontal: 0 });
    motion.move(each, EFFECTS.vibrato.travel(1), -EFFECTS.reverb.travel(1) / 2, 10);
    expect(motion.position()).toEqual({ vertical: 0.5, horizontal: 1 });
    expect(EFFECTS.vibrato.travel(1)).toBe(EFFECTS.wah.travel(1) * 2);
  });

  it("パッドの上では、両方向の効果は真ん中から、増えるだけの効果は端から始まる", () => {
    const each = settings({ vertical: "pitch", horizontal: "reverb" });
    expect(padPlace(each, "vertical", 0)).toBe(0.5);
    expect(padPlace(each, "vertical", -1)).toBe(0);
    expect(padPlace(each, "horizontal", 0)).toBe(0);
    expect(padPlace(each, "horizontal", 1)).toBe(1);
  });

  it("少しだけ横にずれても、ワウは効かない", () => {
    expect(benderState(DEFAULT_BENDER, { vertical: 0, horizontal: 0.07 }).wah).toBe(0);
  });

  it("同じ効果を選ぶと、縦と横を入れ替える", () => {
    expect(assignEffect(DEFAULT_BENDER, "horizontal", "pitch")).toMatchObject({ vertical: "wah", horizontal: "pitch" });
    expect(assignEffect(settings({ vertical: null }), "vertical", "wah")).toMatchObject({ vertical: "wah", horizontal: null });
    expect(assignEffect(settings({ horizontal: null }), "vertical", null)).toMatchObject({ vertical: null, horizontal: null });
  });

  it("保存できる形かを確かめる", () => {
    expect(benderSchema.safeParse(DEFAULT_BENDER).success).toBe(true);
    expect(benderSchema.safeParse(settings({ horizontal: "pitch" })).success).toBe(false);
    const amounts = { ...DEFAULT_BENDER.amounts, pitch: { range: 99, sense: 1 } };
    expect(benderSchema.safeParse(settings({ amounts })).success).toBe(false);
  });
});

describe("動き", () => {
  it("上と右がプラスで、端で止まり、戻すとすぐ動く", () => {
    const motion = createBenderMotion();
    motion.move(DEFAULT_BENDER, 100, -1000, 0);
    expect(motion.position()).toEqual({ vertical: 1, horizontal: 0.5 });
    motion.move(DEFAULT_BENDER, 0, 50, 10);
    expect(motion.position().vertical).toBe(0.75);
    motion.reset();
    expect(motion.position()).toEqual({ vertical: 0, horizontal: 0 });
  });

  it("幅が広いほど大きく、速さを上げるほど小さく動かす", () => {
    const at = (range: number, sense: number) => {
      const motion = createBenderMotion();
      motion.move(settings({ amounts: { ...DEFAULT_BENDER.amounts, pitch: { range, sense } } }), 0, -100, 0);
      return motion.position().vertical;
    };
    expect(at(48, 1)).toBeCloseTo(100 / EFFECTS.pitch.travel(48));
    expect(at(48, 1)).toBeLessThan(at(12, 1));
    expect(at(12, 2)).toBe(at(12, 1) * 2);
  });

  it("片方ずつのときは、止まるまで同じ向きだけ動く", () => {
    const motion = createBenderMotion();
    const straight = settings({ straight: true });
    motion.move(straight, 2, -20, 0);
    motion.move(straight, 50, -20, 20);
    expect(motion.position()).toEqual({ vertical: 0.2, horizontal: 0 });
    motion.move(straight, 40, -4, 500);
    expect(motion.position()).toEqual({ vertical: 0.2, horizontal: 0.2 });
  });
});

describe("bendLabel", () => {
  it.each([[0, "0"], [0.04, "0"], [-0.04, "0"], [1.26, "+1.3"], [-12, "−12.0"]])("%s は %s", (value, label) => {
    expect(bendLabel(value)).toBe(label);
  });
});

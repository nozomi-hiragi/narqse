import { describe, expect, it } from "vitest";
import { LEVEL_COUNT, LEVEL_RATES, levelWeight, renderLevels } from "./levels";

const RATE = 44100;
const sine = (frequency: number) =>
  Float32Array.from({ length: 8820 }, (_, i) => Math.sin((2 * Math.PI * frequency * i) / RATE));
const middle = (data: Float32Array) => data.subarray(data.length / 4, (data.length * 3) / 4);
const loudest = (data: Float32Array) => middle(data).reduce((max, value) => Math.max(max, Math.abs(value)), 0);

describe("renderLevels", () => {
  it("段ごとに、1オクターブずつ低い所までを残す", () => {
    for (let level = 1; level <= LEVEL_COUNT; level++) {
      const limit = RATE / 2 / 2 ** level;
      expect(loudest(renderLevels(sine(limit * 0.7))[level - 1]!)).toBeGreaterThan(0.9);
      for (const over of [1.35, 1.8, 2.6]) {
        if (limit * over < RATE / 2) expect(loudest(renderLevels(sine(limit * over))[level - 1]!)).toBeLessThan(0.01);
      }
    }
  });

  it("どの段も、もとの波形と時刻がそろう", () => {
    const data = sine(300);
    renderLevels(data).forEach((level, i) => {
      const step = 1 / LEVEL_RATES[i]!;
      for (let at = 500; at < 1500; at += 97) expect(level[at]).toBeCloseTo(data[at * step]!, 2);
    });
  });
});

describe("levelWeight", () => {
  it("合わせるといつも1で、高くしないときはもとの波形だけ", () => {
    for (let octaves = -4; octaves <= 4; octaves += 0.05) {
      const weights = Array.from({ length: LEVEL_COUNT + 1 }, (_, level) => levelWeight(level, octaves));
      expect(weights.reduce((sum, weight) => sum + weight)).toBeCloseTo(1);
      if (octaves <= 0) expect(weights[0]).toBe(1);
    }
    expect(levelWeight(4, 4)).toBeCloseTo(1);
  });
});

import { describe, expect, it } from "vitest";
import { renderPlucked } from "./plucked";

const RATE = 44100;
const PITCHES = { C1: 32.7, C3: 130.81, C4: 261.63, C6: 1046.5, C8: 4186.01 };

/** ある周波数の成分の強さ（Goertzel）。窓を掛けて、ほかの倍音の影響を減らす。 */
function power(data: Float32Array, frequency: number): number {
  const length = Math.min(data.length, RATE);
  const turn = 2 * Math.cos((2 * Math.PI * frequency) / RATE);
  let a = 0;
  let b = 0;
  for (let i = 0; i < length; i++) {
    const next = data[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length)) + turn * a - b;
    b = a;
    a = next;
  }
  return a * a + b * b - turn * a * b;
}

/** 基音の近く（±50セント）で一番強い所の、指定との差（セント）。 */
function centsOff(data: Float32Array, frequency: number): number {
  let best = { cents: 0, power: 0 };
  for (let cents = -50; cents <= 50; cents++) {
    const value = power(data, frequency * 2 ** (cents / 1200));
    if (value > best.power) best = { cents, power: value };
  }
  return best.cents;
}

describe.each(["piano", "epiano", "guitar", "bell"] as const)("%s", (sound) => {
  it.each(Object.entries(PITCHES))("%s", (_, frequency) => {
    const data = renderPlucked(sound, frequency);
    expect(data.every(Number.isFinite)).toBe(true);
    expect(data.reduce((max, value) => Math.max(max, Math.abs(value)), 0)).toBeCloseTo(0.9);
    expect(data.at(-1)).toBe(0);
    expect(renderPlucked(sound, frequency)).toEqual(data);
    expect(Math.abs(centsOff(data, frequency))).toBeLessThanOrEqual(5);
  });
});

import { describe, expect, it } from "vitest";
import { DRUM_KITS, DRUM_SOUNDS, type DrumSound } from "../core/song";
import { drumSeconds, renderDrum, SAMPLE_RATE } from "./drumKits";

const PEAK_RANGES: Record<DrumSound, [number, number]> = {
  kick: [0.65, 0.75],
  snare: [0.7, 0.85],
  hihat: [0.25, 0.4],
  clap: [0.5, 0.7],
  openhat: [0.25, 0.4],
  tomhigh: [0.6, 0.75],
  tommid: [0.6, 0.75],
  tomlow: [0.6, 0.75],
  rim: [0.4, 0.55],
  crash: [0.35, 0.5],
  ride: [0.25, 0.35],
  cowbell: [0.3, 0.45],
  shaker: [0.18, 0.3],
  noise: [0.25, 0.4],
};

describe.each(DRUM_KITS)("ドラム %s", (kit) => {
  it.each(DRUM_SOUNDS)("%s", (sound) => {
    const data = renderDrum(kit, sound);
    expect(data.every(Number.isFinite)).toBe(true);
    const peak = data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThanOrEqual(PEAK_RANGES[sound][0]);
    expect(peak).toBeLessThanOrEqual(PEAK_RANGES[sound][1]);
    expect(data.at(-1)).toBe(0);
    expect(data.length).toBeLessThanOrEqual(drumSeconds(sound) * SAMPLE_RATE);
    // 2ms以内に鳴り始める
    expect(data.slice(0, Math.floor(SAMPLE_RATE * 0.002)).some((value) => Math.abs(value) > 0.02)).toBe(true);
    expect(renderDrum(kit, sound)).toEqual(data);
  });
});

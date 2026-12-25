import { describe, expect, it } from "vitest";
import { DRUM_KITS, DRUM_SOUNDS, type DrumSound } from "../core/song";
import { DRUM_MAX_SEC, renderDrum, SAMPLE_RATE } from "./drumKits";

const PEAK_RANGES: Record<DrumSound, [number, number]> = {
  kick: [0.65, 0.75],
  snare: [0.7, 0.85],
  hihat: [0.25, 0.4],
  clap: [0.5, 0.7],
};

describe.each(DRUM_KITS)("ドラム %s", (kit) => {
  it.each(DRUM_SOUNDS)("%s", (sound) => {
    const data = renderDrum(kit, sound);
    expect(data.every(Number.isFinite)).toBe(true);
    const peak = data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThanOrEqual(PEAK_RANGES[sound][0]);
    expect(peak).toBeLessThanOrEqual(PEAK_RANGES[sound][1]);
    expect(data.at(-1)).toBe(0);
    expect(data.length).toBeLessThanOrEqual(DRUM_MAX_SEC * SAMPLE_RATE);
    // 2ms以内に鳴り始める
    expect(data.slice(0, Math.floor(SAMPLE_RATE * 0.002)).some((value) => Math.abs(value) > 0.02)).toBe(true);
    expect(renderDrum(kit, sound)).toEqual(data);
  });
});

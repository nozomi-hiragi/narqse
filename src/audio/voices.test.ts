import { describe, expect, it } from "vitest";
import { KEY_PITCHES, PITCHES } from "../core/song";
import { PITCH_FREQUENCIES } from "./timing";
import { cutoffFrequency, TONES } from "./voices";

const cutoffs = Object.values(TONES).flatMap((tone) => ("cutoff" in tone ? [tone.cutoff] : []));

describe("ローパスの周波数", () => {
  it("C3〜C6は、下限を足す前と変わらない", () => {
    for (const cutoff of cutoffs) {
      for (const pitch of KEY_PITCHES) {
        const frequency = PITCH_FREQUENCIES[pitch];
        const before = Math.min(cutoff.max, Math.max(cutoff.min, frequency * cutoff.times));
        expect(cutoffFrequency(cutoff, frequency)).toBe(before);
      }
    }
  });
  it("どの高さでも、基音は通る", () => {
    for (const cutoff of cutoffs) {
      for (const pitch of PITCHES) {
        const frequency = PITCH_FREQUENCIES[pitch];
        expect(cutoffFrequency(cutoff, frequency)).toBeGreaterThanOrEqual(frequency * 1.2);
      }
    }
  });
});

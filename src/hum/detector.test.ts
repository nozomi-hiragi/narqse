import { describe, expect, it } from "vitest";
import { createPitchDetector, type DetectedFrame } from "./detector";
import { renderVoice } from "./synth";

function detect(samples: Float32Array, sampleRate: number, firstFrame = 0): DetectedFrame[] {
  const frames: DetectedFrame[] = [];
  const detector = createPitchDetector(sampleRate, (f) => frames.push(f));
  for (let i = 0; i < samples.length; i += 128) {
    detector.push({ frame: firstFrame + i, samples: samples.subarray(i, i + 128) });
  }
  return frames;
}

const sine = (hz: number, seconds: number, rate: number) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / rate));

describe("createPitchDetector", () => {
  it.each([16000, 44100, 48000, 96000])("%iHzで、高さと大きさを約10msごとに返す", (rate) => {
    for (const hz of [75, 220, 990]) {
      const frames = detect(sine(hz, 0.5, rate), rate, 1000).slice(5);
      for (const f of frames) {
        expect(f.midi).not.toBeNull();
        expect(Math.abs(f.midi! - (69 + 12 * Math.log2(hz / 440)))).toBeLessThan(0.15);
        expect(f.level).toBeCloseTo(0.3 / Math.SQRT2, 1);
      }
      expect((frames[10]!.sample - frames[0]!.sample) / rate).toBeCloseTo(0.1, 2);
    }
  });

  it("sample は窓の真ん中の番号", () => {
    for (const rate of [16000, 48000]) {
      const samples = new Float32Array(rate);
      samples.set(sine(220, 0.5, rate), rate / 2);
      const onset = detect(samples, rate, 5000).find((f) => f.level > 0.1)!;
      expect(Math.abs((onset.sample - 5000) / rate - 0.5)).toBeLessThan(0.012);
    }
  });

  it("声の合成は、基音が弱くてもオクターブを間違えない", () => {
    for (const midi of [45, 57, 69, 81]) {
      const { samples, origin } = renderVoice([{ start: 0, end: 0.6, midi }], { sampleRate: 48000, tempo: 120, seed: midi });
      const frames = detect(samples, 48000).filter((f) => f.sample > origin + 4800 && f.sample < origin + 24000);
      for (const f of frames) expect(Math.abs(f.midi! - midi)).toBeLessThan(0.3);
    }
  });

  it("雑音と無音は高さなし", () => {
    let state = 1;
    const noise = Float32Array.from({ length: 16000 }, () => ((state = (state * 48271) % 2147483647) / 2147483647 - 0.5) * 0.2);
    expect(detect(noise, 16000).filter((f) => f.midi !== null).length).toBeLessThan(3);
    expect(detect(new Float32Array(16000), 16000).every((f) => f.midi === null && f.level === 0)).toBe(true);
  });

  it("番号が飛んだら、前の音を持ち越さない", () => {
    const frames: DetectedFrame[] = [];
    const detector = createPitchDetector(16000, (f) => frames.push(f));
    detector.push({ frame: 0, samples: sine(220, 0.2, 16000) });
    const count = frames.length;
    detector.push({ frame: 80000, samples: new Float32Array(1600) });
    expect(frames.slice(count).every((f) => f.sample > 80000 && f.level === 0)).toBe(true);
  });
});

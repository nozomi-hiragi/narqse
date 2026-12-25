import { describe, expect, it } from "vitest";
import { compressGain } from "./compressor";

const db = (value: number) => 20 * Math.log10(value);

describe("compressGain", () => {
  it("小さい音は、同じだけ持ち上げる", () => {
    expect(db(compressGain(0))).toBeCloseTo(3);
    expect(db(compressGain(0.1))).toBeCloseTo(3);
  });

  it("大きい音ほど下げ、出てくる音の大小は入れ替わらない", () => {
    const levels = Array.from({ length: 80 }, (_, i) => 0.1 * (i + 1));
    for (const [i, level] of levels.entries()) {
      if (i === 0) continue;
      const before = levels[i - 1]!;
      expect(compressGain(level)).toBeLessThanOrEqual(compressGain(before));
      expect(level * compressGain(level)).toBeGreaterThan(before * compressGain(before));
    }
    // 4dB大きくしても、1dBしか大きくならない
    expect(db(compressGain(1)) - db(compressGain(10 ** (4 / 20)))).toBeCloseTo(3);
  });
});

import { describe, expect, it } from "vitest";
import { roundTripSeconds, sliceTake } from "./slice";

describe("roundTripSeconds", () => {
  it("出力と入力の遅れを足す。outputLatencyがなければbaseLatency", () => {
    expect(roundTripSeconds(0.03, 0.01, 0.02)).toBeCloseTo(0.05);
    expect(roundTripSeconds(undefined, 0.01, undefined)).toBe(0.01);
    expect(roundTripSeconds(0, 0, 0)).toBe(0);
    expect(roundTripSeconds(9, 0, 0)).toBe(0.5);
  });
});

describe("sliceTake", () => {
  const chunk = (frame: number, values: number[]) => ({ frame, samples: Float32Array.from(values) });

  it("かたまりをまたいで切り出す", () => {
    const chunks = [chunk(0, [1, 2, 3, 4]), chunk(4, [5, 6, 7, 8])];
    expect([...sliceTake(chunks, 10, 0.2, 0.4)]).toEqual([3, 4, 5, 6]);
  });

  it("届いていない所は無音", () => {
    expect([...sliceTake([chunk(4, [5, 6])], 10, 0.2, 0.6)]).toEqual([0, 0, 5, 6, 0, 0]);
  });
});

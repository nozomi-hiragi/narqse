import { describe, expect, it } from "vitest";
import { SPACES } from "../core/effects";
import { impulseResponse, reverbSec } from "./reverb";

const RATE = 8000;
const energy = (data: Float32Array) => data.reduce((sum, value) => sum + value * value, 0);

describe("impulseResponse", () => {
  it.each(SPACES)("%s は毎回同じで、左右が違い、終わりに向けて消える", (space) => {
    const [left, right] = impulseResponse(space, RATE);
    expect(impulseResponse(space, RATE)).toEqual([left, right]);
    expect(left).not.toEqual(right);
    expect(left).toHaveLength(Math.ceil(RATE * reverbSec(space)));
    const tenth = Math.floor(left!.length / 10);
    expect(energy(left!.subarray(-tenth)) / energy(left!)).toBeLessThan(1e-4);
  });

  it("部屋、ホール、教会の順に長い", () => {
    expect(SPACES.map(reverbSec)).toEqual([...SPACES.map(reverbSec)].sort((a, b) => a - b));
  });
});

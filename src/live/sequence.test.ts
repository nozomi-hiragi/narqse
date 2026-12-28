import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Pitch } from "../core/song";
import { playSequence } from "./sequence";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const log: string[] = [];
  const stop = playSequence(
    [
      { pitches: ["C3", "E3"], start: 0, length: 2 },
      { pitches: ["D3"], start: 2, length: 1 },
    ],
    (pitch: Pitch) => {
      log.push(`${Date.now()} on ${pitch}`);
      return () => log.push(`${Date.now()} off ${pitch}`);
    },
    (index) => log.push(`${Date.now()} step ${index}`),
    Date.now,
  );
  return { log, stop };
};

it("決めた長さどおりに和音を替え、終わったら止める", () => {
  vi.setSystemTime(0);
  const { log } = setup();
  vi.runAllTimers();
  expect(log).toEqual([
    "0 on C3", "0 on E3", "0 step 0", "2000 off C3", "2000 off E3", "2000 on D3", "2000 step 1", "3000 off D3", "3000 step null",
  ]);
});

it("途中で止めると、鳴っている音を切り、次へ進まない", () => {
  vi.setSystemTime(0);
  const { log, stop } = setup();
  vi.advanceTimersByTime(500);
  stop();
  vi.runAllTimers();
  expect(log.slice(3)).toEqual(["500 off C3", "500 off E3"]);
});

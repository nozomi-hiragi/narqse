import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Engine } from "../core/types";
import { listen, pressKey } from "./listen";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const press = { button: 0, pointerId: 1 };
const release = () => window.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));
const engineWith = (canSeek: boolean) => {
  const noteOn = vi.fn(() => () => {});
  return { noteOn, engine: { canSeek: () => canSeek, noteOn } as unknown as Engine };
};

it("短く押しても少し鳴らし、止まったときに1回だけ知らせる", () => {
  const onEnd = vi.fn();
  expect(pressKey(engineWith(true).engine, "C4", "melody", press, onEnd)).toBe(true);
  release();
  expect(onEnd).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(onEnd).toHaveBeenCalledTimes(1);
});

it("次の音名に止められた音は、あとから届く後始末でもう一度知らせない", () => {
  const { engine } = engineWith(true);
  const first = vi.fn();
  const second = vi.fn();
  pressKey(engine, "C4", "melody", press, first);
  release();
  pressKey(engine, "D4", "melody", press, second);
  expect(first).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1000);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
  listen(engine, ["E4"], "melody");
  expect(second).toHaveBeenCalledTimes(1);
});

it("声を録っている間は鳴らさない", () => {
  const { engine, noteOn } = engineWith(false);
  expect(pressKey(engine, "C4", "melody", press)).toBe(false);
  expect(noteOn).not.toHaveBeenCalled();
});

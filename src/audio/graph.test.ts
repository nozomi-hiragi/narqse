import { describe, expect, it } from "vitest";
import { EXAMPLE_SONG } from "../core/song";
import { effectTailSec } from "./graph";

const withDrums = (change: object) => ({
  ...EXAMPLE_SONG,
  mixer: { ...EXAMPLE_SONG.mixer, drums: { ...EXAMPLE_SONG.mixer.drums, ...change } },
});

describe("effectTailSec", () => {
  it("初期値では余韻を足さない", () => {
    expect(effectTailSec(EXAMPLE_SONG)).toBe(0);
  });

  it("響きとやまびこは、消えるまでの長さを足す", () => {
    expect(effectTailSec(withDrums({ reverb: 1 }))).toBe(2);
    // 110BPMの付点8分音符の8回分
    expect(effectTailSec(withDrums({ delay: 50 }))).toBeCloseTo((8 * 3 * 60) / 110 / 4);
  });

  it("響きの場所に合わせて長さが変わる", () => {
    const song = withDrums({ reverb: 50 });
    expect(effectTailSec({ ...song, effects: { ...song.effects, space: "church" } })).toBe(4);
  });

  it("鳴らない列の分は足さない", () => {
    expect(effectTailSec(withDrums({ reverb: 50, mute: true }))).toBe(0);
  });
});

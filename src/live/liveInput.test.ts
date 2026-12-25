import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG } from "../core/song";
import { createLiveInput } from "./liveInput";

function setUp({ recording = true, playing = true, position = 0 as number | null } = {}) {
  const act = vi.fn();
  const hitDrum = vi.fn();
  const input = createLiveInput({
    player: { press: vi.fn(), release: vi.fn(), releasePrefix: vi.fn() },
    engine: { hitDrum, position: () => position, isPlaying: () => playing },
    getSong: () => EXAMPLE_SONG,
    isRecording: () => recording,
    act,
  });
  return { input, act, hitDrum };
}

describe("外から叩くドラム", () => {
  it("記録中は一番近いマスに付け、付いていればそのまま", () => {
    const { input, act, hitDrum } = setUp({ position: 1.6 });
    input.drum("kick");
    input.drum("hihat");
    expect(hitDrum).toHaveBeenCalledTimes(2);
    expect(act.mock.calls).toEqual([["set_drum", { sound: "kick", step: 2, on: true }]]);
  });

  it("曲の終わりに丸まったら先頭に付ける", () => {
    const { input, act } = setUp({ position: 31.7 });
    input.drum("snare");
    expect(act).toHaveBeenCalledWith("set_drum", { sound: "snare", step: 0, on: true });
  });

  it("録音のカウント中と、聞こえていないパターンには付けない", () => {
    for (const position of [-3, null]) {
      const { input, act } = setUp({ position });
      input.drum("clap");
      expect(act).not.toHaveBeenCalled();
    }
  });

  it("記録していなければ鳴らすだけ", () => {
    for (const options of [{ recording: false }, { playing: false }]) {
      const { input, act, hitDrum } = setUp(options);
      input.drum("clap");
      expect(hitDrum).toHaveBeenCalled();
      expect(act).not.toHaveBeenCalled();
    }
  });
});

describe("音を先に作る", () => {
  it("今の列で作る。できない再生機能でも困らない", () => {
    const warm = vi.fn();
    const deps = {
      player: { press: vi.fn(), release: vi.fn(), releasePrefix: vi.fn() },
      engine: { hitDrum: vi.fn(), position: () => null, isPlaying: () => false },
      getSong: () => EXAMPLE_SONG,
      isRecording: () => false,
      act: vi.fn(),
    };
    createLiveInput({ ...deps, engine: { ...deps.engine, warm }, getPart: () => "bass" }).warm(["C3"]);
    expect(warm).toHaveBeenCalledWith("bass", ["C3"]);
    expect(() => createLiveInput(deps).warm(["C3"])).not.toThrow();
  });
});

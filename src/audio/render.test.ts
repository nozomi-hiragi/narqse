import { afterEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_SONG, type Song } from "../core/song";
import { drumSeconds } from "./drumKits";
import { renderSong, TAIL_SEC } from "./render";

describe("書き出しの余韻", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** 書き出しが確保する長さ（秒）。 */
  async function seconds(drums: Song["drums"]): Promise<number> {
    let length = 0;
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        constructor(_channels: number, samples: number) {
          length = samples;
          throw new Error("長さだけを調べる");
        }
      },
    );
    // テンポ120の2小節は4秒
    await expect(renderSong({ ...EXAMPLE_SONG, tempo: 120, drums })).rejects.toThrow("長さだけ");
    return length / 44100;
  }

  it("短い音だけの曲は、今までどおり", async () => {
    expect(await seconds([{ sound: "openhat", step: 0 }])).toBeCloseTo(4 + TAIL_SEC, 3);
  });

  it("長い音を使う曲は、切れないように延ばす", async () => {
    expect(await seconds([{ sound: "crash", step: 31 }])).toBeCloseTo(4 + drumSeconds("crash") + 0.05, 3);
  });
});

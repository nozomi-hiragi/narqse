import { describe, expect, it } from "vitest";
import { encodeWav } from "./wav";

const samples = (bytes: Uint8Array) => Array.from(new Int16Array(bytes.buffer, 44));
const mono = (values: number[]) => encodeWav({ sampleRate: 44100, channels: [new Float32Array(values)] });

describe("encodeWav", () => {
  it("ヘッダーが正しい", () => {
    const bytes = encodeWav({ sampleRate: 44100, channels: [new Float32Array(3), new Float32Array(3)] });
    const view = new DataView(bytes.buffer);
    const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(bytes.length).toBe(44 + 12);
    expect(view.getUint32(4, true)).toBe(36 + 12);
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(12);
  });

  it("値を丸め、範囲外は上限と下限で切る", () => {
    expect(samples(mono([0, 1, -1, 2, -2, 0.5, -0.5, 1.6 / 32767, NaN]))).toEqual([
      0, 32767, -32768, 32767, -32768, 16384, -16384, 2, 0,
    ]);
  });

  it("チャンネルを左右交互に並べる", () => {
    const bytes = encodeWav({
      sampleRate: 8000,
      channels: [new Float32Array([1, 0]), new Float32Array([-1, 1])],
    });
    expect(samples(bytes)).toEqual([32767, -32768, 0, 32767]);
  });

  it("長さが違うチャンネルは受け付けない", () => {
    const channels = [new Float32Array(2), new Float32Array(1)];
    expect(() => encodeWav({ sampleRate: 8000, channels })).toThrow("長さ");
  });
});

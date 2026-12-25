import { describe, expect, it } from "vitest";
import { driveCurve, LIMIT_CEILING, LIMIT_KNEE, LIMIT_RANGE, limitCurve } from "./curves";

/** WaveShaperと同じく、点の間を直線でつないで読む。 */
function read(curve: Float32Array, x: number): number {
  const at = ((Math.max(-1, Math.min(1, x)) + 1) / 2) * (curve.length - 1);
  const i = Math.min(curve.length - 2, Math.floor(at));
  return curve[i]! + (curve[i + 1]! - curve[i]!) * (at - i);
}

describe("limitCurve", () => {
  const limit = (level: number) => read(limitCurve(), level / LIMIT_RANGE);

  it("ふつうの大きさは、そのまま通す", () => {
    for (const level of [-0.79, -0.2, 0, 0.001, 0.5, LIMIT_KNEE]) expect(limit(level)).toBeCloseTo(level, 5);
  });

  it("どれだけ大きくても上限を超えず、大小の順は入れ替わらない", () => {
    let before = 0;
    for (let level = 0; level < 20; level += 0.05) {
      const out = limit(level);
      expect(out).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
      expect(out).toBeGreaterThanOrEqual(before);
      expect(limit(-level)).toBeCloseTo(-out, 5);
      before = out;
    }
  });
});

describe("driveCurve", () => {
  it("無音は無音のままで、仕上がりの大きさを超えない", () => {
    const curve = driveCurve(5, 0.4);
    expect(read(curve, 0)).toBe(0);
    expect(Math.max(...curve)).toBeLessThanOrEqual(0.4);
  });
});

import { describe, expect, it } from "vitest";
import { edgeDirection } from "./useKeymapDrag";

describe("ドラッグ中の自動スクロール", () => {
  const frame = { left: 0, right: 300, top: 100, bottom: 200 };
  it("枠の左右の端に寄せたときだけ、そちらへ動かす", () => {
    expect([10, 150, 290, 320, -20].map((x) => edgeDirection(x, 150, frame))).toEqual([-1, 0, 1, 1, -1]);
    expect(edgeDirection(10, 250, frame)).toBe(0);
  });
});

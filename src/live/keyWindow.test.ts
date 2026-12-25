import { describe, expect, it } from "vitest";
import { PITCHES } from "../core/song";
import { clampLeft, homeLeft, isShown, revealLeft, shownRange, visibleWhites, WHITES } from "./keyWindow";

const names = (left: number, visible: number) => {
  const { first, last } = shownRange(left, visible);
  return [WHITES[first], WHITES[last]];
};

describe("横にスクロールする鍵盤", () => {
  it("最初は、広い画面がC3〜C6、せまい画面がC4から", () => {
    expect(names(homeLeft(0, false), visibleWhites(false))).toEqual(["C3", "C6"]);
    expect(names(homeLeft(0, true), visibleWhites(true))).toEqual(["C4", "F5"]);
  });

  it("端より先には動かない", () => {
    expect(names(clampLeft(-7, 22), 22)).toEqual(["C1", "C4"]);
    expect(names(clampLeft(99, 22), 22)).toEqual(["C5", "C8"]);
  });

  it("範囲は、半分以上見えている白鍵で決める", () => {
    expect(names(14.4, 22)).toEqual(["C3", "C6"]);
    expect(names(14.6, 22)).toEqual(["D3", "D6"]);
  });

  it("弾く高さを四捨五入したオクターブだけ動かす", () => {
    const first = (offset: number) => WHITES[homeLeft(offset, false)];
    expect([0, 5, 12, -18, -24, 24].map(first)).toEqual(["C3", "C3", "C4", "C1", "C1", "C5"]);
  });

  it("どこからでも、弾いた音が見える位置へ動く", () => {
    for (const visible of [11, 22]) {
      for (let left = 0; left <= WHITES.length - visible; left += 0.5) {
        for (const pitch of PITCHES) {
          expect(isShown(pitch, shownRange(revealLeft(left, visible, pitch), visible)), `${left} ${pitch}`).toBe(true);
        }
      }
    }
  });

  it("見えている音では動かない", () => {
    expect(revealLeft(21, 11, "C#4")).toBe(21);
  });
});

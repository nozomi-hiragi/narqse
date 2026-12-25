import { describe, expect, it } from "vitest";
import { BEND_TRAVEL, bendLabel, moveBend } from "./bend";

describe("moveBend", () => {
  it("上へ動かすと高く、下へ動かすと低くなる", () => {
    expect(moveBend(0, -BEND_TRAVEL / 2)).toBe(0.5);
    expect(moveBend(0, BEND_TRAVEL / 2)).toBe(-0.5);
  });

  it("端で止まり、戻すとすぐ動く", () => {
    const top = moveBend(0.9, -BEND_TRAVEL * 5);
    expect(top).toBe(1);
    expect(moveBend(top, BEND_TRAVEL / 4)).toBe(0.75);
  });
});

describe("bendLabel", () => {
  it.each([[0, "0"], [0.04, "0"], [-0.04, "0"], [1.26, "+1.3"], [-12, "−12.0"]])("%s は %s", (value, label) => {
    expect(bendLabel(value)).toBe(label);
  });
});

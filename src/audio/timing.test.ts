import { describe, expect, it } from "vitest";
import { audibleStep, pitchFrequency, planSteps, stepSeconds, type ScheduledStep } from "./timing";

describe("stepSeconds", () => {
  it("120BPMの16分音符は0.125秒", () => {
    expect(stepSeconds(120)).toBe(0.125);
  });
});

describe("planSteps", () => {
  it("先読みの範囲だけを返す", () => {
    const { steps, next } = planSteps({ step: 0, time: 1 }, 1, 120, 32);
    expect(steps).toEqual([{ step: 0, time: 1 }, { step: 1, time: 1.125 }]);
    expect(next).toEqual({ step: 2, time: 1.25 });
  });

  it("ループの継ぎ目で時刻がずれない", () => {
    const { steps } = planSteps({ step: 30, time: 10 }, 10, 120, 32, 0.5);
    expect(steps).toEqual([
      { step: 30, time: 10 },
      { step: 31, time: 10.125 },
      { step: 0, time: 10.25 },
      { step: 1, time: 10.375 },
    ]);
  });

  it("遅れたときは過去の音を飛ばし、拍の位置を保つ", () => {
    const { steps } = planSteps({ step: 0, time: 1 }, 6.05, 120, 32);
    expect(steps[0]).toEqual({ step: 9, time: 6.125 }); // 41ステップ進んで1周している
    expect(steps).toHaveLength(1);
  });

  it("曲を長くすると次の小節へ進み、短くすると曲の中へ戻る", () => {
    expect(planSteps({ step: 31, time: 1 }, 1, 120, 64).steps.map((s) => s.step)).toEqual([31, 32]);
    expect(planSteps({ step: 40, time: 1 }, 1, 120, 32).steps.map((s) => s.step)).toEqual([8, 9]);
  });

  it("わずかな遅れは飛ばさない", () => {
    const { steps } = planSteps({ step: 3, time: 1 }, 1.01, 120, 32);
    expect(steps[0]).toEqual({ step: 3, time: 1 });
  });
});

describe("audibleStep", () => {
  it("時刻が来るまで次のステップにしない", () => {
    const queue: ScheduledStep[] = [{ step: 0, time: 1 }, { step: 1, time: 1.125 }];
    expect(audibleStep(queue, 0.9)).toBeNull();
    expect(audibleStep(queue, 1.1)).toBe(0);
    expect(audibleStep(queue, 1.125)).toBe(1);
    expect(queue).toHaveLength(1);
  });
});

describe("pitchFrequency", () => {
  it("A4は440Hz、C4は約261.6Hz", () => {
    expect(pitchFrequency("A4")).toBe(440);
    expect(pitchFrequency("C4")).toBeCloseTo(261.63, 2);
  });
});

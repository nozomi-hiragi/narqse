import type { Pitch } from "../core/song";

export interface Step {
  pitches: readonly Pitch[];
  /** 頭からの秒と、鳴らす長さ（秒）。 */
  start: number;
  length: number;
}

/**
 * 和音を順に1回鳴らす（試聴用）。時刻は頭から数えるので、進むうちにずれない。
 * onStep には鳴り始めた番号が、終わるとnullが届く。戻り値で途中でも止められ、そのときは届かない。
 */
export function playSequence(
  steps: readonly Step[],
  noteOn: (pitch: Pitch) => () => void,
  onStep: (index: number | null) => void,
  now: () => number = () => performance.now(),
): () => void {
  const begin = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let offs: (() => void)[] = [];
  const silence = () => {
    for (const off of offs) off();
    offs = [];
  };
  const run = (index: number) => {
    silence();
    const step = steps[index];
    if (!step) {
      onStep(null);
      return;
    }
    offs = step.pitches.map(noteOn);
    onStep(index);
    timer = setTimeout(() => run(index + 1), Math.max(0, begin + (step.start + step.length) * 1000 - now()));
  };
  run(0);
  return () => {
    clearTimeout(timer);
    silence();
  };
}

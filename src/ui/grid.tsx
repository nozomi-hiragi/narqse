import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { BEATS_PER_BAR, STEPS_PER_BAR, STEPS_PER_BEAT, type VolumeTarget } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";

export function stepName(step: number): string {
  const bar = Math.floor(step / STEPS_PER_BAR) + 1;
  const beat = (Math.floor(step / STEPS_PER_BEAT) % BEATS_PER_BAR) + 1;
  return `${bar}小節目 ${beat}拍目 ${(step % STEPS_PER_BEAT) + 1}`;
}

export function cellClass(step: number): string {
  if (step % STEPS_PER_BAR === 0) return "cell bar-start";
  if (step % STEPS_PER_BEAT === 0) return "cell beat-start";
  return "cell";
}

export function columns(steps: number) {
  return { gridTemplateColumns: `repeat(${steps}, minmax(0, 1fr))` };
}

export function VolumeSlider({ label, target, value, act }: {
  label: string;
  target: VolumeTarget;
  value: number;
  act: Act;
}) {
  return (
    <label className="control">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => void act("set_volume", { target, volume: Number(event.target.value) })}
      />
      <span className="value">{value}</span>
    </label>
  );
}

export function Ruler({ steps }: { steps: number }) {
  return (
    <div className="row ruler" aria-hidden="true">
      <div className="label" />
      <div className="cells" style={columns(steps)}>
        {Array.from({ length: steps }, (_, step) => (
          <div key={step} className={cellClass(step)}>
            {step % STEPS_PER_BAR === 0
              ? `${step / STEPS_PER_BAR + 1}小節`
              : step % STEPS_PER_BEAT === 0
                ? (step % STEPS_PER_BAR) / STEPS_PER_BEAT + 1
                : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 再生中の列。マスは再描画せず、この要素だけを動かす。 */
export function Playhead({ engine, playing, steps }: { engine: Engine; playing: boolean; steps: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!playing || !element) return;
    let frame = 0;
    const tick = () => {
      const step = engine.currentStep();
      element.style.visibility = step === null ? "hidden" : "visible";
      if (step !== null) element.style.transform = `translateX(${step * 100}%)`;
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      element.style.visibility = "hidden";
    };
  }, [engine, playing]);
  return (
    <div className="playhead-track" aria-hidden="true">
      <div ref={ref} className="playhead" style={{ width: `${100 / steps}%` }} />
    </div>
  );
}

/** マス目全体でTabの止まる場所を1つにし、矢印キーで移動する。 */
export function useRovingGrid(rows: number, cols: number) {
  const [cursor, setCursor] = useState({ row: 0, col: 0 });
  const cellProps = (row: number, col: number) => ({
    "data-row": row,
    "data-col": col,
    tabIndex: cursor.row === row && cursor.col === col ? 0 : -1,
    onFocus: () => setCursor({ row, col }),
  });
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    const move: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const delta = move[event.key];
    if (!delta) return;
    event.preventDefault();
    const row = Math.min(rows - 1, Math.max(0, cursor.row + delta[0]));
    const col = Math.min(cols - 1, Math.max(0, cursor.col + delta[1]));
    event.currentTarget.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)?.focus();
  };
  // マウスで押したマスにフォーカスが残ると、次のSpaceが再生ではなくマスの切り替えになる
  const onMouseDown = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  return { cellProps, gridProps: { onKeyDown, onMouseDown } };
}

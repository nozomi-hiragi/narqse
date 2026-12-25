import type { PointerEvent } from "react";
import { ratioAlong } from "../touch/slide";
import type { Turn } from "../touch/turn";
import type { Box, Layout } from "./touchState";
import { AUTO, SIZES_OF, sizeStores, type Limit, type SizeKind, type Sizes } from "./touchSizes";

/** 動かす幅と、今の大きさの書き方。 */
const ROWS: Record<SizeKind, { label: string; step: number; text(size: number): string }> = {
  whites: { label: "鍵盤の幅", step: 1, text: (size) => `白鍵${size}個` },
  height: { label: "鍵盤の高さ", step: 5, text: (size) => `${size}%` },
  cols: { label: "横の数", step: 1, text: (size) => `${size}個` },
  rows: { label: "縦の数", step: 1, text: (size) => `${size}個` },
  drums: { label: "ドラムの広さ", step: 5, text: (size) => `${size}%` },
};

/** つまみの半分の幅（px）。端まで動かせるように、その分を内側に寄せて測る。 */
const THUMB_HALF = 10;

interface Props {
  layout: Layout;
  turn: Turn;
  box: Box;
  sizes: Sizes;
  limits: Record<SizeKind, Limit>;
  onClose(): void;
}

/** 大きさを変える小さなパネル。下の鍵盤がすぐ変わるのが見えて、そのまま弾ける。 */
export function TouchSizer({ layout, turn, box, sizes, limits, onClose }: Props) {
  const stores = sizeStores(box);
  const kinds = SIZES_OF[layout];
  return (
    <div className="touch-sizer" role="group" aria-label={layout === "pads" ? "パッドの数" : "鍵盤の大きさ"}>
      {kinds.map((kind) => {
        const { label, step, text } = ROWS[kind];
        const { min, max } = limits[kind];
        // 白鍵の数は、右へ動かすと鍵が広くなるように逆にする
        const flip = (value: number) => (kind === "whites" ? min + max - value : value);
        const value = flip(sizes[kind]);
        const change = (next: number) => stores[kind].set(flip(Math.min(max, Math.max(min, next))));
        // 画面の中で回すと、指の向きを取り違えるブラウザがあるので、つまみは自分で追う
        const follow = (event: PointerEvent<HTMLElement>) => {
          const ratio = ratioAlong(turn, event.currentTarget.getBoundingClientRect(), { x: event.clientX, y: event.clientY }, THUMB_HALF);
          change(min + Math.round((ratio * (max - min)) / step) * step);
        };
        return (
          <div key={kind} className="touch-sizer-row">
            <span>{label}</span>
            <button type="button" aria-label={`${label}を減らす`} disabled={value <= min} onClick={() => change(value - step)}>−</button>
            <div
              className="touch-sizer-track"
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                follow(event);
              }}
              onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && follow(event)}
            >
              <input
                type="range"
                aria-label={label}
                aria-valuetext={text(sizes[kind])}
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(event) => change(Number(event.target.value))}
              />
            </div>
            <button type="button" aria-label={`${label}を増やす`} disabled={value >= max} onClick={() => change(value + step)}>＋</button>
            <output>{text(sizes[kind])}</output>
          </div>
        );
      })}
      <div className="touch-sizer-foot">
        <button type="button" onClick={() => kinds.forEach((kind) => stores[kind].set(AUTO))}>初期値に戻す</button>
        <button type="button" onClick={onClose}>閉じる</button>
      </div>
    </div>
  );
}

import { useLayoutEffect, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { sectionStore, type Section } from "./layoutState";
import "./fold.css";

/** 開け閉めの動きの長さ。 */
const MOVE_MS = 250;

/**
 * 打ち込み画面の1段。開いていないときは細く縮めて、どこを押しても開く。
 * 閉じている間は inert にして、押した場所の音が変わったり、Tabで止まったりしないようにする。
 */
export function Fold({ section, open, title, className, span, tools, volume, children }: {
  section: Section;
  open: boolean;
  title: string;
  className: string;
  /** 閉じたときに出す行の数。多いほど、1行を細くする。 */
  span?: number;
  /** 見出しの右に並べる操作。 */
  tools: ReactNode;
  /** 右端に置く音量。 */
  volume: ReactNode;
  children: ReactNode;
}) {
  const openThis = (event: MouseEvent<HTMLElement>) => {
    // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
    if (event.detail !== 0 && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    sectionStore.set(section);
  };
  return (
    <section
      className={`panel fold ${className}`}
      style={span === undefined ? undefined : { "--span": span } as CSSProperties}
      data-mini={!open || undefined}
      data-hint={open ? undefined : `押すと、${title}の段が開きます。`}
      aria-labelledby={`fold-${section}`}
      onClick={open ? undefined : openThis}
    >
      <div className="panel-head">
        <h2>
          <button type="button" id={`fold-${section}`} className="fold-title" aria-expanded={open} aria-controls={`fold-body-${section}`}>
            {title}
          </button>
        </h2>
        <div className="fold-tools" inert={!open}>{tools}</div>
        <div className="fold-volume" inert={!open}>{volume}</div>
      </div>
      <div className="fold-body" id={`fold-body-${section}`} inert={!open}>{children}</div>
    </section>
  );
}

/** 開くときに、見せたい行を真ん中に保つ関数。スクロールする要素ごとに登録する。 */
export const centering = new WeakMap<Element, () => void>();

/** 段の大きさ。--row-h は行の高さ、--out-h は閉じたときに隠す行の高さ。 */
interface Size {
  height: number;
  row: string;
  out: string;
}
const scrollerOf = (fold: HTMLElement) => fold.querySelector<HTMLElement>(".scroll")!;
const foldsOf = () => [...document.querySelectorAll<HTMLElement>(".fold")];
function sizeOf(fold: HTMLElement): Size {
  const style = getComputedStyle(fold);
  return {
    height: scrollerOf(fold).getBoundingClientRect().height,
    row: style.getPropertyValue("--row-h"),
    out: style.getPropertyValue("--out-h"),
  };
}

const before = new Map<HTMLElement, Size>();
// 画面が変わる前の大きさを覚えておき、そこから動かす
sectionStore.subscribe(() => {
  before.clear();
  for (const fold of foldsOf()) before.set(fold, sizeOf(fold));
});
let moving: Animation[] = [];

/** 段を開け閉めしたとき、マス目の高さを前の高さからなめらかに変える。 */
export function useFoldMotion(section: Section): void {
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const animation of moving) animation.cancel();
    moving = [];
    const folds = foldsOf();
    for (const fold of folds) delete fold.dataset.moving;
    // 1つを動かし始めるとほかの高さも変わるので、先に全部測る
    const moves = folds.flatMap((fold) => {
      const from = before.get(fold);
      return from ? [{ fold, from, to: sizeOf(fold) }] : [];
    });
    before.clear();
    if (moves.length === 0) return;
    const timing = { duration: MOVE_MS, easing: "ease" };
    for (const { fold, from, to } of moves) {
      fold.dataset.moving = "";
      moving.push(
        fold.animate({ "--row-h": [from.row, to.row], "--out-h": [from.out, to.out] }, timing),
        scrollerOf(fold).animate({ height: [`${from.height}px`, `${to.height}px`] }, timing),
      );
    }
    const opened = folds.find((fold) => !fold.hasAttribute("data-mini"));
    const center = opened && centering.get(scrollerOf(opened));
    let frame = 0;
    const follow = () => {
      center?.();
      frame = requestAnimationFrame(follow);
    };
    follow();
    const [first] = moving;
    first!.onfinish = () => {
      cancelAnimationFrame(frame);
      moving = [];
      for (const fold of folds) delete fold.dataset.moving;
      center?.();
    };
    first!.oncancel = () => cancelAnimationFrame(frame);
  }, [section]);
}

/** 名前の列の幅を、開いている段の一番長い名前に合わせる。content は、名前が変わると変わる値。 */
export function useLabelWidth(ref: RefObject<HTMLElement | null>, open: boolean, content: string): void {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!open || !root) return;
    const editors = root.closest<HTMLElement>(".editors");
    const fit = () => {
      const widths = [...root.querySelectorAll<HTMLElement>(".body .label")].map((label) => {
        const parts = [...label.children].map((part) => part.getBoundingClientRect().width).filter((width) => width > 0);
        const { paddingLeft, columnGap } = getComputedStyle(label);
        return parts.reduce((sum, width) => sum + width, parseFloat(paddingLeft) + (parseFloat(columnGap) || 0) * (parts.length - 1));
      });
      editors?.style.setProperty("--label", `${Math.ceil(Math.max(0, ...widths)) + 8}px`);
    };
    fit();
    // 画面の幅が変わると、字の大きさも変わる
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [ref, open, content]);
}

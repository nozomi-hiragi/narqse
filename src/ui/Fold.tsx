import { useLayoutEffect, type MouseEvent, type ReactNode, type RefObject } from "react";
import { editorStore, openSection, type Section } from "./layoutState";
import "./fold.css";

/** 開け閉めの動きの長さ。 */
const MOVE_MS = 250;

/**
 * 打ち込み画面の1段。開いていないときは細く縮めて、どこを押しても開く。
 * 閉じている間は inert にして、押した場所の音が変わったり、Tabで止まったりしないようにする。
 */
export function Fold({ section, open, title, className, tools, children }: {
  section: Section;
  open: boolean;
  title: string;
  className: string;
  /** 見出しの右に並べる操作。 */
  tools: ReactNode;
  children: ReactNode;
}) {
  const openThis = (event: MouseEvent<HTMLElement>) => {
    // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
    if (event.detail !== 0 && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    openSection(section);
  };
  return (
    <section
      className={`panel fold ${className}`}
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
      </div>
      <div className="fold-body" id={`fold-body-${section}`} inert={!open}>{children}</div>
    </section>
  );
}

const rowsOf = () => [...document.querySelectorAll<HTMLElement>(".fold .body")];
const heights = new WeakMap<HTMLElement, number>();
// 画面が変わる前の高さを覚えておき、そこから動かす
editorStore.subscribe(() => {
  if (typeof document === "undefined") return;
  for (const body of rowsOf()) heights.set(body, body.getBoundingClientRect().height);
});

/** 段を開け閉めしたとき、マス目の高さを前の高さからなめらかに変える。 */
export function useFoldMotion(section: Section): void {
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bodies = rowsOf();
    for (const body of bodies) {
      body.getAnimations().forEach((animation) => animation.cancel());
      delete body.dataset.moving;
    }
    // 1つを動かし始めるとほかの高さも変わるので、先に全部測る
    const moves = bodies.map((body) => {
      const scroller = body.closest<HTMLElement>(".scroll");
      const from = heights.get(body);
      heights.delete(body);
      return { body, scroller, top: scroller?.scrollTop ?? 0, from, to: body.getBoundingClientRect().height };
    });
    for (const { body, scroller, top, from, to } of moves) {
      if (from === undefined || Math.abs(from - to) < 1) continue;
      body.dataset.moving = "";
      const animation = body.animate({ height: [`${from}px`, `${to}px`] }, { duration: MOVE_MS, easing: "ease" });
      animation.onfinish = () => {
        delete body.dataset.moving;
        // 低い間に詰まったスクロールを、開いたときの位置に戻す
        if (scroller) scroller.scrollTop = top;
      };
    }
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

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Pitch } from "../core/song";
import { clampLeft, homeLeft, revealLeft, shownRange, visibleWhites, WHITES } from "../live/keyWindow";

/** ◀▶で動く白鍵の数（1オクターブ）。 */
const STEP = 7;
/** 端とみなす誤差。 */
const EDGE = 0.05;

/**
 * 鍵盤の横スクロール。keys は枠（親）の中で横に長い要素。offset は弾く高さで、オクターブが変わると追いかける。
 * pressing は指やマウスで押している間で、そのときは勝手に動かさない。
 */
export function useKeyScroll(narrow: boolean, offset: number, pressing: () => boolean) {
  const keys = useRef<HTMLDivElement>(null);
  const visible = visibleWhites(narrow);
  /** 左端の位置（白鍵の数）。幅が変わったり隠れたりしても、これに戻す。 */
  const left = useRef(homeLeft(0, narrow));
  /** ◀▶で向かっている先。続けて押したら、そこから数える。 */
  const goal = useRef<number | null>(null);
  /** 位置を合わせたときの幅。これと違う間のscrollは、幅の変化によるものなので覚えない。 */
  const width = useRef(0);
  const [view, setView] = useState(() => viewAt(left.current, visible));

  const update = () => {
    const next = viewAt(left.current, visible);
    setView((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  };
  const whiteWidth = () => (keys.current?.offsetWidth ?? 0) / WHITES.length;

  const scrollTo = (next: number, behavior: ScrollBehavior = "instant") => {
    const frame = keys.current?.parentElement;
    const target = clampLeft(next, visible);
    goal.current = behavior === "smooth" ? target : null;
    if (behavior !== "smooth") {
      left.current = target;
      update();
    }
    // 隠れている間は、出たときに left へ合わせる
    if (frame && frame.clientWidth > 0) frame.scrollTo({ left: target * whiteWidth(), behavior });
  };

  const latest = useRef({ scrollTo, update, pressing });
  latest.current = { scrollTo, update, pressing };

  useLayoutEffect(() => {
    const element = keys.current!;
    const frame = element.parentElement!;
    const apply = () => {
      width.current = element.offsetWidth;
      if (width.current === 0) return;
      latest.current.scrollTo(left.current);
    };
    const onScroll = () => {
      if (element.offsetWidth !== width.current || width.current === 0) return;
      left.current = frame.scrollLeft / (width.current / WHITES.length);
      if (goal.current !== null && Math.abs(left.current - goal.current) < EDGE) goal.current = null;
      latest.current.update();
    };
    // 手で動かしたら、◀▶の行き先は忘れる
    const onWheel = () => (goal.current = null);
    apply();
    latest.current.update();
    const observer = new ResizeObserver(apply);
    observer.observe(element);
    frame.addEventListener("scroll", onScroll);
    frame.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      observer.disconnect();
      frame.removeEventListener("scroll", onScroll);
      frame.removeEventListener("wheel", onWheel);
    };
  }, [visible]);

  const octaves = homeLeft(offset, narrow);
  const home = useRef(offset);
  useEffect(() => {
    const before = homeLeft(home.current, narrow);
    home.current = offset;
    // 半音だけの変化では動かさない。幅が変わっただけのときも動かさない
    if (before !== octaves && !latest.current.pressing()) latest.current.scrollTo(octaves);
  }, [offset, narrow, octaves]);

  return {
    keys,
    ...view,
    /** 1オクターブ動かす。 */
    step(direction: -1 | 1): void {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollTo((goal.current ?? left.current) + direction * STEP, smooth ? "smooth" : "instant");
    },
    /** 見えていない音なら、見える所まで動かす。 */
    reveal(pitch: Pitch): void {
      if (pressing()) return;
      const next = revealLeft(left.current, visible, pitch);
      if (next !== left.current) scrollTo(next);
    },
  };
}

/** 画面の表示に使う分だけ。これが変わらなければ描き直さない。 */
function viewAt(left: number, visible: number) {
  return {
    ...shownRange(left, visible),
    atStart: left <= EDGE,
    atEnd: left >= WHITES.length - visible - EDGE,
  };
}

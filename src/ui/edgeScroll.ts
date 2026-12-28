/** ドラッグ中に端へ寄せたとき、画面を少しずつ動かす。moved は、動いたあとに呼ぶ。 */
export function createEdgeScroll(moved: () => void) {
  let frame = 0;
  let scroller: HTMLElement | null = null;
  let point = { x: 0, y: 0 };
  const EDGE_PX = 24;
  const SPEED = 7;
  const push = (at: number, from: number, to: number) =>
    at < from + EDGE_PX ? -SPEED : at > to - EDGE_PX ? SPEED : 0;
  const tick = () => {
    frame = 0;
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const label = scroller.querySelector<HTMLElement>(".body .label")?.offsetWidth ?? 0;
    const { scrollLeft, scrollTop } = scroller;
    scroller.scrollLeft += push(point.x, box.left + label, box.left + scroller.clientWidth);
    scroller.scrollTop += push(point.y, box.top + 18, box.top + scroller.clientHeight);
    if (scroller.scrollLeft !== scrollLeft || scroller.scrollTop !== scrollTop) moved();
    frame = requestAnimationFrame(tick);
  };
  return {
    at(element: HTMLElement | null, x: number, y: number) {
      scroller = element;
      point = { x, y };
      if (!frame) frame = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      scroller = null;
    },
  };
}

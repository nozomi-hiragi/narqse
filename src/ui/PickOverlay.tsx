// 音程モードの画面の部品。マス目に重ねる表示と、光る行を追いかける動き。
import { useEffect, useRef, useState, type RefObject } from "react";
import { pitchName, solfege, type Pitch } from "../core/song";
import type { PitchListener, PitchState } from "../hum/listener";
import { showRow } from "./grid";
import { createStore, useStore } from "./store";
import "./pick.css";

const MAX_OCTAVE = 3;
/** 低い声でも音域に入れられるよう、拾った高さに足すオクターブの数。 */
export const octaveStore = createStore<number>(0, "narqse:pick-octave", (text) => {
  const value = Number(text);
  return Number.isInteger(value) && Math.abs(value) <= MAX_OCTAVE ? value : null;
});

/** 曲の再生中も高さを拾うか。スピーカーの音を拾わないように、選んでいなければ休む。 */
export const pickWhilePlayingStore = createStore<boolean>(false, "narqse:pick-while-playing", (text) => text === "true");

/** 自分でスクロールしたあと、勝手に動かさない時間。 */
const PAUSE_MS = 1500;
/** 指を離したあとの、惰性のスクロールを見分ける間隔。 */
const GLIDE_MS = 200;
const NOTICE_MS = 3000;

/** 触っているか、自分でスクロールしたばかりかを調べる。 */
function useHands(ref: RefObject<HTMLElement | null>) {
  const held = useRef(false);
  const movedAt = useRef(-Infinity);
  // 離したときに描き直して、止めていた行の増減を反映する
  const [, setReleases] = useState(0);
  useEffect(() => {
    const element = ref.current!;
    const moved = () => (movedAt.current = performance.now());
    const release = () => {
      if (!held.current) return;
      held.current = false;
      setReleases((count) => count + 1);
    };
    // 指はスクロールが始まると pointercancel になるので、touch の方で数える
    const onTouchStart = () => (held.current = true);
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length === 0) release();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      held.current = true;
      // スクロールバーを押したときは、要素そのものが対象になる
      if (event.target === element) moved();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerType === "mouse") release();
    };
    const onScroll = () => {
      if (performance.now() - movedAt.current < GLIDE_MS) moved();
    };
    const events = [
      ["wheel", moved], ["touchmove", moved], ["scroll", onScroll], ["touchstart", onTouchStart], ["pointerdown", onPointerDown],
    ] as const;
    for (const [name, handler] of events) element.addEventListener(name, handler as EventListener, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    return () => {
      for (const [name, handler] of events) element.removeEventListener(name, handler as EventListener);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
    };
  }, [ref]);
  return { held, busy: () => held.current || performance.now() - movedAt.current < PAUSE_MS };
}

/** 手が離れてから run する。戻り値で取りやめる。 */
function whenFree(busy: () => boolean, run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = () => {
    if (busy()) timer = setTimeout(attempt, 200);
    else run();
  };
  attempt();
  return () => clearTimeout(timer);
}

/**
 * 光る行が見えるように、縦の位置を動かす。
 * 返す shown は行の出し入れに使う高さで、触っている間は変えない（指の下の行がずれないように）。
 */
export function usePickFollow(
  ref: RefObject<HTMLDivElement | null>,
  lit: Pitch | null,
  /** 行の出し方が変わると変わる値。 */
  rows: boolean,
): Pitch | null {
  const { held, busy } = useHands(ref);
  const shown = useRef(lit);
  if (!held.current) shown.current = lit;

  useEffect(() => {
    if (!lit) return;
    return whenFree(busy, () => {
      const scroller = ref.current;
      const row = scroller?.querySelector<HTMLElement>(".row[data-lit]");
      if (scroller && row) showRow(scroller, row);
    });
  }, [lit, rows]);

  return shown.current;
}

/** マス目の上に小さく重ねる、拾った音の名前とオクターブ。失敗などの知らせもここに出す。 */
export function PickOverlay({ listener, state, lit, missed, onMissedEnd, resting }: {
  listener: PitchListener;
  state: PitchState;
  lit: Pitch | null;
  /** 拾う前にマスを押した回数。0なら出さない。 */
  missed: number;
  onMissedEnd(): void;
  /** 再生中なので、拾うのを休んでいる。 */
  resting: boolean;
}) {
  const octave = useStore(octaveStore);
  useEffect(() => {
    if (!missed) return;
    const timer = setTimeout(onMissedEnd, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [missed, onMissedEnd]);

  const button = (step: number, text: string, label: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={Math.abs(octave + step) > MAX_OCTAVE}
      onClick={(event) => {
        if (event.detail !== 0) event.currentTarget.blur();
        octaveStore.set(octave + step);
      }}
    >
      {text}
    </button>
  );

  return (
    <div className="pick">
      {state.phase !== "off" && (
        <div className="pick-badge" role="group" aria-label="拾った高さ">
          <span className="pick-name" title={lit ? pitchName(lit) : undefined}>
            {state.phase === "preparing" ? "準備中" : lit ? <>{solfege(lit)} <small>{lit}</small></> : resting ? "休み中" : "…"}
          </span>
          <span className="pick-octave">オクターブ{octave ? (octave > 0 ? `+${octave}` : octave) : ""}</span>
          {button(-1, "▼", "1オクターブ下げる")}
          {button(1, "▲", "1オクターブ上げる")}
        </div>
      )}
      {state.message !== null ? (
        <p className="pick-message" role="alert">
          {state.message}
          <button type="button" onClick={listener.dismiss}>閉じる</button>
        </p>
      ) : missed > 0 && <p className="pick-message" role="status">{resting ? "再生中は拾いません。「再生中も拾う」で変えられます" : "まだ音が拾えていません。声を出してみてください"}</p>}
    </div>
  );
}

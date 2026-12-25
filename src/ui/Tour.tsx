import { useEffect, useRef, useState } from "react";
import { markTourSeen, shouldShowTour } from "./tourState";

const OPEN_EVENT = "narqse:open-tour";

/** 案内をもう一度出す。ヘルプから呼ぶ。 */
export function openTour(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

// 起動中に曲が保存される前の状態で決めたいので、読み込んだ時点で調べる
const firstVisit = shouldShowTour();

/** 初めての人への短い案内。画面に重ねないので、出したままでも操作できる。 */
export function Tour() {
  const [open, setOpen] = useState(firstVisit);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const show = () => {
      setOpen(true);
      // 描いてから見える所へ動かす
      requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "nearest" }));
    };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  if (!open) return null;
  return (
    <aside ref={ref} className="tour" aria-labelledby="tour-title">
      <div className="tour-head">
        <h2 id="tour-title">はじめての方へ</h2>
        <button
          type="button"
          onClick={() => {
            markTourSeen();
            setOpen(false);
          }}
        >
          閉じる
        </button>
      </div>
      <ol>
        <li>「再生」を押すと、見本の曲が流れます。</li>
        <li>ドラムの空いたマスを押して、音を1つ足してみましょう。</li>
        <li>メロディの空いたマスを押すと、音符を置けます。</li>
        <li>困ったら「ヘルプ」を開いてください。</li>
      </ol>
    </aside>
  );
}

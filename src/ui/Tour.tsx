import { useCompact } from "./layoutState";
import { createStore, useStore } from "./store";
import { markTourSeen, shouldShowTour } from "./tourState";
import { useUiAction } from "./uiActions";
import "./header.css";

// 起動中に曲が保存される前の状態で決めたいので、読み込んだ時点で調べる
const openStore = createStore<boolean>(shouldShowTour());

const STEPS = [
  "「再生」を押すと、見本の曲が流れます。",
  "ドラムの空いたマスを押して、音を1つ足してみましょう。",
  "細くなっている段を押すと、その段が開きます。メロディには音符を置けます。",
  "困ったら、上の「ヘルプ」を開いてください。",
];
const SHORT_STEPS = ["「再生」で見本の曲が流れます。", "空いたマスを押すと、音が入ります。", "細い段を押すと、その段が開きます。", "使い方は「☰」の中のヘルプへ。"];

/** 初めての人への短い案内。隅に小さく重ねるので、出したままでも操作できる。 */
export function Tour() {
  const open = useStore(openStore);
  const compact = useCompact();
  useUiAction("tour", () => openStore.set(true));

  if (!open) return null;
  return (
    <aside className="tour" aria-labelledby="tour-title">
      <div className="tour-head">
        <h2 id="tour-title">はじめての方へ</h2>
        <button
          type="button"
          onClick={() => {
            markTourSeen();
            openStore.set(false);
          }}
        >
          閉じる
        </button>
      </div>
      <ol>
        {(compact ? SHORT_STEPS : STEPS).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </aside>
  );
}

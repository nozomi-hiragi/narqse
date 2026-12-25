import { useEffect, useState } from "react";

/** 乗せた所の説明。内側の部品に説明がなければ、外側のものを出す。 */
function hintOf(target: EventTarget | null): string {
  const element = target instanceof Element ? target.closest<HTMLElement>("[data-hint], [title]") : null;
  return element?.dataset.hint ?? element?.title ?? "";
}

/** マウスを乗せた所や、Tabで選んだ所の説明を1行で出す。読み上げはボタンの名前で足りるので隠す。 */
export function HintLine() {
  const [hint, setHint] = useState("");
  useEffect(() => {
    const show = (event: Event) => setHint(hintOf(event.target));
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
    };
  }, []);
  return (
    <span className="hint-line" aria-hidden="true">
      <span className="for-mouse">{hint || "ボタンなどにマウスを乗せると、ここに説明が出ます。"}</span>
    </span>
  );
}

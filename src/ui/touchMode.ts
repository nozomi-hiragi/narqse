/** タッチで弾く画面の、開け閉め。 */
import { useEffect, useState } from "react";
import { getLiveInput } from "../live/liveInput";
import { setAudioSession } from "../touch/guard";

/** 戻るボタンで閉じるために積んだ、履歴の目印。 */
const MARK = "narqseTouch";

export function useTouchMode() {
  const [open, setOpen] = useState(false);

  const finish = () => {
    setAudioSession("auto");
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    setOpen(false);
  };

  /** 音と全画面には利用者の操作が要るので、クリックの処理の中から直接呼ぶ。 */
  const show = () => {
    setAudioSession("playback");
    getLiveInput()?.unlock();
    // iPhoneのように対応していない所もある
    void document.documentElement.requestFullscreen?.()?.catch(() => {});
    if (!history.state?.[MARK]) history.pushState({ [MARK]: true }, "");
    setOpen(true);
  };

  /** Safariでは戻る操作に何秒もかかることがあるので、先に閉じてから、積んだ分を片付ける。 */
  const close = () => {
    finish();
    if (history.state?.[MARK]) history.back();
  };

  // 戻るボタンや端のスワイプでは、ページを離れずに閉じる
  useEffect(() => {
    if (!open) return;
    window.addEventListener("popstate", finish);
    return () => window.removeEventListener("popstate", finish);
  }, [open]);

  return { open, show, close };
}

import { useCallback, useRef, useSyncExternalStore } from "react";
import type { UpdatePhase, Updates } from "../pwa/updates";
import { useUiAction } from "./uiActions";

const TEXT: Record<UpdatePhase, string> = {
  idle: "新しい版があるか、確かめられます。",
  checking: "確認しています…",
  downloading: "新しい版を取り込んでいます…",
  latest: "今の版が最新です。",
  ready: "新しい版があります。",
  applying: "更新しています…",
  offline: "確認できませんでした。インターネットにつながっているか、確かめてください。",
  failed: "新しい版を取り込めませんでした。公開の途中かもしれないので、数分たってからもう一度ためしてください。",
  unavailable: "開発中の画面では、更新は使えません。",
};

export function useUpdateState(updates: Updates) {
  return useSyncExternalStore(
    useCallback((listener: () => void) => updates.subscribe(listener), [updates]),
    () => updates.getState(),
  );
}

/** 今の状態と、次にできること。「更新」と「Narqseについて」の両方に出す。 */
export function UpdateStatus({ updates }: { updates: Updates }) {
  const { phase, message } = useUpdateState(updates);
  return (
    <div className="update-status">
      <p role="status">{TEXT[phase]}</p>
      {phase === "ready" && (
        <p className="hint">
          ページを開き直して、新しい版にします。曲は保存されます。「元に戻す」の履歴と、スマホやAIとの接続は切れます。
        </p>
      )}
      {message !== null && <p role="alert">{message}</p>}
      {phase === "ready" && <button type="button" onClick={() => void updates.apply()}>更新する</button>}
      {phase === "idle" && <button type="button" onClick={() => void updates.check()}>更新を確認</button>}
      {(phase === "latest" || phase === "offline" || phase === "failed") && (
        <button type="button" onClick={() => void updates.check()}>もう一度確認する</button>
      )}
    </div>
  );
}

/** 「更新」の画面。開いたときに、新しい版を確かめる。 */
export function UpdateDialog({ updates }: { updates: Updates }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useUiAction("update", () => {
    dialogRef.current?.showModal();
    if (updates.getState().phase !== "ready") void updates.check();
  });
  return (
    <dialog ref={dialogRef} className="connect" aria-labelledby="update-title">
      <div className="connect-head">
        <h2 id="update-title">更新</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <UpdateStatus updates={updates} />
    </dialog>
  );
}

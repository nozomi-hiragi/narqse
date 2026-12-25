import { useRef, useState } from "react";
import type { Installer } from "../pwa/install";
import { useUiAction } from "./uiActions";

/** 「アプリとして入れる」。ブラウザの確認が出せないときは、手順を見せる。 */
export function InstallDialog({ installer }: { installer: Installer }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [way, setWay] = useState<"ios" | "mac">("ios");
  useUiAction("install", () => {
    const current = installer.getWay();
    // ブラウザの確認は、クリックの処理の中から直接呼ばないと出ない
    if (current === "prompt") void installer.prompt().catch(() => {});
    if (current !== "ios" && current !== "mac") return;
    setWay(current);
    dialogRef.current?.showModal();
  });
  return (
    <dialog ref={dialogRef} className="connect" aria-labelledby="install-title">
      <div className="connect-head">
        <h2 id="install-title">アプリとして入れる</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      {way === "ios" ? (
        <ol>
          <li>Safariの共有ボタンを押します（見当たらなければ「…」の中にあります）。</li>
          <li>「ホーム画面に追加」を押します。</li>
          <li>「追加」を押します。</li>
        </ol>
      ) : (
        <ol>
          <li>Safariの上のメニューで「ファイル」を開きます。</li>
          <li>「Dockに追加」を押します。</li>
        </ol>
      )}
      <p className="hint">
        入れたアプリには、今のブラウザの曲が引き継がれないことがあります。続きを作るときは、先に「曲をファイルに書き出す」で保存し、アプリで読み込んでください。
      </p>
    </dialog>
  );
}

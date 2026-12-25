import { useRef, useState } from "react";
import { BUILD_INFO, REPOSITORY, type Licenses } from "../about";
import type { Updates } from "../pwa/updates";
import { useUiAction } from "./uiActions";
import { UpdateStatus } from "./UpdateDialog";
import "./about.css";

/** 「Narqseについて」の画面。ライセンスの全文は長いので、開いたときに読み込む。 */
export function AboutDialog({ updates }: { updates: Updates }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [licenses, setLicenses] = useState<Licenses | null>(null);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setFailed(false);
    try {
      const response = await fetch(new URL("licenses.json", document.baseURI));
      if (!response.ok) throw new Error(String(response.status));
      setLicenses((await response.json()) as Licenses);
    } catch {
      setFailed(true);
    }
  };
  useUiAction("about", () => {
    dialogRef.current?.showModal();
    if (!licenses) void load();
  });

  const { version, commit, date } = BUILD_INFO;
  return (
    <dialog ref={dialogRef} className="help about" aria-labelledby="about-title">
      <div className="help-head">
        <h2 id="about-title">Narqseについて</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <div className="help-body" tabIndex={0} role="region" aria-label="Narqseについての内容">
        <dl>
          <dt>バージョン</dt>
          <dd>{version}</dd>
          {commit !== null && (
            <>
              <dt>ビルド</dt>
              <dd>
                <a href={`${REPOSITORY}/commit/${commit}`} target="_blank" rel="noopener noreferrer">{commit}</a>
                {date !== null && `（${date}）`}
              </dd>
            </>
          )}
          <dt>更新</dt>
          <dd>
            <UpdateStatus updates={updates} />
          </dd>
          <dt>ソースコード</dt>
          <dd>
            <a href={REPOSITORY} target="_blank" rel="noopener noreferrer">GitHubで見る</a>
          </dd>
        </dl>
        {licenses?.app != null && (
          <details>
            <summary>Narqseのライセンス</summary>
            <pre>{licenses.app}</pre>
          </details>
        )}
        <h3>使っているソフトウェア</h3>
        {licenses === null && !failed && <p role="status">読み込んでいます…</p>}
        {failed && (
          <p role="alert">
            一覧を読み込めませんでした。 <button type="button" onClick={() => void load()}>もう一度読み込む</button>
          </p>
        )}
        {licenses?.libraries.map(({ name, version: number, license, text }) => (
          <details key={name + number}>
            <summary>
              {name} {number} <small>{license}</small>
            </summary>
            <pre>{text}</pre>
          </details>
        ))}
      </div>
    </dialog>
  );
}

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { SongLibrary, SongSummary } from "../storage/library";
import { FILE_EXTENSION, NAME_MAX } from "../storage/songfile";
import "./songs.css";

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** 「曲」のボタンと、曲の一覧の画面。 */
export function SongsDialog({ songs }: { songs: SongLibrary }) {
  const { name, notice } = useSyncExternalStore(
    useCallback((listener: () => void) => songs.subscribeLibrary(listener), [songs]),
    () => songs.getState(),
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState<{ id: string; mode: "rename" | "delete" } | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  /** 操作して、結果や失敗の理由を画面に出す。 */
  const run = async (action: () => void | string | Promise<string | void>) => {
    setBusy(true);
    setMessage("");
    try {
      setMessage((await action()) ?? "");
      setEditing(null);
    } catch (cause) {
      setMessage(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const download = (id: string) =>
    run(async () => {
      const { filename, text, warning } = await songs.exportFile(id);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return warning ?? `「${filename}」に書き出しました（声の録音も入っています）。`;
    });

  const row = ({ id, name: songName, current, broken }: SongSummary) => {
    const mode = editing?.id === id ? editing.mode : null;
    return (
      <li key={id} data-current={current}>
        {mode === "rename" ? (
          <form
            className="songs-row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => songs.rename(id, draft));
            }}
          >
            <input autoFocus aria-label="曲の名前" maxLength={NAME_MAX} value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" disabled={busy}>決定</button>
            <button type="button" onClick={() => setEditing(null)}>やめる</button>
          </form>
        ) : (
          <>
            <p className="songs-name">
              <strong>{songName}</strong>
              {current && <span>開いています</span>}
              {broken && <span>壊れていて開けません</span>}
            </p>
            {mode === "delete" ? (
              <div className="songs-row">
                <span role="alert">「{songName}」を削除しますか？ 録音も消え、元に戻せません。</span>
                <button type="button" className="songs-danger" disabled={busy} onClick={() => void run(() => songs.remove(id))}>削除する</button>
                <button type="button" onClick={() => setEditing(null)}>やめる</button>
              </div>
            ) : (
              <div className="songs-row">
                {!current && !broken && (
                  <button type="button" disabled={busy} onClick={() => void run(() => songs.open(id))}>開く</button>
                )}
                {!broken && (
                  <>
                    <button type="button" disabled={busy} onClick={() => { setDraft(songName); setEditing({ id, mode: "rename" }); }}>名前を変える</button>
                    <button type="button" disabled={busy} onClick={() => void run(() => songs.duplicate(id))}>複製</button>
                    <button type="button" disabled={busy} onClick={() => void download(id)}>書き出す</button>
                  </>
                )}
                <button type="button" disabled={busy} onClick={() => setEditing({ id, mode: "delete" })}>削除</button>
              </div>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <>
      <button
        type="button"
        className="songs-open"
        aria-haspopup="dialog"
        onClick={() => {
          setEditing(null);
          setMessage("");
          setShown(true);
          dialogRef.current?.showModal();
        }}
      >
        曲：{name}
      </button>
      {notice !== null && (
        <span className="songs-notice" role="alert">
          {notice}
          <button type="button" onClick={() => songs.dismissNotice()}>閉じる</button>
        </span>
      )}
      <dialog ref={dialogRef} className="songs" aria-labelledby="songs-title" onClose={() => setShown(false)}>
        <div className="songs-head">
          <h2 id="songs-title">曲</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>
        <div className="songs-row">
          <button type="button" disabled={busy} onClick={() => void run(() => songs.create())}>新しい曲</button>
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>ファイルから読み込む</button>
          <input
            ref={fileRef}
            type="file"
            accept={`${FILE_EXTENSION},.json`}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void run(async () => (await songs.importFile(file)) ?? "読み込んで、新しい曲として開きました。");
            }}
          />
        </div>
        <p className="songs-message" role="status">{message}</p>
        {shown && <ul>{songs.list().map(row)}</ul>}
        <p className="songs-note">曲はこのブラウザの中に保存されます。大事な曲は「書き出す」でファイルに残してください。</p>
      </dialog>
    </>
  );
}

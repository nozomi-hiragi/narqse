import { useState } from "react";
import type { Client } from "../../qizu/app/client";
import { renderSong } from "../audio/render";
import { isArranged } from "../core/patterns";
import { BARS_OPTIONS, TEMPO_MAX, TEMPO_MIN, type Song } from "../core/song";
import type { SaveStatus } from "../core/types";
import type { SongLibrary } from "../storage/library";
import type { Act } from "./App";
import { ConnectDialog } from "./ConnectDialog";
import { VolumeSlider } from "./grid";
import { HelpDialog } from "./HelpDialog";
import { PhoneDialog } from "./PhoneDialog";
import { PresetDialog } from "./PresetDialog";
import { SongsDialog } from "./SongsDialog";

const SAVE_TEXT: Record<SaveStatus, string> = {
  saved: "自動保存ずみ",
  saving: "保存中…",
  failed: "保存できませんでした",
};

interface Props {
  song: Song;
  playing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: SaveStatus;
  act: Act;
  client: Client;
  songs: SongLibrary;
  onError(message: string | null): void;
}

export function Header({ song, playing, canUndo, canRedo, saveStatus, act, client, songs, onError }: Props) {
  return (
    <header className="header">
      <div className="header-main">
        <h1 className="logo">
          Narqse <small>ならせ</small>
        </h1>
        <button type="button" className="play" onClick={() => void act(playing ? "stop" : "play")}>
          <span aria-hidden="true">{playing ? "■" : "▶"}</span> {playing ? "停止" : "再生"}
        </button>
        <Tempo tempo={song.tempo} act={act} />
        <label className="control" title="長くすると、今の中身をくり返して埋めます。短くすると、はみ出す分は消えます（元に戻せます）。">
          <span>長さ</span>
          <select value={song.bars} onChange={(event) => void act("set_bars", { bars: Number(event.target.value) })}>
            {BARS_OPTIONS.map((bars) => (
              <option key={bars} value={bars}>{bars}小節</option>
            ))}
          </select>
        </label>
        <VolumeSlider label="全体の音量" target="master" value={song.volumes.master} act={act} />
        <span className={`save save-${saveStatus}`} role="status">{SAVE_TEXT[saveStatus]}</span>
      </div>
      <div className="actions">
        <SongsDialog songs={songs} />
        <button type="button" disabled={!canUndo} onClick={() => void act("undo")}>↶ 元に戻す</button>
        <button type="button" disabled={!canRedo} onClick={() => void act("redo")}>↷ やり直す</button>
        <PresetDialog song={song} playing={playing} canUndo={canUndo} act={act} />
        <button type="button" onClick={() => void act("clear_song")}>
          {isArranged(song) ? `パターン${song.patternId}を空にする` : "全部消す"}
        </button>
        <ExportButton song={song} onError={onError} />
        <ConnectDialog client={client} />
        <PhoneDialog />
        <HelpDialog />
      </div>
    </header>
  );
}

/** 書き出すループの回数。 */
const EXPORT_LOOPS = 2;

function ExportButton({ song, onError }: { song: Song; onError(message: string | null): void }) {
  const [busy, setBusy] = useState(false);
  const exportWav = async () => {
    setBusy(true);
    onError(null);
    try {
      const url = URL.createObjectURL(await renderSong(song, EXPORT_LOOPS));
      const link = document.createElement("a");
      link.href = url;
      link.download = "narqse.wav";
      link.click();
      // すぐ解放すると、ダウンロードが始まる前に消えるブラウザがある
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (cause) {
      onError(`WAVで書き出せませんでした（${cause instanceof Error ? cause.message : String(cause)}）`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void exportWav()}>
      {busy ? "書き出し中…" : "WAVで書き出す"}
    </button>
  );
}

function Tempo({ tempo, act }: { tempo: number; act: Act }) {
  // 打ち込み途中の「1」などを命令に渡さないよう、確定するまで手元に持つ
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== "" && Number(draft) !== tempo) void act("set_tempo", { tempo: Number(draft) });
    setDraft(null);
  };
  return (
    <div className="control">
      <span>テンポ</span>
      <input
        type="range"
        aria-label="テンポ"
        min={TEMPO_MIN}
        max={TEMPO_MAX}
        value={tempo}
        onChange={(event) => void act("set_tempo", { tempo: Number(event.target.value) })}
      />
      <input
        type="number"
        aria-label="テンポの数値（BPM）"
        min={TEMPO_MIN}
        max={TEMPO_MAX}
        value={draft ?? tempo}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape") setDraft(null);
        }}
      />
      <span>BPM</span>
    </div>
  );
}

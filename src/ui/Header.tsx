import { useCallback, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { Client } from "../../qizu/app/client";
import { renderSong } from "../audio/render";
import { isArranged } from "../core/patterns";
import { BARS_OPTIONS, PATTERN_IDS, TEMPO_MAX, TEMPO_MIN, type Song } from "../core/song";
import type { Engine, SaveStatus } from "../core/types";
import type { PitchListener } from "../hum/listener";
import type { HumSession } from "../hum/session";
import type { Pwa } from "../pwa/start";
import type { SongLibrary } from "../storage/library";
import type { Act } from "./App";
import { AboutDialog } from "./AboutDialog";
import { ConnectDialog } from "./ConnectDialog";
import { VolumeSlider } from "./grid";
import { HelpDialog } from "./HelpDialog";
import { HumDialog } from "./HumDialog";
import { InstallDialog } from "./InstallDialog";
import { editorStore, PANEL_NAMES, PANELS, panelStore, SHORT_QUERY, useCompact, useTouchScreen } from "./layoutState";
import { MenuBar, type Menu, type MenuEntry } from "./Menu";
import { PhoneDialog } from "./PhoneDialog";
import { PresetDialog } from "./PresetDialog";
import { SettingsDialog } from "./SettingsDialog";
import { SongsDialog } from "./SongsDialog";
import { useStore } from "./store";
import { UpdateDialog, useUpdateState } from "./UpdateDialog";
import { runUiAction, useUiAction, type UiAction } from "./uiActions";
import { useMajorOnly } from "./useMajorOnly";
import { useShortcutLabel } from "./useShortcuts";
import "./header.css";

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
  engine: Engine;
  act: Act;
  client: Client;
  songs: SongLibrary;
  pwa: Pwa;
  hum: HumSession;
  pitch: PitchListener;
  onError(message: string | null): void;
}

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
const blur = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

/** メニューバーと操作の帯。せまい画面では、1行にまとめる。 */
export function Header({ song, playing, canUndo, canRedo, saveStatus, engine, act, client, songs, pwa, hum, pitch, onError }: Props) {
  const compact = useCompact();
  const touchScreen = useTouchScreen();
  const { name: songName } = useSyncExternalStore(
    useCallback((listener: () => void) => songs.subscribeLibrary(listener), [songs]),
    () => songs.getState(),
  );
  const aiConnected = useSyncExternalStore(
    useCallback((listener: () => void) => client.subscribe(listener), [client]),
    () => client.getState().status === "connected",
  );
  const [phoneConnected, setPhoneConnected] = useState(false);
  const update = useUpdateState(pwa.updates).phase;
  const updateReady = update === "ready";
  const installWay = useSyncExternalStore(
    useCallback((listener: () => void) => pwa.installer.subscribe(listener), [pwa]),
    () => pwa.installer.getWay(),
  );
  const panel = useStore(panelStore);
  const picking = useSyncExternalStore(pitch.subscribe, () => pitch.getState().phase !== "off");
  const togglePicking = () => {
    if (picking) return pitch.stop();
    // メロディのマス目を出してから使う
    if (editorStore.get() === "drums") editorStore.set("melody");
    if (window.matchMedia(SHORT_QUERY).matches) panelStore.set("none");
    void pitch.start();
  };
  const [majorOnly, setMajorOnly] = useMajorOnly();
  const exporting = useExportWav(song, onError);
  const settingsRef = useRef<HTMLDialogElement>(null);

  const keyOf = useShortcutLabel();
  const playKey = keyOf("play");
  const call = (label: string, action: UiAction, extra: Partial<Extract<MenuEntry, { label: string; run(): void }>> = {}) => ({
    label,
    run: () => runUiAction(action),
    ...extra,
  });
  const separator: MenuEntry = { type: "separator" };

  const file: MenuEntry[] = [
    call("曲の一覧…", "songs"),
    call("新しい曲", "songs-new"),
    call("ファイルから読み込む…", "songs-import"),
    call("曲をファイルに書き出す", "songs-export"),
    separator,
    call(exporting ? "WAVを書き出し中…" : "WAVで書き出す", "export-wav", { disabled: exporting }),
  ];
  const edit: MenuEntry[] = [
    { label: "元に戻す", shortcut: keyOf("undo"), disabled: !canUndo, run: () => void act("undo") },
    { label: "やり直す", shortcut: keyOf("redo"), disabled: !canRedo, run: () => void act("redo") },
    separator,
    call("お手本から選ぶ…", "presets"),
    call("鼻歌で入力…", "hum"),
    { label: "音程モード", checked: picking, run: togglePicking },
    { label: "パターンを増やす", disabled: song.otherPatterns.length + 1 >= PATTERN_IDS.length, run: () => void act("add_pattern") },
    separator,
    {
      label: isArranged(song) ? `パターン${song.patternId}を空にする` : "全部消す",
      run: () => void act("clear_song"),
    },
    separator,
    call("設定…", "settings", { shortcut: keyOf("settings") }),
  ];
  const view: MenuEntry[] = [
    call("タッチで弾く", "touch-play"),
    { label: "ドレミだけ表示", checked: majorOnly, run: () => setMajorOnly(!majorOnly) },
    separator,
    ...PANELS.map((id) => ({
      label: PANEL_NAMES[id],
      checked: panel === id,
      run: () => panelStore.set(panel === id ? "none" : id),
    })),
    { label: "パネルを閉じる", disabled: panel === "none", run: () => panelStore.set("none") },
  ];
  const connect: MenuEntry[] = [
    call("AIとつなぐ…", "connect", { marked: aiConnected }),
    call("スマホで弾く（ベータ）…", "phone", { marked: phoneConnected }),
    call("MIDIキーボードを使う", "midi"),
  ];
  const help: MenuEntry[] = [
    call("使い方", "help", { shortcut: keyOf("help") }),
    call("はじめての案内", "tour"),
    call("ショートカットキー…", "shortcuts"),
    separator,
    ...(installWay !== "none" ? [call("アプリとして入れる…", "install")] : []),
    ...(update !== "unavailable" ? [call(updateReady ? "新しい版に更新…" : "更新を確認…", "update")] : []),
    call("Narqseについて…", "about"),
  ];
  const connected = aiConnected || phoneConnected;

  const all: Menu = {
    id: "all",
    name: "メニュー",
    label: <span aria-hidden="true">☰</span>,
    marked: connected,
    notice: updateReady ? "新しい版があります" : undefined,
    entries: [
      { type: "heading", label: `曲：${songName}（${SAVE_TEXT[saveStatus]}）` },
      { type: "heading", label: "ファイル" },
      ...file,
      { label: "長さと全体の音量…", run: () => settingsRef.current?.showModal() },
      { type: "heading", label: "編集" },
      ...edit,
      { type: "heading", label: "表示" },
      ...view,
      { type: "heading", label: "接続" },
      ...connect,
      { type: "heading", label: "ヘルプ" },
      ...help,
    ],
  };
  const menus: Menu[] = [
    { id: "file", label: "ファイル", entries: file },
    { id: "edit", label: "編集", entries: edit },
    { id: "view", label: "表示", entries: view },
    { id: "connect", label: "接続", marked: connected, entries: connect },
    { id: "help", label: "ヘルプ", entries: help },
  ];

  const playButton = (
    <button
      type="button"
      className="play"
      data-hint={`曲をくり返し流します。${playKey ? `${playKey}キーでも、再生と停止ができます。` : ""}`}
      onClick={(event) => {
        blur(event);
        void act(playing ? "stop" : "play");
      }}
    >
      <span aria-hidden="true">{playing ? "■" : "▶"}</span> {playing ? "停止" : "再生"}
    </button>
  );
  const touchButton = touchScreen && (
    <button
      type="button"
      className="touch-enter"
      aria-label={compact ? "タッチで弾く" : undefined}
      data-hint="画面いっぱいの鍵盤やドラムを、指で弾けます。"
      onClick={(event) => {
        blur(event);
        runUiAction("touch-play");
      }}
    >
      {compact ? "弾く" : "タッチで弾く"}
    </button>
  );
  const historyButtons = (["undo", "redo"] as const).map((command) => {
    const label = command === "undo" ? "元に戻す" : "やり直す";
    const mark = command === "undo" ? "↶" : "↷";
    return (
      <button
        key={command}
        type="button"
        className={compact ? "header-icon" : undefined}
        aria-label={compact ? label : undefined}
        disabled={command === "undo" ? !canUndo : !canRedo}
        data-hint={command === "undo" ? "1つ前の状態に戻します。" : "「元に戻す」で戻したものを、もう一度やり直します。"}
        onClick={(event) => {
          blur(event);
          void act(command);
        }}
      >
        {compact ? mark : `${mark} ${label}`}
      </button>
    );
  });
  const bars = (
    <label className="control" title="長くすると、今の中身をくり返して埋めます。短くすると、はみ出す分は消えます（元に戻せます）。">
      <span>長さ</span>
      <select value={song.bars} onChange={(event) => void act("set_bars", { bars: Number(event.target.value) })}>
        {BARS_OPTIONS.map((count) => (
          <option key={count} value={count}>{count}小節</option>
        ))}
      </select>
    </label>
  );
  const volume = <VolumeSlider label="全体の音量" target="master" value={song.volumes.master} act={act} />;

  return (
    <header className={compact ? "header header-compact" : "header"}>
      {compact ? (
        <div className="header-bar">
          <h1 className="menu-sr">Narqse ならせ</h1>
          <MenuBar menus={[all]} label="メニュー" />
          {playButton}
          {touchButton}
          {historyButtons}
          <Tempo tempo={song.tempo} act={act} compact />
          <span className="save save-failed" role="status">
            {saveStatus === "failed" ? "保存失敗" : exporting ? "書出中…" : ""}
          </span>
        </div>
      ) : (
        <>
          <div className="header-menubar">
            <h1 className="logo">
              Narqse <small>ならせ</small>
            </h1>
            <MenuBar menus={menus} label="メニューバー" />
            <span className="header-status" role="status">{exporting ? "WAVを書き出し中…" : ""}</span>
            {updateReady && (
              <button
                type="button"
                className="header-update"
                aria-haspopup="dialog"
                onClick={(event) => {
                  blur(event);
                  runUiAction("update");
                }}
              >
                新しい版があります
              </button>
            )}
            <button
              type="button"
              className="header-song"
              aria-haspopup="dialog"
              title="曲の一覧"
              onClick={(event) => {
                blur(event);
                runUiAction("songs");
              }}
            >
              曲：{songName}
            </button>
            <span className={`save save-${saveStatus}`} role="status">{SAVE_TEXT[saveStatus]}</span>
          </div>
          <div className="header-bar">
            {playButton}
            {touchButton}
            {historyButtons}
            <button
              type="button"
              aria-haspopup="dialog"
              data-hint="リズムやコードの見本を、マス目に入れられます。"
              onClick={(event) => {
                blur(event);
                runUiAction("presets");
              }}
            >
              お手本から選ぶ
            </button>
            <Tempo tempo={song.tempo} act={act} />
            {bars}
            {volume}
            {/* 増やしたあとは、打ち込み画面の上に出る行で操作する */}
            {!isArranged(song) && (
              <button
                type="button"
                className="add-pattern"
                data-hint="Aメロやサビのような別のパターンを作り、並べて1曲にできます。"
                onClick={(event) => {
                  blur(event);
                  void act("add_pattern");
                }}
              >
                ＋ パターンを増やす
              </button>
            )}
          </div>
        </>
      )}
      <dialog ref={settingsRef} className="connect" aria-labelledby="header-settings-title">
        <div className="connect-head">
          <h2 id="header-settings-title">長さと全体の音量</h2>
          <button type="button" onClick={() => settingsRef.current?.close()}>閉じる</button>
        </div>
        <div className="header-settings">
          {bars}
          {volume}
        </div>
      </dialog>
      <SongsDialog songs={songs} onError={onError} />
      <PresetDialog song={song} engine={engine} playing={playing} canUndo={canUndo} act={act} />
      <HumDialog song={song} engine={engine} hum={hum} act={act} />
      <ConnectDialog client={client} />
      <PhoneDialog updates={pwa.updates} onConnected={setPhoneConnected} />
      <HelpDialog />
      <SettingsDialog engine={engine} />
      <AboutDialog updates={pwa.updates} />
      <UpdateDialog updates={pwa.updates} />
      <InstallDialog installer={pwa.installer} />
    </header>
  );
}

/** 書き出すループの回数。 */
const EXPORT_LOOPS = 2;

/** 「WAVで書き出す」を登録する。書き出し中はtrue。 */
function useExportWav(song: Song, onError: (message: string | null) => void): boolean {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const exportWav = async () => {
    if (running.current) return;
    running.current = true;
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
      running.current = false;
      setBusy(false);
    }
  };
  useUiAction("export-wav", () => void exportWav());
  return busy;
}

function Tempo({ tempo, act, compact = false }: { tempo: number; act: Act; compact?: boolean }) {
  // 打ち込み途中の「1」などを命令に渡さないよう、確定するまで手元に持つ
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== "" && Number(draft) !== tempo) void act("set_tempo", { tempo: Number(draft) });
    setDraft(null);
  };
  return (
    <div className="control header-tempo" data-hint="曲の速さです。数字が大きいほど速くなります。">
      <span>テンポ</span>
      {!compact && (
        <input
          type="range"
          aria-label="テンポ"
          min={TEMPO_MIN}
          max={TEMPO_MAX}
          value={tempo}
          onChange={(event) => void act("set_tempo", { tempo: Number(event.target.value) })}
        />
      )}
      <input
        type="number"
        aria-label="テンポの数値（BPM）"
        title="テンポ（BPM）"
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
      {!compact && <span>BPM</span>}
    </div>
  );
}

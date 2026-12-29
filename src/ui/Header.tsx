import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { Client } from "../../qizu/app/client";
import { renderSong } from "../audio/render";
import { isArranged } from "../core/patterns";
import { BARS_MAX, PATTERN_IDS, stretch, TEMPO_MAX, TEMPO_MIN, type Song } from "../core/song";
import { lengthName } from "./phase";
import { useRange } from "./range";
import type { Engine, SaveStatus } from "../core/types";
import type { PitchListener } from "../hum/listener";
import type { HumSession } from "../hum/session";
import type { Pwa } from "../pwa/start";
import type { SongLibrary } from "../storage/library";
import type { Act } from "./App";
import { AboutDialog } from "./AboutDialog";
import { ConnectDialog } from "./ConnectDialog";
import { blurOnMouse as blur } from "./blur";
import { Icon, VolumeSlider } from "./grid";
import { HelpDialog } from "./HelpDialog";
import { HumDialog } from "./HumDialog";
import { InstallDialog } from "./InstallDialog";
import { isNoteSection, notePart, PANEL_NAMES, PANELS, panelStore, sectionStore, SHORT_QUERY, useCompact, useTouchScreen } from "./layoutState";
import { MenuBar, type Menu, type MenuEntry } from "./Menu";
import { PhoneDialog } from "./PhoneDialog";
import { PresetDialog } from "./PresetDialog";
import { PatternBar } from "./PatternBar";
import { useScaleOnly } from "./scaleOnly";
import { SettingsDialog } from "./SettingsDialog";
import { SongsDialog } from "./SongsDialog";
import { useStore } from "./store";
import { UpdateDialog, useUpdateState } from "./UpdateDialog";
import { runUiAction, useUiAction, type UiAction } from "./uiActions";
import { useShortcutLabel } from "./useShortcuts";
import "./header.css";

const SAVE_TEXT: Record<SaveStatus, string> = {
  saved: "自動保存ずみ",
  saving: "保存中…",
  failed: "保存できませんでした",
};

const HISTORY_ICONS = {
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
} as const;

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

/** メニューバーと操作の帯。せまい画面では、1行にまとめる。 */
export function Header({ song, playing, canUndo, canRedo, saveStatus, engine, act, client, songs, pwa, hum, pitch, onError }: Props) {
  const range = useRange();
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
    // 音符の段を開いてから使う
    if (!isNoteSection(sectionStore.get())) sectionStore.set(notePart(sectionStore.get()));
    if (window.matchMedia(SHORT_QUERY).matches) panelStore.set("none");
    void pitch.start();
  };
  const [melodyScale, setMelodyScale] = useScaleOnly("melody");
  const [bassScale, setBassScale] = useScaleOnly("bass");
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
    { label: "メロディはスケールのみ", checked: melodyScale, run: () => setMelodyScale(!melodyScale) },
    { label: "ベースはスケールのみ", checked: bassScale, run: () => setBassScale(!bassScale) },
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
      aria-label={playing ? "停止" : "再生"}
      title={playing ? "停止" : "再生"}
      data-hint={`曲をくり返し流します。${playKey ? `${playKey}キーでも、再生と停止ができます。` : ""}`}
      onClick={(event) => {
        blur(event);
        void act(playing ? "stop" : "play");
      }}
    >
      <span aria-hidden="true">{playing ? "■" : "▶"}</span>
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
    return (
      <button
        key={command}
        type="button"
        className="header-icon"
        aria-label={label}
        title={label}
        disabled={command === "undo" ? !canUndo : !canRedo}
        data-hint={command === "undo" ? "1つ前の状態に戻します。" : "「元に戻す」で戻したものを、もう一度やり直します。"}
        onClick={(event) => {
          blur(event);
          void act(command);
        }}
      >
        <Icon size={20} paths={HISTORY_ICONS[command]} />
      </button>
    );
  });
  // 印を動かしている間は、離したときの長さを出す
  const shown = stretch(song, range) ?? song;
  /** 小節の途中から始まるときの、短い小節の分。小節数には数えない。 */
  const extra = song.headCut ? 1 : 0;
  const whole = !shown.headCut && !shown.tailCut;
  const bars = (
    <label className="control" title="曲の頭の印から終わりの印までの小節数です。長くすると、今の中身をくり返して埋めます。短くすると、はみ出す分は消えます（元に戻せます）。">
      <span>長さ</span>
      <select
        value={whole ? shown.bars : ""}
        onChange={(event) => void act("set_bars", { bars: Number(event.target.value) + extra })}
      >
        {!whole && <option value="">{lengthName(shown)}</option>}
        {Array.from({ length: BARS_MAX - extra }, (_, i) => i + 1).map((count) => (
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
          {historyButtons}
          {playButton}
          {touchButton}
          <Tempo tempo={song.tempo} act={act} />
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
            {historyButtons}
            {playButton}
            <Tempo tempo={song.tempo} act={act} />
            {bars}
            <PatternBar song={song} act={act} />
            {touchButton}
            <button
              type="button"
              className="header-presets"
              aria-haspopup="dialog"
              data-hint="リズムやコード、ベースの見本を、マス目に入れられます。"
              onClick={(event) => {
                blur(event);
                runUiAction("presets");
              }}
            >
              お手本から選ぶ
            </button>
            {volume}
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

function Tempo({ tempo, act }: { tempo: number; act: Act }) {
  // 打ち込み途中の「1」などを命令に渡さないよう、確定するまで手元に持つ
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== "" && Number(draft) !== tempo) void act("set_tempo", { tempo: Number(draft) });
    setDraft(null);
  };
  return (
    <div className="control header-tempo" data-hint="曲の速さです。数字が大きいほど速くなります。">
      <span>BPM</span>
      <input
        type="number"
        aria-label="テンポ（BPM）"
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
    </div>
  );
}

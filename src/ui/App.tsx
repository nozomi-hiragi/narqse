import { useCallback, useEffect, useState, useSyncExternalStore, type PointerEvent } from "react";
import type { Client } from "../../qizu/app/client";
import type { AppProps } from "../core/types";
import type { SongLibrary } from "../storage/library";
import { ArrangePanel } from "./ArrangePanel";
import { BottomPanel } from "./BottomPanel";
import { DrumGrid } from "./DrumGrid";
import { Header } from "./Header";
import { MelodyGrid } from "./MelodyGrid";
import { editorStore, notePart, panelStore, useCompact, useShort, type Editor } from "./layoutState";
import { useStore } from "./store";
import { Tour } from "./Tour";
import "./app.css";
import "./ease.css";

/** 画面の操作用。成功したらtrue。失敗は画面に出すので、呼ぶ側で例外を扱わなくてよい。 */
export type Act = (name: string, input?: unknown) => Promise<boolean>;

// src/core は qizu を参照しないので、接続の部品はここで足す
type Props = AppProps & { client: Client; songs: SongLibrary };

/** マウスや指で動かしたつまみにフォーカスが残ると、次のSpaceが再生にならない。 */
const blurRange = (event: PointerEvent<HTMLElement>) => {
  if (event.target instanceof HTMLInputElement && event.target.type === "range") event.target.blur();
};

export function App({ history, engine, autosave, recorder, run, client, songs }: Props) {
  const subscribeHistory = useCallback((listener: () => void) => history.subscribe(listener), [history]);
  const song = useSyncExternalStore(subscribeHistory, () => history.getSong());
  const canUndo = useSyncExternalStore(subscribeHistory, () => history.canUndo());
  const canRedo = useSyncExternalStore(subscribeHistory, () => history.canRedo());
  const playing = useSyncExternalStore(
    useCallback((listener: () => void) => engine.subscribe(listener), [engine]),
    () => engine.isPlaying(),
  );
  const saveStatus = useSyncExternalStore(
    useCallback((listener: () => void) => autosave.subscribe(listener), [autosave]),
    () => autosave.getStatus(),
  );
  const [error, setError] = useState<string | null>(null);
  const songId = useSyncExternalStore(
    useCallback((listener: () => void) => songs.subscribeLibrary(listener), [songs]),
    () => songs.getState().id,
  );
  const compact = useCompact();
  const short = useShort();
  const panel = useStore(panelStore);
  const editor = useStore(editorStore);
  // 高さがない画面では、打ち込みと下のパネルを一度に出せないので、開いた方を大きく出す
  const panelOnly = short && panel !== "none";

  const act = useCallback<Act>(
    async (name, input = {}) => {
      try {
        await run(name, input);
        setError(null);
        return true;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return false;
      }
    },
    [run],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const key = event.key.toLowerCase();
      if (event.metaKey || event.ctrlKey) {
        // 数値の入力中は、入力欄の「元に戻す」を奪わない
        if (target?.matches('input:not([type="range"]), textarea')) return;
        if (key === "z") {
          event.preventDefault();
          void act(event.shiftKey ? "redo" : "undo");
        } else if (key === "y" && event.ctrlKey) {
          event.preventDefault();
          void act("redo");
        }
      } else if (event.code === "Space" && !event.altKey) {
        if (target?.closest("button, input, select, textarea, a, summary, dialog")) return;
        event.preventDefault();
        if (!event.repeat) void act(engine.isPlaying() ? "stop" : "play");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [act, engine]);

  const melody = (
    <MelodyGrid
      song={song}
      part={notePart(editor)}
      engine={engine}
      playing={playing}
      act={act}
      songKey={`${songId}:${song.patternId}`}
    />
  );
  const drums = <DrumGrid song={song} engine={engine} playing={playing} act={act} />;

  return (
    <div className="app" data-panel-only={panelOnly || undefined} onPointerUp={blurRange}>
      <Header
        song={song}
        playing={playing}
        canUndo={canUndo}
        canRedo={canRedo}
        saveStatus={saveStatus}
        act={act}
        client={client}
        songs={songs}
        onError={setError}
      />
      {error !== null && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>閉じる</button>
        </div>
      )}
      {panelOnly && <Tour />}
      {!panelOnly && (
        <>
          <ArrangePanel song={song} engine={engine} act={act} />
          <main className="editors" data-compact={compact || undefined}>
            {compact ? (
              <>
                <EditorTabs editor={editor} />
                <div className="editor-pane" role="tabpanel" id="editor-pane" aria-labelledby={`editor-tab-${editor}`}>
                  {editor === "drums" ? drums : melody}
                </div>
              </>
            ) : (
              <>
                {drums}
                {melody}
              </>
            )}
            <Tour />
          </main>
        </>
      )}
      <BottomPanel song={song} engine={engine} recorder={recorder} act={act} />
    </div>
  );
}

const EDITORS = [["drums", "ドラム"], ["melody", "メロディ"], ["bass", "ベース"]] as const;

/** せまい画面で、大きく出す打ち込み画面を選ぶ。 */
function EditorTabs({ editor }: { editor: Editor }) {
  return (
    <div
      className="editor-tabs"
      role="tablist"
      aria-label="打ち込むもの"
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const move = event.key === "ArrowRight" ? 1 : EDITORS.length - 1;
        const next = EDITORS[(EDITORS.findIndex(([id]) => id === editor) + move) % EDITORS.length]![0];
        editorStore.set(next);
        document.getElementById(`editor-tab-${next}`)?.focus();
      }}
    >
      {EDITORS.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`editor-tab-${id}`}
          aria-selected={editor === id}
          aria-controls="editor-pane"
          tabIndex={editor === id ? 0 : -1}
          onClick={(event) => {
            if (event.detail !== 0) event.currentTarget.blur();
            editorStore.set(id);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

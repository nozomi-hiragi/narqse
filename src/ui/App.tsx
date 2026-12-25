import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Client } from "../../qizu/app/client";
import type { AppProps } from "../core/types";
import type { SongLibrary } from "../storage/library";
import { ArrangePanel } from "./ArrangePanel";
import { DrumGrid } from "./DrumGrid";
import { Header } from "./Header";
import { KeyboardPanel } from "./KeyboardPanel";
import { MelodyGrid } from "./MelodyGrid";
import { MixerPanel } from "./MixerPanel";
import { RecordingPanel } from "./RecordingPanel";
import { Tour } from "./Tour";
import "./app.css";
import "./ease.css";

/** 画面の操作用。成功したらtrue。失敗は画面に出すので、呼ぶ側で例外を扱わなくてよい。 */
export type Act = (name: string, input?: unknown) => Promise<boolean>;

// src/core は qizu を参照しないので、接続の部品はここで足す
type Props = AppProps & { client: Client; songs: SongLibrary };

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

  return (
    <div className="app">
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
      <Tour />
      <main>
        <ArrangePanel song={song} engine={engine} act={act} />
        <DrumGrid song={song} engine={engine} playing={playing} act={act} />
        <MelodyGrid song={song} engine={engine} playing={playing} act={act} />
        <KeyboardPanel song={song} engine={engine} act={act} />
        <RecordingPanel song={song} engine={engine} recorder={recorder} act={act} />
        <MixerPanel song={song} act={act} />
      </main>
      <p className="hint">
        困ったら「ヘルプ」へ（?キーでも開きます）。
      </p>
    </div>
  );
}

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AppProps } from "../core/types";
import { DrumGrid } from "./DrumGrid";
import { Header } from "./Header";
import { MelodyGrid } from "./MelodyGrid";
import "./app.css";

/** 画面の操作用。成功したらtrue。失敗は画面に出すので、呼ぶ側で例外を扱わなくてよい。 */
export type Act = (name: string, input?: unknown) => Promise<boolean>;

export function App({ history, engine, autosave, run }: AppProps) {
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
        if (target?.closest("button, input, select, textarea, a")) return;
        event.preventDefault();
        if (!event.repeat) void act(engine.isPlaying() ? "stop" : "play");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [act, engine]);

  return (
    <div className="app">
      <Header song={song} playing={playing} canUndo={canUndo} canRedo={canRedo} saveStatus={saveStatus} act={act} />
      {error !== null && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>閉じる</button>
        </div>
      )}
      <main>
        <DrumGrid song={song} engine={engine} playing={playing} act={act} />
        <MelodyGrid song={song} engine={engine} playing={playing} act={act} />
      </main>
      <p className="hint">
        Spaceで再生/停止、⌘/Ctrl+Zで元に戻す、⇧⌘Z / Ctrl+Yでやり直す。マス目は矢印キーで移動、Enter / Spaceで切り替え。
      </p>
    </div>
  );
}

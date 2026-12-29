import { useCallback, useEffect, useState, useSyncExternalStore, type PointerEvent } from "react";
import type { Client } from "../../qizu/app/client";
import { NOTE_PARTS, songSteps, startPhase } from "../core/song";
import type { AppProps } from "../core/types";
import type { PitchListener } from "../hum/listener";
import type { HumSession } from "../hum/session";
import type { Pwa } from "../pwa/start";
import type { SongLibrary } from "../storage/library";
import { ArrangePanel } from "./ArrangePanel";
import { BottomPanel } from "./BottomPanel";
import { DrumGrid } from "./DrumGrid";
import { Header } from "./Header";
import { MelodyGrid } from "./MelodyGrid";
import { ChordLane } from "./ChordLane";
import { useFoldMotion } from "./Fold";
import { isNoteSection, panelStore, sectionStore, useShort } from "./layoutState";
import { pickWhilePlayingStore } from "./PickOverlay";
import { useStore } from "./store";
import { TouchPlay } from "./TouchPlay";
import { useTouchMode } from "./touchMode";
import { Tour } from "./Tour";
import { runUiAction, useUiAction } from "./uiActions";
import { PhaseContext } from "./phase";
import { seekBar } from "./grid";
import { useShortcutKeys } from "./useShortcuts";
import "./app.css";
import "./ease.css";

/** 画面の操作用。成功したらtrue。失敗は画面に出すので、呼ぶ側で例外を扱わなくてよい。 */
export type Act = (name: string, input?: unknown) => Promise<boolean>;

// src/core は qizu を参照しないので、接続の部品はここで足す
type Props = AppProps & { client: Client; songs: SongLibrary; pwa: Pwa; hum: HumSession; pitch: PitchListener };

/** マウスや指で動かしたつまみにフォーカスが残ると、次のSpaceが再生にならない。 */
const blurRange = (event: PointerEvent<HTMLElement>) => {
  if (event.target instanceof HTMLInputElement && event.target.type === "range") event.target.blur();
};

export function App({ history, engine, autosave, recorder, run, client, songs, pwa, hum, pitch }: Props) {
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
  const short = useShort();
  const panel = useStore(panelStore);
  const section = useStore(sectionStore);
  useFoldMotion(section);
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

  const touch = useTouchMode();
  useUiAction("touch-play", touch.show);
  // マス目が見えなくなったら、音程モードのマイクも止める
  const gridHidden = panelOnly || touch.open || !isNoteSection(section);
  // スピーカーから出る曲を拾わないように、再生中は聞き取りを休む
  const pickWhilePlaying = useStore(pickWhilePlayingStore);
  useEffect(() => pitch.rest(playing && !pickWhilePlaying), [pitch, playing, pickWhilePlaying]);
  useEffect(() => {
    if (gridHidden) pitch.stop();
  }, [gridHidden, pitch]);

  useShortcutKeys({
    play: () => void act(engine.isPlaying() ? "stop" : "play"),
    barBack: () => seekBar(engine, -1, songSteps(song), startPhase(song)),
    barForward: () => seekBar(engine, 1, songSteps(song), startPhase(song)),
    undo: () => void act("undo"),
    redo: () => void act("redo"),
    typing: () => {
      panelStore.set("keyboard");
      runUiAction("typing-start");
    },
    help: () => runUiAction("help"),
    settings: () => runUiAction("settings"),
  });

  return (
    <PhaseContext value={startPhase(song)}>
      <div className="app" data-panel-only={panelOnly || undefined} onPointerUp={blurRange} inert={touch.open}>
        <Header
          song={song}
          playing={playing}
          canUndo={canUndo}
          canRedo={canRedo}
          saveStatus={saveStatus}
          engine={engine}
          act={act}
          client={client}
          songs={songs}
          pwa={pwa}
          hum={hum}
          pitch={pitch}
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
            <main className="editors">
              <DrumGrid song={song} open={section === "drums"} engine={engine} playing={playing} act={act} songKey={`${songId}:${song.patternId}`} />
              <ChordLane song={song} open={section === "chords"} engine={engine} playing={playing} act={act} />
              {NOTE_PARTS.map((part) => (
                <MelodyGrid
                  key={part}
                  song={song}
                  part={part}
                  open={section === part}
                  engine={engine}
                  playing={playing}
                  act={act}
                  songKey={`${songId}:${song.patternId}`}
                  listener={pitch}
                />
              ))}
              <Tour />
            </main>
          </>
        )}
        <BottomPanel song={song} engine={engine} recorder={recorder} act={act} />
      </div>
      {/* 下の鍵盤が鳴らす口を持つので、下は消さずに上を覆う */}
      {touch.open && (
        <TouchPlay
          song={song}
          engine={engine}
          playing={playing}
          act={act}
          error={error}
          onDismissError={() => setError(null)}
          onClose={touch.close}
        />
      )}
    </PhaseContext>
  );
}

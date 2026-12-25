import { useCallback, useSyncExternalStore } from "react";
import type { Song } from "../core/song";
import type { Engine, Recorder } from "../core/types";
import { isArranged } from "../core/patterns";
import type { Act } from "./App";
import { VolumeSlider } from "./grid";
import { useThrough } from "./useThrough";
import "./recording.css";

/** 声の録音。録る、聞く、録り直す、消す。 */
export function RecordingPanel({ song, engine, recorder, act }: {
  song: Song;
  engine: Engine;
  recorder: Recorder;
  act: Act;
}) {
  const through = useThrough(engine, song);
  const { phase, beat, message, missing } = useSyncExternalStore(
    useCallback((listener: () => void) => recorder.subscribe(listener), [recorder]),
    () => recorder.getState(),
  );
  const { recording } = song;
  const listen = async () => {
    await act("stop");
    await act("play");
  };

  return (
    <section className="panel recording" aria-labelledby="recording-title">
      <div className="panel-head">
        <h2 id="recording-title">声の録音</h2>
        <VolumeSlider label="録音の音量" target="recording" value={song.volumes.recording} act={act} />
      </div>

      {phase === "idle" ? (
        <>
          <div className="recording-actions">
            {recording ? (
              <>
                <button type="button" disabled={missing} onClick={() => void listen()}>▶ 聞く</button>
                <button type="button" disabled={through} onClick={() => void recorder.start()}>● 録り直す</button>
                <button type="button" onClick={() => void act("remove_recording")}>消す</button>
              </>
            ) : (
              <button type="button" disabled={through} onClick={() => void recorder.start()}>● 録音する</button>
            )}
          </div>
          {through && <p>録音は「このパターンをくり返す」のときだけできます。</p>}
          {recording && isArranged(song) && (
            <p>パターン{recording.pattern ?? "A"}で録った録音です。通しで再生すると、{recording.pattern ?? "A"}の所で鳴ります。</p>
          )}
          <p>
            {recording ? "録音があります。曲と一緒にくり返し鳴ります。" : `声などを曲の1周分（${song.bars}小節）録れます。`}
            録るときはイヤホンがおすすめです。
          </p>
          {recording && missing && <p role="alert">録音の音が見つかりません。録り直すか、消してください。</p>}
          {recording && recording.tempo !== song.tempo && (
            <p>録ったときのテンポは{recording.tempo}です。録音は元の速さのまま鳴ります。</p>
          )}
        </>
      ) : (
        <div className="recording-actions">
          <p role="status">
            {phase === "preparing" && "マイクの許可を待っています…"}
            {phase === "countin" && (
              <>
                録音まで <strong className="recording-count">{beat}</strong>
              </>
            )}
            {phase === "recording" && <strong className="recording-now">● 録音中</strong>}
            {phase === "saving" && "保存しています…"}
          </p>
          {phase !== "saving" && (
            <button type="button" onClick={() => recorder.cancel()}>やめる</button>
          )}
        </div>
      )}
      {message !== null && <p className="recording-message" role="alert">{message}</p>}
    </section>
  );
}

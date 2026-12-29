import { useCallback, useEffect, useSyncExternalStore, type MouseEvent } from "react";
import type { Song } from "../core/song";
import type { Engine, Recorder } from "../core/types";
import { isArranged } from "../core/patterns";
import { lengthName } from "./phase";
import type { Act } from "./App";
import { VolumeSlider } from "./grid";
import { activityStores } from "./layoutState";
import { runUiAction } from "./uiActions";
import { useThrough } from "./useThrough";
import "./recording.css";

const ACTIVITY = { idle: "", preparing: "準備中", countin: "まもなく録音", recording: "録音中", saving: "保存中" } as const;

/** マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない。 */
const blur = (event: MouseEvent<HTMLElement>) => {
  if (event.detail !== 0) event.currentTarget.blur();
};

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
    // 録った声は、いつも頭から聞く
    engine.seek(0);
    await act("play");
  };

  // パネルを隠していても、録音していることが分かるようにする
  useEffect(() => {
    activityStores.recording.set(ACTIVITY[phase]);
    return () => activityStores.recording.set("");
  }, [phase]);

  return (
    <section className="panel recording" aria-labelledby="recording-title">
      <h2 id="recording-title" className="sr-only">声の録音</h2>
      <div className="recording-actions">
        {phase === "idle" ? (
          recording ? (
            <>
              <button type="button" disabled={missing} onClick={(event) => { blur(event); void listen(); }}>▶ 聞く</button>
              <button type="button" disabled={through} onClick={(event) => { blur(event); void recorder.start(); }}>● 録り直す</button>
              <button type="button" onClick={(event) => { blur(event); void act("remove_recording"); }}>消す</button>
            </>
          ) : (
            <button type="button" disabled={through} onClick={(event) => { blur(event); void recorder.start(); }}>● 録音する</button>
          )
        ) : (
          <>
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
              <button type="button" onClick={(event) => { blur(event); recorder.cancel(); }}>やめる</button>
            )}
          </>
        )}
        {phase === "idle" && (
          <button type="button" aria-haspopup="dialog" onClick={(event) => { blur(event); runUiAction("hum"); }}>鼻歌を音符にする</button>
        )}
        <VolumeSlider label="録音の音量" target="recording" value={song.volumes.recording} act={act} />
      </div>

      {phase === "idle" && (
        <p>
          {through && "録音は「並びを通して再生」を外しているときだけできます。"}
          {recording && isArranged(song) &&
            `パターン${recording.pattern ?? "A"}で録った録音です。通しで再生すると、${recording.pattern ?? "A"}の所で鳴ります。`}
          {recording ? "録音があります。曲と一緒にくり返し鳴ります。" : `声などを曲の1周分（${lengthName(song)}）録れます。`}
          録るときはイヤホンがおすすめです。
          {recording && recording.tempo !== song.tempo &&
            `録ったときのテンポは${recording.tempo}です。録音は元の速さのまま鳴ります。`}
        </p>
      )}
      {phase === "idle" && recording && missing && <p role="alert">録音の音が見つかりません。録り直すか、消してください。</p>}
      {message !== null && <p className="recording-message" role="alert">{message}</p>}
    </section>
  );
}

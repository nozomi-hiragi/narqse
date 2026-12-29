import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { NOTE_PART_NAMES, type NotePart, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { stopAudition } from "../hum/audition";
import { HUM_SOUNDS, type HumSession, type HumSound } from "../hum/session";
import { lengthName } from "./phase";
import type { Act } from "./App";
import { HumReview } from "./HumReview";
import { HumSing } from "./HumSing";
import { sectionStore, notePart } from "./layoutState";
import { createStore, useStore } from "./store";
import { useUiAction } from "./uiActions";
import "./hum.css";

const soundStore = createStore<HumSound>("count", "narqse:hum-sound", (text) => HUM_SOUNDS.find((sound) => sound === text) ?? null);

const SOUND_NAMES: Record<HumSound, string> = {
  count: "はじめの4つだけ鳴らす",
  silent: "音を出さない",
  song: "曲を流しながら歌う（イヤホンが必要です）",
};

interface Props {
  song: Song;
  engine: Engine;
  hum: HumSession;
  act: Act;
}

/** 鼻歌をマイクで聞き取って、音符にする画面。準備 → 歌う → 確かめる。 */
export function HumDialog(props: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // 入れる列。開いていなければnull
  const [part, setPart] = useState<NotePart | null>(null);

  useUiAction("hum", () => {
    setPart(notePart(sectionStore.get()));
    dialogRef.current?.showModal();
  });

  const close = () => dialogRef.current?.close();

  return (
    <dialog
      ref={dialogRef}
      className="hum"
      aria-labelledby="hum-title"
      // 閉じ方がどれでも（Escでも）、マイクと再生を止める
      onClose={() => {
        props.hum.cancel();
        stopAudition(props.engine);
        props.engine.stop();
        setPart(null);
      }}
    >
      {part && <HumBody {...props} part={part} close={close} />}
    </dialog>
  );
}

function HumBody({ song, engine, hum, act, part, close }: Props & { part: NotePart; close(): void }) {
  const state = useSyncExternalStore(
    useCallback((listener: () => void) => hum.subscribe(listener), [hum]),
    () => hum.getState(),
  );
  const sound = useStore(soundStore);
  const sing = () => {
    stopAudition(engine);
    void hum.start({ sound: soundStore.get() });
  };

  return (
    <>
      <div className="hum-head">
        <h2 id="hum-title">鼻歌で入力（{NOTE_PART_NAMES[part]}）</h2>
        <button type="button" onClick={close}>閉じる</button>
      </div>

      {state.phase === "idle" && (
        <>
          <div className="hum-setup">
            <ol>
              <li><b>● 歌う</b> を押して、4つ数えたら歌います。</li>
              <li>「タタタ」と区切って歌うと、同じ高さの音も分かれます。</li>
              <li>音符になったものを、聴いて直してから曲に入れます。</li>
            </ol>
            <p>テンポ {song.tempo}・{lengthName(song)}ぶん歌います。</p>
            <fieldset>
              <legend>歌っている間の音</legend>
              {HUM_SOUNDS.map((each) => (
                <label key={each}>
                  <input type="radio" name="hum-sound" checked={sound === each} onChange={() => soundStore.set(each)} />
                  {SOUND_NAMES[each]}
                </label>
              ))}
            </fieldset>
            <p>声はこの端末の中だけで調べます。録音は残しません。</p>
          </div>
          {state.message !== null && <p className="hum-message" role="alert">{state.message}</p>}
          <button type="button" className="hum-primary hum-start" onClick={sing}>● 歌う</button>
        </>
      )}

      {(state.phase === "preparing" || state.phase === "countin" || state.phase === "singing") && (
        <HumSing hum={hum} state={state} />
      )}

      {state.phase === "done" && (
        <HumReview
          result={state.result}
          song={song}
          part={part}
          engine={engine}
          act={act}
          onRetry={sing}
          onInserted={close}
        />
      )}
    </>
  );
}

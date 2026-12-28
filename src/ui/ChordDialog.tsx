import { useEffect, useRef, useState } from "react";
import { isBlackKey, PITCHES, pitchName, solfege, type Pitch } from "../core/song";
import type { Engine } from "../core/types";
import {
  CHORD_NAME_MAX, chordName, chordPitches, FREE_CHORD_MAX, type Chord, type TypedChord,
} from "../live/chords";
import { blackStyle } from "./blackKey";
import { sectionStore, notePart } from "./layoutState";
import { chordStore, useChords } from "./useChords";
import "./presets.css";

const LISTEN_MS = 600;

interface Draft {
  /** 鍵盤で選んだ音。 */
  pitches: readonly Pitch[];
  /** 「コードを選ぶ」から置いた、種類のあるコード。音を変えなければ、そのまま残す。 */
  typed: TypedChord | null;
  name: string;
}

const EMPTY: Draft = { pitches: [], typed: null, name: "" };

/** 場所を選んだときに出す内容。空きなら、今の作りかけを引き継ぐ。 */
function draftFor(chord: Chord | null | undefined, current: Draft): Draft {
  if (!chord) return { ...current, name: "" };
  const name = chord.name ?? "";
  return { pitches: chordPitches(chord), typed: "pitches" in chord ? null : chord, name };
}

function chordOf({ typed, pitches, name }: Draft): Chord {
  const own = name.trim() || undefined;
  return typed && chordPitches(typed).join() === pitches.join() ? { ...typed, name: own } : { pitches, name: own };
}

/** 鍵盤で選べる範囲。C2〜C6に、選んでいる音がはみ出すなら、そのオクターブまで広げる。 */
function keysFor(pitches: readonly Pitch[]) {
  const used = pitches.map((pitch) => PITCHES.indexOf(pitch));
  const from = Math.min(PITCHES.indexOf("C2"), ...used.map((index) => index - (index % 12)));
  const to = Math.max(PITCHES.indexOf("C6"), ...used.map((index) => Math.ceil(index / 12) * 12));
  return PITCHES.slice(from, to + 1);
}

/** 「自分のコードを作る」の画面。開くたびに作り直す。 */
export function ChordDialog({ engine, initialSlot, onClose }: { engine: Engine; initialSlot?: number; onClose(): void }) {
  const book = useChords();
  const [slot, setSlot] = useState(() => initialSlot ?? Math.max(0, chordStore.get().mine.indexOf(null)));
  const [draft, setDraft] = useState(() => draftFor(chordStore.get().mine[slot], EMPTY));
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keysRef = useRef<HTMLDivElement>(null);
  const sounding = useRef<{ offs: (() => void)[]; timer?: ReturnType<typeof setTimeout> }>({ offs: [] });

  const stop = () => {
    clearTimeout(sounding.current.timer);
    for (const off of sounding.current.offs.splice(0)) off();
  };
  // previewNote は再生中に鳴らないので、noteOn で鳴らして自分で止める
  const listen = (pitches: readonly Pitch[]) => {
    stop();
    const part = notePart(sectionStore.get());
    sounding.current.offs = pitches.map((pitch) => engine.noteOn(pitch, part));
    sounding.current.timer = setTimeout(stop, LISTEN_MS);
  };

  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
    return stop;
  }, []);

  // 選んでいる音（なければC3）が見える位置にする
  useEffect(() => {
    const scroll = keysRef.current;
    const key = scroll?.querySelector<HTMLElement>(`[data-pitch="${draft.pitches[0] ?? "C3"}"]`);
    if (scroll && key) scroll.scrollLeft = key.offsetLeft - key.offsetWidth;
  }, [slot]);

  const chord = chordOf(draft);
  const pitches = chordPitches(chord);
  const autoName = chordName({ ...chord, name: undefined }, book.key);
  const saved = book.mine[slot] ?? null;
  const keys = keysFor(draft.pitches);
  const whites = keys.filter((pitch) => !isBlackKey(pitch)).length;

  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setMessage("");
  };
  const select = (index: number) => {
    const chosen = book.mine[index];
    setSlot(index);
    setDraft(draftFor(chosen, draft));
    setMessage("");
    if (chosen) listen(chordPitches(chosen));
    else stop();
  };
  const toggle = (pitch: Pitch) => {
    const on = draft.pitches.includes(pitch);
    if (!on && draft.pitches.length >= FREE_CHORD_MAX) {
      setMessage(`音は${FREE_CHORD_MAX}個までです。`);
      return;
    }
    change({ pitches: chordPitches({ pitches: on ? draft.pitches.filter((each) => each !== pitch) : [...draft.pitches, pitch] }) });
    if (!on) listen([pitch]);
  };
  const write = (next: Chord | null) => {
    const current = chordStore.get();
    chordStore.set({ ...current, mine: current.mine.map((each, index) => (index === slot ? next : each)) });
  };
  const register = () => {
    write(chord);
    const done = `「${chordName(chord, book.key)}」を${slot + 1}番に登録しました。`;
    const mine = chordStore.get().mine;
    const next = mine.map((_, step) => (slot + 1 + step) % mine.length).find((index) => !mine[index]);
    if (next !== undefined) {
      setSlot(next);
      setDraft({ ...draft, name: "" });
    }
    setMessage(done);
  };

  return (
    <dialog
      ref={dialogRef}
      className="presets chord-dialog"
      aria-labelledby="chord-dialog-title"
      onClose={() => {
        stop();
        onClose();
      }}
    >
      <div className="presets-head">
        <h2 id="chord-dialog-title">自分のコードを作る</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <div className="presets-body">
        <div className="chord-slots" role="group" aria-label="自分のコードの場所">
          {book.mine.map((each, index) => (
            <button key={index} type="button" aria-pressed={index === slot} data-empty={!each} onClick={() => select(index)}>
              <small>{index + 1}番</small>
              {each ? chordName(each, book.key) : "空き"}
            </button>
          ))}
        </div>
        <p className="chord-note">曲のキーを変えても、ここに登録したコードは変わりません。</p>

        <p>鍵を押すと、音が入ったり外れたりします（{FREE_CHORD_MAX}個まで）。名前の付いたコードは「コードを選ぶ」から選べます。</p>
        <div className="chord-keys-scroll" ref={keysRef}>
          <div className="chord-keys" role="group" aria-label="鍵盤" style={{ width: `${whites * 30}px` }}>
            {keys.map((pitch) => {
              const black = isBlackKey(pitch);
              return (
                <button
                  key={pitch}
                  type="button"
                  className={black ? "chord-key black" : "chord-key"}
                  style={black ? blackStyle(pitch, keys) : undefined}
                  data-pitch={pitch}
                  aria-pressed={draft.pitches.includes(pitch)}
                  aria-label={pitchName(pitch)}
                  onClick={() => toggle(pitch)}
                >
                  {!black && <span aria-hidden="true">{solfege(pitch)}{pitch.startsWith("C") && <small>{pitch}</small>}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <p className="chord-result" role="status">
          <b>{autoName || "音を選んでください"}</b> {pitches.map(solfege).join("・")}
        </p>

        <label className="chord-name">
          名前
          <input
            type="text"
            maxLength={CHORD_NAME_MAX}
            value={draft.name}
            placeholder={autoName}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
      </div>
      <div className="presets-foot">
        <button type="button" disabled={pitches.length === 0} onClick={() => listen(pitches)}>♪ 聴く</button>
        <button type="button" className="chord-register" disabled={pitches.length === 0} onClick={register}>
          {slot + 1}番に登録する
        </button>
        <button type="button" disabled={!saved} onClick={() => {
          write(null);
          stop();
          setMessage(`${slot + 1}番を消しました。「登録する」で戻せます。`);
        }}>
          消す
        </button>
        <span role="status">{message}</span>
      </div>
    </dialog>
  );
}

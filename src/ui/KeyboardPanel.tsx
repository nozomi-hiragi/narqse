import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { PITCHES, pitchSchema, type Pitch, type Song } from "../core/song";
import type { Engine } from "../core/types";
import { listenMidi } from "../live/midi";
import { keyLabel, keyToPitch, type Octave } from "../live/pitch";
import { createPlayer } from "../live/player";
import type { Act } from "./App";
import "./keyboard.css";

const SOLFEGE: Record<string, string> = { C: "ド", D: "レ", E: "ミ", F: "ファ", G: "ソ", A: "ラ", B: "シ" };
/** 文字を打つ場所。ここにいる間は、キーで音を鳴らさない。 */
const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, select, dialog, [contenteditable]';

export function KeyboardPanel({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const [held, setHeld] = useState<ReadonlySet<Pitch>>(new Set());
  const [recording, setRecording] = useState(false);
  const [octave, setOctave] = useState<Octave>(0);
  // イベントは描画を待たずに届くので、refを正とする
  const latest = useRef({ song, act, recording: false, octave });
  Object.assign(latest.current, { song, act, octave });

  const [player] = useState(() =>
    createPlayer({
      engine,
      getSong: () => latest.current.song,
      isRecording: () => latest.current.recording,
      place: (note) => void latest.current.act("add_note", note),
      onChange: setHeld,
    }),
  );

  const changeRecording = (on: boolean) => {
    latest.current.recording = on;
    setRecording(on);
  };
  const toggleRecording = async () => {
    const on = !latest.current.recording;
    changeRecording(on);
    if (on && !engine.isPlaying() && !(await act("play"))) changeRecording(false);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // ⌘を押している間は他のキーのkeyupが届かないことがあるので、先に離す
      if (event.key === "Meta") player.releasePrefix("key:");
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING) || document.querySelector("dialog[open]")) return;
      if (event.code === "KeyZ" || event.code === "KeyX") {
        setOctave(event.code === "KeyZ" ? 0 : 1);
        return;
      }
      const pitch = keyToPitch(event.code, latest.current.octave);
      if (pitch) player.press(`key:${event.code}`, pitch);
    };
    const onKeyUp = (event: KeyboardEvent) => player.release(`key:${event.code}`);
    const releaseAll = () => player.releaseAll();
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", onVisibility);
    const unsubscribe = engine.subscribe(() => {
      if (engine.isPlaying()) return;
      releaseAll();
      changeRecording(false);
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      player.silence();
    };
  }, [engine, player]);

  // 押している指やマウスごとに、鍵盤の上を滑らせた先へ音を移す
  const pointers = useRef(new Set<number>());
  const playAt = (event: ReactPointerEvent<HTMLElement>) => {
    const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-pitch]");
    const source = `pointer:${event.pointerId}`;
    if (key && event.currentTarget.contains(key)) player.press(source, pitchSchema.parse(key.dataset.pitch));
    else player.release(source);
  };
  const endPointer = (event: ReactPointerEvent<HTMLElement>) => {
    if (pointers.current.delete(event.pointerId)) player.release(`pointer:${event.pointerId}`);
  };

  // Tabで鍵に移ったときは、Enter / Spaceを押している間だけ鳴らす
  const onKeyButton = (pitch: Pitch) => (event: ReactKeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.type === "keyup") player.release(`button:${pitch}`);
    else if (!event.repeat) player.press(`button:${pitch}`, pitch);
  };

  return (
    <section className="panel keyboard" aria-labelledby="keyboard-title">
      <div className="panel-head">
        <h2 id="keyboard-title">鍵盤</h2>
        <button type="button" className="record" aria-pressed={recording} onClick={() => void toggleRecording()}>
          <span aria-hidden="true">●</span> {recording ? "記録中（押すと終わる）" : "弾いた音を記録"}
        </button>
        <Midi player={player} />
        <span className="hint">
          パソコンのキー A〜K で弾けます。Z / X でオクターブ切り替え（今は{octave === 0 ? "低いほう" : "高いほう"}）。
        </span>
      </div>
      <div
        className="keys"
        role="group"
        aria-label="鍵盤"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          pointers.current.add(event.pointerId);
          event.currentTarget.setPointerCapture(event.pointerId);
          playAt(event);
        }}
        onPointerMove={(event) => {
          if (pointers.current.has(event.pointerId)) playAt(event);
        }}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onLostPointerCapture={(event) => {
          // タッチでは、鍵から鍵盤全体へ持ち主が移るときにも届くので区別する
          if (event.target === event.currentTarget) endPointer(event);
        }}
        // 押した鍵にフォーカスが残ると、次のSpaceが再生にならない
        onMouseDown={(event) => {
          event.preventDefault();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {PITCHES.map((pitch) => (
          <button
            key={pitch}
            type="button"
            className="key"
            data-pitch={pitch}
            data-held={held.has(pitch)}
            aria-label={`${SOLFEGE[pitch.charAt(0)]}（${pitch}）`}
            onKeyDown={onKeyButton(pitch)}
            onKeyUp={onKeyButton(pitch)}
            onBlur={() => player.release(`button:${pitch}`)}
            // 読み上げソフトからの操作は押しっぱなしにできないので、短く鳴らす
            onClick={(event) => {
              if (event.detail !== 0) return;
              player.press(`click:${pitch}`, pitch);
              setTimeout(() => player.release(`click:${pitch}`), 300);
            }}
          >
            <kbd aria-hidden="true">{keyLabel(pitch, octave)}</kbd>
            <span aria-hidden="true">
              {SOLFEGE[pitch.charAt(0)]}
              <small>{pitch}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Midi({ player }: { player: ReturnType<typeof createPlayer> }) {
  const [access, setAccess] = useState<MIDIAccess | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!access) return;
    return listenMidi(access, player, (names) =>
      setMessage(
        names.length > 0
          ? `MIDI接続中: ${names.join("、")}`
          : "MIDIキーボードが見つかりません。つなぐと使えるようになります",
      ),
    );
  }, [access, player]);

  const connect = async () => {
    if (!navigator.requestMIDIAccess) {
      setMessage("このブラウザはMIDIキーボードに対応していません。ChromeやEdgeで開いてください");
      return;
    }
    setBusy(true);
    try {
      const result = await navigator.requestMIDIAccess({ sysex: false });
      if (mounted.current) setAccess(result);
    } catch (cause) {
      const denied = cause instanceof DOMException && (cause.name === "SecurityError" || cause.name === "NotAllowedError");
      setMessage(
        denied
          ? "MIDIキーボードの使用が許可されませんでした。ブラウザのサイトの設定から許可してください"
          : "MIDIキーボードを使えませんでした",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!access && (
        <button type="button" disabled={busy} onClick={() => void connect()}>
          MIDIキーボードを使う
        </button>
      )}
      <span className="keyboard-status" role="status">{message}</span>
    </>
  );
}

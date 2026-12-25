import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  isBlackKey, NOTE_PART_NAMES, PITCHES, pitchName, pitchSchema, solfege, type Pitch, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import { keymapGuide, keyName } from "../live/keymap";
import { DEFAULT_START, canShift, revealStart, shiftStart, windowPitches } from "../live/keyWindow";
import { listenMidi } from "../live/midi";
import { createLiveInput, setLiveInput } from "../live/liveInput";
import { keyCodeFor, keyToPitch } from "../live/pitch";
import { createPlayer } from "../live/player";
import type { Act } from "./App";
import { BendControl } from "./BendControl";
import { activityStores, editorStore, notePart, panelStore } from "./layoutState";
import { useStore } from "./store";
import { useUiAction } from "./uiActions";
import { keymapStore, useKeyLayout, useKeymap } from "./useKeymap";
import { useNarrow } from "./useNarrow";
import { useThrough } from "./useThrough";
import "./keyboard.css";

/** 黒鍵の位置と幅。左にある白鍵との境目に置く。 */
const blackStyle = (pitch: Pitch, shown: readonly Pitch[]) => {
  const whites = shown.filter((other) => !isBlackKey(other)).length;
  const left = shown.slice(0, shown.indexOf(pitch)).filter((other) => !isBlackKey(other)).length;
  return { left: `${(left / whites) * 100}%`, width: `${(100 / whites) * 0.66}%` };
};
/** 文字を打つ場所。ここにいる間は、キーで音を鳴らさない。 */
const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, dialog, [contenteditable]';

export function KeyboardPanel({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const [held, setHeld] = useState<ReadonlySet<Pitch>>(new Set());
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(false);
  const narrow = useNarrow();
  const part = notePart(useStore(editorStore));
  const through = useThrough(engine, song);
  const [start, setStart] = useState(DEFAULT_START);
  const shown = narrow ? windowPitches(start) : PITCHES;
  const keymap = useKeymap();
  const layout = useKeyLayout();
  const name = (code: string) => keyName(code, layout);
  // イベントは描画を待たずに届くので、refを正とする
  const latest = useRef({ song, act, recording: false, typing: false });
  Object.assign(latest.current, { song, act });

  const [player] = useState(() =>
    createPlayer({
      engine,
      getSong: () => latest.current.song,
      isRecording: () => latest.current.recording,
      getPart: () => notePart(editorStore.get()),
      place: (note, part) => void latest.current.act("add_note", { ...note, part }),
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

  // パネルを隠していても分かるように、タブに出す
  useEffect(() => {
    activityStores.keyboard.set([recording && "記録中", typing && "キーで演奏中"].filter(Boolean).join("・"));
    return () => activityStores.keyboard.set("");
  }, [recording, typing]);

  // 通し再生に切り替わったら、記録をやめる
  useEffect(() => {
    if (through) changeRecording(false);
  }, [through]);

  const changeTyping = (on: boolean) => {
    latest.current.typing = on;
    setTyping(on);
    if (!on) player.releasePrefix("key:");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!latest.current.typing) return;
      // ⌘を押している間は他のキーのkeyupが届かないことがあるので、先に離す
      if (event.key === "Meta") player.releasePrefix("key:");
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING) || document.querySelector("dialog[open]")) return;
      // 日本語入力中でも弾けるように、isComposingは見ずに event.code で判定する
      if (event.code === "Escape") {
        changeTyping(false);
        return;
      }
      const pitch = keyToPitch(event.code, keymapStore.get());
      if (!pitch) return;
      // 弾くキーは演奏だけに使う（選んだままの選択欄が、文字で切り替わらないようにする）
      event.preventDefault();
      // せまい画面で、見えていない音を弾いたら、そこへ動かす
      setStart((current) => revealStart(current, pitch));
      if (!event.repeat) player.press(`key:${event.code}`, pitch);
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

  // スマホなど、画面の外から弾く口を置く
  useEffect(() => {
    setLiveInput(
      createLiveInput({
        player,
        engine,
        getSong: () => latest.current.song,
        isRecording: () => latest.current.recording,
        act: (name, input) => latest.current.act(name, input),
      }),
    );
    return () => setLiveInput(null);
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

  const hint = through
    ? "記録は「このパターンをくり返す」のときだけできます。"
    : typing
      ? `${
          keymapGuide(keymap, name)
            ?.map(({ keys, sound }) => `${keys.join("・")} が ${sound}`)
            .join("、") ?? "鍵盤に出ている文字のキーで弾けます"
        }。Escで終わります。`
      : "「キーボードで弾く」を押すと、パソコンのキーでも弾けます。";

  return (
    <section className="panel keyboard" aria-labelledby="keyboard-title">
      <div className="panel-head">
        <h2 id="keyboard-title" className="sr-only">鍵盤</h2>
        <button type="button" className="record" data-hint={`弾いた音が、そのまま${NOTE_PART_NAMES[part]}のマス目に入ります。`} aria-pressed={recording} disabled={through} onClick={(event) => {
          if (event.detail !== 0) event.currentTarget.blur();
          void toggleRecording();
        }}>
          <span aria-hidden="true">●</span> {recording ? "記録中（押すと終わる）" : "弾いた音を記録"}
        </button>
        <button
          type="button"
          className="typing"
          data-hint="パソコンのキーで音を鳴らせるようにします。Escで終わります。"
          aria-pressed={typing}
          onClick={(event) => {
            changeTyping(!latest.current.typing);
            // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
            if (event.detail !== 0) event.currentTarget.blur();
          }}
        >
          {typing ? "キーボードで弾くモード：オン" : "キーボードで弾く"}
        </button>
        <BendControl engine={engine} />
        <Midi player={player} />
        <span className="hint" title={hint}>{hint}</span>
        {narrow && (
          <span className="keys-shift">
            <button type="button" title="低い音へ" disabled={!canShift(start, -1)} onClick={() => setStart(shiftStart(start, -1))}>
              <span aria-hidden="true">◀</span><span className="sr-only">低い音へ</span>
            </button>
            <button type="button" title="高い音へ" disabled={!canShift(start, 1)} onClick={() => setStart(shiftStart(start, 1))}>
              <span className="sr-only">高い音へ</span><span aria-hidden="true">▶</span>
            </button>
          </span>
        )}
      </div>
      <div
        className="keys"
        role="group"
        aria-label="鍵盤"
        data-typing={typing}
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
        {shown.map((pitch) => {
          const code = keyCodeFor(pitch, keymap);
          const black = isBlackKey(pitch);
          return (
            <button
              key={pitch}
              type="button"
              className={black ? "key black" : "key"}
              style={black ? blackStyle(pitch, shown) : undefined}
              data-pitch={pitch}
              data-held={held.has(pitch)}
              aria-label={pitchName(pitch)}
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
              <kbd aria-hidden="true">{code === null ? null : name(code)}</kbd>
              <span aria-hidden="true">
                {solfege(pitch)}
                <small>{pitch}</small>
              </span>
            </button>
          );
        })}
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

  // メニューから呼んだときも、結果が見えるように鍵盤を開く
  useUiAction("midi", () => {
    panelStore.set("keyboard");
    if (!access && !busy) void connect();
  });

  return (
    <>
      {!access && (
        <button type="button" className="midi" disabled={busy} onClick={(event) => {
          if (event.detail !== 0) event.currentTarget.blur();
          void connect();
        }}>
          MIDIキーボードを使う
        </button>
      )}
      <span className="keyboard-status" role="status" title={message}>{message}</span>
    </>
  );
}

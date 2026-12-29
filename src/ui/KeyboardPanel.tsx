import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  isBlackKey, NOTE_PART_NAMES, pitchName, PITCHES, pitchSchema, solfege, type Note, type NotePart, type Pitch, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import { createChordPicker, pickedChord } from "../live/chordPicker";
import { chordAt, chordPitches, COMMON_TYPES, MORE_TYPES } from "../live/chords";
import { createKeyInput, offsetLabel } from "../live/keyInput";
import { shortKeys, slotKeys } from "../live/keyboards";
import { keymapGuide } from "../live/keymap";
import { isShown, visibleWhites, WHITES } from "../live/keyWindow";
import { listenMidi } from "../live/midi";
import { createLiveInput, getLiveInput, setLiveInput } from "../live/liveInput";
import { keyCodesFor, shiftPitch } from "../live/pitch";
import { createPlayer } from "../live/player";
import { drumOf, KEY_SETS, PLAY_KIND_NAMES, PLAY_KINDS, type PlayKind } from "../live/playKind";
import type { Act } from "./App";
import { BenderControl } from "./BenderControl";
import { blackStyle } from "./blackKey";
import { ChordPads } from "./ChordPads";
import { DrumPads } from "./DrumPads";
import { activityStores, sectionStore, notePart, panelStore, playKindStore, recordingStore } from "./layoutState";
import { clickedByKey } from "./blur";
import { useStore } from "./store";
import {
  chordStore, chordViewStore, pickStore, playedKeymap, useChords, useChordView, usePick, usePlayedKeymap,
} from "./useChords";
import { useKeyScroll } from "./useKeyScroll";
import { runUiAction, useUiAction } from "./uiActions";
import { keyboardStore, useKeyboardView, useKeymap, useKeyName } from "./useKeymap";
import { useNarrow } from "./useNarrow";
import { useShortcutLabel } from "./useShortcuts";
import { useThrough } from "./useThrough";
import "./keyboard.css";

/** 文字を打つ場所。ここにいる間は、キーで音を鳴らさない。 */
const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, dialog, [contenteditable]';

/**
 * 弾いた音を曲に入れる。和音のように同じ処理の中で続けて届いた分は1回で書いて、
 * 1回の「元に戻す」で全部消えるようにする。
 */
function createRecordBatch(act: (name: string, input: unknown) => unknown) {
  let pending: { note: Note; part: NotePart }[] = [];
  const flush = () => {
    const list = pending;
    pending = [];
    if (list.length === 1) {
      void act("add_note", { ...list[0]!.note, part: list[0]!.part });
      return;
    }
    const rows = (part: NotePart) =>
      list.filter((each) => each.part === part).map(({ note }) => [note.pitch, note.start, note.length]);
    const melody = rows("melody");
    const bass = rows("bass");
    void act("write_pattern", {
      mode: "add",
      ...(melody.length > 0 && { melody }),
      ...(bass.length > 0 && { bass }),
    });
  };
  return (note: Note, part: NotePart): void => {
    if (pending.push({ note, part }) === 1) queueMicrotask(flush);
  };
}

export function KeyboardPanel({ song, engine, act }: { song: Song; engine: Engine; act: Act }) {
  const [held, setHeld] = useState<ReadonlySet<Pitch>>(new Set());
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(false);
  const narrow = useNarrow();
  const part = notePart(useStore(sectionStore));
  const through = useThrough(engine, song);
  const playKind = useStore(playKindStore);
  const noteKeymap = useKeymap();
  const keymap = useKeymap(playKind);
  const playedKeys = usePlayedKeymap(playKind);
  const [chordSlot, setChordSlot] = useState<number | null>(null);
  const [drumHeld, setDrumHeld] = useState<ReadonlySet<number>>(new Set());
  /** ドラムのパッドを押している指やキー。 */
  const drumSources = useRef(new Map<string, number>());
  const name = useKeyName();
  const typingKey = useShortcutLabel()("typing");
  const [input] = useState(createKeyInput);
  const [offset, setOffset] = useState(0);
  // 押している指やマウス
  const pointers = useRef(new Set<number>());
  const scroll = useKeyScroll(narrow, offset, () => pointers.current.size > 0);
  // キーのイベントからは、今の幅の reveal を呼ぶ
  const reveal = useRef(scroll.reveal);
  reveal.current = scroll.reveal;
  const { kind, press } = useKeyboardView();
  const changeOffset = (semitones: number) => {
    input.setOffset(input.base() + semitones);
    setOffset(input.offset());
  };
  // 押している間だけのキーを、離したことにする
  const releaseHolds = () => {
    input.releaseHolds();
    setOffset(input.offset());
  };
  useEffect(releaseHolds, [input, keymap, press]);
  useUiAction("keys-release", releaseHolds);
  // 「元の高さに戻す」はここにまとめる。キー、ボタン、モードの終了で使う
  const resetPitch = (code?: string) => {
    input.resetOffset(code);
    setOffset(input.offset());
    runUiAction("bender-reset");
  };
  // イベントは描画を待たずに届くので、refを正とする
  const latest = useRef({ song, act, recording: false, typing: false });
  Object.assign(latest.current, { song, act });

  const [player] = useState(() =>
    createPlayer({
      engine,
      getSong: () => latest.current.song,
      isRecording: () => latest.current.recording,
      getPart: () => notePart(sectionStore.get()),
      place: createRecordBatch((name, input) => latest.current.act(name, input)),
      onChange: setHeld,
    }),
  );
  const [chords] = useState(() =>
    createChordPicker({
      player,
      book: chordStore.get,
      pick: pickStore,
      onChange: setChordSlot,
      transform: (pitches) => pitches.flatMap((pitch) => shiftPitch(pitch, input.offset()) ?? []),
    }),
  );

  // 空のままなら描き直さない（停止中の操作のたびに releaseAll が呼ばれる）
  const showDrums = () =>
    setDrumHeld((now) => (now.size === 0 && drumSources.current.size === 0 ? now : new Set(drumSources.current.values())));
  const padPress = (source: string, slot: number) => {
    const current = playKindStore.get();
    if (current === "drum") {
      const sound = drumOf(slot);
      if (!sound) return;
      // 音の遅れを増やさないように、画面より先に鳴らす
      getLiveInput()?.drum(sound);
      drumSources.current.set(source, slot);
      showDrums();
    } else if (current === "chord") chords.press(source, slot);
  };
  // 弾き方を切り替えた直後に離しても残らないように、どの弾き方の分も離す
  const releaseSource = (source: string) => {
    player.release(source);
    chords.release(source);
    if (drumSources.current.delete(source)) showDrums();
  };
  const releaseKeys = () => {
    player.releasePrefix("key:");
    chords.releasePrefix("key:");
    for (const source of drumSources.current.keys()) {
      if (source.startsWith("key:")) drumSources.current.delete(source);
    }
    showDrums();
  };
  const releaseAll = () => {
    chords.releaseAll();
    player.releaseAll();
    drumSources.current.clear();
    showDrums();
  };
  // キーやエンジンのイベントからは、今の描画の関数を呼ぶ
  const pads = useRef({ padPress, releaseSource, releaseKeys, releaseAll });
  pads.current = { padPress, releaseSource, releaseKeys, releaseAll };

  const changeRecording = (on: boolean) => {
    latest.current.recording = on;
    setRecording(on);
    recordingStore.set(on);
  };
  const toggleRecording = async () => {
    const on = !latest.current.recording;
    changeRecording(on);
    if (on && !engine.isPlaying() && !(await act("play"))) changeRecording(false);
  };
  useUiAction("record-notes", () => void toggleRecording());
  useEffect(() => () => recordingStore.set(false), []);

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
    if (on) {
      warm();
      return;
    }
    releaseKeys();
    input.releaseShifts();
    input.releaseHolds();
    resetPitch();
  };
  // 始めたキーを押し続けても、くり返しのkeydownでは鳴らない
  useUiAction("typing-start", () => changeTyping(true));

  /** 1打目から遅れないように、コードとドラムの波形を先に作る。 */
  const warm = () => {
    const current = playKindStore.get();
    if (current === "note") return;
    const book = chordStore.get();
    // 「コードを選ぶ」では、番号のコードはキーで鳴らないので、出している種類だけ
    const pick = pickStore.get();
    const list = chordViewStore.get() === "all"
      ? (pick.more ? MORE_TYPES : COMMON_TYPES).map((type) => pickedChord(pick, type))
      : KEY_SETS.chord.sounds.map((slot) => chordAt(book, slot));
    const pitches = current === "drum" ? [] : list.flatMap((chord) => (chord ? chordPitches(chord) : []));
    getLiveInput()?.warm([...new Set(pitches)]);
  };
  const changeKind = (next: PlayKind) => {
    playKindStore.set(next);
    getLiveInput()?.unlock();
    warm();
  };

  // 音色やコードを変えたときも作り直す。開いたときは、まだ音を出せないので呼ばない
  const opened = useRef(false);
  const chordBook = useChords();
  const chordView = useChordView();
  const pick = usePick();
  useEffect(() => {
    if (opened.current) warm();
    opened.current = true;
  }, [song.kits, song.melodySound, song.bassSound, part, chordBook, chordView, pick.root, pick.bass, pick.more]);

  // どこから切り替えても、鳴っている音と上げ下げを残さない
  const onKindChange = useRef(() => {});
  onKindChange.current = () => {
    pointers.current.clear();
    releaseAll();
    input.releaseShifts();
    input.releaseHolds();
    resetPitch();
  };
  useEffect(() => playKindStore.subscribe(() => onKindChange.current()), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!latest.current.typing) return;
      // ⌘を押している間は他のキーのkeyupが届かないことがあるので、先に離す
      if (event.key === "Meta") {
        pads.current.releaseKeys();
        releaseHolds();
      }
      // Shiftが押されていないなら、keyupを取りこぼしていても離したことにする
      if (!event.shiftKey) {
        for (const code of input.releaseShifts()) pads.current.releaseSource(`key:${code}`);
        setOffset(input.offset());
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING) || document.querySelector("dialog[open]")) return;
      // 日本語入力中でも弾けるように、isComposingは見ずに event.code で判定する
      if (event.code === "Escape") {
        // タッチで弾く画面が、同じEscで閉じないようにする
        event.preventDefault();
        changeTyping(false);
        return;
      }
      const current = playKindStore.get();
      const { used, slot, pitch, reset, released } = input.keydown(
        event, playedKeymap(current), keyboardStore.get().press, KEY_SETS[current].actionBase,
      );
      for (const code of released) pads.current.releaseSource(`key:${code}`);
      if (reset) resetPitch(event.code);
      else setOffset(input.offset());
      if (!used) return;
      // 置いてあるキーは演奏だけに使う（「/」で検索が出たり、Backspaceで並びが消えたりしないようにする）
      if (!event.code.startsWith("Shift")) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (current !== "note") {
        if (slot !== null && !event.repeat) pads.current.padPress(`key:${event.code}`, slot);
        return;
      }
      if (!pitch) return;
      // 見えていない音を弾いたら、そこへ動かす
      reveal.current(pitch);
      if (!event.repeat) player.press(`key:${event.code}`, pitch);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      for (const code of input.keyup(event)) pads.current.releaseSource(`key:${code}`);
      setOffset(input.offset());
    };
    const releaseAll = () => pads.current.releaseAll();
    // 画面を離れるとShiftのkeyupが届かないので、離したことにする
    const onBlur = () => {
      input.releaseShifts();
      releaseHolds();
      releaseAll();
    };
    const onVisibility = () => {
      if (document.hidden) onBlur();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    const unsubscribe = engine.subscribe(() => {
      if (engine.isPlaying()) return;
      releaseAll();
      changeRecording(false);
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      player.silence();
      chords.releaseAll();
    };
  }, [engine, input, player, chords]);

  // スマホなど、画面の外から弾く口を置く
  useEffect(() => {
    setLiveInput(
      createLiveInput({
        player,
        engine,
        getSong: () => latest.current.song,
        getPart: () => notePart(sectionStore.get()),
        isRecording: () => latest.current.recording,
        act: (name, input) => latest.current.act(name, input),
      }),
    );
    return () => setLiveInput(null);
  }, [engine, player]);

  // 押している指やマウスごとに、鍵盤の上を滑らせた先へ音を移す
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

  /** 今の高さで、その鍵の音が鳴るキー。 */
  const keysFor = (pitch: Pitch) => {
    const source = shiftPitch(pitch, -offset);
    return source ? keyCodesFor(source, noteKeymap, kind) : [];
  };

  const keyLists = PITCHES.map(keysFor);
  const range = `${WHITES[scroll.first]}〜${WHITES[scroll.last]}`;

  const drums = playKind === "drum";
  const typingGuide = () => {
    if (playKind === "chord" && chordView === "all") {
      return `${name("Digit1")}〜${name("Equal")} で音の名前、${name("KeyA")}〜${name("Semicolon")} で種類を選びます`;
    }
    if (playKind === "chord") return "置いたキーを押すと、そのコードが鳴ります";
    if (drums) return "置いたキーを押すと、ドラムが鳴ります";
    return (
      keymapGuide(noteKeymap, name)
        ?.map(({ keys, sound }) => `${keys.join("・")} が ${sound}`)
        .join("、") ?? "鍵盤に出ている文字のキーで弾けます"
    );
  };
  const hint = through
    ? "記録は「並びを通して再生」を外しているときだけできます。"
    : typing && offset !== 0
      ? `高さは${offsetLabel(offset)}です。Escで終わります。`
      : typing
        ? `${typingGuide()}。Escで終わります。`
        : "「キーボードで弾く」を押すと、パソコンのキーでも弾けます。";

  const padsProps = {
    song,
    engine,
    act,
    typing,
    held: drums ? drumHeld : new Set(chordSlot === null ? [] : [chordSlot]),
    keysOf: (slot: number) => slotKeys(playedKeys, slot, kind).map(name),
    press: padPress,
    release: releaseSource,
  };

  return (
    <section className="panel keyboard" aria-labelledby="keyboard-title">
      <div className="panel-head">
        <h2 id="keyboard-title" className="sr-only">鍵盤</h2>
        <div className="part-switch" role="group" aria-label="弾き方">
          {PLAY_KINDS.map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={playKind === each}
              onClick={(event) => {
                if (event.detail !== 0) event.currentTarget.blur();
                changeKind(each);
              }}
            >
              {PLAY_KIND_NAMES[each]}
            </button>
          ))}
        </div>
        <button type="button" className="record" data-hint={`弾いた音が、そのまま${drums ? "ドラム" : NOTE_PART_NAMES[part]}のマス目に入ります。`} aria-pressed={recording} disabled={through} onClick={(event) => {
          if (event.detail !== 0) event.currentTarget.blur();
          void toggleRecording();
        }}>
          <span aria-hidden="true">●</span> {recording ? "記録中（押すと終わる）" : "弾いた音を記録"}
        </button>
        <button
          type="button"
          className="typing"
          data-hint={`パソコンのキーで音を鳴らせるようにします。${typingKey ? `${typingKey}キーでも始められます。` : ""}Escで終わります。`}
          aria-pressed={typing}
          onClick={(event) => {
            changeTyping(!latest.current.typing);
            // マウスで押したあとにフォーカスが残ると、次のSpaceが再生にならない
            if (event.detail !== 0) event.currentTarget.blur();
          }}
        >
          {typing ? "キーボードで弾くモード：オン" : "キーボードで弾く"}
        </button>
        {/* 広い画面では、マウスでも弾く高さを変えられるように、いつも出す。せまい画面は行を増やさないように隠す */}
        {(typing || !narrow) && (
          <span className="keyboard-offset" role="group" aria-label="弾く高さ" title={drums ? "ドラムでは使えません" : undefined}>
            高さ
            <OffsetButton title="1オクターブ下げる" disabled={drums} onPress={() => changeOffset(-12)}>▼</OffsetButton>
            <OffsetButton title="元の高さに戻す" disabled={drums} onPress={() => resetPitch()}>{offsetLabel(offset)}</OffsetButton>
            <OffsetButton title="1オクターブ上げる" disabled={drums} onPress={() => changeOffset(12)}>▲</OffsetButton>
          </span>
        )}
        <BenderControl engine={engine} typing={typing} />
        <Midi player={player} />
        <span className="hint" title={hint}>{hint}</span>
        {playKind === "note" && (
          <span className="keys-shift" role="group" aria-label="見える範囲">
            <button type="button" title="低い音へ" disabled={scroll.atStart} onClick={() => scroll.step(-1)}>
              <span aria-hidden="true">◀</span><span className="sr-only">低い音へ</span>
            </button>
            <span className="keys-range">{range}</span>
            <button type="button" title="高い音へ" disabled={scroll.atEnd} onClick={() => scroll.step(1)}>
              <span className="sr-only">高い音へ</span><span aria-hidden="true">▶</span>
            </button>
          </span>
        )}
      </div>
      {/* 横の位置を覚えたまま戻れるように、鍵盤は隠すだけにする */}
      <div className="keys-scroll" hidden={playKind !== "note"}>
        <div
          ref={scroll.keys}
          className="keys"
          style={{ width: `${(WHITES.length / visibleWhites(narrow)) * 100}%` }}
          role="group"
          aria-label="鍵盤"
          data-typing={typing}
          data-multi={keyLists.some((codes) => codes.length > 1)}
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
          {PITCHES.map((pitch, index) => {
            const codes = keyLists[index]!;
            const black = isBlackKey(pitch);
            return (
              <button
                key={pitch}
                type="button"
                className={black ? "key black" : "key"}
                style={black ? blackStyle(pitch, PITCHES) : undefined}
                // Tabで全部の鍵を通らないように、見えている鍵だけにする
                tabIndex={isShown(pitch, scroll) ? 0 : -1}
                data-pitch={pitch}
                data-held={held.has(pitch)}
                aria-label={pitchName(pitch)}
                onKeyDown={onKeyButton(pitch)}
                onKeyUp={onKeyButton(pitch)}
                onBlur={() => player.release(`button:${pitch}`)}
                // 読み上げソフトからの操作は押しっぱなしにできないので、短く鳴らす
                onClick={(event) => {
                  if (!clickedByKey(event)) return;
                  player.press(`click:${pitch}`, pitch);
                  setTimeout(() => player.release(`click:${pitch}`), 300);
                }}
              >
                <kbd aria-hidden="true">{shortKeys(codes.map(name))}</kbd>
                <span aria-hidden="true">
                  {solfege(pitch)}
                  <small>{pitch}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {playKind !== "note" && (
        <div className="pads-area">
          {drums ? <DrumPads {...padsProps} /> : <ChordPads {...padsProps} />}
        </div>
      )}
    </section>
  );
}

function OffsetButton({ title, disabled, onPress, children }: {
  title: string;
  disabled: boolean;
  onPress(): void;
  children: string;
}) {
  return (
    <button
      type="button"
      title={disabled ? "ドラムでは使えません" : title}
      disabled={disabled}
      // 今の高さの表示は、読み上げでも分かるようにする
      aria-label={children === "▼" || children === "▲" ? title : `${children}。${title}`}
      onClick={(event) => {
        if (event.detail !== 0) event.currentTarget.blur();
        onPress();
      }}
    >
      {children}
    </button>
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

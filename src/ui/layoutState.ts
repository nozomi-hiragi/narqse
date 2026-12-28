import { useSyncExternalStore } from "react";
import type { NotePart } from "../core/song";
import { PLAY_KINDS, type PlayKind } from "../live/playKind";
import { createStore } from "./store";

export const PANELS = ["keyboard", "recording", "mixer", "effects"] as const;
export type Panel = (typeof PANELS)[number];
export const PANEL_NAMES: Record<Panel, string> = { keyboard: "鍵盤", recording: "録音", mixer: "ミキサー", effects: "音の加工" };

// 高さがない画面では、パネルが打ち込み画面を隠すので、初めての人には打ち込み画面から見せる
const lowAtStart = typeof window !== "undefined" && window.matchMedia?.("(max-height: 500px)").matches;

/** 下のパネルに出しているもの。none は閉じた状態。 */
export const panelStore = createStore<Panel | "none">(lowAtStart ? "none" : "keyboard", "narqse:panel", (text) =>
  text === "none" ? "none" : (PANELS.find((panel) => panel === text) ?? null),
);

/** 打ち込み画面の段。いつも、どれか1つだけが開いている。 */
export type Section = "drums" | "chords" | "melody";
/** 開いている段。音符の段は、メロディとベースのどちらを打ち込むかまで分ける。 */
export type Editor = "drums" | "chords" | NotePart;
export const editorStore = createStore<Editor>("drums");

// 音符の段を閉じている間も、メロディとベースのどちらだったかを覚えておく
let lastNotePart: NotePart = "melody";
editorStore.subscribe(() => {
  const editor = editorStore.get();
  if (editor === "melody" || editor === "bass") lastNotePart = editor;
});

export const sectionOf = (editor: Editor): Section => (editor === "bass" ? "melody" : editor);
/** 音符を置く列。ほかの段を開いているときは、最後に選んだ列。 */
export const notePart = (editor: Editor): NotePart => (editor === "melody" || editor === "bass" ? editor : lastNotePart);

/** 段を開く。前に開いていた段は縮む。 */
export function openSection(section: Section): void {
  if (sectionOf(editorStore.get()) !== section) editorStore.set(section === "melody" ? lastNotePart : section);
}

/** 鍵盤の弾き方。単音、コード、ドラム。 */
export const playKindStore = createStore<PlayKind>("note", "narqse:play-kind", (text) => PLAY_KINDS.find((kind) => kind === text) ?? null);

/** パネルを隠していても、動いていることを知らせる短い文。空なら何も動いていない。 */
export const activityStores = {
  keyboard: createStore<string>(""),
  recording: createStore<string>(""),
  mixer: createStore<string>(""),
  effects: createStore<string>(""),
} as const;

/** 鍵盤の部品が、弾いた音を記録中か。タッチで弾く画面にも出す。 */
export const recordingStore = createStore<boolean>(false);

/** 縦に長いスマホなど、幅がせまい画面。 */
export const NARROW_QUERY = "(max-width: 800px)";
/** 横向きのスマホなど、高さがない画面。 */
export const SHORT_QUERY = "(max-height: 500px)";
/** メニューを☰にまとめる画面。 */
export const COMPACT_QUERY = `${NARROW_QUERY}, ${SHORT_QUERY}`;

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
/** 指で触れる画面。 */
export const useTouchScreen = () => useMedia("(any-pointer: coarse)");
export const useShort = () => useMedia(SHORT_QUERY);
export const useCompact = () => useMedia(COMPACT_QUERY);

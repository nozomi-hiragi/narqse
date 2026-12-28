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
export type Section = "drums" | "chords" | NotePart;
/** 開いている段。ほかの段は縮む。 */
export const sectionStore = createStore<Section>("drums");

export const isNoteSection = (section: Section): section is NotePart => section === "melody" || section === "bass";

// ドラムやコードを開いている間も、メロディとベースのどちらだったかを覚えておく
let lastNotePart: NotePart = "melody";
sectionStore.subscribe(() => {
  const section = sectionStore.get();
  if (isNoteSection(section)) lastNotePart = section;
});

/** 弾いた音や鼻歌を入れる段。ドラムかコードを開いているときは、最後に開いた方。 */
export const notePart = (section: Section): NotePart => (isNoteSection(section) ? section : lastNotePart);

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

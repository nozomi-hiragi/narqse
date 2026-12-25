import { useEffect, useRef } from "react";

/** メニューや操作の帯から、離れた部品の画面や機能を呼ぶための名前。 */
export type UiAction =
  | "songs" | "songs-new" | "songs-import" | "songs-export"
  | "presets" | "help" | "settings" | "shortcuts" | "about" | "update" | "install" | "tour" | "connect" | "phone" | "keymap" | "midi" | "export-wav" | "bender-reset" | "keys-release" | "typing-start" | "record-notes" | "touch-play" | "chords" | "hum";

const handlers = new Map<UiAction, () => void>();

/** 部品の側で、呼ばれたときの動きを登録する。部品が画面にある間だけ有効。 */
export function useUiAction(name: UiAction, handler: () => void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const call = () => latest.current();
    handlers.set(name, call);
    return () => {
      if (handlers.get(name) === call) handlers.delete(name);
    };
  }, [name]);
}

/** 呼び出す。音やファイル選択には利用者の操作が要るので、クリックの処理の中から直接呼ぶ。 */
export function runUiAction(name: UiAction): void {
  handlers.get(name)?.();
}

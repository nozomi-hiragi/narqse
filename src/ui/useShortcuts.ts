import { useEffect, useRef, useSyncExternalStore } from "react";
import { ownerOf, strokeOf, type CommandId } from "../live/shortcuts";
import { createShortcutsStore } from "../storage/shortcuts";

export const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/** メニューと設定の画面で共有する、今のショートカットキー。 */
export const shortcutsStore = createShortcutsStore(undefined, isMac);

export function useShortcuts() {
  return useSyncExternalStore(shortcutsStore.subscribe, shortcutsStore.get);
}

/** 文字を打つ場所。入力欄の「元に戻す」などを奪わない。 */
const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, [contenteditable]';

/** ショートカットキーが押されたら、その操作を呼ぶ。1か所だけで使う。 */
export function useShortcutKeys(handlers: Record<CommandId, () => void>): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const stroke = strokeOf(event);
      if (stroke === null) return;
      const shortcuts = shortcutsStore.get();
      // Shift+Spaceは、ほかで使っていなければSpaceと同じ
      const id = ownerOf(shortcuts, stroke) ?? (stroke === "Shift+Space" ? ownerOf(shortcuts, "Space") : null);
      if (id === null) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING)) return;
      const open = document.querySelector("dialog[open]") !== null;
      if (!event.ctrlKey && !event.altKey && !event.metaKey) {
        if (open || target?.closest("select, dialog")) return;
        // Spaceは、選んでいる部品を押すキー
        if (event.code === "Space" && target?.closest("button, input, a, summary")) return;
      }
      if (open && (id === "help" || id === "settings")) return;
      event.preventDefault();
      if (event.repeat && id !== "undo" && id !== "redo") return;
      latest.current[id]();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

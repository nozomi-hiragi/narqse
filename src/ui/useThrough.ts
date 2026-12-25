import { useCallback, useSyncExternalStore } from "react";
import { effectiveMode } from "../core/patterns";
import type { Song } from "../core/song";
import type { Engine } from "../core/types";

/** 並びの通し再生を選んでいるか。 */
export function useThrough(engine: Engine, song: Song): boolean {
  const mode = useSyncExternalStore(
    useCallback((listener: () => void) => engine.subscribe(listener), [engine]),
    () => engine.playMode(),
  );
  return effectiveMode(mode, song) === "song";
}

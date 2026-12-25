import { hasPattern } from "../core/patterns";
import type { Recording } from "../core/song";
import type { History } from "../core/types";

/** 録り終えた音を曲に付ける。画面からの録音だけが使う（命令にはしない）。録ったパターンがもう無ければ付けない。 */
export function attachRecording(history: History, recording: Recording): boolean {
  if (!hasPattern(history.getSong(), recording.pattern ?? "A")) return false;
  history.update((song) => ({ ...song, recording }));
  return true;
}

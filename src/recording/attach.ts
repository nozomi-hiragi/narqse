import type { Recording } from "../core/song";
import type { History } from "../core/types";

/** 録り終えた音を曲に付ける。画面からの録音だけが使う（命令にはしない）。 */
export function attachRecording(history: History, recording: Recording): void {
  history.update((song) => ({ ...song, recording }));
}

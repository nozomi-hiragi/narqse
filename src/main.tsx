import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../qizu/app/client";
import { openWebSocket } from "../qizu/app/websocket";
import { openSongLibrary } from "./storage/library";
import { cleanupRecordings, recordingLibrary } from "./storage/recordings";
import { createRecorder } from "./recording/recorder";
import { createEngine } from "./audio/engine";
import { createHistory } from "./core/history";
import { callCommand, createCommands } from "./core/commands";
import { App } from "./ui/App";
import { startPwa } from "./pwa/start";

const library = openSongLibrary();
const history = createHistory(library.song);
const engine = createEngine(() => history.getSong());
history.subscribe(() => engine.songChanged(history.getSong()));

const commands = createCommands({ history, transport: engine });
// AIからの変更は、1つずつ元に戻せるようにまとめない
const aiCommands = createCommands({ history, transport: engine, merge: false });
const songs = library.connect({
  history,
  recordings: recordingLibrary,
  // 曲を切り替える前に、録音と再生を止める。保存中の録音は別の曲に付いてしまうので待ってもらう
  beforeSwitch: () => {
    if (recorder.getState().phase === "saving") throw new Error("録音を保存しています。終わってからもう一度選んでください");
    recorder.cancel();
    engine.stop();
  },
});
void cleanupRecordings(recordingLibrary, history.getSong(), library.storage);
const recorder = createRecorder({ engine, history, library: recordingLibrary });
const client = createClient({ app: "narqse", tools: aiCommands, transport: openWebSocket });
const pwa = startPwa({ autosave: songs, engine, recorder });

const root = document.getElementById("root");
if (!root) throw new Error("#root が見つかりません");

createRoot(root).render(
  <StrictMode>
    <App
      history={history}
      engine={engine}
      autosave={songs}
      songs={songs}
      recorder={recorder}
      client={client}
      pwa={pwa}
      run={(name, input) => callCommand(commands, name, input)}
    />
  </StrictMode>,
);

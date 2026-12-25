import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../qizu/app/client";
import { openWebSocket } from "../qizu/app/websocket";
import { createAutosave, defaultStorage, loadSong, BROKEN_KEY } from "./storage/autosave";
import { cleanupRecordings, recordingLibrary } from "./storage/recordings";
import { createRecorder } from "./recording/recorder";
import { createEngine } from "./audio/engine";
import { createHistory } from "./core/history";
import { callCommand, createCommands } from "./core/commands";
import { App } from "./ui/App";

const history = createHistory(loadSong());
const engine = createEngine(() => history.getSong());
history.subscribe(() => engine.songChanged(history.getSong()));

const commands = createCommands({ history, transport: engine });
const autosave = createAutosave(history);
void cleanupRecordings(recordingLibrary, history.getSong(), defaultStorage()?.getItem(BROKEN_KEY));
const recorder = createRecorder({ engine, history, library: recordingLibrary });
const client = createClient({ app: "narqse", tools: commands, transport: openWebSocket });

const root = document.getElementById("root");
if (!root) throw new Error("#root が見つかりません");

createRoot(root).render(
  <StrictMode>
    <App
      history={history}
      engine={engine}
      autosave={autosave}
      recorder={recorder}
      client={client}
      run={(name, input) => callCommand(commands, name, input)}
    />
  </StrictMode>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createAutosave, loadSong } from "./storage/autosave";
import { createEngine } from "./audio/engine";
import { createHistory } from "./core/history";
import { callCommand, createCommands } from "./core/commands";
import { App } from "./ui/App";

const history = createHistory(loadSong());
const engine = createEngine(() => history.getSong());
history.subscribe(() => engine.songChanged(history.getSong()));

const commands = createCommands({ history, transport: engine });
const autosave = createAutosave(history);

const root = document.getElementById("root");
if (!root) throw new Error("#root が見つかりません");

createRoot(root).render(
  <StrictMode>
    <App
      history={history}
      engine={engine}
      autosave={autosave}
      run={(name, input) => callCommand(commands, name, input)}
    />
  </StrictMode>,
);

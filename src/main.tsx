import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../qizu/app/client";
import { openWebSocket } from "../qizu/app/websocket";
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
const client = createClient({ app: "narqse", tools: commands, transport: openWebSocket });

const root = document.getElementById("root");
if (!root) throw new Error("#root が見つかりません");

createRoot(root).render(
  <StrictMode>
    <App
      history={history}
      engine={engine}
      autosave={autosave}
      client={client}
      run={(name, input) => callCommand(commands, name, input)}
    />
  </StrictMode>,
);

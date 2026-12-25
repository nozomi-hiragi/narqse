import { useRef, type KeyboardEvent } from "react";
import type { Song } from "../core/song";
import type { Engine, Recorder } from "../core/types";
import type { Act } from "./App";
import { EffectsPanel } from "./EffectsPanel";
import { HintLine } from "./HintLine";
import { KeyboardPanel } from "./KeyboardPanel";
import { activityStores, PANEL_NAMES, PANELS, panelStore, useShort, type Panel } from "./layoutState";
import { MixerPanel } from "./MixerPanel";
import { RecordingPanel } from "./RecordingPanel";
import { useStore } from "./store";
import { runUiAction } from "./uiActions";
import "./bottom-panel.css";

/** 下のパネル。音や録音が止まらないように、どれも常に置いて、出さないものは隠す。 */
export function BottomPanel({ song, engine, recorder, act }: {
  song: Song;
  engine: Engine;
  recorder: Recorder;
  act: Act;
}) {
  const panel = useStore(panelStore);
  const short = useShort();
  // 「開く」で戻す先
  const last = useRef<Panel>("keyboard");
  if (panel !== "none") last.current = panel;
  const current = last.current;

  const onKeyDown = (event: KeyboardEvent) => {
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = PANELS[(PANELS.indexOf(current) + delta + PANELS.length) % PANELS.length]!;
    panelStore.set(next);
    document.getElementById(`bottom-tab-${next}`)?.focus();
  };

  return (
    <div className="bottom" data-open={panel !== "none"}>
      <div className="bottom-bar">
        <div className="bottom-tabs" role="tablist" aria-label="下のパネル" onKeyDown={onKeyDown}>
          {PANELS.map((id) => (
            <Tab key={id} id={id} selected={panel === id} tabbable={current === id} />
          ))}
        </div>
        <HintLine />
        {panel === "keyboard" && (
          <button
            type="button"
            className="bottom-keymap"
            aria-haspopup="dialog"
            onClick={(event) => {
              // 閉じたあとにフォーカスが戻ると、次のSpaceが再生にならない
              if (event.detail !== 0) event.currentTarget.blur();
              runUiAction("keymap");
            }}
          >
            キー配置を変える
          </button>
        )}
        <button
          type="button"
          className="bottom-toggle"
          aria-expanded={panel !== "none"}
          onClick={(event) => {
            if (event.detail !== 0) event.currentTarget.blur();
            panelStore.set(panel === "none" ? current : "none");
          }}
        >
          {panel === "none" ? "▲ 開く" : short ? "▼ 打ち込みに戻る" : "▼ 閉じる"}
        </button>
      </div>
      <div className="bottom-pane" role="tabpanel" id="bottom-pane-keyboard" aria-labelledby="bottom-tab-keyboard" hidden={panel !== "keyboard"}>
        <KeyboardPanel song={song} engine={engine} act={act} />
      </div>
      <div className="bottom-pane" role="tabpanel" id="bottom-pane-recording" aria-labelledby="bottom-tab-recording" hidden={panel !== "recording"}>
        <RecordingPanel song={song} engine={engine} recorder={recorder} act={act} />
      </div>
      <div className="bottom-pane" role="tabpanel" id="bottom-pane-mixer" aria-labelledby="bottom-tab-mixer" hidden={panel !== "mixer"}>
        <MixerPanel song={song} act={act} />
      </div>
      <div className="bottom-pane" role="tabpanel" id="bottom-pane-effects" aria-labelledby="bottom-tab-effects" hidden={panel !== "effects"}>
        <EffectsPanel song={song} act={act} />
      </div>
    </div>
  );
}

function Tab({ id, selected, tabbable }: { id: Panel; selected: boolean; tabbable: boolean }) {
  const activity = useStore(activityStores[id]);
  return (
    <button
      type="button"
      role="tab"
      id={`bottom-tab-${id}`}
      className={`bottom-tab ${id}`}
      aria-selected={selected}
      aria-controls={`bottom-pane-${id}`}
      tabIndex={tabbable ? 0 : -1}
      onClick={(event) => {
        if (event.detail !== 0) event.currentTarget.blur();
        // 出ているタブをもう一度押すと閉じる
        panelStore.set(selected ? "none" : id);
      }}
    >
      {PANEL_NAMES[id]}
      {activity && <span className="bottom-activity">● {activity}</span>}
    </button>
  );
}

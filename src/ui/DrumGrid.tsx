import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { countHits, drumRowNames, kitOfRow, kitSlots } from "../core/drumRows";
import {
  DRUM_KIT_NAMES, DRUM_ROWS_MAX, DRUM_SHORT_NAMES, DRUMS_BY_ROLE, songSteps, type DrumKit, type DrumRow, type DrumSound, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { blurOnMouse } from "./blur";
import { DrumKitSlots } from "./DrumKitSelect";
import { Fold, useLabelWidth } from "./Fold";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { RhythmSelect } from "./RhythmSelect";
import "./drum-grid.css";

/** 役割ごとに分けた、音の選択肢。 */
const soundOptions = DRUMS_BY_ROLE.map(({ role, name, sounds }) => (
  <optgroup key={role} label={name}>
    {sounds.map((sound) => <option key={sound} value={sound}>{DRUM_SHORT_NAMES[sound]}</option>)}
  </optgroup>
));

interface RowActions {
  toggle(row: DrumRow, kit: DrumKit, step: number, next: boolean): void;
  setSound(row: DrumRow, kit: DrumKit, sound: string): void;
  setSlot(row: DrumRow, slot: string): void;
  remove(row: DrumRow): void;
}

/** 中身が変わった行だけを描き直す。pattern は、付いているステップが"1"の文字列。kits は "番号:キット" を並べた文字列。 */
const DrumRowView = memo(function DrumRowView({ row, index, name, kit, kits, pattern, removable, cursorCol, onCursor, actions }: {
  row: DrumRow;
  index: number;
  name: string;
  kit: DrumKit;
  kits: string;
  pattern: string;
  removable: boolean;
  cursorCol: number;
  onCursor(row: number, col: number): void;
  actions: RowActions;
}) {
  const slots = kits.split(",").map((text) => text.split(":") as [string, DrumKit]);
  return (
    <div className="row">
      <div className="label">
        {/* 見えている字の上に、透明な選択欄を重ねる */}
        <span className="drum-name" data-hint="押すと、この行の音を変えられます。打った場所はそのままです。">
          {name}
          <select aria-label={`${name}の音`} value={row.sound} onChange={(event) => actions.setSound(row, kit, event.target.value)}>
            {soundOptions}
          </select>
        </span>
        {slots.length > 1 && (
          <span className="kit-number drum-slot" data-hint="この行で使うキットの番号です。">
            {row.slot}
            <select aria-label={`${name}のキット`} value={row.slot} onChange={(event) => actions.setSlot(row, event.target.value)}>
              {slots.map(([slot, id]) => <option key={slot} value={slot}>{slot} {DRUM_KIT_NAMES[id]}</option>)}
            </select>
          </span>
        )}
        {removable && (
          <button type="button" className="drum-remove" aria-label={`${name}を削除`} onClick={() => actions.remove(row)}>×</button>
        )}
      </div>
      <div className="cells" style={columns(pattern.length)}>
        {Array.from(pattern, (mark, step) => (
          <button
            key={step}
            type="button"
            className={cellClass(step)}
            aria-label={`${name} ${stepName(step)}`}
            aria-pressed={mark === "1"}
            onClick={() => actions.toggle(row, kit, step, mark !== "1")}
            {...rovingCell(index, step, cursorCol, onCursor)}
          />
        ))}
      </div>
    </div>
  );
});

export function DrumGrid({ song, open, engine, playing, act }: {
  song: Song;
  /** 段が開いているか。閉じている間は、細く見せるだけ。 */
  open: boolean;
  engine: Engine;
  playing: boolean;
  act: Act;
}) {
  const steps = songSteps(song);
  const scrollRef = useSyncedScroll();
  const rows = song.drumRows;
  const names = drumRowNames(rows);
  const kits = kitSlots(song).map((slot) => `${slot}:${song.kits[slot]}`).join();
  const { cursorCol, onCursor, gridProps } = useRovingGrid(rows.length, steps);
  /** 消してよいかを聞いている行。 */
  const [asking, setAsking] = useState<DrumRow | null>(null);
  useLabelWidth(scrollRef, open, `${[...names.values()].join()}|${kits}`);

  // 足した行は一番下に出るので、ドラムの中だけをそこまで動かす
  const added = useRef(false);
  useLayoutEffect(() => {
    if (added.current) [...(scrollRef.current?.querySelectorAll(".body .label") ?? [])].at(-1)?.scrollIntoView({ block: "nearest" });
    added.current = false;
  }, [rows, scrollRef]);

  const songRef = useRef(song);
  songRef.current = song;
  // 行を描き直さないように、中の関数は最初の1回だけ作る（act と engine は変わらない）
  const [actions] = useState<RowActions>(() => ({
    async toggle(row, kit, step, next) {
      if ((await act("set_drum", { row: row.id, step, on: next })) && next) engine.previewDrum(row.sound, kit);
    },
    async setSound(row, kit, sound) {
      if (await act("change_drum_row", { row: row.id, sound })) engine.previewDrum(sound as DrumSound, kit);
    },
    async setSlot(row, value) {
      const slot = Number(value) as DrumRow["slot"];
      if (await act("change_drum_row", { row: row.id, slot })) engine.previewDrum(row.sound, songRef.current.kits[slot]);
    },
    remove(row) {
      if (countHits(songRef.current, row.id) > 0) setAsking(row);
      else void act("remove_drum_row", { row: row.id });
    },
  }));

  const add = async (sound: string) => {
    added.current = true;
    if (await act("add_drum_row", { sound })) engine.previewDrum(sound as DrumSound);
    else added.current = false;
  };

  return (
    <>
      <Fold
        section="drums"
        open={open}
        title="ドラム"
        className="drums"
        tools={<>
          <RhythmSelect song={song} act={act} />
          <DrumKitSlots song={song} engine={engine} act={act} />
          <VolumeSlider label="ドラムの音量" target="drums" value={song.volumes.drums} act={act} />
        </>}
      >
        <div className="scroll" ref={scrollRef}>
          <div className="sheet" style={sheetStyle(steps)}>
            <Ruler steps={steps} />
            <div
              className="body"
              role="group"
              aria-label="ドラムのマス目"
              style={{ "--rows": rows.length } as CSSProperties}
              {...gridProps}
              // 選択欄は、マウスを押したときの動きを止めると開かない
              onMouseDown={(event) => {
                if (!(event.target instanceof HTMLSelectElement)) gridProps.onMouseDown(event);
              }}
              onKeyDown={(event) => {
                if (!(event.target instanceof HTMLSelectElement)) gridProps.onKeyDown(event);
              }}
            >
              {rows.map((row, index) => {
                const on = new Set(song.drums[row.id]);
                return (
                  <DrumRowView
                    key={row.id}
                    row={row}
                    index={index}
                    name={names.get(row.id)!}
                    kit={kitOfRow(song, row)}
                    kits={kits}
                    pattern={Array.from({ length: steps }, (_, step) => (on.has(step) ? "1" : "0")).join("")}
                    removable={rows.length > 1}
                    cursorCol={cursorCol(index)}
                    onCursor={onCursor}
                    actions={actions}
                  />
                );
              })}
              <Playhead engine={engine} playing={playing} steps={steps} />
            </div>
          </div>
        </div>
        <div className="fold-foot">
          <select
            className="drum-add"
            aria-label="トラックを追加"
            value=""
            disabled={rows.length >= DRUM_ROWS_MAX}
            onChange={(event) => void add(event.target.value)}
          >
            <option value="">＋ トラックを追加</option>
            {soundOptions}
          </select>
        </div>
      </Fold>
      {asking && (
        <RemoveDialog
          name={names.get(asking.id) ?? ""}
          elsewhere={song.otherPatterns.some((p) => p.drums[asking.id])}
          onClose={() => setAsking(null)}
          onRemove={() => void act("remove_drum_row", { row: asking.id })}
        />
      )}
    </>
  );
}

/** 音を打ってある行を消す前に、1回だけ聞く。 */
function RemoveDialog({ name, elsewhere, onClose, onRemove }: {
  name: string;
  /** 開いていないパターンにも打ってあるか。 */
  elsewhere: boolean;
  onClose(): void;
  onRemove(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      className="drum-confirm"
      aria-labelledby="drum-confirm-title"
      onClose={onClose}
      // 中身が全体を覆うので、dialog自身が押されるのは外側だけ
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div>
        <h2 id="drum-confirm-title">「{name}」を削除しますか？</h2>
        <p>打った音も一緒に消えます。{elsewhere && "ほかのパターンに打った音も消えます。"}</p>
        <button type="button" onClick={(event) => { blurOnMouse(event); close(); }}>やめる</button>
        <button type="button" className="danger" onClick={() => { onRemove(); close(); }}>削除</button>
      </div>
    </dialog>
  );
}

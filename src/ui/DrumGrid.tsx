import { memo, useLayoutEffect, useRef, useState } from "react";
import { countHits, drumRowNames, kitOfRow, kitSlots } from "../core/drumRows";
import {
  DRUM_KIT_NAMES, DRUM_ROWS_MAX, DRUM_SHORT_NAMES, DRUMS_BY_ROLE, songSteps, type DrumKit, type DrumRow, type DrumSound, type Song,
} from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { ConfirmDialog, SmallDialog } from "./ConfirmDialog";
import { DrumKitSlots } from "./DrumKitSelect";
import { Fold, useLabelWidth } from "./Fold";
import {
  Playhead, Ruler, VolumeSlider, cellClass, columns, rovingCell, sheetStyle, stepName, useRovingGrid, useSyncedScroll,
} from "./grid";
import { RhythmSelect } from "./RhythmSelect";
import { useDrumDrag } from "./useDrumDrag";
import "./drum-grid.css";

/** 役割ごとに分けた、音の選択肢。 */
const soundOptions = DRUMS_BY_ROLE.map(({ role, name, sounds }) => (
  <optgroup key={role} label={name}>
    {sounds.map((sound) => <option key={sound} value={sound}>{DRUM_SHORT_NAMES[sound]}</option>)}
  </optgroup>
));

interface RowActions {
  /** 再生中でも、その行の音を1回鳴らす。 */
  listen(row: DrumRow, kit: DrumKit): void;
  toggle(row: DrumRow, kit: DrumKit, step: number, next: boolean): void;
  /** 音を選ぶ画面を出す。 */
  pickSound(row: DrumRow): void;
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
        {/* 見えている番号の上に、透明な選択欄を重ねる */}
        <span
          className="drum-slot"
          data-first={slots[0]![0] === String(row.slot)}
          data-hint={slots.length > 1 ? "この行で使うスロットです。" : "上の「スロット」の＋で増やすと、行ごとに切り替えられます。"}
        >
          {row.slot}
          <select aria-label={`${name}のスロット（${DRUM_KIT_NAMES[kit]}）`} value={row.slot} onChange={(event) => actions.setSlot(row, event.target.value)}>
            {slots.map(([slot, id]) => <option key={slot} value={slot}>{slot} {DRUM_KIT_NAMES[id]}</option>)}
          </select>
        </span>
        <button
          type="button"
          className="drum-name"
          aria-label={`${name}の音を変える`}
          aria-haspopup="dialog"
          data-hint="押すと、この行の音を変えられます。打った場所はそのままです。"
          onPointerDown={(event) => event.button === 0 && actions.listen(row, kit)}
          onClick={() => actions.pickSound(row)}
        >
          {name}
        </button>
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
  /** 音を選んでいる行。 */
  const [picking, setPicking] = useState<DrumRow | null>(null);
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
  // 声を録っている間は、マイクに入るので鳴らさない
  const listen = (row: DrumRow, kit: DrumKit) => {
    if (engine.canSeek()) engine.hitDrum(row.sound, kit);
  };
  const [actions] = useState<RowActions>(() => ({
    listen,
    async toggle(row, kit, step, next) {
      if ((await act("set_drum", { row: row.id, step, on: next })) && next) listen(row, kit);
    },
    pickSound: setPicking,
    async setSlot(row, value) {
      const slot = Number(value) as DrumRow["slot"];
      if (await act("change_drum_row", { row: row.id, slot })) engine.previewDrum(row.sound, songRef.current.kits[slot]);
    },
    remove(row) {
      if (countHits(songRef.current, row.id) > 0) setAsking(row);
      else void act("remove_drum_row", { row: row.id });
    },
  }));

  const dragProps = useDrumDrag(scrollRef, open, (from, to) => {
    const row = rows[from.row];
    const toRow = rows[to.row];
    if (!row || !toRow) return;
    void act("move_drum", { row: row.id, step: from.step, toRow: toRow.id, toStep: to.step }).then((done) => {
      if (done) listen(toRow, kitOfRow(songRef.current, toRow));
    });
  });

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
        </>}
        volume={<VolumeSlider label="ドラムの音量" target="drums" value={song.volumes.drums} act={act} />}
      >
        <div className="scroll" ref={scrollRef}>
          <div className="sheet" style={sheetStyle(steps)}>
            <Ruler steps={steps} engine={engine} playing={playing} />
            <div
              className="body"
              role="group"
              aria-label="ドラムのマス目"
              {...gridProps}
              {...dragProps}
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
      {picking && (
        <SmallDialog title={`「${names.get(picking.id)}」の音を変える`} onClose={() => setPicking(null)}>
          {(close) => (
            <>
              <div className="drum-sounds">
                {DRUMS_BY_ROLE.map(({ role, name, sounds }) => (
                  <div key={role} role="group" aria-label={name}>
                    <h3>{name}</h3>
                    {sounds.map((sound) => (
                      <button
                        key={sound}
                        type="button"
                        aria-pressed={sound === picking.sound}
                        onClick={async () => {
                          close();
                          const kit = kitOfRow(song, picking);
                          if (await act("change_drum_row", { row: picking.id, sound })) engine.previewDrum(sound, kit);
                        }}
                      >
                        {DRUM_SHORT_NAMES[sound]}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <button type="button" onClick={close}>閉じる</button>
            </>
          )}
        </SmallDialog>
      )}
      {asking && (
        <ConfirmDialog
          title={`「${names.get(asking.id)}」を削除しますか？`}
          onClose={() => setAsking(null)}
          onYes={() => void act("remove_drum_row", { row: asking.id })}
        >
          打った音も一緒に消えます。{song.otherPatterns.some((p) => p.drums[asking.id]) && "ほかのパターンに打った音も消えます。"}
        </ConfirmDialog>
      )}
    </>
  );
}

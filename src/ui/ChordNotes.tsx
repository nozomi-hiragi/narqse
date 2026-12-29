import { useEffect, useRef, useState, type RefObject } from "react";
import { hitPitch, hitsOf, laneLinks, trackRows, type NamedChord } from "../core/chordLane";
import { CHORD_LINK_NAMES, PITCHES, pitchMidi, songSteps, type ChordHit, type ChordTrack, type Song } from "../core/song";
import type { Engine } from "../core/types";
import type { Act } from "./App";
import { ChordBeatSelect } from "./ChordBeatSelect";
import { layLinks, type Layout } from "./linkRows";
import { barName, usePhase } from "./phase";
import { NoteRows, type NoteRegion, type RowNote } from "./NoteRows";

const OCTAVE_NAMES: Record<number, string> = { 1: "上の", 0: "", [-1]: "下の" };
/** つなぎの行は、鳴っている音の上下にこれだけ足す。 */
const LINK_MARGIN = 3;

/**
 * コードの中を打ち込む段。トラックのコードを頭から終わりまで横につなげて出す。
 * 行は「コードの何番目の音か」で、どのコードの所でも、そのコードに入っている音だけになる。
 * つなぎの範囲だけは、つなぎの音がコードの音を上書きして、コードにない音も置ける。
 */
export function ChordNotes({ song, track, chords, chord, engine, act, scrollRef, focus, close }: {
  song: Song;
  track: ChordTrack;
  /** トラックのコード全部。 */
  chords: readonly NamedChord[];
  /** 押したコード。上のボタンは、このコードに効く。 */
  chord: NamedChord;
  engine: Engine;
  act: Act;
  scrollRef: RefObject<HTMLElement | null>;
  focus: (start: number) => void;
  close: () => void;
}) {
  const steps = songSteps(song);
  const phase = usePhase();
  const boxRef = useRef<HTMLDivElement>(null);
  // 開いた段が見える所まで動かす
  useEffect(() => {
    // Chrome では Promise が返るので、後片付けの関数として渡さない
    void boxRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const run = (name: string, input: object) => act(name, { track: track.id, ...input });

  /** 使っていない行も出すか。 */
  const [allTones, setAllTones] = useState(false);
  const [allPitches, setAllPitches] = useState(false);
  // 音を消したり動かしたりした直後に行がなくならないように、開いている間に使った行は残す
  const seenTones = useRef(new Set<string>());
  for (const each of chords) for (const hit of hitsOf(each, track)) seenTones.current.add(`${hit.octave}:${hit.tone % each.pitches.length}`);
  const tones = trackRows(chords).filter(({ tone, octave }) => allTones || octave === 0 || seenTones.current.has(`${octave}:${tone}`));
  const rowOf = (each: NamedChord, hit: ChordHit) => tones.findIndex(({ tone, octave }) => tone === hit.tone % each.pitches.length && octave === hit.octave);
  const slash = chords.some(({ bass }) => bass);
  const links = laneLinks(song).filter((each) => (each.chord.track ?? 0) === track.id);

  // つなぎの所は、コードの音をつなぎの音が上書きする。コードと同じ音は同じ行に、ほかの音は高さの順で空いた行に入れる
  const plans = links.map(({ chord: from, base, notes }) => {
    const each = chords.find(({ start }) => start === from.start)!;
    const usual = tones.map((row) => {
      const pitch = row.tone < each.pitches.length ? hitPitch(each, row) : undefined;
      return pitch && pitchMidi(pitch);
    });
    const used = [...new Set(notes.map(({ pitch }) => pitchMidi(pitch)))].sort((a, b) => a - b);
    return { start: from.start, usual, used: used.length > 0 ? used : [base] };
  });
  // 音を動かすたびに行が入れ替わらないように、行にない音が出るまでは同じ並びを使う
  const layoutOf = JSON.stringify([allPitches, plans.map(({ start, usual }) => [start, usual]), links.map(({ chord: from, length }) => [from.link!.kind, length])]);
  const layout = useRef<{ of: string; rows: Layout }>(undefined);
  if (layout.current?.of !== layoutOf || plans.some(({ used }, i) => used.some((midi) => !layout.current!.rows.zones[i]!.includes(midi)))) {
    layout.current = { of: layoutOf, rows: layLinks(plans, tones.length, allPitches ? LINK_MARGIN : 0) };
  }
  const { extra, zones } = layout.current.rows;

  const regions = chords.flatMap((each): NoteRegion[] => {
    const at = links.findIndex(({ chord: from }) => from.start === each.start);
    const link = links[at];
    const own = each.length - (link?.length ?? 0);
    const common = { chord: each.start, here: each.start === chord.start };
    const found: NoteRegion[] = [];
    if (own > 0) {
      found.push({
        ...common,
        id: String(each.start),
        name: each.name,
        start: each.start,
        length: own,
        notes: hitsOf(each, track)
          .filter((hit) => hit.start < own)
          .map((hit) => ({ row: rowOf(each, hit), start: hit.start, length: Math.min(hit.length, own - hit.start) })),
        pitchOf: (row) => (tones[row] && tones[row].tone < each.pitches.length ? hitPitch(each, tones[row]) : undefined),
      });
    }
    if (link) {
      const zone = zones[at]!;
      found.push({
        ...common,
        id: `link${each.start}`,
        name: CHORD_LINK_NAMES[link.chord.link!.kind],
        start: link.start,
        length: link.length,
        notes: link.notes.map((note) => ({ row: zone.indexOf(pitchMidi(note.pitch)), start: note.start - link.start, length: note.length })),
        pitchOf: (row) => (zone[row] === undefined ? undefined : PITCHES[zone[row] - pitchMidi(PITCHES[0]!)]),
      });
    }
    return found;
  });
  const inLink = (step: number) => links.some(({ start, length }) => start <= step && step < start + length);
  const save = (region: NoteRegion, notes: readonly RowNote[]) => {
    const link = links.find(({ chord: from }) => from.start === region.chord);
    if (region.id.startsWith("link") && link) {
      const { kind, length, made = length, notes: old = [] } = link.chord.link!;
      return run("set_chord_link", {
        start: region.chord,
        link: {
          kind, length,
          made: Math.max(made, region.length),
          // 境目の外に隠れている音は、境目を戻したときに出るように残す
          notes: [...old.filter((note) => note.before - note.length >= region.length), ...notes.map((note) => ({ offset: pitchMidi(region.pitchOf(note.row)!) - link.base, before: region.length - note.start, length: note.length }))],
        },
      });
    }
    // つなぎに隠れている打ち込みは、つなぎを外したときに戻るように残す
    const each = chords.find(({ start }) => start === region.chord)!;
    const old = hitsOf(each, track).filter((hit) => hit.start < each.length);
    return run("set_chord_hits", {
      start: region.chord,
      hits: [
        ...notes.map(({ row, start, length }) => {
          const was = start + length === region.length && old.find((hit) => hit.start === start && rowOf(each, hit) === row);
          return { ...tones[row]!, start, length: was ? Math.max(length, was.length) : length };
        }),
        ...old.filter((hit) => hit.start >= region.length),
      ],
    });
  };

  return (
    <div className="chord-notes" ref={boxRef} role="group" aria-label="コードの中の音" onKeyDown={(event) => event.key === "Escape" && close()}>
      <div className="chord-notes-head">
        <div>
          <strong>{chord.name}</strong>
          <span>{barName(chord.start, phase)}</span>
          <ChordBeatSelect track={track} chords={chords} chord={chord} act={act} label={`${chord.name}の刻み`} />
          {chord.link?.notes && <button type="button" onClick={() => void run("set_chord_link", { start: chord.start, link: { kind: chord.link!.kind, length: chord.link!.length } })}>つなぎの音を元に戻す</button>}
          <button type="button" aria-pressed={allTones} title="1オクターブ上と下の行も出します。" onClick={() => setAllTones(!allTones)}>上と下の行も出す</button>
          {links.length > 0 && <button type="button" aria-pressed={allPitches} title="つなぎの所に、使っていない音の行も出します。" onClick={() => setAllPitches(!allPitches)}>つなぎにほかの音も出す</button>}
          <button type="button" onClick={() => { void run("remove_chord_note", { start: chord.start }); close(); }}>コードを消す</button>
          <button type="button" onClick={close}>閉じる</button>
        </div>
      </div>
      <NoteRows
        rows={[
          ...tones.map(({ tone, octave }) => ({
            key: `${octave}:${tone}`,
            label: `${OCTAVE_NAMES[octave]}${tone === 0 ? (slash ? "一番下" : "ルート") : `${tone + 1}番目`}`,
            strong: tone === 0,
          })),
          ...Array.from({ length: extra }, (_, i) => ({ key: `link${i}`, label: i === 0 ? "つなぎ" : "" })),
        ]}
        regions={regions}
        steps={steps}
        engine={engine}
        scrollRef={scrollRef}
        focus={focus}
        shade={inLink}
        save={save}
      />
    </div>
  );
}

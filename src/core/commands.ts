import { z } from "zod";
import { bassNotes, BASS_STYLES, BASS_STYLE_IDS } from "../presets/bass";
import { addChordNotes, chordNotes, PROGRESSIONS, PROGRESSION_IDS } from "../presets/chords";
import { drumPatternRhythm, DRUM_PATTERNS, DRUM_PATTERN_IDS } from "../presets/drums";
import { barsForShinko, findShinko, SHINKO, SHINKO_IDS, shinkoBlocks, shinkoNotes, shinkoSteps } from "../presets/shinko";
import {
  ARRANGEMENT_MAX,
  BARS_OPTIONS,
  DRUM_NAMES,
  DRUM_ROWS_MAX,
  DRUM_SOUNDS,
  BASS_SOUNDS,
  MAX_STEPS,
  MELODY_SOUNDS,
  MELODY_SOUND_NAMES,
  NOTE_PART_NAMES,
  DRUM_KITS,
  DRUM_KIT_NAMES,
  KEY_NAMES,
  PATTERN_IDS,
  PATTERN_NAME_MAX,
  STEPS_PER_BAR,
  TEMPO_MAX,
  TEMPO_MIN,
  barsSchema,
  bassSoundSchema,
  drumKitSchema,
  drumRowIdSchema,
  drumSoundSchema,
  keyNameSchema,
  kitSlotSchema,
  lengthSchema,
  melodySoundSchema,
  notesOverlap,
  notePartSchema,
  patternIdSchema,
  pitchSchema,
  SCALES,
  SCALE_NAMES,
  scaleSchema,
  songSteps,
  sortNotes,
  stepSchema,
  tempoSchema,
  volumeSchema,
  volumeTargetSchema,
  type Bars,
  type DrumHits,
  type KitSlot,
  type Note,
  type Pattern,
  type PatternId,
  type Song,
} from "./song";
import {
  addPattern, allPatterns, hasPattern, isArranged, keepView, removePattern, renamePattern, selectPattern,
} from "./patterns";
import {
  EFFECT_PRESETS, EFFECT_PRESET_IDS, SPACE_NAMES, SPACES, amountSchema, balanceSchema, spaceSchema,
} from "./effects";
import { cutChords, namedChords } from "./chordLane";
import { putKey, withMajorRoot } from "./keys";
import {
  addDrumRow, applyRhythm, changeDrumRow, countAllHits, countHits, firstSlot, kitSlots, mapHits, removeDrumRow, removeKit, rowForSound,
  setKit, tidyHits,
} from "./drumRows";
import { effectSchema, mixTrackSchema, panSchema } from "./mixer";
import { CommandError, type Command, type History, type Transport } from "./types";

export { CommandError, type Command };

const japanese = z.locales.ja().localeError;

function define<S extends z.ZodType>(
  name: string,
  description: string,
  schema: S,
  run: (input: z.output<S>) => unknown,
): Command {
  return {
    name,
    description,
    inputSchema: z.toJSONSchema(schema) as Record<string, unknown>,
    execute(input) {
      const parsed = schema.safeParse(input, { error: japanese });
      if (!parsed.success) {
        const reasons = parsed.error.issues
          .map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
          .join(" / ");
        throw new CommandError(`${name} の入力が正しくありません。${reasons}`, "invalid_input");
      }
      return run(parsed.data);
    },
  };
}

const pitch = pitchSchema.describe("音の高さ。C0（いちばん低いド）から G9（いちばん高いソ）までの半音。中央のドは C4。ふつうの曲は C3〜C6 あたりを使う。C=ド、D=レ、E=ミ。黒鍵は C#4 のようにシャープで書く（Db4 は使えない）");
const step = stepSchema.describe(
  `位置。16分音符を1ステップとして0始まり。4ステップで1拍、16ステップで1小節。使えるのは 0〜（get_song の totalSteps - 1）で、最大は${MAX_STEPS - 1}`,
);
const patternId = patternIdSchema.describe("パターンの記号（A〜H）。一覧は get_song の patterns");
const patternName = z.string().trim().max(PATTERN_NAME_MAX).describe("パターンの呼び名（イントロ、サビなど）。空にすると記号だけになる");
const notePart = notePartSchema
  .optional()
  .describe(`音符の列。melody=${NOTE_PART_NAMES.melody}（省略時）、bass=${NOTE_PART_NAMES.bass}（1オクターブ低く鳴る）`);
const rowId = drumRowIdSchema.describe("ドラムの行のID（r1 など）。一覧は get_song の drumRows");
const kitSlot = kitSlotSchema.describe("キットの番号（1〜8）。登録してある番号は get_song の kits");
const none = z.strictObject({});
const drumSoundList = DRUM_SOUNDS.map((sound) => `${sound}=${DRUM_NAMES[sound]}`).join("、");

/** まとめて書くときの1音。短く書けるように、配列にする。 */
const noteRow = z.tuple([pitchSchema, stepSchema, lengthSchema]);
const noteRows = z.array(noteRow).max(MAX_STEPS * 10).optional();
const drumSteps = z.array(stepSchema).max(MAX_STEPS).optional();

/** 同じ高さで重なる音符は、後に書いた方を残す。 */
function placeNotes(old: readonly Note[], added: readonly Note[]): Note[] {
  let notes = [...old];
  for (const note of added) notes = [...notes.filter((other) => !notesOverlap(other, note)), note];
  return sortNotes(notes);
}

/** パターンの長さを変える。長くするとき、fill が repeat なら今の中身をくり返して埋める。 */
function resizePattern(song: Song, bars: Bars, fill: "repeat" | "empty"): Song {
  if (bars === song.bars) return song;
  const from = songSteps(song);
  const to = bars * STEPS_PER_BAR;
  // 小節数は 2、4、8 なので、長くするときは今の長さの整数倍になる
  const offsets = fill === "repeat" && to > from ? Array.from({ length: to / from }, (_, i) => i * from) : [0];
  const resize = (notes: Song["melody"]) =>
    sortNotes(offsets.flatMap((offset) => notes.map((n) => ({ ...n, start: n.start + offset }))))
      .filter((n) => n.start < to)
      .map((n) => ({ ...n, length: Math.min(n.length, to - n.start) }));
  return {
    ...song,
    bars,
    drums: mapHits(song.drums, (steps) =>
      offsets.flatMap((offset) => steps.map((step) => step + offset)).filter((step) => step < to),
    ),
    // キーが1つなら、のばした所へもそのまま続く
    keys: (song.keys.length > 1 ? offsets : [0])
      .flatMap((offset) => song.keys.map((key) => ({ ...key, start: key.start + offset })))
      .filter((key) => key.start < to),
    chords: cutChords(offsets.flatMap((offset) => song.chords.map((c) => ({ ...c, start: c.start + offset }))), to),
    melody: resize(song.melody),
    bass: resize(song.bass),
  };
}

export function createCommands({
  history,
  transport,
  merge = true,
}: {
  history: History;
  transport: Transport;
  /** 続けた変更を元に戻す1回分にまとめるか。画面のつまみ用で、AIからの呼び出しではfalseにする。 */
  merge?: boolean;
}): Command[] {
  /** 変更して、実際に変わったかを返す */
  function apply(change: (song: Song) => Song, mergeKey?: string): boolean {
    const before = history.getSong();
    history.update(change, merge ? mergeKey : undefined);
    return history.getSong() !== before;
  }

  function checkPattern(id: PatternId): void {
    const song = history.getSong();
    if (hasPattern(song, id)) return;
    const ids = allPatterns(song).map((p) => p.id).join(", ");
    throw new CommandError(`パターン ${id} はありません。今あるパターン: ${ids}`, "invalid_input");
  }

  function checkRow(id: string): void {
    const { drumRows } = history.getSong();
    if (drumRows.some((row) => row.id === id)) return;
    throw new CommandError(`行 ${id} はありません。今ある行: ${drumRows.map((row) => row.id).join(", ")}`, "invalid_input");
  }

  function checkSlot(slot: KitSlot): void {
    const slots = kitSlots(history.getSong());
    if (slots.includes(slot)) return;
    throw new CommandError(
      `${slot}番のキットはありません。今ある番号: ${slots.join(", ")}。set_drum_kit で登録できます`,
      "invalid_input",
    );
  }

  /** sounds の音の行が全部置けるかを調べる。 */
  function checkRoom(sounds: readonly string[]): void {
    const { drumRows } = history.getSong();
    const missing = new Set(sounds.filter((sound) => !drumRows.some((row) => row.sound === sound)));
    if (drumRows.length + missing.size > DRUM_ROWS_MAX) throw new CommandError(`ドラムの行は${DRUM_ROWS_MAX}本までです`);
  }

  /** 位置が今の曲の中にあるかを調べる。end は使う範囲の終わり（そのステップは含まない） */
  function checkRange(name: string, end: number): void {
    const song = history.getSong();
    const steps = songSteps(song);
    if (end <= steps) return;
    throw new CommandError(
      `${name} の位置が曲の長さをはみ出します。今の曲は${song.bars}小節で、使えるステップは0〜${steps - 1}です（音符は start + length が${steps}以下）。長くするには set_bars を使ってください`,
      "invalid_input",
    );
  }

  return [
    define(
      "get_song",
      "現在の曲を返す。テンポ（BPM）、音量（0〜100）、声の録音の有無と長さ（秒）、メロディの音色（melodySound）、ベースの音色（bassSound）、音の加工と響きの場所（effects）が分かる。kits は番号を付けて登録したドラムのキット、drumRows はドラムの行（上から順。id、音の種類 sound、キットの番号 slot）で、どちらもどのパターンでも同じ。drums は行のIDごとの、鳴らすステップ。keys はキーで、start から次のキーの手前まで続く。chords はコードの段で、メロディの音色で一緒に鳴る。コードは長調で数えた番号（degree。短調のキーでは、半音3つ上の長調で数える）で覚えていて、name と pitches は今のキーでの名前と高さ。song の drums、keys、chords、melody、bass（ベースの音符）、bars（小節数）と totalSteps（16分音符の数）は、選んでいるパターンのもの。patterns は全部のパターンと中身、selectedPattern は選んでいる記号、arrangement は通し再生の並び。",
      none,
      () => {
        const song = history.getSong();
        // 録音は有無と長さだけを伝える。保存先のIDは外に出さない。
        const recording = song.recording && {
          durationSec: song.recording.durationSec,
          ...(isArranged(song) && { pattern: song.recording.pattern ?? "A" }),
        };
        const { patternId: selectedPattern, patternName: _, otherPatterns: __, arrangement, ...rest } = song;
        const named = <P extends Pick<Pattern, "keys" | "chords">>(pattern: P) => ({ ...pattern, chords: namedChords(pattern) });
        return {
          song: { ...named(rest), recording },
          totalSteps: songSteps(song),
          patterns: allPatterns(song).map(named),
          selectedPattern,
          arrangement,
        };
      },
    ),
    define(
      "add_note",
      `メロディかベースの列（part）に音符を置く。start は開始ステップ（0始まり）、length は長さ（ステップ数）。start + length は今の曲の総ステップ数（get_song の totalSteps）以下。同じ列の同じ高さで重なる古い音符は取り除かれる。違う高さは重ねて和音にできる。`,
      z
        .strictObject({
          pitch,
          start: step,
          length: lengthSchema.describe("長さ（16分音符の数）。4で1拍"),
          part: notePart,
        })
        .refine(
          (note) => note.start + note.length <= MAX_STEPS,
          `音符が曲の終わりをはみ出します。start + length は ${MAX_STEPS} 以下にしてください`,
        ),
      ({ part = "melody", ...note }) => {
        checkRange("add_note", note.start + note.length);
        const removed = history.getSong()[part].filter((old) => notesOverlap(old, note));
        const changed = apply((song) => ({
          ...song,
          [part]: sortNotes([...song[part].filter((old) => !notesOverlap(old, note)), note]),
        }));
        return { changed, removed: changed ? removed : [] };
      },
    ),
    define(
      "remove_note",
      "メロディかベースの列（part）から、指定した高さで、指定したステップを覆っている音符を消す。音符がなければ何もしない。",
      z.strictObject({ pitch, step, part: notePart }),
      ({ part = "melody", ...input }) => {
        checkRange("remove_note", input.step + 1);
        return {
          changed: apply((song) => ({
            ...song,
            [part]: song[part].filter(
              (n) => !(n.pitch === input.pitch && n.start <= input.step && input.step < n.start + n.length),
            ),
          })),
        };
      },
    ),
    define(
      "set_drum",
      `ドラムを指定のステップで鳴らす（on=true）か消す（on=false）。row（行のID）か sound（音の種類）のどちらかで行を選ぶ。sound なら、その音の一番上の行に働き、行がなければ下に足される。sound は ${drumSoundList}。`,
      z
        .strictObject({
          row: rowId.optional(),
          sound: drumSoundSchema.optional().describe("ドラムの音の種類"),
          step,
          on: z.boolean().describe("true で鳴らす、false で消す"),
        })
        .refine((input) => (input.row === undefined) !== (input.sound === undefined), "row か sound のどちらか1つを書いてください"),
      ({ row, sound, step: at, on }) => {
        checkRange("set_drum", at + 1);
        if (row) checkRow(row);
        if (sound && on) checkRoom([sound]);
        return {
          changed: apply((song) => {
            // 消すだけのときは、行を足さない
            if (sound && !on && !song.drumRows.some((each) => each.sound === sound)) return song;
            const target = row ? { song, id: row } : rowForSound(song, sound!);
            const id = target.id!;
            const others = (song.drums[id] ?? []).filter((each) => each !== at);
            return {
              ...target.song,
              drums: tidyHits(target.song.drumRows, { ...song.drums, [id]: on ? [...others, at] : others }),
            };
          }),
        };
      },
    ),
    define(
      "add_drum_row",
      `ドラムの行を一番下に足し、行のID（row）を返す。行は曲に1組で、全部のパターンに働く。同じ音の行を何本でも置ける（全部で${DRUM_ROWS_MAX}本まで）。undo で戻せる。sound は ${drumSoundList}。`,
      z.strictObject({
        sound: drumSoundSchema.describe("足す行の音"),
        slot: kitSlot.optional().describe("使うキットの番号。省略時は一番小さい番号"),
      }),
      ({ sound, slot }) => {
        if (slot) checkSlot(slot);
        if (history.getSong().drumRows.length >= DRUM_ROWS_MAX) throw new CommandError(`ドラムの行は${DRUM_ROWS_MAX}本までです`);
        const changed = apply((song) => addDrumRow(song, sound, slot));
        return { changed, row: history.getSong().drumRows.at(-1)!.id };
      },
    ),
    define(
      "remove_drum_row",
      "ドラムの行を消す。全部のパターンに働き、その行に打ったドラムも消える（消えた数は removedHits）。最後の1行は消せない。undo で戻せる。",
      z.strictObject({ row: rowId }),
      ({ row }) => {
        checkRow(row);
        const song = history.getSong();
        if (song.drumRows.length === 1) throw new CommandError("最後の行は消せません");
        const removedHits = countHits(song, row);
        return { changed: apply((current) => removeDrumRow(current, row)), removedHits };
      },
    ),
    define(
      "change_drum_row",
      `ドラムの行の音（sound）か、使うキットの番号（slot）を変える。全部のパターンに働き、打った位置は残る。undo で戻せる。sound は ${drumSoundList}。`,
      z.strictObject({
        row: rowId,
        sound: drumSoundSchema.optional().describe("変えたあとの音"),
        slot: kitSlot.optional(),
      }),
      ({ row, ...patch }) => {
        checkRow(row);
        if (patch.slot) checkSlot(patch.slot);
        return { changed: apply((song) => changeDrumRow(song, row, patch)) };
      },
    ),
    define(
      "write_pattern",
      "選んでいるパターンに、音符とドラムを1回でまとめて書く。書いた列だけが変わり、省略した列はそのまま残る。ドラムは、drums なら音の種類で（その音の一番上の行に入り、行がなければ下に足される）、drumRows なら行のIDで書く。mode が replace（省略時）なら書いた列を置き換え、add なら今の中身に足す。同じ高さで重なる音符は、後に書いた方が残る。1つでも正しくなければ、何も変えない。undo 1回でまとめて戻せる。",
      z.strictObject({
        melody: noteRows.describe('メロディの音符。1つは [高さ, 開始ステップ, 長さ]。例: [["C4",0,4],["E4",4,4]]。[] で空にする'),
        bass: noteRows.describe("ベースの音符。書き方はメロディと同じ。1オクターブ低く鳴る"),
        drums: z
          .strictObject(Object.fromEntries(DRUM_SOUNDS.map((sound) => [sound, drumSteps])) as Record<(typeof DRUM_SOUNDS)[number], typeof drumSteps>)
          .optional()
          .describe('音の種類ごとに、鳴らすステップの一覧。例: {"kick":[0,8],"snare":[4,12]}。書いた種類だけが変わる'),
        drumRows: z
          .record(drumRowIdSchema, z.array(stepSchema).max(MAX_STEPS))
          .optional()
          .describe('行のIDごとに、鳴らすステップの一覧。同じ音の行が2本以上あるときに使う。例: {"r1":[0,8],"r5":[4]}'),
        mode: z.enum(["replace", "add"]).optional().describe("replace=書いた列を置き換える（省略時）、add=今の中身に足す"),
      }),
      ({ melody, bass, drums = {}, drumRows = {}, mode = "replace" }) => {
        const toNotes = (rows: typeof melody) => rows?.map(([pitch, start, length]) => ({ pitch, start, length }));
        const parts = { melody: toNotes(melody), bass: toNotes(bass) };
        const bySound = DRUM_SOUNDS.flatMap((sound) => (drums[sound] ? [{ sound, steps: drums[sound] }] : []));
        checkRange("write_pattern", Math.max(
          0,
          ...[...bySound.map(({ steps }) => steps), ...Object.values(drumRows)].flat().map((at) => at + 1),
          ...[...(parts.melody ?? []), ...(parts.bass ?? [])].map((note) => note.start + note.length),
        ));
        Object.keys(drumRows).forEach(checkRow);
        checkRoom(bySound.filter(({ steps }) => steps.length > 0).map(({ sound }) => sound));
        const changed = apply((song) => {
          const write = (part: "melody" | "bass") =>
            parts[part] ? placeNotes(mode === "add" ? song[part] : [], parts[part]) : song[part];
          let next = song;
          const written: Record<string, readonly number[]> = { ...drumRows };
          for (const { sound, steps } of bySound) {
            // 空にするだけの音は、行を足さない
            if (steps.length === 0 && !next.drumRows.some((row) => row.sound === sound)) continue;
            const target = rowForSound(next, sound);
            next = target.song;
            written[target.id!] = [...(written[target.id!] ?? []), ...steps];
          }
          const merged: DrumHits = {
            ...song.drums,
            ...(mode === "add"
              ? Object.fromEntries(Object.entries(written).map(([id, steps]) => [id, [...(song.drums[id] ?? []), ...steps]]))
              : written),
          };
          return { ...next, melody: write("melody"), bass: write("bass"), drums: tidyHits(next.drumRows, merged) };
        });
        const song = history.getSong();
        return { changed, melody: song.melody.length, bass: song.bass.length, drums: countAllHits(song.drums) };
      },
    ),
    define("clear_song", "選んでいるパターンの音符（メロディとベース）とコードの段、ドラムをすべて消し、そのパターンで録った録音も外す。テンポと音量、キー、ドラムの行、ほかのパターンは残る。undo で戻せる。", none, () => ({
      changed: apply((song) => ({
        ...song,
        drums: {},
        chords: [],
        melody: [],
        bass: [],
        recording: (song.recording?.pattern ?? "A") === song.patternId ? null : song.recording,
      })),
    })),
    define(
      "remove_recording",
      "声の録音を曲から外す。録音がなければ何もしない。undo で戻せる。録音の開始はマイクを使うため、利用者が画面で行う。",
      none,
      () => ({ changed: apply((song) => ({ ...song, recording: null })) }),
    ),
    define(
      "set_tempo",
      `テンポを変える。単位はBPM（1分あたりの拍数）、${TEMPO_MIN}〜${TEMPO_MAX}の整数。`,
      z.strictObject({ tempo: tempoSchema.describe("テンポ（BPM）") }),
      ({ tempo }) => ({ changed: apply((song) => ({ ...song, tempo }), "set_tempo") }),
    ),
    define(
      "set_volume",
      "音量を変える。target は master（全体）、drums（ドラム）、chords（コード）、melody（メロディ）、bass（ベース）、recording（声の録音）。volume は0（無音）〜100の整数。",
      z.strictObject({
        target: volumeTargetSchema.describe("音量を変える対象"),
        volume: volumeSchema.describe("音量（0〜100）"),
      }),
      ({ target, volume }) => ({
        changed: apply(
          (song) => ({ ...song, volumes: { ...song.volumes, [target]: volume } }),
          `set_volume:${target}`,
        ),
      }),
    ),
    define(
      "set_mixer",
      "ドラム、コード、メロディ、ベース、声の録音ごとのミキサー設定を変える。変えたい項目だけ渡す。mute=ミュート、solo=ソロ（どれかがソロなら、ソロの列だけ鳴る。mute が優先）、pan=左右（-100で左、0で中央、100で右）、reverb=響き（0〜100）、delay=やまびこ（0〜100）。音量は set_volume を使う。今の値は get_song の mixer で分かる。undo で戻せる。",
      z.strictObject({
        track: mixTrackSchema.describe("変える列。drums=ドラム、chords=コード、melody=メロディ、bass=ベース、recording=声の録音"),
        mute: z.boolean().optional().describe("true でミュート"),
        solo: z.boolean().optional().describe("true でソロ"),
        pan: panSchema.optional().describe("左右（-100〜100）"),
        reverb: effectSchema.optional().describe("響きの量（0〜100）"),
        delay: effectSchema.optional().describe("やまびこの量（0〜100）"),
      }),
      ({ track, ...input }) => {
        const patch = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
        // つまみを動かしている間の変更だけを1回分にまとめる。ミュートとソロは押すごとに戻せるようにする。
        const mergeKey =
          input.mute === undefined && input.solo === undefined
            ? `set_mixer:${track}:${Object.keys(patch).join(",")}`
            : undefined;
        return {
          changed: apply((song) => {
            const before = song.mixer[track];
            const next = { ...before, ...patch };
            if (Object.entries(next).every(([key, value]) => before[key as keyof typeof before] === value)) return song;
            return { ...song, mixer: { ...song.mixer, [track]: next } };
          }, mergeKey),
        };
      },
    ),
    define(
      "set_effects",
      "ドラム、コード、メロディ、ベース、声の録音ごとの音の加工を変える。変えたい項目だけ渡す。tone=明るさ（-100でこもる、0でそのまま、100ではっきり）、low=低音（-100で少なく、0でそのまま、100で多く）、drive=迫力（0〜100。太く、少しざらついた音）、width=広がり（0〜100。左右に広げる）。左右の位置、響き、やまびこは set_mixer を使う。今の値は get_song の effects で分かる。undo で戻せる。",
      z.strictObject({
        track: mixTrackSchema.describe("変える列。drums=ドラム、chords=コード、melody=メロディ、bass=ベース、recording=声の録音"),
        tone: balanceSchema.optional().describe("明るさ（-100〜100、0でそのまま）"),
        low: balanceSchema.optional().describe("低音の量（-100〜100、0でそのまま）"),
        drive: amountSchema.optional().describe("迫力（0〜100、0でかけない）"),
        width: amountSchema.optional().describe("左右への広がり（0〜100、0でかけない）"),
      }),
      ({ track, ...input }) => {
        const patch = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
        return {
          changed: apply(
            (song) => ({
              ...song,
              effects: { ...song.effects, [track]: { ...song.effects[track], ...patch } },
            }),
            `set_effects:${track}:${Object.keys(patch).join(",")}`,
          ),
        };
      },
    ),
    define(
      "set_space",
      `響きがどんな場所の響きに聞こえるかを変える。${SPACES.map((s) => `${s}=${SPACE_NAMES[s]}`).join("、")}。聞こえるのは、ミキサーの響き（set_mixer の reverb）を上げた列だけ。undo で戻せる。`,
      z.strictObject({ space: spaceSchema.describe("響きの場所") }),
      ({ space }) => ({ changed: apply((song) => ({ ...song, effects: { ...song.effects, space } })) }),
    ),
    define(
      "apply_effect_preset",
      `5つの列の音の加工（tone、low、drive、width）を、おまかせの設定にまとめて置き換える。響きの場所（space）とミキサーは変えない。undo 1回で戻せる。preset は ${EFFECT_PRESET_IDS.map((id) => `${id}=${EFFECT_PRESETS[id].name}（${EFFECT_PRESETS[id].detail}）`).join("、")}。`,
      z.strictObject({ preset: z.enum(EFFECT_PRESET_IDS).describe("おまかせの設定の名前") }),
      ({ preset }) => ({
        changed: apply((song) => ({ ...song, effects: { ...song.effects, ...EFFECT_PRESETS[preset].tracks } })),
      }),
    ),
    define(
      "set_drum_kit",
      `ドラムのキット（音色の組）を、番号を付けて登録する。もうある番号なら替わり、その番号を使う行の音がまとめて変わる。打った位置は残る。行ごとに別のキットを使うには、別の番号に登録してから change_drum_row で slot を選ぶ。kit は ${DRUM_KITS.map((k) => `${k}=${DRUM_KIT_NAMES[k]}`).join("、")}。undo で戻せる。`,
      z.strictObject({
        kit: drumKitSchema.describe("ドラムのキット"),
        slot: kitSlot.optional().describe("登録する番号（1〜8）。省略時は、今ある一番小さい番号"),
      }),
      ({ kit, slot }) => ({ changed: apply((song) => setKit(song, slot ?? firstSlot(song), kit)) }),
    ),
    define(
      "remove_drum_kit",
      "登録したドラムのキットを外す。その番号を使っていた行は、残った一番小さい番号に移る。最後の1つは外せない。undo で戻せる。",
      z.strictObject({ slot: kitSlot }),
      ({ slot }) => {
        checkSlot(slot);
        if (kitSlots(history.getSong()).length === 1) throw new CommandError("最後のキットは外せません");
        return { changed: apply((song) => removeKit(song, slot)) };
      },
    ),
    define(
      "set_bars",
      "選んでいるパターンの長さを 2、4、8小節のどれかに変える。長くするとき、fill=repeat（省略時）は今の中身をくり返して埋め、fill=empty は空のまま足す。短くすると、はみ出すドラムと音符とコードとキーは消え、またぐ音符とコードは曲の終わりで切れる。録音は残る。undo で戻せる。",
      z.strictObject({
        bars: barsSchema.describe("曲の長さ（小節数）。1小節は16ステップ"),
        fill: z
          .enum(["repeat", "empty"])
          .optional()
          .describe("長くするときの埋め方。repeat=今の中身をくり返す（省略時）、empty=空のまま"),
      }),
      ({ bars, fill = "repeat" }) => ({
        changed: apply((song) => resizePattern(song, bars, fill)),
        totalSteps: songSteps(history.getSong()),
      }),
    ),
    define(
      "set_melody_sound",
      `メロディの音色を変える。${MELODY_SOUNDS.map((s) => `${s}=${MELODY_SOUND_NAMES[s]}`).join("、")}。bass は1オクターブ低く鳴る。`,
      z.strictObject({ sound: melodySoundSchema.describe("音色の種類") }),
      ({ sound }) => ({ changed: apply((song) => ({ ...song, melodySound: sound })) }),
    ),
    define(
      "set_bass_sound",
      `ベースの音色を変える。${BASS_SOUNDS.map((s) => `${s}=${MELODY_SOUND_NAMES[s]}`).join("、")}。どちらも1オクターブ低く鳴る。undo で戻せる。`,
      z.strictObject({ sound: bassSoundSchema.describe("ベースの音色") }),
      ({ sound }) => ({ changed: apply((song) => ({ ...song, bassSound: sound })) }),
    ),
    define(
      "apply_drum_pattern",
      `お手本のドラムを曲の長さぶん入れる。今のドラムは置き換わる。同じ音の行が何本もあれば、一番上の行に入る。行（drumRows）にない音は、行が下に足される。undo で戻せる。pattern は ${DRUM_PATTERN_IDS.map((id) => `${id}=${DRUM_PATTERNS[id].name}`).join("、")}。`,
      z.strictObject({ pattern: z.enum(DRUM_PATTERN_IDS).describe("リズムの名前") }),
      ({ pattern }) => ({ changed: apply((song) => applyRhythm(song, drumPatternRhythm(pattern))) }),
    ),
    define(
      "apply_rhythm",
      "自分で決めたリズムを、曲の長さまでくり返して入れる。今のドラムは置き換わる。rows の同じ音は、曲の同じ音の行へ上から順に入り、足りない行は下に足される。undo で戻せる。",
      z
        .strictObject({
          bars: z.literal([1, ...BARS_OPTIONS]).describe("リズム1回分の長さ（小節数）"),
          rows: z
            .array(z.strictObject({ sound: drumSoundSchema, steps: z.array(stepSchema).max(MAX_STEPS) }))
            .max(DRUM_ROWS_MAX)
            .describe('例: [{"sound":"kick","steps":[0,8]},{"sound":"snare","steps":[4,12]}]'),
        })
        .refine(
          ({ bars, rows }) => rows.every(({ steps }) => steps.every((at) => at < bars * STEPS_PER_BAR)),
          "リズムの長さをはみ出しています",
        ),
      (rhythm) => ({ changed: apply((song) => applyRhythm(song, rhythm)) }),
    ),
    define(
      "apply_chords",
      `お手本のコード進行を、和音としてメロディに曲の長さぶん入れる。2小節の曲は半小節ごと、4小節以上は1小節ごとにコードが変わる。undo で戻せる。progression は ${PROGRESSION_IDS.map((id) => `${id}=${PROGRESSIONS[id].name}（${PROGRESSIONS[id].chords.join(" ")}）`).join("、")}。`,
      z.strictObject({
        progression: z.enum(PROGRESSION_IDS).describe("コード進行の名前"),
        mode: z
          .enum(["add", "replace"])
          .optional()
          .describe("add=今のメロディに足す（省略時。同じ高さで重なる音符は取り除く）、replace=メロディを全部置き換える"),
      }),
      ({ progression, mode = "add" }) => ({
        changed: apply((song) => {
          const chords = chordNotes(progression, song.bars);
          return { ...song, melody: mode === "add" ? addChordNotes(song.melody, chords) : chords };
        }),
      }),
    ),
    define(
      "apply_progression",
      `名前のあるコード進行を、曲のキー（get_song の keys）で入れる。to が melody（省略時）なら和音の音符としてメロディに、chords ならコードの段に入る（今の段の中身は置き換わる）。コードの長さは進行ごとに決まっていて、多くは1つ1小節。1回ぶんがパターンに入らなければ、パターンを4か8小節に伸ばし、伸ばした所は今の中身をくり返して埋める。8小節より長い進行は、最初の8小節だけ入る（cut が true）。パターンが余れば頭からくり返す。undo 1回で戻せる。progression は ${SHINKO.map(({ id, name }) => `${id}=${name}`).join("、")}。`,
      z.strictObject({
        progression: z.enum(SHINKO_IDS).describe("コード進行のID"),
        key: keyNameSchema.optional().describe("別のキーで入れるときの、長調の主音（省略時は曲のキー）。短調の曲では、主音の半音3つ上を選ぶ（Am なら C）。to が chords なら、曲の頭のキーもこれに変わる"),
        to: z.enum(["melody", "chords"]).optional().describe("入れる所。melody=メロディ（省略時）、chords=コードの段"),
        mode: z
          .enum(["add", "replace"])
          .optional()
          .describe("to が melody のときだけ使う。add=今のメロディに足す（省略時。同じ高さで重なる音符は取り除く）、replace=メロディを全部置き換える"),
      }),
      ({ progression: id, key, to = "melody", mode = "add" }) => {
        const progression = findShinko(id)!;
        const changed = apply((song) => {
          const bars = barsForShinko(progression, song.bars);
          const resized = resizePattern(song, bars, "repeat");
          const [first, ...later] = resized.keys;
          const moved = key ? withMajorRoot(first!, KEY_NAMES.indexOf(key)) : first!;
          if (to === "chords") return { ...resized, keys: [moved, ...later], chords: shinkoBlocks(progression, bars) };
          const chords = shinkoNotes(progression, key ? [moved] : resized.keys, bars);
          return { ...resized, melody: mode === "add" ? addChordNotes(resized.melody, chords) : chords };
        });
        const { bars } = history.getSong();
        return { changed, bars, cut: shinkoSteps(progression) > bars * STEPS_PER_BAR };
      },
    ),
    define(
      "set_key",
      `選んでいるパターンのキーを決める。start から、次にキーを入れた所の手前まで続くので、途中に入れると転調になる。その間のコードの段は、名前と音が新しいキーに変わる。置いてある音符（メロディとベース）は動かない。undo で戻せる。scale は ${SCALES.map((s) => `${s}=${SCALE_NAMES[s]}`).join("、")}。`,
      z.strictObject({
        key: keyNameSchema.describe("主音。黒鍵は C# のようにシャープで書く"),
        scale: scaleSchema.describe("スケールの種類"),
        start: step.optional().describe("キーが始まるステップ。省略時は 0（曲の頭）"),
      }),
      ({ key, scale, start = 0 }) => {
        checkRange("set_key", start + 1);
        return {
          changed: apply((song) => {
            const old = song.keys.find((each) => each.start === start);
            if (old?.key === key && old.scale === scale) return song;
            return { ...song, keys: putKey(song.keys, { start, key, scale }) };
          }),
        };
      },
    ),
    define(
      "remove_key",
      "途中に入れたキー（転調）を消す。そこからは、1つ前のキーが続く。曲の頭のキーは消せない。undo で戻せる。",
      z.strictObject({ start: step.describe("消すキーが始まるステップ") }),
      ({ start }) => {
        if (start === 0) throw new CommandError("曲の頭のキーは消せません。set_key で変えてください");
        return {
          changed: apply((song) =>
            song.keys.some((each) => each.start === start)
              ? { ...song, keys: song.keys.filter((each) => each.start !== start) }
              : song,
          ),
        };
      },
    ),
    define("clear_chords", "選んでいるパターンのコードの段を空にする。undo で戻せる。", none, () => ({
      changed: apply((song) => ({ ...song, chords: [] })),
    })),
    define(
      "apply_bass",
      `お手本のベースを曲の長さぶん入れる。今のベースは置き換わる。コードの切り替わりは apply_chords と同じなので、同じ progression を選ぶと合う。undo で戻せる。progression は ${PROGRESSION_IDS.map((id) => `${id}=${PROGRESSIONS[id].name}（${PROGRESSIONS[id].chords.join(" ")}）`).join("、")}。style は ${BASS_STYLE_IDS.map((id) => `${id}=${BASS_STYLES[id].name}（${BASS_STYLES[id].detail}）`).join("、")}。`,
      z.strictObject({
        progression: z.enum(PROGRESSION_IDS).describe("コード進行の名前"),
        style: z.enum(BASS_STYLE_IDS).describe("ベースの弾き方"),
      }),
      ({ progression, style }) => ({
        changed: apply((song) => ({ ...song, bass: bassNotes(progression, style, song.bars) })),
      }),
    ),
    define(
      "add_pattern",
      `パターンを足して、選ぶ。記号は空いている中で最初のもの（最大${PATTERN_IDS.length}つ）。並びには入らないので、通し再生で鳴らすには set_arrangement を使う。undo で戻せる。`,
      z.strictObject({
        copy: z.boolean().optional().describe("true で選んでいるパターンを複製する。省略時は同じ長さの空のパターン"),
        name: patternName.optional(),
      }),
      ({ copy = false, name }) => {
        if (allPatterns(history.getSong()).length >= PATTERN_IDS.length) {
          throw new CommandError(`パターンは${PATTERN_IDS.length}つまでです。使わないパターンを消してください`);
        }
        const changed = apply((song) => addPattern(song, copy, name));
        return { changed, id: history.getSong().patternId };
      },
    ),
    define(
      "select_pattern",
      "編集するパターンを選ぶ。ほかの命令は、選んでいるパターンに働く。くり返し再生中は、鳴るパターンも変わる。undo の対象にはならない。",
      z.strictObject({ id: patternId }),
      ({ id }) => {
        checkPattern(id);
        const changed = history.getSong().patternId !== id;
        history.amend((song) => selectPattern(song, id));
        return { changed };
      },
    ),
    define(
      "rename_pattern",
      "パターンの呼び名を変える。undo で戻せる。",
      z.strictObject({ name: patternName, id: patternId.optional().describe("省略時は選んでいるパターン") }),
      ({ name, id }) => {
        if (id) checkPattern(id);
        return { changed: apply((song) => renamePattern(song, id ?? song.patternId, name)) };
      },
    ),
    define(
      "remove_pattern",
      "パターンを消す。並びからも外れ、そのパターンで録った録音も外れる。最後の1つは消せない。undo で戻せる。",
      z.strictObject({ id: patternId.optional().describe("省略時は選んでいるパターン") }),
      ({ id }) => {
        if (id) checkPattern(id);
        if (history.getSong().otherPatterns.length === 0) throw new CommandError("最後のパターンは消せません");
        return { changed: apply((song) => removePattern(song, id ?? song.patternId)) };
      },
    ),
    define(
      "set_arrangement",
      `通し再生の並びを、まるごと入れ替える。同じパターンは何度でも置ける（例: ["A","A","B","A"]）。1〜${ARRANGEMENT_MAX}個。undo で戻せる。`,
      z.strictObject({
        arrangement: z.array(patternIdSchema).min(1).max(ARRANGEMENT_MAX).describe("鳴らす順に並べたパターンの記号"),
      }),
      ({ arrangement }) => {
        arrangement.forEach(checkPattern);
        return { changed: apply((song) => ({ ...song, arrangement })) };
      },
    ),
    define("undo", "直前の曲の変更を元に戻す。再生と停止、パターンの選択は対象外。", none, () => ({
      changed: history.undo(keepView),
    })),
    define("redo", "元に戻した変更をやり直す。", none, () => ({ changed: history.redo(keepView) })),
    define(
      "play",
      "曲を先頭からループ再生する。mode=pattern は選んでいるパターンのくり返し、song は並びの通し再生（終わったら頭に戻る）。mode を省くと画面で選んでいる方（最初は pattern）。再生中は、mode が違えば頭から鳴らし直し、同じなら何もしない。ブラウザの制限で、画面が一度も操作されていないと失敗する。",
      z.strictObject({ mode: z.enum(["pattern", "song"]).optional().describe("再生のしかた") }),
      async ({ mode }) => {
        await transport.play(mode);
        return { playing: true };
      },
    ),
    define("stop", "再生を止める。", none, () => {
      transport.stop();
      return { playing: false };
    }),
  ];
}

export async function callCommand(
  commands: readonly Command[],
  name: string,
  input: unknown = {},
): Promise<unknown> {
  const command = commands.find((c) => c.name === name);
  if (!command) {
    throw new CommandError(
      `「${name}」という命令はありません。使える命令: ${commands.map((c) => c.name).join(", ")}`,
      "unknown_tool",
    );
  }
  return await command.execute(input);
}

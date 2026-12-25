import { z } from "zod";
import { addChordNotes, chordNotes, PROGRESSIONS, PROGRESSION_IDS } from "../presets/chords";
import { drumPatternHits, DRUM_PATTERNS, DRUM_PATTERN_IDS } from "../presets/drums";
import {
  MAX_STEPS,
  MELODY_SOUNDS,
  MELODY_SOUND_NAMES,
  STEPS_PER_BAR,
  TEMPO_MAX,
  TEMPO_MIN,
  barsSchema,
  drumSoundSchema,
  lengthSchema,
  melodySoundSchema,
  notesOverlap,
  pitchSchema,
  songSteps,
  sortDrums,
  sortNotes,
  stepSchema,
  tempoSchema,
  volumeSchema,
  volumeTargetSchema,
  type Song,
} from "./song";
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

const pitch = pitchSchema.describe("音の高さ。C3（低いド）から C6（高いド）までの半音。中央のドは C4。C=ド、D=レ、E=ミ。黒鍵は C#4 のようにシャープで書く（Db4 は使えない）");
const step = stepSchema.describe(
  `位置。16分音符を1ステップとして0始まり。4ステップで1拍、16ステップで1小節。使えるのは 0〜（get_song の totalSteps - 1）で、最大は${MAX_STEPS - 1}`,
);
const none = z.strictObject({});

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
      "現在の曲を返す。テンポ（BPM）、音量（0〜100）、ドラム、メロディ、声の録音の有無と長さ（秒）、曲の長さ（bars、小節数）、メロディの音色（melodySound）と、総ステップ数（totalSteps、16分音符の数）が分かる。",
      none,
      () => {
        const song = history.getSong();
        // 録音は有無と長さだけを伝える。保存先のIDは外に出さない。
        const recording = song.recording && { durationSec: song.recording.durationSec };
        return { song: { ...song, recording }, totalSteps: songSteps(song) };
      },
    ),
    define(
      "add_note",
      `メロディに音符を置く。start は開始ステップ（0始まり）、length は長さ（ステップ数）。start + length は今の曲の総ステップ数（get_song の totalSteps）以下。同じ高さで重なる古い音符は取り除かれる。違う高さは重ねて和音にできる。`,
      z
        .strictObject({
          pitch,
          start: step,
          length: lengthSchema.describe("長さ（16分音符の数）。4で1拍"),
        })
        .refine(
          (note) => note.start + note.length <= MAX_STEPS,
          `音符が曲の終わりをはみ出します。start + length は ${MAX_STEPS} 以下にしてください`,
        ),
      (note) => {
        checkRange("add_note", note.start + note.length);
        const removed = history.getSong().melody.filter((old) => notesOverlap(old, note));
        const changed = apply((song) => ({
          ...song,
          melody: sortNotes([...song.melody.filter((old) => !notesOverlap(old, note)), note]),
        }));
        return { changed, removed: changed ? removed : [] };
      },
    ),
    define(
      "remove_note",
      "指定した高さで、指定したステップを覆っている音符を消す。音符がなければ何もしない。",
      z.strictObject({ pitch, step }),
      (input) => {
        checkRange("remove_note", input.step + 1);
        return {
          changed: apply((song) => ({
            ...song,
            melody: song.melody.filter(
              (n) => !(n.pitch === input.pitch && n.start <= input.step && input.step < n.start + n.length),
            ),
          })),
        };
      },
    ),
    define(
      "set_drum",
      "ドラムを指定のステップで鳴らす（on=true）か消す（on=false）。kick=バスドラム、snare=スネア、hihat=ハイハット、clap=クラップ。",
      z.strictObject({
        sound: drumSoundSchema.describe("ドラムの音の種類"),
        step,
        on: z.boolean().describe("true で鳴らす、false で消す"),
      }),
      ({ sound, step: at, on }) => {
        checkRange("set_drum", at + 1);
        return {
          changed: apply((song) => {
            const others = song.drums.filter((hit) => hit.sound !== sound || hit.step !== at);
            return { ...song, drums: on ? sortDrums([...others, { sound, step: at }]) : others };
          }),
        };
      },
    ),
    define("clear_song", "音符とドラムをすべて消し、録音も外す。テンポと音量は残る。undo で戻せる。", none, () => ({
      changed: apply((song) => ({ ...song, drums: [], melody: [], recording: null })),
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
      "音量を変える。target は master（全体）、drums（ドラム）、melody（メロディ）、recording（声の録音）。volume は0（無音）〜100の整数。",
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
      "ドラム、メロディ、声の録音ごとのミキサー設定を変える。変えたい項目だけ渡す。mute=ミュート、solo=ソロ（どれかがソロなら、ソロの列だけ鳴る。mute が優先）、pan=左右（-100で左、0で中央、100で右）、reverb=響き（0〜100）、delay=やまびこ（0〜100）。音量は set_volume を使う。今の値は get_song の mixer で分かる。undo で戻せる。",
      z.strictObject({
        track: mixTrackSchema.describe("変える列。drums=ドラム、melody=メロディ、recording=声の録音"),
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
      "set_bars",
      "曲の長さを 2、4、8小節のどれかに変える。長くするとき、fill=repeat（省略時）は今の中身をくり返して埋め、fill=empty は空のまま足す。短くすると、はみ出すドラムと音符は消え、またぐ音符は曲の終わりで切れる。録音は残る。undo で戻せる。",
      z.strictObject({
        bars: barsSchema.describe("曲の長さ（小節数）。1小節は16ステップ"),
        fill: z
          .enum(["repeat", "empty"])
          .optional()
          .describe("長くするときの埋め方。repeat=今の中身をくり返す（省略時）、empty=空のまま"),
      }),
      ({ bars, fill = "repeat" }) => ({
        changed: apply((song) => {
          if (bars === song.bars) return song;
          const from = songSteps(song);
          const to = bars * STEPS_PER_BAR;
          // 小節数は 2、4、8 なので、長くするときは今の長さの整数倍になる
          const offsets = fill === "repeat" && to > from ? Array.from({ length: to / from }, (_, i) => i * from) : [0];
          return {
            ...song,
            bars,
            drums: sortDrums(
              offsets.flatMap((offset) => song.drums.map((hit) => ({ ...hit, step: hit.step + offset }))),
            ).filter((hit) => hit.step < to),
            melody: sortNotes(
              offsets.flatMap((offset) => song.melody.map((n) => ({ ...n, start: n.start + offset }))),
            )
              .filter((n) => n.start < to)
              .map((n) => ({ ...n, length: Math.min(n.length, to - n.start) })),
          };
        }),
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
      "apply_drum_pattern",
      `お手本のドラムを曲の長さぶん入れる。今のドラムは置き換わる。undo で戻せる。pattern は ${DRUM_PATTERN_IDS.map((id) => `${id}=${DRUM_PATTERNS[id].name}`).join("、")}。`,
      z.strictObject({ pattern: z.enum(DRUM_PATTERN_IDS).describe("リズムの名前") }),
      ({ pattern }) => ({ changed: apply((song) => ({ ...song, drums: drumPatternHits(pattern, song.bars) })) }),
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
    define("undo", "直前の曲の変更を元に戻す。再生と停止は対象外。", none, () => ({ changed: history.undo() })),
    define("redo", "元に戻した変更をやり直す。", none, () => ({ changed: history.redo() })),
    define(
      "play",
      "曲を先頭からループ再生する。再生中なら何もしない。ブラウザの制限で、画面が一度も操作されていないと失敗する。",
      none,
      async () => {
        await transport.play();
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

import { midiToPitch } from "./pitch";
import type { Player } from "./player";

export type MidiMessage = { type: "on" | "off"; channel: number; note: number };

/** ノートオンとオフだけを読む。velocity 0 のノートオンはオフ扱い。 */
export function parseMidi(data: ArrayLike<number>): MidiMessage | null {
  const [status, note, velocity] = [data[0], data[1], data[2]];
  if (status === undefined || note === undefined || velocity === undefined) return null;
  const kind = status & 0xf0;
  if (kind !== 0x90 && kind !== 0x80) return null;
  return { type: kind === 0x90 && velocity > 0 ? "on" : "off", channel: status & 0x0f, note };
}

/**
 * つながっている入力をすべて受け付け、抜き差しに追従する。
 * onDevices には機器の名前の一覧を渡す。戻り値で受け付けをやめる。
 */
export function listenMidi(access: MIDIAccess, player: Player, onDevices: (names: string[]) => void): () => void {
  const inputs = new Map<string, MIDIInput>();

  function refresh(): void {
    const connected = new Map(
      [...access.inputs.values()].filter((input) => input.state === "connected").map((input) => [input.id, input]),
    );
    for (const [id, input] of inputs) {
      if (connected.has(id)) continue;
      // 抜いた機器からはノートオフが届かないので、ここで離す。
      input.onmidimessage = null;
      inputs.delete(id);
      player.releasePrefix(`midi:${id}:`);
    }
    for (const [id, input] of connected) {
      inputs.set(id, input);
      input.onmidimessage = (event) => {
        const message = event.data && parseMidi(event.data);
        if (!message) return;
        const source = `midi:${id}:${message.channel}:${message.note}`;
        if (message.type === "on") player.press(source, midiToPitch(message.note));
        else player.release(source);
      };
    }
    onDevices([...inputs.values()].map((input) => input.name ?? "MIDI機器"));
  }

  access.onstatechange = refresh;
  refresh();
  return () => {
    access.onstatechange = null;
    for (const input of inputs.values()) input.onmidimessage = null;
    inputs.clear();
    player.releasePrefix("midi:");
  };
}

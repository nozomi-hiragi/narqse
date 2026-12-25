import "../ui/app.css";
import "../touch/turn.css";
import "../touch/surface.css";
import "./phone.css";
import { drawKeys as drawKeyButtons, drawPads } from "../touch/draw";
import { trackFingers, type FingerHandlers } from "../touch/fingers";
import { createScreenLock, preventGestures } from "../touch/guard";
import { keyRange, whiteCount } from "../touch/layout";
import { nextTurn, parseTurn, TURN_LABELS } from "../touch/turn";
import { createGuest, type GuestState } from "./guest";
import { createOutput, parseOutput } from "./output";
import { createStore } from "./stored";
import { createGuestLink } from "./ufragLink";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const keys = get("keys");
const pads = get("pads");

const screenLock = createScreenLock();

const turn = createStore("narqse:phone-turn", "none", parseTurn);
const where = createStore("narqse:phone-output", "pc", parseOutput);
const output = createOutput({
  createContext: () => new AudioContext({ latencyHint: "interactive" }),
  load: async (context) => (await import("./speaker")).createSpeaker(context),
  onChange: () => showOutput(),
});

/** つながっている間だけ回す。つなぐ前の説明や診断は、そのまま読めるようにする。 */
function applyTurn(): void {
  const value = turn.get();
  get("turn").textContent = TURN_LABELS[value];
  get("phone").dataset.turn = shown === "connected" ? value : "none";
}

let shown: GuestState["phase"] | undefined;
function render(state: GuestState): void {
  const connected = state.phase === "connected";
  get("status").textContent = state.message ?? (connected ? "つながりました" : "つないでいます…");
  get("rtt").textContent = connected && state.rtt !== null ? `往復の遅延 ${state.rtt}ミリ秒` : "";
  get<HTMLProgressElement>("progress").value = state.progress;
  get("progress").hidden = state.phase !== "connecting";
  get("play-box").hidden = !connected;
  get("diagnostics").textContent = state.diagnostics;
  get("diagnostics-box").hidden = state.diagnostics === "";
  if (connected) void screenLock.keep();
  if (state.sound !== null && state.kit !== null) output.setTimbre(state.sound, state.kit);
  if (state.rows) showRows(state.rows);
  if (shown === state.phase) return;
  shown = state.phase;
  applyTurn();
  drawKeys();
}

const guest = createGuest(createGuestLink, render);
const { sender } = guest;

// スマホの音は、通信を待たずに先に鳴らす
const play: FingerHandlers = {
  enter(finger, value, kind) {
    if (kind === "drum") {
      output.drum(value);
      sender.drum(value);
    } else {
      output.press(finger, value);
      sender.press(finger, value);
    }
  },
  leave(finger) {
    output.release(finger);
    sender.release(finger);
  },
};
const trackers = [keys, pads].map((box) => trackFingers(box, play));

function releaseAll(): void {
  for (const tracker of trackers) tracker.releaseAll();
  output.releaseAll();
  sender.releaseAll();
}

/** 最初はC4から。 */
let start = 7;
function drawKeys(): void {
  // 回したあとの鍵盤の幅。隠れている間も測れるように、画面全体から余白を引く
  const style = getComputedStyle(get("phone"));
  const whites = whiteCount(get("phone").clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
  const range = keyRange(start, whites);
  start = range.start;
  releaseAll();
  drawKeyButtons(keys, range, whites);
  get<HTMLButtonElement>("low").disabled = range.start === 0;
  get<HTMLButtonElement>("high").disabled = range.start === range.max;
}

drawPads(pads);
let shownRows = "0,1,2,3";
/** 行が変わったときだけ、指を全部離してから描き直す。 */
function showRows(rows: readonly number[]): void {
  if (rows.join() === shownRows) return;
  shownRows = rows.join();
  releaseAll();
  drawPads(pads, rows);
}

function setMode(drums: boolean): void {
  releaseAll();
  keys.hidden = drums;
  get("octave").hidden = drums;
  pads.hidden = !drums;
  get("mode-keys").setAttribute("aria-pressed", String(!drums));
  get("mode-drums").setAttribute("aria-pressed", String(drums));
}
get("mode-keys").addEventListener("click", () => setMode(false));
get("mode-drums").addEventListener("click", () => setMode(true));
for (const [id, step] of [["low", -7], ["high", 7]] as const) {
  get(id).addEventListener("click", () => {
    start += step;
    drawKeys();
  });
}
get("turn").addEventListener("click", () => {
  releaseAll();
  turn.set(nextTurn(turn.get()));
  applyTurn();
  drawKeys();
});

const outputButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-output]")];
function showOutput(): void {
  sender.setMute(output.mutesPc());
  for (const button of outputButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.output === where.get()));
  }
  const note = get("sound-note");
  note.hidden = where.get() === "pc";
  note.textContent = output.failed()
    ? "スマホで音を出せません。PCで鳴らします。"
    : "スマホは効果なし。Bluetoothは遅れます。鳴らないときは消音を解除。";
}
for (const button of outputButtons) {
  button.addEventListener("click", () => {
    releaseAll();
    where.set(parseOutput(button.dataset.output!) ?? "pc");
    output.set(where.get());
    showOutput();
  });
}
// 音を出せる状態にするには、利用者の操作が要る。電話や画面ロックから戻ったときも、次に触れたときに戻す
for (const type of ["pointerdown", "pointerup", "touchend", "click"]) {
  document.addEventListener(type, () => output.wake(), { capture: true });
}
get("copy").addEventListener("click", () => {
  void navigator.clipboard.writeText(get("diagnostics").textContent ?? "").then(
    () => (get("copied").textContent = "コピーしました"),
    () => (get("copied").textContent = "コピーできませんでした。文を選んでコピーしてください。"),
  );
});

preventGestures();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseAll();
  else void screenLock.keep();
});
window.addEventListener("blur", releaseAll);
window.addEventListener("resize", drawKeys);
window.addEventListener("pagehide", () => {
  releaseAll();
  guest.close();
});

output.set(where.get());
showOutput();
applyTurn();
drawKeys();
const code = location.hash.slice(1);
// 一度きりの情報なので、アドレス欄や履歴に残さない
history.replaceState(null, "", location.pathname);
if (code) void guest.join(code);
else {
  get("status").textContent = "PCのNarqseで「スマホで弾く（ベータ）」を押して、出たQRコードをスマホのカメラで読んでください。";
}
window.addEventListener("hashchange", () => location.reload());

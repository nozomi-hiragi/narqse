import "../ui/app.css";
import "./phone.css";
import { createGuest, type GuestState } from "./guest";
import { isBlackNote, keyRange, noteName, whiteCount } from "./notes";
import { createGuestLink } from "./ufragLink";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const keys = get("keys");
const pads = get("pads");

let wakeLock: WakeLockSentinel | null = null;
async function keepAwake(): Promise<void> {
  if (document.hidden || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = (await navigator.wakeLock?.request("screen")) ?? null;
  } catch {
    // 使えなくても演奏はできる
  }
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
  if (connected) void keepAwake();
  const changed = shown !== state.phase;
  shown = state.phase;
  if (changed) releaseAll();
}

const guest = createGuest(createGuestLink, render);
const { sender } = guest;

// 指ごとに、今どこを押しているか
const fingers = new Map<number, HTMLElement | null>();

function paint(): void {
  const down = new Set(fingers.values());
  for (const element of [...keys.children, ...pads.children]) {
    element.setAttribute("data-held", String(down.has(element as HTMLElement)));
  }
}

function moveFinger(box: HTMLElement, event: PointerEvent): void {
  const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-value]") ?? null;
  const target = hit && box.contains(hit) ? hit : null;
  if (fingers.get(event.pointerId) === target) return;
  fingers.set(event.pointerId, target);
  const finger = String(event.pointerId);
  if (box === pads) {
    if (target) sender.drum(Number(target.dataset.value));
  } else if (target) sender.press(finger, Number(target.dataset.value));
  else sender.release(finger);
  paint();
}

function liftFinger(event: PointerEvent): void {
  if (!fingers.delete(event.pointerId)) return;
  sender.release(String(event.pointerId));
  paint();
}

function releaseAll(): void {
  fingers.clear();
  sender.releaseAll();
  paint();
}

for (const box of [keys, pads]) {
  box.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    box.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, null);
    moveFinger(box, event);
  });
  box.addEventListener("pointermove", (event) => {
    if (fingers.has(event.pointerId)) moveFinger(box, event);
  });
  box.addEventListener("pointerup", liftFinger);
  box.addEventListener("pointercancel", liftFinger);
}

/** 最初はC4から。 */
let start = 7;
function drawKeys(): void {
  const whites = whiteCount(window.innerWidth);
  const range = keyRange(start, whites);
  start = range.start;
  releaseAll();
  let left = 0;
  keys.replaceChildren(
    ...range.notes.map((note) => {
      const key = document.createElement("button");
      key.type = "button";
      key.dataset.value = String(note);
      key.textContent = noteName(note);
      if (isBlackNote(note)) {
        key.className = "key black";
        key.style.left = `${(left / whites) * 100}%`;
        key.style.width = `${(100 / whites) * 0.66}%`;
      } else {
        key.className = "key";
        left++;
      }
      return key;
    }),
  );
  get<HTMLButtonElement>("low").disabled = range.start === 0;
  get<HTMLButtonElement>("high").disabled = range.start === range.max;
}

pads.replaceChildren(
  ...["バスドラム", "スネア", "ハイハット", "クラップ"].map((name, drum) => {
    const pad = document.createElement("button");
    pad.type = "button";
    pad.className = "pad";
    pad.dataset.value = String(drum);
    pad.textContent = name;
    return pad;
  }),
);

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
get("copy").addEventListener("click", () => {
  void navigator.clipboard.writeText(get("diagnostics").textContent ?? "").then(
    () => (get("copied").textContent = "コピーしました"),
    () => (get("copied").textContent = "コピーできませんでした。文を選んでコピーしてください。"),
  );
});

// 拡大、長押しのメニューは出さない（文字の選択とスクロールはCSSで止める）
for (const type of ["contextmenu", "gesturestart", "dblclick"]) {
  document.addEventListener(type, (event) => event.preventDefault());
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseAll();
  else void keepAwake();
});
window.addEventListener("blur", releaseAll);
window.addEventListener("resize", drawKeys);
window.addEventListener("pagehide", () => {
  releaseAll();
  guest.close();
});

drawKeys();
const code = location.hash.slice(1);
// 一度きりの情報なので、アドレス欄や履歴に残さない
history.replaceState(null, "", location.pathname);
if (code) void guest.join(code);
else {
  get("status").textContent = "PCのNarqseで「スマホで弾く（ベータ）」を押して、出たQRコードをスマホのカメラで読んでください。";
}
window.addEventListener("hashchange", () => location.reload());

/** 楽器として使う間の、画面の守り。どれも元に戻せる。 */

/** 拡大、長押しのメニューは出さない（文字の選択とスクロールはCSSで止める）。 */
export function preventGestures(): () => void {
  const types = ["contextmenu", "gesturestart", "dblclick"];
  const stop = (event: Event) => event.preventDefault();
  for (const type of types) document.addEventListener(type, stop);
  return () => {
    for (const type of types) document.removeEventListener(type, stop);
  };
}

/** iPhoneとiPadで、ピンチの拡大を止める。Macのトラックパッドでの拡大は止めない。 */
export function preventPinchZoom(): void {
  if (navigator.maxTouchPoints > 0) document.addEventListener("gesturestart", (event) => event.preventDefault());
}

/** 画面が暗くならないようにする。画面を離れると切れるので、戻ったら keep を呼び直す。 */
export function createScreenLock() {
  let lock: WakeLockSentinel | null = null;
  let wanted = false;
  return {
    async keep(): Promise<void> {
      wanted = true;
      if (document.hidden || (lock && !lock.released)) return;
      try {
        const next = (await navigator.wakeLock?.request("screen")) ?? null;
        // 待っている間に、やめたことがある
        if (wanted) lock = next;
        else await next?.release();
      } catch {
        // 使えなくても演奏はできる
      }
    },
    release(): void {
      wanted = false;
      void lock?.release().catch(() => {});
      lock = null;
    },
  };
}

/** iPhoneの消音スイッチがオンでも鳴らすための口。ないブラウザもある。 */
export function setAudioSession(type: "playback" | "auto"): void {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}

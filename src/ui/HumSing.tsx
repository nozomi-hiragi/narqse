import { useEffect, useRef } from "react";
import { BEATS_PER_BAR, PITCHES, solfege } from "../core/song";
import type { HumSession, HumState } from "../hum/session";

/** これより小さい音しか来なければ、声が届いていないとみなす。 */
const QUIET_LEVEL = 0.005;

/** C=0〜B=11 の番号から「ド」など。 */
const noteName = (midi: number) => solfege(PITCHES[((Math.round(midi) % 12) + 12) % 12]!);

/** 数えている間と、歌っている間。毎フレーム変わる所は、Reactを通さずに書き換える。 */
export function HumSing({ hum, state }: { hum: HumSession; state: Extract<HumState, { phase: "preparing" | "countin" | "singing" }> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nameRef = useRef<HTMLElement>(null);
  const levelRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const beatsRef = useRef<HTMLSpanElement>(null);
  const quietRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let request = 0;
    let seen = 0;
    let loudest = 0;
    // 線の縦の範囲。声に合わせて広げる
    let low = Infinity;
    let high = -Infinity;
    const draw = () => {
      request = requestAnimationFrame(draw);
      const live = hum.live();
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!live || !canvas || !context) return;
      const { time, loopSeconds, tempo, frames } = live;
      const beat = 60 / tempo;
      for (; seen < frames.length; seen++) {
        const frame = frames[seen]!;
        if (frame.time < 0) continue;
        loudest = Math.max(loudest, frame.level);
        if (frame.midi === null) continue;
        low = Math.min(low, frame.midi);
        high = Math.max(high, frame.midi);
      }

      const recent = frames.slice(-10);
      const midi = recent.findLast((frame) => frame.midi !== null)?.midi;
      nameRef.current!.textContent = midi == null ? "…" : noteName(midi);
      // 小さい声も動いて見えるように、デシベルで出す（-60〜-10）
      const level = (20 * Math.log10(recent.at(-1)?.level || 1e-6) + 60) / 50;
      levelRef.current!.style.width = `${Math.min(1, Math.max(0, level)) * 100}%`;
      const now = Math.min(Math.max(0, time), loopSeconds - 0.001);
      barRef.current!.textContent = `${Math.floor(now / (beat * BEATS_PER_BAR)) + 1} / ${Math.round(loopSeconds / (beat * BEATS_PER_BAR))}小節目`;
      [...beatsRef.current!.children].forEach((dot, i) => {
        dot.toggleAttribute("data-on", time >= 0 && Math.floor(now / beat) % BEATS_PER_BAR === i);
      });
      quietRef.current!.hidden = !(time > 2 && loudest < QUIET_LEVEL);

      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const style = getComputedStyle(canvas);
      const x = (seconds: number) => (seconds / loopSeconds) * width;
      for (let i = 1; i * beat < loopSeconds - 0.01; i++) {
        context.fillStyle = style.getPropertyValue(i % BEATS_PER_BAR ? "--line" : "--beat");
        context.fillRect(x(i * beat), 0, i % BEATS_PER_BAR ? 1 : 2, height);
      }
      // 1オクターブ半は見えるようにして、少しの揺れが大きく見えないようにする
      const middle = low > high ? 60 : (low + high) / 2;
      const span = Math.max(18, high - low + 4);
      const y = (note: number) => height / 2 - ((note - middle) / span) * height;
      context.fillStyle = style.color;
      for (const frame of frames) {
        if (frame.time >= 0 && frame.midi !== null) context.fillRect(x(frame.time), y(frame.midi) - 2, 3, 4);
      }
      context.fillStyle = style.getPropertyValue("--play");
      if (time >= 0) context.fillRect(x(now), 0, 2, height);
    };
    draw();
    return () => cancelAnimationFrame(request);
  }, [hum]);

  return (
    <>
      <div className="hum-sing">
        <p className="hum-now" role="status">
          {state.phase === "preparing" && "マイクの許可を待っています…"}
          {state.phase === "countin" && <>4つ数えたら歌います <strong>{state.beat}</strong></>}
          {state.phase === "singing" && "● 歌ってください"}
        </p>
        <p className="hum-note">
          <strong ref={nameRef}>…</strong>
          <span className="hum-level" aria-label="声の大きさ" role="img"><span ref={levelRef} /></span>
        </p>
        <p className="hum-count">
          <span ref={beatsRef} className="hum-beats" aria-hidden="true"><i /><i /><i /><i /></span>
          <span ref={barRef} />
        </p>
        <p ref={quietRef} className="hum-message" role="alert" hidden>マイクに声が届いていません</p>
        <canvas ref={canvasRef} aria-label="歌った高さの線" />
      </div>
      <div className="hum-foot hum-foot-sing">
        <button type="button" className="hum-primary" disabled={state.phase !== "singing"} onClick={() => hum.finish()}>ここで終える</button>
        <button type="button" onClick={() => hum.cancel()}>やめる</button>
      </div>
    </>
  );
}

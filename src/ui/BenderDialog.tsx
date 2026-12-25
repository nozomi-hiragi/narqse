import { useRef } from "react";
import { assignEffect, AXES, AXIS_NAMES, DEFAULT_BENDER, EFFECT_IDS, EFFECTS, SENSES, type Axis, type EffectId } from "../live/bender";
import { benderStore, useBenderSettings } from "./useBender";

/** ベンダーの「設定」のボタンと画面。選ぶとすぐ保存する。 */
export function BenderDialog() {
  const settings = useBenderSettings();
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="ベンダーの設定"
        data-hint="ベンダーの縦と横で何を変えるかと、変わる幅や速さを選びます。"
        onClick={(event) => {
          if (event.detail !== 0) event.currentTarget.blur();
          dialogRef.current?.showModal();
        }}
      >
        設定
      </button>
      <dialog ref={dialogRef} className="bender-dialog" aria-labelledby="bender-title">
        <div className="bender-head">
          <h2 id="bender-title">ベンダーの設定</h2>
          <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
        </div>
        <p>トラックパッドやマウスを動かしたときに、弾いている音の何を変えるかを選びます。</p>
        {AXES.map((axis) => (
          <AxisFields key={axis} axis={axis} />
        ))}
        <label className="bender-straight">
          <input
            type="checkbox"
            checked={settings.straight}
            onChange={(event) => benderStore.set({ ...settings, straight: event.currentTarget.checked })}
          />
          縦か横の片方ずつ動かす（ななめに動いても、大きく動いた方だけが変わります）
        </label>
        <button type="button" onClick={() => benderStore.set(DEFAULT_BENDER)}>はじめの設定に戻す</button>
      </dialog>
    </>
  );
}

function AxisFields({ axis }: { axis: Axis }) {
  const settings = useBenderSettings();
  const id = settings[axis];
  const effect = id && EFFECTS[id];
  const changeAmount = (change: { range?: number; sense?: number }) => {
    if (!id) return;
    benderStore.set({ ...settings, amounts: { ...settings.amounts, [id]: { ...settings.amounts[id], ...change } } });
  };
  return (
    <fieldset>
      <legend>{AXIS_NAMES[axis]}</legend>
      <div className="bender-fields">
        <label>
          変えるもの
          <select
            value={id ?? "none"}
            onChange={(event) => {
              const { value } = event.currentTarget;
              benderStore.set(assignEffect(settings, axis, value === "none" ? null : (value as EffectId)));
            }}
          >
            {EFFECT_IDS.map((each) => (
              <option key={each} value={each}>{EFFECTS[each].name}</option>
            ))}
            <option value="none">なし</option>
          </select>
        </label>
        {id && effect && (
          <>
            <label>
              幅
              <select value={settings.amounts[id].range} onChange={(event) => changeAmount({ range: Number(event.currentTarget.value) })}>
                {effect.ranges.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              動かす速さ
              <select value={settings.amounts[id].sense} onChange={(event) => changeAmount({ sense: Number(event.currentTarget.value) })}>
                {SENSES.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <p>{effect ? effect.about : "この向きに動かしても、音は変わりません。"}</p>
    </fieldset>
  );
}

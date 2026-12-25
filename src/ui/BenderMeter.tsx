import { AXES, EFFECTS, showValue, type BenderPosition, type BenderSettings } from "../live/bender";

const SHORT_NAMES = { vertical: "縦", horizontal: "横" } as const;

/** 今の位置を示す四角いパッドと、操作の説明。 */
export function BenderMeter({ settings, position, resetKey }: {
  settings: BenderSettings;
  position: BenderPosition;
  /** 元に戻すキーの名前。なければnull。 */
  resetKey: string | null;
}) {
  const { vertical, horizontal } = settings;
  const [bottom, top] = vertical ? EFFECTS[vertical].ends : ["", ""];
  const [left, right] = horizontal ? EFFECTS[horizontal].ends : ["", ""];
  return (
    <div className="bender-meter" role="group" aria-label="ベンダー">
      <div className="bender-pad" aria-hidden="true">
        {vertical && <i className="bender-line vertical" />}
        {horizontal && <i className="bender-line horizontal" />}
        <span className="top">{top}</span>
        <span className="bottom">{bottom}</span>
        <span className="left">{left}</span>
        <span className="right">{right}</span>
        <i
          className="bender-knob"
          style={{ left: `${50 + position.horizontal * 50}%`, top: `${50 - position.vertical * 50}%` }}
        />
      </div>
      <div>
        <dl>
          {AXES.map((axis) => {
            const id = settings[axis];
            return (
              <div key={axis}>
                <dt>{SHORT_NAMES[axis]}：{id ? EFFECTS[id].name : "なし"}</dt>
                <dd>{id ? showValue(settings, id, position[axis]) : "−"}</dd>
              </div>
            );
          })}
        </dl>
        <ul>
          <li><b>左クリック{resetKey && ` / ${resetKey}`}</b>元の音に戻す</li>
          <li><b>右クリック / Esc</b>終わる</li>
        </ul>
        <p>変えた音は「弾いた音を記録」には残りません</p>
      </div>
    </div>
  );
}

import { AXES, EFFECTS, HOME, padPlace, showValue, type BenderPosition, type BenderSettings } from "../live/bender";

const SHORT_NAMES = { vertical: "縦", horizontal: "横" } as const;

const place = (settings: BenderSettings, position: BenderPosition) => ({
  left: `${padPlace(settings, "horizontal", position.horizontal) * 100}%`,
  top: `${100 - padPlace(settings, "vertical", position.vertical) * 100}%`,
});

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
  // 元の音の場所。線はここで交わる
  const home = place(settings, HOME);
  return (
    <div className="bender-meter" role="group" aria-label="ベンダー">
      <div className="bender-pad" aria-hidden="true">
        {vertical && <i className="bender-line vertical" style={{ left: home.left }} />}
        {horizontal && <i className="bender-line horizontal" style={{ top: home.top }} />}
        <span className="top">{top}</span>
        <span className="bottom">{bottom}</span>
        <span className="left">{left}</span>
        <span className="right">{right}</span>
        <i className="bender-home" style={home} />
        <i className="bender-knob" style={place(settings, position)} />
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

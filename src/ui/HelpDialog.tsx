import { useEffect, useRef } from "react";
import type { PressMode } from "../live/keyInput";
import { ACTIONS, keymapGuide, NOTE_SLOTS, type Keymap } from "../live/keymap";
import { useKeyboardView, useKeymap, useKeyName } from "./useKeymap";
import { runUiAction, useUiAction } from "./uiActions";
import "./help.css";

const USAGE: readonly { title: string; text: string }[] = [
  {
    title: "画面の見方",
    text: "一番上のメニュー（ファイル、編集、表示、接続、ヘルプ）と、その下の帯で操作します。まん中が打ち込み画面で、下の「鍵盤」「録音」「ミキサー」「音の加工」のタブで道具を切り替えます。出ているタブをもう一度押すと閉じて、打ち込み画面が広くなります。",
  },
  { title: "音を鳴らす", text: "上の帯の「再生」を押すと、曲がくり返し流れます。速さは「テンポ」、大きさは「全体の音量」で変えます。" },
  {
    title: "お手本から始める",
    text: "「お手本から選ぶ」（「編集」メニューにもあります）で、リズムやコードの見本をマス目に入れられます。気に入らなければ「元に戻す」で戻せます。",
  },
  { title: "ドラムを置く", text: "ドラムのマスを押すと音が入ります。もう一度押すと消えます。" },
  {
    title: "メロディを置く・伸ばす・消す",
    text: "空いたマスを押すと音符が置けます。そのまま右へドラッグすると長くなり、置いた音符を押すと消えます。一度に出るのは3オクターブで、見出しの「音域」の▼▲で、低い音（C1）から高い音（C8）まで動かせます。範囲の外に音符があるときは、ボタンに数が出ます。「表示」メニューの「ドレミだけ表示」にすると、黒鍵の段が隠れて見やすくなります。",
  },
  {
    title: "ベースを足す",
    text: "打ち込み画面の「ベース」を押すと、メロディと同時に鳴る、低い音の列に切り替わります。置き方はメロディと同じで、同じ高さでも1オクターブ低く鳴ります。もう一方の列の音符は薄く見えます。鍵盤で記録するときも、選んでいる列に入ります。「お手本から選ぶ」では、コード進行に合わせたベースを入れられます。",
  },
  {
    title: "曲の長さと音色を変える",
    text: "上の帯の「長さ」は2、4、8小節から選べます。長くすると今の中身がくり返されます。短くすると、はみ出す分は消えますが、「元に戻す」で戻せます。メロディの「音色」では、音の感じを選べます。",
  },
  {
    title: "音のバランスと響きを変える",
    text: "下の「ミキサー」タブでは、ドラム、ベース、メロディ、録音のそれぞれに、消す（ミュート）、それだけ聞く（ソロ）、左右の位置、響き、やまびこを付けられます。ミュートとソロの両方を押したときは、ミュートが優先です。書き出すWAVにも同じように入ります。",
  },
  {
    title: "音の感じを変える",
    text: "下の「音の加工」タブの「おまかせ」を押すと、曲全体の音の感じをまとめて変えられます。ドラム、ベース、メロディ、録音ごとに、明るさ、低音、迫力、広がりも調節できます。「響きの場所」は、ミキサーの「響き」を上げた音に効きます。ドラムの「音色」では、ドラムの音の組を選べます。",
  },
  {
    title: "パターンをつなげて1曲にする",
    text: "上の帯の「＋ パターンを増やす」（せまい画面では「編集」のメニュー）で、Aメロやサビのような別のパターンを作れます（最大8つ）。「並び」に足して順番を決め、「並びを通しで再生」を選ぶと、1曲として鳴ります。並びは◀と▶で動かせます。テンポ、音量、ミキサー、音色、音の加工は、全部のパターンで同じです。弾いた音の記録と声の録音は、「このパターンをくり返す」のときにできます。",
  },
  {
    title: "鍵盤で弾いて記録する",
    text: "下の「鍵盤」タブで「弾いた音を記録」を押して鍵盤を弾くと、音がマス目に入ります。終わるときは、もう一度押します。鍵盤の「高さ」の▼▲で、低い音や高い音の鍵盤に変えられます（せまい画面では右上の◀▶です）。パソコンのキーで弾くときは「キーボードで弾く」を押してモードをオンにします。使うキーは「キー配置を変える」（「ヘルプ」メニューにもあります）で変えられます。キーボードの絵（US（英字）かJIS（日本語）と、キーのずれ方（横ずれ、縦ずれ（左右分割）、ずれなし）を選べます）のキーへ音をドラッグするか、音を押してから置きたいキーを押します。音の高さを上げ下げする機能と元の高さに戻す機能も、同じように好きなキーに置けます（はじめは左Shiftで1オクターブ下げ、右Shiftで上げ、Backspaceで元に戻ります）。上げ下げのキーの効き方は、配置の画面で「押すたびに変える」か「押している間だけ」を選べます。Windowsでは、Shiftを5回続けて押すと「固定キー機能」、右Shiftを8秒押し続けると「フィルターキー機能」の確認が出ます。出るときは、上げ下げを別のキーに置くか、Windowsの設定で切ってください。",
  },
  {
    title: "弾きながら音を変える（ベンダー）",
    text: "「鍵盤」タブの「ベンダー」を押すと、マウスカーソルが止まり、トラックパッドやマウスの動きで、弾いている音を変えられます。はじめは、上下で音の高さ、左右でワウ（音がこもったり明るくなったりします）が変わります。指を離しても、変えた音はそのまま残ります。左クリックかBackspaceキー（「キーボードで弾く」の間は「元の高さに戻す」を置いたキー。上げ下げした高さも一緒に戻ります）で元の音に戻り、右クリック（トラックパッドは2本指クリック）かEscキーで終わります。変わるのは自分で弾いた音だけで、「弾いた音を記録」には残りません。スマホなど、マウスのない機器では使えません。",
  },
  {
    title: "ベンダーの効き方を選ぶ",
    text: "「ベンダー」のとなりの「設定」で、縦と横に、音程、ワウ、ビブラート、音量、響きのどれかを割り当てられます。「なし」にすると、その向きの動きは効きません。音程、ワウ、音量は真ん中が元の音です。増えるだけのビブラートと響きは、下か左の端が元の音で、そこから1方向に動かします。効果ごとに、変わる幅（音程は±4オクターブまで）と動かす速さを選べます。ななめに動いて両方が変わってしまうときは、「縦か横の片方ずつ動かす」を選びます。",
  },
  {
    title: "スマホで弾く（ベータ）",
    text: "「接続」メニューの「スマホで弾く（ベータ）」を押し、出たQRコードをスマホのカメラで読むと、スマホが鍵盤とドラムのパッドになります。PCではChromeかEdgeを使い、2台を同じWi-Fiにつないでください。スマホの画面では、鍵盤の向きと、音を出す場所（PC、スマホ、両方）を選べます。",
  },
  {
    title: "声を録音する",
    text: "下の「録音」タブで「録音する」を押してマイクを許可すると、4つ数えたあとに1周分を録ります。数えている間に弾いた音は記録されません。自分の声だけが入るように、イヤホンで聞きながら録るのがおすすめです。録った声は、このブラウザの外へは送りません。",
  },
  {
    title: "間違えたとき",
    text: "「元に戻す」で取り消せて、「やり直す」で元どおりになります。ページを開き直すと、それより前には戻せません。",
  },
  {
    title: "曲を増やす・ファイルに残す",
    text: "「ファイル」メニューか右上の曲名から、新しい曲を作ったり、別の曲に切り替えたりできます。切り替えると、それまでの操作は元に戻せなくなります。「曲をファイルに書き出す」を押すと、録った声も入ったファイルができます。「ファイルから読み込む」では、いつも新しい曲として増えます。削除した曲は戻せません。",
  },
  {
    title: "保存",
    text: "曲はこのブラウザの中に自動で保存され、別のブラウザやPCには移りません。サイトのデータを消すと、曲も消えます。",
  },
  { title: "WAVで書き出す", text: "「ファイル」メニューの「WAVで書き出す」を押すと、パターンを2周分くり返した音のファイルができます。並びが2つ以上あるときは、曲全体が入ります（10分まで）。" },
  { title: "AIとつなぐ", text: "「接続」メニューの「AIとつなぐ」を押して画面の手順どおりに進めると、AIに曲作りを手伝ってもらえます。AIが変えた所も、「元に戻す」で1つずつ戻せます。" },
  {
    title: "画面がせまいとき",
    text: "メニューは左上の「☰」にまとまります。曲の一覧、長さ、全体の音量もこの中です。打ち込み画面は「ドラム」「メロディ」「ベース」を切り替えて使います。マス目は横に動かせます。上の目盛り（数字の列）を指でなぞってください。音符を長くするときは、マスを長押ししてから右へ動かします。鍵盤は、右上の◀と▶でC1〜C8の低い音や高い音へ動かせます。MIDIキーボードは「☰」の「接続」から使えます。",
  },
];

type Shortcut = { action: string; keys: readonly (readonly string[])[] };

function shortcutGroups(
  mac: boolean,
  keymap: Keymap,
  name: (code: string) => string,
  press: PressMode,
): readonly { title: string; rows: readonly Shortcut[] }[] {
  const mod = mac ? "⌘" : "Ctrl";
  const shift = mac ? "⇧" : "Shift";
  return [
    {
      title: "どこでも",
      rows: [
        { action: "再生・停止（ボタンや入力欄を選んでいないとき）", keys: [["Space"]] },
        { action: "元に戻す", keys: [[mod, "Z"]] },
        { action: "やり直す", keys: [mac ? [shift, mod, "Z"] : [mod, shift, "Z"], ["Ctrl", "Y"]] },
        { action: "ヘルプを開く", keys: [["?"]] },
        { action: "ヘルプなどの画面を閉じる", keys: [["Esc"]] },
        { action: "テンポの数値を決める", keys: [["Enter"]] },
        { action: "打ちかけのテンポの数値を取り消す", keys: [["Esc"]] },
      ],
    },
    {
      title: "マス目",
      rows: [
        { action: "次のマス目や部品へ移る", keys: [["Tab"]] },
        { action: "マスを移動する", keys: [["↑"], ["↓"], ["←"], ["→"]] },
        { action: "音を入れる・消す", keys: [["Enter"], ["Space"]] },
        { action: "メロディの音符を長くする", keys: [[shift, "→"]] },
        { action: "メロディの音符を短くする", keys: [[shift, "←"]] },
      ],
    },
    {
      title: "キーボードで弾く（キーボードで弾くモードがオンのとき）",
      rows: [
        ...(keymapGuide(keymap, name)?.map(({ keys, sound }) => ({
          action: `${sound}を弾く`,
          keys: keys.map((key) => [key]),
        })) ?? [{ action: "弾く", keys: [["画面の鍵盤に出ている文字のキー"]] }]),
        ...ACTIONS.flatMap(({ name: action, effect }, index) => {
          const code = keymap[NOTE_SLOTS + index];
          const held = press === "hold" && effect.type === "shift" ? "（押している間）" : "";
          return code ? [{ action: `${action}${held}`, keys: [[name(code)]] }] : [];
        }),
        { action: "モードを終える", keys: [["Esc"]] },
      ],
    },
    {
      title: "ベンダー（ベンダーがオンのとき）",
      rows: [
        { action: "音を変える", keys: [["マウスを上下左右へ"]] },
        { action: "元の音に戻す", keys: [["左クリック"], [mac ? "⌫ delete" : "Backspace"]] },
        { action: "ベンダーを終える", keys: [["右クリック"], ["Esc"]] },
      ],
    },
    {
      title: "画面の鍵盤",
      rows: [{ action: "Tabで選んだ鍵を鳴らす（押している間）", keys: [["Enter"], ["Space"]] }],
    },
  ];
}

/** 文字を打つ場所。ここでの「?」は文字として扱う。 */
const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, select, [contenteditable]';

/** ヘルプの画面。「?」キーでも開く。 */
export function HelpDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keymap = useKeymap();
  const name = useKeyName();
  const { press } = useKeyboardView();
  const groups = shortcutGroups(/Mac|iPhone|iPad|iPod/.test(navigator.platform), keymap, name, press);

  const open = () => {
    dialogRef.current?.showModal();
    bodyRef.current?.scrollTo(0, 0);
  };

  useUiAction("help", open);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TYPING) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <dialog ref={dialogRef} className="help" aria-labelledby="help-title">
      <div className="help-head">
        <h2 id="help-title">ヘルプ</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      {/* キーボードだけでもスクロールできるように、Tabで止まれるようにする */}
      <div ref={bodyRef} className="help-body" tabIndex={0} role="region" aria-label="ヘルプの内容">
        <h3>使い方</h3>
        <ol>
          {USAGE.map(({ title, text }) => (
            <li key={title}>
              <h4>{title}</h4>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => {
            dialogRef.current?.close();
            runUiAction("tour");
          }}
        >
          はじめての案内をもう一度見る
        </button>
        <h3>ショートカットキー</h3>
        {groups.map((group) => (
          <table key={group.title}>
            <caption>{group.title}</caption>
            <thead>
              <tr>
                <th scope="col">操作</th>
                <th scope="col">キー</th>
              </tr>
            </thead>
            <tbody>
              {group.rows.map((row) => (
                <tr key={row.action}>
                  <th scope="row">{row.action}</th>
                  <td>
                    {row.keys.map((combo, index) => (
                      <span key={index}>
                        {index > 0 && " / "}
                        <span className="help-combo">
                          {combo.map((key, at) => (
                            <span key={key}>
                              {at > 0 && "+"}
                              <kbd>{key}</kbd>
                            </span>
                          ))}
                        </span>
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </dialog>
  );
}

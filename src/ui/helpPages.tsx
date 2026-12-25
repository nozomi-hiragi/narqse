import type { ReactNode } from "react";
import type { DialogPage } from "./PagesDialog";
import { runUiAction, type UiAction } from "./uiActions";
import "./help-pages.css";

/*
 * ヘルプの中身。書くときの決まり:
 * - 項目は、機能の名前ではなく、やりたいことで分ける。
 * - 手順は1つにつき1つの動作で、4つくらいまで。ボタンの名前は B で囲み、画面と同じ字にする。
 * - 例外や細かい決まりは More に入れる。ボタンの説明に出ていることや、画面を見れば分かることは書かない。
 */

/** ボタンやタブの名前。 */
const B = ({ children }: { children: ReactNode }) => <b className="help-ui">{children}</b>;

/** 見出しと手順。 */
function How({ title, steps }: { title: string; steps: readonly ReactNode[] }) {
  return (
    <section>
      <h4>{title}</h4>
      <ol>
        {steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>
    </section>
  );
}

/** 開いたときだけ見える、細かい話。 */
function More({ title = "くわしく", items }: { title?: string; items: readonly ReactNode[] }) {
  return (
    <details>
      <summary>{title}</summary>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

/** ヘルプを閉じて、その画面を開くボタン。 */
function Go({ to, children }: { to: UiAction; children: ReactNode }) {
  return (
    <button
      type="button"
      className="help-go"
      onClick={(event) => {
        event.currentTarget.closest("dialog")?.close();
        runUiAction(to);
      }}
    >
      {children}
    </button>
  );
}

/** 画面のどこに何があるか。 */
function ScreenFigure({ compact }: { compact: boolean }) {
  return (
    <div className="help-screen">
      <p><b>上</b>{compact ? "☰（メニュー）、再生、テンポ" : "メニュー、再生、テンポ、長さ"}</p>
      <p className="help-screen-main"><b>まん中</b>ドラム、メロディ、ベースのマス目</p>
      <p><b>下</b>鍵盤、録音、ミキサー、音の加工</p>
    </div>
  );
}

/** 音符の置き方、伸ばし方、消し方。 */
function NotesFigure({ compact }: { compact: boolean }) {
  const cells = (length: number, faded = false) => (
    <span className="help-cells" aria-hidden="true">
      {[0, 1, 2, 3].map((cell) => <i key={cell} />)}
      <span style={{ width: `${length * 25}%` }} data-faded={faded || undefined} />
    </span>
  );
  return (
    <div className="help-notes">
      <p>{cells(1)}<b>置く</b>空いたマスを押す</p>
      <p>{cells(3)}<b>長くする</b>{compact ? "マスを長押しして右へ" : "押したまま右へ動かす"}</p>
      <p>{cells(1, true)}<b>消す</b>音符を押す</p>
    </div>
  );
}

/** ベンダーの、最初の割り当て。 */
function BenderFigure() {
  return (
    <div className="help-bender" role="img" aria-label="上へ動かすと高い音、下へ動かすと低い音、左でこもった音、右で明るい音">
      <span>↑ 高い</span>
      <span>← こもる</span>
      <span>明るい →</span>
      <span>↓ 低い</span>
    </div>
  );
}

/** compactは、メニューを☰にまとめるせまい画面。 */
export function helpPages(compact: boolean): readonly DialogPage[] {
  const menu = (name: string) => (compact ? <><B>☰</B> の「{name}」</> : <>上の <B>{name}</B></>);
  return [
    {
      id: "start",
      title: "はじめに",
      content: (
        <>
          <p>マス目に音を並べると、くり返し流れる曲になります。</p>
          <How
            title="まず鳴らしてみる"
            steps={[
              <><B>再生</B> を押すと、見本の曲が流れます。</>,
              <>空いたマスを押すと、音が増えます。</>,
              <>気に入らなければ、{compact ? <B>↶</B> : <B>元に戻す</B>} で戻せます。</>,
            ]}
          />
          <How
            title="お手本を入れる"
            steps={[
              <>{compact ? <>{menu("編集")}から </> : ""}<B>お手本から選ぶ</B> を押します。</>,
              <>リズム、コード（和音の流れ）、ベースから、好きなものを押します。</>,
            ]}
          />
          <h4>画面の見方</h4>
          <ScreenFigure compact={compact} />
          <p><Go to="tour">はじめての案内をもう一度見る</Go></p>
        </>
      ),
    },
    {
      id: "notes",
      title: "音を並べる",
      content: (
        <>
          <p>横が時間、縦が音の種類や高さです。</p>
          <h4>メロディとベース</h4>
          <NotesFigure compact={compact} />
          <p><B>メロディ</B> と <B>ベース</B> で、置く列を切り替えます。ベースは低い音の列で、メロディと同時に鳴ります。</p>
          <h4>ドラム</h4>
          <p>マスを押すと音が入り、もう一度押すと消えます。</p>
          <More
            items={[
              <>もっと低い音や高い音は、<B>音域</B> の ▼▲ で出します。</>,
              <>{menu("表示")}の <B>ドレミだけ表示</B> で、黒鍵の段を隠せます。</>,
              <>薄く見える音符は、もう一方の列の音です。</>,
              ...(compact ? [<>マス目を横に動かすときは、上の目盛りを指でなぞります。</>] : []),
            ]}
          />
        </>
      ),
    },
    {
      id: "arrange",
      title: "1曲に仕上げる",
      content: (
        <>
          <How
            title="長くする、速さを変える"
            steps={[
              <>{compact ? <><B>☰</B> の <B>長さと全体の音量</B></> : <B>長さ</B>} で、2・4・8小節から選びます。</>,
              <><B>テンポ</B> で、曲の速さを変えます。</>,
            ]}
          />
          <How
            title="Aメロとサビをつなげる"
            steps={[
              <>{compact ? <>{menu("編集")}から </> : ""}<B>パターンを増やす</B> を押し、別のフレーズを作ります。</>,
              <><B>並び</B> に、鳴らしたい順で足します。</>,
              <><B>並びを通しで再生</B> を選んで、再生します。</>,
            ]}
          />
          <More
            items={[
              <>短くすると、はみ出した音は消えます。<B>元に戻す</B> で戻せます。</>,
              <>パターンは8つまで作れます。</>,
              <>テンポ、音量、音色は、全部のパターンで同じです。</>,
              <>弾いた音の記録と声の録音は、<B>このパターンをくり返す</B> のときだけできます。</>,
            ]}
          />
        </>
      ),
    },
    {
      id: "play",
      title: "鍵盤で弾く",
      content: (
        <>
          <p>下の <B>鍵盤</B> タブを使います。画面の鍵を押すと鳴ります。</p>
          <How
            title="弾いた音をマス目に入れる"
            steps={[
              <><B>弾いた音を記録</B> を押すと、曲が流れます。</>,
              <>曲に合わせて弾きます。音は、選んでいる列（メロディかベース）に入ります。</>,
              <>もう一度押すと終わります。</>,
            ]}
          />
          <How
            title="パソコンのキーで弾く"
            steps={[
              <><B>キーボードで弾く</B> を押します。</>,
              <>鍵盤に出ている文字のキーで弾きます。</>,
              <>Escキーで終わります。</>,
            ]}
          />
          <p>
            同じ音は、いくつものキーに置けます。「パッドの並び（4度）」を選ぶと、右へ半音ずつ、上の段は半音5つ分高くなります。
          </p>
          <p><Go to="keymap">キー配置を変える</Go></p>
          <More
            items={[
              <>
                低い音や高い音は、鍵盤の右上の ◀▶ で見える範囲を動かして出します。
                {!compact && <>鍵盤の上の横スワイプや、Shiftを押しながらのホイールでも動きます。キーで弾く高さは <B>高さ</B> の ▼▲ で変えます。</>}
              </>,
              <>MIDIキーボード（パソコンにつなぐ鍵盤）は、つないでから{menu("接続")}の <B>MIDIキーボードを使う</B> を押します。</>,
              <>
                WindowsでShiftを何度も押すと、「固定キー機能」などの確認が出ることがあります。
                キー配置で音の上げ下げを別のキーに移すと、出なくなります。
              </>,
              <>
                F1〜F12にも音を置けます。Macではfnキーを押しながら押します（F11は届かないことがあります）。
                WindowsではF11やF12で全画面表示や開発者ツールが開くことがあります。
              </>,
            ]}
          />
        </>
      ),
    },
    {
      id: "bender",
      title: "弾きながら音を変える",
      content: (
        <>
          <p>ベンダーは、トラックパッドやマウスの動きで、弾いている音を変える機能です。</p>
          <How
            title="使い方"
            steps={[
              <>下の <B>鍵盤</B> タブで <B>ベンダー</B> を押します。カーソルが止まります。</>,
              <>音を鳴らしながら、上下左右に動かします。</>,
              <>左クリックで元の音に戻ります。</>,
              <>右クリックかEscキーで終わります。</>,
            ]}
          />
          <h4>はじめの割り当て</h4>
          <BenderFigure />
          <p>となりの <B>設定</B> で、ビブラート（音の揺れ）、音量、響きにも変えられます。</p>
          <More
            items={[
              <>指を離しても、変えた音はそのまま残ります。</>,
              <>変わるのは自分で弾いた音だけです。記録した音符には残りません。</>,
              <>ななめに動いてしまうときは、設定の「縦か横の片方ずつ動かす」を選びます。</>,
              <>マウスのない機器では使えません。</>,
            ]}
          />
        </>
      ),
    },
    {
      id: "voice",
      title: "声を録音する",
      content: (
        <>
          <p>曲を聞きながら、1周分の声や楽器を録れます。イヤホンを使うと、曲の音が混ざりません。</p>
          <How
            title="録り方"
            steps={[
              <>下の <B>録音</B> タブで <B>録音する</B> を押します。</>,
              <>マイクを使ってよいか聞かれたら、許可します。</>,
              <>4つ数えたあとに、録音が始まります。1周すると止まります。</>,
            ]}
          />
          <More
            items={[
              <>録った声は、このブラウザの外へは送りません。</>,
              <>あとからテンポを変えても、録音の速さは変わりません。</>,
            ]}
          />
        </>
      ),
    },
    {
      id: "sound",
      title: "音の感じを変える",
      content: (
        <>
          <How
            title="手軽に変える"
            steps={[
              <>下の <B>音の加工</B> タブを開きます。</>,
              <><B>おまかせ</B> から選ぶと、曲全体の感じが変わります。</>,
            ]}
          />
          <h4>もっと細かく</h4>
          <dl>
            <dt>音色</dt>
            <dd>ドラムやメロディの楽器の種類です。マス目の上で選びます。</dd>
            <dt>音の加工</dt>
            <dd>明るさ、低音、迫力、広がりを、楽器ごとに変えます。</dd>
            <dt>ミキサー</dt>
            <dd>音の左右の位置、響き、やまびこを、楽器ごとに変えます。</dd>
          </dl>
          <More
            items={[
              <>ミキサーの <B>ミュート</B> はその音を消し、<B>ソロ</B> はその音だけを鳴らします。</>,
              <><B>響きの場所</B> は、ミキサーの「響き」を上げた音に効きます。</>,
              <>ミュートや加工は、書き出すWAVにも同じように入ります。</>,
            ]}
          />
        </>
      ),
    },
    {
      id: "phone",
      title: "スマホで弾く（ベータ）",
      content: (
        <>
          <p>スマホが、鍵盤とドラムのパッドになります。</p>
          <How
            title="つなぎ方"
            steps={[
              <>PCとスマホを、同じWi-Fiにつなぎます。</>,
              <>PCのChromeかEdgeで、{menu("接続")}の <B>スマホで弾く（ベータ）</B> を押します。</>,
              <>出たQRコードを、スマホのカメラで読みます。</>,
            ]}
          />
          <p>鍵盤の向きと、音を出す場所（PC、スマホ、両方）は、スマホの画面で選べます。</p>
        </>
      ),
    },
    {
      id: "ai",
      title: "AIとつなぐ",
      content: (
        <>
          <p>PCで動いているAIに、曲作りを手伝ってもらえます。</p>
          <How
            title="つなぎ方"
            steps={[
              <>{menu("接続")}の <B>AIとつなぐ</B> を押します。</>,
              <>出た文をコピーして、AIに送ります。</>,
              <>AIが合言葉をコピーしてくれます。貼り付けて <B>つなぐ</B> を押します。</>,
            ]}
          />
          <p>AIが変えた所も、<B>元に戻す</B> で1つずつ戻せます。</p>
        </>
      ),
    },
    {
      id: "files",
      title: "保存と書き出し",
      content: (
        <>
          <p>曲は、このブラウザの中に自動で保存されます。別のブラウザやPCには移りません。</p>
          <h4>{compact ? <>☰ の「ファイル」でできること</> : <>「ファイル」メニューでできること</>}</h4>
          <dl>
            <dt>曲の一覧</dt>
            <dd>別の曲に切り替えたり、名前を変えたりします。</dd>
            <dt>WAVで書き出す</dt>
            <dd>ほかのアプリでも聞ける、音のファイルを作ります。</dd>
            <dt>曲をファイルに書き出す</dt>
            <dd>控えを残したり、別のPCへ移したりするためのファイルを作ります。声の録音も入ります。</dd>
            <dt>ファイルから読み込む</dt>
            <dd>書き出した曲を、新しい曲として足します。</dd>
          </dl>
          <p className="help-note">ブラウザでサイトのデータを消すと、曲も消えます。大事な曲は、ファイルに書き出してください。</p>
          <More
            items={[
              <>WAVには、パターンを2周分入れます。並びが2つ以上あるときは、曲全体が入ります（10分まで）。</>,
              <>曲を切り替えたり、ページを開き直したりすると、それより前の操作は元に戻せません。</>,
              <>削除した曲は戻せません。</>,
            ]}
          />
        </>
      ),
    },
    {
      id: "keys",
      title: "ショートカットキー",
      content: (
        <>
          <p>再生や「元に戻す」は、キーでもできます。キーの一覧と変更は、設定の画面にあります。</p>
          <p><Go to="shortcuts">ショートカットキーの設定を開く</Go></p>
        </>
      ),
    },
  ];
}

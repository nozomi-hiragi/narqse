import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useUiAction, type UiAction } from "./uiActions";
import "./help.css";
import "./pages.css";

export interface DialogPage {
  id: string;
  title: string;
  /** この名前で呼ばれたら、この項目を開く。 */
  action?: UiAction;
  content: ReactNode;
}

/** 左に項目の一覧、右に選んだ項目の中身を出す画面。せまい画面では、一覧を上の選択欄にする。 */
export function PagesDialog({ id, title, action, pages, wide = false, onCancel, onClose }: {
  /** 部品のidの頭に付ける名前。 */
  id: string;
  title: string;
  /** この名前で呼ばれたら開く。前に見ていた項目から始める。 */
  action: UiAction;
  pages: readonly DialogPage[];
  /** キーボードの絵など、幅の要る項目がある画面。 */
  wide?: boolean;
  /** Escで閉じようとしたとき。閉じないときは、falseを返す。 */
  onCancel?(): boolean;
  /** 閉じたときと、項目を替えたとき。 */
  onClose?(): void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(pages[0]!.id);
  /** 閉じている間は中身を置かず、キーを受け取らないようにする。 */
  const [opened, setOpened] = useState(false);
  const page = pages.find((each) => each.id === current) ?? pages[0]!;

  const open = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setOpened(true);
  };
  useUiAction(action, open);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [page.id]);

  const select = (next: string) => {
    if (next === page.id) return;
    onClose?.();
    setCurrent(next);
  };

  return (
    <dialog
      ref={dialogRef}
      className={wide ? "help pages pages-wide" : "help pages"}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        if (onCancel?.() === false) event.preventDefault();
      }}
      onClose={() => {
        setOpened(false);
        onClose?.();
      }}
    >
      {pages.map((each) => each.action && (
        <PageAction
          key={each.id}
          action={each.action}
          run={() => {
            select(each.id);
            open();
          }}
        />
      ))}
      <div className="help-head">
        <h2 id={`${id}-title`}>{title}</h2>
        <button type="button" onClick={() => dialogRef.current?.close()}>閉じる</button>
      </div>
      <select className="pages-select" aria-label={`${title}の項目`} value={page.id} onChange={(event) => select(event.target.value)}>
        {pages.map((each) => (
          <option key={each.id} value={each.id}>{each.title}</option>
        ))}
      </select>
      <div className="pages-main">
        <nav className="pages-nav" aria-label={`${title}の項目`}>
          {pages.map((each) => (
            <button key={each.id} type="button" aria-current={each.id === page.id ? "page" : undefined} onClick={() => select(each.id)}>
              {each.title}
            </button>
          ))}
        </nav>
        {/* キーボードだけでもスクロールできるように、Tabで止まれるようにする */}
        <div ref={bodyRef} className="help-body pages-body" tabIndex={0} role="region" aria-labelledby={`${id}-page-title`}>
          <h3 id={`${id}-page-title`}>{page.title}</h3>
          {/* 項目を替えたら、折りたたみの開き具合を持ち越さない */}
          {opened && <Fragment key={page.id}>{page.content}</Fragment>}
        </div>
      </div>
    </dialog>
  );
}

/** 項目ごとの名前を登録する。項目の数だけ要るので、部品に分ける。 */
function PageAction({ action, run }: { action: UiAction; run(): void }) {
  useUiAction(action, run);
  return null;
}

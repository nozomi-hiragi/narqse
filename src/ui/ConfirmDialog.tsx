import { useEffect, useRef, type ReactNode } from "react";
import { blurOnMouse } from "./blur";
import "./small-dialog.css";

/** 小さい画面を重ねて出す。外側を押すか、中から close を呼ぶと閉じる。 */
export function SmallDialog({ title, onClose, children }: {
  title: string;
  onClose(): void;
  children(close: () => void): ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      className="small-dialog"
      aria-labelledby="small-dialog-title"
      onClose={onClose}
      // 中身が全体を覆うので、dialog自身が押されるのは外側だけ
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div>
        <h2 id="small-dialog-title">{title}</h2>
        {children(close)}
      </div>
    </dialog>
  );
}

/** 中身のあるものを消す前に、1回だけ聞く。 */
export function ConfirmDialog({ title, onClose, onYes, children }: {
  title: string;
  onClose(): void;
  onYes(): void;
  children: ReactNode;
}) {
  return (
    <SmallDialog title={title} onClose={onClose}>
      {(close) => (
        <>
          <p>{children}</p>
          <button type="button" onClick={(event) => { blurOnMouse(event); close(); }}>やめる</button>
          <button type="button" className="danger" onClick={() => { onYes(); close(); }}>削除</button>
        </>
      )}
    </SmallDialog>
  );
}

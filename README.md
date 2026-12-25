# Narqse（ならせ）

初心者でも使いやすい、ブラウザで動くDAWの試作です。サーバーは使わず、曲は開いたブラウザの中に保存します。

公開版: https://nozomi-hiragi.github.io/narqse/

ドラムとメロディをマス目に打ち込み、ループ再生できます。曲の長さ（2、4、8小節）とメロディの音色を選べます。メロディはC3〜C6の半音（黒鍵も）が使えます。「キーボードで弾く」モードをオンにすると、A〜Zと数字の36キーで弾けます。画面の鍵盤、パソコンのキー、MIDIキーボードで弾いて記録したり、マイクで声を1周分録ったりもできます。テンポと音量の調整、元に戻す／やり直す、自動保存、WAVの書き出しに対応しています。お手本のリズムとコード、ミキサー（ミュート、ソロ、左右、響き、やまびこ）、複数の曲の保存、曲のファイルへの書き出しと読み込みもあります。PC内のAIエージェントから操作することもできます（画面の「AIとつなぐ」）。

## 動かし方

```sh
npm install
npm run dev
```

## 確認コマンド

- `npm run typecheck`: 型の確認
- `npm test`: テスト（vitest）
- `npm run build`: 型の確認のあとに本番用ビルド
- `npm run preview`: ビルドした結果の確認

## フォルダの役割

- `src/core/`: 曲の型、履歴、共通の命令。Reactにも、DOMにも、Web Audioにも依存しません。
- `src/audio/`: Web Audioでの再生と音色の合成。
- `src/presets/`: お手本のリズムとコード進行。
- `src/live/`: 鍵盤とMIDIの入力、弾いた音をマス目に合わせる計算。
- `src/recording/`: マイク録音。カウント、曲に合わせた切り出し。
- `src/storage/`: 複数の曲の自動保存（localStorage）、曲のファイルと、録った音の保存（IndexedDB）。
- `src/ui/`: Reactの部品とCSS。
- `docs/connect.md`: AIエージェントに渡す接続の手順書のもと。`scripts/connect-doc.ts` が命令の一覧と仕様を差し込み、`qizu/connect.md` として公開します。
- `src/main.tsx`: 上の部品を組み立てて画面に出す場所。
- `qizu/`: 外のプログラムとつなぐための汎用プロトコル。`src/` は参照しません。詳しくは `qizu/README.md`。

## 公開

`main` に入ると、GitHub Actionsがテストとビルドをして、GitHub Pagesに公開します。

## 決まり

**曲を変える操作は、画面からも必ず共通の命令（`src/core/commands.ts`）を通します。** UIが履歴（history）を直接書き換えてはいけません。命令の一覧は、画面と将来の外部接続の両方で同じものを使います。

# CLAUDE.md

単位スロット（killslot）。ハッカソン用の静的 Web アプリ。詳細は README.md。

## 守ること

- フレームワーク・ビルドツールは入れない。`index.html` をダブルクリックで開いても動くこと（普通の `<script>` で読み込む）
- `index.html` の script 読み込み順：config → sound → reel → effects → view → mock-view → lottery → game → input → main
- 担当を分ける：A（抽選・入力・状態管理・結果データ）は `js/lottery.js` `js/game.js` `js/input.js` `js/mock-view.js`、B（見た目・音）は `js/view.js` `js/reel.js` `js/effects.js` `js/sound.js` `css/style.css`。A の作業で B のファイルは変更しない
- view の 5 関数（`startSpin()` / `stopReel(index, symbol)` / `showReach()` / `showResult(result)` / `reset()`）の名前と引数は変えない。変えるときは A・B で相談する
- 確率・キー・待ち時間などの数値は `js/config.js` だけで変える
- 絵柄は文字列 `'7'` と `'BAR'`、結果は `'777'`（単位取得）と `'77BAR'`（落単）

## 確認方法

- 構文：`node --check js/*.js`（1 ファイルずつ）
- 動作：`index.html?mock` を開き、コンソールで進行を確認する
- 作業は `main` 向けの PR で入れる。force push・履歴の書き換えはしない

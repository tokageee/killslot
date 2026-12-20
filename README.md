# 単位スロット（killslot）

レバーを引いて **777 が揃えば単位取得、77BAR が揃えば落単** になるスロットマシン。ハッカソン（テーマ「見世物」）用。

**▶ 遊ぶ：https://tokageee.github.io/killslot/**

## 動かし方

ビルドは不要です。

- いちばん簡単：`index.html` をブラウザにドラッグする
- ローカルサーバーで開く場合：`python3 -m http.server 8000` を実行して http://localhost:8000 を開く

### 操作

| キー | 動作 |
| --- | --- |
| スペース | レバーを引く（結果画面からもう一度回す） |
| 1 / 2 / 3 | 左・中・右のリールを止める（押さなくても一定時間で自動停止） |
| R | 強制リセット（待機画面に戻す） |
| P / F | デモモード：P で次の1回を 777 固定、F で 77BAR 固定（使うと自動で通常に戻る。使う前にもう一度押すか R で解除） |

物理レバーとボタンは USB エンコーダー基板で同じキーに割り当てます。

### 開発用の切り替え

| URL | 用途 |
| --- | --- |
| `index.html?mock` | 画面を使わない仮の view で動かす。結果は開発者ツールのコンソールに出る（A 向け） |
| `index.html?debug` | view の 5 つの関数を直接呼べるボタンを右下に出す（B 向け） |

## ファイル構成と担当

| ファイル | 担当 | 役割 |
| --- | --- | --- |
| `js/config.js` | 共通 | 確率（weights 45:55）、キー、自動停止と結果表示の待ち時間 |
| `js/input.js` | A | キー入力をゲームの操作に変える |
| `js/lottery.js` | A | レバーの瞬間に 777 か 77BAR を抽選し、止める絵柄を返す |
| `js/game.js` | A | 待機・回転中・リーチ・結果の状態管理。view の関数を呼ぶ |
| `js/view.js` | B | A と B のつなぎ目（下の 5 つの関数） |
| `js/reel.js` | B | リールの回転と停止のアニメーション |
| `js/effects.js` | B | リーチ演出、単位取得・落単の画面 |
| `js/sound.js` | B | 効果音と BGM |
| `js/mock-view.js` | A | console.log だけの仮の view |
| `js/main.js` | 共通 | 組み立て |
| `assets/images/`, `assets/sounds/` | B | 絵柄と音の素材 |

AとBで触るファイルを分けているので、同時に作業しても衝突しにくくなっています。

## A と B のつなぎ目（view の 5 つの関数）

A（`game.js`）が呼び、B（`view.js` から先）が中身を作ります。名前と引数を変えるときは必ず 2 人で相談してください。

```javascript
view.startSpin()              // 3本とも回転を始める（回転音も鳴らす）
view.stopReel(index, symbol)  // index番目（0〜2）のリールをsymbolで止める
view.showReach()              // 2つ目まで7が揃ったらリーチ演出
view.showResult(result)       // resultは '777'（単位取得）か '77BAR'（落単）
view.reset()                  // 待機画面に戻す
```

絵柄は文字列 `'7'` と `'BAR'` で表します。

## 公開（GitHub Pages）

`main` に入ると `.github/workflows/pages.yml` が自動で GitHub Pages に公開します。初回だけ、リポジトリの Settings → Pages → Build and deployment の Source を「GitHub Actions」にしてください。

## 進め方

- 作業は自分のブランチで行い、PR で `main` に入れる
- 企画書：単位スロット 企画書（Claude Doc）

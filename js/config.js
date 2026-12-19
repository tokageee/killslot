// 全員が触ってよい設定。確率やキーの割り当てはここだけで変える。
window.Killslot = window.Killslot || {};

Killslot.config = {
  // モード別の抽選の重み（比率）。一発勝負は 777 / 77BAR（表示は「落単」）の二択のみ。
  weights: {
    oneshot: {
      '777': 45,
      '77BAR': 55,
    },
    play: {
      '777': 4,
      '77BAR': 6,
      BOOK3: 12,
      ATTEND3: 20,
      RETEST3: 13,
      MISS: 45,
    },
  },

  defaultMode: 'oneshot', // 'oneshot'（一発勝負）| 'play'（遊戯）

  // 遊戯モードの設定（メダル・ART・天井）
  play: {
    startMedals: 100,   // 最初のメダル枚数
    bet: 3,             // 1回のレバーで引く枚数（RETEST3 の次回はリプレイで引かない）
    refillMedals: 100,  // メダルが bet 未満のときの補充枚数
    payouts: { '777': 30, BOOK3: 9, ATTEND3: 6 }, // 配当枚数（77BAR・MISS・RETEST3 はなし）
    artGames: 10,       // 777 で得る ART のゲーム数（ART 中の 777 は同じだけ延長）
    sevenBoost: 2,      // ART 中・RETEST3 の次回は 777 の重みをこの倍率にする（重なっても1回分）
    ceiling: 50,        // 777 なしでこのゲーム数目になったら 777 確定
  },

  // 待ち時間（ミリ秒）
  autoStopMs: [4000, 5000, 6000], // 回転開始から、押されなかった左・中・右リールが自動で止まるまで
  resultDelayMs: 1500,            // 3本目が止まってから結果を出すまで（この間レバーは無視）

  // キーの割り当て（物理ボタンも USB エンコーダーで同じキーに割り当てる）
  keys: {
    lever: ' ',            // スペース
    stop: ['1', '2', '3'], // 左・中・右のリール
    reset: ['r', 'R'],     // 強制リセット
    demo777: ['p', 'P'],   // デモモード：777 固定
    demo77BAR: ['f', 'F'], // デモモード：77BAR 固定
  },
};

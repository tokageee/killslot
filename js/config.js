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

  // 遊戯モードの設定（メダル・カバネリ型の状態遷移：通常 → 追試ボーナス → 単位ST）
  play: {
    startMedals: 100,   // 最初のメダル枚数
    bet: 3,             // 1回のレバーで引く枚数（RETEST3 の次回はリプレイで引かない）
    refillMedals: 100,  // メダルが bet 未満のときの補充枚数
    payouts: { '777': 30, BOOK3: 9, ATTEND3: 6 }, // 配当枚数（77BAR・MISS・RETEST3 はなし）
    sevenBoost: 2,      // RETEST3 の次回（リプレイ回）は 777 の重みをこの倍率にする

    // 通常：15G で1周期、最大6周期。学期レベル（隠れ）で周期到達時のボーナス当選率が変わる
    normal: {
      cycleGames: 15,
      maxCycles: 6,      // 6周期目の終わりはボーナス当選確定（ST濃厚）
      levelMax: 7,
      levelUp: { BOOK3: 0.3, ATTEND3: 0.2, RETEST3: 0.5 }, // 小役でのレベルアップ確率
      levelDownOn77BAR: 1,                                 // 通常時に77BAR（落単）でレベルを下げる量
      bonusRate: [0.05, 0.10, 0.18, 0.30, 0.45, 0.65, 0.85], // 学期レベル1〜7の周期到達時ボーナス当選率
    },

    // 追試ボーナス：15G。単位ポイントを貯め、終了時にST成功抽選
    bonus: {
      games: 15,
      points: { '777': 100, BOOK3: 100, ATTEND3: 50, RETEST3: 150, MISS: 10, '77BAR': 0 },
      // 終了時のポイント別ST成功率（上から順に判定。どれにも当たらなければ 0）
      stRate: [
        { min: 1000, rate: 0.9 },
        { min: 700, rate: 0.2 },
        { min: 400, rate: 0.05 },
      ],
      stCertainRate: 0.9, // ST濃厚フラグ付き（6周期天井・通常777）のときの成功率
    },

    // 単位ST：合計15G。残り kakuseiGames G 以下は覚醒、それより前は共闘
    st: {
      games: 15,
      kakuseiGames: 3,
      bonusPayout: 30,                                  // ST中ボーナス当選の配当（777は通常配当をこれとして扱う）
      bonusRate: { BOOK3: 0.10, ATTEND3: 0.05, RETEST3: 0.20 }, // 777 は確定、77BAR・MISS は当選なし
    },
  },

  // 待ち時間（ミリ秒）
  autoStopMs: [4000, 5000, 6000], // 回転開始から、押されなかった左・中・右リールが自動で止まるまで
  // 3本目が止まってから結果を出すまで（この間レバーは無視）。
  // small は遊戯モードの BOOK3 / ATTEND3 / RETEST3 / MISS だけ。777 / 77BAR と一発勝負は default。
  resultDelayMs: { default: 1500, small: 250 },

  // キーの割り当て（物理ボタンも USB エンコーダーで同じキーに割り当てる）
  keys: {
    lever: ' ',            // スペース
    stop: ['1', '2', '3'], // 左・中・右のリール
    reset: ['r', 'R'],     // 強制リセット
    demo777: ['p', 'P'],   // デモモード：777 固定
    demo77BAR: ['f', 'F'], // デモモード：77BAR 固定
  },
};

// 全員が触ってよい設定。確率やキーの割り当てはここだけで変える。
window.Killslot = window.Killslot || {};

Killslot.config = {
  // モード別の抽選の重み（比率）。一発勝負は 777 / 77BAR（表示は「落単」）の二択のみ。
  weights: {
    oneshot: {
      '777': 45,
      '77BAR': 55,
    },
  },

  defaultMode: 'oneshot', // 'oneshot'（一発勝負）| 'play'（遊戯）

  // 遊戯モードの設定（フルスペック。名称・演出はオリジナル）
  // 状態：通常 → 補講チャンス(CZ) → 追試ボーナス／単位取得エピソードボーナス → 単位ST → 払い出し決定パート
  //       → 校舎回想 → 再履修の焔 → 優等生ST／特待生ST／裏・特待生ST → 卒業エピソードボーナス
  play: {
    investYen: 10000,   // 1回の投資額（円）。開始時に1回分を投入し、持ち玉が bet 未満になるたびに自動で追加投資
    yenPerMedal: 20,    // 持ち玉1枚の換算額（円）。回収額 recoverYen の計算に使う
    investMedals: 500,  // 1回の投資で増える持ち玉（500枚＝10,000円）
    bet: 3,             // 1回のレバーで引く枚数（RETEST3 の次回はリプレイで引かない）
    payouts: { '777': 30, BOOK3: 9, ATTEND3: 6, ALLSTAR: 30, BELL: 13 }, // 小役の配当枚数（デモの777含む。77BAR・MISS・RETEST3・COMPOSITE はなし）

    // 小役（チャンス目）の成立確率。残りは MISS。77BAR・777 は自然には出ない（デモ P/F 用）
    roles: {
      normal: { BOOK3: 1 / 38.9, ATTEND3: 1 / 38.9, RETEST3: 1 / 77.7, COMPOSITE: 1 / 182, ALLSTAR: 1 / 7281, BELL: 1 / 40 }, // 通常・CZ・ボーナス・回想など
      st: { BOOK3: 0.4 / 9.9, ATTEND3: 0.4 / 9.9, RETEST3: 0.2 / 9.9, COMPOSITE: 1 / 182, ALLSTAR: 1 / 7281 },   // ST中：BOOK3+ATTEND3+RETEST3 で約1/9.9。ベルは st.bellRate（ST種別ごと）
      flame: { BOOK3: 0.4 / 3, ATTEND3: 0.4 / 3, RETEST3: 0.2 / 3, COMPOSITE: 1 / 182, ALLSTAR: 1 / 7281, BELL: 1 / 40 },     // 再履修の焔：BOOK3+ATTEND3+RETEST3 で1/3
    },

    // ベル（BELL）：押し順ナビ。当選時に停止順を抽選し、正しければ払い出し、違えば0枚（こぼし）
    bell: {
      followRate: 1, // simulateSpin（校正用）でナビに従う率。校正は全員が従う前提
    },

    // 複合目（COMPOSITE：表示「全科目チャンス」）・オールスター目（ALLSTAR：表示「全単位取得」）の効果
    chanceRoles: {
      composite: {
        czPoint: 1,        // BOOK3・ATTEND3 のCZポイントを両方この分だけ加算（CZ突入抽選も行う）
        cyclePoint: 2,     // 通常時の周期pt
        bonusPoint: 300,   // 追試ボーナス中の加算pt
        memoryPoint: 50,   // 校舎回想中の加算pt
        stRateMult: 2,     // ST中のボーナス抽選率（通常チャンス目に対する倍率）
        freezeRate: 0.9,   // 再履修の焔中のフリーズ率
      },
      allstar: {
        stUpgradeRate: 0.5, // 単位ST・優等生ST中：特待生ST以上へ格上げする確率（特待生ST中は裏への格上げ）
        flameUraMult: 2,    // 再履修の焔中（フリーズ確定）の裏・特待生の抽選率の倍率
      },
    },

    // 設定差（添字は 設定1〜6）
    settings: {
      cycleCorr: [-5, -2, 0, 4, 7, 10],                 // 周期抽選・CZ突入への加算（%pt）
      bonusStRate: [0.16, 0.15, 0.16, 0.15, 0.175, 0.18], // 追試ボーナス終了時のST期待度
      uraRate: [0.062, 0.062, 0.066, 0.109, 0.25, 0.332], // 特待生系の振り分けで「裏・特待生」になる確率
    },
    settingKey: 'killslot:setting:v1', // sessionStorage のキー（同じタブのリロード中は設定を維持）

    // 通常：RETEST3 で周期ポイントが貯まり、規定ptに達すると周期抽選
    cycle: {
      successRate: [38, 38, 22, 38, 60, 100], // 1〜6周期の周期抽選成功率（%）。最終周期は100
      pointGain: [[1, 88], [2, 10], [3, 2]],  // RETEST3 で増えるpt（pt, 重み）
      gameReach: [150, 300], // 1周期目・2周期目は、この G 数を回したら規定ptに届かなくても周期到達（3周期目以降はpt到達のみ）
      pointMax: [[2, 20], [4, 20], [6, 20], [8, 20], [10, 10], [12, 5], [14, 5]], // 規定pt（pt, 重み）
    },
    ceiling: { games: 996, cycles: 6, shortGames: 596, shortCycles: 4, stCertain: false }, // 通常時の天井と、ST終了後の短縮。stCertain：天井の初当りをST濃厚にするか

    // CZ（補講チャンス）：BOOK3 / ATTEND3 を各 threshold 回で突入。両方到達で教授面談
    cz: {
      threshold: 7,
      entryRate: 0.85,      // 到達時の突入抽選の基礎値（これに設定補正を加算）
      games: 3,             // CZ の長さ（= ライフ）
      rates: { report: 0.36, practice: 0.46, professor: 0.78 }, // 成功率（全設定共通）
    },

    // 演出用ヒント（表示専用。抽選・配当・状態遷移には影響しない）
    hint: {
      levels: [0.4, 0.7, 1.0], // 進捗率がこれ未満なら 0 / 1 / 2、以上（または到達間近）なら 3
      sakuraMaxPoint: 4,       // ST終了時、次の周期の規定ptがこれ以下なら nextHint = 'sakura'
    },

    // 初当りの振り分け（追試ボーナス : 単位取得エピソードボーナス = 1:1）
    hit: { bonus: 0.5, episode: 0.5 },

    // 追試ボーナス：20G
    bonus: {
      games: 20,
      points: { '777': 100, BOOK3: 100, ATTEND3: 50, RETEST3: 150, MISS: 10, '77BAR': 0 }, // 1Gごとの加算pt
      bigPt: { rate: 0.001, pt: 10000 }, // 1Gごとに稀に大量加算
      minPoint: 10,        // 1Gごとの最低保証pt（どの役でも毎G必ず増える）
      stCertainPt: 10000, // これ以上でST濃厚
      uraCertainPt: 20000, // これ以上で裏・特待生ST濃厚
    },

    // 単位取得エピソードボーナス：150枚払い出し。終了後の行き先（重み）
    episode: {
      payout: 150,
      games: 10,
      next: [['st', 80], ['memory', 15], ['special', 5]],
    },

    // 卒業エピソードボーナス：累計払い出しが threshold 到達後の次回ボーナス
    graduation: {
      paidThreshold: 30000, // 累計条件による卒業は廃止（未使用）。卒業エピソードは debugSetState('bonusGraduation') からのみ
      payout: 150,
      games: 10,
      tiers: [['honor', 60], ['special', 40]], // 終了後は優等生ST以上（裏は裏振り分けで別途抽選）
    },

    // ST（単位ST・優等生・特待生・裏・特待生）：各25G
    st: {
      games: 25,
      kakuseiGames: 3,    // 単位STの残りがこの G 以下で「覚醒」表示
      // 継続率の目標（25G内に1回以上当選）。実際の抽選は下の chanceWin / baseRate / 覚醒 / ホールド / アイコンの組み合わせで、
      // この値になるよう校正済み（baseRate は共闘パート＝残り4G以上の毎G。非チャンス目のゲームだけに掛かる）
      continueRate: { normal: 0.76, honor: 0.83, special: 0.89, ura: 0.96 },
      baseRate: { normal: 0.01189, honor: 0.01818, special: 0.02378, ura: 0.04422 },
      chanceWin: { normal: 0.06, honor: 0.08, special: 0.1, ura: 0.15 }, // チャンス目（BOOK3/ATTEND3/RETEST3/COMPOSITE）での即当選率。外れるとホールド前兆へ
      // 覚醒（残り kakuseiGames G 以下）：ボーナス抽選率を上げる（共闘側の baseRate はその分だけ低く校正してある）
      // ST中のベル出現率（押し順ナビで揃えて純増する。ST中は ST の種別ごとに高い）。純増の目標は 単位 約2.8／優等生 約4／特待生 約5／裏 約6 枚/G
      bellRate: { normal: 0.384, honor: 0.477, special: 0.555, ura: 0.63 },
      kakusei: { baseMult: 4, chanceMult: 1.5 },
      hold: { games: 3 },  // ホールド前兆：ST中にチャンス目（当選せず）で入る。残りGは減らない。前兆中にチャンス目でボーナス確定
      // 対応アイコン（本=BOOK3・出=ATTEND3・再=RETEST3）：点灯中は対応チャンス目の chanceWin が winMult 倍
      // ST突入時に抽選。単位STは各 rate、優等生は各 rate（全部消灯なら1個点灯）、特待生・裏は全点灯
      icons: { winMult: 2.5, rate: { normal: 0.2, honor: 0.4 } },
      episodeRate: 0.1,    // ST中の当選のうち、払い出し決定パートではなくエピソードボーナス（消化後は校舎回想70G）になる率
      flashRate: 0.7,      // ボーナス確定ゲームで先バレ（flash）を立てる率
      shakeRate: 0.5,      // チャンス目以外のボーナス確定ゲームで揺れ（shake）を立てる率
      payoutGames: 4,     // 払い出し決定パートの長さ
      payoutValues: [[100, 60], [110, 20], [120, 12], [130, 5], [140, 3]], // 払い出し枚数（枚, 重み）。4Gで割るので毎G25枚以上・最低合計100枚
      promote: { rate: 0.5, values: [[1000, 70], [2000, 25], [3000, 5]] }, // 最大枚数のとき昇格
      afterUra: 'honor',  // 裏・特待生ST終了後に入るST
    },

    // 校舎回想：70G。100ptごとに最大4段階
    memory: {
      games: 70,
      stagePoints: 100,
      maxStage: 4,
      points: { '777': 50, BOOK3: 30, ATTEND3: 30, RETEST3: 50, MISS: 3, '77BAR': 3 }, // 1Gごとの加算pt
      flameExtra: [0, 1, 2, 4, 4], // 到達段階ごとの焔の上乗せG（段階0〜4）
      uraMultiplier: 2,            // 4段階で裏振り分け2倍
    },

    // 再履修の焔：基礎3G+上乗せ。チャンス目成立時の freezeRate でフリーズ（= 成功）
    flame: { baseGames: 3, freezeRate: 0.25, freezeEpisode: { games: 25, payout: 225 } }, // フリーズ後のエピソード：25G・総払い出し225枚（投入3枚/Gを引いて純増6.0枚/G）。payoutScale は掛けない
  },

  // 校正用（#35 ではこの2係数だけを調整する。添字は 設定1〜6）
  calibration: {
    // 周期抽選にだけ掛ける（CZ突入・CZ成功率には掛けない。天井の100%も変えない）。通常時のボーナス初当りを公開値に合わせた値
    bonusRateScale: [0.133, 0.282, 0.342, 0.744, 0.867, 0.943],
    // すべての払い出し枚数に掛ける（端数は繰り越し）。補給メダルを除いた機械割を公開値に合わせた値
    payoutScale: [0.95, 0.91, 0.98, 0.88, 0.72, 0.68],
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

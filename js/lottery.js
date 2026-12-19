// 【担当 A】レバーを引いた瞬間に結果を決め、止める絵柄を返す。
// 確率は config.js の weights だけで変える。
window.Killslot = window.Killslot || {};

Killslot.lottery = {
  // 結果ごとの止める絵柄（左・中・右）。内部文字列 'BAR' / '77BAR' は表示が「落単」でも変えない
  symbolsByResult: {
    '777': ['7', '7', '7'],
    '77BAR': ['7', '7', 'BAR'],
    BOOK3: ['BOOK', 'BOOK', 'BOOK'],
    ATTEND3: ['ATTEND', 'ATTEND', 'ATTEND'],
    RETEST3: ['RETEST', 'RETEST', 'RETEST'],
    COMPOSITE: ['BOOK', 'RETEST', 'ATTEND'], // 複合目（表示「全科目チャンス」）
    ALLSTAR: ['RETEST', '7', '7'], // オールスター目（表示「全単位取得」）
    BELL: ['BELL', 'BELL', 'BELL'], // ベル（表示「鐘」。押し順ナビ）
    MISS: ['BOOK', 'ATTEND', 'RETEST'],
  },

  symbolsFor(result) {
    return this.symbolsByResult[result].slice();
  },

  // 戻り値の例：{ result: '777', symbols: ['7', '7', '7'] }
  draw(weights = Killslot.config.weights.oneshot, random = Math.random) {
    const entries = Object.entries(weights);
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = random() * total;
    let result = entries[entries.length - 1][0];
    for (const [name, w] of entries) {
      if (r < w) { result = name; break; }
      r -= w;
    }
    return { result, symbols: this.symbolsFor(result) };
  },
};

// 【担当 A】レバーを引いた瞬間に結果を決め、止める絵柄を返す。
// 確率は config.js の weights だけで変える。
window.Killslot = window.Killslot || {};

Killslot.lottery = {
  // 戻り値の例：{ result: '777', symbols: ['7', '7', '7'] }
  draw(weights = Killslot.config.weights, random = Math.random) {
    const entries = Object.entries(weights);
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = random() * total;
    let result = entries[entries.length - 1][0];
    for (const [name, w] of entries) {
      if (r < w) { result = name; break; }
      r -= w;
    }
    const symbols = result === '777' ? ['7', '7', '7'] : ['7', '7', 'BAR'];
    return { result, symbols };
  },
};

// 【担当 A】キー入力をゲームの操作に変える。
// 物理レバーとボタンも USB エンコーダーで同じキーとして届く。
window.Killslot = window.Killslot || {};

Killslot.bindInput = function bindInput(game, keys = Killslot.config.keys) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return; // 押しっぱなしの連続入力は無視
    if (e.key === keys.lever) {
      e.preventDefault();
      game.pullLever();
      return;
    }
    if (keys.reset.includes(e.key)) { game.reset(); return; }
    if (keys.demo777.includes(e.key)) { game.setForced('777'); return; }
    if (keys.demo77BAR.includes(e.key)) { game.setForced('77BAR'); return; }
    const index = keys.stop.indexOf(e.key);
    if (index !== -1) game.pressStop(index);
  });
};

// 組み立て。URL パラメータで開発用の切り替えができる。
//   ?mock  … 画面を使わない仮の view で動かす（A 向け、結果はコンソールに出る）
//   ?debug … view の関数を直接呼べるボタンを表示する（B 向け）
(function () {
  const params = new URLSearchParams(location.search);
  const view = params.has('mock') ? Killslot.createMockView() : Killslot.createView();
  const game = Killslot.createGame(view);
  Killslot.bindInput(game);

  if (params.has('debug')) {
    const panel = document.getElementById('debug');
    panel.hidden = false;
    panel.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-call]');
      if (!btn) return;
      const args = btn.dataset.args ? JSON.parse(btn.dataset.args) : [];
      view[btn.dataset.call](...args);
    });
  }

  // コンソールから触れるようにしておく
  Killslot.game = game;
  Killslot.view = view;
})();

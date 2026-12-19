// 【担当 A】待機 → 回転中 → リーチ → 結果 の状態を管理し、view の関数を呼ぶ。
// 今は最小の仮実装。ステップ 2 で連打対策や演出の待ち時間を足す。
window.Killslot = window.Killslot || {};

Killslot.createGame = function createGame(view) {
  let state = 'idle'; // 'idle' | 'spinning' | 'result'
  let draw = null;
  let stopped = [false, false, false];

  function stoppedCount() {
    return stopped.filter(Boolean).length;
  }

  return {
    get state() { return state; },

    pullLever() {
      if (state === 'spinning') return; // 回転中のレバーは無視
      if (state === 'result') view.reset();
      draw = Killslot.lottery.draw();
      stopped = [false, false, false];
      state = 'spinning';
      view.startSpin();
    },

    pressStop(index) {
      if (state !== 'spinning' || stopped[index]) return;
      stopped[index] = true;
      view.stopReel(index, draw.symbols[index]);

      // 2 本止まった時点で、止まった 2 本がどちらも 7 ならリーチ
      if (stoppedCount() === 2) {
        const bothSeven = stopped.every((s, i) => !s || draw.symbols[i] === '7');
        if (bothSeven) view.showReach();
      }

      if (stoppedCount() === 3) {
        state = 'result';
        view.showResult(draw.result);
      }
    },
  };
};

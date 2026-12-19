// 【担当 A】待機 → 回転中 → リーチ → 結果 の状態を管理し、view の関数を呼ぶ。
// 自動停止・結果表示の待ち時間・強制リセット・デモモード（結果の固定）を持つ。
window.Killslot = window.Killslot || {};

Killslot.createGame = function createGame(view, config = Killslot.config) {
  let state = 'idle'; // 'idle' | 'spinning' | 'result'（結果表示の待ち中も 'spinning' 扱いでレバー無視）
  let draw = null;
  let stopped = [false, false, false];
  let timers = [];
  let forced = null; // デモモード：null | '777' | '77BAR'

  function stoppedCount() {
    return stopped.filter(Boolean).length;
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  function makeDraw() {
    // デモモードは1回限り：使ったらその場で解除して通常抽選に戻す
    const f = forced;
    forced = null;
    if (f === '777') return { result: '777', symbols: ['7', '7', '7'], demo: true };
    if (f === '77BAR') return { result: '77BAR', symbols: ['7', '7', 'BAR'], demo: true };
    return Killslot.lottery.draw(config.weights);
  }

  const game = {
    get state() { return state; },
    get forced() { return forced; },

    pullLever() {
      if (state === 'spinning') return; // 回転中・結果待ちのレバーは無視
      if (state === 'result') view.reset();
      draw = makeDraw();
      stopped = [false, false, false];
      state = 'spinning';
      view.startSpin();
      // 押されなかったリールは一定時間で自動停止
      config.autoStopMs.forEach((ms, i) => {
        timers.push(setTimeout(() => game.pressStop(i), ms));
      });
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
        clearTimers();
        const result = draw.result;
        const demo = !!draw.demo;
        // 結果表示までの待ち（この間 state は 'spinning' のままレバーを受け付けない）
        timers.push(setTimeout(() => {
          state = 'result';
          // 結果確定の記録（失敗してもゲームは止めない）
          try { Killslot.stats && Killslot.stats.record(result, { demo }); } catch (e) { /* 無視 */ }
          view.showResult(result);
        }, config.resultDelayMs));
      }
    },

    // 強制リセット：どの状態からでも待機画面に戻す（デモモードも解除）
    reset() {
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      state = 'idle';
      view.reset();
    },

    // デモモード：次の1回の抽選だけ固定する。使う前に同じ結果をもう一度指定すると解除
    setForced(result) {
      forced = forced === result ? null : result;
      console.log('[game] demo mode:', forced || 'off');
    },
  };
  return game;
};

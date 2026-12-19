// 【担当 A】待機 → 回転中 → リーチ → 結果 の状態を管理し、view の関数を呼ぶ。
// 自動停止・結果表示の待ち時間・強制リセット・デモモード（結果の固定）に加え、
// モード（一発勝負 'oneshot' / 遊戯 'play'）と、遊戯のメダル・ART・天井を持つ。
window.Killslot = window.Killslot || {};

Killslot.createGame = function createGame(view, config = Killslot.config) {
  const pc = config.play;
  const MODES = ['oneshot', 'play'];

  let state = 'idle'; // 'idle' | 'spinning' | 'result'（結果表示の待ち中も 'spinning' 扱いでレバー無視）
  let mode = MODES.includes(config.defaultMode) ? config.defaultMode : 'oneshot';
  let draw = null;
  let stopped = [false, false, false];
  let timers = [];
  let forced = null; // デモモード：null | '777' | '77BAR'

  // 遊戯モードの状態（R リセットでは消えない。resetPlay() で初期化）
  let medals, games, artLeft, gamesSince777, retestBonus, refills;

  function stoppedCount() {
    return stopped.filter(Boolean).length;
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  function showHud() {
    if (typeof view.showHud === 'function') view.showHud(game.getHud());
  }

  // 一発勝負は config の二択をそのまま使う。遊戯は ART・RETEST3 の次回で 777 の重みを増やす。
  function makeDraw(boost) {
    const f = forced;
    forced = null;
    const lottery = Killslot.lottery;
    if (f) return { result: f, symbols: lottery.symbolsFor(f), demo: true };
    if (mode === 'play' && gamesSince777 >= pc.ceiling) {
      return { result: '777', symbols: lottery.symbolsFor('777'), ceiling: true };
    }
    const weights = Object.assign({}, config.weights[mode]);
    if (mode === 'play' && boost) weights['777'] *= pc.sevenBoost;
    return lottery.draw(weights);
  }

  const game = {
    get state() { return state; },
    get mode() { return mode; },
    get forced() { return forced; },

    // 回転中は無視。切替時は待機に戻す（メダル等は消さない）
    setMode(next) {
      if (!MODES.includes(next) || state === 'spinning') return false;
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      mode = next;
      state = 'idle';
      view.reset();
      showHud();
      return true;
    },

    // 遊戯モードの状態を初期化する（キー割当なし。コンソール等から呼ぶ）
    resetPlay() {
      medals = pc.startMedals;
      games = 0;
      artLeft = 0;
      gamesSince777 = 0;
      retestBonus = false;
      refills = 0;
      showHud();
    },

    getHud() {
      return {
        mode,
        medals,
        games,
        artLeft,
        ceilingLeft: Math.max(0, pc.ceiling - gamesSince777),
        retestBonus,
        refills,
      };
    },

    pullLever() {
      if (state === 'spinning') return; // 回転中・結果待ちのレバーは無視
      if (state === 'result') view.reset();
      let boost = false;
      if (mode === 'play') {
        // RETEST3 の次回はリプレイ（メダルを引かない）。デモ回では消費しない
        const replay = retestBonus && !forced;
        if (!replay) {
          if (medals < pc.bet) { medals += pc.refillMedals; refills++; }
          medals -= pc.bet;
        }
        boost = artLeft > 0 || retestBonus; // 重なっても pc.sevenBoost 倍まで
        if (replay) retestBonus = false;
        if (artLeft > 0) artLeft--;
        games++;
        gamesSince777++;
      }
      draw = makeDraw(boost);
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

      // 最初に止まった 2 本がどちらも 7 ならリーチ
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
          if (mode === 'play') {
            medals += pc.payouts[result] || 0;
            if (result === '777') { artLeft += pc.artGames; gamesSince777 = 0; }
            if (result === 'RETEST3') retestBonus = true;
          }
          // 結果確定の記録（失敗してもゲームは止めない）
          try { Killslot.stats && Killslot.stats.record(result, { demo, mode }); } catch (e) { /* 無視 */ }
          view.showResult(result);
          showHud();
        }, config.resultDelayMs));
      }
    },

    // 強制リセット：どの状態からでも待機画面に戻す（デモモードと再試験チャンスの権利も解除）。
    // メダル・ゲーム数・ART・天井カウンタは消さない
    reset() {
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      retestBonus = false;
      state = 'idle';
      view.reset();
      showHud();
    },

    // デモモード：次の1回の抽選だけ固定する（両モード共通）。使う前に同じ結果をもう一度指定すると解除
    setForced(result) {
      forced = forced === result ? null : result;
      console.log('[game] demo mode:', forced || 'off');
    },
  };

  game.resetPlay();
  return game;
};

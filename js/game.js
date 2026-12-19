// 【担当 A】待機 → 回転中 → リーチ → 結果 の状態を管理し、view の関数を呼ぶ。
// 自動停止・結果表示の待ち時間・強制リセット・デモモード（結果の固定）に加え、
// モード（一発勝負 'oneshot' / 遊戯 'play'）と、遊戯のメダル・カバネリ型の状態遷移を持つ。
//   遊戯の状態：'normal'（通常）→ 'bonus'（追試ボーナス）→ 'st'（単位ST）→ 通常へ
window.Killslot = window.Killslot || {};

Killslot.createGame = function createGame(view, config = Killslot.config) {
  const pc = config.play;
  const MODES = ['oneshot', 'play'];

  let flow = 'idle'; // 進行：'idle' | 'spinning' | 'result'（結果表示の待ち中も 'spinning' 扱いでレバー無視）
  let mode = MODES.includes(config.defaultMode) ? config.defaultMode : 'oneshot';
  let draw = null;
  let stopped = [false, false, false];
  let timers = [];
  let forced = null; // デモモード：null | '777' | '77BAR'

  // 遊戯モードの状態（R リセットでは消えない。resetPlay() で初期化）
  let medals, games, refills, retestBonus;
  let phase;     // 'normal' | 'bonus' | 'st'
  let cycle;     // 現在の周期数（1〜maxCycles）
  let cycleGame; // 現在周期で消化したゲーム数
  let level;     // 学期レベル（隠れ）
  let points;    // 追試ボーナス中の単位ポイント
  let lastPoints; // 直近の追試ボーナス終了時の最終ポイント（points を0へ戻す前の値）
  let bonusLeft; // 追試ボーナス残りゲーム数
  let stLeft;    // 単位ST残りゲーム数
  let stCertain; // ST濃厚フラグ（6周期天井・通常時777）
  let event;     // 結果確定時に設定し、次のレバー操作で null に戻す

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

  function chance(p) {
    return Math.random() < p;
  }

  // 一発勝負は config の二択をそのまま使う。遊戯は RETEST3 の次回（リプレイ回）に 777 の重みを増やす。
  function makeDraw(boost) {
    const f = forced;
    forced = null;
    const lottery = Killslot.lottery;
    if (f) return { result: f, symbols: lottery.symbolsFor(f), demo: true };
    const weights = Object.assign({}, config.weights[mode]);
    if (mode === 'play' && boost) weights['777'] *= pc.sevenBoost;
    return lottery.draw(weights);
  }

  // ---- 遊戯の状態遷移（結果確定時に呼ぶ） ----

  function resetCycle() {
    cycle = 1;
    cycleGame = 0;
    level = 1;
    points = 0;
  }

  function startBonus(certain) {
    phase = 'bonus';
    bonusLeft = pc.bonus.games;
    points = 0;
    lastPoints = 0;
    stCertain = certain;
    event = 'bonusStart';
  }

  function settleNormal(result) {
    const n = pc.normal;
    if (result === '77BAR') {
      level = Math.max(1, level - n.levelDownOn77BAR);
    } else if (n.levelUp[result] && level < n.levelMax && chance(n.levelUp[result])) {
      level++;
    }
    // 777 は周期抽選を待たず、ST濃厚の追試ボーナスへ
    if (result === '777') { startBonus(true); return; }

    cycleGame++;
    if (cycleGame < n.cycleGames) return;
    // 周期到達：最終周期は当選確定（ST濃厚）、それ以外は学期レベルで抽選
    if (cycle >= n.maxCycles) { startBonus(true); return; }
    if (chance(n.bonusRate[level - 1])) { startBonus(false); return; }
    cycle++;
    cycleGame = 0;
    event = 'cycleMiss';
  }

  function settleBonus(result) {
    const b = pc.bonus;
    points += b.points[result] || 0;
    bonusLeft--;
    if (bonusLeft > 0) return;
    // 15G 終了：ST成功抽選
    let rate = 0;
    if (stCertain) {
      rate = b.stCertainRate;
    } else {
      const hit = b.stRate.find((r) => points >= r.min);
      rate = hit ? hit.rate : 0;
    }
    const success = chance(rate);
    lastPoints = points;
    resetCycle();
    stCertain = false;
    if (success) {
      phase = 'st';
      stLeft = pc.st.games;
      event = 'stStart';
    } else {
      phase = 'normal';
      event = 'bonusEnd';
    }
  }

  function settleSt(result) {
    const s = pc.st;
    const win = result === '777' || chance(s.bonusRate[result] || 0);
    if (win) {
      stLeft = s.games; // 残りをリセット（最終ゲームで当選しても継続）
      // 777 は通常配当 30 枚をボーナス配当として扱い、二重加算しない
      if (result !== '777') medals += s.bonusPayout;
      event = 'stBonus';
      return;
    }
    stLeft--;
    if (stLeft <= 0) {
      stLeft = 0;
      phase = 'normal';
      resetCycle();
      event = 'stEnd';
    }
  }

  function settlePlay(result) {
    medals += pc.payouts[result] || 0;
    if (result === 'RETEST3') retestBonus = true;
    if (phase === 'normal') settleNormal(result);
    else if (phase === 'bonus') settleBonus(result);
    else settleSt(result);
  }

  const game = {
    get state() { return flow; },
    get mode() { return mode; },
    get forced() { return forced; },

    // 回転中は無視。切替時は待機に戻す（遊戯の状態は保持）
    setMode(next) {
      if (!MODES.includes(next) || flow === 'spinning') return false;
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      mode = next;
      flow = 'idle';
      event = null; // 突入・終了カードの再表示を防ぐ
      view.reset();
      showHud();
      return true;
    },

    // 遊戯モード全体を初期化する（キー割当なし。コンソール等から呼ぶ）
    resetPlay() {
      medals = pc.startMedals;
      games = 0;
      refills = 0;
      retestBonus = false;
      phase = 'normal';
      resetCycle();
      bonusLeft = 0;
      stLeft = 0;
      stCertain = false;
      lastPoints = 0;
      event = null;
      showHud();
    },

    getHud() {
      return {
        mode,
        medals,
        games,
        retestBonus,
        refills,
        state: phase,
        cycleGame,
        cycle,
        level,
        points,
        lastPoints,
        bonusLeft,
        stLeft,
        stPhase: phase === 'st' ? (stLeft <= pc.st.kakuseiGames ? 'kakusei' : 'kyoto') : null,
        event,
      };
    },

    pullLever() {
      if (flow === 'spinning') return; // 回転中・結果待ちのレバーは無視
      if (flow === 'result') view.reset();
      event = null;
      let boost = false;
      if (mode === 'play') {
        // RETEST3 の次回はリプレイ（メダルを引かない）。デモ回では消費しない
        const replay = retestBonus && !forced;
        if (!replay) {
          if (medals < pc.bet) { medals += pc.refillMedals; refills++; }
          medals -= pc.bet;
        }
        boost = retestBonus;
        if (replay) retestBonus = false;
        games++;
      }
      draw = makeDraw(boost);
      stopped = [false, false, false];
      flow = 'spinning';
      view.startSpin();
      // 押されなかったリールは一定時間で自動停止
      config.autoStopMs.forEach((ms, i) => {
        timers.push(setTimeout(() => game.pressStop(i), ms));
      });
    },

    pressStop(index) {
      if (flow !== 'spinning' || stopped[index]) return;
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
        const small = mode === 'play' && result !== '777' && result !== '77BAR';
        const delay = small ? config.resultDelayMs.small : config.resultDelayMs.default;
        // 結果表示までの待ち（この間 flow は 'spinning' のままレバーを受け付けない）
        timers.push(setTimeout(() => {
          flow = 'result';
          // 配当・ポイント・抽選・状態遷移を済ませてから view に渡す
          if (mode === 'play') settlePlay(result);
          // 結果確定の記録（失敗してもゲームは止めない）
          try { Killslot.stats && Killslot.stats.record(result, { demo, mode }); } catch (e) { /* 無視 */ }
          view.showResult(result);
          showHud();
        }, delay));
      }
    },

    // 強制リセット：どの状態からでも待機画面に戻す。解除するのはデモ予約と再試験チャンスの権利だけで、
    // 遊戯の状態・周期・レベル・ポイント・メダル等は消さない
    reset() {
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      retestBonus = false;
      flow = 'idle';
      event = null; // 突入・終了カードの再表示を防ぐ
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

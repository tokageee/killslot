// 【担当 B】A が呼び、B が中身を作る 5 つの関数。
// この関数名と引数は 2 人の取り決めなので、変えるときは必ず相談する。
// 絵柄は文字列 '7' / 'BAR' / 'BOOK' / 'ATTEND' / 'RETEST'。
// 結果は '777'（単位取得）/ '77BAR'（落単）/ 'BOOK3' / 'ATTEND3' / 'RETEST3'（小役）/ 'MISS'（はずれ）。
// showHud(hud) は任意の受け口。モード選択（クリック／G キー）の表示もここで扱う。
window.Killslot = window.Killslot || {};

Killslot.createView = function createView() {
  const reels = Killslot.reels;
  const effects = Killslot.effects;
  const sound = Killslot.sound;

  // 結果ごとの音（未知の結果は落単と同じ扱い）
  const RESULT_SOUNDS = { '777': 'pass', BOOK3: 'book', ATTEND3: 'attend', RETEST3: 'retest', MISS: 'miss' };
  // レバーを引くと game.js は reset() の直後に startSpin() を呼ぶ。
  // その場合だけ再試験チャンスの札を次の回転へ引き継ぐ（R キーなどの reset 単独では消える）
  let carryRetest = false;

  /* ---------- モード表示と遊戯HUD ---------- */

  const SUBTITLES = {
    oneshot: '運命の期末試験',
    normal: '遊戯：周期を回せ',
    bonus: '追試ボーナス：単位ポイントを貯めろ',
    kyoto: '単位ST：共闘',
    kakusei: '単位ST：覚醒',
  };
  const STATE_NAMES = { normal: '通常', bonus: '追試ボーナス', kyoto: '単位ST・共闘', kakusei: '単位ST・覚醒' };
  const THEMES = ['normal', 'bonus', 'kyoto', 'kakusei'];
  const $ = (id) => document.getElementById(id);
  let shownMode = 'oneshot';
  let shownPlay = 'normal'; // 'normal' | 'bonus' | 'kyoto' | 'kakusei'
  let handledEvent = null;  // 同じ出来事で通知書を二重に出さないための目印
  let noticeTimer = null;
  let reaching = false;     // showReach の後、最後の1本だけ滑らせる
  let holdCount = false;    // reset と同じ処理内の showHud ではカウントダウンを出し直さない
  let demoTimers = [];      // ?debug の通し再生

  // 新しい項目が無い hud は通常として扱う
  function playStateOf(hud) {
    if (hud.state === 'bonus') return 'bonus';
    if (hud.state === 'st') return hud.stPhase === 'kakusei' ? 'kakusei' : 'kyoto';
    return 'normal';
  }

  function applyMode(mode) {
    shownMode = mode === 'play' ? 'play' : 'oneshot';
    document.body.classList.toggle('mode-play', shownMode === 'play');
    document.querySelectorAll('#modebar [data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === shownMode));
    });
    const key = shownMode === 'play' ? shownPlay : 'oneshot';
    THEMES.forEach((t) => document.body.classList.toggle(`play-${t}`, key === t));
    document.querySelector('.subtitle').textContent = SUBTITLES[key];
    $('hud').hidden = shownMode !== 'play';
  }

  // 値が無い項目は「―」（undefined は出さない）。level は隠し項目なので出さない
  function renderHud(hud) {
    const num = (v, unit = '') => (Number.isFinite(v) ? `${v}${unit}` : '―');
    const cycleGames = Killslot.config?.play?.normal?.cycleGames || 15;
    const inCycle = shownPlay === 'normal' && Number.isFinite(hud.cycle) && Number.isFinite(hud.cycleGame);
    const isSt = shownPlay === 'kyoto' || shownPlay === 'kakusei';
    let left = '―';
    if (shownPlay === 'bonus') left = num(hud.bonusLeft, 'G');
    if (isSt) left = num(hud.stLeft, 'G');
    $('hud-state').textContent = STATE_NAMES[shownPlay];
    $('hud-medals').textContent = num(hud.medals);
    $('hud-games').textContent = num(hud.games);
    $('hud-cycle').textContent = inCycle ? `${hud.cycle}周期目 ${hud.cycleGame}/${cycleGames}G` : '―';
    $('hud-points').textContent = shownPlay === 'bonus' ? num(hud.points, 'pt') : '―';
    $('hud-left').textContent = left;
  }

  // 状態の出来事は、games と event の組で1回だけ処理する
  function handleEvent(hud, from) {
    if (!hud || hud.mode !== 'play' || !hud.event) {
      handledEvent = null;
      return;
    }
    const key = `${hud.games}:${hud.event}`;
    if (key === handledEvent) return;
    handledEvent = key;
    const name = effects.event(hud.event, hud, from);
    if (name) sound.play(name);
  }

  // syncRetest: 再試験チャンスの札を hud.retestBonus に合わせるか。
  // 回転開始時は合わせない（チャンスの回は game 側が回す前に権利を消費するが、札は結果まで残す）
  function updateHud(hud, syncRetest) {
    if (!hud) return;
    shownPlay = playStateOf(hud);
    applyMode(hud.mode);
    if (shownMode === 'play') renderHud(hud);
    // ST残り3G以下（覚醒）は「3→2→1」を液晶に出す
    const counting = shownMode === 'play' && shownPlay === 'kakusei' && hud.stLeft >= 1 && hud.stLeft <= 3;
    if (!counting) effects.setCountdown(null);
    else if (!holdCount && effects.setCountdown(hud.stLeft) && syncRetest) sound.play('count');
    if (syncRetest && 'retestBonus' in hud) {
      effects.setRetest(shownMode === 'play' && !!hud.retestBonus);
    }
  }

  function readHud() {
    const game = Killslot.game;
    return game && typeof game.getHud === 'function' ? game.getHud() : null;
  }

  function notice(text) {
    clearTimeout(noticeTimer);
    $('mode-notice').textContent = text;
    noticeTimer = setTimeout(() => { $('mode-notice').textContent = ''; }, 2000);
  }

  function chooseMode(next) {
    const game = Killslot.game;
    $('modebar').classList.remove('is-choosing');
    if (!game || typeof game.setMode !== 'function') {
      // モード分けが未導入の game では一発勝負のまま
      applyMode('oneshot');
      if (next === 'play') notice('遊戯モードは準備中');
      return;
    }
    if (next === game.mode) return applyMode(game.mode);
    if (game.setMode(next) === false) {
      applyMode(game.mode);
      notice('回転中は切り替え不可');
      return;
    }
    applyMode(game.mode);
    updateHud(readHud(), true);
  }

  document.querySelectorAll('#modebar [data-mode]').forEach((b) => {
    // ボタンにフォーカスを残さない（スペースキーはレバー専用にする）
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { b.blur(); chooseMode(b.dataset.mode); });
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'g' || e.key === 'G') chooseMode(shownMode === 'play' ? 'oneshot' : 'play');
  });
  // main.js が Killslot.game を用意した直後に、実際のモードへ表示を合わせる
  queueMicrotask(() => {
    const game = Killslot.game;
    if (game && game.mode) applyMode(game.mode);
    updateHud(readHud(), true);
  });

  // ?debug の通し再生（data-demo ボタン）。[ミリ秒, 処理] の順に呼ぶ
  function clearDemo() {
    demoTimers.forEach(clearTimeout);
    demoTimers = [];
  }

  function demoHud(extra) {
    return Object.assign({ mode: 'play', medals: 100, games: Date.now(), retestBonus: false, state: 'st',
      cycleGame: 0, cycle: 1, points: 0, lastPoints: 0, bonusLeft: 0, stLeft: 6, stPhase: 'kyoto', event: null }, extra);
  }

  function reelDemo(view, last, result) {
    const steps = [
      [500, () => view.stopReel(0, '7')],
      [1100, () => { view.stopReel(1, '7'); view.showReach(); }],
      [2600, () => view.stopReel(2, last)],
    ];
    if (result) steps.push([4100, () => view.showResult(result)]);
    return steps;
  }

  const DEMOS = {
    slide: (view) => reelDemo(view, '7'),
    pass: (view) => reelDemo(view, '7', '777'),
    fail: (view) => reelDemo(view, 'BAR', '77BAR'),
    stBonus: (view) => [
      [0, () => view.showHud(demoHud())],
      [700, () => view.showHud(demoHud({ stLeft: 15, event: 'stBonus' }))],
    ],
    countdown: (view) => [3, 2, 1].map((n, i) =>
      [i * 1200, () => view.showHud(demoHud({ stLeft: n, stPhase: 'kakusei' }))]),
  };

  function runDemo(view, name) {
    view.reset();
    holdCount = false;
    if (['slide', 'pass', 'fail'].includes(name)) view.startSpin();
    demoTimers = DEMOS[name](view).map(([ms, fn]) => setTimeout(fn, ms));
  }

  const view = {
    // 任意の受け口：game がモード切替時と結果確定時に呼ぶ
    showHud(hud) {
      const from = parseInt($('hud-left').textContent, 10); // 更新前の残りゲーム数
      updateHud(hud, true);
      handleEvent(hud, from);
    },

    // 3 本とも回転を始める（回転音も鳴らす）
    startSpin() {
      reaching = false;
      holdCount = false;
      effects.clear();
      if (carryRetest) effects.setRetest(true);
      carryRetest = false;
      $('modebar').classList.remove('is-choosing');
      updateHud(readHud(), false); // メダル消費とゲーム数をすぐ反映する
      reels.startAll();
      sound.play('spin');
    },

    // index 番目（0〜2）のリールを symbol で止める
    stopReel(index, symbol) {
      const slid = reels.stop(index, symbol, reaching);
      reaching = false;
      sound.play(slid ? 'slide' : 'stop');
    },

    // 2 つ目まで 7 が揃ったらリーチ演出
    showReach() {
      reaching = true;
      effects.reach();
      sound.play('reach');
    },

    showResult(result) {
      effects.result(result);
      sound.play(RESULT_SOUNDS[result] || 'fail');
    },

    // 待機画面に戻す
    reset() {
      clearDemo();
      reaching = false;
      holdCount = true;
      queueMicrotask(() => { holdCount = false; });
      sound.stopAll();
      handledEvent = null;
      carryRetest = effects.isRetest();
      queueMicrotask(() => { carryRetest = false; }); // 同じ処理内の startSpin() だけが引き継げる
      effects.setRetest(false);
      effects.clear();
      reels.resetAll();
    },
  };

  document.querySelectorAll('#debug [data-demo]').forEach((b) => {
    b.addEventListener('click', () => runDemo(view, b.dataset.demo));
  });

  return view;
};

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

  const CEILING_NEAR = 10; // 天井まで残りこのゲーム数以下で強調する
  const SUBTITLES = { oneshot: '運命の期末試験', play: '遊戯：単位を稼げ' };
  const $ = (id) => document.getElementById(id);
  let shownMode = 'oneshot';
  let noticeTimer = null;

  function applyMode(mode) {
    shownMode = mode === 'play' ? 'play' : 'oneshot';
    document.body.classList.toggle('mode-play', shownMode === 'play');
    document.querySelectorAll('#modebar [data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === shownMode));
    });
    document.querySelector('.subtitle').textContent = SUBTITLES[shownMode];
    $('hud').hidden = shownMode !== 'play';
  }

  // syncRetest: 再試験チャンスの札を hud.retestBonus に合わせるか。
  // 回転開始時は合わせない（チャンスの回は game 側が回す前に権利を消費するが、札は結果まで残す）
  function updateHud(hud, syncRetest) {
    if (!hud) return;
    applyMode(hud.mode);
    if (shownMode === 'play') {
      $('hud-medals').textContent = hud.medals;
      $('hud-games').textContent = hud.games;
      $('hud-art').textContent = hud.artLeft > 0 ? `残り${hud.artLeft}G` : '―';
      $('hud-ceiling').textContent = `${hud.ceilingLeft}G`;
      $('hud').classList.toggle('is-art', hud.artLeft > 0);
      $('hud').classList.toggle('is-near', hud.ceilingLeft <= CEILING_NEAR);
    }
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

  return {
    // 任意の受け口：game がモード切替時と結果確定時に呼ぶ
    showHud(hud) {
      updateHud(hud, true);
    },

    // 3 本とも回転を始める（回転音も鳴らす）
    startSpin() {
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
      reels.stop(index, symbol);
      sound.play('stop');
    },

    // 2 つ目まで 7 が揃ったらリーチ演出
    showReach() {
      effects.reach();
      sound.play('reach');
    },

    showResult(result) {
      effects.result(result);
      sound.play(RESULT_SOUNDS[result] || 'fail');
    },

    // 待機画面に戻す
    reset() {
      sound.stopAll();
      carryRetest = effects.isRetest();
      queueMicrotask(() => { carryRetest = false; }); // 同じ処理内の startSpin() だけが引き継げる
      effects.setRetest(false);
      effects.clear();
      reels.resetAll();
    },
  };
};

// 【担当 B】A が呼び、B が中身を作る 5 つの関数。
// この関数名と引数は 2 人の取り決めなので、変えるときは必ず相談する。
// 絵柄は文字列 '7' / 'BAR' / 'BOOK' / 'ATTEND' / 'RETEST'。
// 結果は '777'（単位取得）/ '77BAR'（落単）/ 'BOOK3' / 'ATTEND3' / 'RETEST3'（小役）。
window.Killslot = window.Killslot || {};

Killslot.createView = function createView() {
  const reels = Killslot.reels;
  const effects = Killslot.effects;
  const sound = Killslot.sound;

  // 結果ごとの音（未知の結果は落単と同じ扱い）
  const RESULT_SOUNDS = { '777': 'pass', BOOK3: 'book', ATTEND3: 'attend', RETEST3: 'retest' };
  // レバーを引くと game.js は reset() の直後に startSpin() を呼ぶ。
  // その場合だけ再試験チャンスの札を次の回転へ引き継ぐ（R キーなどの reset 単独では消える）
  let carryRetest = false;

  return {
    // 3 本とも回転を始める（回転音も鳴らす）
    startSpin() {
      effects.clear();
      if (carryRetest) effects.setRetest(true);
      carryRetest = false;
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

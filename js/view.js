// 【担当 B】A が呼び、B が中身を作る 5 つの関数。
// この関数名と引数は 2 人の取り決めなので、変えるときは必ず相談する。
// 絵柄は文字列 '7' と 'BAR'、結果は '777'（単位取得）か '77BAR'（落単）。
window.Killslot = window.Killslot || {};

Killslot.createView = function createView() {
  const reels = Killslot.reels;
  const effects = Killslot.effects;
  const sound = Killslot.sound;

  return {
    // 3 本とも回転を始める（回転音も鳴らす）
    startSpin() {
      effects.clear();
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

    // result は '777' か '77BAR'
    showResult(result) {
      effects.result(result);
      sound.play(result === '777' ? 'pass' : 'fail');
    },

    // 待機画面に戻す
    reset() {
      sound.stopAll();
      effects.clear();
      reels.resetAll();
    },
  };
};

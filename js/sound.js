// 【担当 B】効果音と BGM。
// 今は仮実装：何も鳴らさずログだけ出す。assets/sounds/ に音を置いたらここで鳴らす。
window.Killslot = window.Killslot || {};

Killslot.sound = (function () {
  // 名前 → ファイルの対応（ファイル名は 2 人で最初に決める）
  const FILES = {
    spin: 'assets/sounds/spin.mp3',
    stop: 'assets/sounds/stop.mp3',
    reach: 'assets/sounds/reach.mp3',
    pass: 'assets/sounds/pass.mp3',
    fail: 'assets/sounds/fail.mp3',
  };

  return {
    play(name) {
      console.debug('[sound]', name, FILES[name]);
    },
  };
})();

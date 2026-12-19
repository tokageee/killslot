// 【担当 B】3 本のリールを回し、指定された絵柄で止める。
// 今は仮実装：回転中は絵柄を高速で切り替え、止めると指定の絵柄を出すだけ。
window.Killslot = window.Killslot || {};

Killslot.reels = (function () {
  const SYMBOLS = ['7', 'BAR'];
  const timers = [null, null, null];

  function el(index) {
    return document.querySelector(`.reel[data-index="${index}"] .symbol`);
  }

  function start(index) {
    clearInterval(timers[index]);
    let i = 0;
    timers[index] = setInterval(() => {
      el(index).textContent = SYMBOLS[i++ % SYMBOLS.length];
    }, 60);
  }

  return {
    startAll() {
      for (let i = 0; i < 3; i++) start(i);
    },
    stop(index, symbol) {
      clearInterval(timers[index]);
      timers[index] = null;
      el(index).textContent = symbol;
    },
    resetAll() {
      for (let i = 0; i < 3; i++) {
        clearInterval(timers[i]);
        timers[i] = null;
      }
      el(0).textContent = '7';
      el(1).textContent = '7';
      el(2).textContent = '?';
    },
  };
})();

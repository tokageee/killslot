// 【担当 B】3 本のリールを回し、指定された絵柄で止める。
// 各リールは縦に流れる帯（.strip）。中央（data-pos="0"）の絵柄が当たりライン上の絵柄。
// 止めるときは、指定の絵柄を先に中央へ置いてから帯を滑り込ませるので、
// アニメーションの有無や途中キャンセルに関係なく、表示される絵柄は指定と一致する。
// タイマーは使わない（動きはすべて Web Animations。作り直す前に必ず cancel する）。
window.Killslot = window.Killslot || {};

Killslot.reels = (function () {
  // 帯に並ぶ順番（この 1 周を繰り返す）
  const SYMBOLS = ['7', 'BOOK', 'BAR', 'ATTEND', 'RETEST'];
  // リール面に描く文字（ここに無い絵柄は文字列をそのまま出す）
  const GLYPHS = { BAR: '落単', BOOK: '本', ATTEND: '出', RETEST: '再' };
  const IDLE = ['7', '7', '?'];

  const CELL = 46;           // 1 コマの高さ（リール窓に対する %）。style.css の .strip .symbol と合わせる
  const STAGGER_MS = 90;     // 回り始めの時間差
  const CELL_MS = 75;        // 回転中に 1 コマ流れる時間
  const STOP_MS = 500;       // 止める指示から落ち着くまで
  const STOP_CELLS = 6;      // 止まる前に流れるコマ数
  // リーチ後の最後の1本だけの滑り。SLIDE_LAND（中央に来る時点）は sound.js の SLIDE_LAND_S と合わせる。
  // 全体は config の resultDelayMs（1500ms）より短くして、結果の通知書とぶつからないようにする
  const SLIDE_MS = 1100;
  const SLIDE_LAND = 1000;
  const FIRST_CELL = -1;     // 中央より上に用意するコマ
  // 中央より下に用意するコマ。回転用は 1 周ぶん、停止用は滑り込みぶん
  const SPIN_LAST = SYMBOLS.length + 1;
  const STOP_LAST = STOP_CELLS + 1;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function reelEl(index) {
    return document.querySelector(`.reel[data-index="${index}"]`);
  }

  // 中央が center になるように帯を作り直す。古いアニメーションもここで片付ける
  function render(index, center, lastCell) {
    const reel = reelEl(index);
    reel.querySelectorAll('.strip').forEach((s) => s.getAnimations().forEach((a) => a.cancel()));

    const strip = document.createElement('div');
    strip.className = 'strip';
    const base = Math.max(SYMBOLS.indexOf(center), 0);
    for (let pos = FIRST_CELL; pos <= lastCell; pos++) {
      const cell = document.createElement('span');
      cell.className = 'symbol';
      cell.dataset.pos = pos;
      const n = SYMBOLS.length;
      const symbol = pos === 0 ? center : SYMBOLS[(base + pos + n) % n];
      cell.dataset.symbol = symbol;
      cell.textContent = GLYPHS[symbol] || symbol;
      cell.style.top = `${(100 - CELL) / 2 + pos * CELL}%`;
      strip.appendChild(cell);
    }
    reel.replaceChildren(strip);
    reel.classList.remove('is-spinning', 'is-stopped', 'is-sliding');
    return strip;
  }

  // 帯を cells コマぶん上にずらす（0 で指定の絵柄が中央）
  function shift(cells) {
    return `translateY(${-cells * CELL}%)`;
  }

  function start(index) {
    const strip = render(index, SYMBOLS[index % SYMBOLS.length], SPIN_LAST);
    reelEl(index).classList.add('is-spinning');
    // ちょうど 1 周ぶん下へ流すのを繰り返すので、継ぎ目で絵柄が跳ねない
    const duration = CELL_MS * SYMBOLS.length;
    strip.animate(
      [{ transform: shift(SYMBOLS.length) }, { transform: shift(0) }],
      {
        duration: reducedMotion.matches ? duration * 4 : duration,
        delay: index * STAGGER_MS,
        iterations: Infinity,
      }
    );
  }

  // slide: リーチ後の最後の1本。滑ったら true を返す（音の出し分け用）
  function stop(index, symbol, slide) {
    const strip = render(index, symbol, STOP_LAST);
    reelEl(index).classList.add('is-stopped');
    if (reducedMotion.matches) return false;

    const blur = (n) => `blur(calc(var(--u) * ${n}))`;
    if (slide) {
      reelEl(index).classList.add('is-sliding');
      strip.animate(
        [
          { transform: shift(STOP_CELLS), filter: blur(0.35), easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
          { transform: shift(1.45), filter: blur(0.08), offset: 0.3, easing: 'linear' },      // ゆっくり滑る
          { transform: shift(0.45), filter: blur(0), offset: 0.78, easing: 'cubic-bezier(0.6, 0, 1, 1)' }, // 吸い込まれる
          { transform: shift(0), filter: blur(0), offset: SLIDE_LAND / SLIDE_MS },
          { transform: shift(-0.07), filter: blur(0), offset: 0.95 },
          { transform: shift(0), filter: blur(0) },
        ],
        { duration: SLIDE_MS }
      );
      return true;
    }
    strip.animate(
      [
        { transform: shift(STOP_CELLS), filter: blur(0.35), easing: 'cubic-bezier(0.2, 0.5, 0.4, 1)' },
        { transform: shift(-0.16), filter: blur(0), offset: 0.74, easing: 'ease-in-out' }, // 行き過ぎて
        { transform: shift(0.06), filter: blur(0), offset: 0.88, easing: 'ease-in-out' }, // 跳ね返り
        { transform: shift(0), filter: blur(0) },
      ],
      { duration: STOP_MS }
    );
    return false;
  }

  function resetAll() {
    IDLE.forEach((symbol, i) => render(i, symbol, STOP_LAST));
  }

  resetAll();

  return {
    startAll() {
      for (let i = 0; i < 3; i++) start(i);
    },
    stop,
    resetAll,
  };
})();

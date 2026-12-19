// 【担当 B】3 本のリールを回し、指定された絵柄で止める。
// 各リールは縦に流れる帯（.strip）。中央（data-pos="0"）の絵柄が当たりライン上の絵柄。
// 止めるときは、指定の絵柄を先に中央へ置いてから帯を滑り込ませるので、
// アニメーションの有無や途中キャンセルに関係なく、表示される絵柄は指定と一致する。
// タイマーは使わない（動きはすべて Web Animations。作り直す前に必ず cancel する）。
window.Killslot = window.Killslot || {};

Killslot.reels = (function () {
  // 帯に並ぶ順番（この 1 周を繰り返す）。
  // 7 と落単（BAR）は隣同士にする：リーチの滑りで、両方が同時に見える位置まで同じ動きにするため
  const SYMBOLS = ['7', 'BAR', 'BOOK', 'ATTEND', 'RETEST', 'BELL'];
  // リール面に描く文字（ここに無い絵柄は文字列をそのまま出す）
  const GLYPHS = { BAR: '落単', BOOK: '本', ATTEND: '出', RETEST: '再', BELL: '鐘' };
  const IDLE = ['7', '7', '?'];

  const CELL = 46;           // 1 コマの高さ（リール窓に対する %）。style.css の .strip .symbol と合わせる
  const STAGGER_MS = 90;     // 回り始めの時間差
  const CELL_MS = 75;        // 回転中に 1 コマ流れる時間
  const STOP_MS = 500;       // 止める指示から落ち着くまで
  const STOP_CELLS = 6;      // 止まる前に流れるコマ数
  // リーチ後の最後の1本だけの滑り。SLIDE_LAND（中央に来る時点）は sound.js の SLIDE_LAND_S と合わせる。
  // 全体は config の resultDelayMs（1500ms）より短くして、結果の通知書とぶつからないようにする
  const SLIDE_MS = 1380;
  const SLIDE_LAND = 1250;
  const FIRST_CELL = -2;     // 中央より上に用意するコマ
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

  // リーチの滑り。位置 s は「7 が中央」を 0 とするコマ数（落単が中央なら 1）。
  // 777 でも 77落単でも、7 と落単の中間（s = 0.5 前後）までは帯も動きも完全に同じで、
  // 最後の半コマだけ、進んで 7 か、戻って落単に決まる
  function slideFrames(symbol, blur) {
    const seven = SYMBOLS.indexOf('7') - SYMBOLS.indexOf(symbol); // この帯で 7 がある位置
    const at = (s, b, ms, easing) => ({
      transform: shift(seven + s), filter: blur(b), offset: ms / SLIDE_MS, easing: easing || 'linear',
    });
    const landed = (cells, ms) => ({ transform: shift(cells), filter: blur(0), offset: ms / SLIDE_MS });
    const overshoot = -Math.sign(seven + 0.5) * 0.06; // 最後に動いた向きへ少しだけ行き過ぎる
    return [
      at(STOP_CELLS, 0.35, 0, 'cubic-bezier(0.2, 0.6, 0.4, 1)'),
      at(2.2, 0.22, 250),
      at(1.2, 0.2, 600, 'cubic-bezier(0.3, 0.5, 0.5, 1)'), // 落単が中央をかすめ、7 が上から入る
      at(0.54, 0.2, 1050),                                 // 最後の1コマはじわじわ
      at(0.46, 0.2, 1150, 'cubic-bezier(0.7, 0, 1, 1)'),   // 中間で粘ってから一気に決まる
      landed(0, SLIDE_LAND),
      landed(overshoot, 1310),
      landed(0, SLIDE_MS),
    ];
  }

  // slide: リーチ後の最後の1本。滑ったら true を返す（音の出し分け用）
  function stop(index, symbol, slide) {
    const strip = render(index, symbol, STOP_LAST);
    reelEl(index).classList.add('is-stopped');
    if (reducedMotion.matches) return false;

    const blur = (n) => `blur(calc(var(--u) * ${n}))`;
    if (slide && (symbol === '7' || symbol === 'BAR')) {
      reelEl(index).classList.add('is-sliding');
      strip.animate(slideFrames(symbol, blur), { duration: SLIDE_MS });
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

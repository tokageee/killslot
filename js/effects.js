// 【担当 B】リーチ演出と、単位取得・落単の結果画面（成績通知書）。
// 通知書と紙吹雪はここで作って、clear() でまとめて片付ける。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail', 'is-book', 'is-attend', 'is-retest', 'is-miss'];
  const CARD_DELAY_MS = 450; // 3 本目の着地を見せてから通知書を出す（ゲームの進行は待たせない）
  const CONFETTI_COUNT = 90;
  const CONFETTI_COLORS = ['#ffd24a', '#fff1a8', '#f4c430', '#ff4b3e', '#ffffff'];

  const RESULTS = {
    '777': {
      state: 'is-pass',
      message: '単位取得！ 評価S',
      verdict: '単位取得',
      grade: 'S',
      judge: '合格',
      stamp: '合格',
      comment: '奇跡の引き。この運は期末まで取っておきましょう。',
    },
    '77BAR': {
      state: 'is-fail',
      message: '落単……評価F。来年またお会いしましょう',
      verdict: '落単',
      grade: 'F',
      judge: '不合格',
      stamp: '落単',
      comment: '落単は出席に数えません。来年またお会いしましょう。',
    },
    // ここから小役（small: 通知書も演出も控えめ）
    BOOK3: {
      small: true,
      state: 'is-book',
      message: '教科書ゲット！',
      verdict: '教科書ゲット',
      grade: '加点',
      judge: '小役',
      stamp: '本',
      comment: '教科書を入手。まずは開くところから。',
    },
    ATTEND3: {
      small: true,
      state: 'is-attend',
      message: '出席点アップ！',
      verdict: '出席点アップ',
      grade: '加点',
      judge: '小役',
      stamp: '出',
      comment: '出席点が増えました。来るだけでえらい。',
    },
    RETEST3: {
      small: true,
      state: 'is-retest',
      message: '再試験チャンス！ 次の1回に期待',
      verdict: '再試験チャンス',
      grade: '保留',
      judge: '再試験',
      stamp: '再',
      comment: 'まだ終わっていません。次の1回に期待。',
    },
    // 遊戯で一番多い外れ。小役よりさらに控えめ（quiet: 画面全体の演出なし）
    MISS: {
      small: true,
      quiet: true,
      state: 'is-miss',
      message: 'はずれ…評価C',
      verdict: 'C評価',
      grade: 'C',
      judge: 'はずれ',
      stamp: 'C',
      comment: '…はずれ。次へいこう。',
    },
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer = null;

  function setMessage(text) {
    document.getElementById('message').textContent = text;
  }

  function setState(cls) {
    document.body.classList.remove(...STATE_CLASSES);
    if (cls) document.body.classList.add(cls);
  }

  function removeResult() {
    clearTimeout(timer);
    timer = null;
    document.querySelectorAll('.report, .fx').forEach((el) => el.remove());
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  // 「再試験チャンス中」の札。表示を切り替えるだけなので二重にならない
  function setRetest(on) {
    document.getElementById('retest').hidden = !on;
  }

  function buildCard(data) {
    const card = make('article', data.small ? 'report is-small' : 'report');
    card.appendChild(make('p', 'report-head', '成績通知書'));
    card.appendChild(make('p', 'report-verdict', data.verdict));

    const list = make('dl', 'report-list');
    [
      ['科目名', '運命のリール概論', ''],
      ['評価', data.grade, 'is-grade'],
      ['判定', data.judge, ''],
      ['講評', data.comment, 'is-comment'],
    ].forEach(([label, value, cls]) => {
      const row = make('div', `report-row ${cls}`.trim());
      row.appendChild(make('dt', '', label));
      row.appendChild(make('dd', '', value));
      list.appendChild(row);
    });
    card.appendChild(list);

    const stamp = make('span', 'report-stamp', data.stamp);
    stamp.setAttribute('aria-hidden', 'true');
    card.appendChild(stamp);
    return card;
  }

  // 画面全体の飾り：合格は光と紙吹雪、落単は暗幕、小役は一瞬の光だけ
  function buildFx(data) {
    const kind = data.small ? 'fx-small' : data.state === 'is-pass' ? 'fx-pass' : 'fx-fail';
    const fx = make('div', `fx ${kind}`);
    fx.setAttribute('aria-hidden', 'true');
    if (data.state !== 'is-pass' || reducedMotion.matches) return fx;

    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const piece = make('i', 'confetti');
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      piece.style.animationDelay = `${Math.random() * 1.2}s`;
      piece.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
      piece.style.setProperty('--drift', `${Math.random() * 16 - 8}vw`);
      piece.style.setProperty('--turn', `${Math.random() * 1440 - 720}deg`);
      fx.appendChild(piece);
    }
    return fx;
  }

  return {
    reach() {
      removeResult();
      setState('is-reach');
      setMessage('リーチ！ 君の成績は……');
    },
    result(result) {
      const data = RESULTS[result] || RESULTS['77BAR'];
      removeResult();
      setState(data.state);
      setRetest(result === 'RETEST3');
      setMessage(data.message);
      timer = setTimeout(() => {
        timer = null;
        // #reels の直後に置く（リールを隠さず、すぐ下に重ねて表示する）
        document.getElementById('reels').after(buildCard(data));
        if (!data.quiet) document.body.appendChild(buildFx(data));
      }, CARD_DELAY_MS);
    },
    clear() {
      removeResult();
      setState(null);
      setMessage('スペースキーでレバーを引く');
    },
    setRetest,
    isRetest() {
      return !document.getElementById('retest').hidden;
    },
  };
})();

// 【担当 B】リーチ演出と、単位取得・落単の結果画面（成績通知書）。
// 通知書を出すのは 777 と 77BAR、それと遊戯の状態が変わるとき（追試ボーナス・単位STの突入と終了）。
// 小役と MISS はメッセージと筐体の色だけで流す。
// 通知書と紙吹雪はここで作って、clear() でまとめて片付ける。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail', 'is-book', 'is-attend', 'is-retest', 'is-miss', 'is-stbonus', 'is-cyclemiss'];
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
    // ここから小役と MISS。card: false は通知書も画面全体の演出も出さない
    BOOK3: { card: false, state: 'is-book', message: '教科書ゲット！' },
    ATTEND3: { card: false, state: 'is-attend', message: '出席点アップ！' },
    RETEST3: { card: false, state: 'is-retest', message: '再試験チャンス！ 次の1回に期待' },
    MISS: { card: false, state: 'is-miss', message: 'はずれ…評価C' },
  };

  // 状態遷移の通知書（points: 直近の追試ボーナスの最終ポイントを載せる）
  const TRANSITIONS = {
    bonusStart: { verdict: '追試ボーナス突入', stamp: '突入', tone: 'is-start', comment: '単位ポイントを貯めろ。' },
    bonusEnd: { verdict: '追試ボーナス終了', stamp: '終了', tone: 'is-end', points: true, comment: '通常に戻ります。' },
    stStart: { verdict: '単位ST突入', stamp: '突入', tone: 'is-start', points: true, comment: '当選すれば残りゲーム数がリセット。' },
    stEnd: { verdict: '単位ST終了', stamp: '終了', tone: 'is-end', comment: 'おつかれさまでした。' },
  };
  // 通知書を出さず、下部液晶のメッセージだけにする出来事
  const NOTICES = {
    cycleMiss: { state: 'is-cyclemiss', message: '周期スルー…次の周期へ' },
    stBonus: { state: 'is-stbonus', message: 'STボーナス！\n残り15Gにリセット' },
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer = null;
  let current = null; // 表示待ち・表示中の結果（状態の出来事と重なったときに使う）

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
    const card = make('article', 'report');
    card.appendChild(make('p', 'report-head', '成績通知書'));
    card.appendChild(make('p', 'report-verdict', data.verdict));

    const list = make('dl', 'report-list');
    (data.rows || [
      ['科目名', '運命のリール概論', ''],
      ['評価', data.grade, 'is-grade'],
      ['判定', data.judge, ''],
      ['講評', data.comment, 'is-comment'],
    ]).forEach(([label, value, cls]) => {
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

  // #reels の直後に置く（リールを隠さず、すぐ下に重ねて表示する）
  function placeCard(card) {
    document.getElementById('reels').after(card);
  }

  function transitionCard(data, hud) {
    const points = Number.isFinite(hud.lastPoints) ? `${hud.lastPoints}pt` : '―';
    const rows = [['科目名', '運命のリール概論', '']];
    if (data.points) rows.push(['単位ポイント', points, 'is-grade']);
    rows.push(['講評', data.comment, 'is-comment']);
    const card = buildCard({ verdict: data.verdict, stamp: data.stamp, rows });
    card.classList.add('is-transition', data.tone);
    return card;
  }

  // 画面全体の飾り：合格は光と紙吹雪、落単は暗幕
  function buildFx(data) {
    const kind = data.state === 'is-pass' ? 'fx-pass' : 'fx-fail';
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
      const data = Object.assign({ result }, RESULTS[result] || RESULTS['77BAR']);
      removeResult();
      current = data;
      setState(data.state);
      setRetest(result === 'RETEST3');
      setMessage(data.message);
      if (data.card === false) return;
      timer = setTimeout(() => {
        timer = null;
        placeCard(buildCard(data));
        document.body.appendChild(buildFx(data));
      }, CARD_DELAY_MS);
    },
    // 遊戯の状態の出来事（result() の直後に呼ばれる）。鳴らす音の名前を返す（無ければ null）
    event(name, hud) {
      const shift = TRANSITIONS[name];
      if (shift) {
        // 出る前の結果通知書は取り消して、1枚にまとめる
        removeResult();
        setState(null);
        setMessage(shift.verdict);
        timer = setTimeout(() => {
          timer = null;
          placeCard(transitionCard(shift, hud));
        }, CARD_DELAY_MS);
        return shift.tone === 'is-start' ? 'shiftStart' : 'shiftEnd';
      }
      const notice = NOTICES[name];
      if (!notice) return null;
      // 落単の通知書は残し、周期スルーは講評に書く
      if (name === 'cycleMiss' && current && current.result === '77BAR') {
        current.comment = notice.message;
        return null;
      }
      removeResult();
      setState(notice.state);
      setMessage(notice.message);
      return name;
    },
    clear() {
      removeResult();
      current = null;
      setState(null);
      setMessage('スペースキーでレバーを引く');
    },
    setRetest,
    isRetest() {
      return !document.getElementById('retest').hidden;
    },
  };
})();

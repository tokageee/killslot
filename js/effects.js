// 【担当 B】リーチ演出と、単位取得・落単の結果画面（成績通知書）。
// 通知書を出すのは 777 と 77BAR、それと遊戯の状態が変わるとき（追試ボーナス・単位STの突入と終了）。
// 小役と MISS はメッセージと筐体の色だけで流す。
// 通知書と紙吹雪はここで作って、clear() でまとめて片付ける。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail', 'is-book', 'is-attend', 'is-retest', 'is-miss', 'is-stbonus', 'is-cyclemiss', 'is-memorystep'];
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

  // 状態遷移のカード。verdict は hud と状態名から作る。sound は sound.js の名前
  const paid = (v, unit) => (Number.isFinite(v) ? `${v}${unit}` : null);
  const named = (name, suffix, fallback) => (/補講|面談|ボーナス|ST/.test(name) ? `${name}${suffix}` : fallback);
  const TRANSITIONS = {
    czStart: { tone: 'is-start', sound: 'czStart', stamp: '補講', verdict: (h, n) => named(n, ' 開始', '補講チャンス開始'), comment: 'ここで取り返せ。' },
    czSuccess: { tone: 'is-start', sound: 'czWin', stamp: '合格', verdict: () => '補講合格', comment: '次の関門へ進みます。' },
    czFail: { tone: 'is-end', sound: 'czLose', stamp: '不可', verdict: () => '補講不合格', comment: '通常に戻ります。' },
    bonusStart: { tone: 'is-start', sound: 'shiftStart', stamp: '突入', verdict: (h, n) => (/ボーナス/.test(n) ? n : 'ボーナス突入'), comment: '単位ポイントを貯めろ。' },
    bonusEnd: {
      tone: 'is-end', sound: 'shiftEnd', stamp: '終了', verdict: () => 'ボーナス終了', comment: 'おつかれさまでした。',
      row: (h) => ['単位ポイント', paid(h.lastPoints, 'pt') || (h.bonusPoint > 0 ? paid(h.bonusPoint, 'pt') : null)],
    },
    stStart: { tone: 'is-start', sound: 'stStart', stamp: '突入', verdict: () => '単位ST突入', comment: '共闘して単位を守れ。' },
    stEnd: {
      tone: 'is-end', sound: 'shiftEnd', stamp: '終了', verdict: () => '単位ST終了', comment: 'おつかれさまでした。',
      row: (h) => ['累計払い出し', paid(h.totalPaid, '枚')],
    },
    memoryStart: { tone: 'is-start', sound: 'memory', stamp: '回想', verdict: () => '校舎回想', comment: '思い出がポイントになる。' },
    flameStart: { tone: 'is-start', sound: 'flame', stamp: '再燃', verdict: () => '再履修の焔', comment: 'まだ終わっていない。' },
    upperStStart: { tone: 'is-start', sound: 'upper', stamp: '昇格', verdict: (h, n) => (/ST/.test(n) ? `${n}突入` : '上位ST突入'), comment: '選ばれし者の講義。' },
    graduationStart: { tone: 'is-start', sound: 'graduation', stamp: '卒業', verdict: () => '卒業エピソード', comment: 'ここまでの全てに、単位を。' },
  };
  // カードを出さず、下部液晶のメッセージだけにする出来事
  const NOTICES = {
    cycleMiss: { state: 'is-cyclemiss', sound: 'cycleMiss', message: () => '周期スルー…次の周期へ' },
    stBonus: {
      state: 'is-stbonus', sound: 'stBonus',
      message: (h) => (Number.isFinite(h.stLeft) && h.stLeft > 0 ? `STボーナス！\n残り${h.stLeft}G` : 'STボーナス！'),
    },
    memoryEpisode: {
      state: 'is-memorystep', sound: 'memoryStep',
      message: (h) => (Number.isFinite(h.memoryEpisode) ? `回想が進んだ\n段階${h.memoryEpisode}` : '回想が進んだ'),
    },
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
    document.querySelectorAll('.report, .fx, .freeze').forEach((el) => el.remove());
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
    card.appendChild(make('p', 'report-head', data.head || '成績通知書'));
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

  function transitionCard(data, hud, stateName) {
    const rows = [['科目名', '運命のリール概論', '']];
    const extra = data.row && data.row(hud);
    if (extra && extra[1]) rows.push([extra[0], extra[1], 'is-grade']);
    rows.push(['講評', data.comment, 'is-comment']);
    const verdict = data.verdict(hud, stateName);
    // 成績通知書と区別して「学務通知」にする
    const card = buildCard({ head: '学務通知', verdict, stamp: data.stamp, rows });
    card.classList.add('is-transition', data.tone);
    if (verdict.length > 9) card.classList.add('is-long');
    return card;
  }

  // 画面全体が暗転して止まる（2秒ほどで自然に消える。操作は止めない）
  function freeze() {
    const el = make('div', 'freeze', '時が、止まる');
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('animationend', () => el.remove());
    document.body.appendChild(el);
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
    event(name, hud, stateName) {
      if (name === 'freeze') {
        removeResult();
        setState(null);
        setMessage('フリーズ！');
        freeze();
        return 'freeze';
      }
      const shift = Object.prototype.hasOwnProperty.call(TRANSITIONS, name) ? TRANSITIONS[name] : null;
      if (shift) {
        // 出る前の結果通知書は取り消して、1枚にまとめる
        removeResult();
        setState(null);
        setMessage(shift.verdict(hud, stateName));
        timer = setTimeout(() => {
          timer = null;
          placeCard(transitionCard(shift, hud, stateName));
        }, CARD_DELAY_MS);
        return shift.sound;
      }
      const notice = Object.prototype.hasOwnProperty.call(NOTICES, name) ? NOTICES[name] : null;
      if (!notice) return null;
      // 落単の通知書は残し、周期スルーは講評に書く
      if (name === 'cycleMiss' && current && current.result === '77BAR') {
        current.comment = notice.message(hud);
        return null;
      }
      removeResult();
      setState(notice.state);
      setMessage(notice.message(hud));
      return notice.sound;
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

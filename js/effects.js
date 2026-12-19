// 【担当 B】リーチ演出と、単位取得・落単の結果画面（成績通知書）。
// 通知書を出すのは 777 と 77BAR、それと遊戯の状態が変わるとき（追試ボーナス・単位STの突入と終了）。
// 小役と MISS はメッセージと筐体の色だけで流す。
// 通知書と紙吹雪はここで作って、clear() でまとめて片付ける。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail', 'is-book', 'is-attend', 'is-retest', 'is-miss', 'is-stbonus', 'is-cyclemiss'];
  const CARD_DELAY_MS = 450; // 3 本目の着地を見せてから通知書を出す（ゲームの進行は待たせない）
  const CONFETTI_COUNT = 180;
  const WRITE_START_S = 0.8;  // 講評の自動書記を始める時刻（通知書が出てから。スタンプの後）
  const WRITE_STEP_S = 0.07;  // 1文字ごとの間隔
  const SLAM_MS = 650;        // 落単スタンプが着くまで（通知書が出てから。style.css の stamp-slam と合わせる）
  // STボーナスの数字の伸び方（ms）。前半 split 刻み → 一度止まる → 残り。sound.js の stBonus と合わせる
  const COUNT = { start: 350, step1: 70, pause: 500, step2: 90, split: 8, hold: 1100 };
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
      write: true,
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

  let countTimers = [];
  let countDone = null; // 数字の伸びを打ち切るときに、本当の値へ戻す
  let slam = null;      // 落単スタンプの画面揺れ

  function stopCountUp() {
    countTimers.forEach(clearTimeout);
    countTimers = [];
    if (countDone) countDone();
    countDone = null;
    document.querySelectorAll('.gain').forEach((el) => el.remove());
    document.body.classList.remove('is-counting');
  }

  // STボーナス：残りゲーム数が from から伸び、デッキの上に「+NG」が出る
  function countUp(from, to) {
    const left = document.getElementById('hud-left');
    const start = Number.isFinite(from) && from < to ? from : 0;
    const gain = make('p', 'gain');
    gain.setAttribute('aria-hidden', 'true');
    document.querySelector('.deck').appendChild(gain);
    document.body.classList.add('is-counting');
    const show = (n) => {
      gain.textContent = `+${n}G`;
      left.textContent = `${start + Math.round((to - start) * (n / to))}G`;
    };
    countDone = () => { left.textContent = `${to}G`; };
    show(0);
    const split = Math.min(COUNT.split, to);
    let at = COUNT.start;
    for (let n = 1; n <= to; n++) {
      at += n <= split ? COUNT.step1 : COUNT.step2;
      if (n === split + 1) at += COUNT.pause;
      countTimers.push(setTimeout(() => {
        show(n);
        gain.classList.toggle('is-second', n > split);
        gain.classList.toggle('is-held', n === split);
      }, at));
    }
    countTimers.push(setTimeout(stopCountUp, at + COUNT.hold));
  }

  // 覚醒の「3・2・1」。下部液晶の左に大きく出す（null で消す）
  function setCountdown(n) {
    const msg = document.getElementById('message');
    const value = n ? String(n) : '';
    const changed = msg.dataset.count !== value;
    if (!changed) return false;
    document.body.classList.remove('is-countdown');
    if (value) {
      msg.dataset.count = value;
      void msg.offsetWidth; // 数字が変わるたびに動きをやり直す
      document.body.classList.add('is-countdown');
    } else {
      delete msg.dataset.count;
    }
    return !!value;
  }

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
    stopCountUp();
    if (slam) slam.cancel();
    slam = null;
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
      const dd = make('dd', '', value);
      // 自動書記：1文字ずつ現れる（タイマーは使わず CSS の遅延だけ。通知書を消せば一緒に消える）
      if (data.write && cls === 'is-comment' && !reducedMotion.matches) {
        dd.textContent = '';
        dd.classList.add('is-writing');
        Array.from(value).forEach((ch, i) => {
          const span = make('span', '', ch);
          span.style.animationDelay = `${WRITE_START_S + i * WRITE_STEP_S}s`;
          dd.appendChild(span);
        });
      }
      row.appendChild(dd);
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

  // 落単スタンプが着いた瞬間に筐体を揺らす。
  // left/top を使う（transform だと重なり順が変わり、揺れる間だけ通知書が暗幕の下に入る）
  function slamShake() {
    if (reducedMotion.matches) return null;
    const at = (x, y) => ({ left: `calc(var(--u) * ${x})`, top: `calc(var(--u) * ${y})` });
    return document.getElementById('machine').animate(
      [at(0, 0), at(-0.8, 2.2), at(0.7, -1.4), at(-0.5, 0.9), at(0.3, -0.4), at(0, 0)],
      { duration: 420, delay: SLAM_MS }
    );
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
        if (data.state === 'is-fail') slam = slamShake();
      }, CARD_DELAY_MS);
    },
    // 遊戯の状態の出来事（result() の直後に呼ばれる）。鳴らす音の名前を返す（無ければ null）
    // from: STボーナス前に表示していた残りゲーム数
    event(name, hud, from) {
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
      if (name === 'stBonus' && Number.isFinite(hud.stLeft) && hud.stLeft > 0) countUp(from, hud.stLeft);
      return name;
    },
    clear() {
      removeResult();
      current = null;
      setState(null);
      setCountdown(null);
      setMessage('スペースキーでレバーを引く');
    },
    setRetest,
    setCountdown,
    isRetest() {
      return !document.getElementById('retest').hidden;
    },
  };
})();

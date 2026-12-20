// 【担当 B】リーチ演出と、単位取得・落単の結果画面（成績通知書）。
// 通知書を出すのは 777 と 77BAR、それと遊戯の状態が変わるとき（追試ボーナス・単位STの突入と終了）。
// 小役と MISS はメッセージと筐体の色だけで流す。
// 通知書と紙吹雪はここで作って、clear() でまとめて片付ける。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail', 'is-book', 'is-attend', 'is-retest', 'is-composite', 'is-bell', 'is-miss', 'is-stbonus', 'is-cyclemiss', 'is-memorystep', 'is-bellmiss'];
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
    // オールスター目：777 と同じ合格の演出に、紙吹雪を倍にして金の通知書を出す
    ALLSTAR: {
      state: 'is-pass',
      message: '全単位取得！！ プレミア',
      verdict: '全単位取得',
      grade: 'SS',
      judge: '総取り',
      stamp: '満点',
      comment: 'すべての単位が、あなたのもの。',
      write: true,
      premium: true,
    },
    // ここから小役と MISS。card: false は通知書も画面全体の演出も出さない
    BOOK3: { card: false, state: 'is-book', message: '教科書ゲット！' },
    ATTEND3: { card: false, state: 'is-attend', message: '出席点アップ！' },
    RETEST3: { card: false, state: 'is-retest', message: '再試験チャンス！ 次の1回に期待' },
    BELL: { card: false, state: 'is-bell', message: 'ベル' },
    COMPOSITE: { card: false, state: 'is-composite', message: '全科目チャンス！' },
    MISS: { card: false, state: 'is-miss', message: 'はずれ…評価C' },
  };

  // 状態遷移のカード。verdict は hud と状態名から作る。sound は sound.js の名前
  const paid = (v, unit) => (Number.isFinite(v) ? `${v}${unit}` : null);
  const named = (name, suffix, fallback) => (/補講|面談|ボーナス|ST/.test(name) ? `${name}${suffix}` : fallback);
  const TRANSITIONS = {
    czStart: { tone: 'is-start', sound: 'czStart', stamp: '補講', verdict: (h, n) => named(n, ' 開始', '補講チャンス開始'), comment: 'ここで取り返せ。' },
    czSuccess: { tone: 'is-start', sound: 'czWin', stamp: '合格', verdict: () => '補講合格', comment: '次の関門へ進みます。' },
    czFail: { tone: 'is-end', sound: 'czLose', stamp: '不可', verdict: () => '補講不合格', comment: '通常に戻ります。' },
    bonusStart: { tone: 'is-start', sound: 'shiftStart', stamp: '突入', verdict: (h, n) => (/ボーナス/.test(n) ? n : 'ボーナス突入'), comment: (h) => (h.state === 'bonusEpisode' ? '単位を掴むまでの物語。' : '単位ポイントを貯めろ。') },
    bonusEnd: {
      tone: 'is-end', sound: 'shiftEnd', stamp: '終了', verdict: () => 'ボーナス終了', comment: 'おつかれさまでした。',
      row: (h) => ['単位ポイント', paid(h.lastPoints, 'pt') || (h.bonusPoint > 0 ? paid(h.bonusPoint, 'pt') : null)],
    },
    stStart: { tone: 'is-start', sound: 'stStart', stamp: '突入', verdict: () => '単位ST突入', comment: '共闘して単位を守れ。' },
    stEnd: {
      tone: 'is-end', sound: 'shiftEnd', stamp: '終了', verdict: () => '単位ST終了', comment: 'おつかれさまでした。',
      row: (h) => ['累計払い出し', paid(h.totalPaid, '枚')],
      // 今回のST の差枚（getHud().stResult があるときだけ。旧 getHud では出さない）
      result: (h) => (Number.isFinite(h.stResult) ? Math.round(h.stResult) : null),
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
      // 払い出し決定パートへ移るときは、残りGがこのあと戻るので出さない
      message: (h) => {
        if (h.state === 'stAttack') return 'STボーナス！\n払い出し決定';
        return Number.isFinite(h.stLeft) && h.stLeft > 0 ? `STボーナス！\n残り${h.stLeft}G` : 'STボーナス！';
      },
    },
    memoryEpisode: {
      state: 'is-memorystep', sound: 'memoryStep',
      message: (h) => (Number.isFinite(h.memoryEpisode) ? `回想が進んだ\n段階${h.memoryEpisode}` : '回想が進んだ'),
    },
  };

  // 告知の前に挟む前兆（秒ではなく ms）。teacher: 先生のドアップまで出すか
  const OMEN_MS = 1100;
  const OMENS = {
    czStart: { teacher: false },
    bonusStart: { teacher: true },
    upperStStart: { teacher: true },
    graduationStart: { teacher: true },
  };
  // プレミアの通知書を見せてから、状態の出来事（ボーナス突入など）を出すまでの時間
  const PREMIUM_MS = 2600;
  const PETALS = 28;
  let holdMs = PREMIUM_MS; // 後回しにしている時間（holdSeconds 用）
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer = null;
  let holdTimer = null; // プレミアを見せる間、後回しにしている出来事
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
  function countUp(from, to, added) {
    const left = document.getElementById('hud-left');
    const start = Number.isFinite(from) && from < to ? from : 0;
    const total = added ? to - start : to; // 「+NG」の N
    const gain = make('p', 'gain');
    gain.setAttribute('aria-hidden', 'true');
    document.querySelector('.deck').appendChild(gain);
    document.body.classList.add('is-counting');
    const show = (n) => {
      gain.textContent = `+${n}G`;
      left.textContent = `${start + Math.round((to - start) * (n / total))}G`;
    };
    countDone = () => { left.textContent = `${to}G`; };
    show(0);
    const split = Math.min(COUNT.split, total);
    let at = COUNT.start;
    for (let n = 1; n <= total; n++) {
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

  // 液晶の文章。場面の大きな数字（.lcd）と同居させるため、文章は専用の span に書く
  function msgText() {
    const msg = document.getElementById('message');
    let span = msg.querySelector('.msg-text');
    if (!span) {
      Array.from(msg.childNodes).forEach((n) => { if (n.nodeType === Node.TEXT_NODE) n.remove(); });
      span = make('span', 'msg-text');
      msg.prepend(span);
    }
    return span;
  }

  function setMessage(text) {
    msgText().textContent = text;
  }

  function setState(cls) {
    document.body.classList.remove(...STATE_CLASSES);
    if (cls) document.body.classList.add(cls);
  }

  // 出来事を ms だけ後回しにする（次のレバーの clear で取り消される）
  function hold(ms, fn, name) {
    clearTimeout(holdTimer);
    holdMs = ms;
    holdTimer = setTimeout(() => {
      holdTimer = null;
      fn();
    }, ms);
    return name === 'freeze' ? 'freeze' : ((TRANSITIONS[name] || NOTICES[name] || {}).sound || null);
  }

  function removeResult() {
    clearTimeout(holdTimer);
    holdTimer = null;
    clearTimeout(timer);
    timer = null;
    stopCountUp();
    if (slam) slam.cancel();
    slam = null;
    document.querySelectorAll('.report, .fx, .freeze, .omen').forEach((el) => el.remove());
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

  function transitionCard(data, hud, stateName) {
    const rows = [['科目名', '運命のリール概論', '']];
    const extra = data.row && data.row(hud);
    if (extra && extra[1]) rows.push([extra[0], extra[1], 'is-grade']);
    const result = data.result ? data.result(hud) : null;
    if (result !== null) {
      const sign = result > 0 ? '+' : '';
      rows.unshift(['今回のST', `${sign}${result.toLocaleString('ja-JP')}枚`, `is-stresult ${result > 0 ? 'is-plus' : (result < 0 ? 'is-minus' : '')}`.trim()]);
    }
    rows.push(['講評', typeof data.comment === 'function' ? data.comment(hud) : data.comment, 'is-comment']);
    const verdict = data.verdict(hud, stateName);
    // 成績通知書と区別して「学務通知」にする
    const card = buildCard({ head: '学務通知', verdict, stamp: data.stamp, rows });
    card.classList.add('is-transition', data.tone);
    if (verdict.length > 9) card.classList.add('is-long');
    if (result !== null) card.classList.add('has-stresult');
    return card;
  }

  // 告知の前兆：画面を覆って色を変え、必要なら先生（このゲーム用の図形）が迫る
  function showOmen(teacher) {
    const el = make('div', `omen${teacher ? ' is-teacher' : ''}`);
    el.setAttribute('aria-hidden', 'true');
    if (teacher) {
      const face = make('div', 'teacher');
      ['cap', 'glass left', 'glass right', 'mouth'].forEach((c) => face.appendChild(make('i', c)));
      el.appendChild(face);
    }
    el.appendChild(make('p', 'omen-mark', teacher ? '……君、ちょっと。' : '……？'));
    document.body.appendChild(el);
  }

  // 焔中の期待度。info が無ければ消す
  function setFlame(info) {
    const el = document.getElementById('flame-info');
    const on = !!info && Number.isFinite(info.chanceRate) && Number.isFinite(info.freezeRate);
    el.hidden = !on;
    document.body.classList.toggle('is-flame', on);
    document.body.classList.toggle('is-flame-final', on && !!info.finalGame);
    if (!on) return el.replaceChildren();
    const items = [
      ['チャンス目', `${Math.round(info.chanceRate * 100)}%`],
      ['フリーズ', `${Math.round(info.freezeRate * 100)}%`],
    ];
    if (info.finalGame) items.push(['', '最終G']);
    else if (Number.isFinite(info.left)) items.push(['残り', `${info.left}G`]);
    el.replaceChildren(...items.map(([label, value]) => {
      const item = make('span', 'flame-item', label);
      item.appendChild(make('b', '', value));
      return item;
    }));
  }

  // 桜の花びら。出ている間は作り直さない
  function setSakura(on) {
    const now = document.querySelector('.sakura');
    if (!on) { if (now) now.remove(); return; }
    if (now) return;
    const layer = make('div', 'sakura');
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < PETALS; i++) {
      const petal = make('i', '');
      petal.style.left = `${Math.random() * 100}%`;
      petal.style.animationDelay = `${-Math.random() * 7}s`; // 途中から降っている状態で始める
      petal.style.animationDuration = `${5 + Math.random() * 3}s`;
      petal.style.setProperty('--drift', `${Math.random() * 20 - 10}vw`);
      layer.appendChild(petal);
    }
    document.body.appendChild(layer);
  }

  // 画面全体が暗転して止まる（2秒ほどで自然に消える。操作は止めない）
  function freeze() {
    const el = make('div', 'freeze', '時が、止まる');
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('animationend', () => el.remove());
    document.body.appendChild(el);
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

    const count = data.premium ? CONFETTI_COUNT * 2 : CONFETTI_COUNT;
    for (let i = 0; i < count; i++) {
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

  /* ---------- 状態ごとの場面（回想・焔・卒業）と単発の演出 ---------- */

  const STAGE_MS = 2400;      // 段階アップの表示
  const PUSH_WAIT_MS = 1800;  // PUSH を押さなくても進むまで
  const PUCHUN_MS = 2600;     // プチュンの暗転（sound.js の PUCHUN_S と合わせる）
  const PUCHUN_OPEN_MS = 1600; // 明けのフラッシュと大文字
  const ORB_MS = 2600;        // 焔の「+NG」
  const FLASH_GAP_MS = [3500, 8000]; // 焔中のフラッシュの間隔（この範囲でランダム）
  // 卒業判定の段階（ms）。sound.js の judgeCharge / judgeBurst / judgeWin と合わせる
  const JUDGE_STEPS = [['dark', 0], ['white', 900], ['color', 1300], ['core', 2300], ['shatter', 3300], ['burst', 3700], ['reveal', 4300]];
  const JUDGE_MS = { full: 6400, reveal: 3200, lose: 4400 };
  const JUDGE_COLORS = ['white', 'red', 'gold'];
  const SNOW = 34;

  let scene = null;    // 'memory' | 'flame' | 'graduation' | null
  let fxTimers = [];   // 単発の演出のタイマー（clear で止める）
  let flashTimer = null;
  let pushWaiting = null; // PUSH 待ちのときの「進める」処理

  function later(ms, fn) {
    fxTimers.push(setTimeout(fn, ms));
  }

  function stopFx() {
    fxTimers.forEach(clearTimeout);
    fxTimers = [];
    pushWaiting = null;
    document.querySelectorAll('.stage-up, .judge, .puchun, .flame-orb, .bell-gain, .flame-flash, .st-flash, .revive, .attack-pop, .next-preview').forEach((el) => el.remove());
    document.body.classList.remove('is-puchun', 'is-judging');
  }

  // 場面の切り替え。kind が同じなら数字だけ書き換える
  function setScene(kind, info) {
    const body = document.body;
    if (kind !== scene) {
      document.querySelectorAll('.scene-layer').forEach((el) => el.remove());
      clearTimeout(flashTimer);
      flashTimer = null;
      body.classList.remove('scene-memory', 'scene-flame', 'scene-graduation', 'scene-st', 'scene-awake', 'scene-attack');
      scene = kind || null;
      if (scene) body.classList.add(`scene-${scene}`);
      if (scene === 'memory') {
        // 色調は下の筐体と混ぜる（mix-blend）ので、粒子とは別の層にする
        const tint = make('div', 'scene-layer memory-tint');
        tint.setAttribute('aria-hidden', 'true');
        body.appendChild(tint);
        body.appendChild(memoryLayer());
      }
      if (scene === 'flame') scheduleFlash();
    }
    renderLcd(scene, info);
  }

  function lcdItem(label, value, unit, cls) {
    const item = make('div', `lcd-item ${cls}`);
    if (label) item.appendChild(make('span', 'lcd-label', label));
    const b = make('b', 'lcd-value', String(value));
    if (unit) b.appendChild(make('small', '', unit));
    item.appendChild(b);
    return item;
  }

  // 下部液晶の大きな数字。値が無い項目は出さない
  function renderLcd(kind, info) {
    const has = Number.isFinite;
    const items = [];
    if (kind && info) {
      if (kind === 'memory') {
        if (has(info.left)) items.push(lcdItem('LAST', info.final ? '???' : info.left, 'G', 'is-side'));
        if (has(info.point)) items.push(lcdItem('', info.point, 'pt', 'is-big'));
      } else if (kind === 'flame') {
        if (has(info.left)) items.push(lcdItem('LAST', info.left, 'G', 'is-big is-count'));
      } else if (kind === 'graduation') {
        if (has(info.left)) items.push(lcdItem('LAST', info.left, 'G', 'is-corner is-tl'));
        if (has(info.total)) items.push(lcdItem('TOTAL', info.total, '枚', info.last ? 'is-big is-rainbow' : 'is-corner is-tr'));
        if (has(info.paid) && !info.last) items.push(lcdItem('', info.paid, '枚', 'is-big'));
      } else if (kind === 'st' || kind === 'awake') {
        stLcd(items, kind, info);
      } else if (kind === 'attack') {
        if (has(info.left)) items.push(lcdItem('LAST', info.left, 'G', 'is-corner is-tl'));
        if (has(info.total)) items.push(lcdItem('TOTAL', info.total, '枚', 'is-corner is-tr'));
        if (has(info.gain)) items.push(lcdItem('上乗せ', `+${info.gain}`, '枚', `is-big is-gain lv-${info.lv || 1}`));
        else items.push(lcdItem('', '払い出し決定', '', 'is-big is-title'));
      }
    }
    const msg = document.getElementById('message');
    let el = msg.querySelector('.lcd');
    // ST（共闘）は四隅だけに出し、液晶の文章はそのまま見せる
    document.body.classList.toggle('has-lcd', items.length > 0 && kind !== 'st');
    if (!items.length) {
      if (el) el.remove();
      return;
    }
    const key = `${kind}:${info && info.seq ? info.seq : ''}:${items.map((i) => `${i.className}=${i.textContent}`).join('|')}`;
    if (el && el.dataset.key === key) return; // 同じ数字なら作り直さない（動きをやり直さない）
    if (!el) {
      msgText();
      el = make('div', 'lcd');
      el.setAttribute('aria-hidden', 'true');
      msg.appendChild(el);
    }
    el.dataset.key = key;
    el.className = `lcd lcd-${kind}`;
    el.replaceChildren(...items);
  }

  // ST中の液晶：四隅に LAST・連数・TOTAL・継続率。覚醒は「覚醒」と LAST を大きく。ホールド中は「前兆」
  function stLcd(items, kind, info) {
    const has = Number.isFinite;
    const hold = info.hold ? ' is-hold' : '';
    const rate = has(info.rate) ? lcdItem('継続率', info.rate, '%', `is-corner is-br lv-${info.rateLv || 1}`) : null;
    if (kind === 'awake') {
      items.push(lcdItem('', '覚醒', '', 'is-awake-mark'));
      if (has(info.left)) items.push(lcdItem('LAST', info.left, 'G', `is-big is-count${hold}`));
    } else if (has(info.left)) {
      items.push(lcdItem('LAST', info.left, 'G', `is-corner is-tl${hold}`));
    }
    if (has(info.chain)) items.push(lcdItem('', info.chain, '連', 'is-corner is-tr'));
    if (has(info.total)) items.push(lcdItem('TOTAL', Math.round(info.total).toLocaleString('ja-JP'), '枚', 'is-corner is-bl'));
    if (rate) items.push(rate);
    if (info.hold) items.push(lcdItem('', '前兆', '', 'is-omen'));
  }

  // 校舎回想：セピア〜青の色調と、降る雪・昇る泡
  function memoryLayer() {
    const layer = make('div', 'scene-layer memory-layer');
    layer.setAttribute('aria-hidden', 'true');
    if (reducedMotion.matches) return layer;
    for (let i = 0; i < SNOW; i++) {
      const bubble = i % 3 === 0;
      const p = make('i', bubble ? 'bubble' : 'snow');
      p.style.left = `${Math.random() * 100}%`;
      p.style.animationDelay = `${-Math.random() * 12}s`;
      p.style.animationDuration = `${(bubble ? 7 : 9) + Math.random() * 6}s`;
      p.style.setProperty('--size', `${0.6 + Math.random() * (bubble ? 1.8 : 1)}`);
      p.style.setProperty('--drift', `${Math.random() * 12 - 6}vw`);
      layer.appendChild(p);
    }
    return layer;
  }

  // 段階アップ：紋章の放射グラデーションの上に「第N段階」＋ホワイトアウト。
  // judge のときは先に「到達判定」と PUSH を出す（1・2・3 で進む。押さなくても進む）
  function stageUp(stage, judge) {
    document.querySelectorAll('.stage-up').forEach((el) => el.remove());
    const el = make('div', 'stage-up');
    el.setAttribute('aria-hidden', 'true');
    const title = make('p', 'stage-up-title');
    el.appendChild(title);
    document.body.appendChild(el);
    const reveal = () => {
      pushWaiting = null;
      el.querySelectorAll('.stage-up-push').forEach((p) => p.remove());
      el.classList.remove('is-push');
      void el.offsetWidth;
      el.classList.add('is-reveal');
      title.textContent = Number.isFinite(stage) && stage > 0 ? `第${stage}段階` : '段階アップ';
      if (judge) Killslot.sound.play('stageUp'); // 段階アップの音は memoryStep が鳴る。判定の後だけ足す
      later(STAGE_MS, () => el.remove());
    };
    if (!judge) return reveal();
    el.classList.add('is-push');
    title.textContent = '到達判定';
    el.appendChild(make('p', 'stage-up-push', 'PUSH'));
    pushWaiting = reveal;
    Killslot.sound.play('push');
    later(PUSH_WAIT_MS, () => { if (pushWaiting === reveal) reveal(); });
    return undefined;
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || !pushWaiting) return;
    const stops = (Killslot.config && Killslot.config.keys && Killslot.config.keys.stop) || ['1', '2', '3'];
    if (stops.includes(e.key)) pushWaiting();
  });

  // 焔の突入：球体の光と「+NG」（値が無ければ光だけ）
  function flameOrb(add) {
    document.querySelectorAll('.flame-orb').forEach((el) => el.remove());
    const el = make('div', 'flame-orb');
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('i', 'flame-orb-ball'));
    el.appendChild(make('b', 'flame-orb-num', Number.isFinite(add) && add > 0 ? `+${add}G` : '再燃'));
    document.querySelector('.stage').appendChild(el);
    Killslot.sound.play('flameAdd');
    later(ORB_MS, () => el.remove());
  }

  // 焔中のフラッシュ：ランダムな間隔で、白いフラッシュか破砕風のひび。結果や告知が出ている間は出さない
  function scheduleFlash() {
    clearTimeout(flashTimer);
    const wait = FLASH_GAP_MS[0] + Math.random() * (FLASH_GAP_MS[1] - FLASH_GAP_MS[0]);
    flashTimer = setTimeout(() => {
      flameFlash(false);
      scheduleFlash();
    }, wait);
  }

  function flameFlash(force) {
    const busy = document.querySelector('.report, .freeze, .omen, .stage-up, .judge, .puchun, .flame-orb') ||
      /is-reach|is-pass|is-fail/.test(document.body.className);
    if (!force && (busy || reducedMotion.matches)) return;
    const shatter = Math.random() < 0.5;
    const el = make('div', `flame-flash ${shatter ? 'is-shatter' : 'is-white'}`);
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--x', `${20 + Math.random() * 60}%`);
    el.style.setProperty('--y', `${20 + Math.random() * 50}%`);
    el.style.setProperty('--turn', `${Math.random() * 360}deg`);
    el.addEventListener('animationend', () => el.remove());
    document.body.appendChild(el);
    Killslot.sound.play('flameFlash');
  }

  // プチュン：暗転のあと、フラッシュと大文字で明ける。操作は止めない（止めるのは back の担当）
  function puchun() {
    document.querySelectorAll('.puchun').forEach((el) => el.remove());
    const el = make('div', 'puchun');
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('p', 'puchun-text', '単位、解放'));
    document.body.appendChild(el);
    document.body.classList.add('is-puchun');
    later(PUCHUN_MS, () => {
      document.body.classList.remove('is-puchun');
      el.classList.add('is-open');
    });
    later(PUCHUN_MS + PUCHUN_OPEN_MS, () => el.remove());
  }

  // 卒業判定（ツラヌキ判定）。color: 'white'（既定）| 'red'（期待大）| 'gold'（期待度アップ）
  // part: 'full'（溜め〜開示）| 'charge'（溜めて青い核で待つ）| 'reveal'（破砕〜開示だけ）
  // success: false なら青い核のあと不発で消える
  function judge(opts) {
    const o = opts || {};
    const color = JUDGE_COLORS.includes(o.color) ? o.color : 'white';
    const part = ['charge', 'reveal'].includes(o.part) ? o.part : 'full';
    const lose = o.success === false;
    document.querySelectorAll('.judge').forEach((el) => el.remove());
    const el = make('div', `judge is-${color}`);
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('i', 'judge-silhouette'));
    el.appendChild(make('i', 'judge-core'));
    el.appendChild(make('i', 'judge-shards'));
    el.appendChild(make('i', 'judge-burst'));
    el.appendChild(make('p', 'judge-char', '卒'));
    document.body.appendChild(el);
    document.body.classList.add('is-judging');
    const sound = Killslot.sound;
    const step = (name) => { el.dataset.step = name; };
    const end = (ms) => later(ms, () => {
      el.remove();
      document.body.classList.remove('is-judging');
    });

    if (part === 'reveal') {
      const base = JUDGE_STEPS.find(([n]) => n === 'shatter')[1];
      JUDGE_STEPS.filter(([, ms]) => ms >= base).forEach(([name, ms]) => later(ms - base, () => step(name)));
      sound.play('judgeBurst');
      sound.play('judgeWin', (JUDGE_STEPS[6][1] - base) / 1000);
      end(JUDGE_MS.reveal);
      return;
    }
    const until = lose || part === 'charge' ? 'core' : 'reveal';
    const last = JUDGE_STEPS.findIndex(([n]) => n === until);
    JUDGE_STEPS.slice(0, last + 1).forEach(([name, ms]) => later(ms, () => step(name)));
    sound.play('judgeCharge');
    if (lose) {
      later(JUDGE_STEPS[4][1], () => step('fizzle'));
      sound.play('judgeLose', JUDGE_STEPS[4][1] / 1000);
      end(JUDGE_MS.lose);
    } else if (part === 'full') {
      sound.play('judgeBurst', JUDGE_STEPS[4][1] / 1000);
      sound.play('judgeWin', JUDGE_STEPS[6][1] / 1000);
      end(JUDGE_MS.full);
    }
    // charge は青い核のまま、judgeSuccess か次のレバーまで待つ
  }

  /* ---------- ST演出：対応アイコン・先バレ・揺れ・復活・上乗せ・次回予告 ---------- */

  const REVIVE_MS = 2600;
  const ATTACK_POP_MS = 2200;
  const PREVIEW_MS = 3400;

  // 対応アイコン（本・出・再）。list は [真偽×3]。null で隠す。全点灯は虹色
  function setIcons(list) {
    const el = document.getElementById('st-icons');
    if (!el) return;
    const on = Array.isArray(list);
    el.hidden = !on;
    document.body.classList.toggle('has-icons', on);
    if (!on) return;
    el.querySelectorAll('[data-icon]').forEach((icon, i) => icon.classList.toggle('is-on', !!list[i]));
    el.classList.toggle('is-full', list.length > 0 && list.every(Boolean));
  }

  // 先バレ：筐体フラッシュ
  function stFlash() {
    document.querySelectorAll('.st-flash').forEach((el) => el.remove());
    const el = make('div', 'st-flash');
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('animationend', () => el.remove());
    document.body.appendChild(el);
    const machine = document.getElementById('machine');
    machine.classList.remove('is-st-flash');
    void machine.offsetWidth;
    machine.classList.add('is-st-flash');
    later(900, () => machine.classList.remove('is-st-flash'));
    Killslot.sound.play('stFlash');
  }

  // 揺れ示唆：リール停止時に筐体を揺らす（strong は最後の停止）
  function stShake(strong) {
    Killslot.sound.play(strong ? 'shakeBig' : 'shake');
    if (reducedMotion.matches) return;
    const k = strong ? 1.8 : 1;
    const at = (x, y) => ({ left: `calc(var(--u) * ${x * k})`, top: `calc(var(--u) * ${y * k})` });
    document.getElementById('machine').animate(
      [at(0, 0), at(-1.2, 0.8), at(1.1, -0.9), at(-0.8, 0.6), at(0.5, -0.3), at(0, 0)],
      { duration: strong ? 520 : 320 }
    );
  }

  // ホールドからの確定：復活カットイン
  function revive() {
    document.querySelectorAll('.revive').forEach((el) => el.remove());
    const el = make('div', 'revive');
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('i', 'revive-slash'));
    el.appendChild(make('p', 'revive-sub', 'ST継続'));
    el.appendChild(make('p', 'revive-text', '復活'));
    document.body.appendChild(el);
    later(REVIVE_MS, () => el.remove());
  }

  // 払い出し決定パートの最終G：上乗せ枚数と確定 TOTAL をリールの上に出す
  function attackPop(info) {
    document.querySelectorAll('.attack-pop').forEach((el) => el.remove());
    const el = make('div', `attack-pop lv-${info.lv || 1}`);
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('p', 'attack-pop-gain', `+${info.gain}枚`));
    if (Number.isFinite(info.total)) el.appendChild(make('p', 'attack-pop-total', `払い出し確定 ${Math.round(info.total).toLocaleString('ja-JP')}枚`));
    document.querySelector('.stage').appendChild(el);
    later(ATTACK_POP_MS, () => el.remove());
  }

  // ST終了：白画面の次回予告。info = { title, chain, total }
  function nextPreview(info) {
    document.querySelectorAll('.next-preview').forEach((el) => el.remove());
    const el = make('div', 'next-preview');
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(make('p', 'next-preview-head', '次回'));
    el.appendChild(make('p', 'next-preview-title', `「${info.title}」`));
    const stats = [];
    if (Number.isFinite(info.chain)) stats.push(`${info.chain}連`);
    if (Number.isFinite(info.total)) stats.push(`TOTAL ${Math.round(info.total).toLocaleString('ja-JP')}枚`);
    if (stats.length) el.appendChild(make('p', 'next-preview-stats', stats.join('　')));
    document.body.appendChild(el);
    later(PREVIEW_MS, () => el.remove());
  }

  // 押し順ベルの結果。ok: 正解（amount 枚）／こぼし
  function bell(ok, amount) {
    setMessage(ok ? `ベル！ +${amount}枚` : 'ベル…こぼし');
    document.body.classList.toggle('is-bellmiss', !ok);
    if (!ok) return;
    document.querySelectorAll('.bell-gain').forEach((el) => el.remove());
    const el = make('p', 'bell-gain', `+${amount}枚`);
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('animationend', () => el.remove());
    document.querySelector('.deck').appendChild(el);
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
        const card = buildCard(data);
        if (data.premium) card.classList.add('is-premium');
        placeCard(card);
        document.body.appendChild(buildFx(data));
        if (data.state === 'is-fail') slam = slamShake();
      }, CARD_DELAY_MS);
    },
    // 遊戯の状態の出来事（result() の直後に呼ばれる）。鳴らす音の名前を返す（無ければ null）
    // from: STボーナス前に表示していた残りゲーム数
    // again: 後回しにした出来事を出し直すとき
    event(name, hud, stateName, from, again) {
      // プレミアの直後の出来事は、通知書を見せ終えてから出す（次のレバーで取り消される）
      if (current && current.premium) {
        current = null;
        return hold(PREMIUM_MS, () => this.event(name, hud, stateName, from), name);
      }
      // 卒業：判定の演出を見せ終えてから突入の通知書を出す
      if (name === 'graduationStart' && !again) {
        if (!document.querySelector('.judge')) judge({ color: hud.judge && hud.judge.color, success: true });
        return hold(JUDGE_MS.full, () => this.event(name, hud, stateName, from, true), name);
      }
      if (name === 'judgeStart' || name === 'judgeSuccess') {
        if (document.querySelector('.judge')) return null; // hud.judge で再生中
        const info = hud.judge || {};
        if (name === 'judgeStart') judge({ color: info.color, success: info.success, part: info.success === undefined ? 'charge' : 'full' });
        else judge({ color: info.color, success: true, part: 'reveal' });
        return null;
      }
      if (name === 'flameStart') flameOrb(Number.isFinite(hud.flameAdd) ? hud.flameAdd : hud.flameLeft);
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
        const verdict = shift.verdict(hud, stateName);
        const announce = () => {
          setMessage(verdict);
          timer = setTimeout(() => {
            timer = null;
            placeCard(transitionCard(shift, hud, stateName));
          }, CARD_DELAY_MS);
        };
        const omen = OMENS[name];
        if (!omen) {
          announce();
          return shift.sound;
        }
        setMessage('……？'); // 前兆の間は中身を見せない
        showOmen(omen.teacher);
        timer = setTimeout(() => {
          document.querySelectorAll('.omen').forEach((el) => el.remove());
          announce();
        }, OMEN_MS);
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
      // 回想の段階アップ：最初の100pt到達は「到達判定」と PUSH を挟む
      if (name === 'memoryEpisode') stageUp(hud.memoryEpisode, hud.memoryEpisode === 1);
      // 数字の伸び：フルスペックの hud（totalPaid あり）は実際に増えたときだけ。旧 hud は 15G へのリセットを 0 から見せる
      const full = Number.isFinite(hud.totalPaid);
      if (name === 'stBonus' && Number.isFinite(hud.stLeft) && hud.stLeft > 0 && (!full || from < hud.stLeft)) {
        countUp(from, hud.stLeft, full);
        return 'stBonusUp';
      }
      return notice.sound;
    },
    clear() {
      removeResult();
      stopFx();
      current = null;
      setState(null);
      setCountdown(null);
      setMessage('スペースキーでレバーを引く');
    },
    setRetest,
    setCountdown,
    setIcons,
    stFlash,
    stShake,
    revive,
    attackPop,
    nextPreview,
    setFlame,
    setSakura,
    // 出来事の音の名前（画面は変えない）
    eventSound(name) {
      if (name === 'freeze') return 'freeze';
      const found = TRANSITIONS[name] || NOTICES[name];
      return found ? found.sound : null;
    },
    // 出来事を出すまでの待ち（秒）。プレミアの後回しと、告知の前兆
    holdSeconds() {
      return holdTimer ? holdMs / 1000 : 0;
    },
    setScene,
    puchun,
    judge,
    flameFlash,
    bell,
    omenSeconds(name) {
      return Object.prototype.hasOwnProperty.call(OMENS, name) ? OMEN_MS / 1000 : 0;
    },
    isRetest() {
      return !document.getElementById('retest').hidden;
    },
  };
})();

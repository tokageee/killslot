// 【担当 B】A が呼び、B が中身を作る 5 つの関数。
// この関数名と引数は 2 人の取り決めなので、変えるときは必ず相談する。
// 絵柄は文字列 '7' / 'BAR' / 'BOOK' / 'ATTEND' / 'RETEST'。
// 結果は '777'（単位取得）/ '77BAR'（落単）/ 'BOOK3' / 'ATTEND3' / 'RETEST3'（小役）/ 'MISS'（はずれ）/
// 'COMPOSITE'（全科目チャンス）/ 'ALLSTAR'（全単位取得）/ 'BELL'（ベル）。
// showHud(hud) は任意の受け口。モード選択（クリック／G キー）の表示もここで扱う。
window.Killslot = window.Killslot || {};

Killslot.createView = function createView() {
  const reels = Killslot.reels;
  const effects = Killslot.effects;
  const sound = Killslot.sound;

  // 結果ごとの音（未知の結果は落単と同じ扱い）
  const RESULT_SOUNDS = { '777': 'pass', BOOK3: 'book', ATTEND3: 'attend', RETEST3: 'retest', MISS: 'miss', COMPOSITE: 'composite', ALLSTAR: 'allstar', BELL: 'bell' };
  // レバーを引くと game.js は reset() の直後に startSpin() を呼ぶ。
  // その場合だけ再試験チャンスの札を次の回転へ引き継ぐ（R キーなどの reset 単独では消える）
  let carryRetest = false;

  /* ---------- 押し順の表示 ---------- */

  // pushOrder は「止めるリールを順に並べたもの」。[1, 0, 2]（0始まり）、[2, 1, 3]（1始まり）、'213' を受け付ける。
  // それ以外の形は何も出さない
  function parseOrder(value) {
    const list = typeof value === 'string' ? value.split('') : value;
    if (!Array.isArray(list) || list.length !== 3) return null;
    const nums = list.map(Number);
    const base = Math.min(...nums);
    const reelsInOrder = nums.map((n) => n - base);
    return (base === 0 || base === 1) && [0, 1, 2].every((i) => reelsInOrder.includes(i)) ? reelsInOrder : null;
  }

  function setOrder(order) {
    document.querySelectorAll('.reel').forEach((reel) => {
      const nth = order ? order.indexOf(Number(reel.dataset.index)) : -1;
      if (nth < 0) delete reel.dataset.push;
      else reel.dataset.push = nth + 1;
    });
    renderNav();
  }

  // 次に押すボタンだけを点灯させる（番号がまだ残っているリールのうち、いちばん小さい番号）
  function renderNav() {
    let next = null;
    document.querySelectorAll('.reel[data-push]').forEach((reel) => {
      if (!next || Number(reel.dataset.push) < Number(next.dataset.push)) next = reel;
    });
    const index = next ? Number(next.dataset.index) : -1;
    document.querySelectorAll('.stop-btn').forEach((b, i) => b.classList.toggle('is-next', i === index));
    document.body.classList.toggle('is-nav', index >= 0);
  }

  // ベル正解の表示枚数の予備（メダルの増分が取れないとき）。表示どおりの枚数で払う設定なので config と同じ
  const bellPayout = () => Killslot.config?.play?.payouts?.BELL || 0;
  let spinMedals = null; // 回転開始時（ベット後）のメダル。結果の増分＝実際の払い出し

  // ベルの結果を押し順で出し分ける。押し順の無いベル（旧 game）は null
  function bellOutcome() {
    const hud = readHud();
    if (!hud || !parseOrder(hud.pushOrder)) return null;
    const ok = hud.pushResult !== 'miss';
    const diff = Number.isFinite(hud.medals) && Number.isFinite(spinMedals) ? hud.medals - spinMedals : 0;
    return { ok, amount: diff > 0 ? diff : bellPayout() };
  }

  function renderPush(hud) {
    const game = Killslot.game;
    const done = !!game && game.state === 'result'; // 全部止まったあとは番号を消す
    setOrder(done ? null : parseOrder(hud.pushOrder));
    $('spill').hidden = hud.pushResult !== 'miss';
  }

  /* ---------- オートモード（A キーで切替、ほかのキーで解除） ---------- */

  const AUTO = { first: 500, gap: 300, next: 700, show: 4500, msg: 3000 };
  const AUTO_STOP_KEY = 'killslot:autoStopOnState:v1'; // 「状態変化でオート停止」の設定
  let autoTimer = null;
  let autoOn = false;
  let autoStops = 0; // この回転で止めた本数
  let autoOrder = null; // この回転で止める順（ベルの pushOrder。無ければ左・中・右）
  let autoState = null; // オート開始後に最後に見た getHud().state
  let autoMsgTimer = null;

  function loadAutoStopOnState() {
    try { return window.localStorage.getItem(AUTO_STOP_KEY) === '1'; } catch (e) { return false; }
  }
  function saveAutoStopOnState(on) {
    try { window.localStorage.setItem(AUTO_STOP_KEY, on ? '1' : '0'); } catch (e) { /* 保存できなくても動かす */ }
  }
  let autoStopOnState = loadAutoStopOnState();

  function readState() {
    const hud = readHud();
    return hud && typeof hud.state === 'string' ? hud.state : null;
  }

  function showAutoMsg(text) {
    clearTimeout(autoMsgTimer);
    const el = $('auto-msg');
    el.textContent = text;
    el.hidden = false;
    autoMsgTimer = setTimeout(() => { el.hidden = true; }, AUTO.msg);
  }

  function autoStep() {
    const game = Killslot.game;
    // 状態が変わったら止める（設定 ON のときだけ。state の無い旧 game では何もしない）
    const state = readState();
    if (autoStopOnState && state && autoState && state !== autoState) {
      setAuto(false);
      showAutoMsg('オート停止：状態変化');
      return;
    }
    if (state) autoState = state;
    let wait = 200; // 結果が出るまで待つ
    if (game.state === 'spinning') {
      if (autoStops < 3) {
        // ベルの押し順があればその順、無ければ左・中・右の順
        if (autoStops === 0) autoOrder = parseOrder(readHud()?.pushOrder) || [0, 1, 2];
        game.pressStop(autoOrder[autoStops]);
        autoStops += 1;
        if (autoStops < 3) wait = AUTO.gap;
      }
    } else if (autoStops === 3) {
      // 結果が出た直後。通知書や告知があるときは、読める時間だけ長く待つ
      autoStops = 0;
      const busy = readHud()?.event || /is-pass|is-fail/.test(document.body.className);
      wait = busy ? AUTO.show : AUTO.next;
    } else {
      game.pullLever();
      autoStops = 0;
      wait = AUTO.first;
    }
    autoTimer = setTimeout(autoStep, wait);
  }

  function setAuto(on) {
    clearTimeout(autoTimer);
    autoOn = on && !!Killslot.game;
    $('auto').hidden = !autoOn;
    if (!autoOn) return;
    autoStops = 0;
    autoState = readState();
    $('auto-msg').hidden = true;
    // 回転中に ON にしたときは、残っているリールを順に止める（止まっているリールの指示は無視される）
    autoTimer = setTimeout(autoStep, AUTO.gap);
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (autoOn) setAuto(false); // 解除したキーの本来の動作はそのまま働く
    else if (e.key === 'a' || e.key === 'A') setAuto(true);
  });

  // 「状態変化でオート停止」のチェックボックス。押したあとはフォーカスを外し、スペースなどのキーで切り替わらないようにする
  const autoStopBox = document.getElementById('auto-stop-state');
  if (autoStopBox) {
    autoStopBox.checked = autoStopOnState;
    autoStopBox.addEventListener('change', () => {
      autoStopOnState = autoStopBox.checked;
      saveAutoStopOnState(autoStopOnState);
      autoStopBox.blur();
    });
  }

  /* ---------- モード表示と遊戯HUD ---------- */

  // 状態ごとの表示名とサブタイトル。body には play-<キー> を付けて色を変える
  // （単位ST は stPhase で 'st'＝共闘 と 'kakusei'＝覚醒 に分ける）
  const STATES = {
    normal:          ['通常', '遊戯：周期を回せ'],
    czReport:        ['レポート補講', '補講チャンス：提出して取り返せ'],
    czPractice:      ['実習補講', '補講チャンス：手を動かせ'],
    czProfessor:     ['教授面談', '補講チャンス：教授を説得しろ'],
    bonusRetest:     ['追試ボーナス', '追試ボーナス：単位ポイントを貯めろ'],
    bonusEpisode:    ['単位取得エピソードボーナス', 'エピソード：単位を掴んだ日'],
    st:              ['単位ST・共闘', '単位ST：共闘'],
    kakusei:         ['単位ST・覚醒', '単位ST：覚醒'],
    stAttack:        ['払い出し決定パート', '払い出し決定：引き当てろ'],
    memory:          ['校舎回想', '校舎回想：思い出を辿れ'],
    flame:           ['再履修の焔', '再履修の焔：燃え尽きるな'],
    stHonor:         ['優等生ST', '優等生ST：首席への道'],
    stSpecial:       ['特待生ST', '特待生ST：学費免除の戦い'],
    stUra:           ['裏・特待生ST', '裏・特待生ST：誰も知らない講義'],
    bonusGraduation: ['卒業エピソードボーナス', 'エピソード：卒業の日'],
  };
  const SUBTITLE_ONESHOT = '運命の期末試験';
  const debugMode = new URLSearchParams(location.search).has('debug');
  const $ = (id) => document.getElementById(id);
  // 枚数の表示（端数は四捨五入、3桁区切り。sign: プラスに + を付ける）
  const formatMedals = (v, sign) => {
    const n = Math.round(v);
    return `${sign && n > 0 ? '+' : ''}${n.toLocaleString('ja-JP')}`;
  };
  let shownMode = 'oneshot';
  let shownPlay = 'normal'; // STATES のキー
  let lastMedals = null;    // メダル増減の表示用
  let handledEvent = null;  // 同じ出来事で通知書を二重に出さないための目印
  let noticeTimer = null;
  let reaching = false;     // showReach の後、最後の1本だけ滑らせる
  let demoTimers = [];      // ?debug の通し再生

  // 知らない state は通常として扱う（旧 getHud の 'bonus' / 'st' も読み替える）
  function playStateOf(hud) {
    const state = hud.state === 'bonus' ? 'bonusRetest' : hud.state;
    if (state === 'st') return hud.stPhase === 'kakusei' ? 'kakusei' : 'st';
    return Object.prototype.hasOwnProperty.call(STATES, state) ? state : 'normal';
  }

  function applyMode(mode) {
    shownMode = mode === 'play' ? 'play' : 'oneshot';
    document.body.classList.toggle('mode-play', shownMode === 'play');
    document.querySelectorAll('#modebar [data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === shownMode));
    });
    const key = shownMode === 'play' ? shownPlay : 'oneshot';
    Object.keys(STATES).forEach((t) => document.body.classList.toggle(`play-${t}`, key === t));
    document.querySelector('.subtitle').textContent = key === 'oneshot' ? SUBTITLE_ONESHOT : STATES[key][1];
    $('hud').hidden = shownMode !== 'play';
    if (shownMode !== 'play') document.body.classList.remove('has-balance');
  }

  // 残りゲーム数に使う項目（状態ごと）。通常は「―」
  function leftOf(hud) {
    if (/^cz/.test(shownPlay)) return hud.czLeft;
    if (/^bonus/.test(shownPlay)) return hud.bonusLeft;
    if (shownPlay === 'memory') return hud.memoryLeft;
    if (shownPlay === 'flame') return hud.flameLeft;
    if (shownPlay === 'normal') return null;
    if (shownPlay === 'stAttack') return hud.bonusLeft; // 払い出し決定パートの残り
    return hud.stLeft;
  }

  // 値が無い項目は「―」（undefined は出さない）
  function renderHud(hud) {
    const has = Number.isFinite;
    const num = (v, unit = '') => (has(v) ? `${v}${unit}` : '―');
    const set = (id, text) => { $(id).textContent = text; };
    const cycleGames = Killslot.config?.play?.normal?.cycleGames;

    set('hud-state', STATES[shownPlay][0]);
    $('hud-state').classList.toggle('is-long', STATES[shownPlay][0].length > 9);
    // ライフは残りGと違うときだけ添える
    const life = /^cz/.test(shownPlay) && has(hud.czLife) && hud.czLife !== hud.czLeft;
    const left = holdFrozen !== null && ST_STATES.includes(shownPlay) ? holdFrozen : leftOf(hud); // ホールド中は止めて見せる
    set('hud-left', num(left, 'G') + (life ? `・ライフ${hud.czLife}` : ''));
    // game.js は対象外の項目を 0 で返すので、その状態で意味がある項目だけ出す
    const cycling = has(hud.cycle) && hud.cycle > 0;
    const counting = shownPlay === 'normal' || /^cz/.test(shownPlay);
    const episodic = ['bonusEpisode', 'bonusGraduation', 'stAttack'].includes(shownPlay);
    // 旧 getHud は周期ポイントが無いので、周期内のゲーム数を添える
    const oldCycle = !has(hud.cyclePoint) && shownPlay === 'normal' && has(hud.cycleGame) && has(cycleGames);
    set('hud-cycle', cycling ? `${hud.cycle}周期目${oldCycle ? ` ${hud.cycleGame}/${cycleGames}G` : ''}` : '―');
    set('hud-points', cycling && has(hud.cyclePoint) ? `${hud.cyclePoint}${has(hud.cyclePointMax) ? `/${hud.cyclePointMax}` : ''}pt` : '―');
    set('hud-since', num(counting ? hud.gamesSinceSt : null, 'G'));
    const bonusPoint = shownPlay !== 'bonusRetest' ? null : (has(hud.bonusPoint) ? hud.bonusPoint : hud.points);
    set('hud-bonus', num(bonusPoint, 'pt'));
    set('hud-episode', episodic && has(hud.episodePaid) ? `${hud.episodePaid}${has(hud.episodePaidMax) && shownPlay !== 'stAttack' ? `/${hud.episodePaidMax}` : ''}枚` : '―');
    set('hud-total', num(hud.totalPaid, '枚'));
    const stage = has(hud.memoryEpisode) ? `段階${hud.memoryEpisode}` : '';
    let memory = '―';
    if (shownPlay === 'memory' && has(hud.memoryPoint)) memory = `${hud.memoryPoint}pt${stage ? `・${stage}` : ''}`;
    if (shownPlay === 'flame' && stage) memory = stage;
    set('hud-memory', memory);
    set('hud-medals', num(hud.medals));
    set('hud-games', num(hud.games));
    showDelta(hud.medals);
    renderBalance(hud);
  }

  // 収支。investYen / mochi がある getHud では「投資 ○円／持ち玉 ○枚／差枚 ○枚」。
  // 無い旧 getHud では invested / paidTotal（投資は 20スロ換算の円）で従来表示。どちらも無ければ出さない
  const YEN_PER_MEDAL = 20;
  const INVEST_ADD_MS = 1800;
  let lastInvestYen = null; // 追加投資の検知用
  let investAddTimer = null;
  function renderBalance(hud) {
    const yenMode = Number.isFinite(hud.investYen) && Number.isFinite(hud.mochi);
    const show = yenMode || (Number.isFinite(hud.invested) && Number.isFinite(hud.paidTotal));
    $('hud-balance').hidden = !show;
    document.body.classList.toggle('has-balance', show && shownMode === 'play');
    if (!show) {
      lastInvestYen = null;
      return;
    }
    let diff;
    if (yenMode) {
      diff = Number.isFinite(hud.diff) ? hud.diff : hud.mochi - hud.investYen / YEN_PER_MEDAL;
      $('hud-invest').textContent = `${Math.round(hud.investYen).toLocaleString('ja-JP')}円`;
      $('hud-paid').textContent = `${formatMedals(hud.mochi)}枚`;
      showInvestAdd(hud.investYen);
    } else {
      diff = Number.isFinite(hud.diff) ? hud.diff : hud.paidTotal - hud.invested;
      $('hud-invest').textContent = `${(hud.invested * YEN_PER_MEDAL).toLocaleString('ja-JP')}円`;
      $('hud-paid').textContent = `${formatMedals(hud.paidTotal)}枚`;
      lastInvestYen = null;
    }
    $('hud-invest-note').hidden = yenMode;
    $('hud-paid-label').textContent = yenMode ? '持ち玉' : '出枚数';
    const el = $('hud-diff');
    el.textContent = `${formatMedals(diff, true)}枚`;
    el.className = diff > 0 ? 'is-plus' : (diff < 0 ? 'is-minus' : '');
    renderRecover(hud.recoverYen);
  }

  // 回収金額（getHud().recoverYen）。無い旧 getHud では出さない。プラスは緑、マイナスは赤、0は通常色
  function renderRecover(yen) {
    const has = Number.isFinite(yen);
    $('hud-recover-wrap').hidden = !has;
    if (!has) return;
    const v = Math.round(yen);
    const el = $('hud-recover');
    el.textContent = `${v > 0 ? '+' : (v < 0 ? '-' : '')}${Math.abs(v).toLocaleString('ja-JP')}円`;
    el.className = v > 0 ? 'is-plus' : (v < 0 ? 'is-minus' : '');
  }

  // investYen が増えたら「追加投資 +○円」を短く出す（初回・減ったとき＝リセットは出さない）
  function showInvestAdd(yen) {
    const added = lastInvestYen === null ? 0 : yen - lastInvestYen;
    lastInvestYen = yen;
    if (added <= 0) return;
    const el = $('hud-invest-add');
    el.textContent = `追加投資 +${Math.round(added).toLocaleString('ja-JP')}円`;
    el.hidden = false;
    el.classList.remove('is-show');
    void el.offsetWidth; // 連続で増えてもアニメーションをやり直す
    el.classList.add('is-show');
    clearTimeout(investAddTimer);
    investAddTimer = setTimeout(() => {
      el.hidden = true;
      el.classList.remove('is-show');
    }, INVEST_ADD_MS);
  }

  // メダルの増減をメダル欄に添える（小役・MISS はこれと短い音だけ）
  function showDelta(medals) {
    if (!Number.isFinite(medals)) return;
    const diff = lastMedals === null ? 0 : medals - lastMedals;
    lastMedals = medals;
    if (!diff) return;
    const el = $('hud-delta');
    el.textContent = diff > 0 ? `+${diff}` : String(diff);
    el.className = diff > 0 ? 'is-up' : 'is-down';
  }

  // 上位STほど BGM の層が増える（1:単位ST 〜 4:裏・特待生ST）
  const BGM_LEVELS = { st: 1, kakusei: 1, stHonor: 2, stSpecial: 3, stUra: 4 };
  const TIER_LEVELS = { normal: 1, honor: 2, special: 3, ura: 4 };

  // 示唆の演出（色・焔の数字・BGM・桜）。hint / flameInfo / nextHint が無い hud では何も足さない
  function renderAmbient(hud) {
    const play = shownMode === 'play';
    const hint = play && shownPlay === 'normal' && Number.isFinite(hud.hint) ? Math.min(3, Math.max(0, hud.hint)) : 0;
    [1, 2, 3].forEach((n) => document.body.classList.toggle(`hint-${n}`, hint === n));
    effects.setFlame(play && shownPlay === 'flame' ? hud.flameInfo : null);
    effects.setSakura(play && hud.nextHint === 'sakura');
    renderScene(hud);
    let level = 0;
    if (play) level = BGM_LEVELS[shownPlay] || (shownPlay === 'stAttack' && TIER_LEVELS[hud.stTier]) || 0;
    sound.bgm(level);
  }

  /* ---------- ST演出（連数・ホールド前兆・対応アイコン・上乗せ・先バレ・揺れ・次回予告） ---------- */
  // holdLeft / icons / flash / shake / stChain / stRate / stTotal は任意。無い getHud でも壊れないようにする

  const ST_STATES = ['st', 'kakusei', 'stHonor', 'stSpecial', 'stUra'];
  const NORMAL_ST_RATE = 0.76; // 単位ST（通常）の継続率の目安。config.js の st.normal のコメントと同じ値
  const ICON_KEYS = ['book', 'attend', 'retest']; // 本・出・再
  const NEXT_TITLES = ['単位、ふたたび', '再履修の朝', 'あの講義室で', '期末は終わらない', '最後の出席'];
  const FLASH_KEY = 'killslot:stFlash:v1'; // 先バレ（筐体フラッシュ）の ON/OFF
  let chain = 0;          // 今回のSTの連数（getHud に stChain が無いときは view で数える）
  let chainBase = 0;      // ST突入時の出枚数（TOTAL の基準）
  let chainKey = null;    // stBonus を二重に数えない目印
  let lastChain = null;   // { chain, total }。ST終了の次回予告で使う
  let holdFrozen = null;  // ホールド中に止めて見せる残りG（ホールド中でなければ null）
  let prevStLeft = null;  // ホールド直前の残りG
  let reviveKey = null;   // ホールドからの確定（復活カットイン）を出す出来事
  let attackPaid = 0;     // 払い出し決定パートの、前回までに見た払い出し
  let attackGain = null;  // 直近1Gの上乗せ枚数
  let attackSeq = 0;      // 同じ枚数が続いても数字を出し直すための番号
  let attackLeft = null;  // 払い出し決定パートの残りG（最終Gの見分け）
  let spinFx = { flash: false, shake: false, stops: 0 }; // この回転の先バレ・揺れ

  function loadFlashOn() {
    try { return window.localStorage.getItem(FLASH_KEY) !== '0'; } catch (e) { return true; }
  }
  let flashOn = loadFlashOn();

  // 期待度の色段階（1:青 2:黄 3:緑 4:赤 5:虹）。継続率で分ける
  function rateLevel(rate) {
    return [0.8, 0.85, 0.9, 0.95].filter((t) => rate >= t).length + 1;
  }

  // 継続率（0〜1）。getHud の stRate を優先し、無ければ config の継続率
  function stRate(hud) {
    if (Number.isFinite(hud.stRate)) return hud.stRate > 1 ? hud.stRate / 100 : hud.stRate;
    const tier = hud.stTier || 'normal';
    const rate = Killslot.config?.play?.st?.continueRate?.[tier];
    if (Number.isFinite(rate)) return rate;
    return tier === 'normal' ? NORMAL_ST_RATE : null;
  }

  // 上乗せ枚数の色段階。config の払い出し枚数を1Gぶんに割った段階と比べ、最大以上は虹
  function attackLevel(gain) {
    const st = Killslot.config?.play?.st;
    const games = st?.payoutGames || 4;
    const steps = (st?.payoutValues || []).map(([v]) => v / games);
    if (!steps.length) return 1;
    if (gain >= steps[steps.length - 1]) return 5;
    return Math.min(4, Math.max(1, steps.filter((v) => gain >= v).length));
  }

  const paidOf = (hud) => {
    if (Number.isFinite(hud.paidTotal)) return hud.paidTotal;
    return Number.isFinite(hud.totalPaid) ? hud.totalPaid : null;
  };

  // 連数と TOTAL。ST系と払い出し決定パートの間だけ数え、抜けたら 0 に戻す（lastChain は次回予告用に残す）
  function trackChain(hud) {
    const inChain = hud.mode === 'play' && (ST_STATES.includes(shownPlay) || shownPlay === 'stAttack');
    if (!inChain) {
      chain = 0;
      return;
    }
    const paid = paidOf(hud);
    if (!chain) {
      chain = 1;
      chainBase = paid === null ? 0 : paid;
    }
    const key = `${hud.games}:${hud.event}`;
    if (hud.event === 'stBonus' && key !== chainKey) {
      chainKey = key;
      chain += 1;
    }
    const total = Number.isFinite(hud.stTotal) ? hud.stTotal : (paid === null ? null : paid - chainBase);
    lastChain = { chain: Number.isFinite(hud.stChain) ? hud.stChain : chain, total };
  }

  // ホールド前兆：holdLeft > 0 の間は残りGを止めて見せる。ホールド中か、明けたところなら true
  function trackHold(hud) {
    const holding = hud.mode === 'play' && Number.isFinite(hud.holdLeft) && hud.holdLeft > 0;
    const was = holdFrozen !== null;
    if (holding && !was) holdFrozen = Number.isFinite(prevStLeft) ? prevStLeft : (Number.isFinite(hud.stLeft) ? hud.stLeft : 0);
    if (!holding) {
      holdFrozen = null;
      prevStLeft = Number.isFinite(hud.stLeft) && hud.stLeft > 0 ? hud.stLeft : null;
    }
    return holding || was;
  }

  // 払い出し決定パートの毎Gの上乗せ（episodePaid の増分）
  function trackAttack(hud) {
    const inAttack = hud.mode === 'play' && shownPlay === 'stAttack' && Number.isFinite(hud.episodePaid);
    if (!inAttack) {
      // 最終Gは払い出しと同時にSTへ戻り episodePaid が消えるので、直前と同じ枚数で見せる（毎G同じ枚数を払う）
      if (attackGain !== null && attackLeft === 1 && ST_STATES.includes(shownPlay)) {
        const lv = attackLevel(attackGain);
        effects.attackPop({ gain: attackGain, lv, total: attackPaid + attackGain });
        sound.play(lv >= 5 ? 'attackMax' : 'attackUp');
      }
      attackPaid = 0;
      attackGain = null;
      attackLeft = null;
      return;
    }
    if (hud.episodePaid < attackPaid) attackPaid = 0;
    if (hud.episodePaid > attackPaid) {
      attackGain = Math.round(hud.episodePaid - attackPaid);
      attackSeq += 1;
      sound.play(attackLevel(attackGain) >= 5 ? 'attackMax' : 'attackUp');
    }
    attackPaid = hud.episodePaid;
    attackLeft = hud.bonusLeft;
  }

  // 対応アイコン（本・出・再）。icons は [真偽×3] / ['BOOK', ...] / { book: true, ... } / 点灯数 のどれでもよい。
  // ST系と払い出し決定パートで、getHud に icons があるときだけ出す
  function iconsOf(hud) {
    if (!hud || !('icons' in hud) || !(ST_STATES.includes(shownPlay) || shownPlay === 'stAttack')) return null;
    const v = hud.icons;
    if (Number.isFinite(v)) return ICON_KEYS.map((k, i) => i < v);
    if (Array.isArray(v)) {
      if (v.length && v.every((x) => typeof x === 'string')) {
        const names = v.map((x) => x.toLowerCase().replace(/3$/, ''));
        return ICON_KEYS.map((k) => names.includes(k));
      }
      return ICON_KEYS.map((k, i) => !!v[i]);
    }
    if (v && typeof v === 'object') return ICON_KEYS.map((k) => !!(v[k] || v[k.toUpperCase()] || v[`${k.toUpperCase()}3`]));
    return ICON_KEYS.map(() => false);
  }

  // 先バレ：レバー時か最後の停止時のどちらかで筐体フラッシュ（設定で OFF にできる）
  function prepareSpinFx(hud) {
    const play = !!hud && hud.mode === 'play';
    spinFx = { flash: play && hud.flash === true && flashOn, shake: play && hud.shake === true, stops: 0 };
    if (spinFx.flash && Math.random() < 0.5) {
      spinFx.flash = false;
      effects.stFlash();
    }
  }

  // 次回予告の題（桜の示唆があれば桜）
  function nextTitle(hud) {
    if (hud.nextHint === 'sakura') return '桜の約束';
    return NEXT_TITLES[Math.floor(Math.random() * NEXT_TITLES.length)];
  }

  const flashBox = document.getElementById('st-flash');
  if (flashBox) {
    flashBox.checked = flashOn;
    flashBox.addEventListener('change', () => {
      flashOn = flashBox.checked;
      try { window.localStorage.setItem(FLASH_KEY, flashOn ? '1' : '0'); } catch (e) { /* 保存できなくても動かす */ }
      flashBox.blur();
    });
  }

  // 回想・焔・卒業の場面（液晶の大きな数字、粒子、LED柱、持続音）。hud だけで決める
  function renderScene(hud) {
    const state = hud && hud.mode === 'play' ? playStateOf(hud) : null;
    const maxStage = Killslot.config?.play?.memory?.maxStage;
    let kind = null;
    let info = null;
    if (state === 'memory') {
      kind = 'memory';
      info = { left: hud.memoryLeft, point: hud.memoryPoint, final: Number.isFinite(maxStage) && hud.memoryEpisode >= maxStage };
    } else if (state === 'flame') {
      kind = 'flame';
      info = { left: hud.flameLeft };
    } else if (state === 'bonusGraduation') {
      kind = 'graduation';
      info = { left: hud.bonusLeft, total: hud.totalPaid, paid: hud.episodePaid, last: hud.bonusLeft === 1 };
    } else if (ST_STATES.includes(state)) {
      // ST中：LAST・連数・TOTAL・継続率を常時表示。残り3G以下は覚醒（赤金・LAST を大きく・心拍）
      const awakeGames = Killslot.config?.play?.st?.kakuseiGames ?? 3;
      const awake = hud.stPhase === 'kakusei' || (Number.isFinite(hud.stLeft) && hud.stLeft >= 1 && hud.stLeft <= awakeGames);
      const rate = stRate(hud);
      kind = awake ? 'awake' : 'st';
      info = {
        left: holdFrozen !== null ? holdFrozen : hud.stLeft, hold: holdFrozen !== null,
        chain: lastChain ? lastChain.chain : null, total: lastChain ? lastChain.total : null,
        rate: rate === null ? null : Math.round(rate * 100), rateLv: rate === null ? 0 : rateLevel(rate),
      };
    } else if (state === 'stAttack') {
      // 払い出し決定パート：毎Gの上乗せ枚数を大きく（最大はレインボー）
      kind = 'attack';
      info = { left: hud.bonusLeft, total: hud.episodePaid, gain: attackGain, lv: attackGain === null ? 0 : attackLevel(attackGain), seq: attackSeq };
    }
    effects.setScene(kind, info);
    let ambient = null;
    if (kind === 'memory' || kind === 'flame') ambient = kind;
    if (kind === 'awake') ambient = 'heartbeat';
    sound.ambient(ambient);
  }

  // 卒業判定：hud.judge = { color, success } が来た回に1回だけ再生する
  let handledJudge = null;
  function handleJudge(hud) {
    const j = hud && hud.mode === 'play' && hud.judge && typeof hud.judge === 'object' ? hud.judge : null;
    if (!j) {
      handledJudge = null;
      return;
    }
    const key = `${hud.games}:${j.color}:${j.success}`;
    if (key === handledJudge) return;
    handledJudge = key;
    effects.judge({ color: j.color, success: j.success });
  }

  // 設定は ?debug のときだけ出す（通常画面には値も書き込まない）
  function renderSetting(hud) {
    const el = $('hud-setting');
    const show = debugMode && shownMode === 'play' && Number.isFinite(hud.debugSetting);
    el.hidden = !show;
    el.textContent = show ? `設定${hud.debugSetting}` : '';
  }

  // 状態の出来事は、games と event の組で1回だけ処理する
  function handleEvent(hud, from) {
    if (!hud || hud.mode !== 'play' || !hud.event) {
      handledEvent = null;
      return;
    }
    const key = `${hud.games}:${hud.event}`;
    if (key === handledEvent) return;
    handledEvent = key;
    const name = effects.event(hud.event, hud, STATES[playStateOf(hud)][0], from);
    if (reviveKey === key) {
      reviveKey = null;
      effects.revive();
      sound.play('revive');
    }
    if (hud.event === 'stEnd') {
      effects.nextPreview(Object.assign({ title: nextTitle(hud) }, lastChain || {}));
      lastChain = null;
    }
    if (!name) return;
    const omen = effects.omenSeconds(hud.event); // 告知の前兆があるときは、そのぶん遅らせて鳴らす
    const hold = effects.holdSeconds();
    if (omen) sound.play('omen', hold);
    sound.play(name, hold + omen);
  }

  // syncRetest: 再試験チャンスの札を hud.retestBonus に合わせるか。
  // 回転開始時は合わせない（チャンスの回は game 側が回す前に権利を消費するが、札は結果まで残す）
  function updateHud(hud, syncRetest) {
    if (!hud) return;
    shownPlay = playStateOf(hud);
    applyMode(hud.mode);
    trackChain(hud);
    if (trackHold(hud) && hud.event === 'stBonus') reviveKey = `${hud.games}:${hud.event}`;
    trackAttack(hud);
    document.body.classList.toggle('is-hold-st', holdFrozen !== null);
    if (shownMode === 'play') renderHud(hud);
    renderSetting(hud);
    renderAmbient(hud);
    renderPush(hud);
    // ST残り3G以下（覚醒）は、液晶の「覚醒」と LAST G数・心拍で見せる（renderScene）
    effects.setCountdown(null);
    effects.setIcons(shownMode === 'play' ? iconsOf(hud) : null);
    if (syncRetest && 'retestBonus' in hud) {
      effects.setRetest(shownMode === 'play' && !!hud.retestBonus);
    }
  }

  function readHud() {
    const game = Killslot.game;
    return game && typeof game.getHud === 'function' ? game.getHud() : null;
  }

  function notice(text) {
    clearTimeout(noticeTimer);
    $('mode-notice').textContent = text;
    noticeTimer = setTimeout(() => { $('mode-notice').textContent = ''; }, 2000);
  }

  function chooseMode(next) {
    const game = Killslot.game;
    $('modebar').classList.remove('is-choosing');
    if (!game || typeof game.setMode !== 'function') {
      // モード分けが未導入の game では一発勝負のまま
      applyMode('oneshot');
      if (next === 'play') notice('遊戯モードは準備中');
      return;
    }
    if (next === game.mode) return applyMode(game.mode);
    if (game.setMode(next) === false) {
      applyMode(game.mode);
      notice('回転中は切り替え不可');
      return;
    }
    applyMode(game.mode);
    updateHud(readHud(), true);
  }

  document.querySelectorAll('#modebar [data-mode]').forEach((b) => {
    // ボタンにフォーカスを残さない（スペースキーはレバー専用にする）
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { b.blur(); chooseMode(b.dataset.mode); });
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'g' || e.key === 'G') chooseMode(shownMode === 'play' ? 'oneshot' : 'play');
  });
  // main.js が Killslot.game を用意した直後に、実際のモードへ表示を合わせる
  queueMicrotask(() => {
    const game = Killslot.game;
    if (game && game.mode) applyMode(game.mode);
    updateHud(readHud(), true);
  });

  // ?debug の通し再生（data-demo ボタン）。[ミリ秒, 処理] の順に呼ぶ
  function clearDemo() {
    demoTimers.forEach(clearTimeout);
    demoTimers = [];
  }

  function demoHud(extra) {
    return Object.assign({ mode: 'play', medals: 100, games: Date.now(), retestBonus: false, state: 'st',
      cycleGame: 0, cycle: 1, points: 0, lastPoints: 0, bonusLeft: 0, stLeft: 6, stPhase: 'kyoto', event: null }, extra);
  }

  function reelDemo(view, last, result) {
    const steps = [
      [500, () => view.stopReel(0, '7')],
      [1100, () => { view.stopReel(1, '7'); view.showReach(); }],
      [2600, () => view.stopReel(2, last)],
    ];
    if (result) steps.push([4100, () => view.showResult(result)]);
    return steps;
  }

  const DEMOS = {
    slide: (view) => reelDemo(view, '7'),
    pass: (view) => reelDemo(view, '7', '777'),
    fail: (view) => reelDemo(view, 'BAR', '77BAR'),
    stBonus: (view) => [
      [0, () => view.showHud(demoHud())],
      [700, () => view.showHud(demoHud({ stLeft: 15, event: 'stBonus' }))],
    ],
    countdown: (view) => [3, 2, 1].map((n, i) =>
      [i * 1200, () => view.showHud(demoHud({ stLeft: n, stPhase: 'kakusei' }))]),
    // 押し順ナビ：中→左→右。正しく押して +（config のベル枚数）
    nav: (view) => navDemo(view, [1, 0, 2], [1, 0, 2], true),
    // 押し順ナビ：中→左→右 のところを左→中→右で押してこぼす
    navMiss: (view) => navDemo(view, [1, 0, 2], [0, 1, 2], false),
    // プチュン：暗転中に止めても見た目は暗いまま。明けたら 777
    puchun: (view) => {
      puchun();
      return [[3200, () => view.stopReel(0, '7')], [3600, () => view.stopReel(1, '7')],
        [4000, () => view.stopReel(2, '7')], [4600, () => view.showResult('777')]];
    },
  };

  function navDemo(view, order, pressed, ok) {
    setOrder(order);
    const steps = pressed.map((index, i) => [700 + i * 600, () => view.stopReel(index, 'BELL')]);
    steps.push([700 + pressed.length * 600 + 300, () => {
      effects.result('BELL');
      effects.bell(ok, bellPayout());
      $('spill').hidden = ok;
      sound.play(ok ? 'bell' : 'bellMiss');
      if (ok) sound.play('bellOk');
    }]);
    return steps;
  }

  function puchun() {
    effects.puchun();
    sound.play('puchun');
  }

  function runDemo(view, name) {
    view.reset();
    if (['slide', 'pass', 'fail', 'nav', 'navMiss', 'puchun'].includes(name)) view.startSpin();
    demoTimers = DEMOS[name](view).map(([ms, fn]) => setTimeout(fn, ms));
  }

  const view = {
    // 任意の受け口：game がモード切替時と結果確定時に呼ぶ
    showHud(hud) {
      const from = parseInt($('hud-left').textContent, 10); // 更新前の残りゲーム数
      updateHud(hud, true);
      handleJudge(hud);
      handleEvent(hud, from);
    },

    // 3 本とも回転を始める（回転音も鳴らす）
    startSpin() {
      reaching = false;
      effects.clear();
      if (carryRetest) effects.setRetest(true);
      carryRetest = false;
      $('modebar').classList.remove('is-choosing');
      $('hud-delta').textContent = '';
      updateHud(readHud(), false); // メダル消費とゲーム数をすぐ反映する
      reels.startAll();
      sound.play('spin');
      // この回転の押し順（pushOrder の無い game では何も出ない）
      $('spill').hidden = true;
      const game = Killslot.game;
      const now = game && game.state === 'spinning' ? game.getHud() : null;
      spinMedals = now ? now.medals : null;
      setOrder(now ? parseOrder(now.pushOrder) : null);
      // プチュン：back がレバーの時点で freeze: true を渡した回だけ（77落単の回は back が渡さない）
      if (now && now.mode === 'play' && now.freeze === true) puchun();
      prepareSpinFx(now);
    },

    // index 番目（0〜2）のリールを symbol で止める
    stopReel(index, symbol) {
      const slid = reels.stop(index, symbol, reaching);
      const reel = document.querySelector(`.reel[data-index="${index}"]`);
      delete reel.dataset.push;
      renderNav();
      reaching = false;
      sound.play(slid ? 'slide' : 'stop');
      // 先バレ（最後の停止時）と揺れ示唆
      spinFx.stops += 1;
      if (spinFx.flash && spinFx.stops === 3) {
        spinFx.flash = false;
        effects.stFlash();
      }
      if (spinFx.shake) effects.stShake(spinFx.stops === 3);
    },

    // 2 つ目まで 7 が揃ったらリーチ演出
    showReach() {
      reaching = true;
      effects.reach();
      sound.play('reach');
    },

    showResult(result) {
      effects.result(result);
      let name = RESULT_SOUNDS[result] || 'fail';
      const bell = result === 'BELL' ? bellOutcome() : null;
      if (bell) {
        effects.bell(bell.ok, bell.amount);
        if (bell.ok) sound.play('bellOk');
        else name = 'bellMiss';
      }
      sound.play(name);
    },

    // 待機画面に戻す
    reset() {
      clearDemo();
      reaching = false;
      spinFx = { flash: false, shake: false, stops: 0 };
      sound.stopAll();
      handledEvent = null;
      carryRetest = effects.isRetest();
      queueMicrotask(() => { carryRetest = false; }); // 同じ処理内の startSpin() だけが引き継げる
      effects.setRetest(false);
      effects.clear();
      $('hud-delta').textContent = '';
      setOrder(null);
      $('spill').hidden = true;
      reels.resetAll();
      handledJudge = null;
      // 場面と持続音は今の状態に合わせ直す（R や ?debug の reset で古い場面を残さない）
      queueMicrotask(() => renderScene(readHud()));
    },
  };

  document.querySelectorAll('#debug [data-demo]').forEach((b) => {
    b.addEventListener('click', () => runDemo(view, b.dataset.demo));
  });
  if (debugMode) buildDebugButtons(view);
  return view;

  // ?debug：全状態と全 event の showHud ボタンを並べる
  function buildDebugButtons(target) {
    let games = 1000; // 押すたびに増やして、同じ event でもカードを出し直せるようにする
    const sample = {
      mode: 'play', medals: 100, retestBonus: false, refills: 0, debugSetting: 6, state: 'normal',
      cycle: 2, cycleGame: 7, cyclePoint: 240, cyclePointMax: 600, gamesSinceSt: 321, ceilingGames: 996,
      ceilingCycles: 6, czLeft: 5, czLife: 2, bonusLeft: 14, bonusPoint: 450, episodePaid: 90,
      episodePaidMax: 150, stLeft: 18, stPhase: 'kyoto', stTier: null, totalPaid: 1234, memoryLeft: 52,
      memoryPoint: 60, memoryEpisode: 2, flameLeft: 3, invested: 1500, paidTotal: 1234, diff: -266, stResult: null, event: null,
    };
    const stateOf = (key) => (key === 'kakusei' ? { state: 'st', stPhase: 'kakusei', stLeft: 3 } : { state: key });
    const eventState = {
      czStart: 'czReport', czSuccess: 'czPractice', czFail: 'czProfessor', bonusStart: 'bonusRetest',
      bonusEnd: 'normal', stStart: 'st', stBonus: 'st', stEnd: 'normal', memoryStart: 'memory',
      memoryEpisode: 'memory', flameStart: 'flame', freeze: 'flame', upperStStart: 'stUra',
      graduationStart: 'bonusGraduation', cycleMiss: 'normal',
    };
    const panel = document.getElementById('debug');
    const before = panel.querySelector('[data-call="reset"]');
    // enter: game の状態を実際に切り替える処理。無ければ（または game が未対応なら）サンプル表示
    const add = (label, hud, enter) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      // フォーカスを残さない（スペースキーはレバー専用にする）
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        const game = Killslot.game;
        if (enter && game && typeof game.debugSetState === 'function') {
          enter(game);
          return;
        }
        games += 1;
        target.showHud(Object.assign({}, hud, { games }));
      });
      panel.insertBefore(b, before);
    };
    function addFx(label, fn) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', fn);
      panel.insertBefore(b, before);
    }
    Object.keys(STATES).forEach((key) => add(`HUD ${STATES[key][0]}`, Object.assign({}, sample, stateOf(key)),
      (game) => (key === 'kakusei' ? game.debugSetState('st', { stPhase: 'kakusei' }) : game.debugSetState(key))));
    // 示唆の確認：通常の周期ポイントを進めて hint を作る（旧 game はサンプル表示）
    [[1, 50], [2, 80], [3, 99]].forEach(([hint, cyclePoint]) => {
      add(`HUD hint${hint}`, Object.assign({}, sample, { hint }),
        (game) => game.debugSetState('normal', { cyclePoint, cyclePointMax: 100 }));
    });
    add('HUD 桜', Object.assign({}, sample, { nextHint: 'sakura' }),
      (game) => game.debugSetState('normal', { nextHint: 'sakura' }));
    add('HUD 焔 最終G', Object.assign({}, sample, stateOf('flame'), { flameLeft: 1,
      flameInfo: { chanceRate: 1 / 3, freezeRate: 0.25, finalGame: true, left: 1 } }));
    add('HUD 押し順 中左右', Object.assign({}, sample, { pushOrder: [1, 0, 2] }));
    // 演出の単体再生（回想・焔・プチュン・判定・押し順）
    const memory = Object.assign({}, sample, { state: 'memory', memoryLeft: 41, memoryPoint: 100 });
    add('回想 段階1（判定・PUSH）', Object.assign({}, memory, { memoryEpisode: 1, event: 'memoryEpisode' }));
    add('回想 段階2', Object.assign({}, memory, { memoryPoint: 230, memoryEpisode: 2, event: 'memoryEpisode' }));
    add('回想 段階4（最終 ???G）', Object.assign({}, memory, { memoryPoint: 410, memoryEpisode: 4, event: 'memoryEpisode' }));
    const flame = Object.assign({}, sample, stateOf('flame'), { memoryEpisode: 4, flameLeft: 7,
      flameInfo: { chanceRate: 1 / 3, freezeRate: 0.25, finalGame: false, left: 7 } });
    add('焔 突入（+7G）', Object.assign({}, flame, { event: 'flameStart' }));
    add('焔 中（LAST・LED柱）', flame);
    addFx('焔 フラッシュ', () => effects.flameFlash(true));
    addFx('プチュン', () => runDemo(target, 'puchun'));
    ['white', 'red', 'gold'].forEach((color) => {
      addFx(`判定 ${{ white: '白', red: '赤', gold: '金' }[color]}`, () => {
        target.reset();
        effects.judge({ color, success: true });
      });
    });
    addFx('判定 不発', () => {
      target.reset();
      effects.judge({ color: 'red', success: false });
    });
    const grad = Object.assign({}, sample, { state: 'bonusGraduation', bonusLeft: 6, episodePaid: 60, totalPaid: 60 });
    add('卒業 中（四隅・払い出し）', grad);
    add('卒業 最終G（虹色TOTAL）', Object.assign({}, grad, { bonusLeft: 1, episodePaid: 135, totalPaid: 135 }));
    add('卒業 突入（判定つき）', Object.assign({}, grad, { bonusLeft: 10, episodePaid: 0, totalPaid: 0, event: 'graduationStart' }));
    addFx('押し順 正解', () => runDemo(target, 'nav'));
    addFx('押し順 こぼし', () => runDemo(target, 'navMiss'));
    add('HUD こぼし', Object.assign({}, sample, { pushResult: 'miss' }));
    add('HUD 一発勝負', Object.assign({}, sample, { mode: 'oneshot' }));
    add('HUD 旧形式', { mode: 'play', medals: 100, state: 'normal', cycle: 2, cycleGame: 7, event: null });
    add('HUD 収支 プラス', Object.assign({}, sample, { invested: 800, paidTotal: 2345, diff: 1545 }));
    const yen = Object.assign({}, sample, { investYen: 30000, mochi: 1234, diff: -266, recoverYen: -5320 });
    add('HUD 投資・持ち玉 マイナス', yen);
    add('HUD 投資・持ち玉 プラス', Object.assign({}, yen, { investYen: 10000, mochi: 2345, diff: 1845, recoverYen: 36900 }));
    add('HUD 回収 ±0', Object.assign({}, yen, { investYen: 10000, mochi: 500, diff: 0, recoverYen: 0 }));
    add('HUD 回収なし（旧形式）', Object.assign({}, yen, { recoverYen: undefined }));
    addFx('HUD 追加投資 +10,000円', () => {
      games += 1;
      target.showHud(Object.assign({}, yen, { games }));
      games += 1;
      target.showHud(Object.assign({}, yen, { games, investYen: 40000, mochi: 1734, diff: -266 }));
    });
    add('ST終了 リザルト（+）', Object.assign({}, sample, { state: 'normal', invested: 800, paidTotal: 2345, diff: 1545, stResult: 1320, event: 'stEnd' }));
    add('ST終了 リザルト（−）', Object.assign({}, sample, { state: 'normal', stResult: -42, event: 'stEnd' }));
    Object.keys(eventState).forEach((name) => {
      add(`event ${name}`, Object.assign({}, sample, stateOf(eventState[name]), { event: name }));
    });
    addStDebug();
  }

  // ?debug：ST演出の確認ボタン（サンプル表示と通し再生）
  function addStDebug() {
    let n = 5000;
    const panel = document.getElementById('debug');
    const before = panel.querySelector('[data-call="reset"]');
    const st = {
      mode: 'play', medals: 300, retestBonus: false, state: 'st', stLeft: 18, stPhase: 'kyoto', stTier: 'normal',
      bonusLeft: 0, episodePaid: 0, totalPaid: 640, invested: 1500, paidTotal: 2140, diff: 640, holdLeft: 0,
      icons: [true, false, false], flash: false, shake: false, event: null,
    };
    const hud = (extra) => { n += 1; return Object.assign({}, st, { games: n }, extra); };
    const button = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', fn);
      panel.insertBefore(b, before);
    };
    // steps: [ms, getHud の差分]。reset してから順に showHud する
    const play = (steps) => {
      view.reset();
      chain = 0; // 前の確認の連数を持ち越さない
      lastChain = null;
      demoTimers = steps.map(([ms, extra]) => setTimeout(() => view.showHud(hud(extra)), ms));
    };
    const show = (extra) => () => play([[0, extra]]);

    button('ST 常時表示（LAST・連・TOTAL・継続率）', show({}));
    button('ST アイコン 本・出', show({ icons: [true, true, false] }));
    button('ST アイコン 全点灯（虹）', show({ icons: ['BOOK', 'ATTEND', 'RETEST'] }));
    button('ST 覚醒 3→2→1（赤金・心拍）', () => play([3, 2, 1].map((left, i) => [i * 1400, { stLeft: left, stPhase: 'kakusei' }])));
    button('ST 特待生（継続率89%）', show({ state: 'stSpecial', stTier: 'special' }));
    button('ST 裏・特待生（継続率96%）', show({ state: 'stUra', stTier: 'ura' }));
    button('ST ホールド前兆', () => play([[0, { stLeft: 9 }], [900, { stLeft: 8, holdLeft: 3 }], [2100, { stLeft: 7, holdLeft: 2 }]]));
    button('ST ホールド→復活（通し）', () => play([
      [0, { stLeft: 9 }], [900, { stLeft: 8, holdLeft: 3 }], [2100, { stLeft: 7, holdLeft: 2 }], [3300, { stLeft: 6, holdLeft: 1 }],
      [4500, { state: 'stAttack', stLeft: 6, bonusLeft: 4, holdLeft: 0, event: 'stBonus' }],
    ]));
    // 払い出し決定パート：毎G 55 枚（4G目は ST へ戻るのと同時に払う）
    const attack = (per) => () => play([
      [0, { stLeft: 10 }],
      [300, { state: 'stAttack', stLeft: 10, bonusLeft: 4, event: 'stBonus' }],
      [1600, { state: 'stAttack', bonusLeft: 3, episodePaid: per }],
      [3000, { state: 'stAttack', bonusLeft: 2, episodePaid: per * 2 }],
      [4400, { state: 'stAttack', bonusLeft: 1, episodePaid: per * 3 }],
      [5800, { state: 'st', stLeft: 25 }],
    ]);
    button('アタック 上乗せ 55枚/G（通し）', attack(55));
    button('アタック 最大 70枚/G（虹）', attack(70));
    button('アタック 昇格 250枚/G（虹）', attack(250));
    // 先バレと揺れ：リールを回して止める（getHud の flash / shake の代わりに直接立てる）
    const spin = (fx) => () => {
      view.reset();
      view.startSpin();
      spinFx = Object.assign({ flash: false, shake: false, stops: 0 }, fx);
      if (fx.lever) {
        spinFx.flash = false;
        effects.stFlash();
      }
      demoTimers = [[700, 0], [1300, 1], [1900, 2]].map(([ms, i]) => setTimeout(() => view.stopReel(i, '7'), ms));
    };
    button('先バレ（レバー時）', spin({ flash: true, lever: true }));
    button('先バレ（停止時）', spin({ flash: true }));
    button('揺れ示唆（停止ごと）', spin({ shake: true }));
    button('ST終了 次回予告', () => play([
      [0, { stLeft: 2, stPhase: 'kakusei', paidTotal: 1500 }],
      [600, { stLeft: 1, stPhase: 'kakusei', paidTotal: 2140, event: 'stBonus' }],
      [1200, { state: 'normal', stLeft: 0, stPhase: null, stResult: 640, event: 'stEnd' }],
    ]));
  }
};

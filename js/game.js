// 【担当 A】待機 → 回転中 → リーチ → 結果 の状態を管理し、view の関数を呼ぶ。
// 自動停止・結果表示の待ち時間・強制リセット・デモモード（結果の固定）に加え、
// モード（一発勝負 'oneshot' / 遊戯 'play'）と、遊戯のメダル・設定・フルスペックの状態遷移を持つ。
//
// 遊戯の状態（内部の phase。getHud().state は下の契約名に変換して返す）：
//   'normal'（通常）→ 'cz'（補講チャンス：czReport / czPractice / czProfessor）→ 'bonus'（bonusRetest：追試ボーナス）
//   ／'episode'（bonusEpisode：単位取得エピソードボーナス）→ 'st'（st / stHonor / stSpecial / stUra）
//   → 'payout'（stAttack：払い出し決定パート）→ 'memory'（校舎回想）→ 'flame'（再履修の焔）
//   → 'graduation'（bonusGraduation：卒業エピソードボーナス）
window.Killslot = window.Killslot || {};

Killslot.createGame = function createGame(view, config = Killslot.config) {
  const pc = config.play;
  const cal = config.calibration;
  const MODES = ['oneshot', 'play'];
  const SMALL_ROLES = ['BOOK3', 'ATTEND3', 'RETEST3'];
  const CHANCE_ROLES = SMALL_ROLES.concat(['COMPOSITE', 'ALLSTAR', 'BELL']); // 抽選テーブルに載る役（残りは MISS）
  const cr = pc.chanceRoles;

  let flow = 'idle'; // 進行：'idle' | 'spinning' | 'result'（結果表示の待ち中も 'spinning' 扱いでレバー無視）
  let mode = MODES.includes(config.defaultMode) ? config.defaultMode : 'oneshot';
  let draw = null;
  let stopped = [false, false, false];
  let timers = [];
  let forced = null; // デモモード：null | '777' | '77BAR'

  // 乱数。tag は何の抽選かを表す名前（テスト・校正で固定乱数を差し込むため）
  let rng = () => Math.random();
  const rnd = (tag) => rng(tag);
  const chance = (p, tag) => rnd(tag) < p;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  function weighted(list, tag) { // list: [[値, 重み], ...]
    const total = list.reduce((sum, [, w]) => sum + w, 0);
    let r = rnd(tag) * total;
    for (const [v, w] of list) {
      if (r < w) return v;
      r -= w;
    }
    return list[list.length - 1][0];
  }

  // ---- 設定（1〜6）：新しいタブごとに抽選し、sessionStorage で同じタブのリロード中は維持 ----
  let setting = 1;
  function loadSetting() {
    let n = 0;
    try {
      const m = /[?&]setting=([1-6])(?:&|$)/.exec(location.search); // ?setting=1〜6 で固定
      if (m) n = Number(m[1]);
    } catch (e) { /* location なし */ }
    let store = null;
    try { store = window.sessionStorage; } catch (e) { /* 使えない */ }
    if (!n && store) {
      try {
        const v = Number(store.getItem(pc.settingKey));
        if (v >= 1 && v <= 6) n = v;
      } catch (e) { /* 無視 */ }
    }
    if (!n) n = 1 + Math.floor(rnd('setting') * 6);
    if (store) { try { store.setItem(pc.settingKey, String(n)); } catch (e) { /* 無視 */ } }
    return n;
  }
  const si = () => setting - 1;

  // ---- 遊戯モードの状態（R リセットでは消えない。resetPlay() で初期化） ----
  let medals, games, refills, retestBonus, totalPaid, payCarry;
  let invested, paidTotal, stBase, stResult; // 収支表示用（invested/paidTotal は resetPlay まで保持。stResult は ST 終了 event と一緒に渡し次のレバーで null）
  let phase; // 'normal' | 'cz' | 'bonus' | 'episode' | 'st' | 'payout' | 'memory' | 'flame' | 'graduation'
  let cycle, cycleGame, cyclePoint, cyclePointMax, bookPt, attendPt;
  let gamesSinceSt, shortened;
  let czLeft, czType, czQ;
  let bonusLeft, bonusPoint, bonusStCertain, episodePaid, episodeUnit;
  let episodeMax, episodeFixed, episodeAfter, episodeTier; // エピソードの上限枚数・係数なし・消化後の行き先（'memory' | 'st' | null）・'st' のときのST種別
  let stLeft, stTier, payoutAmount, payoutPaid;
  let holdLeft, icons; // ST演出：ホールド前兆の残りG、対応アイコン（本・出・再）の点灯
  let memoryLeft, memoryPoint, memoryStage, flameLeft;
  let event; // 結果確定時に設定し、次のレバー操作で null に戻す
  let nextHint = null; // ST終了時に決め、次のボーナス／CZ突入まで保持（表示用の示唆）
  let debugging = false; // debugSetState 後は true。以降のゲームはすべて demo 扱い（統計に記録しない）

  function stoppedCount() {
    return stopped.filter(Boolean).length;
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  function showHud() {
    if (typeof view.showHud === 'function') view.showHud(game.getHud());
  }

  // 払い出し：設定ごとの payoutScale を掛け、端数は繰り越す
  function pay(amount, unscaled) { // unscaled: 係数を掛けない（ベル・払い出し決定パートは表示どおりの枚数）
    const scaled = amount * (unscaled ? 1 : cal.payoutScale[si()]) + payCarry;
    const whole = Math.floor(scaled + 1e-9);
    payCarry = scaled - whole;
    medals += whole;
    totalPaid += whole;
    paidTotal += whole;
  }

  // ---- 抽選テーブル ----
  function rolesFor() {
    if (phase === 'st') return pc.roles.st;
    if (phase === 'flame') return pc.roles.flame;
    return pc.roles.normal;
  }

  function playWeights() {
    const roles = rolesFor();
    const w = {};
    let sum = 0;
    for (const k of CHANCE_ROLES) { w[k] = roles[k] || 0; sum += w[k]; }
    if (phase === 'st') { sum += pc.st.bellRate[stTier] - w.BELL; w.BELL = pc.st.bellRate[stTier]; } // ST中のベルはST種別ごと
    w.MISS = 1 - sum;
    return w;
  }

  function makeDraw() {
    const f = forced;
    forced = null;
    const lottery = Killslot.lottery;
    if (f) return { result: f, symbols: lottery.symbolsFor(f), demo: true };
    const weights = mode === 'play' ? playWeights() : config.weights[mode];
    return lottery.draw(weights, () => rnd('draw'));
  }

  // ベル当選時の押し順（左0・中1・右2の順列）を抽選する
  function drawPushOrder() {
    const order = [0, 1, 2];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(rnd('pushOrder') * (i + 1)));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  }

  // 押し順の判定：停止順が正しければ 'ok'、違えば 'miss'（こぼし）
  function judgePush(d) {
    d.pushResult = d.pressed.length === 3 && d.pressed.every((v, i) => v === d.pushOrder[i]) ? 'ok' : 'miss';
  }

  // ---- 遊戯の状態遷移（結果確定時に呼ぶ） ----
  const isRole = (r) => SMALL_ROLES.includes(r);

  function drawPointMax() {
    return weighted(pc.cycle.pointMax, 'cyclePointMax');
  }

  function resetNormalCounters() {
    cycle = 1;
    cycleGame = 0;
    cyclePoint = 0;
    cyclePointMax = drawPointMax();
    bookPt = 0;
    attendPt = 0;
  }

  function ceilingGamesLimit() { return shortened ? pc.ceiling.shortGames : pc.ceiling.games; }
  function ceilingCyclesLimit() { return shortened ? pc.ceiling.shortCycles : pc.ceiling.cycles; }

  function backToNormal(ev) {
    phase = 'normal';
    resetNormalCounters();
    event = ev;
  }

  function pickSpecialTier(uraMult, tag) {
    return chance(clamp01(pc.settings.uraRate[si()] * uraMult), tag || 'ura') ? 'ura' : 'special';
  }

  function enterSt(tier, ev) {
    if (phase !== 'st' && phase !== 'payout') markStBase(); // 裏→優等生ST以上の継続などは同じ区間
    phase = 'st';
    stTier = tier;
    stLeft = pc.st.games;
    gamesSinceSt = 0;
    shortened = false;
    event = ev || (tier === 'normal' ? 'stStart' : 'upperStStart');
    holdLeft = 0;
    drawIcons(tier);
  }

  // 対応アイコン（本=BOOK3・出=ATTEND3・再=RETEST3）の点灯をST突入時に抽選
  // 特待生以上は全点灯、優等生は最低1個、単位STは0個もある
  function drawIcons(tier) {
    const keys = ['book', 'attend', 'retest'];
    icons = { book: false, attend: false, retest: false };
    if (tier === 'special' || tier === 'ura') { keys.forEach((k) => { icons[k] = true; }); return; }
    const rate = pc.st.icons.rate[tier === 'normal' ? 'normal' : 'honor'];
    keys.forEach((k) => { icons[k] = chance(rate, 'icon'); });
    if (tier !== 'normal' && !keys.some((k) => icons[k])) icons[keys[Math.min(2, Math.floor(rnd('iconPick') * 3))]] = true;
  }

  // ST区間の差枚の起点（ST突入ゲームの払い出しまでは含めない）
  function markStBase() { stBase = paidTotal - invested; }

  function startMemory() {
    phase = 'memory';
    memoryLeft = pc.memory.games;
    memoryPoint = 0;
    memoryStage = 0;
    event = 'memoryStart';
  }

  // 初当り。opts: { kind:'bonus'|'episode'（省略で 1:1 抽選）, stCertain, event }
  function startHit(opts) {
    const o = opts || {};
    resetNormalCounters();
    nextHint = null;
    totalPaid = 0; // 累計払い出しは初当りごとに数え直す（卒業エピソードの累計条件は廃止）
    const kind = o.kind || (chance(pc.hit.bonus, 'hitSplit') ? 'bonus' : 'episode');
    if (kind === 'bonus') {
      phase = 'bonus';
      bonusLeft = pc.bonus.games;
      bonusPoint = 0;
      bonusStCertain = !!o.stCertain;
    } else {
      phase = 'episode';
      startEpisode(pc.episode.payout, pc.episode.games, false, null);
    }
    event = o.event || 'bonusStart';
  }

  // エピソードボーナス開始。payout 枚を games G で払い出す（fixed なら payoutScale を掛けない）。消化後は after へ
  function startEpisode(payout, games, fixed, after, tier) {
    bonusLeft = games;
    episodePaid = 0;
    episodeUnit = payout / games;
    episodeMax = payout;
    episodeFixed = fixed;
    episodeAfter = after;
    episodeTier = tier || null;
  }

  function cycleSuccessRate() {
    if (cycle >= ceilingCyclesLimit()) return 1; // 最終周期は確定
    const base = pc.cycle.successRate[Math.min(cycle, pc.cycle.successRate.length) - 1] / 100;
    return clamp01((base + pc.settings.cycleCorr[si()] / 100) * cal.bonusRateScale[si()]);
  }

  function tryCzEntry() {
    const th = pc.cz.threshold;
    if (bookPt < th && attendPt < th) return;
    const p = clamp01(pc.cz.entryRate + pc.settings.cycleCorr[si()] / 100); // 校正係数は掛けない
    if (!chance(p, 'czEntry')) return; // 外れたら次の BOOK3 / ATTEND3 で再抽選
    czType = bookPt >= th && attendPt >= th ? 'professor' : (bookPt >= th ? 'report' : 'practice');
    const rate = clamp01(pc.cz.rates[czType]);
    czQ = 1 - Math.pow(1 - rate, 1 / pc.cz.games); // CZ 全体で成功率 rate になるよう各Gに割る
    czLeft = pc.cz.games;
    bookPt = 0;
    attendPt = 0;
    phase = 'cz';
    nextHint = null;
    event = 'czStart';
  }

  // 周期到達：周期抽選に成功すれば初当り。失敗なら次の周期へ
  function cycleReached() {
    if (chance(cycleSuccessRate(), 'cycleLottery')) { startHit(); return; }
    cycle++;
    cycleGame = 0;
    cyclePoint = 0;
    cyclePointMax = drawPointMax();
  }

  function settleNormal(result) {
    gamesSinceSt++;
    cycleGame++;
    if (result === '777') { startHit({ kind: 'bonus', stCertain: true }); return; }
    if (result === 'ALLSTAR') { startHit({ kind: 'bonus', stCertain: true }); return; } // 追試ボーナス＋単位ST確定
    let ptReached = false;
    if (result === 'BOOK3') { bookPt = Math.min(pc.cz.threshold, bookPt + 1); tryCzEntry(); }
    else if (result === 'ATTEND3') { attendPt = Math.min(pc.cz.threshold, attendPt + 1); tryCzEntry(); }
    else if (result === 'COMPOSITE') {
      bookPt = Math.min(pc.cz.threshold, bookPt + cr.composite.czPoint);
      attendPt = Math.min(pc.cz.threshold, attendPt + cr.composite.czPoint);
      tryCzEntry();
      if (phase === 'normal') { cyclePoint += cr.composite.cyclePoint; ptReached = cyclePoint >= cyclePointMax; }
    } else if (result === 'RETEST3') {
      cyclePoint += weighted(pc.cycle.pointGain, 'cyclePointGain');
      ptReached = cyclePoint >= cyclePointMax;
    }
    if (phase === 'normal') {
      // pt到達。1・2周期目は、そのうえでG数に届いても到達（3周期目以降はpt到達のみ）
      const gameLimit = pc.cycle.gameReach[cycle - 1];
      if (ptReached || (gameLimit && cycleGame >= gameLimit)) cycleReached();
    }
    if (phase === 'normal' && gamesSinceSt >= ceilingGamesLimit()) {
      startHit({ stCertain: pc.ceiling.stCertain !== false }); // 天井（ST濃厚にするかは config.play.ceiling.stCertain）
    }
  }

  function settleCz(result) {
    czLeft--;
    if (result === '777' || chance(czQ, 'czSuccess')) { startHit({ event: 'czSuccess' }); return; }
    if (czLeft <= 0) backToNormal('czFail');
  }

  function settleBonus(result) {
    const b = pc.bonus;
    bonusPoint += result === 'COMPOSITE' ? cr.composite.bonusPoint : Math.max(b.points[result] || 0, b.minPoint || 0); // 毎G必ず増える
    if (chance(b.bigPt.rate, 'bonusBigPt')) bonusPoint += b.bigPt.pt;
    bonusLeft--;
    if (bonusLeft > 0) return;
    if (bonusPoint >= b.uraCertainPt) { enterSt('ura'); return; }
    if (bonusPoint >= b.stCertainPt || bonusStCertain || chance(pc.settings.bonusStRate[si()], 'bonusSt')) {
      enterSt('normal');
      return;
    }
    backToNormal('bonusEnd');
  }

  function settleEpisode(result, graduation) {
    pay(episodeUnit, episodeFixed);
    episodePaid += episodeUnit;
    bonusLeft--;
    if (bonusLeft > 0) return;
    if (episodeAfter === 'memory') { episodeAfter = null; startMemory(); return; } // ST中のエピソード → 校舎回想
    if (episodeAfter === 'st') { episodeAfter = null; enterSt(episodeTier); return; } // フリーズ後のエピソード → 上位ST
    if (graduation) {
      const tier = chance(clamp01(pc.settings.uraRate[si()]), 'ura')
        ? 'ura' : weighted(pc.graduation.tiers, 'graduationTier');
      enterSt(tier);
      return;
    }
    const next = weighted(pc.episode.next, 'episodeNext');
    if (next === 'st') enterSt('normal');
    else if (next === 'memory') startMemory();
    else enterSt(pickSpecialTier(1));
  }

  // ST中の1ゲームの当選をレバー時点で決める（先バレ flash・揺れ shake を立てるため）。stWin / stHold / flash / shake を draw に入れる
  const ST_CHANCE = ['BOOK3', 'ATTEND3', 'RETEST3', 'COMPOSITE'];
  const ICON_OF = { BOOK3: 'book', ATTEND3: 'attend', RETEST3: 'retest' };
  function decideStGame(d) {
    const r = d.result;
    const st = pc.st;
    const kak = stLeft <= st.kakuseiGames;
    const isChance = ST_CHANCE.includes(r);
    d.stWin = false;
    d.stHold = false;
    if (r === '777' || r === 'ALLSTAR') {
      d.stWin = true;
    } else if (holdLeft > 0) { // ホールド前兆中：チャンス目でボーナス確定
      d.stWin = isChance;
    } else if (isChance) {     // チャンス目：即当選、外れたらホールド前兆へ
      let q = st.chanceWin[stTier];
      if (r === 'COMPOSITE') q *= cr.composite.stRateMult; // 複合目はボーナス抽選率が2倍
      else if (icons[ICON_OF[r]]) q *= st.icons.winMult;
      if (kak) q *= st.kakusei.chanceMult;
      if (chance(clamp01(q), 'stChance')) d.stWin = true; else d.stHold = true;
    } else {
      d.stWin = chance(clamp01(st.baseRate[stTier] * (kak ? st.kakusei.baseMult : 1)), 'stBase');
    }
    d.flash = d.stWin && chance(st.flashRate, 'flash');
    d.shake = isChance || (d.stWin && chance(st.shakeRate, 'shake'));
  }

  function decidePayout() {
    let v = weighted(pc.st.payoutValues, 'payoutValue');
    const max = pc.st.payoutValues[pc.st.payoutValues.length - 1][0];
    if (v === max && chance(pc.st.promote.rate, 'payoutPromote')) v = weighted(pc.st.promote.values, 'payoutPromoteValue');
    return v;
  }

  function settleSt(result) {
    const win = !!(draw && draw.stWin);
    if (result === 'ALLSTAR' && stTier !== 'ura' && chance(cr.allstar.stUpgradeRate, 'allstarUpgrade')) {
      // 格上げ：単位ST・優等生 → 特待生以上（裏もあり）／特待生 → 裏
      stTier = stTier === 'special' ? 'ura' : pickSpecialTier(1, 'allstarTier');
      drawIcons(stTier); // 格上げ後のSTに合わせてアイコンを引き直す
    }
    if (win && chance(pc.st.episodeRate, 'stEpisode')) { // ST中のエピソードボーナス：消化後は校舎回想70Gへ
      phase = 'episode';
      startEpisode(pc.episode.payout, pc.episode.games, false, 'memory');
      holdLeft = 0;
      event = 'bonusStart';
      return;
    }
    if (win) {
      phase = 'payout';
      bonusLeft = pc.st.payoutGames;
      payoutAmount = decidePayout();
      payoutPaid = 0;
      holdLeft = 0;
      event = 'stBonus';
      return;
    }
    if (draw && draw.stHold) { holdLeft = pc.st.hold.games; return; } // ホールド前兆へ（残りGは減らさない）
    if (holdLeft > 0) { holdLeft--; return; } // 前兆中に引けなければ1G消化、0で通常STへ
    stLeft--;
    if (stLeft > 0) return;
    stLeft = 0;
    if (stTier === 'ura') { enterSt(pc.st.afterUra); return; } // 裏終了後は優等生ST以上
    gamesSinceSt = 0;
    shortened = true; // ST終了後は天井短縮
    backToNormal('stEnd');
    stResult = (paidTotal - invested) - stBase;
    // 次の周期の規定pt（backToNormal の抽選結果）が小さければ示唆。新たに乱数は使わない
    nextHint = cyclePointMax <= pc.hint.sakuraMaxPoint ? 'sakura' : null;
  }

  function settlePayout() {
    bonusLeft--;
    const chunk = bonusLeft > 0 ? payoutAmount / pc.st.payoutGames : payoutAmount - payoutPaid;
    pay(chunk, true); // 払い出し決定パートは表示どおりの枚数（payoutScale を掛けない）
    payoutPaid += chunk;
    if (bonusLeft > 0) return;
    phase = 'st';
    stLeft = pc.st.games; // 残りGを25Gへリセット
  }

  function settleMemory(result) {
    const m = pc.memory;
    memoryPoint += result === 'COMPOSITE' ? cr.composite.memoryPoint : (m.points[result] || 0);
    memoryLeft--;
    const stage = Math.min(m.maxStage, Math.floor(memoryPoint / m.stagePoints));
    if (stage > memoryStage) { memoryStage = stage; event = 'memoryEpisode'; }
    if (memoryLeft > 0) return;
    if (memoryStage === 0) { enterSt('honor'); return; } // 未到達終了は優等生ST
    phase = 'flame';
    flameLeft = pc.flame.baseGames + m.flameExtra[memoryStage];
    event = 'flameStart';
  }

  function settleFlame(result) {
    flameLeft--;
    const mult = memoryStage >= pc.memory.maxStage ? pc.memory.uraMultiplier : 1;
    const allstar = result === 'ALLSTAR';
    const freeze = allstar || (result === 'COMPOSITE' ? chance(cr.composite.freezeRate, 'freeze') : (isRole(result) && chance(pc.flame.freezeRate, 'freeze')));
    if (freeze) {
      // フリーズ＝成功（オールスター目は確定・裏抽選アップ）。エピソードボーナスを挟んで特待生／裏・特待生STへ
      phase = 'episode';
      startEpisode(pc.flame.freezeEpisode.payout, pc.flame.freezeEpisode.games, true, 'st', pickSpecialTier(allstar ? mult * cr.allstar.flameUraMult : mult));
      event = 'freeze';
    } else if (flameLeft <= 0) {
      // 4段階は焔濃厚。それ以外の失敗は優等生ST
      if (memoryStage >= pc.memory.maxStage) enterSt(pickSpecialTier(mult));
      else enterSt('honor');
    } else {
      return;
    }
    memoryStage = 0;
    memoryPoint = 0;
    flameLeft = 0;
  }

  function settlePlay(result) {
    // ベルは押し順が正しいときだけ払い出す（こぼしは0枚）
    if (result === 'BELL') pay(draw && draw.pushResult === 'ok' ? pc.payouts.BELL : 0, true);
    else pay(pc.payouts[result] || 0);
    if (result === 'RETEST3') retestBonus = true;
    switch (phase) {
      case 'normal': settleNormal(result); break;
      case 'cz': settleCz(result); break;
      case 'bonus': settleBonus(result); break;
      case 'episode': settleEpisode(result, false); break;
      case 'graduation': settleEpisode(result, true); break;
      case 'st': settleSt(result); break;
      case 'payout': settlePayout(result); break;
      case 'memory': settleMemory(result); break;
      case 'flame': settleFlame(result); break;
      default: break;
    }
  }

  // 1ゲーム分の開始処理（メダル・リプレイ・ゲーム数・抽選）。pullLever と simulateSpin で共有
  function beginSpin() {
    event = null;
    stResult = null;
    if (mode === 'play') {
      // RETEST3 の次回はリプレイ（メダルを引かない）。デモ回では消費しない
      const replay = retestBonus && !forced;
      if (!replay) {
        if (medals < pc.bet) { medals += pc.investMedals; refills++; } // 持ち玉切れ：自動で追加投資（払い出しには数えない）
        medals -= pc.bet;
        invested += pc.bet;
      }
      if (replay) retestBonus = false;
      games++;
    }
    draw = makeDraw();
    draw.pressed = [];
    draw.pushOrder = draw.result === 'BELL' ? drawPushOrder() : null;
    draw.pushResult = null;
    if (mode === 'play' && phase === 'st') decideStGame(draw);
  }

  // 演出用ヒント 0〜3（前兆の強さ）。表示専用で、乱数を消費しない・状態を変えない
  function computeHint() {
    if (phase !== 'normal') return 0;
    const lv = pc.hint.levels;
    const limit = ceilingGamesLimit();
    const progress = Math.max(
      cyclePointMax > 0 ? cyclePoint / cyclePointMax : 0,
      Math.max(bookPt, attendPt) / pc.cz.threshold,
      limit > 0 ? gamesSinceSt / limit : 0
    );
    // 周期到達抽選が次ゲームに迫る（あと1ptで到達）／天井が次ゲーム／到達済み
    const imminent = cyclePointMax - cyclePoint <= 1 || gamesSinceSt + 1 >= limit;
    if (progress >= lv[2] || imminent) return 3;
    if (progress >= lv[1]) return 2;
    if (progress >= lv[0]) return 1;
    return 0;
  }

  function computeFlameInfo() {
    if (phase !== 'flame') return null;
    const r = pc.roles.flame;
    return {
      chanceRate: r.BOOK3 + r.ATTEND3 + r.RETEST3,
      freezeRate: pc.flame.freezeRate,
      finalGame: flameLeft === 1,
      left: flameLeft,
    };
  }

  // getHud().state の契約名：内部の phase を、種類（czType・stTier）に応じた名前へ変換する
  function contractState() {
    switch (phase) {
      case 'cz':
        return { report: 'czReport', practice: 'czPractice', professor: 'czProfessor' }[czType] || 'czReport';
      case 'bonus': return 'bonusRetest';
      case 'episode': return 'bonusEpisode';
      case 'payout': return 'stAttack';
      case 'graduation': return 'bonusGraduation';
      case 'st': return { honor: 'stHonor', special: 'stSpecial', ura: 'stUra' }[stTier] || 'st';
      default: return phase; // normal / memory / flame
    }
  }

  const game = {
    get state() { return flow; },
    get mode() { return mode; },
    get forced() { return forced; },
    get setting() { return setting; },

    // 回転中は無視。切替時は待機に戻す（遊戯の状態は保持）
    setMode(next) {
      if (!MODES.includes(next) || flow === 'spinning') return false;
      debugging = false; // 通常プレイ開始でデバッグ中を解除
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      mode = next;
      flow = 'idle';
      event = null; // 突入・終了カードの再表示を防ぐ
      stResult = null;
      view.reset();
      showHud();
      return true;
    },

    // 設定（1〜6）を変える（?debug 用・テスト用。同じタブでは維持される）
    setSetting(n) {
      if (!(n >= 1 && n <= 6)) return false;
      setting = Math.floor(n);
      try { window.sessionStorage.setItem(pc.settingKey, String(setting)); } catch (e) { /* 無視 */ }
      showHud();
      return true;
    },

    // 遊戯モード全体を初期化する（設定は変えない。キー割当なし）
    resetPlay() {
      debugging = false;
      medals = pc.investMedals; // 開始時に1回分（10,000円・500枚）を投資
      games = 0;
      refills = 0;
      retestBonus = false;
      totalPaid = 0;
      payCarry = 0;
      invested = 0; paidTotal = 0; stBase = 0; stResult = null;
      phase = 'normal';
      resetNormalCounters();
      gamesSinceSt = 0;
      shortened = false;
      czLeft = 0; czType = null; czQ = 0;
      bonusLeft = 0; bonusPoint = 0; bonusStCertain = false;
      episodePaid = 0; episodeUnit = 0;
      episodeMax = pc.episode.payout; episodeFixed = false; episodeAfter = null; episodeTier = null;
      stLeft = 0; stTier = null; payoutAmount = 0; payoutPaid = 0;
      holdLeft = 0; icons = { book: false, attend: false, retest: false };
      memoryLeft = 0; memoryPoint = 0; memoryStage = 0; flameLeft = 0;
      nextHint = null;
      event = null;
      stResult = null;
      showHud();
    },

    // 状態外の数値は 0、該当しない列挙値は null（undefined は返さない）。
    // state は契約名で返す（内部の phase は変えず、出口で変換する）
    getHud() {
      const inNormal = phase === 'normal';
      const inCounting = phase === 'normal' || phase === 'cz';
      const inSt = phase === 'st';
      const inBonusLike = phase === 'bonus' || phase === 'episode' || phase === 'payout' || phase === 'graduation';
      return {
        mode,
        medals,
        games,
        retestBonus,
        refills, // 追加投資の回数
        investYen: pc.investYen * (1 + refills), // 累計投資額（円）
        mochi: medals, // 持ち玉枚数
        recoverYen: medals * pc.yenPerMedal - pc.investYen * (1 + refills), // 回収金額（円）＝持ち玉×20円−累計投資額。プラスなら回収プラス、マイナスなら投資超過
        debugSetting: setting,
        state: contractState(),
        cycle: inNormal ? cycle : 0,
        cycleGame: inNormal ? cycleGame : 0,
        cyclePoint: inNormal ? cyclePoint : 0,
        cyclePointMax: inNormal ? cyclePointMax : 0,
        gamesSinceSt: inCounting ? gamesSinceSt : 0,
        ceilingGames: inCounting ? ceilingGamesLimit() : 0,
        ceilingCycles: inCounting ? ceilingCyclesLimit() : 0,
        czLeft: phase === 'cz' ? czLeft : 0,
        czLife: phase === 'cz' ? czLeft : 0, // ライフは残りGと同じ（1Gごとに1減る）
        czType: phase === 'cz' ? czType : null, // 'report' | 'practice' | 'professor'（契約への追加）
        bonusLeft: inBonusLike ? bonusLeft : 0,
        bonusPoint: phase === 'bonus' ? bonusPoint : 0,
        episodePaid: phase === 'payout' ? payoutPaid : ((phase === 'episode' || phase === 'graduation') ? episodePaid : 0),
        episodePaidMax: (phase === 'episode' || phase === 'graduation') ? episodeMax : pc.episode.payout,
        stLeft: inSt || phase === 'payout' ? stLeft : 0,
        stPhase: inSt ? (stLeft <= pc.st.kakuseiGames ? 'kakusei' : 'kyoto') : null,
        stTier: inSt || phase === 'payout' ? stTier : null,
        totalPaid,
        holdLeft: inSt ? holdLeft : 0, // ホールド前兆の残りG（なければ0）
        icons: inSt ? { book: icons.book, attend: icons.attend, retest: icons.retest } : { book: false, attend: false, retest: false },
        flash: draw && draw.flash === true ? true : null, // ボーナス確定ゲームのレバー時点で true（告知率 flashRate）
        shake: draw && draw.shake === true ? true : null, // チャンス目ゲーム、またはボーナス確定の一部
        invested,
        paidTotal,
        diff: paidTotal - invested,
        stResult,
        memoryLeft: phase === 'memory' ? memoryLeft : 0,
        memoryPoint: phase === 'memory' ? memoryPoint : 0,
        memoryEpisode: phase === 'memory' || phase === 'flame' ? memoryStage : 0,
        flameLeft: phase === 'flame' ? flameLeft : 0,
        pushOrder: draw && draw.pushOrder ? draw.pushOrder.slice() : null, // ベル当選時の正しい停止順 [左0,中1,右2 の順列]
        pushResult: draw && draw.pushResult === 'miss' ? 'miss' : null, // こぼしのときだけ 'miss'（正解・ベル以外・判定前は null）
        hint: computeHint(),
        flameInfo: computeFlameInfo(),
        nextHint: phase === 'normal' ? nextHint : null,
        event,
      };
    },

    // デバッグ用：遊戯モードの状態へ直接ジャンプする。回転中・結果待ち中は強制リセット（タイマー停止）してから遷移する。
    // 以降のゲームはすべて demo 扱いで統計に記録しない。resetPlay() か setMode()（通常プレイ開始）で解除。
    //
    // state（契約名）：normal / czReport / czPractice / czProfessor / bonusRetest / bonusEpisode /
    //   st / stAttack / memory / flame / stHonor / stSpecial / stUra / bonusGraduation
    //   （短い名前 cz / bonus / episode / payout / graduation もエイリアスとして使える）
    // opts：{ stPhase:'kakusei'（ST系で残り3G）, czType, points, tier, stage(0〜4), amount, stLeft }
    //   normal のみ：{ cyclePoint, cyclePointMax, bookPt, attendPt, gamesSinceSt }（hint の確認用）。全状態：{ nextHint:'sakura' }
    //   初期値：ST・上位ST 25G／追試ボーナス 20G／CZ 3G／校舎回想 70G／焔 3G／払い出し決定 4G／エピソード払い出し 0（上限150）
    debugSetState(stateName, opts) {
      const o = opts || {};
      const ALIAS = {
        normal: ['normal'],
        czReport: ['cz', { czType: 'report' }],
        czPractice: ['cz', { czType: 'practice' }],
        czProfessor: ['cz', { czType: 'professor' }],
        bonusRetest: ['bonus'],
        bonusEpisode: ['episode'],
        st: ['st', { tier: 'normal' }],
        stAttack: ['payout'], // tier は opts.tier（省略で normal）
        memory: ['memory'],
        flame: ['flame'],
        stHonor: ['st', { tier: 'honor' }],
        stSpecial: ['st', { tier: 'special' }],
        stUra: ['st', { tier: 'ura' }],
        bonusGraduation: ['graduation'],
        // 短い名前（エイリアス）
        cz: ['cz'],
        bonus: ['bonus'],
        episode: ['episode'],
        payout: ['payout'],
        graduation: ['graduation'],
      };
      if (!Object.prototype.hasOwnProperty.call(ALIAS, stateName)) return false;
      const state = ALIAS[stateName][0];
      const fixed = ALIAS[stateName][1] || {};
      // 名前が決めるもの（czType・tier）は名前を優先し、決めないものだけ opts を使う
      const czTypeOpt = fixed.czType || o.czType;
      const tierOpt = fixed.tier || o.tier;
      // 回転中・結果待ち中でも、強制リセットしてから遷移する
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      flow = 'idle';
      mode = 'play';
      debugging = true;
      retestBonus = false;
      view.reset();

      resetNormalCounters();
      event = null;
      stResult = null;
      nextHint = o.nextHint === 'sakura' ? 'sakura' : null;
      markStBase(); // デバッグ遷移後のST区間差枚はここから数える
      if (state === 'normal') { // ヒント確認用に周期・CZ・天井の進み具合を指定できる
        if (Number(o.cyclePointMax) > 0) cyclePointMax = Number(o.cyclePointMax);
        if (Number(o.cyclePoint) >= 0) cyclePoint = Number(o.cyclePoint) || 0;
        bookPt = Number(o.bookPt) || 0;
        attendPt = Number(o.attendPt) || 0;
        gamesSinceSt = Number(o.gamesSinceSt) || 0;
      }
      phase = state;
      switch (state) {
        case 'cz': {
          czType = ['report', 'practice', 'professor'].includes(czTypeOpt) ? czTypeOpt : 'report';
          czLeft = pc.cz.games;
          czQ = 1 - Math.pow(1 - clamp01(pc.cz.rates[czType]), 1 / pc.cz.games);
          break;
        }
        case 'bonus':
          bonusLeft = pc.bonus.games;
          bonusPoint = Number(o.points) || 0;
          bonusStCertain = false;
          break;
        case 'episode':
        case 'graduation': {
          const c = state === 'episode' ? pc.episode : pc.graduation;
          bonusLeft = c.games;
          episodePaid = 0;
          episodeUnit = c.payout / c.games;
          episodeMax = c.payout; episodeFixed = false; episodeAfter = o.after === 'memory' ? 'memory' : null; episodeTier = null;
          break;
        }
        case 'st':
        case 'payout':
          stTier = ['normal', 'honor', 'special', 'ura'].includes(tierOpt) ? tierOpt : 'normal';
          stLeft = Number(o.stLeft) > 0 ? Math.floor(o.stLeft) : pc.st.games;
          holdLeft = state === 'st' && Number(o.holdLeft) > 0 ? Math.floor(o.holdLeft) : 0;
          drawIcons(stTier);
          if (o.icons && typeof o.icons === 'object') ['book', 'attend', 'retest'].forEach((k) => { if (k in o.icons) icons[k] = !!o.icons[k]; });
          if (state === 'st' && o.stPhase === 'kakusei' && !(Number(o.stLeft) > 0)) stLeft = pc.st.kakuseiGames; // 覚醒（残り3G）
          if (state === 'payout') {
            bonusLeft = pc.st.payoutGames;
            payoutAmount = Number(o.amount) > 0 ? Number(o.amount) : pc.st.payoutValues[0][0];
            payoutPaid = 0;
          }
          break;
        case 'memory':
          memoryLeft = pc.memory.games;
          memoryPoint = 0;
          memoryStage = 0;
          break;
        case 'flame':
          memoryStage = Math.max(0, Math.min(pc.memory.maxStage, Math.floor(Number(o.stage) || 0)));
          flameLeft = pc.flame.baseGames + pc.memory.flameExtra[memoryStage];
          break;
        default:
          break;
      }
      showHud();
      return true;
    },

    get debugging() { return debugging; },

    // 画面なし・待ち時間なしで1ゲーム進める（スペック校正用・テスト用）。戻り値は結果
    simulateSpin() {
      beginSpin();
      const result = draw.result;
      if (draw.pushOrder) { // 画面なしの校正用：navi に従う率 bell.followRate で、正しい／違う押し順を再現する
        const follow = chance(pc.bell.followRate, 'bellFollow');
        draw.pressed = follow ? draw.pushOrder.slice() : draw.pushOrder.slice().reverse();
        if (!follow && draw.pressed.every((v, i) => v === draw.pushOrder[i])) draw.pressed = [0, 1, 2].filter((v) => v !== draw.pushOrder[0]).concat(draw.pushOrder[0]);
        judgePush(draw);
      }
      if (mode === 'play') settlePlay(result);
      return result;
    },

    // 次の抽選で使う乱数を差し込む（テスト・校正用）。fn(tag) が 0〜1 を返す。null で Math.random に戻す
    setRandom(fn) {
      rng = fn || (() => Math.random());
    },

    // 今の状態での小役の成立確率の表（デバッグ用）
    getDrawTable() { return mode === 'play' ? playWeights() : Object.assign({}, config.weights[mode]); },

    pullLever() {
      if (flow === 'spinning') return; // 回転中・結果待ちのレバーは無視
      if (flow === 'result') view.reset();
      beginSpin();
      stopped = [false, false, false];
      flow = 'spinning';
      showHud(); // startSpin の時点で今回の pushOrder（レバー時に抽選済み）が HUD に入っている
      view.startSpin();
      // 押されなかったリールは一定時間で自動停止
      config.autoStopMs.forEach((ms, i) => {
        timers.push(setTimeout(() => game.pressStop(i), ms));
      });
    },

    pressStop(index) {
      if (flow !== 'spinning' || stopped[index]) return;
      stopped[index] = true;
      draw.pressed.push(index);
      view.stopReel(index, draw.symbols[index]);

      // 最初に止まった 2 本がどちらも 7 ならリーチ
      if (stoppedCount() === 2) {
        const bothSeven = stopped.every((s, i) => !s || draw.symbols[i] === '7');
        if (bothSeven) view.showReach();
      }

      if (stoppedCount() === 3) {
        clearTimers();
        const result = draw.result;
        if (draw.pushOrder) judgePush(draw);
        const demo = !!draw.demo || debugging;
        const small = mode === 'play' && result !== '777' && result !== '77BAR';
        const delay = small ? config.resultDelayMs.small : config.resultDelayMs.default;
        // 結果表示までの待ち（この間 flow は 'spinning' のままレバーを受け付けない）
        timers.push(setTimeout(() => {
          flow = 'result';
          // 配当・ポイント・抽選・状態遷移を済ませてから view に渡す
          if (mode === 'play') settlePlay(result);
          // 結果確定の記録（失敗してもゲームは止めない）
          try { Killslot.stats && Killslot.stats.record(result, { demo, mode }); } catch (e) { /* 無視 */ }
          view.showResult(result);
          showHud();
        }, delay));
      }
    },

    // 強制リセット：どの状態からでも待機画面に戻す。解除するのはデモ予約と再試験チャンスの権利だけで、
    // 遊戯の状態・周期・ポイント・メダル・設定は消さない
    reset() {
      clearTimers();
      draw = null;
      stopped = [false, false, false];
      forced = null;
      retestBonus = false;
      flow = 'idle';
      event = null; // 突入・終了カードの再表示を防ぐ
      stResult = null;
      view.reset();
      showHud();
    },

    // デモモード：次の1回の抽選だけ固定する（両モード共通）。使う前に同じ結果をもう一度指定すると解除
    setForced(result) {
      forced = forced === result ? null : result;
      console.log('[game] demo mode:', forced || 'off');
    },
  };

  setting = loadSetting();
  game.resetPlay();
  return game;
};

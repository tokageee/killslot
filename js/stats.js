// 【担当 A】結果の記録と集計。localStorage（killslot:plays:v1）に {result, at, demo?} を追記する。
// localStorage が使えない環境（file:// 等）でも例外を外に出さず、ゲームを止めない。
window.Killslot = window.Killslot || {};

Killslot.stats = (function () {
  const KEY = 'killslot:plays:v1';

  function load() {
    try {
      const list = JSON.parse(window.localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function save(list) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  function sameLocalDay(a, b) {
    return a.getFullYear() === b.getFullYear()
      && a.getMonth() === b.getMonth()
      && a.getDate() === b.getDate();
  }

  return {
    // 結果確定時に game.js から呼ぶ。demo は P/F のデモモード由来。
    record(result, { demo = false, mode = 'oneshot' } = {}) {
      try {
        const entry = { result, mode, at: new Date().toISOString() };
        if (demo) entry.demo = true;
        const list = load();
        list.push(entry);
        return save(list);
      } catch (e) {
        return false;
      }
    },

    // ローカルの今日の集計。デモは既定で除外、{includeDemo:true} で含める。
    // {mode:'oneshot'|'play'} でモード別に絞れる（mode のない古い記録は一発勝負扱い）。
    // pass は 777 のみ、fail は 77BAR のみ。小役・MISS は plays に入り pass/fail には入らない。
    today({ includeDemo = false, mode } = {}) {
      const now = new Date();
      let plays = 0;
      let pass = 0;
      let fail = 0;
      let book = 0;
      let attend = 0;
      let retest = 0;
      let miss = 0;
      for (const p of load()) {
        if (!p || (p.demo && !includeDemo)) continue;
        if (mode && (p.mode || 'oneshot') !== mode) continue;
        const at = new Date(p.at);
        if (isNaN(at) || !sameLocalDay(at, now)) continue;
        if (p.result === '777') pass++;
        else if (p.result === '77BAR') fail++;
        else if (p.result === 'BOOK3') book++;
        else if (p.result === 'ATTEND3') attend++;
        else if (p.result === 'RETEST3') retest++;
        else if (p.result === 'MISS') miss++;
        else continue;
        plays++;
      }
      return { plays, pass, fail, passRate: plays ? pass / plays : 0, book, attend, retest, miss };
    },

    // リセット用（キー入力には割り当てない）
    clear() {
      try {
        window.localStorage.removeItem(KEY);
        return true;
      } catch (e) {
        return false;
      }
    },
  };
})();

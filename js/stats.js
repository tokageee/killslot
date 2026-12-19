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
    record(result, { demo = false } = {}) {
      try {
        const entry = { result, at: new Date().toISOString() };
        if (demo) entry.demo = true;
        const list = load();
        list.push(entry);
        return save(list);
      } catch (e) {
        return false;
      }
    },

    // ローカルの今日の集計。デモは既定で除外、{includeDemo:true} で含める。
    today({ includeDemo = false } = {}) {
      const now = new Date();
      let plays = 0;
      let pass = 0;
      let fail = 0;
      for (const p of load()) {
        if (!p || (p.demo && !includeDemo)) continue;
        const at = new Date(p.at);
        if (isNaN(at) || !sameLocalDay(at, now)) continue;
        if (p.result === '777') pass++;
        else if (p.result === '77BAR') fail++;
        else continue;
        plays++;
      }
      return { plays, pass, fail, passRate: plays ? pass / plays : 0 };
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

// 【担当 A 用】画面なしで進行だけ確かめるための仮の view。
// URL に ?mock を付けると、本物の view の代わりにこれが使われる。
window.Killslot = window.Killslot || {};

Killslot.createMockView = function createMockView() {
  const log = (...args) => console.log('[mock view]', ...args);
  return {
    startSpin: () => log('startSpin()'),
    stopReel: (index, symbol) => log(`stopReel(${index}, '${symbol}')`),
    showReach: () => log('showReach()'),
    showResult: (result) => log(`showResult('${result}')`),
    reset: () => log('reset()'),
    showHud: (hud) => log('showHud()', JSON.stringify(hud)), // 任意（なくても game は動く）
  };
};

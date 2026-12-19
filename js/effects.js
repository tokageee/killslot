// 【担当 B】リーチ演出と、単位取得・落単の結果画面。
// 今は仮実装：メッセージを書き換えて body にクラスを付けるだけ。
window.Killslot = window.Killslot || {};

Killslot.effects = (function () {
  const STATE_CLASSES = ['is-reach', 'is-pass', 'is-fail'];

  function setMessage(text) {
    document.getElementById('message').textContent = text;
  }

  function setState(cls) {
    document.body.classList.remove(...STATE_CLASSES);
    if (cls) document.body.classList.add(cls);
  }

  return {
    reach() {
      setState('is-reach');
      setMessage('リーチ！ 君の成績は……');
    },
    result(result) {
      if (result === '777') {
        setState('is-pass');
        setMessage('単位取得！（S評価）');
      } else {
        setState('is-fail');
        setMessage('落単……来年またお会いしましょう');
      }
    },
    clear() {
      setState(null);
      setMessage('スペースキーでレバーを引く');
    },
  };
})();

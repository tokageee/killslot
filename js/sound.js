// 【担当 B】効果音。音声ファイルは使わず、Web Audio API でその場で合成する。
// M キーでミュート切り替え。音が出せない環境でも例外を外に出さない（ゲームは止めない）。
// JS のタイマーは使わない：繰り返し音はループ再生、遅れて鳴る音は AudioContext の時刻で予約する。
window.Killslot = window.Killslot || {};

Killslot.sound = (function () {
  const VOLUME = 0.45;        // 全体の音量
  const LANDING_S = 0.29;     // 絵柄が中央を通過するまで（reel.js の停止アニメーション。行き過ぎの頂点は約0.37秒だが、体感の着地は中央通過の約0.29秒）
  const SLIDE_LAND_S = 1.25;  // リーチ滑りで絵柄が中央に来るまで（reel.js の SLIDE_LAND）
  const CARD_S = 0.45;        // 成績通知書が出るまで（effects.js の CARD_DELAY_MS）
  const STAMP_S = CARD_S + 0.65; // スタンプが押されるまで（style.css の stamp-in）

  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let loops = {};             // 作った繰り返し音のバッファ
  let muted = false;
  let stopCount = 0;
  let bgmLevel = 0;           // 鳴らしている BGM の層の数（0 は無し）
  const groups = new Map();   // 'fx' | 'spin' | 'reach' | 'result' → { out, sources }

  // AudioContext は最初の操作で作る。使えなければ null
  function context() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!ctx) {
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor(); // 急な大音量を抑える
      comp.threshold.value = -18;
      comp.knee.value = 12;
      comp.ratio.value = 10;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state !== 'running') {
      // まだ一度も操作されていないなら鳴らさない（後でまとめて鳴るのを防ぐ）
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
      const p = ctx.resume();
      if (p) p.catch(() => {});
    }
    return ctx;
  }

  function group(name) {
    let g = groups.get(name);
    if (!g) {
      g = { out: ctx.createGain(), sources: new Set() };
      g.out.connect(master);
      groups.set(name, g);
    }
    return g;
  }

  // グループの音を at の時刻で止める（省略時は今すぐ）。予約中の音も鳴らなくなる
  function stopGroup(name, at) {
    const g = groups.get(name);
    if (!g) return;
    const t = at === undefined ? ctx.currentTime : at;
    g.out.gain.cancelScheduledValues(ctx.currentTime);
    g.out.gain.setTargetAtTime(0, t, 0.012);
    g.sources.forEach((s) => s.stop(t + 0.08));
    if (at === undefined) groups.delete(name); // 次に鳴らすときは作り直す
  }

  function launch(name, source, node, at, until) {
    const g = group(name);
    node.connect(g.out);
    g.sources.add(source);
    source.onended = () => {
      g.sources.delete(source);
      node.disconnect();
    };
    source.start(at);
    if (until) source.stop(until);
  }

  // 音量の形（すばやく立ち上がって消える）
  function envelope(at, dur, vol, attack) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    return gain;
  }

  function tone(name, at, { freq, to, dur, vol, type = 'sine', attack = 0.006 }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    const gain = envelope(at, dur, vol, attack);
    osc.connect(gain);
    launch(name, osc, gain, at, at + dur + 0.02);
  }

  function noise(name, at, { dur, vol, freq, filter = 'bandpass', q = 1 }) {
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const gain = envelope(at, dur, vol, 0.002);
    src.connect(f);
    f.connect(gain);
    launch(name, src, gain, at, at + dur + 0.02);
  }

  // seconds 秒の繰り返し音を、時刻 t の波形を返す関数から作って鳴らす
  function loop(name, at, seconds, wave) {
    if (!loops[name]) {
      const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = wave(i / ctx.sampleRate);
      loops[name] = buf;
    }
    const src = ctx.createBufferSource();
    src.buffer = loops[name];
    src.loop = true;
    const gain = ctx.createGain();
    src.connect(gain);
    launch(name, src, gain, at);
  }

  // start 秒に始まる減衰サイン波（ループ波形の部品）
  function pulse(t, start, freq, decay, vol) {
    const x = t - start;
    if (x < 0) return 0;
    return Math.sin(2 * Math.PI * freq * x) * Math.exp(-x / decay) * Math.min(1, x / 0.003) * vol;
  }

  const SOUNDS = {
    // レバー「ガチャッ」＋回っている間の刻み音
    spin(now) {
      stopAll();   // BGM は止めない
      stopCount = 0;
      noise('fx', now, { dur: 0.07, vol: 0.5, freq: 1800 });
      noise('fx', now + 0.09, { dur: 0.1, vol: 0.6, freq: 700 });
      tone('fx', now + 0.09, { freq: 160, to: 70, dur: 0.14, vol: 0.5, type: 'triangle' });
      loop('spin', now + 0.18, 0.08, (t) =>
        pulse(t, 0, 1250, 0.006, 0.13) + pulse(t, 0.04, 210, 0.012, 0.09));
    },

    // ボタンのクリック＋着地の「ドン」。止まるほど高く強く
    stop(now) {
      stopCount = Math.min(stopCount + 1, 3);
      const n = stopCount;
      const land = now + LANDING_S;
      noise('fx', now, { dur: 0.03, vol: 0.35, freq: 3200, q: 2 });
      tone('fx', land, { freq: 110 + n * 30, to: 45 + n * 8, dur: 0.22, vol: 0.45 + n * 0.12 });
      noise('fx', land, { dur: 0.09, vol: 0.18 + n * 0.05, freq: 320 + n * 120, filter: 'lowpass' });
      if (n === 3 && groups.has('spin')) stopGroup('spin', land);
    },

    // リーチ後の最後の1本：鼓動を止め、滑る間は段々上がる音、中央に来た瞬間に「ドン」
    slide(now) {
      stopGroup('reach');
      if (groups.has('spin')) stopGroup('spin');
      stopCount = 3;
      noise('fx', now, { dur: 0.03, vol: 0.35, freq: 3200, q: 2 });
      // 段々上がり、間隔はだんだん開く。最後は黙ってから「ドン」（777 でも落単でも同じ流れ）
      [[392, 0.08], [440, 0.19], [523, 0.31], [587, 0.45], [659, 0.61], [784, 0.8], [880, 1.02]].forEach(([freq, at], i) => {
        tone('fx', now + at, { freq, dur: 0.11, vol: 0.14 + i * 0.02, type: 'square', attack: 0.01 });
      });
      const land = now + SLIDE_LAND_S;
      tone('fx', land, { freq: 220, to: 40, dur: 0.4, vol: 0.85 });
      noise('fx', land, { dur: 0.14, vol: 0.4, freq: 700, filter: 'lowpass' });
    },

    // 心臓の鼓動＋控えめな警告音
    reach(now) {
      stopGroup('reach');
      loop('reach', now, 0.72, (t) =>
        pulse(t, 0, 72, 0.07, 0.5) + pulse(t, 0.17, 62, 0.07, 0.35) +
        pulse(t, 0.36, 880, 0.05, 0.09) + pulse(t, 0.54, 1175, 0.05, 0.09));
    },

    // ファンファーレ＋キラキラ
    pass(now) {
      stopForResult();
      const at = now + CARD_S;
      [[523, 0], [659, 0.11], [784, 0.22], [1047, 0.34]].forEach(([freq, d], i) => {
        const dur = i === 3 ? 0.8 : 0.16;
        tone('result', at + d, { freq, dur, vol: 0.22, type: 'square', attack: 0.01 });
        tone('result', at + d, { freq: freq / 2, dur, vol: 0.25, type: 'triangle' });
      });
      tone('result', at + 0.34, { freq: 1319, dur: 0.8, vol: 0.14, type: 'triangle' });
      for (let i = 0; i < 14; i++) {
        tone('result', at + 0.45 + i * 0.075, {
          freq: [2093, 2637, 3136, 3520, 4186][(i * 3) % 5], dur: 0.16, vol: 0.09,
        });
      }
      stamp(now + STAMP_S, 0.45);
    },

    // 下降するブザー＋重いスタンプ
    fail(now) {
      stopForResult();
      const at = now + CARD_S;
      [[233, 0, 0.24], [196, 0.26, 0.24], [155, 0.52, 0.8]].forEach(([freq, d, dur]) => {
        const to = dur > 0.5 ? freq * 0.6 : freq * 0.96;
        tone('result', at + d, { freq, to, dur, vol: 0.2, type: 'sawtooth', attack: 0.02 });
        tone('result', at + d, { freq: freq / 2, to: to / 2, dur, vol: 0.28, type: 'square', attack: 0.02 });
      });
      stamp(now + STAMP_S, 0.85);
      // 重いスタンプ：さらに低い一撃と地響き
      tone('result', now + STAMP_S, { freq: 70, to: 26, dur: 0.75, vol: 0.9 });
      noise('result', now + STAMP_S, { dur: 0.4, vol: 0.45, freq: 180, filter: 'lowpass' });
    },

    // ここから小役と MISS：通知書が出ないので、すぐ鳴る短い音だけ（スタンプ音なし）

    // 教科書：ページをめくる音＋やわらかい上昇音
    book(now) {
      stopForResult();
      noise('result', now, { dur: 0.1, vol: 0.3, freq: 3600, q: 0.7 });
      [523, 659].forEach((freq, i) => {
        tone('result', now + 0.08 + i * 0.08, { freq, dur: 0.18, vol: 0.2, attack: 0.02 });
      });
    },

    // 出席：「ピッ、ピッ」という軽い確認音
    attend(now) {
      stopForResult();
      tone('result', now, { freq: 880, dur: 0.07, vol: 0.26, type: 'triangle' });
      tone('result', now + 0.1, { freq: 1175, dur: 0.14, vol: 0.26, type: 'triangle' });
    },

    // 再試験：駆け上がる短い上昇音
    retest(now) {
      stopForResult();
      [440, 659, 880, 1109].forEach((freq, i) => {
        tone('result', now + i * 0.07, { freq, dur: i === 3 ? 0.25 : 0.08, vol: 0.18, type: 'square', attack: 0.01 });
      });
    },

    // 全科目チャンス：小役の3つを重ねたような短い音
    composite(now) {
      stopForResult();
      noise('result', now, { dur: 0.1, vol: 0.3, freq: 3600, q: 0.7 });
      [523, 659, 880, 1175].forEach((freq, i) => {
        tone('result', now + 0.06 + i * 0.07, { freq, dur: i === 3 ? 0.3 : 0.09, vol: 0.22, type: 'triangle' });
      });
    },

    // 全単位取得：777 のファンファーレに、駆け上がる前奏と締めの和音を足す
    allstar(now) {
      SOUNDS.pass(now);
      const at = now + CARD_S;
      [262, 330, 392, 523, 659, 784].forEach((freq, i) => {
        tone('result', now + i * 0.05, { freq, dur: 0.07, vol: 0.16, type: 'square', attack: 0.01 });
      });
      [1047, 1319, 1568, 2093].forEach((freq) => {
        tone('result', at + 1.25, { freq, dur: 1.1, vol: 0.1, type: 'square', attack: 0.02 });
      });
      stamp(at + 1.25, 0.6);
    },

    // ベル：「チン、チン」と響く2音
    bell(now) {
      stopForResult();
      [0, 0.13].forEach((d) => {
        tone('result', now + d, { freq: 1760, dur: 0.3, vol: 0.2, type: 'triangle' });
        tone('result', now + d, { freq: 2637, dur: 0.2, vol: 0.09 });
      });
    },

    // はずれ：短く低い音を1つ
    miss(now) {
      stopForResult();
      tone('result', now, { freq: 196, to: 165, dur: 0.16, vol: 0.3, type: 'triangle', attack: 0.01 });
    },

    // 状態の突入：短いファンファーレ＋スタンプ
    shiftStart(now) {
      stopForResult();
      const at = now + CARD_S;
      [523, 659, 784, 1047].forEach((freq, i) => {
        tone('result', at + i * 0.08, { freq, dur: i === 3 ? 0.45 : 0.1, vol: 0.2, type: 'square', attack: 0.01 });
      });
      stamp(now + STAMP_S, 0.5);
    },

    // 状態の終了：下がる2音＋軽いスタンプ
    shiftEnd(now) {
      stopForResult();
      const at = now + CARD_S;
      tone('result', at, { freq: 523, dur: 0.18, vol: 0.22, type: 'triangle' });
      tone('result', at + 0.18, { freq: 392, dur: 0.4, vol: 0.22, type: 'triangle' });
      stamp(now + STAMP_S, 0.3);
    },

    // STボーナス：すぐ鳴る上昇音
    stBonus(now) {
      stopForResult();
      [784, 988, 1175, 1568].forEach((freq, i) => {
        tone('result', now + i * 0.06, { freq, dur: i === 3 ? 0.25 : 0.07, vol: 0.18, type: 'square', attack: 0.01 });
      });
    },

    // STボーナスで残りゲーム数が伸びるとき
    stBonusUp(now) {
      SOUNDS.stBonus(now);
      // 数字が伸びる音（時刻は effects.js の COUNT に合わせる）：8刻み → 間 → 7刻み → 締め
      for (let i = 0; i < 8; i++) {
        tone('result', now + 0.42 + i * 0.07, { freq: 660 + i * 40, dur: 0.05, vol: 0.12, type: 'square' });
      }
      for (let i = 0; i < 7; i++) {
        tone('result', now + 1.5 + i * 0.09, { freq: 1100 + i * 90, dur: 0.06, vol: 0.15, type: 'square' });
      }
      tone('result', now + 2.13, { freq: 2093, dur: 0.45, vol: 0.2, type: 'triangle' });
    },

    // ST覚醒のカウントダウン：低い鼓動を1回
    count(now) {
      stopGroup('count');
      tone('count', now + 0.3, { freq: 98, to: 60, dur: 0.22, vol: 0.55 });
      tone('count', now + 0.3, { freq: 1480, dur: 0.08, vol: 0.12 });
    },

    // 周期スルー：短く下がる音
    cycleMiss(now) {
      stopForResult();
      tone('result', now, { freq: 330, to: 165, dur: 0.3, vol: 0.28, type: 'triangle', attack: 0.01 });
    },
  };

  // 状態ごとの短い旋律（音の並びはこのゲーム用）。[周波数, 開始秒, 長さ]
  function melody(at, notes, type, vol) {
    notes.forEach(([freq, d, dur]) => tone('result', at + d, { freq, dur, vol, type, attack: 0.01 }));
  }

  Object.assign(SOUNDS, {
    czStart(now) { stopForResult(); melody(now + CARD_S, [[440, 0, 0.1], [440, 0.14, 0.1], [587, 0.28, 0.3]], 'square', 0.18); stamp(now + STAMP_S, 0.4); },
    czWin(now) { stopForResult(); melody(now + CARD_S, [[587, 0, 0.09], [740, 0.09, 0.09], [880, 0.18, 0.09], [1175, 0.27, 0.5]], 'square', 0.18); stamp(now + STAMP_S, 0.5); },
    czLose(now) { stopForResult(); melody(now + CARD_S, [[349, 0, 0.2], [311, 0.22, 0.2], [262, 0.44, 0.45]], 'triangle', 0.24); stamp(now + STAMP_S, 0.3); },
    stStart(now) { stopForResult(); melody(now + CARD_S, [[392, 0, 0.12], [587, 0.12, 0.12], [784, 0.24, 0.12], [988, 0.36, 0.12], [1175, 0.48, 0.55]], 'sawtooth', 0.13); stamp(now + STAMP_S, 0.6); },
    memory(now) { stopForResult(); melody(now + CARD_S, [[659, 0, 0.45], [831, 0.22, 0.45], [988, 0.44, 0.45], [831, 0.66, 0.7]], 'sine', 0.24); stamp(now + STAMP_S, 0.25); },
    memoryStep(now) { stopForResult(); melody(now, [[988, 0, 0.18], [1319, 0.12, 0.4]], 'sine', 0.24); },
    flame(now) {
      stopForResult();
      noise('result', now + CARD_S, { dur: 0.7, vol: 0.35, freq: 500, filter: 'lowpass' });
      melody(now + CARD_S, [[147, 0, 0.5], [175, 0.2, 0.5], [220, 0.4, 0.7]], 'sawtooth', 0.2);
      stamp(now + STAMP_S, 0.7);
    },
    upper(now) {
      stopForResult();
      melody(now + CARD_S, [[523, 0, 0.1], [659, 0.08, 0.1], [784, 0.16, 0.1], [1047, 0.24, 0.1], [1319, 0.32, 0.1], [1568, 0.4, 0.8]], 'square', 0.16);
      melody(now + CARD_S, [[262, 0.4, 0.8], [392, 0.4, 0.8]], 'triangle', 0.2);
      stamp(now + STAMP_S, 0.8);
    },
    graduation(now) {
      stopForResult();
      melody(now + CARD_S, [[523, 0, 0.3], [659, 0.28, 0.3], [784, 0.56, 0.3], [698, 0.84, 0.3], [784, 1.12, 0.3], [1047, 1.4, 1.1]], 'triangle', 0.26);
      melody(now + CARD_S, [[262, 0, 0.8], [349, 0.84, 0.5], [262, 1.4, 1.1]], 'sine', 0.22);
      stamp(now + STAMP_S, 0.5);
    },
    // 止まる音：低い一撃のあと静かになる
    freeze(now) {
      stopForResult();
      duckBgm(now, 2.2);
      tone('result', now, { freq: 90, to: 24, dur: 1.2, vol: 0.9 });
      noise('result', now, { dur: 0.25, vol: 0.4, freq: 250, filter: 'lowpass' });
      tone('result', now + 1.4, { freq: 1760, dur: 0.5, vol: 0.15 });
    },
  });

  function stamp(at, vol) {
    tone('result', at, { freq: 130, to: 38, dur: 0.35, vol });
    noise('result', at, { dur: 0.12, vol: vol * 0.6, freq: 900, filter: 'lowpass' });
  }

  // 結果音の前に、繰り返し音と前の結果音を止める（着地の「ドン」は残す）
  function stopForResult() {
    ['spin', 'reach', 'result'].forEach((name) => stopGroup(name));
  }

  // 効果音を全部止める。BGM は状態に合わせて bgm() が切り替える
  function stopAll() {
    Array.from(groups.keys()).filter((name) => name !== 'bgm').forEach((name) => stopGroup(name));
  }

  // ST の BGM。1小節ぶん（8分音符×8）の波形を層ごとに作って重ねる。旋律はこのゲーム用
  const STEP = 0.24;
  const BGM_LAYERS = [
    // 1: 低音
    { notes: [110, 110, 165, 110, 131, 131, 196, 147], every: 1, decay: 0.09, vol: 0.11 },
    // 2: 分散和音
    { notes: [440, 523, 659, 523, 523, 659, 784, 587], every: 1, decay: 0.05, vol: 0.05 },
    // 3: 高い旋律（4分音符）
    { notes: [1319, 0, 1175, 0, 1568, 0, 1760, 0], every: 1, decay: 0.16, vol: 0.045 },
    // 4: 刻み（16分音符）
    { notes: [2637, 3136, 2637, 3520, 2637, 3136, 2637, 4186], every: 0.5, decay: 0.012, vol: 0.05 },
  ];

  function bgmBuffer(i) {
    const key = `bgm${i}`;
    if (!loops[key]) {
      const layer = BGM_LAYERS[i];
      const step = STEP * layer.every;
      const count = Math.round(1 / layer.every) * layer.notes.length;
      const buf = ctx.createBuffer(1, Math.round(ctx.sampleRate * STEP * 8), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let n = 0; n < count; n++) {
        const freq = layer.notes[n % layer.notes.length];
        if (!freq) continue;
        const start = Math.round(ctx.sampleRate * n * step);
        const end = Math.min(data.length, start + Math.round(ctx.sampleRate * step));
        for (let j = start; j < end; j++) data[j] += pulse((j - start) / ctx.sampleRate, 0, freq, layer.decay, layer.vol);
      }
      loops[key] = buf;
    }
    return loops[key];
  }

  function setBgm(level) {
    if (level === bgmLevel) return;
    if (ctx) stopGroup('bgm');
    bgmLevel = 0;
    if (!level || !context()) return; // まだ鳴らせなければ、次の呼び出しでやり直す
    bgmLevel = level;
    const at = ctx.currentTime + 0.1;
    for (let i = 0; i < Math.min(level, BGM_LAYERS.length); i++) {
      const src = ctx.createBufferSource();
      src.buffer = bgmBuffer(i);
      src.loop = true;
      const gain = ctx.createGain();
      src.connect(gain);
      launch('bgm', src, gain, at);
    }
  }

  // BGM を seconds 秒だけ黙らせる（フリーズ用）
  function duckBgm(now, seconds) {
    const g = groups.get('bgm');
    if (!g) return;
    g.out.gain.setTargetAtTime(0, now, 0.02);
    g.out.gain.setTargetAtTime(1, now + seconds, 0.2);
  }

  function setMuted(value) {
    muted = value;
    const badge = document.getElementById('mute');
    if (badge) badge.hidden = !muted;
    if (master) master.gain.setValueAtTime(muted ? 0 : VOLUME, ctx.currentTime);
  }

  // 音の失敗でゲームを止めない
  function safely(fn) {
    try {
      fn();
    } catch (e) {
      console.debug('[sound]', e);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    safely(() => {
      context(); // 最初の操作で AudioContext を用意する
      if (e.key === 'm' || e.key === 'M') setMuted(!muted);
    });
  });
  window.addEventListener('pointerdown', () => safely(context));

  // 告知の前兆：2音のチャイム（このゲーム用の音）。結果音に止められないよう別の組にする
  SOUNDS.omen = function omen(now) {
    stopGroup('omen');
    tone('omen', now, { freq: 932, dur: 0.55, vol: 0.24, type: 'triangle' });
    tone('omen', now + 0.42, { freq: 740, dur: 0.7, vol: 0.24, type: 'triangle' });
  };

  return {
    // delay: 秒だけ後ろにずらして鳴らす
    play(name, delay) {
      safely(() => {
        if (SOUNDS[name] && context()) SOUNDS[name](ctx.currentTime + (delay || 0));
      });
    },
    bgm(level) {
      safely(() => setBgm(level));
    },
    stopAll() {
      safely(() => {
        stopCount = 0;
        if (ctx) stopAll();
      });
    },
  };
})();

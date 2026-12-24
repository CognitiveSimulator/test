// 《代号：星界秘匣》Web Audio 合成音效 (节流 + 7阶音调爬升, 对齐 18 §7.2)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  let ctx = null;
  let lastPlay = {};
  let castChain = 0;
  let lastCastTime = 0;

  // 7阶五声音阶半音频率倍率
  const PITCH_STEPS = [1.0, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888];

  function ensureCtx() {
    if (!ctx) {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function isMuted() {
    const s = ASTRAL.SaveManager && ASTRAL.SaveManager.settings;
    return !!(s && s.muted);
  }

  function vol() {
    const s = ASTRAL.SaveManager && ASTRAL.SaveManager.settings;
    return s && typeof s.masterVolume === 'number' ? s.masterVolume : 0.7;
  }

  function throttled(key, minMs) {
    const now = performance.now();
    if (lastPlay[key] && now - lastPlay[key] < minMs) return true;
    lastPlay[key] = now;
    return false;
  }

  function tone(freq, dur, type, gainVal, slideTo) {
    if (isMuted()) return;
    const ac = ensureCtx();
    if (!ac) return;
    const g = gainVal * vol();
    if (g <= 0.001) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + dur);
    amp.gain.setValueAtTime(g, now);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(amp);
    amp.connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  const Audio = {
    hit(isCrit) {
      if (throttled('hit', 78)) return;
      if (isCrit) tone(560, 0.09, 'sawtooth', 0.09, 260);
      else tone(230, 0.055, 'triangle', 0.06, 120);
    },
    cast(isEcho) {
      if (throttled('cast', 105)) return;
      const now = performance.now();
      if (now - lastCastTime < 800) castChain = Math.min(PITCH_STEPS.length - 1, castChain + 1);
      else castChain = 0;
      lastCastTime = now;
      const mult = PITCH_STEPS[castChain];
      tone(340 * mult, isEcho ? 0.14 : 0.11, isEcho ? 'sine' : 'triangle', 0.11, 520 * mult);
    },
    hurt() {
      if (throttled('hurt', 160)) return;
      tone(150, 0.16, 'sawtooth', 0.14, 70);
    },
    shieldBlock() {
      if (throttled('shield', 95)) return;
      tone(680, 0.08, 'sine', 0.08, 920);
    },
    coin() {
      if (throttled('coin', 70)) return;
      tone(880, 0.07, 'sine', 0.07, 1320);
    },
    buy() {
      tone(520, 0.08, 'triangle', 0.11, 780);
      setTimeout(() => tone(780, 0.1, 'sine', 0.1, 1040), 55);
    },
    expand() {
      tone(440, 0.1, 'triangle', 0.11, 660);
      setTimeout(() => tone(660, 0.12, 'sine', 0.11, 880), 70);
    },
    portalOpen() {
      tone(330, 0.25, 'sine', 0.14, 660);
      setTimeout(() => tone(495, 0.3, 'triangle', 0.12, 990), 120);
    },
    bossSpawn() {
      tone(130, 0.35, 'sawtooth', 0.16, 85);
      setTimeout(() => tone(195, 0.3, 'sawtooth', 0.14, 110), 140);
    },
    error() {
      if (throttled('err', 140)) return;
      tone(180, 0.1, 'square', 0.07, 130);
    },
  };

  ASTRAL.Audio = Audio;
})(window);

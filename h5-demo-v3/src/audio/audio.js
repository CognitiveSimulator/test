// Procedural Web Audio Synthesizer — Astral Brass & Velvet Grimoire
// Zero external audio files. Graceful no-op when AudioContext is unavailable or muted.

const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19];

function semiToRatio(semi) {
  return Math.pow(2, semi / 12);
}

export function createAudioEngine(initialOpts = {}) {
  let muted = Boolean(initialOpts.muted ?? false);
  let volume = clamp01(initialOpts.volume ?? 0.65);

  let ctx = null;
  let masterGain = null;
  let noiseBuffer = null;

  const lastPlayedAt = new Map();
  let castComboStep = 0;
  let lastCastMs = 0;
  let coinComboStep = 0;
  let lastCoinMs = 0;
  let killStreakStep = 0;
  let lastKillMs = 0;

  function clamp01(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0.65;
    return Math.max(0, Math.min(1, n));
  }

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function getAudioContextCtor() {
    if (typeof globalThis === 'undefined') return null;
    return globalThis.AudioContext || globalThis.webkitAudioContext || null;
  }

  function ensureContext() {
    if (muted || volume <= 0.001) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;

    try {
      if (!ctx) {
        ctx = new Ctor();
        const comp = typeof ctx.createDynamicsCompressor === 'function'
          ? ctx.createDynamicsCompressor()
          : null;
        masterGain = ctx.createGain();
        masterGain.gain.value = volume;

        if (comp) {
          comp.threshold.value = -14;
          comp.knee.value = 18;
          comp.ratio.value = 6;
          comp.attack.value = 0.004;
          comp.release.value = 0.12;
          masterGain.connect(comp);
          comp.connect(ctx.destination);
        } else {
          masterGain.connect(ctx.destination);
        }

        // Prebuild 0.6s white noise buffer for tactile bursts
        const sr = ctx.sampleRate || 44100;
        const len = Math.floor(sr * 0.6);
        noiseBuffer = ctx.createBuffer(1, len, sr);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }

      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function throttle(key, minGapMs) {
    const t = nowMs();
    const prev = lastPlayedAt.get(key) || 0;
    if (t - prev < minGapMs) return true;
    lastPlayedAt.set(key, t);
    return false;
  }

  // Primitive helpers
  function tone({
    type = 'triangle',
    freq = 440,
    endFreq = null,
    startOffset = 0,
    duration = 0.12,
    gain = 0.22,
    attack = 0.006,
    detune = 0,
  }) {
    if (!ctx || !masterGain) return;
    const t0 = ctx.currentTime + startOffset;
    const t1 = t0 + Math.max(0.015, duration);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t1);
    }
    if (detune) osc.detune.setValueAtTime(detune, t0);

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(attack, duration * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t1 + 0.01);
  }

  function noise({
    startOffset = 0,
    duration = 0.08,
    gain = 0.16,
    filterType = 'bandpass',
    freq = 1200,
    endFreq = null,
    q = 1.6,
  }) {
    if (!ctx || !masterGain || !noiseBuffer) return;
    const t0 = ctx.currentTime + startOffset;
    const t1 = t0 + Math.max(0.015, duration);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, freq), t0);
    if (endFreq != null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t1);
    }
    filter.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.008, duration * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t1);

    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t1 + 0.01);
  }

  // -------------------------------------------------------------------------
  // SFX CATALOG
  // -------------------------------------------------------------------------
  function playEvent(eventName, opts = {}) {
    if (!ensureContext()) return;
    const ev = String(eventName || '').toLowerCase();

    switch (ev) {
      case 'weapon_hit': {
        if (throttle('weapon_hit', 45)) return;
        const crit = Boolean(opts.crit);
        const jitter = 0.94 + Math.random() * 0.12;
        tone({
          type: 'triangle',
          freq: (crit ? 320 : 210) * jitter,
          endFreq: 78,
          duration: crit ? 0.095 : 0.07,
          gain: crit ? 0.24 : 0.16,
          attack: 0.003,
        });
        noise({
          duration: 0.045,
          gain: crit ? 0.15 : 0.09,
          filterType: 'bandpass',
          freq: (crit ? 2600 : 1700) * jitter,
          q: 1.8,
        });
        if (crit) {
          tone({
            type: 'sine',
            freq: 1180 * jitter,
            endFreq: 1620,
            duration: 0.09,
            gain: 0.12,
            attack: 0.002,
          });
        }
        break;
      }

      case 'card_draw': {
        if (throttle('card_draw', 35)) return;
        noise({
          duration: 0.075,
          gain: 0.11,
          filterType: 'bandpass',
          freq: 950,
          endFreq: 2400,
          q: 2.2,
        });
        tone({
          type: 'sine',
          freq: 520,
          endFreq: 690,
          duration: 0.055,
          gain: 0.06,
        });
        break;
      }

      case 'card_cast': {
        if (throttle('card_cast', 40)) return;
        const t = nowMs();
        if (opts.combo != null) {
          castComboStep = Math.max(0, Math.min(PENTATONIC_SEMITONES.length - 1, Math.floor(opts.combo)));
        } else if (t - lastCastMs < 1850) {
          castComboStep = Math.min(PENTATONIC_SEMITONES.length - 1, castComboStep + 1);
        } else {
          castComboStep = 0;
        }
        lastCastMs = t;

        const base = opts.cardType === 'power' ? 392 : opts.cardType === 'skill' ? 440 : 349.23;
        const mult = semiToRatio(PENTATONIC_SEMITONES[castComboStep]);
        const f = base * mult;

        tone({ type: 'triangle', freq: f, endFreq: f * 1.04, duration: 0.16, gain: 0.2, attack: 0.004 });
        tone({ type: 'sine', freq: f * 1.5, duration: 0.19, gain: 0.11, startOffset: 0.025 });
        if (opts.cardType === 'power') {
          tone({ type: 'sine', freq: f * 2, duration: 0.34, gain: 0.12, startOffset: 0.05 });
        }
        break;
      }

      case 'card_exhaust': {
        if (throttle('card_exhaust', 50)) return;
        noise({
          duration: 0.19,
          gain: 0.16,
          filterType: 'highpass',
          freq: 1400,
          endFreq: 4200,
          q: 1.2,
        });
        tone({
          type: 'sawtooth',
          freq: 360,
          endFreq: 110,
          duration: 0.18,
          gain: 0.1,
        });
        break;
      }

      case 'card_discard': {
        if (throttle('card_discard', 40)) return;
        noise({
          duration: 0.08,
          gain: 0.1,
          filterType: 'bandpass',
          freq: 1800,
          endFreq: 620,
          q: 1.8,
        });
        break;
      }

      case 'shuffle':
      case 'card_shuffle': {
        if (throttle('card_shuffle', 120)) return;
        for (let i = 0; i < 4; i++) {
          noise({
            startOffset: i * 0.042,
            duration: 0.045,
            gain: 0.12,
            filterType: 'bandpass',
            freq: 1100 + i * 320,
            q: 2.5,
          });
        }
        tone({
          type: 'triangle',
          freq: 587.33,
          endFreq: 880,
          startOffset: 0.14,
          duration: 0.16,
          gain: 0.11,
        });
        break;
      }

      case 'coin_pickup': {
        if (throttle('coin_pickup', 38)) return;
        const t = nowMs();
        if (t - lastCoinMs < 650) {
          coinComboStep = Math.min(6, coinComboStep + 1);
        } else {
          coinComboStep = 0;
        }
        lastCoinMs = t;
        const lift = semiToRatio(coinComboStep);
        tone({ type: 'sine', freq: 1318.5 * lift, duration: 0.075, gain: 0.12, attack: 0.002 });
        tone({ type: 'sine', freq: 1760 * lift, startOffset: 0.04, duration: 0.1, gain: 0.11, attack: 0.002 });
        break;
      }

      case 'chest_open': {
        const rarity = String(opts.rarity || 'white').toLowerCase();
        // Tactile latch click
        noise({ duration: 0.04, gain: 0.12, filterType: 'bandpass', freq: 1400, q: 2.0 });

        if (rarity === 'red' || rarity === 'legendary') {
          const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
          notes.forEach((f, idx) => {
            tone({
              type: idx < 3 ? 'triangle' : 'sine',
              freq: f,
              startOffset: 0.03 + idx * 0.058,
              duration: 0.42,
              gain: 0.16,
            });
          });
          tone({ type: 'triangle', freq: 261.63, startOffset: 0.03, duration: 0.55, gain: 0.15 });
        } else if (rarity === 'green' || rarity === 'uncommon') {
          const notes = [523.25, 659.25, 783.99, 1174.66];
          notes.forEach((f, idx) => {
            tone({
              type: 'triangle',
              freq: f,
              startOffset: 0.02 + idx * 0.055,
              duration: 0.3,
              gain: 0.15,
            });
          });
        } else {
          const notes = [587.33, 739.99, 880];
          notes.forEach((f, idx) => {
            tone({
              type: 'sine',
              freq: f,
              startOffset: 0.02 + idx * 0.05,
              duration: 0.22,
              gain: 0.14,
            });
          });
        }
        break;
      }

      case 'level_up': {
        const arp = [440, 554.37, 659.25, 880, 1108.73];
        arp.forEach((f, idx) => {
          tone({
            type: idx % 2 === 0 ? 'triangle' : 'sine',
            freq: f,
            startOffset: idx * 0.065,
            duration: 0.34,
            gain: 0.17,
          });
        });
        tone({ type: 'sine', freq: 220, duration: 0.55, gain: 0.14 });
        break;
      }

      case 'portal_open': {
        noise({
          duration: 0.45,
          gain: 0.14,
          filterType: 'bandpass',
          freq: 320,
          endFreq: 1850,
          q: 3.0,
        });
        [293.66, 440, 587.33, 880].forEach((f, i) => {
          tone({
            type: 'sine',
            freq: f,
            endFreq: f * 1.03,
            startOffset: i * 0.045,
            duration: 0.55,
            gain: 0.14,
            attack: 0.04,
          });
        });
        break;
      }

      case 'boss_summon': {
        tone({ type: 'sawtooth', freq: 110, endFreq: 73.42, duration: 0.65, gain: 0.2, attack: 0.03 });
        tone({ type: 'sawtooth', freq: 164.81, endFreq: 110, duration: 0.65, gain: 0.14, detune: 8, attack: 0.04 });
        tone({ type: 'triangle', freq: 55, endFreq: 41.2, duration: 0.72, gain: 0.24, attack: 0.02 });
        noise({ duration: 0.35, gain: 0.16, filterType: 'lowpass', freq: 900, endFreq: 180, q: 1.5 });
        break;
      }

      case 'player_hit': {
        if (throttle('player_hit', 80)) return;
        tone({ type: 'sawtooth', freq: 155, endFreq: 52, duration: 0.16, gain: 0.24, attack: 0.003 });
        noise({ duration: 0.11, gain: 0.18, filterType: 'lowpass', freq: 720, endFreq: 200 });
        break;
      }

      case 'campfire_upgrade': {
        // Metallic anvil ring + bright spark partials
        tone({ type: 'triangle', freq: 880, endFreq: 868, duration: 0.36, gain: 0.2, attack: 0.002 });
        tone({ type: 'sine', freq: 1318.5, duration: 0.32, gain: 0.14, attack: 0.002 });
        tone({ type: 'sine', freq: 2489, duration: 0.22, gain: 0.1, attack: 0.002 });
        noise({ startOffset: 0.05, duration: 0.16, gain: 0.1, filterType: 'highpass', freq: 2400 });
        break;
      }

      case 'campfire_rest': {
        [329.63, 440, 523.25].forEach((f, i) => {
          tone({ type: 'sine', freq: f, startOffset: i * 0.08, duration: 0.36, gain: 0.13, attack: 0.03 });
        });
        break;
      }

      case 'loot_pick': {
        tone({ type: 'triangle', freq: 659.25, duration: 0.14, gain: 0.16, attack: 0.003 });
        tone({ type: 'sine', freq: 987.77, startOffset: 0.045, duration: 0.2, gain: 0.14, attack: 0.003 });
        break;
      }

      case 'pause': {
        if (throttle('pause', 40)) return;
        tone({ type: 'sine', freq: 420, endFreq: 310, duration: 0.06, gain: 0.1, attack: 0.003 });
        break;
      }

      case 'ui_click': {
        if (throttle('ui_click', 25)) return;
        tone({ type: 'triangle', freq: 840, endFreq: 540, duration: 0.032, gain: 0.11, attack: 0.002 });
        break;
      }

      case 'skill_slash': {
        if (throttle('skill_slash', 45)) return;
        const j = 0.92 + Math.random() * 0.16;
        noise({ duration: 0.095, gain: 0.16, filterType: 'bandpass', freq: 2400 * j, endFreq: 900, q: 1.8 });
        tone({ type: 'sawtooth', freq: 520 * j, endFreq: 190, duration: 0.085, gain: 0.11, attack: 0.003 });
        tone({ type: 'sine', freq: 1480 * j, endFreq: 980, duration: 0.07, gain: 0.07, attack: 0.002 });
        break;
      }

      case 'skill_slam': {
        if (throttle('skill_slam', 65)) return;
        const j = 0.94 + Math.random() * 0.12;
        tone({ type: 'triangle', freq: 145 * j, endFreq: 42, duration: 0.22, gain: 0.28, attack: 0.003 });
        tone({ type: 'sine', freq: 92 * j, endFreq: 36, duration: 0.26, gain: 0.22, attack: 0.003 });
        noise({ duration: 0.13, gain: 0.19, filterType: 'lowpass', freq: 1100, endFreq: 220, q: 1.2 });
        break;
      }

      case 'skill_lightning': {
        if (throttle('skill_lightning', 60)) return;
        const j = 0.92 + Math.random() * 0.16;
        noise({ duration: 0.14, gain: 0.18, filterType: 'highpass', freq: 2200 * j, endFreq: 4800, q: 1.5 });
        tone({ type: 'sawtooth', freq: 980 * j, endFreq: 180, duration: 0.12, gain: 0.13, attack: 0.002 });
        tone({ type: 'triangle', freq: 160, endFreq: 55, startOffset: 0.02, duration: 0.18, gain: 0.16 });
        break;
      }

      case 'skill_magic': {
        if (throttle('skill_magic', 55)) return;
        const j = 0.95 + Math.random() * 0.1;
        tone({ type: 'sine', freq: 523.25 * j, endFreq: 783.99 * j, duration: 0.18, gain: 0.16, attack: 0.005 });
        tone({ type: 'triangle', freq: 659.25 * j, endFreq: 1046.5 * j, startOffset: 0.025, duration: 0.2, gain: 0.12 });
        noise({ duration: 0.1, gain: 0.09, filterType: 'bandpass', freq: 1800, endFreq: 3200, q: 2.2 });
        break;
      }

      case 'skill_ultimate': {
        if (throttle('skill_ultimate', 120)) return;
        tone({ type: 'triangle', freq: 165, endFreq: 38, duration: 0.36, gain: 0.32, attack: 0.004 });
        tone({ type: 'sawtooth', freq: 220, endFreq: 110, duration: 0.28, gain: 0.15, attack: 0.005 });
        noise({ duration: 0.22, gain: 0.22, filterType: 'bandpass', freq: 1400, endFreq: 260, q: 1.1 });
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          tone({ type: 'sine', freq: f, startOffset: 0.03 + idx * 0.035, duration: 0.28, gain: 0.12, attack: 0.004 });
        });
        break;
      }

      case 'skill_summon': {
        if (throttle('skill_summon', 65)) return;
        [587.33, 880, 1174.66].forEach((f, idx) => {
          tone({ type: 'sine', freq: f, startOffset: idx * 0.035, duration: 0.18, gain: 0.13, attack: 0.004 });
        });
        break;
      }

      case 'skill_shield': {
        if (throttle('skill_shield', 55)) return;
        tone({ type: 'sine', freq: 523.25, endFreq: 659.25, duration: 0.16, gain: 0.15, attack: 0.003 });
        tone({ type: 'triangle', freq: 1046.5, duration: 0.14, gain: 0.09, startOffset: 0.015 });
        break;
      }

      case 'skill_buff': {
        if (throttle('skill_buff', 65)) return;
        tone({ type: 'triangle', freq: 392, endFreq: 784, duration: 0.18, gain: 0.15, attack: 0.006 });
        tone({ type: 'sine', freq: 587.33, endFreq: 1174.66, startOffset: 0.03, duration: 0.18, gain: 0.11 });
        break;
      }

      case 'skill_power': {
        if (throttle('skill_power', 110)) return;
        [329.63, 440, 659.25, 880].forEach((f, idx) => {
          tone({ type: idx < 2 ? 'triangle' : 'sine', freq: f, startOffset: idx * 0.048, duration: 0.34, gain: 0.15, attack: 0.008 });
        });
        break;
      }

      case 'enemy_kill': {
        if (throttle('enemy_kill', 38)) return;
        const t = nowMs();
        if (t - lastKillMs < 750) {
          killStreakStep = Math.min(PENTATONIC_SEMITONES.length - 1, killStreakStep + 1);
        } else {
          killStreakStep = 0;
        }
        lastKillMs = t;
        const lift = semiToRatio(PENTATONIC_SEMITONES[killStreakStep]);
        const big = Boolean(opts.elite || opts.boss);
        // Punchy pop + ascending pentatonic kill chime for 割草 momentum
        tone({ type: 'triangle', freq: (big ? 160 : 220) * (0.95 + Math.random() * 0.1), endFreq: 62, duration: big ? 0.16 : 0.085, gain: big ? 0.25 : 0.17, attack: 0.002 });
        tone({ type: 'sine', freq: 440 * lift, endFreq: 520 * lift, duration: 0.09, gain: 0.11, attack: 0.002 });
        noise({ duration: big ? 0.11 : 0.055, gain: big ? 0.16 : 0.1, filterType: 'bandpass', freq: 1900 * lift, q: 1.6 });
        if (opts.boss) {
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            tone({ type: 'triangle', freq: f, startOffset: 0.04 + idx * 0.06, duration: 0.4, gain: 0.16 });
          });
        }
        break;
      }

      default:
        break;
    }
  }

  return {
    play(eventName, opts) {
      try {
        playEvent(eventName, opts);
      } catch {
        // Always stay non-fatal
      }
    },
    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.015);
      }
    },
    setVolume(nextVolume) {
      volume = clamp01(nextVolume);
      if (masterGain && ctx && !muted) {
        masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.015);
      }
    },
    isMuted() {
      return muted;
    },
    getVolume() {
      return volume;
    },
    unlock() {
      ensureContext();
    },
  };
}

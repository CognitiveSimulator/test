/**
 * Tactile Paper-Craft & Brass Tabletop Web Audio Synthesizer
 * 100% procedural Web Audio API — zero external samples, safe no-op in Node/headless.
 * Features pitch-climbing pentatonic skill cast cascade & high-frequency spam throttling.
 */

const PENTATONIC_HZ = Object.freeze([
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.00, // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
  1760.00, // A6
]);

function clamp01(v, fallback = 1) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function getAudioContextCtor() {
  if (typeof globalThis === 'undefined') return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

export function createAudioEngine(initialOpts = {}) {
  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let uiGain = null;
  let noiseBuffer = null;

  let volumes = {
    master: clamp01(initialOpts.master, 0.75),
    sfx: clamp01(initialOpts.sfx, 0.85),
    ui: clamp01(initialOpts.ui, 0.8),
  };
  let muted = Boolean(initialOpts.muted);

  // Throttling & cascade state
  const lastPlayedMs = new Map();
  let castCascadeStep = 0;
  let lastCastMs = 0;
  let activeVoices = 0;
  const MAX_VOICES = 18;

  function syncGains() {
    if (!ctx || !masterGain || !sfxGain || !uiGain) return;
    const now = ctx.currentTime;
    const m = muted ? 0 : volumes.master;
    masterGain.gain.setTargetAtTime(m, now, 0.015);
    sfxGain.gain.setTargetAtTime(volumes.sfx, now, 0.015);
    uiGain.gain.setTargetAtTime(volumes.ui, now, 0.015);
  }

  function ensureNoiseBuffer() {
    if (!ctx || noiseBuffer) return noiseBuffer;
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish cotton paper rustle spectrum
      last = (last + 0.14 * white) / 1.14;
      data[i] = last * 2.2;
    }
    noiseBuffer = buffer;
    return noiseBuffer;
  }

  function unlock() {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return false;
    try {
      if (!ctx) {
        ctx = new Ctor();
        masterGain = ctx.createGain();
        sfxGain = ctx.createGain();
        uiGain = ctx.createGain();
        sfxGain.connect(masterGain);
        uiGain.connect(masterGain);
        masterGain.connect(ctx.destination);
        syncGains();
      }
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function canTrigger(throttleKey, minIntervalMs) {
    if (activeVoices >= MAX_VOICES) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = lastPlayedMs.has(throttleKey) ? lastPlayedMs.get(throttleKey) : -Infinity;
    if (now - prev < minIntervalMs) return false;
    lastPlayedMs.set(throttleKey, now);
    return true;
  }

  function trackVoice(durationSec) {
    activeVoices++;
    setTimeout(() => {
      activeVoices = Math.max(0, activeVoices - 1);
    }, Math.max(20, Math.ceil(durationSec * 1000) + 30));
  }

  function playTone({
    bus = 'sfx',
    type = 'triangle',
    freq = 440,
    endFreq = null,
    attack = 0.004,
    decay = 0.12,
    gain = 0.2,
    delay = 0,
  }) {
    if (!ctx) return;
    const targetBus = bus === 'ui' ? uiGain : sfxGain;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + decay);
    }

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);

    osc.connect(g);
    g.connect(targetBus);

    osc.start(t0);
    osc.stop(t0 + attack + decay + 0.02);
    trackVoice(delay + attack + decay);
  }

  function playPaperNoise({ bus = 'ui', highpass = 1400, bandpass = null, duration = 0.065, gain = 0.14, delay = 0 }) {
    if (!ctx) return;
    const buf = ensureNoiseBuffer();
    if (!buf) return;
    const targetBus = bus === 'ui' ? uiGain : sfxGain;
    const t0 = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    if (bandpass) {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(bandpass, t0);
      filter.Q.setValueAtTime(1.4, t0);
    } else {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(highpass, t0);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(targetBus);

    src.start(t0);
    src.stop(t0 + duration + 0.02);
    trackVoice(delay + duration);
  }

  function play(eventName, payload = {}) {
    if (muted || volumes.master <= 0.001) return;
    if (!ctx && !unlock()) return;
    if (!ctx || ctx.state === 'suspended') return;

    const ev = String(eventName || '').trim().toLowerCase();
    const jitter = () => 0.96 + Math.random() * 0.08;

    // 1. Crisp woodblock weapon taps & hits
    if (
      ev === 'weapon_melee' ||
      ev === 'weapon_ranged' ||
      ev === 'weapon_fire' ||
      ev === 'weapon_hit' ||
      ev === 'hit' ||
      ev === 'bow' ||
      ev === 'wand' ||
      ev === 'sword' ||
      ev === 'dagger' ||
      ev === 'crossbow'
    ) {
      if (!canTrigger('weapon', 38)) return;
      const isCrit = Boolean(payload.isCrit || payload.crit);
      const baseHz =
        ev === 'sword' || ev === 'weapon_melee'
          ? 290
          : ev === 'wand'
            ? 540
            : ev === 'dagger'
              ? 660
              : 430;
      playTone({
        bus: 'sfx',
        type: 'triangle',
        freq: baseHz * jitter(),
        endFreq: baseHz * 0.55,
        attack: 0.002,
        decay: 0.055,
        gain: isCrit ? 0.2 : 0.14,
      });
      if (isCrit) {
        playTone({
          bus: 'sfx',
          type: 'sine',
          freq: 1480 * jitter(),
          endFreq: 1920,
          attack: 0.002,
          decay: 0.08,
          gain: 0.14,
        });
      }
      return;
    }

    if (ev === 'crit') {
      if (!canTrigger('crit', 55)) return;
      playTone({ bus: 'sfx', type: 'triangle', freq: 520 * jitter(), endFreq: 260, decay: 0.06, gain: 0.18 });
      playTone({ bus: 'sfx', type: 'sine', freq: 1560 * jitter(), endFreq: 2040, decay: 0.09, gain: 0.16 });
      return;
    }

    // 2. Pitch-climbing marimba / bell skill cast cascade (strictly throttled)
    if (ev === 'skill_cast' || ev === 'slot_fire' || ev === 'cast' || ev === 'multicast') {
      if (!canTrigger('cast', 48)) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastCastMs > 1250) {
        castCascadeStep = 0;
      } else {
        castCascadeStep = Math.min(PENTATONIC_HZ.length - 1, castCascadeStep + 1);
      }
      lastCastMs = now;
      const explicitStep = payload.cascadeIndex ?? payload.pitchStep;
      const step = Number.isInteger(explicitStep) && explicitStep > 0
        ? Math.max(0, Math.min(PENTATONIC_HZ.length - 1, explicitStep))
        : castCascadeStep;
      const note = PENTATONIC_HZ[step];
      // Warm wooden marimba body + glassy celesta overtone
      playTone({ bus: 'sfx', type: 'sine', freq: note, decay: 0.16, gain: 0.17 });
      playTone({ bus: 'sfx', type: 'triangle', freq: note * 2, decay: 0.075, gain: 0.07 });
      return;
    }

    // 3. Brass coin clinks & economy
    if (ev === 'pickup_gold' || ev === 'coin' || ev === 'gold' || ev === 'coin_pickup' || ev === 'buy' || ev === 'sell') {
      if (!canTrigger('coin', 45)) return;
      const f = (ev === 'sell' ? 2100 : 2460) * jitter();
      playTone({ bus: 'sfx', type: 'sine', freq: f, decay: 0.08, gain: 0.12 });
      playTone({ bus: 'sfx', type: 'sine', freq: f * 1.48, decay: 0.11, gain: 0.09, delay: 0.025 });
      return;
    }

    // 4. Paper rustle (drag / rotate / drop / page turn / UI click)
    if (
      ev === 'drag' ||
      ev === 'pickup' ||
      ev === 'drop' ||
      ev === 'rotate' ||
      ev === 'page_turn' ||
      ev === 'ui_click' ||
      ev === 'click' ||
      ev === 'tab' ||
      ev === 'lock' ||
      ev === 'unlock'
    ) {
      if (!canTrigger('paper', 32)) return;
      playPaperNoise({
        bus: 'ui',
        bandpass: ev === 'rotate' ? 2200 : ev === 'drop' ? 1200 : 1750,
        duration: ev === 'page_turn' ? 0.11 : 0.055,
        gain: 0.15,
      });
      if (ev === 'drop' || ev === 'lock') {
        playTone({ bus: 'ui', type: 'triangle', freq: ev === 'lock' ? 620 : 340, endFreq: 210, decay: 0.045, gain: 0.11 });
      }
      return;
    }

    // 5. Crystalline chime (gem inlay / fusion / craft / expand / unlock)
    if (
      ev === 'gem_inlay' ||
      ev === 'gem_fuse' ||
      ev === 'gem_extract' ||
      ev === 'craft' ||
      ev === 'expand' ||
      ev === 'level_up' ||
      ev === 'unlock_hero' ||
      ev === 'achievement'
    ) {
      if (!canTrigger('chime', 80)) return;
      const notes = ev === 'gem_fuse' || ev === 'craft'
        ? [739.99, 987.77, 1479.98]
        : [659.25, 880.0, 1318.51];
      notes.forEach((hz, idx) => {
        playTone({ bus: 'ui', type: 'sine', freq: hz, decay: 0.24, gain: 0.13, delay: idx * 0.055 });
      });
      return;
    }

    // 6. Shield deflect thump, dodge whoosh, player hit & revive
    if (ev === 'orbit_shield_block' || ev === 'shield_block' || ev === 'orbit_block' || ev === 'deflect') {
      if (!canTrigger('deflect', 45)) return;
      playTone({ bus: 'sfx', type: 'triangle', freq: 210 * jitter(), endFreq: 115, decay: 0.09, gain: 0.18 });
      playTone({ bus: 'sfx', type: 'sine', freq: 1180 * jitter(), endFreq: 880, decay: 0.09, gain: 0.11 });
      return;
    }

    if (ev === 'player_dodge' || ev === 'dodge') {
      if (!canTrigger('dodge', 90)) return;
      playPaperNoise({ bus: 'sfx', bandpass: 2400, duration: 0.075, gain: 0.14 });
      playTone({ bus: 'sfx', type: 'sine', freq: 520 * jitter(), endFreq: 820, decay: 0.07, gain: 0.09 });
      return;
    }

    if (ev === 'player_hit' || ev === 'hurt') {
      if (!canTrigger('hurt', 110)) return;
      playTone({ bus: 'sfx', type: 'sawtooth', freq: 165, endFreq: 68, decay: 0.16, gain: 0.2 });
      playPaperNoise({ bus: 'sfx', bandpass: 650, duration: 0.09, gain: 0.16 });
      return;
    }

    if (ev === 'player_revive' || ev === 'revive' || ev === 'escape_1hp') {
      if (!canTrigger('revive', 200)) return;
      [440, 587.33, 880, 1174.66].forEach((hz, idx) => {
        playTone({ bus: 'sfx', type: 'triangle', freq: hz, decay: 0.3, gain: 0.16, delay: idx * 0.06 });
      });
      return;
    }

    // 7. Crimson gong for boss summon / boss phase; brass double-chime for summon_ready; emerald swell for portal
    if (ev === 'summon_ready') {
      if (!canTrigger('summon_ready', 180)) return;
      playTone({ bus: 'sfx', type: 'triangle', freq: 587.33, decay: 0.28, gain: 0.16 });
      playTone({ bus: 'sfx', type: 'sine', freq: 880, decay: 0.38, gain: 0.15, delay: 0.09 });
      return;
    }

    if (ev === 'boss_summon' || ev === 'boss_phase') {
      if (!canTrigger('boss', 250)) return;
      playTone({ bus: 'sfx', type: 'sine', freq: 110, endFreq: 96, attack: 0.008, decay: 0.85, gain: 0.28 });
      playTone({ bus: 'sfx', type: 'triangle', freq: 277.18, endFreq: 262, attack: 0.005, decay: 0.65, gain: 0.14 });
      playTone({ bus: 'sfx', type: 'sine', freq: 418, endFreq: 392, attack: 0.01, decay: 0.5, gain: 0.09 });
      return;
    }

    if (ev === 'portal_open' || ev === 'portal_enter') {
      if (!canTrigger(ev, 180)) return;
      const chord = ev === 'portal_enter' ? [587.33, 880, 1174.66] : [440, 659.25, 880];
      chord.forEach((hz, idx) => {
        playTone({ bus: 'sfx', type: 'sine', freq: hz, attack: 0.015, decay: 0.42, gain: 0.14, delay: idx * 0.065 });
      });
      return;
    }

    if (ev === 'pickup_chest' || ev === 'special_spawn' || ev === 'chest_pickup') {
      if (!canTrigger('special', 120)) return;
      playTone({ bus: 'sfx', type: 'triangle', freq: 880, decay: 0.14, gain: 0.13 });
      playTone({ bus: 'sfx', type: 'sine', freq: 1318.51, decay: 0.2, gain: 0.12, delay: 0.07 });
      return;
    }

    // 8. Victory chord / Defeat ink stamp thud / Invalid double-tap
    if (ev === 'victory') {
      if (!canTrigger('end', 300)) return;
      [293.66, 369.99, 440, 587.33, 739.99].forEach((hz, idx) => {
        playTone({ bus: 'ui', type: 'triangle', freq: hz, attack: 0.012, decay: 0.65, gain: 0.15, delay: idx * 0.07 });
      });
      return;
    }

    if (ev === 'defeat') {
      if (!canTrigger('end', 300)) return;
      playTone({ bus: 'ui', type: 'sine', freq: 105, endFreq: 46, attack: 0.005, decay: 0.42, gain: 0.28 });
      playTone({ bus: 'ui', type: 'triangle', freq: 220, endFreq: 185, attack: 0.02, decay: 0.48, gain: 0.12, delay: 0.06 });
      return;
    }

    if (ev === 'invalid' || ev === 'error') {
      if (!canTrigger('invalid', 100)) return;
      playTone({ bus: 'ui', type: 'triangle', freq: 240, endFreq: 180, decay: 0.06, gain: 0.14 });
      playTone({ bus: 'ui', type: 'triangle', freq: 195, endFreq: 150, decay: 0.07, gain: 0.13, delay: 0.075 });
      return;
    }

    // Gentle fallback woodblock tick for any custom event name
    if (canTrigger(`misc:${ev}`, 80)) {
      playTone({ bus: 'ui', type: 'triangle', freq: 480 * jitter(), endFreq: 320, decay: 0.05, gain: 0.09 });
    }
  }

  function setVolumes(next = {}) {
    if (next.master != null) volumes.master = clamp01(next.master, volumes.master);
    if (next.sfx != null) volumes.sfx = clamp01(next.sfx, volumes.sfx);
    if (next.ui != null) volumes.ui = clamp01(next.ui, volumes.ui);
    syncGains();
  }

  function getVolumes() {
    return { ...volumes };
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    syncGains();
  }

  function isMuted() {
    return muted;
  }

  function destroy() {
    if (ctx && typeof ctx.close === 'function') {
      ctx.close().catch(() => {});
    }
    ctx = null;
    masterGain = null;
    sfxGain = null;
    uiGain = null;
    noiseBuffer = null;
    lastPlayedMs.clear();
  }

  return {
    unlock,
    play,
    setVolumes,
    getVolumes,
    setMuted,
    isMuted,
    destroy,
  };
}

// Web Audio 合成音效引擎（含同帧去重与套娃音调爬升 Pitch Escalation）
(function (root) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.lastCastTime = 0;
      this.comboChain = 0;
      this.lastPlayByKind = {};
    }

    _ensureCtx() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = root.AudioContext || root.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playEvent(ev) {
      if (this.muted) return;
      const nowMs = performance.now();
      const key = ev.kind + (ev.school || '');
      const minGap = ev.kind === 'skill' ? 45 : 75;
      if (this.lastPlayByKind[key] && nowMs - this.lastPlayByKind[key] < minGap) return;
      this.lastPlayByKind[key] = nowMs;

      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t = ctx.currentTime;

      if (ev.kind === 'melee') {
        this._tone(ctx, 'sawtooth', 190, 95, 0.08, 0.055, t);
      } else if (ev.kind === 'ranged') {
        this._tone(ctx, 'triangle', 520, 320, 0.055, 0.04, t);
      } else if (ev.kind === 'hit') {
        this._tone(ctx, 'square', 130, 65, 0.12, 0.09, t);
      } else if (ev.kind === 'skill') {
        if (nowMs - this.lastCastTime < 650) {
          this.comboChain = Math.min(12, this.comboChain + 1);
        } else {
          this.comboChain = 0;
        }
        this.lastCastTime = nowMs;
        // 音调爬升（Pitch Escalation）+ 递归套娃额外升八度质感
        const baseMap = { void: 392, venom: 311, summon: 440 };
        const base = baseMap[ev.school] || 392;
        const semitones = this.comboChain + (ev.depth || 0) * 2;
        const freq = base * Math.pow(2, semitones / 12);
        const type = ev.school === 'venom' ? 'sawtooth' : (ev.school === 'summon' ? 'sine' : 'triangle');
        this._tone(ctx, type, freq, freq * 1.25, 0.11, 0.065, t);
      }
    }

    _tone(ctx, type, f0, f1, dur, vol, t) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.01);
      } catch (_) {}
    }
  }

  root.GAME_AUDIO = new SoundEngine();
})(window);

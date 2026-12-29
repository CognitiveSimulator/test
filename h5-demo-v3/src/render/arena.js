// Procedural Canvas 2D Arena Renderer — Astral Brass & Velvet Grimoire
// Strict 6-Layer Z-Order (L6 bottom -> L1 top), smooth clamped camera,
// interactive [F] prompt hit-testing, off-screen arrows, and density-capped VFX.

import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  PORTAL_POS,
  PORTAL_INTERACT_RADIUS,
  CHEST_INTERACT_RADIUS,
  PORTAL_STATES,
  INTERACTABLE_KINDS,
} from '../core/contracts.js';
import { DESIGN_TOKENS } from '../theme/design_tokens.js';
import { spawnSkillVfx } from './skill_vfx.js';

const TWO_PI = Math.PI * 2;
const MAX_FLOATING_NUMBERS = 36;
const MAX_PARTICLES = 240;
const MAX_EFFECTS = 72;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hypot(dx, dy) {
  return Math.sqrt(dx * dx + dy * dy);
}

function nowSec() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() * 0.001;
  }
  return Date.now() * 0.001;
}

// Pre-seeded deterministic astral dust motes inside arena bounds
function buildDustField(count, arenaW, arenaH) {
  const list = [];
  let s = 0x51a7c3d1 >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    list.push({
      x: 40 + next() * (arenaW - 80),
      y: 40 + next() * (arenaH - 80),
      r: 0.9 + next() * 1.6,
      phase: next() * TWO_PI,
      speed: 0.6 + next() * 1.4,
      gold: next() > 0.55,
    });
  }
  return list;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function normalizeStatuses(raw) {
  const out = [];
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const s of raw) {
      if (!s) continue;
      const id = s.id || s.kind || s.type;
      const stacks = Number(s.stacks ?? s.count ?? 1);
      if (id && stacks > 0) out.push({ id: String(id).toLowerCase(), stacks });
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (!v) continue;
      const stacks = typeof v === 'number' ? v : Number(v.stacks ?? v.count ?? 0);
      if (stacks > 0) out.push({ id: String(k).toLowerCase(), stacks });
    }
  }
  return out;
}

const STATUS_STYLE = {
  bleed:      { color: '#E11D48', text: '#FFE4E6', glyph: '●' },
  burn:       { color: '#F97316', text: '#FFEDD5', glyph: '▲' },
  chill:      { color: '#38BDF8', text: '#E0F2FE', glyph: '◆' },
  freeze:     { color: '#67E8F9', text: '#ECFEFF', glyph: '❖' },
  poison:     { color: '#22C55E', text: '#DCFCE7', glyph: '●' },
  shock:      { color: '#FACC15', text: '#FEF9C3', glyph: '⚡' },
  vulnerable: { color: '#C084FC', text: '#F3E8FF', glyph: '▼' },
  weak:       { color: '#94A3B8', text: '#F1F5F9', glyph: '▽' },
};

const AFFIX_COLORS = [
  '#F59E0B', '#FB7185', '#38BDF8', '#A78BFA', '#34D399', '#F97316',
];

export function createArenaRenderer(canvas, { tokens = DESIGN_TOKENS, data = null } = {}) {
  const T = tokens || DESIGN_TOKENS;
  const C = T.colors || DESIGN_TOKENS.colors;

  let ctx = null;
  try {
    ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  } catch {
    ctx = null;
  }

  let cssW = (canvas && canvas.clientWidth) || 1280;
  let cssH = (canvas && canvas.clientHeight) || 720;
  let dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  let viewZoom = 1;

  function updateViewZoom() {
    if (cssW >= 620 && cssH >= 520) {
      viewZoom = 1;
    } else {
      viewZoom = clamp(Math.min(cssW / 620, cssH / 520), 0.58, 1);
    }
  }
  updateViewZoom();

  let camX = ARENA_WIDTH / 2;
  let camY = ARENA_HEIGHT / 2;
  let camInitialized = false;

  let lastFrameTime = nowSec();
  let animTime = 0;

  // Tracked state for automatic visual reactions
  let lastSeenStage = null;
  let lastSeenLevel = null;
  let lastSeenPortalState = null;
  let lastPlayerHp = null;
  let screenHitFlash = 0;
  let shakeIntensity = 0;
  const enemyPrevHp = new Map();
  const enemyHitFlashes = new Map();
  const enemySquash = new Map();
  const recentKillTimes = [];
  let lastStreakCalloutAt = -10;

  // Interactive [F] prompt hitbox in CSS-local canvas coordinates
  let activePromptRect = null;

  // Local VFX pools (driven at smooth render FPS)
  const seenVfxIds = new Set();
  const floatingNumbers = []; // { x, y, vx, vy, text, color, scale, age, ttl, crit }
  const particles = [];       // { x, y, vx, vy, r, color, age, ttl, layer }
  const ringEffects = [];     // { x, y, r0, r1, color, fill, lineWidth, age, ttl, layer }
  const slashEffects = [];    // { x, y, angle, arc, radius, color, age, ttl }
  const slashLines = [];      // { x, y, angle, len, width, color, core, delay, age, ttl, curve }
  const beamEffects = [];     // { x1, y1, x2, y2, color, core, width, delay, age, ttl, style }
  const pillarEffects = [];   // { x, y, topOffsetX, height, width, color, core, radius, delay, age, ttl, kind }
  const glyphEffects = [];    // { x, y, r0, r1, color, secondary, kind, rotation, spin, delay, age, ttl }
  const deathShards = [];     // { x, y, vx, vy, size, angle, vAng, color, edge, age, ttl }
  const calloutTexts = [];    // { x, y, text, color, scale, age, ttl }
  const lightningEffects = [];// { points: [{x,y}], color, age, ttl }
  const levelUpBursts = [];   // { x, y, age, ttl }
  const projectileTrails = new Map(); // id -> [{x,y}]

  const dustField = buildDustField(90, ARENA_WIDTH, ARENA_HEIGHT);

  function resetPools() {
    seenVfxIds.clear();
    floatingNumbers.length = 0;
    particles.length = 0;
    ringEffects.length = 0;
    slashEffects.length = 0;
    slashLines.length = 0;
    beamEffects.length = 0;
    pillarEffects.length = 0;
    glyphEffects.length = 0;
    deathShards.length = 0;
    calloutTexts.length = 0;
    lightningEffects.length = 0;
    levelUpBursts.length = 0;
    projectileTrails.clear();
    enemyPrevHp.clear();
    enemyHitFlashes.clear();
    enemySquash.clear();
    recentKillTimes.length = 0;
    lastStreakCalloutAt = -10;
    activePromptRect = null;
  }

  function resize(nextCssW, nextCssH, nextDpr) {
    cssW = Math.max(1, Number(nextCssW) || (canvas && canvas.clientWidth) || 1280);
    cssH = Math.max(1, Number(nextCssH) || (canvas && canvas.clientHeight) || 720);
    dpr = clamp(Number(nextDpr) || (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 1, 2.5);
    updateViewZoom();

    if (canvas) {
      const bw = Math.round(cssW * dpr);
      const bh = Math.round(cssH * dpr);
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      if (canvas.style) {
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
      }
    }
  }

  function getCanvasRect() {
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      return canvas.getBoundingClientRect();
    }
    return { left: 0, top: 0, width: cssW, height: cssH };
  }

  function worldToScreen(wx, wy) {
    return {
      x: (wx - camX) * viewZoom + cssW * 0.5,
      y: (wy - camY) * viewZoom + cssH * 0.5,
    };
  }

  function screenToWorld(clientX, clientY) {
    const rect = getCanvasRect();
    const sx = Number(clientX || 0) - rect.left;
    const sy = Number(clientY || 0) - rect.top;
    return {
      x: (sx - cssW * 0.5) / viewZoom + camX,
      y: (sy - cssH * 0.5) / viewZoom + camY,
    };
  }

  function hitTestPrompt(clientX, clientY) {
    if (!activePromptRect) return null;
    const rect = getCanvasRect();
    const sx = Number(clientX || 0) - rect.left;
    const sy = Number(clientY || 0) - rect.top;
    const pad = 8;
    const p = activePromptRect;
    if (
      sx >= p.x - pad &&
      sx <= p.x + p.w + pad &&
      sy >= p.y - pad &&
      sy <= p.y + p.h + pad
    ) {
      return { kind: p.targetKind, id: p.targetId, affordable: p.affordable };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // VFX SPAWNERS
  // -------------------------------------------------------------------------
  function spawnFloatingText(x, y, text, color = '#F5EFE4', opts = {}) {
    if (floatingNumbers.length >= MAX_FLOATING_NUMBERS) {
      // Density cap: replace oldest non-crit entry
      let dropIdx = 0;
      for (let i = 0; i < floatingNumbers.length; i++) {
        if (!floatingNumbers[i].crit) { dropIdx = i; break; }
      }
      floatingNumbers.splice(dropIdx, 1);
    }
    const jitterX = (Math.random() - 0.5) * 18;
    const jitterY = (Math.random() - 0.5) * 10;
    floatingNumbers.push({
      x: x + jitterX,
      y: y + jitterY,
      vx: (Math.random() - 0.5) * 16,
      vy: opts.crit ? -58 : -44,
      text: String(text),
      color,
      scale: opts.crit ? 1.24 : (opts.scale || 1),
      crit: Boolean(opts.crit),
      age: 0,
      ttl: opts.ttl || (opts.crit ? 0.85 : 0.68),
    });
  }

  function spawnSparkBurst(x, y, color, count = 8, speed = 110, layer = 'L6') {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      const ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.45 + Math.random() * 0.75);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.8 + Math.random() * 2.2,
        color,
        age: 0,
        ttl: 0.35 + Math.random() * 0.3,
        layer,
      });
    }
  }

  function spawnRing(x, y, r0, r1, color, opts = {}) {
    if (ringEffects.length >= MAX_EFFECTS) ringEffects.shift();
    ringEffects.push({
      x,
      y,
      r0,
      r1,
      color,
      fill: opts.fill || null,
      lineWidth: opts.lineWidth || 2.5,
      age: 0,
      ttl: opts.ttl || 0.38,
      layer: opts.layer || 'L6',
    });
  }

  function spawnLevelUpBurst(x, y) {
    levelUpBursts.push({ x, y, age: 0, ttl: 1.55 });
    spawnRing(x, y, 16, 150, C.xpViolet, { lineWidth: 4, ttl: 0.85, layer: 'L1' });
    spawnRing(x, y, 10, 118, C.brassBright, { lineWidth: 3, ttl: 0.68, layer: 'L1' });
    spawnSparkBurst(x, y, C.brassBright, 14, 150, 'L1');
    spawnSparkBurst(x, y, C.xpViolet, 10, 125, 'L1');
  }

  function spawnDirectionalSparks(x, y, dirAngle, color, count = 6, speed = 165) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      const ang = dirAngle + (Math.random() - 0.5) * 1.1;
      const spd = speed * (0.55 + Math.random() * 0.75);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.8 + Math.random() * 2.2,
        color,
        age: 0,
        ttl: 0.24 + Math.random() * 0.2,
        layer: 'L6',
      });
    }
  }

  function spawnDeathShatter(x, y, r, color, elite, boss) {
    const shards = boss ? 22 : elite ? 13 : 7;
    const baseSpd = boss ? 240 : elite ? 180 : 135;
    const edge = boss ? C.bossCrimson : elite ? C.eliteGold : '#E2E8F0';
    for (let i = 0; i < shards; i++) {
      if (deathShards.length >= 120) deathShards.shift();
      const ang = (TWO_PI * i) / shards + (Math.random() - 0.5) * 0.55;
      const spd = baseSpd * (0.45 + Math.random() * 0.85);
      deathShards.push({
        x: x + Math.cos(ang) * (r * 0.3),
        y: y + Math.sin(ang) * (r * 0.3),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: (boss ? 7 : elite ? 5 : 3.6) + Math.random() * 2.4,
        angle: Math.random() * TWO_PI,
        vAng: (Math.random() - 0.5) * 14,
        color: i % 3 === 0 ? edge : (color || C.enemyHull),
        edge,
        age: 0,
        ttl: (boss ? 0.65 : elite ? 0.48 : 0.36) + Math.random() * 0.14,
      });
    }
    spawnRing(x, y, r * 0.4, r * (boss ? 4.4 : elite ? 3.0 : 2.1), edge, {
      fill: boss ? C.bossCrimson : elite ? C.eliteGold : null,
      lineWidth: boss ? 4.5 : elite ? 3.2 : 2.0,
      ttl: boss ? 0.58 : elite ? 0.36 : 0.24,
      layer: 'L6',
    });
  }

  function spawnCallout(x, y, text, color = C.brassBright, opts = {}) {
    if (calloutTexts.length >= 10) calloutTexts.shift();
    calloutTexts.push({
      x,
      y,
      text: String(text),
      color,
      scale: opts.scale || 1.0,
      age: 0,
      ttl: opts.ttl || 0.72,
    });
  }

  function makeSkillVfxApi(allowShake, reducedMotion) {
    const capMul = reducedMotion ? 0.5 : 1.0;
    return {
      slashLine(x, y, angle, len, width, color, core = '#FFFFFF', delay = 0, ttl = 0.24, curve = 0.18) {
        if (slashLines.length >= MAX_EFFECTS) slashLines.shift();
        slashLines.push({ x, y, angle, len, width, color, core, delay, age: -delay, ttl, curve });
      },
      beam(x1, y1, x2, y2, color, core = '#FFFFFF', width = 3, delay = 0, ttl = 0.18, style = 'lance') {
        if (beamEffects.length >= MAX_EFFECTS) beamEffects.shift();
        beamEffects.push({ x1, y1, x2, y2, color, core, width, delay, age: -delay, ttl, style });
      },
      pillar(x, y, topOffsetX, height, width, color, core, radius, delay = 0, ttl = 0.48, kind = 'celestial') {
        if (pillarEffects.length >= 36) pillarEffects.shift();
        pillarEffects.push({ x, y, topOffsetX, height, width, color, core, radius, delay, age: -delay, ttl, kind });
      },
      glyph(x, y, r0, r1, color, secondary, kind, rotation = 0, spin = 2, delay = 0, ttl = 0.44) {
        if (glyphEffects.length >= 42) glyphEffects.shift();
        glyphEffects.push({ x, y, r0, r1, color, secondary, kind, rotation, spin, delay, age: -delay, ttl });
      },
      ring(x, y, r0, r1, color, opts = {}) {
        spawnRing(x, y, r0, r1, color, { ...opts, layer: opts.layer || 'L6' });
      },
      sparks(x, y, color, count = 8, speed = 120) {
        spawnSparkBurst(x, y, color, Math.max(3, Math.round(count * capMul)), speed, 'L6');
      },
      lightning(points, color = '#38BDF8') {
        if (!Array.isArray(points) || points.length < 2) return;
        if (lightningEffects.length >= MAX_EFFECTS) lightningEffects.shift();
        lightningEffects.push({ points, color, age: 0, ttl: 0.26 });
      },
      callout(x, y, text, color, opts = {}) {
        spawnCallout(x, y, text, color, opts);
      },
      shake(amount) {
        if (!allowShake || reducedMotion) return;
        shakeIntensity = Math.min(11, Math.max(shakeIntensity, amount));
      },
    };
  }

  function ingestVfxEvents(vfxEvents, player, settings) {
    if (!Array.isArray(vfxEvents) || vfxEvents.length === 0) return;
    if (seenVfxIds.size > 900) {
      seenVfxIds.clear();
    }

    const allowShake = settings?.screenShake !== false;
    const reducedMotion = Boolean(settings?.reducedMotion);
    const skillApi = makeSkillVfxApi(allowShake, reducedMotion);

    for (let i = 0; i < vfxEvents.length; i++) {
      const ev = vfxEvents[i];
      if (!ev) continue;
      const key = ev.id != null
        ? `id:${ev.id}`
        : `anon:${ev.kind || ev.type}:${Math.round(ev.x || 0)}:${Math.round(ev.y || 0)}:${ev.ts || i}`;
      if (seenVfxIds.has(key)) continue;
      seenVfxIds.add(key);

      // Prefer engine `kind` before compatibility `type` so bespoke card_aoe/card_hit stay distinct
      const kind = String(ev.kind || ev.type || '').toLowerCase();
      const x = Number.isFinite(ev.x) ? ev.x : (player?.x ?? ARENA_WIDTH / 2);
      const y = Number.isFinite(ev.y) ? ev.y : (player?.y ?? ARENA_HEIGHT / 2);

      // Bespoke per-card VFX (all 59 cards!)
      if (kind === 'card_cast' || kind === 'card_aoe' || kind === 'card_hit' || kind === 'status_catalyst') {
        spawnSkillVfx(skillApi, { ...ev, x, y });
        continue;
      }

      if (kind === 'damage' || kind === 'dmg' || kind === 'crit' || kind === 'hit' || kind === 'floating_text') {
        const isCrit = Boolean(ev.crit || kind === 'crit');
        const val = ev.text != null ? ev.text : (ev.value != null ? Math.round(ev.value) : '');
        const ex = Number.isFinite(ev.enemyX) ? ev.enemyX : x;
        const ey = Number.isFinite(ev.enemyY) ? ev.enemyY : y;
        const track = ev.damageTrack || ev.track || 'physical';
        const col = ev.color || (
          isCrit ? C.goldCoin :
          track === 'magic' ? '#C4B5FD' :
          track === 'true' ? '#FDE68A' :
          '#F5EFE4'
        );
        if (val !== '') {
          spawnFloatingText(x, y - 8, isCrit ? `${val}!` : `${val}`, col, {
            crit: isCrit,
            scale: isCrit ? 1.32 : (Number(val) >= 80 ? 1.12 : 0.96),
          });
        }
        // Tactile hit sparks & crit star-flash (skip DoT ticks to avoid visual noise)
        if (ev.source !== 'dot') {
          const hitAng = Number.isFinite(ev.fromX) && Number.isFinite(ev.fromY)
            ? Math.atan2(ey - ev.fromY, ex - ev.fromX)
            : Math.random() * TWO_PI;
          if (isCrit) {
            spawnDirectionalSparks(ex, ey, hitAng, C.goldCoin, reducedMotion ? 4 : 7, 195);
            spawnRing(ex, ey, 4, 28, C.goldCoin, { lineWidth: 2.2, ttl: 0.2, layer: 'L6' });
            skillApi.slashLine(ex, ey, hitAng + 0.78, 28, 3.2, C.goldCoin, '#FFFFFF', 0, 0.16, 0);
            skillApi.slashLine(ex, ey, hitAng - 0.78, 28, 3.2, C.goldCoin, '#FFFFFF', 0, 0.16, 0);
            if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 1.4);
          } else if (particles.length < MAX_PARTICLES - 20) {
            spawnDirectionalSparks(ex, ey, hitAng, col, reducedMotion ? 2 : 3, 130);
          }
        }
        continue;
      }

      if (kind === 'enemy_death') {
        const er = Number(ev.r || ev.radius || 15);
        spawnDeathShatter(x, y, er, ev.color, Boolean(ev.elite), Boolean(ev.boss));
        if (ev.boss) {
          if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 9.5);
          spawnCallout(x, y - 36, '首领陨落!', C.brassBright, { scale: 1.35, ttl: 1.2 });
        } else if (ev.elite) {
          if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 3.6);
        }
        // Track rapid multi-kill momentum for 割草 satisfaction
        recentKillTimes.push(animTime);
        while (recentKillTimes.length > 0 && animTime - recentKillTimes[0] > 0.75) {
          recentKillTimes.shift();
        }
        const streak = recentKillTimes.length;
        if (streak >= 3 && animTime - lastStreakCalloutAt > 0.45) {
          lastStreakCalloutAt = animTime;
          const label = streak >= 8 ? `×${streak} 无双割草!` : streak >= 5 ? `×${streak} 暴爽连斩!` : `×${streak} 连斩!`;
          const sCol = streak >= 8 ? '#FACC15' : streak >= 5 ? '#FB923C' : '#34D399';
          spawnCallout(x, y - 22, label, sCol, { scale: streak >= 8 ? 1.24 : streak >= 5 ? 1.12 : 1.0, ttl: 0.78 });
          if (allowShake && !reducedMotion) {
            shakeIntensity = Math.max(shakeIntensity, Math.min(5.2, 1.4 + streak * 0.35));
          }
        }
        continue;
      }

      if (kind === 'summon') {
        const pts = Array.isArray(ev.spawnPoints) ? ev.spawnPoints : [{ x, y }];
        for (let k = 0; k < pts.length; k++) {
          const pt = pts[k];
          skillApi.pillar(pt.x, pt.y, 0, 120, 18, C.summonMint, '#CCFBF1', 28, k * 0.04, 0.34, 'summon');
          spawnRing(pt.x, pt.y, 6, 34, C.summonMint, { lineWidth: 2.2, ttl: 0.32, layer: 'L6' });
        }
        continue;
      }

      if (kind === 'command_summons') {
        const pts = Array.isArray(ev.constructPoints) ? ev.constructPoints : [];
        spawnRing(x, y, 14, ev.r || 120, C.summonMint, { lineWidth: 2.8, ttl: 0.34, layer: 'L6' });
        for (let k = 0; k < pts.length; k++) {
          const cp = pts[k];
          skillApi.beam(x, y, cp.x, cp.y, C.summonMint, '#ECFDF5', 2.4, 0, 0.22, 'tether');
          if (Number.isFinite(cp.tx) && Number.isFinite(cp.ty)) {
            skillApi.beam(cp.x, cp.y, cp.tx, cp.ty, '#F6D98B', '#FFFFFF', 2.6, 0.04, 0.2, 'lance');
          }
        }
        continue;
      }

      if (kind === 'summon_hit') {
        if (Number.isFinite(ev.fromX) && Number.isFinite(ev.fromY)) {
          skillApi.beam(ev.fromX, ev.fromY, x, y, C.summonMint, '#ECFDF5', 2.0, 0, 0.12, 'lance');
        }
        spawnSparkBurst(x, y, C.summonMint, 5, 110, 'L6');
        continue;
      }

      if (kind === 'charge_all') {
        spawnRing(x, y, 52, 12, C.brassBright, { lineWidth: 2.4, ttl: 0.3, layer: 'L6' });
        spawnSparkBurst(x, y, C.brassBright, 6, 85, 'L6');
        continue;
      }

      if (kind === 'buff') {
        spawnRing(x, y, 16, 62, '#FBBF24', { lineWidth: 2.4, ttl: 0.36, layer: 'L6' });
        continue;
      }

      if (kind === 'limit_break') {
        skillApi.pillar(x, y, 0, 300, 40, '#FACC15', '#F43F5E', 110, 0, 0.54, 'ascend');
        if (ev.delta > 0) spawnCallout(x, y - 42, `力量 +${ev.delta}!`, '#FACC15', { scale: 1.22, ttl: 0.9 });
        continue;
      }

      if (kind === 'multicast' || kind === 'echo' || kind === 'echo_ready') {
        const col = kind === 'multicast' ? C.brassBright : C.xpViolet;
        spawnRing(x, y, 14, 62, col, { lineWidth: 2.8, ttl: 0.36, layer: 'L6' });
        if (kind !== 'echo_ready') {
          spawnCallout(x, y - 28, kind === 'multicast' ? '多重施法!' : '回响连发!', col, { scale: 1.0, ttl: 0.62 });
        }
        continue;
      }

      if (kind === 'status_inject') {
        spawnRing(x, y, 48, 12, '#A855F7', { lineWidth: 2.8, ttl: 0.4, layer: 'L1' });
        spawnSparkBurst(x, y, '#FB923C', 8, 95, 'L6');
        continue;
      }

      if (kind === 'dodge') {
        spawnFloatingText(x, y - 18, '闪避', '#BAE6FD', { scale: 0.96, ttl: 0.6 });
        spawnRing(x, y, 12, 36, '#BAE6FD', { lineWidth: 2, ttl: 0.24, layer: 'L6' });
        continue;
      }

      if (kind === 'weapon_fire') {
        const a = Number.isFinite(ev.angle) ? ev.angle : (player?.aimAngle ?? 0);
        const mx = x + Math.cos(a) * 18;
        const my = y + Math.sin(a) * 18;
        spawnSparkBurst(mx, my, C.brassBright, 3, 75, 'L6');
        continue;
      }

      if (kind === 'telegraph_burst') {
        const rad = ev.r || ev.radius || 90;
        spawnRing(x, y, rad * 0.25, rad, C.enemyDanger, { fill: C.enemyDanger, lineWidth: 3.4, ttl: 0.34, layer: 'L6' });
        spawnSparkBurst(x, y, '#FF6B4A', 10, rad * 1.1, 'L6');
        continue;
      }

      if (kind === 'heal') {
        const val = ev.value != null ? `+${Math.round(ev.value)}` : (ev.text || '+HP');
        spawnFloatingText(x, y - 14, val, C.hpGreen, { scale: 1.05 });
        spawnSparkBurst(x, y, C.hpGreen, 6, 75, 'L6');
        continue;
      }

      if (kind === 'shield' || kind === 'shield_gain' || kind === 'shield_block' || kind === 'block') {
        spawnRing(x, y, 16, 44, C.shieldBlue, { lineWidth: 2.6, ttl: 0.3, layer: 'L6' });
        if (ev.value != null && ev.value > 0) {
          spawnFloatingText(x, y - 16, `+${Math.round(ev.value)}`, C.shieldBlue, { scale: 0.95 });
        }
        continue;
      }

      if (kind === 'slash' || kind === 'melee' || kind === 'melee_arc' || kind === 'swing' || kind === 'weapon_swing') {
        if (slashEffects.length >= MAX_EFFECTS) slashEffects.shift();
        slashEffects.push({
          x,
          y,
          angle: Number.isFinite(ev.angle) ? ev.angle : (player?.aimAngle ?? 0),
          arc: Number.isFinite(ev.arc) ? ev.arc : (((ev.arcDeg || 125) * Math.PI) / 180),
          radius: ev.radius || ev.r || ev.rangePx || 125,
          color: ev.color || C.brassBright,
          age: 0,
          ttl: 0.24,
        });
        if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 1.8);
        continue;
      }

      if (kind === 'aoe' || kind === 'aoe_burst' || kind === 'burst' || kind === 'explosion' || kind === 'nova' || kind === 'shockwave' || kind === 'ring') {
        const col = ev.color || '#FB923C';
        const rad = ev.radius || ev.r || 110;
        spawnRing(x, y, rad * 0.18, rad, col, {
          fill: col,
          lineWidth: 3.4,
          ttl: 0.42,
          layer: 'L6',
        });
        spawnSparkBurst(x, y, col, 12, rad * 1.15, 'L6');
        if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 2.2);
        continue;
      }

      if (kind === 'lightning' || kind === 'chain' || kind === 'chain_lightning' || kind === 'arc') {
        const pts = Array.isArray(ev.points) && ev.points.length >= 2
          ? ev.points
          : (Number.isFinite(ev.x2) && Number.isFinite(ev.y2)
            ? [{ x, y }, { x: ev.x2, y: ev.y2 }]
            : null);
        if (pts) {
          if (lightningEffects.length >= MAX_EFFECTS) lightningEffects.shift();
          lightningEffects.push({
            points: pts,
            color: ev.color || '#38BDF8',
            age: 0,
            ttl: 0.28,
          });
          for (let p = 1; p < pts.length; p++) {
            spawnSparkBurst(pts[p].x, pts[p].y, '#38BDF8', 5, 110, 'L6');
          }
        }
        continue;
      }

      if (kind === 'chest_open' || kind === 'shrine_win' || kind === 'interact' || kind === 'loot' || kind === 'shrine') {
        const rar = String(ev.rarity || '').toLowerCase();
        const col = rar === 'red' ? '#FB7185' : rar === 'green' ? '#34D399' : C.brassBright;
        spawnRing(x, y, 12, 82, col, { fill: col, lineWidth: 3.2, ttl: 0.55, layer: 'L6' });
        spawnSparkBurst(x, y, col, 16, 135, 'L6');
        if (ev.text) spawnFloatingText(x, y - 24, ev.text, col, { scale: 1.08, ttl: 1.05 });
        continue;
      }

      if (kind === 'level_up' || kind === 'lv_up') {
        spawnLevelUpBurst(x, y);
        continue;
      }

      if (kind === 'portal_open') {
        spawnRing(x, y, 22, 165, C.portalCyan, { lineWidth: 4, ttl: 0.85, layer: 'L1' });
        spawnSparkBurst(x, y, C.portalCyan, 16, 155, 'L1');
        continue;
      }

      if (kind === 'boss_summon' || kind === 'boss_phase') {
        spawnRing(x, y, 24, 190, C.enemyDanger, { fill: C.enemyDanger, lineWidth: 4.5, ttl: 0.9, layer: 'L1' });
        spawnSparkBurst(x, y, C.portalAmber, 18, 175, 'L1');
        if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 7.5);
        continue;
      }

      if (kind === 'player_hit') {
        screenHitFlash = 0.35;
        if (allowShake && !reducedMotion) shakeIntensity = Math.max(shakeIntensity, 5);
        spawnSparkBurst(x, y, C.enemyDanger, 8, 120, 'L6');
        continue;
      }

      if (kind === 'shuffle') {
        spawnRing(x, y, 14, 58, C.brassBright, { lineWidth: 2.2, ttl: 0.34, layer: 'L6' });
      }
    }
  }

  function stepLocalVfx(dt) {
    for (let i = floatingNumbers.length - 1; i >= 0; i--) {
      const f = floatingNumbers[i];
      f.age += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy *= Math.pow(0.25, dt);
      if (f.age >= f.ttl) floatingNumbers.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.18, dt);
      p.vy *= Math.pow(0.18, dt);
      if (p.age >= p.ttl) particles.splice(i, 1);
    }
    for (let i = ringEffects.length - 1; i >= 0; i--) {
      const r = ringEffects[i];
      r.age += dt;
      if (r.age >= r.ttl) ringEffects.splice(i, 1);
    }
    for (let i = slashEffects.length - 1; i >= 0; i--) {
      const s = slashEffects[i];
      s.age += dt;
      if (s.age >= s.ttl) slashEffects.splice(i, 1);
    }
    for (let i = slashLines.length - 1; i >= 0; i--) {
      const s = slashLines[i];
      s.age += dt;
      if (s.age >= s.ttl) slashLines.splice(i, 1);
    }
    for (let i = beamEffects.length - 1; i >= 0; i--) {
      const b = beamEffects[i];
      b.age += dt;
      if (b.age >= b.ttl) beamEffects.splice(i, 1);
    }
    for (let i = pillarEffects.length - 1; i >= 0; i--) {
      const p = pillarEffects[i];
      p.age += dt;
      if (p.age >= p.ttl) pillarEffects.splice(i, 1);
    }
    for (let i = glyphEffects.length - 1; i >= 0; i--) {
      const g = glyphEffects[i];
      g.age += dt;
      if (g.age >= g.ttl) glyphEffects.splice(i, 1);
    }
    for (let i = deathShards.length - 1; i >= 0; i--) {
      const d = deathShards[i];
      d.age += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.14, dt);
      d.vy *= Math.pow(0.14, dt);
      d.angle += d.vAng * dt;
      if (d.age >= d.ttl) deathShards.splice(i, 1);
    }
    for (let i = calloutTexts.length - 1; i >= 0; i--) {
      const c = calloutTexts[i];
      c.age += dt;
      c.y -= 28 * dt;
      if (c.age >= c.ttl) calloutTexts.splice(i, 1);
    }
    for (let i = lightningEffects.length - 1; i >= 0; i--) {
      const l = lightningEffects[i];
      l.age += dt;
      if (l.age >= l.ttl) lightningEffects.splice(i, 1);
    }
    for (let i = levelUpBursts.length - 1; i >= 0; i--) {
      const b = levelUpBursts[i];
      b.age += dt;
      if (b.age >= b.ttl) levelUpBursts.splice(i, 1);
    }
    for (const [eid, rem] of enemyHitFlashes.entries()) {
      const next = rem - dt;
      if (next <= 0) enemyHitFlashes.delete(eid);
      else enemyHitFlashes.set(eid, next);
    }
    for (const [eid, rem] of enemySquash.entries()) {
      const next = rem - dt;
      if (next <= 0) enemySquash.delete(eid);
      else enemySquash.set(eid, next);
    }
    screenHitFlash = Math.max(0, screenHitFlash - dt * 1.4);
    shakeIntensity = Math.max(0, shakeIntensity - dt * 22);
  }

  // -------------------------------------------------------------------------
  // L6: FLOOR, ASTROLABE, FRAME, GOLD COINS, FRIENDLY FX & DAMAGE NUMBERS
  // -------------------------------------------------------------------------
  function drawL6FloorAndFrame(arenaW, arenaH, portal) {
    const viewW = cssW / viewZoom;
    const viewH = cssH / viewZoom;
    // Deep void outside arena
    ctx.fillStyle = '#070A13';
    ctx.fillRect(camX - viewW * 0.6, camY - viewH * 0.6, viewW * 1.2, viewH * 1.2);

    // Arena floor base
    ctx.fillStyle = C.arenaBg || '#0C101D';
    ctx.fillRect(0, 0, arenaW, arenaH);

    // Subtle radial velvet illumination centered on astrolabe
    const px = portal?.x ?? PORTAL_POS.x;
    const py = portal?.y ?? PORTAL_POS.y;
    const bgGrad = ctx.createRadialGradient(px, py, 60, px, py, Math.max(arenaW, arenaH) * 0.65);
    bgGrad.addColorStop(0, 'rgba(34, 48, 84, 0.34)');
    bgGrad.addColorStop(0.55, 'rgba(18, 24, 42, 0.14)');
    bgGrad.addColorStop(1, 'rgba(5, 7, 14, 0.52)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, arenaW, arenaH);

    // Coordinate drafting grid (80px spacing)
    const step = 80;
    const startX = Math.max(0, Math.floor((camX - viewW * 0.6) / step) * step);
    const endX = Math.min(arenaW, Math.ceil((camX + viewW * 0.6) / step) * step);
    const startY = Math.max(0, Math.floor((camY - viewH * 0.6) / step) * step);
    const endY = Math.min(arenaH, Math.ceil((camY + viewH * 0.6) / step) * step);

    ctx.strokeStyle = C.arenaGrid || '#192138';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += step) {
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += step) {
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();

    // Subtle brass crosshairs at 240px major grid intersections
    ctx.strokeStyle = 'rgba(200, 164, 93, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 240; x < arenaW; x += 240) {
      for (let y = 240; y < arenaH; y += 240) {
        ctx.moveTo(x - 5, y);
        ctx.lineTo(x + 5, y);
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
      }
    }
    ctx.stroke();

    // Antique brass astrolabe concentric rings centered on Central Teleporter
    ctx.save();
    ctx.translate(px, py);

    // 8 faint compass meridian rays
    ctx.strokeStyle = 'rgba(200, 164, 93, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 86, Math.sin(a) * 86);
      ctx.lineTo(Math.cos(a) * 640, Math.sin(a) * 640);
      ctx.stroke();
    }

    const rings = [135, 280, 440, 620];
    rings.forEach((rad, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? 'rgba(200, 164, 93, 0.15)' : 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = idx === 0 ? 1.6 : 1.1;
      ctx.setLineDash(idx === 1 ? [12, 8] : idx === 3 ? [4, 10] : []);
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TWO_PI);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Slowly drifting engraved degree ticks on ring 280
    ctx.save();
    ctx.rotate(animTime * 0.035);
    ctx.strokeStyle = 'rgba(216, 180, 103, 0.22)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 36; i++) {
      const a = (i * TWO_PI) / 36;
      const len = i % 3 === 0 ? 9 : 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (280 - len), Math.sin(a) * (280 - len));
      ctx.lineTo(Math.cos(a) * 280, Math.sin(a) * 280);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();

    // Twinkling ambient astral dust
    for (let i = 0; i < dustField.length; i++) {
      const d = dustField[i];
      const alpha = 0.12 + 0.16 * (0.5 + 0.5 * Math.sin(animTime * d.speed + d.phase));
      ctx.fillStyle = d.gold
        ? `rgba(246, 217, 139, ${alpha.toFixed(3)})`
        : `rgba(147, 197, 253, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TWO_PI);
      ctx.fill();
    }

    // Golden Arena Boundary Frame with corner filigree brackets
    ctx.save();
    ctx.strokeStyle = C.arenaBorder || '#C8A45D';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, arenaW - 3, arenaH - 3);

    ctx.strokeStyle = 'rgba(246, 217, 139, 0.32)';
    ctx.lineWidth = 1;
    ctx.strokeRect(9, 9, arenaW - 18, arenaH - 18);

    // Ornate corner brackets
    const b = 34;
    ctx.strokeStyle = C.brassBright || '#F6D98B';
    ctx.lineWidth = 3;
    const corners = [
      [0, 0, 1, 1],
      [arenaW, 0, -1, 1],
      [0, arenaH, 1, -1],
      [arenaW, arenaH, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 4, cy + dy * b);
      ctx.lineTo(cx + dx * 4, cy + dy * 4);
      ctx.lineTo(cx + dx * b, cy + dy * 4);
      ctx.stroke();
      ctx.fillStyle = C.brassBright;
      ctx.beginPath();
      ctx.arc(cx + dx * 12, cy + dy * 12, 2.5, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCoins(coins) {
    if (!Array.isArray(coins) || coins.length === 0) return;
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      if (!c) continue;
      const x = c.x ?? 0;
      const y = c.y ?? 0;
      const spin = 0.55 + 0.45 * Math.abs(Math.sin(animTime * 4.5 + i * 1.1));
      const r = (c.value >= 12 || c.amount >= 12) ? 6.5 : 5;

      // Soft gold glow
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, TWO_PI);
      ctx.fill();

      // Spinning antique brass coin
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(spin, 1);
      ctx.fillStyle = C.goldCoin || '#FBBF24';
      ctx.strokeStyle = '#FFFBEB';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#B45309';
      ctx.fillRect(-1.2, -r * 0.48, 2.4, r * 0.96);
      ctx.restore();
    }
  }

  function isEnemyProjectile(p) {
    return Boolean(p && (p.isEnemy || p.fromEnemy || p.team === 'enemy' || p.faction === 'enemy'));
  }

  function drawFriendlyProjectiles(projectiles) {
    if (!Array.isArray(projectiles) || projectiles.length === 0) return;
    const aliveIds = new Set();

    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p || isEnemyProjectile(p)) continue;

      const x = p.x ?? 0;
      const y = p.y ?? 0;
      const vx = p.vx ?? 0;
      const vy = p.vy ?? 0;
      const angle = Number.isFinite(p.angle) ? p.angle : Math.atan2(vy, vx);
      const r = clamp(Number(p.radius || 5), 3, 16);
      const col = p.color || (
        p.kind === 'shiv' || p.archetype === 'shiv' ? '#34D399' :
        p.damageTrack === 'magic' ? '#A78BFA' :
        p.homing ? '#38BDF8' :
        '#F6D98B'
      );

      // Update trail
      const pid = p.id != null ? p.id : `f_${i}`;
      aliveIds.add(pid);
      let tr = projectileTrails.get(pid);
      if (!tr) {
        tr = [];
        projectileTrails.set(pid, tr);
      }
      tr.push({ x, y });
      if (tr.length > 6) tr.shift();

      // Draw tapered trail
      if (tr.length >= 2) {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineCap = 'round';
        for (let t = 1; t < tr.length; t++) {
          ctx.globalAlpha = (t / tr.length) * 0.42;
          ctx.lineWidth = r * (t / tr.length) * 1.1;
          ctx.beginPath();
          ctx.moveTo(tr[t - 1].x, tr[t - 1].y);
          ctx.lineTo(tr[t].x, tr[t].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Draw crisp dart / orb head
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(r * 1.65, 0);
      ctx.lineTo(-r * 0.9, -r * 0.85);
      ctx.lineTo(-r * 0.4, 0);
      ctx.lineTo(-r * 0.9, r * 0.85);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FFFBEB';
      ctx.beginPath();
      ctx.arc(r * 0.25, 0, r * 0.42, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }

    // Prune stale trails
    if (projectileTrails.size > aliveIds.size + 20) {
      for (const k of projectileTrails.keys()) {
        if (!aliveIds.has(k)) projectileTrails.delete(k);
      }
    }
  }

  function drawVfxLayer(layerName) {
    // Rings
    for (let i = 0; i < ringEffects.length; i++) {
      const r = ringEffects[i];
      if (r.layer !== layerName) continue;
      const t = clamp(r.age / r.ttl, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const rad = lerp(r.r0, r.r1, ease);
      ctx.save();
      if (r.fill) {
        ctx.globalAlpha = (1 - t) * 0.18;
        ctx.fillStyle = r.fill;
        ctx.beginPath();
        ctx.arc(r.x, r.y, rad, 0, TWO_PI);
        ctx.fill();
      }
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.55);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, TWO_PI);
      ctx.stroke();
      ctx.restore();
    }

    // Slashes, Glyphs, Pillars, Beams, Shards & Lightning belong strictly on L6 (below enemies & danger telegraphs)
    if (layerName === 'L6') {
      // 1. Bespoke Geometric Skill Glyphs
      for (let i = 0; i < glyphEffects.length; i++) {
        const g = glyphEffects[i];
        if (g.age < 0) continue;
        const t = clamp(g.age / g.ttl, 0, 1);
        const ease = 1 - Math.pow(1 - t, 3);
        const rad = lerp(g.r0, g.r1, ease);
        const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
        const rot = g.rotation + g.spin * g.age;
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(rot);

        if (g.kind === 'hex_shield') {
          ctx.globalAlpha = alpha * 0.2;
          ctx.fillStyle = g.color;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            const px = Math.cos(a) * rad;
            const py = Math.sin(a) * rad;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = alpha * 0.92;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 3.2 * (1 - t * 0.45);
          ctx.stroke();
          ctx.strokeStyle = g.secondary;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3 + Math.PI / 6;
            const px = Math.cos(a) * rad * 0.72;
            const py = Math.sin(a) * rad * 0.72;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        } else if (g.kind === 'star_mandala') {
          const pts = 8;
          ctx.globalAlpha = alpha * 0.16;
          ctx.fillStyle = g.color;
          ctx.beginPath();
          for (let k = 0; k < pts * 2; k++) {
            const a = (k * Math.PI) / pts;
            const rr = k % 2 === 0 ? rad : rad * 0.48;
            if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
            else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = alpha * 0.9;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 2.6 * (1 - t * 0.4);
          ctx.stroke();
          ctx.strokeStyle = g.secondary;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.68, 0, TWO_PI);
          ctx.stroke();
        } else if (g.kind === 'boomerang_ring') {
          ctx.globalAlpha = alpha * 0.92;
          for (let k = 0; k < 3; k++) {
            const a0 = (k * TWO_PI) / 3;
            ctx.strokeStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.lineWidth = 6.5 * (1 - t * 0.45);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(0, 0, rad, a0, a0 + 1.15);
            ctx.stroke();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2.0 * (1 - t * 0.4);
            ctx.beginPath();
            ctx.arc(0, 0, rad, a0 + 0.12, a0 + 1.0);
            ctx.stroke();
          }
        } else if (g.kind === 'blade_halo') {
          ctx.globalAlpha = alpha * 0.92;
          const n = 8;
          for (let k = 0; k < n; k++) {
            const a = (k * TWO_PI) / n;
            ctx.save();
            ctx.rotate(a);
            ctx.translate(rad, 0);
            ctx.fillStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.beginPath();
            ctx.moveTo(15, 0);
            ctx.lineTo(-6, -4.5);
            ctx.lineTo(-2, 0);
            ctx.lineTo(-6, 4.5);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        } else if (g.kind === 'molten_shatter') {
          ctx.globalAlpha = alpha * 0.88;
          const wedges = 8;
          for (let k = 0; k < wedges; k++) {
            const a = (k * TWO_PI) / wedges;
            ctx.strokeStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.lineWidth = 4.2 * (1 - t * 0.5);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * rad * 0.28, Math.sin(a) * rad * 0.28);
            ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            ctx.stroke();
          }
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([10, 8]);
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.82, 0, TWO_PI);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (g.kind === 'jaws') {
          const snap = t < 0.45 ? t / 0.45 : 1;
          const gap = lerp(rad * 0.55, 6, snap * snap);
          ctx.globalAlpha = alpha * 0.95;
          for (const dir of [-1, 1]) {
            ctx.save();
            ctx.scale(1, dir);
            ctx.strokeStyle = g.color;
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(0, gap, rad * 0.62, Math.PI * 1.15, Math.PI * 1.85);
            ctx.stroke();
            ctx.fillStyle = '#FFF1F2';
            for (let f = -2; f <= 2; f++) {
              const fa = Math.PI * 1.5 + f * 0.14;
              const fx0 = Math.cos(fa) * rad * 0.62;
              const fy0 = gap + Math.sin(fa) * rad * 0.62;
              ctx.beginPath();
              ctx.moveTo(fx0 - 5, fy0);
              ctx.lineTo(fx0 + 5, fy0);
              ctx.lineTo(fx0, fy0 + (f === 0 ? 18 : 13));
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }
        } else if (g.kind === 'singularity') {
          ctx.globalAlpha = alpha * 0.85;
          ctx.fillStyle = 'rgba(15, 5, 34, 0.72)';
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(8, rad * 0.45), 0, TWO_PI);
          ctx.fill();
          for (let k = 0; k < 10; k++) {
            const a = (k * TWO_PI) / 10;
            ctx.strokeStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
            ctx.lineTo(Math.cos(a + 0.35) * rad * 0.35, Math.sin(a + 0.35) * rad * 0.35);
            ctx.stroke();
          }
        } else if (g.kind === 'clock_rewind') {
          ctx.globalAlpha = alpha * 0.88;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, TWO_PI);
          ctx.stroke();
          for (let k = 0; k < 12; k++) {
            const a = (k * TWO_PI) / 12;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * rad * 0.82, Math.sin(a) * rad * 0.82);
            ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
            ctx.stroke();
          }
          ctx.strokeStyle = g.secondary;
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(rad * 0.65, 0);
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -rad * 0.45);
          ctx.stroke();
        } else if (g.kind === 'toxic_sigil') {
          ctx.globalAlpha = alpha * 0.2;
          ctx.fillStyle = g.color;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, TWO_PI);
          ctx.fill();
          ctx.globalAlpha = alpha * 0.88;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 3;
          ctx.setLineDash([12, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, TWO_PI);
          ctx.stroke();
          ctx.setLineDash([]);
          for (let k = 0; k < 6; k++) {
            const a = (k * TWO_PI) / 6;
            ctx.fillStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * rad * 0.6, Math.sin(a) * rad * 0.6, 5 + (1 - t) * 4, 0, TWO_PI);
            ctx.fill();
          }
        } else if (g.kind === 'card_swirl') {
          ctx.globalAlpha = alpha * 0.9;
          for (let k = 0; k < 4; k++) {
            const a = (k * TWO_PI) / 4;
            ctx.save();
            ctx.rotate(a);
            ctx.translate(rad, 0);
            ctx.fillStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.strokeStyle = '#FFFBEB';
            ctx.lineWidth = 1.4;
            drawRoundedRect(ctx, -6, -9, 12, 18, 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        } else if (g.kind === 'ember_spiral') {
          ctx.globalAlpha = alpha * 0.88;
          for (let k = 0; k < 3; k++) {
            const a0 = (k * TWO_PI) / 3;
            ctx.strokeStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.lineWidth = 4.2 * (1 - t * 0.45);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(0, 0, rad * (0.65 + k * 0.14), a0, a0 + 1.6);
            ctx.stroke();
          }
        } else if (g.kind === 'prism_shatter') {
          ctx.globalAlpha = alpha * 0.92;
          for (let k = 0; k < 6; k++) {
            const a = (k * TWO_PI) / 6;
            ctx.save();
            ctx.rotate(a);
            ctx.translate(rad, 0);
            ctx.fillStyle = k % 2 === 0 ? g.color : g.secondary;
            ctx.beginPath();
            ctx.moveTo(9, 0);
            ctx.lineTo(0, -5);
            ctx.lineTo(-9, 0);
            ctx.lineTo(0, 5);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        } else if (g.kind === 'status_puff') {
          ctx.globalAlpha = alpha * 0.72;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 2.6;
          ctx.setLineDash([4, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, TWO_PI);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // power_aura: upward power chevrons & radiant ring
          ctx.globalAlpha = alpha * 0.88;
          ctx.strokeStyle = g.color;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.82, 0, TWO_PI);
          ctx.stroke();
          ctx.rotate(-rot); // keep chevrons upright
          ctx.strokeStyle = g.secondary;
          ctx.lineWidth = 2.6;
          for (let k = -1; k <= 1; k++) {
            const cy = -t * 36 + k * 14;
            ctx.beginPath();
            ctx.moveTo(-14, cy + 6);
            ctx.lineTo(0, cy - 6);
            ctx.lineTo(14, cy + 6);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 2. Sky-to-Ground Pillars / Meteors / Lightning Bolts / Power Ascension Beams
      for (let i = 0; i < pillarEffects.length; i++) {
        const p = pillarEffects[i];
        if (p.age < 0) continue;
        const t = clamp(p.age / p.ttl, 0, 1);
        const alpha = 1 - t;
        ctx.save();
        if (p.kind === 'meteor') {
          const dropT = Math.min(1, t / 0.34);
          const headX = lerp(p.x + p.topOffsetX, p.x, dropT);
          const headY = lerp(p.y - p.height, p.y, dropT);
          ctx.globalAlpha = alpha * 0.92;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.width * (1 - t * 0.6);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x + p.topOffsetX, p.y - p.height);
          ctx.lineTo(headX, headY);
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = p.width * 0.38 * (1 - t * 0.5);
          ctx.stroke();
          if (dropT < 1) {
            ctx.fillStyle = p.core;
            ctx.beginPath();
            ctx.arc(headX, headY, p.width * 0.55, 0, TWO_PI);
            ctx.fill();
          }
        } else if (p.kind === 'lightning') {
          ctx.globalAlpha = alpha;
          const segs = 6;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.width * 0.55 * (1 - t * 0.5);
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x + p.topOffsetX, p.y - p.height);
          for (let s = 1; s < segs; s++) {
            const frac = s / segs;
            const jx = Math.sin(animTime * 110 + i * 9 + s * 5) * 18;
            ctx.lineTo(lerp(p.x + p.topOffsetX, p.x, frac) + jx, lerp(p.y - p.height, p.y, frac));
          }
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          // Ground flash ellipse
          ctx.fillStyle = p.core;
          ctx.globalAlpha = alpha * 0.4;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.radius * (0.4 + t * 0.6), p.radius * 0.35 * (0.4 + t * 0.6), 0, 0, TWO_PI);
          ctx.fill();
        } else {
          // celestial / ascend / summon vertical light column
          const w = p.width * (p.kind === 'celestial' ? (1 - t * 0.65) : (0.55 + t * 0.55));
          const grad = ctx.createLinearGradient(p.x, p.y - p.height, p.x, p.y);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(0.45, p.color);
          grad.addColorStop(1, p.core || '#FFFFFF');
          ctx.globalAlpha = alpha * (p.kind === 'celestial' ? 0.82 : 0.62);
          ctx.fillStyle = grad;
          ctx.fillRect(p.x - w * 0.5, p.y - p.height, w, p.height);
          ctx.globalAlpha = alpha * 0.92;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(p.x - w * 0.18, p.y - p.height * 0.85, w * 0.36, p.height * 0.85);
          // Ground flare ellipse
          ctx.fillStyle = p.color;
          ctx.globalAlpha = alpha * 0.38;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, Math.max(18, w * 0.95), Math.max(8, w * 0.36), 0, 0, TWO_PI);
          ctx.fill();
        }
        ctx.restore();
      }

      // 3. Targeted Skill Beams / Lances / Homing Volleys / Construct Command Tethers
      for (let i = 0; i < beamEffects.length; i++) {
        const b = beamEffects[i];
        if (b.age < 0) continue;
        const t = clamp(b.age / b.ttl, 0, 1);
        const alpha = 1 - t;
        ctx.save();
        ctx.globalAlpha = alpha * 0.95;
        ctx.lineCap = 'round';
        const drawPath = () => {
          ctx.beginPath();
          ctx.moveTo(b.x1, b.y1);
          if (b.style === 'curve') {
            const mx = (b.x1 + b.x2) * 0.5;
            const my = (b.y1 + b.y2) * 0.5;
            const dx = b.x2 - b.x1;
            const dy = b.y2 - b.y1;
            const sign = (i % 2 === 0 ? 1 : -1) * 0.24;
            ctx.quadraticCurveTo(mx - dy * sign, my + dx * sign, b.x2, b.y2);
          } else {
            ctx.lineTo(b.x2, b.y2);
          }
        };
        ctx.strokeStyle = b.color;
        ctx.lineWidth = (b.width * 2.1) * (1 - t * 0.5);
        drawPath();
        ctx.stroke();
        ctx.strokeStyle = b.core;
        ctx.lineWidth = Math.max(1.2, b.width * 0.75 * (1 - t * 0.4));
        drawPath();
        ctx.stroke();
        ctx.restore();
      }

      // 4. Crisp Blade Slash Lines (single cuts, X-slashes, multi-hit flurries, blade rain!)
      for (let i = 0; i < slashLines.length; i++) {
        const s = slashLines[i];
        if (s.age < 0) continue;
        const t = clamp(s.age / s.ttl, 0, 1);
        const alpha = 1 - t;
        const half = s.len * (0.55 + t * 0.55) * 0.5;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.globalAlpha = alpha * 0.95;
        ctx.lineCap = 'round';
        const bend = s.curve * s.len;
        const strokeSlash = (style, lw) => {
          ctx.strokeStyle = style;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(-half, 0);
          ctx.quadraticCurveTo(0, -bend, half, 0);
          ctx.stroke();
        };
        strokeSlash(s.color, s.width * (1 - t * 0.55));
        strokeSlash(s.core, Math.max(1.3, s.width * 0.42 * (1 - t * 0.5)));
        ctx.restore();
      }

      // 5. Melee Weapon Swing Arcs
      for (let i = 0; i < slashEffects.length; i++) {
        const s = slashEffects[i];
        const t = clamp(s.age / s.ttl, 0, 1);
        const alpha = 1 - t;
        const startA = s.angle - s.arc * 0.5;
        const endA = s.angle + s.arc * 0.5;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.globalAlpha = alpha * 0.3;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, s.radius, startA, endA);
        ctx.closePath();
        ctx.fill();

        ctx.globalAlpha = alpha * 0.96;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 7 * (1 - t * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * (0.94 + t * 0.08), startA, endA);
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.4 * (1 - t * 0.4);
        ctx.beginPath();
        ctx.arc(0, 0, s.radius * (0.96 + t * 0.08), startA + 0.08, endA - 0.08);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Enemy Death Hull Shatter Shards
      for (let i = 0; i < deathShards.length; i++) {
        const d = deathShards[i];
        const t = clamp(d.age / d.ttl, 0, 1);
        const sz = d.size * (1 - t * 0.6);
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.angle);
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = d.color;
        ctx.strokeStyle = d.edge;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sz, 0);
        ctx.lineTo(-sz * 0.7, -sz * 0.65);
        ctx.lineTo(-sz * 0.5, sz * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      for (let i = 0; i < lightningEffects.length; i++) {
        const l = lightningEffects[i];
        const t = clamp(l.age / l.ttl, 0, 1);
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 3.2 * (1 - t * 0.5);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let p = 0; p < l.points.length; p++) {
          const pt = l.points[p];
          if (p === 0) {
            ctx.moveTo(pt.x, pt.y);
          } else {
            const prev = l.points[p - 1];
            const mx = (prev.x + pt.x) * 0.5 + (Math.sin(animTime * 90 + p * 7) * 9);
            const my = (prev.y + pt.y) * 0.5 + (Math.cos(animTime * 80 + p * 5) * 9);
            ctx.lineTo(mx, my);
            ctx.lineTo(pt.x, pt.y);
          }
        }
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.layer !== layerName) continue;
      const t = clamp(p.age / p.ttl, 0, 1);
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (1 - t * 0.45), 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFloatingNumbers() {
    if (floatingNumbers.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < floatingNumbers.length; i++) {
      const f = floatingNumbers[i];
      const t = clamp(f.age / f.ttl, 0, 1);
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      const pop = t < 0.14 ? lerp(0.7, 1.15, t / 0.14) : 1;
      const fontSize = Math.round(13 * f.scale * pop);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = `700 ${fontSize}px "Cascadia Code", "Segoe UI", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(9, 12, 22, 0.88)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // L5: MAP INTERACTABLES & FRIENDLY SUMMONS / CONSTRUCTS
  // -------------------------------------------------------------------------
  function isInteractableSpent(it) {
    if (!it) return true;
    if (it.opened || it.used || it.depleted || it.exhausted) return true;
    if (it.maxUses != null && Number(it.uses || 0) >= Number(it.maxUses)) return true;
    return false;
  }

  function getInteractablePrice(it) {
    return Math.max(0, Math.round(Number(it.currentPrice ?? it.price ?? it.cost ?? it.baseCost ?? 0)));
  }

  function drawInteractables(interactables, gold, player) {
    if (!Array.isArray(interactables) || interactables.length === 0) return;

    for (let i = 0; i < interactables.length; i++) {
      const it = interactables[i];
      if (!it) continue;

      const x = it.x ?? 0;
      const y = it.y ?? 0;
      const kind = String(it.kind || INTERACTABLE_KINDS.CHEST_WHITE);
      const spent = isInteractableSpent(it);
      const price = getInteractablePrice(it);
      const affordable = gold >= price;
      const meta = (T.interactables && T.interactables[kind]) || { color: '#E2E8F0', accent: '#94A3B8' };
      const pulse = 0.5 + 0.5 * Math.sin(animTime * 3.2 + i * 1.3);
      const dist = player ? hypot(x - player.x, y - player.y) : 9999;
      const inRange = !spent && dist <= CHEST_INTERACT_RADIUS;

      ctx.save();
      ctx.translate(x, y);

      // Gentle ground aura on unopened interactables
      if (!spent) {
        const auraR = inRange ? 36 + pulse * 4 : 28 + pulse * 3;
        ctx.fillStyle = meta.color;
        ctx.globalAlpha = inRange ? 0.18 : 0.09 + pulse * 0.05;
        ctx.beginPath();
        ctx.arc(0, 4, auraR, 0, TWO_PI);
        ctx.fill();

        if (inRange) {
          ctx.globalAlpha = 0.72;
          ctx.strokeStyle = affordable ? C.hpGreen : C.brass;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(0, 4, 34, 0, TWO_PI);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      ctx.globalAlpha = spent ? 0.42 : 1;

      // Distinct silhouette per interactable kind
      if (kind === INTERACTABLE_KINDS.CHEST_WHITE) {
        // Compact silver-brass astral coffer
        ctx.fillStyle = spent ? '#141926' : '#1E2942';
        ctx.strokeStyle = spent ? '#475569' : '#E2E8F0';
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, -16, -6, 32, 20, 4);
        ctx.fill();
        ctx.stroke();

        // Lid (tilted open if spent)
        ctx.save();
        if (spent) {
          ctx.translate(-16, -6);
          ctx.rotate(-0.55);
          ctx.translate(16, 6);
        }
        ctx.fillStyle = spent ? '#1A2233' : '#334155';
        drawRoundedRect(ctx, -17, -14, 34, 10, 4);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Brass lock clasp
        ctx.fillStyle = spent ? '#64748B' : C.brassBright;
        ctx.fillRect(-3.5, -6, 7, 8);
      } else if (kind === INTERACTABLE_KINDS.CHEST_GREEN) {
        // Large emerald arcane reliquary chest
        ctx.fillStyle = spent ? '#111F1B' : '#103227';
        ctx.strokeStyle = spent ? '#3F6B5A' : '#34D399';
        ctx.lineWidth = 2.4;
        drawRoundedRect(ctx, -21, -7, 42, 23, 5);
        ctx.fill();
        ctx.stroke();

        ctx.save();
        if (spent) {
          ctx.translate(-21, -7);
          ctx.rotate(-0.52);
          ctx.translate(21, 7);
        }
        ctx.fillStyle = spent ? '#172E26' : '#154737';
        ctx.beginPath();
        ctx.moveTo(-22, -6);
        ctx.quadraticCurveTo(-22, -19, 0, -19);
        ctx.quadraticCurveTo(22, -19, 22, -6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Brass bands & emerald diamond gem
        ctx.strokeStyle = spent ? '#52605A' : C.brassBright;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-11, -15);
        ctx.lineTo(-11, 15);
        ctx.moveTo(11, -15);
        ctx.lineTo(11, 15);
        ctx.stroke();

        ctx.fillStyle = spent ? '#346353' : '#6EE7B7';
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(5, -5);
        ctx.lineTo(0, 1);
        ctx.lineTo(-5, -5);
        ctx.closePath();
        ctx.fill();
      } else if (kind === INTERACTABLE_KINDS.MULTISHOP) {
        // 3-Screen Holographic Multishop Terminal
        ctx.fillStyle = spent ? '#121A26' : '#0E243B';
        ctx.strokeStyle = spent ? '#475569' : '#38BDF8';
        ctx.lineWidth = 2.2;
        drawRoundedRect(ctx, -26, -15, 52, 26, 5);
        ctx.fill();
        ctx.stroke();

        // Stand base
        ctx.fillStyle = spent ? '#334155' : C.brass;
        ctx.fillRect(-10, 11, 20, 5);

        // 3 mini glowing screens
        const screenColors = ['#38BDF8', '#34D399', '#FBBF24'];
        for (let s = 0; s < 3; s++) {
          const sx = -21 + s * 15;
          ctx.fillStyle = spent ? '#1E293B' : 'rgba(15, 23, 42, 0.9)';
          ctx.strokeStyle = spent ? '#334155' : screenColors[s];
          ctx.lineWidth = 1.4;
          drawRoundedRect(ctx, sx, -10, 12, 16, 2);
          ctx.fill();
          ctx.stroke();
          if (!spent) {
            ctx.fillStyle = screenColors[s];
            ctx.globalAlpha = 0.55 + pulse * 0.35;
            ctx.beginPath();
            ctx.arc(sx + 6, -2, 3, 0, TWO_PI);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
      } else if (kind === INTERACTABLE_KINDS.SHRINE_CHANCE) {
        // Golden Fortune Altar with hovering octahedron
        ctx.fillStyle = spent ? '#211C15' : '#2D2110';
        ctx.strokeStyle = spent ? '#6B5D47' : C.brassBright;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-18, 16);
        ctx.lineTo(18, 16);
        ctx.lineTo(12, 5);
        ctx.lineTo(-12, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Pillar
        ctx.fillRect(-6, -6, 12, 11);
        ctx.strokeRect(-6, -6, 12, 11);

        // Hovering golden crystal
        const bob = spent ? 0 : Math.sin(animTime * 4 + i) * 3.5;
        ctx.fillStyle = spent ? '#574B36' : '#FBBF24';
        ctx.strokeStyle = spent ? '#78694F' : '#FEF3C7';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -24 + bob);
        ctx.lineTo(9, -14 + bob);
        ctx.lineTo(0, -4 + bob);
        ctx.lineTo(-9, -14 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (kind === INTERACTABLE_KINDS.SHRINE_CARD) {
        // Velvet-Violet Card Shrine Lectern + 3 floating tarot slabs
        ctx.fillStyle = spent ? '#1A1424' : '#26143D';
        ctx.strokeStyle = spent ? '#5B4B75' : '#C084FC';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-17, 16);
        ctx.lineTo(17, 16);
        ctx.lineTo(11, 4);
        ctx.lineTo(-11, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        const bob = spent ? 0 : Math.sin(animTime * 3.4 + i) * 3;
        const angles = [-0.28, 0, 0.28];
        const offsets = [-10, 0, 10];
        for (let k = 0; k < 3; k++) {
          ctx.save();
          ctx.translate(offsets[k], -12 + bob + Math.abs(k - 1) * 2);
          ctx.rotate(angles[k]);
          ctx.fillStyle = spent ? '#231B30' : '#3B1E66';
          ctx.strokeStyle = spent ? '#5B4B75' : (k === 1 ? C.brassBright : '#D8B4FE');
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, -5.5, -9, 11, 16, 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore();

      // Floating crisp Gold Price Pill above unopened interactables
      if (!spent && price > 0) {
        const label = `${price}g`;
        ctx.save();
        ctx.font = '700 11px "Cascadia Code", "Segoe UI", sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 22;
        const ph = 18;
        const px = x - pw * 0.5;
        const py = y - 40;

        drawRoundedRect(ctx, px, py, pw, ph, 9);
        ctx.fillStyle = 'rgba(11, 15, 28, 0.9)';
        ctx.fill();
        ctx.strokeStyle = affordable ? '#34D399' : 'rgba(248, 113, 113, 0.65)';
        ctx.lineWidth = affordable ? 1.5 : 1.1;
        ctx.stroke();

        // Tiny gold coin dot
        ctx.fillStyle = affordable ? C.goldCoin : '#B45309';
        ctx.beginPath();
        ctx.arc(px + 8.5, py + ph * 0.5, 3.2, 0, TWO_PI);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = affordable ? '#6EE7B7' : '#FCA5A5';
        ctx.fillText(label, px + 15, py + ph * 0.5 + 0.5);
        ctx.restore();
      }
    }
  }

  function drawConstructs(constructs, player) {
    if (!Array.isArray(constructs) || constructs.length === 0) return;

    for (let i = 0; i < constructs.length; i++) {
      const s = constructs[i];
      if (!s) continue;
      const kind = String(s.kind || s.summonKind || 'hunter').toLowerCase();
      const x = s.x ?? player?.x ?? 0;
      const y = s.y ?? player?.y ?? 0;
      const mint = C.summonMint || '#2DD4BF';

      ctx.save();
      ctx.translate(x, y);

      if (kind === 'orbit_shield') {
        // Curved glowing defensive arc perpendicular to vector from player
        const ang = Number.isFinite(s.angle)
          ? s.angle
          : (player ? Math.atan2(y - player.y, x - player.x) : animTime * 2);
        ctx.rotate(ang);
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.shadowColor = mint;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(-8, 0, 18, -0.78, 0.78);
        ctx.stroke();

        ctx.strokeStyle = '#ECFEFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-8, 0, 18, -0.62, 0.62);
        ctx.stroke();
      } else if (kind === 'orbit_blade') {
        // Fast-spinning 4-point mint-emerald shuriken star
        ctx.rotate(animTime * 9.5 + i * 1.4);
        ctx.fillStyle = 'rgba(45, 212, 191, 0.25)';
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = mint;
        ctx.strokeStyle = '#CCFBF1';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const r = k % 2 === 0 ? 13 : 4.2;
          const a = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (kind === 'turret') {
        // Hexagonal floating brass-teal crystal pylon
        ctx.fillStyle = 'rgba(45, 212, 191, 0.16)';
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = '#113034';
        ctx.strokeStyle = mint;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + animTime * 0.5;
          const rx = Math.cos(a) * 12;
          const ry = Math.sin(a) * 12;
          if (k === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Aim barrel
        const aim = Number.isFinite(s.angle) ? s.angle : 0;
        ctx.rotate(aim);
        ctx.fillStyle = C.brassBright;
        ctx.fillRect(0, -2.5, 14, 5);
        ctx.fillStyle = '#ECFEFF';
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, TWO_PI);
        ctx.fill();
      } else {
        // hunter: Sleek directional winged dart/hound silhouette
        const ang = Number.isFinite(s.angle)
          ? s.angle
          : Math.atan2(s.vy || 0, s.vx || 1);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(45, 212, 191, 0.26)';
        ctx.beginPath();
        ctx.moveTo(-14, -7);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-14, 7);
        ctx.lineTo(13, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = mint;
        ctx.strokeStyle = '#CCFBF1';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(13, 0);
        ctx.lineTo(-7, -8);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-7, 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = C.brassBright;
        ctx.beginPath();
        ctx.arc(2, 0, 2.5, 0, TWO_PI);
        ctx.fill();
      }

      // Subtle duration progress arc if timed
      const dur = Number(s.durationSec ?? s.duration ?? 0);
      const rem = Number(s.remainingSec ?? s.ttl ?? 0);
      if (dur > 0 && rem > 0 && rem < dur) {
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 17, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * clamp(rem / dur, 0, 1));
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // L4: ENEMIES (Normal, Gold-Crowned Elites, Crimson Multi-Ring Bosses)
  // -------------------------------------------------------------------------
  function drawEnemyShape(behavior, r, fill, stroke, angle) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;

    if (behavior === 'boss') {
      // Multi-ring imposing crimson astral boss
      ctx.save();
      ctx.rotate(animTime * 0.9);
      ctx.strokeStyle = C.bossCrimson;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 9, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      ctx.save();
      ctx.rotate(-animTime * 1.4);
      ctx.strokeStyle = C.brassBright;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * TWO_PI) / 8;
        const rad = k % 2 === 0 ? r + 3 : r - 4;
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Glowing crimson core eye
      ctx.fillStyle = '#FF3B30';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.38, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#FFF1F2';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.16, 0, TWO_PI);
      ctx.fill();
      return;
    }

    ctx.save();
    ctx.rotate(angle);
    if (behavior === 'ranged') {
      // Hooded diamond caster
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0);
      ctx.lineTo(0, -r * 0.95);
      ctx.lineTo(-r * 1.15, 0);
      ctx.lineTo(0, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FF6B4A';
      ctx.beginPath();
      ctx.arc(r * 0.25, 0, r * 0.28, 0, TWO_PI);
      ctx.fill();
    } else if (behavior === 'stalker') {
      // Razor triangular dart hound
      ctx.beginPath();
      ctx.moveTo(r * 1.4, 0);
      ctx.lineTo(-r * 0.95, -r * 0.95);
      ctx.lineTo(-r * 0.35, 0);
      ctx.lineTo(-r * 0.95, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (behavior === 'golem') {
      // Heavy armored octagon with shoulder plates
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * TWO_PI) / 8 + Math.PI / 8;
        if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = C.brass;
      ctx.lineWidth = 2;
      ctx.strokeRect(-r * 0.45, -r * 0.45, r * 0.9, r * 0.9);
    } else {
      // melee_grunt: Angular pentagonal vanguard hull
      ctx.beginPath();
      ctx.moveTo(r * 1.15, 0);
      ctx.lineTo(r * 0.25, -r * 0.95);
      ctx.lineTo(-r * 0.95, -r * 0.65);
      ctx.lineTo(-r * 0.95, r * 0.65);
      ctx.lineTo(r * 0.25, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawEnemies(enemies, player) {
    if (!Array.isArray(enemies) || enemies.length === 0) return;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || (e.hp != null && e.hp <= 0)) continue;

      const x = e.x ?? 0;
      const y = e.y ?? 0;
      const r = clamp(Number(e.radius || (e.isBoss ? 34 : 15)), 9, 52);
      const isBoss = Boolean(e.isBoss || String(e.behavior || e.templateId || '').includes('boss'));
      const affixes = Array.isArray(e.affixes) ? e.affixes : [];
      const isElite = !isBoss && Boolean(e.isElite || affixes.length > 0);

      // Detect HP drop for crisp hit-flash & tactile squash pop
      const eid = e.id != null ? e.id : `e_${i}`;
      const prevHp = enemyPrevHp.get(eid);
      if (prevHp != null && e.hp < prevHp) {
        enemyHitFlashes.set(eid, 0.11);
        enemySquash.set(eid, 0.12);
      }
      enemyPrevHp.set(eid, e.hp);
      const flashing = (e.hitFlash > 0) || (enemyHitFlashes.get(eid) > 0);
      const sqRem = enemySquash.get(eid) || 0;
      const sqT = sqRem > 0 ? clamp(sqRem / 0.12, 0, 1) : 0;

      const rawKind = String(e.behavior || e.kind || e.templateId || 'melee').toLowerCase();
      const behavior = isBoss ? 'boss'
        : rawKind.includes('ranged') ? 'ranged'
        : rawKind.includes('stalker') || rawKind.includes('fast') ? 'stalker'
        : rawKind.includes('golem') || rawKind.includes('tank') ? 'golem'
        : 'melee';

      const angle = Number.isFinite(e.angle)
        ? e.angle
        : (player ? Math.atan2(player.y - y, player.x - x) : 0);

      ctx.save();
      ctx.translate(x, y);

      // Ground contact shadow
      ctx.fillStyle = 'rgba(4, 6, 12, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.65, r * 0.85, r * 0.38, 0, 0, TWO_PI);
      ctx.fill();

      // Gold aura ring for Elites
      if (isElite) {
        ctx.strokeStyle = C.eliteGold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, 0, TWO_PI);
        ctx.stroke();
      }

      const hullFill = flashing ? '#FFF7ED' : (e.color || (isBoss ? '#4C1124' : C.enemyHull));
      const hullStroke = flashing ? '#FFFFFF' : (isBoss ? C.bossCrimson : isElite ? C.eliteGold : C.enemyStroke);
      if (sqT > 0) {
        ctx.save();
        ctx.scale(1 + sqT * 0.24, 1 - sqT * 0.18);
        drawEnemyShape(behavior, r, hullFill, hullStroke, angle);
        ctx.restore();
      } else {
        drawEnemyShape(behavior, r, hullFill, hullStroke, angle);
      }

      // Gold crown + affix dots for Elites
      if (isElite) {
        const cy = -r - 10;
        ctx.fillStyle = C.eliteGold;
        ctx.strokeStyle = '#FFFBEB';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-7, cy + 4);
        ctx.lineTo(-8, cy - 3);
        ctx.lineTo(-3, cy + 1);
        ctx.lineTo(0, cy - 5);
        ctx.lineTo(3, cy + 1);
        ctx.lineTo(8, cy - 3);
        ctx.lineTo(7, cy + 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Colored affix pips
        const count = Math.min(4, affixes.length);
        for (let a = 0; a < count; a++) {
          const ax = (a - (count - 1) * 0.5) * 7.5;
          ctx.fillStyle = AFFIX_COLORS[a % AFFIX_COLORS.length];
          ctx.strokeStyle = '#0C101D';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(ax, r + 6, 2.8, 0, TWO_PI);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Crisp HP bar (always for Boss/Elite or damaged normal enemies)
      const hp = Math.max(0, Number(e.hp ?? 0));
      const maxHp = Math.max(1, Number(e.maxHp ?? hp ?? 1));
      const hpRatio = clamp(hp / maxHp, 0, 1);
      if (isBoss || isElite || hpRatio < 0.999) {
        const bw = isBoss ? 86 : isElite ? 42 : 30;
        const bh = isBoss ? 7 : 4.5;
        const bx = -bw * 0.5;
        const by = isBoss ? -r - 22 : -r - (isElite ? 22 : 12);

        ctx.fillStyle = 'rgba(9, 12, 22, 0.88)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = isBoss ? C.bossCrimson : isElite ? C.eliteGold : C.hpRed;
        ctx.fillRect(bx, by, bw * hpRatio, bh);

        // Boss 60% and 30% phase marker notches
        if (isBoss) {
          ctx.fillStyle = '#FFFBEB';
          ctx.fillRect(bx + bw * 0.6 - 0.8, by - 1.5, 1.6, bh + 3);
          ctx.fillRect(bx + bw * 0.3 - 0.8, by - 1.5, 1.6, bh + 3);
        }
      }

      // Status icons strip underneath/beside HP
      const statuses = normalizeStatuses(e.statuses);
      if (statuses.length > 0) {
        const show = statuses.slice(0, 5);
        const spacing = 11;
        const startX = -((show.length - 1) * spacing) * 0.5;
        const sy = r + (isElite ? 15 : 9);
        ctx.font = '700 8px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let s = 0; s < show.length; s++) {
          const st = show[s];
          const sty = STATUS_STYLE[st.id] || { color: '#94A3B8', text: '#FFF', glyph: '•' };
          const sx = startX + s * spacing;
          ctx.fillStyle = sty.color;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.8, 0, TWO_PI);
          ctx.fill();
          ctx.fillStyle = '#090C16';
          ctx.fillText(st.stacks > 1 ? String(Math.min(9, st.stacks)) : sty.glyph, sx, sy + 0.5);
        }
      }

      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // L3: PLAYER ASTRAL HERO TOKEN
  // -------------------------------------------------------------------------
  function drawPlayer(player, run) {
    if (!player) return;
    const x = player.x ?? ARENA_WIDTH / 2;
    const y = player.y ?? ARENA_HEIGHT / 2;
    const r = clamp(Number(player.radius || 16), 12, 24);
    const shield = Number(run?.shield ?? player.shield ?? 0);
    const maxHp = Math.max(1, Number(run?.maxHp ?? player.maxHp ?? 100));
    const invuln = Number(player.invulnSec ?? player.invulnTimer ?? player.invuln ?? 0);
    const heroId = String(run?.heroId || player.heroId || 'hero_astra').toLowerCase();

    const aimAngle = Number.isFinite(player.aimAngle)
      ? player.aimAngle
      : Number.isFinite(player.facingAngle)
      ? player.facingAngle
      : Number.isFinite(player.angle)
      ? player.angle
      : Math.atan2(player.vy || 0, player.vx || 1);

    const heroColor = heroId.includes('vick')
      ? '#34D399'
      : heroId.includes('baal')
      ? '#F59E0B'
      : (C.playerCore || '#38BDF8');

    ctx.save();
    ctx.translate(x, y);

    // Invuln blink flash
    if (invuln > 0) {
      const blink = Math.sin(animTime * 42) > 0;
      ctx.globalAlpha = blink ? 0.42 : 0.96;
    }

    // Blue Shield Halo Ring when shield > 0
    if (shield > 0) {
      const shieldRatio = clamp(shield / maxHp, 0.15, 1.5);
      const pulse = 0.5 + 0.5 * Math.sin(animTime * 5);
      ctx.save();
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.12 + 0.06 * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, r + 9, 0, TWO_PI);
      ctx.fill();

      ctx.rotate(-animTime * 1.1);
      ctx.strokeStyle = C.shieldBlue || '#38BDF8';
      ctx.lineWidth = 2.6 + Math.min(1.5, shieldRatio);
      ctx.setLineDash([12, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 8.5, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Directional weapon aim / swing indicator
    ctx.save();
    ctx.rotate(aimAngle);
    ctx.strokeStyle = 'rgba(246, 217, 139, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, -0.52, 0.52);
    ctx.stroke();

    // Pointer arrowhead
    ctx.fillStyle = C.brassBright;
    ctx.beginPath();
    ctx.moveTo(r + 12, 0);
    ctx.lineTo(r + 5, -4.5);
    ctx.lineTo(r + 5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Player main astral medallion body
    ctx.fillStyle = '#121A2F';
    ctx.strokeStyle = C.playerRing || '#F59E0B';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    // Inner hero-colored star crest
    ctx.fillStyle = heroColor;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, TWO_PI);
    ctx.fill();

    // Antique brass inner filigree
    ctx.strokeStyle = '#FFFBEB';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, TWO_PI);
    ctx.stroke();

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // L2: ENEMY DANGER TELEGRAPHS & ENEMY BULLETS (STRICTLY ABOVE FRIENDLY FX!)
  // -------------------------------------------------------------------------
  function drawTelegraphs(telegraphs) {
    if (!Array.isArray(telegraphs) || telegraphs.length === 0) return;
    const red = C.enemyDanger || '#FF3B30';

    for (let i = 0; i < telegraphs.length; i++) {
      const tg = telegraphs[i];
      if (!tg) continue;

      const x = tg.x ?? 0;
      const y = tg.y ?? 0;
      const dur = Math.max(0.001, Number(tg.durationSec ?? tg.duration ?? 1));
      const rem = Number(tg.remainingSec ?? tg.remaining ?? tg.ttl ?? 0);
      const p = Number.isFinite(tg.progress)
        ? clamp(tg.progress, 0, 1)
        : clamp(1 - rem / dur, 0, 1);

      const shape = String(tg.shape || tg.kind || tg.type || 'circle').toLowerCase();
      const hot = p > 0.84;
      const strokeCol = hot ? '#FF6B4A' : red;

      ctx.save();
      if (shape === 'line' || shape === 'beam' || shape === 'rect') {
        const angle = Number.isFinite(tg.angle)
          ? tg.angle
          : (Number.isFinite(tg.x2) ? Math.atan2((tg.y2 ?? y) - y, (tg.x2 ?? x) - x) : 0);
        const len = Number(tg.length ?? tg.range ?? (Number.isFinite(tg.x2) ? hypot(tg.x2 - x, (tg.y2 ?? y) - y) : 260));
        const wid = Number(tg.width ?? (tg.radius ? tg.radius * 2 : 34));

        ctx.translate(x, y);
        ctx.rotate(angle);

        ctx.fillStyle = 'rgba(255, 59, 48, 0.16)';
        ctx.fillRect(0, -wid * 0.5, len, wid);

        // Growing inner danger fill
        ctx.fillStyle = hot ? 'rgba(255, 107, 74, 0.42)' : 'rgba(255, 59, 48, 0.34)';
        ctx.fillRect(0, -(wid * 0.5) * p, len, wid * p);

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = hot ? 2.6 : 1.8;
        ctx.strokeRect(0, -wid * 0.5, len, wid);
      } else if (shape === 'sector' || shape === 'cone' || shape === 'arc') {
        const rad = Number(tg.radius ?? tg.r ?? tg.range ?? 130);
        const ang = Number(tg.angle ?? 0);
        const arc = Number.isFinite(tg.arcRad)
          ? tg.arcRad
          : (((tg.arcDeg ?? 75) * Math.PI) / 180);
        const a0 = ang - arc * 0.5;
        const a1 = ang + arc * 0.5;

        ctx.translate(x, y);
        ctx.fillStyle = 'rgba(255, 59, 48, 0.16)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rad, a0, a1);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = hot ? 'rgba(255, 107, 74, 0.44)' : 'rgba(255, 59, 48, 0.34)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rad * p, a0, a1);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = hot ? 2.6 : 1.8;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rad, a0, a1);
        ctx.closePath();
        ctx.stroke();
      } else {
        // Radial circle charge-up
        const rad = Number(tg.radius ?? tg.r ?? 72);
        ctx.translate(x, y);

        ctx.fillStyle = 'rgba(255, 59, 48, 0.15)';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = hot ? 'rgba(255, 107, 74, 0.42)' : 'rgba(255, 59, 48, 0.32)';
        ctx.beginPath();
        ctx.arc(0, 0, rad * p, 0, TWO_PI);
        ctx.fill();

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = hot ? 2.8 : 2;
        ctx.setLineDash(hot ? [] : [7, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, TWO_PI);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  function drawEnemyBullets(projectiles, enemyProjectiles) {
    const drawOne = (p) => {
      if (!p) return;
      const x = p.x ?? 0;
      const y = p.y ?? 0;
      const r = clamp(Number(p.radius || 6), 4, 16);

      // Luminous vermilion outer warning glow
      ctx.fillStyle = 'rgba(255, 59, 48, 0.32)';
      ctx.beginPath();
      ctx.arc(x, y, r + 5.5, 0, TWO_PI);
      ctx.fill();

      // Core vermilion bullet + bright white-hot center
      ctx.fillStyle = C.enemyDanger || '#FF3B30';
      ctx.strokeStyle = '#FF6B4A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFF5F5';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.44, 0, TWO_PI);
      ctx.fill();
    };

    if (Array.isArray(projectiles)) {
      for (let i = 0; i < projectiles.length; i++) {
        if (isEnemyProjectile(projectiles[i])) drawOne(projectiles[i]);
      }
    }
    if (Array.isArray(enemyProjectiles)) {
      for (let i = 0; i < enemyProjectiles.length; i++) {
        drawOne(enemyProjectiles[i]);
      }
    }
  }

  // -------------------------------------------------------------------------
  // L1: CENTRAL TELEPORTER, HITBOX DOT, CLICKABLE [F] PILL, EDGE ARROWS, LV UP
  // -------------------------------------------------------------------------
  function drawCentralTeleporter(portal, combat) {
    const px = portal?.x ?? PORTAL_POS.x;
    const py = portal?.y ?? PORTAL_POS.y;
    const state = String(portal?.state || PORTAL_STATES.DORMANT);
    const killGoal = Math.max(1, Number(combat?.killGoal ?? 1));
    const kills = Math.max(0, Number(combat?.killsThisStage ?? 0));
    const progress = clamp(kills / killGoal, 0, 1);
    const pulse = 0.5 + 0.5 * Math.sin(animTime * 4.5);

    ctx.save();
    ctx.translate(px, py);

    if (state === PORTAL_STATES.PORTAL_OPEN) {
      // Brilliant Cyan Open Vortex
      const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 64);
      grad.addColorStop(0, 'rgba(236, 254, 255, 0.85)');
      grad.addColorStop(0.45, 'rgba(34, 211, 238, 0.42)');
      grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 64 + pulse * 6, 0, TWO_PI);
      ctx.fill();

      // Swirling cyan vortex arcs
      ctx.save();
      ctx.rotate(animTime * 2.4);
      ctx.strokeStyle = C.portalCyan;
      ctx.lineWidth = 3.2;
      for (let k = 0; k < 3; k++) {
        const a0 = (k * TWO_PI) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, 38, a0, a0 + 1.35);
        ctx.stroke();
      }
      ctx.rotate(-animTime * 4.2);
      ctx.strokeStyle = '#A5F3FC';
      ctx.lineWidth = 2.2;
      for (let k = 0; k < 3; k++) {
        const a0 = (k * TWO_PI) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, 23, a0, a0 + 1.1);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = C.brassBright;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 52, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (state === PORTAL_STATES.SUMMON_READY) {
      // Amber Pulsing Boss Summon Ring
      const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, 62);
      grad.addColorStop(0, 'rgba(245, 158, 11, 0.34)');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 62 + pulse * 8, 0, TWO_PI);
      ctx.fill();

      ctx.save();
      ctx.rotate(animTime * 1.4);
      ctx.strokeStyle = C.portalAmber;
      ctx.lineWidth = 3.2;
      ctx.setLineDash([14, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, 48 + pulse * 3, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, TWO_PI);
      ctx.stroke();
    } else if (state === PORTAL_STATES.BOSS_ACTIVE) {
      // Locked Crimson Boss Ring
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = C.bossCrimson;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, TWO_PI);
      ctx.stroke();

      // Crossed crimson seal runes
      ctx.strokeStyle = 'rgba(255, 59, 48, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-22, -22);
      ctx.lineTo(22, 22);
      ctx.moveTo(22, -22);
      ctx.lineTo(-22, 22);
      ctx.stroke();
    } else {
      // Dormant Antique Brass Ring + live kill progress arc
      ctx.strokeStyle = 'rgba(200, 164, 93, 0.32)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, TWO_PI);
      ctx.stroke();

      if (progress > 0) {
        ctx.strokeStyle = C.brassBright;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 46, -Math.PI * 0.5, -Math.PI * 0.5 + TWO_PI * progress);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(200, 164, 93, 0.2)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, TWO_PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawPlayerHitboxDot(player) {
    if (!player) return;
    const x = player.x ?? 0;
    const y = player.y ?? 0;
    ctx.save();
    ctx.fillStyle = '#090C16';
    ctx.beginPath();
    ctx.arc(x, y, 4.8, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  function drawCalloutTexts() {
    if (calloutTexts.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < calloutTexts.length; i++) {
      const c = calloutTexts[i];
      const t = clamp(c.age / c.ttl, 0, 1);
      const alpha = t < 0.62 ? 1 : (1 - t) / 0.38;
      const pop = t < 0.16 ? lerp(0.65, 1.18, t / 0.16) : lerp(1.18, 1.0, Math.min(1, (t - 0.16) / 0.2));
      const fontSize = Math.round(15 * c.scale * pop);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = `900 ${fontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(9, 12, 22, 0.92)';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
    }
    ctx.restore();
  }

  function drawLevelUpBursts(player) {
    if (levelUpBursts.length === 0) return;
    for (let i = 0; i < levelUpBursts.length; i++) {
      const b = levelUpBursts[i];
      const t = clamp(b.age / b.ttl, 0, 1);
      const x = player ? player.x : b.x;
      const y = (player ? player.y : b.y) - 34 - t * 38;
      const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
      const scale = t < 0.16 ? lerp(0.65, 1.22, t / 0.16) : lerp(1.22, 1.0, Math.min(1, (t - 0.16) / 0.22));

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = '900 20px "Segoe UI", "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#2E1065';
      ctx.strokeText('LV UP!', 0, 0);
      ctx.fillStyle = C.brassBright;
      ctx.fillText('LV UP!', 0, 0);
      ctx.restore();
    }
  }

  function computeAndDrawPromptPill(combat, run) {
    activePromptRect = null;
    const player = combat?.player;
    if (!player) return;

    const portal = combat.portal || { x: PORTAL_POS.x, y: PORTAL_POS.y, state: PORTAL_STATES.DORMANT };
    const pState = String(portal.state || PORTAL_STATES.DORMANT);
    const gold = Number(run?.gold ?? 0);

    let prompt = null;

    // Priority 1: Central Teleporter when summon_ready or portal_open & player within radius
    if (pState === PORTAL_STATES.SUMMON_READY || pState === PORTAL_STATES.PORTAL_OPEN) {
      const px = portal.x ?? PORTAL_POS.x;
      const py = portal.y ?? PORTAL_POS.y;
      if (hypot(player.x - px, player.y - py) <= PORTAL_INTERACT_RADIUS) {
        prompt = {
          worldX: px,
          worldY: py - 66,
          label: pState === PORTAL_STATES.SUMMON_READY ? '召唤首领' : '穿越星门',
          accent: pState === PORTAL_STATES.SUMMON_READY ? C.portalAmber : C.portalCyan,
          targetKind: 'portal',
          targetId: 'portal',
          affordable: true,
        };
      }
    }

    // Priority 2: Nearest interactable within CHEST_INTERACT_RADIUS (prefer affordable)
    if (!prompt && Array.isArray(combat.interactables)) {
      let best = null;
      let bestScore = Infinity;
      for (let i = 0; i < combat.interactables.length; i++) {
        const it = combat.interactables[i];
        if (!it || isInteractableSpent(it)) continue;
        const d = hypot(player.x - (it.x ?? 0), player.y - (it.y ?? 0));
        if (d > CHEST_INTERACT_RADIUS) continue;
        const price = getInteractablePrice(it);
        const affordable = gold >= price;
        const score = d + (affordable ? 0 : 1000);
        if (score < bestScore) {
          bestScore = score;
          best = { it, price, affordable };
        }
      }

      if (best) {
        const { it, price, affordable } = best;
        const meta = (T.interactables && T.interactables[it.kind]) || { label: '开启秘匣', color: C.brassBright };
        prompt = {
          worldX: it.x ?? 0,
          worldY: (it.y ?? 0) - 58,
          label: `${meta.label} · ${price}g`,
          accent: affordable ? (meta.color || C.hpGreen) : '#F87171',
          targetKind: it.kind || 'interactable',
          targetId: it.id || 'interactable',
          affordable,
        };
      }
    }

    if (!prompt) return;

    const scr = worldToScreen(prompt.worldX, prompt.worldY);
    const bob = Math.sin(animTime * 5) * 2.5;

    ctx.save();
    ctx.font = '700 13px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const textW = ctx.measureText(prompt.label).width;
    const keyW = 24;
    const pw = keyW + textW + 24;
    const ph = 30;
    const minPromptY = cssW <= 768 ? 168 : 76;
    const maxPromptY = cssH - (cssW <= 768 ? 186 : 130);
    const px = clamp(scr.x - pw * 0.5, 14, cssW - pw - 14);
    const py = clamp(scr.y - ph * 0.5 + bob, minPromptY, Math.max(minPromptY, maxPromptY));

    // Track exact hit rectangle in CSS canvas coordinates
    activePromptRect = {
      x: px,
      y: py,
      w: pw,
      h: ph,
      targetKind: prompt.targetKind,
      targetId: prompt.targetId,
      affordable: prompt.affordable,
    };

    // Glossy obsidian pill + accent border
    drawRoundedRect(ctx, px, py, pw, ph, 15);
    ctx.fillStyle = 'rgba(11, 15, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle = prompt.accent;
    ctx.lineWidth = prompt.affordable ? 2 : 1.3;
    ctx.stroke();

    // [F] keycap badge
    drawRoundedRect(ctx, px + 6, py + 5, keyW, ph - 10, 6);
    ctx.fillStyle = prompt.affordable ? C.brassBright : '#475569';
    ctx.fill();
    ctx.fillStyle = '#090C16';
    ctx.font = '800 12px "Cascadia Code", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F', px + 6 + keyW * 0.5, py + ph * 0.5 + 0.5);

    // Label
    ctx.font = '700 12.5px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = prompt.affordable ? '#F5EFE4' : '#FCA5A5';
    ctx.fillText(prompt.label, px + 6 + keyW + 8, py + ph * 0.5 + 0.5);
    ctx.restore();
  }

  function drawOffscreenIndicators(combat, run) {
    const player = combat?.player;
    if (!player) return;

    const isCompact = cssW <= 768;
    const isShort = cssH <= 500;
    const marginL = isCompact ? 22 : 34;
    const marginR = isCompact ? 22 : 34;
    const marginT = isCompact ? 168 : isShort ? 78 : 94;
    const marginB = isCompact ? 176 : isShort ? 116 : 148;
    const minX = marginL;
    const maxX = Math.max(minX + 40, cssW - marginR);
    const minY = marginT;
    const maxY = Math.max(minY + 40, cssH - marginB);
    const cx = cssW * 0.5;
    const cy = (minY + maxY) * 0.5;

    const targets = [];
    const gold = Number(run?.gold ?? 0);

    // 1. Central Teleporter when summon_ready or portal_open
    const portal = combat.portal;
    const pState = String(portal?.state || '');
    if (pState === PORTAL_STATES.SUMMON_READY || pState === PORTAL_STATES.PORTAL_OPEN) {
      targets.push({
        x: portal.x ?? PORTAL_POS.x,
        y: portal.y ?? PORTAL_POS.y,
        color: pState === PORTAL_STATES.PORTAL_OPEN ? C.portalCyan : C.portalAmber,
        tag: pState === PORTAL_STATES.PORTAL_OPEN ? '星门' : '首领',
        priority: true,
      });
    }

    // 2. Up to 3 nearest off-screen unopened interactables
    if (Array.isArray(combat.interactables)) {
      const candidates = [];
      for (let i = 0; i < combat.interactables.length; i++) {
        const it = combat.interactables[i];
        if (!it || isInteractableSpent(it)) continue;
        const scr = worldToScreen(it.x ?? 0, it.y ?? 0);
        const onScreen = scr.x >= 20 && scr.x <= cssW - 20 && scr.y >= 72 && scr.y <= cssH - 120;
        if (onScreen) continue;
        const dist = hypot((it.x ?? 0) - player.x, (it.y ?? 0) - player.y);
        const price = getInteractablePrice(it);
        const affordable = gold >= price;
        candidates.push({ it, dist, price, affordable });
      }
      candidates.sort((a, b) => (a.affordable !== b.affordable ? (a.affordable ? -1 : 1) : a.dist - b.dist));

      for (let i = 0; i < Math.min(3, candidates.length); i++) {
        const c = candidates[i];
        const meta = (T.interactables && T.interactables[c.it.kind]) || { color: '#E2E8F0' };
        targets.push({
          x: c.it.x ?? 0,
          y: c.it.y ?? 0,
          color: c.affordable ? (meta.color || '#34D399') : '#94A3B8',
          tag: `${c.price}g`,
          priority: false,
        });
      }
    }

    for (let i = 0; i < targets.length; i++) {
      const tg = targets[i];
      const scr = worldToScreen(tg.x, tg.y);
      if (scr.x >= 20 && scr.x <= cssW - 20 && scr.y >= 72 && scr.y <= cssH - 120) continue;

      const dx = scr.x - cx;
      const dy = scr.y - cy;
      const ang = Math.atan2(dy, dx);
      const halfW = (maxX - minX) * 0.5;
      const halfH = (maxY - minY) * 0.5;
      const scale = Math.min(
        Math.abs(dx) > 0.001 ? halfW / Math.abs(dx) : Infinity,
        Math.abs(dy) > 0.001 ? halfH / Math.abs(dy) : Infinity
      );
      const ex = clamp(cx + dx * scale, minX, maxX);
      const ey = clamp(cy + dy * scale, minY, maxY);

      ctx.save();
      ctx.translate(ex, ey);

      // Pulsing arrow chevron pointing toward off-screen target
      ctx.save();
      ctx.rotate(ang);
      const sz = tg.priority ? 11 : 8.5;
      ctx.fillStyle = tg.color;
      ctx.strokeStyle = '#090C16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(-sz * 0.75, -sz * 0.72);
      ctx.lineTo(-sz * 0.3, 0);
      ctx.lineTo(-sz * 0.75, sz * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Tiny tag pill offset inward
      const ix = -Math.cos(ang) * 20;
      const iy = -Math.sin(ang) * 16;
      ctx.font = '700 10px "Cascadia Code", "Segoe UI", sans-serif';
      const tw = ctx.measureText(tg.tag).width + 10;
      drawRoundedRect(ctx, ix - tw * 0.5, iy - 8, tw, 16, 8);
      ctx.fillStyle = 'rgba(11, 15, 28, 0.88)';
      ctx.fill();
      ctx.strokeStyle = tg.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F5EFE4';
      ctx.fillText(tg.tag, ix, iy + 0.5);

      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // MAIN RENDER LOOP
  // -------------------------------------------------------------------------
  function render(state) {
    if (!ctx) return;

    const now = nowSec();
    const dt = clamp(now - lastFrameTime, 0, 0.05);
    lastFrameTime = now;
    animTime += dt;

    // Ensure canvas backing store matches CSS dimensions
    if (canvas && (canvas.width === 0 || canvas.height === 0)) {
      resize(canvas.clientWidth || cssW, canvas.clientHeight || cssH, dpr);
    }

    const run = state?.run || null;
    const combat = state?.combat || null;
    const arenaW = Number(combat?.arenaW || ARENA_WIDTH);
    const arenaH = Number(combat?.arenaH || ARENA_HEIGHT);
    const player = combat?.player || null;
    const portal = combat?.portal || { x: PORTAL_POS.x, y: PORTAL_POS.y, state: PORTAL_STATES.DORMANT };

    // Detect stage transition -> clean pools
    const stageNum = run?.stage ?? combat?.stage ?? null;
    if (stageNum != null && lastSeenStage != null && stageNum !== lastSeenStage) {
      resetPools();
      camInitialized = false;
    }
    if (stageNum != null) lastSeenStage = stageNum;

    // Detect level-up automatically as reliable fallback for L1 LV UP! ring
    const curLevel = Number(run?.level ?? 0);
    if (curLevel > 0) {
      if (lastSeenLevel != null && curLevel > lastSeenLevel && player) {
        spawnLevelUpBurst(player.x ?? arenaW * 0.5, player.y ?? arenaH * 0.5);
      }
      lastSeenLevel = curLevel;
    }

    // Detect player HP drop for subtle tactile feedback
    const curHp = Number(run?.hp ?? player?.hp ?? 0);
    if (lastPlayerHp != null && curHp > 0 && curHp < lastPlayerHp - 0.5) {
      screenHitFlash = Math.max(screenHitFlash, 0.25);
      shakeIntensity = Math.max(shakeIntensity, 4);
    }
    if (curHp > 0) lastPlayerHp = curHp;

    // Detect portal state transition for dramatic L1 pulse
    const pState = String(portal.state || PORTAL_STATES.DORMANT);
    if (lastSeenPortalState && pState !== lastSeenPortalState) {
      const px = portal.x ?? PORTAL_POS.x;
      const py = portal.y ?? PORTAL_POS.y;
      if (pState === PORTAL_STATES.PORTAL_OPEN) {
        spawnRing(px, py, 20, 160, C.portalCyan, { lineWidth: 4, ttl: 0.85, layer: 'L1' });
        spawnSparkBurst(px, py, C.portalCyan, 16, 150, 'L1');
      } else if (pState === PORTAL_STATES.BOSS_ACTIVE) {
        spawnRing(px, py, 20, 175, C.enemyDanger, { lineWidth: 4, ttl: 0.85, layer: 'L1' });
        shakeIntensity = Math.max(shakeIntensity, 6);
      }
    }
    lastSeenPortalState = pState;

    // Ingest engine VFX events & advance local animation pools
    if (combat?.vfxEvents) ingestVfxEvents(combat.vfxEvents, player, state?.settings);
    stepLocalVfx(dt);

    // Smooth camera centered on player, clamped inside arena bounds (respecting viewZoom)
    const targetX = player?.x ?? arenaW * 0.5;
    const targetY = player?.y ?? arenaH * 0.5;
    const viewW = cssW / viewZoom;
    const viewH = cssH / viewZoom;
    const padX = 64 / viewZoom;
    const padTop = (cssW <= 768 ? 160 : 76) / viewZoom;
    const padBottom = (cssW <= 768 ? 180 : 132) / viewZoom;

    let clampedX = targetX;
    if (viewW >= arenaW + padX * 2) {
      clampedX = arenaW * 0.5;
    } else {
      clampedX = clamp(targetX, viewW * 0.5 - padX, arenaW - viewW * 0.5 + padX);
    }

    let clampedY = targetY;
    if (viewH >= arenaH + padTop + padBottom) {
      clampedY = arenaH * 0.5;
    } else {
      clampedY = clamp(targetY, viewH * 0.5 - padTop, arenaH - viewH * 0.5 + padBottom);
    }

    if (!camInitialized || hypot(clampedX - camX, clampedY - camY) > 420) {
      camX = clampedX;
      camY = clampedY;
      camInitialized = true;
    } else {
      const follow = 1 - Math.pow(0.0008, dt);
      camX = lerp(camX, clampedX, follow);
      camY = lerp(camY, clampedY, follow);
    }

    const shakeX = shakeIntensity > 0.2 ? (Math.random() - 0.5) * shakeIntensity * 2 : 0;
    const shakeY = shakeIntensity > 0.2 ? (Math.random() - 0.5) * shakeIntensity * 2 : 0;

    // Begin frame in CSS pixels (scaled by DPR)
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // World-space transform (zoom-aware for crisp mobile visibility)
    ctx.save();
    ctx.translate(cssW * 0.5 + shakeX, cssH * 0.5 + shakeY);
    if (viewZoom !== 1) ctx.scale(viewZoom, viewZoom);
    ctx.translate(-camX, -camY);

    // ==================== L6 (Bottom) ====================
    drawL6FloorAndFrame(arenaW, arenaH, portal);
    drawCoins(combat?.coins);
    drawFriendlyProjectiles(combat?.projectiles);
    drawVfxLayer('L6');
    drawFloatingNumbers();

    // ==================== L5 ====================
    drawInteractables(combat?.interactables, Number(run?.gold ?? 0), player);
    drawConstructs(combat?.constructs || combat?.summons, player);

    // ==================== L4 ====================
    drawEnemies(combat?.enemies, player);

    // ==================== L3 ====================
    drawPlayer(player, run);

    // ==================== L2 (Strictly above friendly FX & units) ====================
    drawTelegraphs(combat?.telegraphs);
    drawEnemyBullets(combat?.projectiles, combat?.enemyProjectiles);

    // ==================== L1 (World-space Top) ====================
    drawCentralTeleporter(portal, combat);
    drawVfxLayer('L1');
    drawPlayerHitboxDot(player);
    drawCalloutTexts();
    drawLevelUpBursts(player);

    ctx.restore(); // End world-space

    // ==================== L1 (Screen-space HUD overlays on Canvas) ====================
    if (combat) {
      computeAndDrawPromptPill(combat, run);
      drawOffscreenIndicators(combat, run);
    }

    // Subtle crimson edge vignette on player hit
    if (screenHitFlash > 0.01) {
      const vg = ctx.createRadialGradient(
        cssW * 0.5, cssH * 0.5, Math.min(cssW, cssH) * 0.35,
        cssW * 0.5, cssH * 0.5, Math.max(cssW, cssH) * 0.72
      );
      vg.addColorStop(0, 'rgba(255, 59, 48, 0)');
      vg.addColorStop(1, `rgba(255, 59, 48, ${(screenHitFlash * 0.65).toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, cssW, cssH);
    }

    ctx.restore();
  }

  return {
    resize,
    render,
    hitTestPrompt,
    screenToWorld,
  };
}

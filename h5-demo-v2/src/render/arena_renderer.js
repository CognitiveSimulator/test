/**
 * Sunlit Risograph & Tactile Paper-Craft Arena Renderer (Canvas 2D)
 * Strictly enforces Doc 18 §2.2 6-Tier Z-Order (L6 -> L5 -> L4 -> L3 -> L2 -> L1),
 * Doc 10 §2.4 exact geometric enemy telegraphs, and Doc 15 §4.4 construct visuals.
 * 100% procedural Canvas 2D — zero external images, browser + Node import safe.
 */

import { GAME_CONFIG, PORTAL_STATES, SUMMON_MODES } from '../core/contracts.js';
import { DESIGN_TOKENS } from '../theme/design_tokens.js';

const ARENA_W = GAME_CONFIG.ARENA_WIDTH;
const ARENA_H = GAME_CONFIG.ARENA_HEIGHT;
const DEFAULT_PORTAL_X = GAME_CONFIG.PORTAL_X;
const DEFAULT_PORTAL_Y = GAME_CONFIG.PORTAL_Y;
const DEFAULT_PORTAL_R = GAME_CONFIG.PORTAL_INTERACT_RADIUS;
const DEFAULT_PLAYER_R = GAME_CONFIG.PLAYER_RADIUS;
const DEGRADE_THRESHOLD = GAME_CONFIG.SUMMON_RENDER_DEGRADE_THRESHOLD;

const STATUS_STYLE = Object.freeze({
  bleed: { color: '#DC2626', label: '血' },
  burn: { color: '#EA580C', label: '灼' },
  poison: { color: '#16A34A', label: '毒' },
  soaked: { color: '#0284C7', label: '湿' },
  shock: { color: '#EAB308', label: '电' },
  chill: { color: '#38BDF8', label: '寒' },
  freeze: { color: '#1D4ED8', label: '冻' },
  vulnerable: { color: '#9333EA', label: '易' },
  weak: { color: '#64748B', label: '虚' },
  sunder: { color: '#B45309', label: '破' },
});

function createSurface(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      return new OffscreenCanvas(width, height);
    } catch {
      // fall through to DOM canvas
    }
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  return null;
}

function deterministicHash(val) {
  let h = 2166136261 >>> 0;
  const s = String(val ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

function formatKeycap(code) {
  if (!code) return 'F';
  const s = String(code);
  if (s.startsWith('Key') && s.length === 4) return s.slice(3).toUpperCase();
  if (s.startsWith('Digit') && s.length === 6) return s.slice(5);
  if (s === 'Space') return 'SPACE';
  return s.toUpperCase();
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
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

function drawRegistrationMark(ctx, x, y, size, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, size * 0.45, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function isConstructExpiring(s) {
  if (!s) return false;
  if (s.impendingExpiry === true) return true;
  if (s.remainingSec != null && Number.isFinite(s.remainingSec) && s.remainingSec <= 1.5) {
    return true;
  }
  const remCount = s.remainingCount ?? s.remainingAttacks ?? s.remainingBlocks ?? s.remainingHits;
  if (remCount != null && Number.isFinite(remCount) && remCount <= 1) {
    return true;
  }
  if (s.remainingBudgetRatio != null && Number.isFinite(s.remainingBudgetRatio) && s.remainingBudgetRatio <= 0.25) {
    return true;
  }
  if (s.maxAbsorbDamage > 0 && s.remainingAbsorbDamage != null) {
    if (s.remainingAbsorbDamage / s.maxAbsorbDamage <= 0.25) return true;
  }
  if (s.maxDealtDamage > 0 && s.remainingDealtDamage != null) {
    if (s.remainingDealtDamage / s.maxDealtDamage <= 0.25) return true;
  }
  return false;
}

function getActiveStatuses(enemy) {
  const out = [];
  const raw = enemy?.statuses || enemy?.debuffs;
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const st of raw) {
      if (!st) continue;
      if (typeof st === 'string') out.push({ id: st, stacks: 1 });
      else if (st.id && (st.duration == null || st.duration > 0) && (st.remainingSec == null || st.remainingSec > 0)) {
        out.push({ id: st.id, stacks: st.stacks || 1 });
      }
    }
  } else if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (!v) continue;
      if (typeof v === 'number' && v > 0) out.push({ id: k, stacks: 1 });
      else if (typeof v === 'object') {
        const dur = v.remainingSec ?? v.duration ?? v.timer ?? 1;
        const stacks = v.stacks ?? v.count ?? 1;
        if (dur > 0 && stacks > 0) out.push({ id: k, stacks });
      }
    }
  }
  return out;
}

function mapColorTag(tag, P) {
  switch (String(tag || '').toLowerCase()) {
    case 'boss': return P.bossCrimson;
    case 'danger':
    case 'enemy':
    case 'bleed':
    case 'crit': return P.dangerVermilion;
    case 'burn':
    case 'warning': return P.warningPersimmon;
    case 'magic':
    case 'arcane':
    case 'hero': return P.heroCobalt;
    case 'shield':
    case 'aegis':
    case 'frost':
    case 'chill': return P.shieldCerulean;
    case 'summon':
    case 'construct':
    case 'poison': return P.constructTeal;
    case 'gold':
    case 'coin':
    case 'special': return P.specialSaffron;
    case 'heal': return P.validGreen;
    case 'true':
    case 'relic': return P.sealPlum;
    case 'physical':
    default: return P.inkPrimary;
  }
}

function getFxProgress(fx, fallback = 0.4) {
  if (fx.progress != null) return clamp01(fx.progress);
  if (fx.durationSec > 0 && fx.ageSec != null) return clamp01(fx.ageSec / fx.durationSec);
  if (fx.maxLife > 0) return clamp01(1 - (fx.life ?? fx.remainingSec ?? 0) / fx.maxLife);
  return fallback;
}

// ============================================================================
// ARENA RENDERER FACTORY
// ============================================================================

export function createArenaRenderer(canvas, { tokens = DESIGN_TOKENS, data = null } = {}) {
  const P = tokens.palette || DESIGN_TOKENS.palette;
  const cosmetics = tokens.cosmeticThemes || DESIGN_TOKENS.cosmeticThemes;

  let ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  let cssWidth = ARENA_W;
  let cssHeight = ARENA_H;
  let dpr = 1;
  let view = { offsetX: 0, offsetY: 0, scale: 1 };

  // Stored logical rect for interactive portal button hit-testing
  let portalButtonRect = null;

  // Visual clock & motion trail memory (purely cosmetic)
  let visualTime = 0;
  let lastRenderMs = 0;
  let cachedGrainPattern = null;
  let cachedDangerHatchPattern = null;
  let cachedBackdrop = null;
  let cachedGridThemeId = null;
  let localShakeTimer = 0;
  let localShakeMag = 0;
  let lastPlayerHp = null;
  const playerTrail = [];

  function buildPaperGrainPattern(targetCtx) {
    if (cachedGrainPattern) return cachedGrainPattern;
    const tile = createSurface(128, 128);
    if (!tile) return null;
    const gctx = tile.getContext('2d');
    if (!gctx) return null;

    // Warm cotton paper fibers + subtle risograph speckles (deterministic)
    let seed = 0x51c435d6;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 420; i++) {
      const x = nextRand() * 128;
      const y = nextRand() * 128;
      const r = 0.5 + nextRand() * 1.0;
      gctx.fillStyle = nextRand() > 0.45 ? 'rgba(120, 102, 74, 0.045)' : 'rgba(255, 252, 245, 0.09)';
      gctx.fillRect(x, y, r, r);
    }
    gctx.strokeStyle = 'rgba(135, 114, 82, 0.04)';
    gctx.lineWidth = 0.8;
    for (let i = 0; i < 24; i++) {
      const x = nextRand() * 128;
      const y = nextRand() * 128;
      const len = 8 + nextRand() * 18;
      const ang = (nextRand() - 0.5) * 0.5;
      gctx.beginPath();
      gctx.moveTo(x, y);
      gctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      gctx.stroke();
    }

    try {
      cachedGrainPattern = targetCtx.createPattern(tile, 'repeat');
    } catch {
      cachedGrainPattern = null;
    }
    return cachedGrainPattern;
  }

  function buildDangerHatchPattern(targetCtx) {
    if (cachedDangerHatchPattern) return cachedDangerHatchPattern;
    const tile = createSurface(16, 16);
    if (!tile) return null;
    const hctx = tile.getContext('2d');
    if (!hctx) return null;

    hctx.fillStyle = 'rgba(230, 57, 70, 0.13)';
    hctx.fillRect(0, 0, 16, 16);

    hctx.strokeStyle = 'rgba(230, 57, 70, 0.42)';
    hctx.lineWidth = 2.2;
    hctx.beginPath();
    hctx.moveTo(-4, 16);
    hctx.lineTo(16, -4);
    hctx.moveTo(0, 20);
    hctx.lineTo(20, 0);
    hctx.stroke();

    hctx.strokeStyle = 'rgba(244, 96, 54, 0.25)';
    hctx.lineWidth = 1.2;
    hctx.beginPath();
    hctx.moveTo(-4, 8);
    hctx.lineTo(8, -4);
    hctx.moveTo(8, 20);
    hctx.lineTo(20, 8);
    hctx.stroke();

    try {
      cachedDangerHatchPattern = targetCtx.createPattern(tile, 'repeat');
    } catch {
      cachedDangerHatchPattern = null;
    }
    return cachedDangerHatchPattern;
  }

  function ensureBackdropCache(gridThemeId) {
    const themeKey = cosmetics.gridTheme[gridThemeId] ? gridThemeId : 'default';
    if (cachedBackdrop && cachedGridThemeId === themeKey) return cachedBackdrop;

    const surface = createSurface(ARENA_W, ARENA_H);
    if (!surface) return null;
    const bctx = surface.getContext('2d');
    if (!bctx) return null;

    const gt = cosmetics.gridTheme[themeKey] || cosmetics.gridTheme.default;
    const baseFill = themeKey === 'default' ? P.paperBg : gt.boardBg;
    const minorLine = themeKey === 'mint_drafting' ? '#CDE2DA' : themeKey === 'bronze_blueprint' ? '#DFD0B6' : P.paperGridLine;
    const majorLine = themeKey === 'mint_drafting' ? '#B2CFC5' : themeKey === 'bronze_blueprint' ? '#C7B494' : P.paperGridMajor;

    // Warm ivory cotton drafting sheet
    bctx.fillStyle = baseFill;
    bctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Subtle cotton grain overlay
    const grain = buildPaperGrainPattern(bctx);
    if (grain) {
      bctx.fillStyle = grain;
      bctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Minor drafting grid (32px)
    bctx.strokeStyle = minorLine;
    bctx.lineWidth = 1;
    bctx.beginPath();
    for (let x = 32; x < ARENA_W; x += 32) {
      bctx.moveTo(x + 0.5, 0);
      bctx.lineTo(x + 0.5, ARENA_H);
    }
    for (let y = 32; y < ARENA_H; y += 32) {
      bctx.moveTo(0, y + 0.5);
      bctx.lineTo(ARENA_W, y + 0.5);
    }
    bctx.stroke();

    // Major drafting grid (160px)
    bctx.strokeStyle = majorLine;
    bctx.lineWidth = 1.25;
    bctx.beginPath();
    for (let x = 160; x < ARENA_W; x += 160) {
      bctx.moveTo(x + 0.5, 0);
      bctx.lineTo(x + 0.5, ARENA_H);
    }
    for (let y = 160; y < ARENA_H; y += 160) {
      bctx.moveTo(0, y + 0.5);
      bctx.lineTo(ARENA_W, y + 0.5);
    }
    bctx.stroke();

    // Subtle archival compass rose & radial guidelines at center
    bctx.save();
    bctx.translate(DEFAULT_PORTAL_X, DEFAULT_PORTAL_Y);
    bctx.strokeStyle = majorLine;
    bctx.lineWidth = 1.1;
    for (const r of [96, 192, 288]) {
      bctx.beginPath();
      bctx.setLineDash(r === 192 ? [6, 6] : []);
      bctx.arc(0, 0, r, 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.setLineDash([]);
    bctx.globalAlpha = 0.55;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      bctx.beginPath();
      bctx.moveTo(Math.cos(a) * 72, Math.sin(a) * 72);
      bctx.lineTo(Math.cos(a) * 112, Math.sin(a) * 112);
      bctx.stroke();
    }
    bctx.restore();

    // Perimeter drafting ruler ticks
    bctx.strokeStyle = P.inkMuted;
    bctx.lineWidth = 1;
    bctx.globalAlpha = 0.45;
    bctx.beginPath();
    for (let x = 32; x < ARENA_W; x += 32) {
      const tick = x % 160 === 0 ? 10 : 5;
      bctx.moveTo(x + 0.5, 0);
      bctx.lineTo(x + 0.5, tick);
      bctx.moveTo(x + 0.5, ARENA_H);
      bctx.lineTo(x + 0.5, ARENA_H - tick);
    }
    for (let y = 32; y < ARENA_H; y += 32) {
      const tick = y % 160 === 0 ? 10 : 5;
      bctx.moveTo(0, y + 0.5);
      bctx.lineTo(tick, y + 0.5);
      bctx.moveTo(ARENA_W, y + 0.5);
      bctx.lineTo(ARENA_W - tick, y + 0.5);
    }
    bctx.stroke();
    bctx.globalAlpha = 1;

    // Corner archival crop / registration marks (+)
    const markColor = gt.accent || P.inkSecondary;
    drawRegistrationMark(bctx, 20, 20, 7, markColor);
    drawRegistrationMark(bctx, ARENA_W - 20, 20, 7, markColor);
    drawRegistrationMark(bctx, 20, ARENA_H - 20, 7, markColor);
    drawRegistrationMark(bctx, ARENA_W - 20, ARENA_H - 20, 7, markColor);

    // Subtle archival sheet index label
    bctx.fillStyle = P.inkMuted;
    bctx.font = '600 9px "JetBrains Mono", Consolas, monospace';
    bctx.globalAlpha = 0.55;
    bctx.fillText('FIG.01 // 960×640 ARCHIVAL ARENA', 36, 23);
    bctx.globalAlpha = 1;

    cachedBackdrop = surface;
    cachedGridThemeId = themeKey;
    return cachedBackdrop;
  }

  function updateTransform() {
    const padX = cssWidth >= 420 ? 14 : 4;
    const padY = cssHeight >= 320 ? 14 : 4;
    const availW = Math.max(1, cssWidth - padX * 2);
    const availH = Math.max(1, cssHeight - padY * 2);
    const scale = Math.min(availW / ARENA_W, availH / ARENA_H);
    const drawnW = ARENA_W * scale;
    const drawnH = ARENA_H * scale;
    view = {
      offsetX: (cssWidth - drawnW) * 0.5,
      offsetY: (cssHeight - drawnH) * 0.5,
      scale,
    };
  }

  function resize(w, h, devicePixelRatio) {
    if (!canvas) return;
    let nextW = Number(w);
    let nextH = Number(h);
    if ((!nextW || !nextH) && typeof canvas.getBoundingClientRect === 'function') {
      const rect = canvas.getBoundingClientRect();
      nextW = rect.width || ARENA_W;
      nextH = rect.height || ARENA_H;
    }
    cssWidth = Math.max(1, nextW || ARENA_W);
    cssHeight = Math.max(1, nextH || ARENA_H);
    dpr = Math.max(1, Math.min(3, Number(devicePixelRatio) || (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));

    const targetW = Math.round(cssWidth * dpr);
    const targetH = Math.round(cssHeight * dpr);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
    updateTransform();
  }

  function screenToWorld(clientX, clientY) {
    let lx = Number(clientX) || 0;
    let ly = Number(clientY) || 0;
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lx = clientX - rect.left;
        ly = clientY - rect.top;
      }
    }
    const wx = (lx - view.offsetX) / (view.scale || 1);
    const wy = (ly - view.offsetY) / (view.scale || 1);
    return { x: wx, y: wy };
  }

  function worldToScreen(wx, wy) {
    const lx = view.offsetX + (Number(wx) || 0) * view.scale;
    const ly = view.offsetY + (Number(wy) || 0) * view.scale;
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { x: rect.left + lx, y: rect.top + ly, localX: lx, localY: ly };
      }
    }
    return { x: lx, y: ly, localX: lx, localY: ly };
  }

  function hitTestPortalButton(clientX, clientY) {
    if (!portalButtonRect) return false;
    const pt = screenToWorld(clientX, clientY);
    return (
      pt.x >= portalButtonRect.x &&
      pt.x <= portalButtonRect.x + portalButtonRect.w &&
      pt.y >= portalButtonRect.y &&
      pt.y <= portalButtonRect.y + portalButtonRect.h
    );
  }

  // --------------------------------------------------------------------------
  // LAYER 6: GROUND MAT, LOOT, FRIENDLY PROJECTILES, SLASH/AOE FX, DAMAGE STAMPS
  // --------------------------------------------------------------------------
  function drawL6(combat, settings, gridThemeId) {
    // 1. Arena sheet drop shadow + cached drafting mat
    ctx.save();
    ctx.fillStyle = P.risoShadow;
    ctx.fillRect(6, 6, ARENA_W, ARENA_H);

    const backdrop = ensureBackdropCache(gridThemeId);
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0);
    } else {
      ctx.fillStyle = P.paperBg;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Crisp Sumi ink outer arena frame
    ctx.strokeStyle = P.inkPrimary;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(0, 0, ARENA_W, ARENA_H);
    ctx.restore();

    // 2. Ground AoE ripples & slash arcs
    const ripples = combat.aoeRipples || combat.ripples || combat.groundFx || [];
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      if (!rp) continue;
      const progress = getFxProgress(rp, 0.4);
      const radius = (rp.radius || rp.r || 48) * (0.45 + 0.55 * progress);
      const alpha = Math.max(0, 1 - progress) * 0.6;
      const col = rp.color || (rp.colorTag ? mapColorTag(rp.colorTag, P) : (rp.isEnemy ? P.dangerVermilion : P.constructTeal));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.min(1, alpha * 1.5);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }

    const slashes = combat.slashArcs || combat.slashes || [];
    for (let i = 0; i < slashes.length; i++) {
      const sl = slashes[i];
      if (!sl) continue;
      const progress = getFxProgress(sl, 0.35);
      const alpha = Math.max(0, 1 - progress);
      const r = sl.radius || sl.r || 60;
      const angle = sl.angle ?? 0;
      const arcRad = sl.arcRad ?? (sl.arcDeg != null ? (sl.arcDeg * Math.PI) / 180 : (sl.arc ?? Math.PI * 0.65));
      const halfArc = arcRad * 0.5;
      const fillCol = sl.color || (sl.isEnemy ? P.warningPersimmon : P.heroCobaltLight);
      const strokeCol = sl.color || (sl.isEnemy ? P.dangerVermilion : P.heroCobalt);
      ctx.save();
      ctx.translate(sl.x, sl.y);
      ctx.globalAlpha = alpha * 0.3;
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, angle - halfArc, angle + halfArc);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(2, 6 * (1 - progress));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, angle - halfArc, angle + halfArc);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Loot drops (brass coins, paper-wrapped chests, hearts)
    const loot = combat.loot || combat.drops || combat.pickups || [];
    for (let i = 0; i < loot.length; i++) {
      const item = loot[i];
      if (!item) continue;
      const bob = Math.sin(visualTime * 4 + i * 1.3) * 2;
      const x = item.x;
      const y = item.y + bob;
      const kind = String(item.kind || item.type || 'coin').toLowerCase();

      ctx.save();
      if (kind.includes('chest')) {
        const isRelic = kind.includes('relic') || String(item.chestType || '').toLowerCase() === 'relic';
        // Shadow
        ctx.fillStyle = P.risoShadow;
        ctx.fillRect(x - 9, y - 6 + 3, 20, 15);
        // Paper-wrapped chest box
        drawRoundedRectPath(ctx, x - 10, y - 8, 20, 15, 3);
        ctx.fillStyle = isRelic ? P.sealPlum : P.portalBrass;
        ctx.fill();
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        // Ribbon band & brass clasp
        ctx.fillStyle = P.goldSoft;
        ctx.fillRect(x - 9, y - 2, 18, 3);
        ctx.fillRect(x - 2.5, y - 4, 5, 7);
        ctx.strokeRect(x - 2.5, y - 4, 5, 7);
      } else if (kind.includes('heart') || kind.includes('heal')) {
        ctx.fillStyle = P.dangerVermilion;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x - 3, y - 2, 4, 0, Math.PI * 2);
        ctx.arc(x + 3, y - 2, 4, 0, Math.PI * 2);
        ctx.moveTo(x - 7, y - 1);
        ctx.lineTo(x, y + 7);
        ctx.lineTo(x + 7, y - 1);
        ctx.fill();
        ctx.stroke();
      } else {
        // Stamped brass coin
        ctx.fillStyle = P.risoShadow;
        ctx.beginPath();
        ctx.arc(x + 1.5, y + 2, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = P.specialSaffron;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = P.goldSoft;
        ctx.beginPath();
        ctx.arc(x - 1.5, y - 1.5, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Friendly projectiles with translucent ink motion trails
    const fProjs = combat.friendlyProjectiles || combat.projectiles || [];
    for (let i = 0; i < fProjs.length; i++) {
      const pr = fProjs[i];
      if (!pr || pr.isEnemy || pr.fromEnemy) continue;
      const vx = pr.vx ?? Math.cos(pr.angle ?? 0) * 200;
      const vy = pr.vy ?? Math.sin(pr.angle ?? 0) * 200;
      const ang = pr.angle != null ? pr.angle : Math.atan2(vy, vx);
      const r = Math.max(3, Math.min(12, pr.radius || pr.r || 4.5));
      const col = pr.color || (pr.isSummon || pr.source === 'summon' ? P.constructTeal : P.heroCobalt);

      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(ang);
      // Ink motion smear behind projectile
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = r * 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 3.4, 0);
      ctx.lineTo(0, 0);
      ctx.stroke();

      // Arrow / ink dart head
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = col;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(r * 1.5, 0);
      ctx.lineTo(-r, -r * 0.85);
      ctx.lineTo(-r * 0.4, 0);
      ctx.lineTo(-r, r * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Particles
    const particles = combat.particles || [];
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (!pt) continue;
      const alpha = pt.durationSec > 0 && pt.ageSec != null
        ? clamp01(1 - pt.ageSec / pt.durationSec)
        : pt.maxLife > 0
          ? clamp01((pt.life ?? pt.remainingSec ?? 0) / pt.maxLife)
          : (pt.alpha ?? 0.7);
      const r = Math.max(1.2, pt.size || pt.radius || 2.5);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = pt.color || (pt.colorTag ? mapColorTag(pt.colorTag, P) : P.inkPrimary);
      ctx.fillRect(pt.x - r * 0.5, pt.y - r * 0.5, r, r);
      ctx.restore();
    }

    // 6. Floating ink damage stamps (respecting settings.display.damageTextDensity)
    const density = settings?.display?.damageTextDensity ?? settings?.damageTextDensity ?? 'full';
    const texts = combat.floatingTexts || combat.texts || [];
    const maxDraw = density === 'full' ? 120 : density === 'compact' ? 50 : 35;
    let drawn = 0;

    for (let i = texts.length - 1; i >= 0 && drawn < maxDraw; i--) {
      const ft = texts[i];
      if (!ft) continue;
      const isCrit = Boolean(ft.isCrit || ft.crit || ft.kind === 'crit');
      const isBoss = Boolean(ft.isBossTarget || ft.isBoss || ft.targetKind === 'boss' || ft.targetKind === 'elite');
      const isImportant = Boolean(
        isCrit ||
        ft.isHeal ||
        ft.kind === 'heal' ||
        ft.kind === 'shield' ||
        ft.kind === 'status' ||
        ft.kind === 'system' ||
        ft.kind === 'dodge' ||
        ft.important
      );

      if (density === 'crit_boss' && !isImportant && !isBoss) continue;
      if (density === 'compact' && !isImportant && !isBoss && i % 2 === 1) continue;

      drawn++;
      let alpha = 1;
      if (ft.durationSec > 0 && ft.ageSec != null) {
        const rem = Math.max(0, ft.durationSec - ft.ageSec);
        alpha = clamp01(rem / Math.min(0.28, ft.durationSec));
      } else {
        const life = ft.life ?? ft.remainingSec ?? 0.5;
        const maxLife = ft.maxLife ?? ft.duration ?? 0.8;
        alpha = maxLife > 0 ? clamp01(life / Math.min(0.28, maxLife)) : 1;
      }
      const label = ft.text != null ? String(ft.text) : String(Math.round(Number(ft.value) || 0));

      ctx.save();
      ctx.translate(ft.x, ft.y);
      if (isCrit) {
        const tilt = ((deterministicHash(ft.id ?? i) % 11) - 5) * 0.018;
        ctx.rotate(tilt);
      }
      ctx.globalAlpha = alpha;
      const fontSize = isCrit ? 16 : ft.kind === 'system' ? 13 : 12;
      ctx.font = `${isCrit ? '800' : '700'} ${fontSize}px "JetBrains Mono", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let fill = ft.color || P.inkPrimary;
      if (isCrit) fill = P.dangerVermilion;
      else if (ft.isHeal || ft.kind === 'heal') fill = P.validGreen;
      else if (ft.kind === 'shield') fill = P.shieldCerulean;
      else if (ft.kind === 'gold') fill = P.goldStamp;

      ctx.lineWidth = 3.2;
      ctx.strokeStyle = P.paperCard;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, 0, 0);
      ctx.fillStyle = fill;
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // LAYER 5: FRIENDLY CONSTRUCTS (roaming, follow_ranged, orbit_collision)
  // --------------------------------------------------------------------------
  function drawL5(combat, player) {
    const summons = combat.summons || combat.constructs || [];
    const degraded = summons.length > DEGRADE_THRESHOLD;

    for (let i = 0; i < summons.length; i++) {
      const s = summons[i];
      if (!s) continue;
      const mode = s.mode || SUMMON_MODES.FOLLOW_RANGED;
      // orbit_shield belongs strictly to L3 alongside player per Doc 18 §2.2
      if (mode === SUMMON_MODES.ORBIT_SHIELD) continue;

      const expiring = isConstructExpiring(s);
      const blinkAlpha = expiring ? 0.36 + 0.64 * Math.abs(Math.sin(visualTime * 11 + i)) : 1;

      ctx.save();
      ctx.globalAlpha = blinkAlpha;

      if (mode === SUMMON_MODES.ROAMING) {
        const bob = Math.sin(visualTime * 7 + i * 1.7) * 2.2;
        const r = s.radius || 11;

        // Translucent mint-teal tracing-paper dashed base circle
        ctx.fillStyle = P.constructRing;
        ctx.beginPath();
        ctx.arc(s.x, s.y + 3, r + 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = expiring ? P.warningPersimmon : P.constructTeal;
        ctx.lineWidth = expiring ? 1.8 : 1.2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Paper-beast origami token
        ctx.save();
        ctx.translate(s.x, s.y + bob);
        // Riso offset shadow
        ctx.fillStyle = 'rgba(13, 148, 136, 0.25)';
        ctx.beginPath();
        ctx.moveTo(2, -r + 2);
        ctx.lineTo(r + 2, 2);
        ctx.lineTo(2, r + 2);
        ctx.lineTo(-r + 2, 2);
        ctx.closePath();
        ctx.fill();

        // Main origami beast body + ears
        ctx.fillStyle = P.constructMint;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.95, 0);
        ctx.lineTo(0, r * 0.9);
        ctx.lineTo(-r * 0.95, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Inner cream badge
        ctx.fillStyle = P.paperCard;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (mode === SUMMON_MODES.FOLLOW_RANGED) {
        // Dashed botanical-teal compass tether to player (auto-skipped when > 80 summons)
        if (!degraded && player) {
          ctx.save();
          ctx.strokeStyle = P.constructTether;
          ctx.lineWidth = 1.1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(player.x, player.y);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
          ctx.restore();
        }

        const r = s.radius || 8.5;
        const bob = Math.sin(visualTime * 5 + i * 2.1) * 1.8;
        ctx.save();
        ctx.translate(s.x, s.y + bob);
        // Floating origami lantern / brass drone
        ctx.fillStyle = P.paperCard;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, -r - 2);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r + 2);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = (s.hitFlashTimer ?? s.fireFlash ?? 0) > 0 ? '#FFFFFF' : P.constructTeal;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
        ctx.fill();

        if (expiring) {
          ctx.strokeStyle = P.warningPersimmon;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (mode === SUMMON_MODES.ORBIT_COLLISION) {
        // Subtle orbit trail ring (degraded when > 80)
        if (!degraded && player && (s.orbitRadiusPx || s.orbitRadius)) {
          const or = s.orbitRadiusPx || s.orbitRadius;
          const ang = Math.atan2(s.y - player.y, s.x - player.x);
          ctx.save();
          ctx.strokeStyle = P.constructRing;
          ctx.lineWidth = 5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(player.x, player.y, or, ang - 0.55, ang);
          ctx.stroke();
          ctx.restore();
        }

        const r = s.hitRadiusPx || s.radius || 11;
        const spin = visualTime * 8 + i;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(spin);

        // 4-point spinning origami star-blade
        ctx.fillStyle = expiring ? P.warningPersimmon : P.constructTeal;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const rad = k % 2 === 0 ? r : r * 0.42;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = P.paperCard;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // LAYER 4: ENEMIES (normal, elite, boss, special + status pips + HP/shield)
  // --------------------------------------------------------------------------
  function drawSpecialBadge(x, y, rewardType) {
    const rt = String(rewardType || 'itemChest').toLowerCase();
    ctx.save();
    ctx.translate(x, y);

    // Cream paper pennant pill
    drawRoundedRectPath(ctx, -13, -13, 26, 20, 4);
    ctx.fillStyle = P.specialPaper;
    ctx.fill();
    ctx.strokeStyle = P.inkPrimary;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (rt.includes('stat')) {
      // Upward crimson chevrons
      ctx.strokeStyle = P.dangerVermilion;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-6, 1);
      ctx.lineTo(0, -5);
      ctx.lineTo(6, 1);
      ctx.moveTo(-4, 5);
      ctx.lineTo(0, 1);
      ctx.lineTo(4, 5);
      ctx.stroke();
    } else if (rt.includes('book')) {
      // Tiny stamped book
      ctx.fillStyle = P.heroCobalt;
      ctx.fillRect(-6, -8, 12, 10);
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(-6, -8, 12, 10);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(0, 2);
      ctx.stroke();
    } else if (rt.includes('relic')) {
      // Wax-sealed reliquary
      ctx.fillStyle = P.sealPlum;
      ctx.fillRect(-7, -7, 14, 9);
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(-7, -7, 14, 9);
      ctx.fillStyle = P.specialSaffron;
      ctx.beginPath();
      ctx.arc(0, -2.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Supply chest
      ctx.fillStyle = P.portalBrass;
      ctx.fillRect(-7, -7, 14, 9);
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(-7, -7, 14, 9);
      ctx.fillStyle = P.goldSoft;
      ctx.fillRect(-2, -5, 4, 5);
    }
    ctx.restore();
  }

  function drawL4(combat) {
    const enemies = combat.enemies || combat.monsters || [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || e.dead || (e.hp != null && e.hp <= 0)) continue;

      const r = Math.max(8, e.radius || e.r || 14);
      const kind = String(e.rank || e.kind || e.tier || e.category || 'normal').toLowerCase();
      const isRanged = Boolean(e.isRanged || e.combatType === 'ranged' || e.attackType === 'ranged');
      const facing = e.facingAngle ?? e.facing ?? e.angle ?? Math.atan2(e.vy || 0, e.vx || 1);
      const hitFlash = (e.hitFlashTimer ?? e.hitFlash ?? e.flashTimer ?? 0) > 0;
      const statuses = getActiveStatuses(e);
      const isFrozen = statuses.some((st) => st.id === 'freeze' || st.id === 'chill');

      ctx.save();
      ctx.translate(e.x, e.y);

      // Boss spawn grace drafting pillar
      const graceRem = e.spawnGraceTimer ?? e.spawnGraceSec ?? e.graceTimer ?? 0;
      if (kind === 'boss' && graceRem > 0) {
        const gRatio = clamp01(graceRem / GAME_CONFIG.BOSS_SPAWN_GRACE_SEC);
        ctx.save();
        ctx.fillStyle = 'rgba(159, 18, 57, 0.14)';
        ctx.fillRect(-r * 1.15, -240, r * 2.3, 240);
        ctx.strokeStyle = P.bossCrimson;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 14 + gRatio * 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Risograph hard offset drop shadow
      ctx.fillStyle = P.risoShadow;
      ctx.beginPath();
      ctx.arc(3, 3.5, r, 0, Math.PI * 2);
      ctx.fill();

      if (kind === 'boss') {
        // Grand Crimson Lacquer Seal
        const petals = 12;
        ctx.fillStyle = hitFlash ? '#FFFFFF' : P.bossCrimson;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        for (let k = 0; k < petals * 2; k++) {
          const a = (k * Math.PI) / petals + visualTime * 0.25;
          const rad = k % 2 === 0 ? r * 1.08 : r * 0.9;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Concentric inner lacquer ring + 60% / 30% phase ticks
        ctx.strokeStyle = P.goldSoft;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
        ctx.stroke();

        // 60% & 30% phase tick notches on ring
        for (const frac of [0.6, 0.3]) {
          const a = -Math.PI * 0.5 + frac * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
          ctx.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
          ctx.stroke();
        }

        // Boss core medallion
        ctx.fillStyle = P.paperCard;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (kind === 'elite') {
        // Amber-gold jagged crown halo + bold charcoal-plum core
        const spikes = 8;
        ctx.fillStyle = hitFlash ? '#FFFFFF' : P.eliteAmber;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let k = 0; k < spikes * 2; k++) {
          const a = (k * Math.PI) / spikes;
          const rad = k % 2 === 0 ? r * 1.15 : r * 0.84;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = hitFlash ? '#FFFFFF' : P.enemyInk;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = P.goldSoft;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (kind === 'special') {
        // Gleaming Saffron Origami diamond with animated wing flutter
        const flap = Math.sin(visualTime * 14 + i) * 4;
        ctx.strokeStyle = P.specialSaffron;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Fluttering origami wings
        ctx.fillStyle = P.goldSoft;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-r * 0.5, 0);
        ctx.lineTo(-r * 1.55, -r * 0.75 + flap);
        ctx.lineTo(-r * 1.1, r * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(r * 0.5, 0);
        ctx.lineTo(r * 1.55, -r * 0.75 + flap);
        ctx.lineTo(r * 1.1, r * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Main saffron origami diamond
        ctx.fillStyle = hitFlash ? '#FFFFFF' : P.specialSaffron;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.1);
        ctx.lineTo(r * 0.95, 0);
        ctx.lineTo(0, r * 1.1);
        ctx.lineTo(-r * 0.95, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Overhead reward badge
        drawSpecialBadge(0, -r - 20, e.rewardType || e.specialType || e.dropType);
      } else {
        // Normal enemy: Charcoal-Plum woodblock token
        ctx.fillStyle = hitFlash ? '#FFFFFF' : P.enemyInk;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 2.1;
        if (isRanged) {
          // Diamond with quill tip oriented along facing
          ctx.save();
          ctx.rotate(facing);
          ctx.beginPath();
          ctx.moveTo(r * 1.18, 0);
          ctx.lineTo(0, -r * 0.85);
          ctx.lineTo(-r * 1.0, 0);
          ctx.lineTo(0, r * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Crimson quill accent
          ctx.fillStyle = P.enemyAccent;
          ctx.beginPath();
          ctx.arc(r * 0.35, 0, r * 0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          // Chamfered woodblock square / circle
          drawRoundedRectPath(ctx, -r * 0.88, -r * 0.88, r * 1.76, r * 1.76, r * 0.45);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = P.enemyAccent;
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Directional facing tick
      ctx.strokeStyle = P.paperCard;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(facing) * (r * 0.45), Math.sin(facing) * (r * 0.45));
      ctx.lineTo(Math.cos(facing) * (r * 0.92), Math.sin(facing) * (r * 0.92));
      ctx.stroke();

      // Frost/freeze outline cue
      if (isFrozen) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Enemy shield ring if enemy has shield
      const eShield = e.shield ?? e.currentShield ?? 0;
      const eMaxShield = e.maxShield || eShield;
      if (eShield > 0) {
        ctx.strokeStyle = P.shieldCerulean;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Compact HP / Shield bar above hurt, elite, boss, or special enemies
      const maxHp = Math.max(1, e.maxHp || 1);
      const hp = Math.max(0, e.hp ?? maxHp);
      const showBar = kind !== 'normal' || hp < maxHp || eShield > 0;
      if (showBar && kind !== 'special') {
        const bw = Math.max(26, r * 2.2);
        const bh = kind === 'boss' ? 6 : 4.5;
        const bx = -bw * 0.5;
        const by = -r - (kind === 'boss' ? 16 : 11);

        ctx.fillStyle = P.paperCard;
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = P.dangerVermilion;
        ctx.fillRect(bx, by, bw * clamp01(hp / maxHp), bh);
        if (eShield > 0) {
          ctx.fillStyle = P.shieldCerulean;
          ctx.fillRect(bx, by - 2.5, bw * clamp01(eShield / Math.max(1, eMaxShield)), 2.2);
        }
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);
      }

      // Status micro-pips beneath enemy
      if (statuses.length > 0) {
        const count = Math.min(6, statuses.length);
        const gap = 7;
        const startX = -((count - 1) * gap) * 0.5;
        const py = r + 7;
        for (let k = 0; k < count; k++) {
          const st = STATUS_STYLE[statuses[k].id] || { color: P.inkSecondary };
          ctx.fillStyle = st.color;
          ctx.strokeStyle = P.paperCard;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(startX + k * gap, py, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // LAYER 3: PLAYER TOKEN & ORBIT_SHIELD CONSTRUCTS
  // --------------------------------------------------------------------------
  function drawL3(combat, player, heroSkinId) {
    if (!player) return;
    const skin = cosmetics.heroSkin[heroSkinId] || cosmetics.heroSkin.default;
    const r = player.radius || DEFAULT_PLAYER_R;
    const invuln = (player.invulnTimer ?? player.invulnSec ?? 0) > 0;
    const shield = player.currentShield ?? player.shield ?? 0;
    const maxHp = Math.max(1, player.maxHp || 100);
    const facing = player.facingAngle ?? player.facing ?? player.aimAngle ?? Math.atan2(player.vy || 0, player.vx || 1);

    // Update subtle motion ink smear history
    const speedSq = (player.vx || 0) ** 2 + (player.vy || 0) ** 2;
    if (speedSq > 400) {
      playerTrail.push({ x: player.x, y: player.y, t: visualTime });
      if (playerTrail.length > 7) playerTrail.shift();
    } else if (playerTrail.length > 0) {
      playerTrail.shift();
    }

    // 1. Movement ink smears
    for (let i = 0; i < playerTrail.length; i++) {
      const tr = playerTrail[i];
      const frac = (i + 1) / (playerTrail.length + 1);
      ctx.save();
      ctx.globalAlpha = frac * 0.18;
      ctx.fillStyle = skin.secondary;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, r * (0.55 + 0.35 * frac), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Player Shield Aura Ring (when currentShield > 0)
    if (shield > 0) {
      const shieldFrac = clamp01(shield / maxHp);
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.fillStyle = P.shieldFill;
      ctx.beginPath();
      ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = P.shieldCerulean;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 7, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.max(0.15, shieldFrac));
      ctx.stroke();
      ctx.restore();
    }

    // 3. Player Cobalt Risograph Token (purely visual skin, zero hitbox change)
    const breathe = 1 + 0.025 * Math.sin(visualTime * 4.2);
    const invulnAlpha = invuln ? (Math.sin(visualTime * 38) > 0 ? 0.48 : 0.95) : 1;

    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.globalAlpha = invulnAlpha;

    // Hard risograph offset shadow
    ctx.fillStyle = P.risoShadow;
    ctx.beginPath();
    ctx.arc(3, 3.5, r * breathe, 0, Math.PI * 2);
    ctx.fill();

    // Outer token ring
    ctx.fillStyle = skin.primary;
    ctx.strokeStyle = skin.trim || P.inkPrimary;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * breathe, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner riso enamel accent ring
    ctx.fillStyle = skin.secondary;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64 * breathe, 0, Math.PI * 2);
    ctx.fill();

    // Facing chevron pointer
    ctx.save();
    ctx.rotate(facing);
    ctx.fillStyle = P.paperCard;
    ctx.strokeStyle = P.inkPrimary;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(r + 6, 0);
    ctx.lineTo(r - 3, -5);
    ctx.lineTo(r - 1, 0);
    ctx.lineTo(r - 3, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Invulnerability ring flicker
    if (invuln) {
      ctx.strokeStyle = P.heroCore;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 4. orbit_shield constructs (curved Cerulean paper-arc shields with impact ripple & crack)
    const summons = combat.summons || combat.constructs || [];
    for (let i = 0; i < summons.length; i++) {
      const s = summons[i];
      if (!s || s.mode !== SUMMON_MODES.ORBIT_SHIELD) continue;

      const expiring = isConstructExpiring(s);
      const blink = expiring ? 0.4 + 0.6 * Math.abs(Math.sin(visualTime * 11 + i)) : 1;
      const radialAng = Math.atan2(s.y - player.y, s.x - player.x);
      const ir = s.interceptRadiusPx || s.radius || 16;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(radialAng);
      ctx.globalAlpha = blink;

      // Impact ripple if recently blocked a bullet
      const ripple = s.hitFlashTimer ?? s.hitFlash ?? s.rippleTimer ?? s.blockFlash ?? 0;
      if (ripple > 0) {
        ctx.save();
        ctx.strokeStyle = P.heroCore;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, ir * (1.1 + (1 - clamp01(ripple / 0.25)) * 0.7), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Curved paper-arc shield slice facing outward (+X)
      ctx.fillStyle = ripple > 0 ? '#FFFFFF' : P.shieldCerulean;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(-ir * 0.55, 0, ir * 1.05, -0.78, 0.78);
      ctx.arc(-ir * 0.55, 0, ir * 0.62, 0.78, -0.78, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner pale enamel highlight arc
      ctx.strokeStyle = '#E0F2FE';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-ir * 0.55, 0, ir * 0.84, -0.58, 0.58);
      ctx.stroke();

      // Low-durability crack highlight
      if (expiring) {
        ctx.strokeStyle = P.warningPersimmon;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(ir * 0.1, -ir * 0.4);
        ctx.lineTo(ir * 0.45, -ir * 0.05);
        ctx.lineTo(ir * 0.2, ir * 0.35);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // LAYER 2: STRICTLY ABOVE ALL FRIENDLY FX — ENEMY TELEGRAPHS & BULLETS
  // --------------------------------------------------------------------------
  function drawSingleTelegraph(t, hatchPattern) {
    if (!t) return;
    const shape = String(t.shape || t.kind || t.type || 'circle').toLowerCase();
    const progress = t.progress != null
      ? clamp01(t.progress)
      : t.durationSec > 0
        ? clamp01(t.elapsedSec != null ? t.elapsedSec / t.durationSec : 1 - (t.remainingSec ?? 0) / t.durationSec)
        : 0.5;
    const isSafe = Boolean(t.hasCollisionDamage === false || t.isSafe || t.nonDamaging || t.safeOnly);

    ctx.save();
    if (shape === 'sector' || shape === 'arc' || shape === 'cleave' || shape === 'melee') {
      const r = t.radius || t.range || 84;
      const angle = t.angle ?? 0;
      const arcRad = t.arcRad ?? (t.arcDeg != null ? (t.arcDeg * Math.PI) / 180 : (120 * Math.PI) / 180);
      const half = arcRad * 0.5;

      // Full outer boundary from Frame 1
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.arc(t.x, t.y, r, angle - half, angle + half);
      ctx.closePath();
      ctx.fillStyle = hatchPattern || P.dangerFill;
      ctx.fill();

      // Progress-growing solid vermilion sweep
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.arc(t.x, t.y, r * progress, angle - half, angle + half);
      ctx.closePath();
      ctx.fillStyle = P.dangerFillCharging;
      ctx.fill();

      // Crisp ink + vermilion outer border
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.arc(t.x, t.y, r, angle - half, angle + half);
      ctx.closePath();
      ctx.strokeStyle = P.dangerVermilion;
      ctx.lineWidth = 2.4;
      if (isSafe) ctx.setLineDash([6, 4]);
      ctx.stroke();
    } else if (shape === 'line' || shape === 'beam' || shape === 'rect' || shape === 'laser') {
      const x1 = t.x1 ?? t.x ?? 0;
      const y1 = t.y1 ?? t.y ?? 0;
      const hasEnd = t.x2 != null && t.y2 != null;
      const angle = hasEnd ? Math.atan2(t.y2 - y1, t.x2 - x1) : (t.angle ?? 0);
      const len = hasEnd ? Math.hypot(t.x2 - x1, t.y2 - y1) : (t.length || t.range || 360);
      const width = t.width || 36;

      ctx.translate(x1, y1);
      ctx.rotate(angle);

      ctx.fillStyle = hatchPattern || P.dangerFill;
      ctx.fillRect(0, -width * 0.5, len, width);

      // Expanding center charging band
      const innerH = width * progress;
      ctx.fillStyle = P.dangerFillCharging;
      ctx.fillRect(0, -innerH * 0.5, len, innerH);

      ctx.strokeStyle = P.dangerVermilion;
      ctx.lineWidth = 2.2;
      if (isSafe) ctx.setLineDash([6, 4]);
      ctx.strokeRect(0, -width * 0.5, len, width);
    } else if (shape === 'charge' || shape === 'dash' || shape === 'capsule') {
      const x1 = t.x1 ?? t.startX ?? t.x ?? 0;
      const y1 = t.y1 ?? t.startY ?? t.y ?? 0;
      const hasEnd = (t.x2 ?? t.endX) != null && (t.y2 ?? t.endY) != null;
      const x2 = t.x2 ?? t.endX ?? (x1 + Math.cos(t.angle ?? 0) * (t.length || 180));
      const y2 = t.y2 ?? t.endY ?? (y1 + Math.sin(t.angle ?? 0) * (t.length || 180));
      const angle = hasEnd ? Math.atan2(y2 - y1, x2 - x1) : (t.angle ?? 0);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const halfW = (t.width ? t.width * 0.5 : (t.radius || 22));

      ctx.translate(x1, y1);
      ctx.rotate(angle);

      // Stadium / capsule path with semicircle endcaps per Doc 10 §2.4
      const capsulePath = () => {
        ctx.beginPath();
        ctx.arc(0, 0, halfW, Math.PI * 0.5, Math.PI * 1.5);
        ctx.arc(len, 0, halfW, -Math.PI * 0.5, Math.PI * 0.5);
        ctx.closePath();
      };

      capsulePath();
      ctx.fillStyle = hatchPattern || P.dangerFill;
      ctx.fill();

      // Progress surge along charge lane
      ctx.save();
      capsulePath();
      ctx.clip();
      ctx.fillStyle = P.dangerFillCharging;
      ctx.fillRect(-halfW, -halfW, (len + halfW * 2) * progress, halfW * 2);
      ctx.restore();

      capsulePath();
      ctx.strokeStyle = isSafe ? P.warningPersimmon : P.dangerVermilion;
      ctx.lineWidth = 2.4;
      if (isSafe) ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Direction chevron inside lane
      const midX = len * 0.5;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(midX - 6, -6);
      ctx.lineTo(midX + 6, 0);
      ctx.lineTo(midX - 6, 6);
      ctx.stroke();
    } else if (shape === 'barrage' || shape === 'volley' || shape === 'projectile_lanes') {
      const ox = t.originX ?? t.x ?? 0;
      const oy = t.originY ?? t.y ?? 0;
      const defaultLaneW = Math.max(6, (t.bulletRadius || t.projRadius || 5) * 2);
      const defaultRange = t.range || t.length || 320;
      const laneSpecs = Array.isArray(t.lanes) && t.lanes.length > 0
        ? t.lanes.map((ln) => {
            if (typeof ln === 'number') {
              return { sx: ox, sy: oy, angle: ln, range: defaultRange, width: defaultLaneW };
            }
            const sx = ln.startX ?? ox;
            const sy = ln.startY ?? oy;
            const hasEnd = ln.endX != null && ln.endY != null;
            const angle = ln.angle ?? (hasEnd ? Math.atan2(ln.endY - sy, ln.endX - sx) : 0);
            const range = hasEnd ? Math.hypot(ln.endX - sx, ln.endY - sy) : (ln.length || defaultRange);
            const width = ln.width || defaultLaneW;
            return { sx, sy, angle, range, width };
          })
        : (Array.isArray(t.angles) && t.angles.length > 0 ? t.angles : [t.angle ?? 0]).map((a) => ({
            sx: ox,
            sy: oy,
            angle: a,
            range: defaultRange,
            width: defaultLaneW,
          }));

      // Individual bullet-width trajectory lanes
      for (let k = 0; k < laneSpecs.length; k++) {
        const ln = laneSpecs[k];
        ctx.save();
        ctx.translate(ln.sx, ln.sy);
        ctx.rotate(ln.angle);

        ctx.fillStyle = P.warningFill;
        ctx.fillRect(0, -ln.width * 0.5, ln.range, ln.width);

        ctx.fillStyle = P.dangerFillCharging;
        ctx.fillRect(0, -ln.width * 0.5, ln.range * progress, ln.width);

        ctx.strokeStyle = P.dangerVermilion;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(0, -ln.width * 0.5, ln.range, ln.width);
        ctx.setLineDash([]);

        // Direction arrow near launch origin
        const arrowX = Math.min(ln.range * 0.45, 36);
        ctx.strokeStyle = P.dangerVermilion;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(arrowX - 6, -4.5);
        ctx.lineTo(arrowX + 4, 0);
        ctx.lineTo(arrowX - 6, 4.5);
        ctx.stroke();
        ctx.restore();
      }

      // Launch origin bullseye marker
      ctx.fillStyle = P.paperCard;
      ctx.strokeStyle = P.dangerVermilion;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(ox, oy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = P.dangerVermilion;
      ctx.beginPath();
      ctx.arc(ox, oy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Circle AoE drop (starfall / quake / generic)
      const r = t.radius || t.r || 56;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.fillStyle = hatchPattern || P.dangerFill;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(t.x, t.y, r * progress, 0, Math.PI * 2);
      ctx.fillStyle = P.dangerFillCharging;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = P.dangerVermilion;
      ctx.lineWidth = 2.4;
      if (isSafe) ctx.setLineDash([6, 4]);
      ctx.stroke();

      // Inner expanding pulse ring
      ctx.setLineDash([]);
      ctx.strokeStyle = P.warningPersimmon;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r * progress, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawL2(combat) {
    const hatchPattern = buildDangerHatchPattern(ctx);

    // 1. Enemy danger telegraphs
    const telegraphs = combat.telegraphs || [];
    for (let i = 0; i < telegraphs.length; i++) {
      drawSingleTelegraph(telegraphs[i], hatchPattern);
    }
    // Defensive check if any enemy carries inline activeTelegraph not in combat.telegraphs
    if (telegraphs.length === 0) {
      const enemies = combat.enemies || combat.monsters || [];
      for (let i = 0; i < enemies.length; i++) {
        const tg = enemies[i]?.activeTelegraph || enemies[i]?.telegraph;
        if (tg) drawSingleTelegraph(tg, hatchPattern);
      }
    }

    // 2. High-contrast enemy bullets (white core + vermilion ring + dark Sumi ink halo)
    const eBullets = combat.enemyProjectiles || combat.enemyBullets || [];
    for (let i = 0; i < eBullets.length; i++) {
      const b = eBullets[i];
      if (!b) continue;
      const r = Math.max(4, b.radius || b.r || 5.5);

      ctx.save();
      ctx.translate(b.x, b.y);
      // Dark ink outer halo for instant contrast on sunlit paper
      ctx.fillStyle = P.inkPrimary;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Vermilion signal ring
      ctx.fillStyle = P.dangerVermilion;
      ctx.beginPath();
      ctx.arc(0, 0, r + 0.6, 0, Math.PI * 2);
      ctx.fill();

      // Pure white luminous center core
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2.2, r * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // LAYER 1 (TOPMOST): CENTRAL PORTAL, POINTER, KEYCAP BUTTON & PLAYER CORE DOT
  // --------------------------------------------------------------------------
  function drawL1(combat, player, settings, portalVfxId) {
    portalButtonRect = null;

    const portal = combat.portal || {
      x: DEFAULT_PORTAL_X,
      y: DEFAULT_PORTAL_Y,
      state: PORTAL_STATES.DORMANT,
      interactRadius: DEFAULT_PORTAL_R,
    };
    const px = portal.x ?? DEFAULT_PORTAL_X;
    const py = portal.y ?? DEFAULT_PORTAL_Y;
    const interactR = portal.interactRadius ?? portal.radius ?? DEFAULT_PORTAL_R;
    const pState = portal.state || (portal.open ? PORTAL_STATES.PORTAL_OPEN : PORTAL_STATES.DORMANT);
    const pvfx = cosmetics.portalVfx[portalVfxId] || cosmetics.portalVfx.default;

    // 1. Central Portal Brass-Emerald Compass Rose
    ctx.save();
    ctx.translate(px, py);

    const petals = pvfx.petalCount || 8;
    const pulse = 0.5 + 0.5 * Math.sin(visualTime * 4.5);

    if (pState === PORTAL_STATES.DORMANT) {
      // Muted archival stone stamp
      ctx.strokeStyle = P.portalDormant;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(168, 159, 143, 0.16)';
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = P.portalDormant;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(12, 0);
      ctx.moveTo(0, -12);
      ctx.lineTo(0, 12);
      ctx.stroke();
    } else if (pState === PORTAL_STATES.SUMMON_READY) {
      // Pulsing amber-gold beacon + 64px dashed interaction ring
      ctx.fillStyle = `rgba(217, 119, 6, ${0.08 + 0.07 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, interactR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = P.eliteAmber;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 5]);
      ctx.lineDashOffset = -visualTime * 22;
      ctx.beginPath();
      ctx.arc(0, 0, interactR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rotating brass compass rose
      ctx.save();
      ctx.rotate(visualTime * 0.9);
      ctx.fillStyle = P.goldSoft;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < petals * 2; k++) {
        const a = (k * Math.PI) / petals;
        const rad = k % 2 === 0 ? 28 + pulse * 3 : 14;
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = P.warningPersimmon;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (pState === PORTAL_STATES.BOSS_ACTIVE) {
      // Locked crimson crosshatch seal
      ctx.fillStyle = 'rgba(159, 18, 57, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = P.bossCrimson;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.stroke();

      // Crossed crimson seal bars
      ctx.beginPath();
      ctx.moveTo(-18, -18);
      ctx.lineTo(18, 18);
      ctx.moveTo(18, -18);
      ctx.lineTo(-18, 18);
      ctx.stroke();

      // Tiny padlock center
      drawRoundedRectPath(ctx, -7, -4, 14, 11, 2);
      ctx.fillStyle = P.paperCard;
      ctx.fill();
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (pState === PORTAL_STATES.PORTAL_OPEN) {
      // Radiant spinning emerald origami gate + 64px glowing ring
      ctx.fillStyle = `rgba(15, 118, 110, ${0.1 + 0.08 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, interactR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pvfx.ringA || P.portalEmerald;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([9, 5]);
      ctx.lineDashOffset = -visualTime * 28;
      ctx.beginPath();
      ctx.arc(0, 0, interactR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Outer counter-rotating origami petals
      ctx.save();
      ctx.rotate(visualTime * 1.15);
      ctx.fillStyle = pvfx.ringB || P.portalBrass;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let k = 0; k < petals * 2; k++) {
        const a = (k * Math.PI) / petals;
        const rad = k % 2 === 0 ? 31 + pulse * 3 : 16;
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Inner spinning emerald star
      ctx.save();
      ctx.rotate(-visualTime * 1.6);
      ctx.fillStyle = P.portalEmeraldBright;
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const rad = k % 2 === 0 ? 20 : 9;
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = P.paperCard;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = P.inkPrimary;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();

    // 2. Distant directional pointer & interactive paper-keycap button
    const isInteractive = pState === PORTAL_STATES.SUMMON_READY || pState === PORTAL_STATES.PORTAL_OPEN;
    if (isInteractive && player) {
      const dist = Math.hypot(player.x - px, player.y - py);
      const inRange = portal.inRange != null
        ? Boolean(portal.inRange)
        : portal.playerInRange != null
          ? Boolean(portal.playerInRange)
          : dist <= interactR;

      if (!inRange && dist > interactR + 50) {
        // Tactile compass arrow orbiting around player pointing to portal
        const ang = Math.atan2(py - player.y, px - player.x);
        const arrowDist = (player.radius || DEFAULT_PLAYER_R) + 26;
        const ax = player.x + Math.cos(ang) * arrowDist;
        const ay = player.y + Math.sin(ang) * arrowDist;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.fillStyle = pState === PORTAL_STATES.SUMMON_READY ? P.eliteAmber : P.portalEmeraldBright;
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-5, -6.5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, 6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (inRange) {
        const keyLabel = formatKeycap(settings?.keybindings?.interactPortal);
        const isSummon = pState === PORTAL_STATES.SUMMON_READY;
        const text = isSummon ? `[${keyLabel}] 召唤首领` : `[${keyLabel}] 进入传送门`;
        const bw = 154;
        const bh = 34;
        const bx = px - bw * 0.5;
        const by = py - interactR - bh - 10 + Math.sin(visualTime * 6) * 2;

        portalButtonRect = {
          x: bx,
          y: by,
          w: bw,
          h: bh,
          action: isSummon ? 'summon_boss' : 'enter_portal',
        };

        ctx.save();
        // Hard risograph shadow
        drawRoundedRectPath(ctx, bx + 3, by + 3, bw, bh, 7);
        ctx.fillStyle = P.inkPrimary;
        ctx.fill();

        // Paper-keycap body
        drawRoundedRectPath(ctx, bx, by, bw, bh, 7);
        ctx.fillStyle = isSummon ? '#FEF3C7' : '#CCFBF1';
        ctx.fill();
        ctx.strokeStyle = P.inkPrimary;
        ctx.lineWidth = 2.3;
        ctx.stroke();

        // Inner accent underline
        ctx.fillStyle = isSummon ? P.eliteAmber : P.portalEmerald;
        ctx.fillRect(bx + 8, by + bh - 5, bw - 16, 2.5);

        ctx.fillStyle = P.inkPrimary;
        ctx.font = '800 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + bw * 0.5, by + bh * 0.47);
        ctx.restore();
      }
    }

    // 3. Sharp Player Center Hitbox Core Dot (TOPMOST so always legible over danger!)
    if (player) {
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.fillStyle = P.inkPrimary;
      ctx.beginPath();
      ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = P.heroCobalt;
      ctx.beginPath();
      ctx.arc(0, 0, 4.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = P.heroCore;
      ctx.beginPath();
      ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // MAIN RENDER LOOP ENTRY
  // --------------------------------------------------------------------------
  function render(gameState, opts = {}) {
    if (!ctx || !canvas) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = lastRenderMs > 0 ? Math.min(0.05, Math.max(0, (nowMs - lastRenderMs) / 1000)) : 1 / 60;
    lastRenderMs = nowMs;

    const combat = gameState?.combat || gameState || {};
    const settings = gameState?.settings || opts.settings || {};
    const paused = Boolean(combat.paused || opts.paused);
    if (!paused) {
      visualTime += dt * (combat.speedMult || combat.speed || 1);
    }

    const equippedCosmetics =
      gameState?.metaProfile?.unlocks?.equippedCosmetics ||
      gameState?.metaProfile?.equippedCosmetics ||
      opts.equippedCosmetics ||
      {};
    const gridThemeId = equippedCosmetics.gridTheme || 'default';
    const heroSkinId = equippedCosmetics.heroSkin || 'default';
    const portalVfxId = equippedCosmetics.portalVfx || 'default';

    const player = combat.player || null;

    // Track subtle local shake fallback on player HP drop if engine doesn't drive screenShake
    const curHp = player ? (player.currentHp ?? player.hp) : null;
    if (curHp != null) {
      if (lastPlayerHp != null && curHp < lastPlayerHp) {
        localShakeTimer = 0.16;
        localShakeMag = Math.min(6, 3 + (lastPlayerHp - curHp) * 0.08);
      }
      lastPlayerHp = curHp;
    }
    if (localShakeTimer > 0 && !paused) {
      localShakeTimer = Math.max(0, localShakeTimer - dt);
    }

    // Screen shake calculation (strictly respects settings.display.screenShake / settings.screenShake)
    let shakeX = 0;
    let shakeY = 0;
    const shakeEnabled = (settings?.display?.screenShake ?? settings?.screenShake) !== false;
    if (shakeEnabled) {
      const extShake = combat.screenShake;
      let mag = 0;
      if (typeof extShake === 'number' && extShake > 0) {
        mag = extShake;
      } else if (extShake && typeof extShake === 'object' && (extShake.timer ?? extShake.remainingSec ?? 0) > 0) {
        mag = extShake.intensity ?? extShake.magnitude ?? 4;
      } else if ((combat.shakeTimer ?? 0) > 0) {
        mag = combat.shakeIntensity ?? 4;
      } else if (localShakeTimer > 0) {
        mag = localShakeMag * (localShakeTimer / 0.16);
      }
      if (mag > 0) {
        shakeX = Math.sin(nowMs * 0.083) * mag;
        shakeY = Math.cos(nowMs * 0.097) * mag;
      }
    }

    // Clear full backing buffer with warm desk-edge surround
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = P.deskEdge;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Subtle desk surround border pattern
    ctx.strokeStyle = 'rgba(30, 36, 43, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, cssWidth - 8, cssHeight - 8);

    // Enter arena logical space (960 × 640)
    ctx.translate(view.offsetX + shakeX * view.scale, view.offsetY + shakeY * view.scale);
    ctx.scale(view.scale, view.scale);

    // Strict 6-Tier Z-Order execution: L6 -> L5 -> L4 -> L3 -> L2 -> L1
    drawL6(combat, settings, gridThemeId);
    drawL5(combat, player);
    drawL4(combat);
    drawL3(combat, player, heroSkinId);
    drawL2(combat);
    drawL1(combat, player, settings, portalVfxId);

    ctx.restore();
  }

  function destroy() {
    portalButtonRect = null;
    cachedGrainPattern = null;
    cachedDangerHatchPattern = null;
    cachedBackdrop = null;
    cachedGridThemeId = null;
    playerTrail.length = 0;
    ctx = null;
  }

  // Initial sizing if canvas already has dimensions
  if (canvas) {
    resize(canvas.clientWidth || canvas.width || ARENA_W, canvas.clientHeight || canvas.height || ARENA_H);
  }

  return {
    resize,
    render,
    screenToWorld,
    worldToScreen,
    hitTestPortalButton,
    destroy,
  };
}

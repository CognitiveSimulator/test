/**
 * Shared UI DOM helpers, Tooltip manager, Toast stack, Modal host,
 * Risograph SVG icon wrapper, formatters, and shared overlays
 * (Stats Modal, Battle Stats Modal, Read-Only Codex Overlay, Run Report Card).
 * Strictly aligned to frozen contracts & live engine getState() / DATA_REGISTRY schemas.
 */

import {
  SKILL_TIER_NAMES,
  STAT_DOMAINS,
  STAT_LABELS,
  formatStatValue,
  gemProgressInfo,
} from '../../core/contracts.js';
import { DESIGN_TOKENS } from '../../theme/design_tokens.js';
import { getSvgIcon, renderMiniGridSvg } from '../../render/index.js';

export function qs(sel, root = document) {
  return root.querySelector(sel);
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'className' || k === 'class') node.className = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv === undefined || sv === null) continue;
          if (sk.startsWith('--')) node.style.setProperty(sk, String(sv));
          else node.style[sk] = sv;
        }
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) {
        node.setAttribute(k, '');
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

export function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function safeIcon(kind, id, opts = {}) {
  try {
    return getSvgIcon(kind, id, opts);
  } catch {
    const size = opts.size || 24;
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="4" fill="#EFE6D5" stroke="#1E242B" stroke-width="2"/><text x="12" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="#1E242B">?</text></svg>`;
  }
}

export function safeMiniGridSvg(cellsOrSpec, opts = {}) {
  try {
    return renderMiniGridSvg(cellsOrSpec, opts);
  } catch {
    return '';
  }
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function formatNum(val, decimals = 0) {
  const n = Number(val) || 0;
  return decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
}

export function formatStat(key, value) {
  return formatStatValue(key, Number(value) || 0);
}

export function statLabel(key) {
  return STAT_LABELS[key]?.name || key;
}

export function tierName(tier) {
  return SKILL_TIER_NAMES[tier] || `T${tier}`;
}

export function schoolName(school) {
  return DESIGN_TOKENS.schools[school]?.name || school || '通用';
}

export function keyCodeLabel(code) {
  if (!code) return '未绑定';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'Space';
  if (code === 'Tab') return 'Tab';
  if (code === 'Escape') return 'Esc';
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}

/**
 * Normalize rotation to degrees: 0 | 90 | 180 | 270
 */
export function normalizeDeg(rot = 0) {
  const n = Number(rot) || 0;
  if (n === 1 || n === 2 || n === 3) return n * 90;
  return (((Math.round(n / 90) * 90) % 360) + 360) % 360;
}

export function rotatePointDeg(x, y, rotDeg, unrotatedW, unrotatedH) {
  const r = normalizeDeg(rotDeg);
  if (r === 90) return { x: unrotatedH - 1 - y, y: x };
  if (r === 180) return { x: unrotatedW - 1 - x, y: unrotatedH - 1 - y };
  if (r === 270) return { x: y, y: unrotatedW - 1 - x };
  return { x, y };
}

export function getShapeDims(itemDef, rotDeg = 0) {
  const shape = itemDef?.shape || [[0, 0]];
  let maxX = 0;
  let maxY = 0;
  for (const [cx, cy] of shape) {
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }
  const uw = maxX + 1;
  const uh = maxY + 1;
  const r = normalizeDeg(rotDeg);
  return (r === 90 || r === 270) ? { w: uh, h: uw, uw, uh } : { w: uw, h: uh, uw, uh };
}

export function getPieceCells(itemDef, rotDeg = 0) {
  const shape = itemDef?.shape || [[0, 0]];
  const { uw, uh } = getShapeDims(itemDef, 0);
  const r = normalizeDeg(rotDeg);
  return shape.map(([cx, cy]) => {
    const p = rotatePointDeg(cx, cy, r, uw, uh);
    return [p.x, p.y];
  });
}

export function isTouchDevice() {
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
}

export function lookupItemDef(data, defId) {
  if (!data || !defId) return null;
  return data.itemMap?.[defId] || data.items?.find((i) => i.id === defId) || null;
}

export function lookupSkillDef(data, skillId) {
  if (!data || !skillId) return null;
  return data.skillMap?.[skillId] || data.skills?.find((s) => s.id === skillId) || null;
}

export function lookupHeroDef(data, heroId) {
  if (!data || !heroId) return null;
  return data.heroMap?.[heroId] || data.heroes?.find((h) => h.id === heroId) || null;
}

export function lookupGemDef(data, gemType) {
  if (!data || !gemType) return null;
  return data.gemMap?.[gemType] || data.gems?.find((g) => g.id === gemType || g.itemDefId === gemType) || null;
}

export function gemTypeFromDefId(defId) {
  if (!defId) return '';
  return String(defId).replace(/^astral:item\.gem_/, '').replace(/^gem_/, '');
}

/**
 * Partition unified inventoryState.items into backpack, stash, gemSockets, and held relics.
 */
export function partitionInventoryItems(inv, data = null) {
  const all = Array.isArray(inv?.items) ? inv.items : [];
  const backpack = [];
  const stash = [];
  const gemSockets = [null, null, null];
  const relics = [];
  for (const it of all) {
    const cat = it.category || lookupItemDef(data, it.defId)?.category;
    if (cat === 'relic' && (it.location === 'backpack' || it.location === 'stash')) {
      relics.push(it);
    }
    if (it.location === 'backpack') backpack.push(it);
    else if (it.location === 'stash') stash.push(it);
    else if (it.location === 'socket' && it.socketIndex >= 0 && it.socketIndex < 3) {
      gemSockets[it.socketIndex] = it;
    }
  }
  return { backpack, stash, gemSockets, relics };
}

/**
 * Expand placed items into occupiedCells [{ x, y, category }] for renderMiniGridSvg.
 */
export function expandItemsToOccupiedCells(items, data) {
  const out = [];
  for (const it of items || []) {
    const def = lookupItemDef(data, it.defId);
    const gx = it.gridX ?? it.x ?? 0;
    const gy = it.gridY ?? it.y ?? 0;
    const rot = normalizeDeg(it.rotation ?? it.rot ?? 0);
    const category = it.category || def?.category || 'accessory';
    for (const [cx, cy] of getPieceCells(def, rot)) {
      out.push({ x: gx + cx, y: gy + cy, category });
    }
  }
  return out;
}

/**
 * Map ownedSkills array to lookup by uid.
 */
export function skillUidMap(skillQueueState) {
  const map = new Map();
  for (const sk of skillQueueState?.ownedSkills || []) {
    map.set(sk.uid, sk);
  }
  return map;
}

/**
 * Transparent Dual-Axis Cooldown Formula String (Doc 18 §5.1)
 */
export function formatCooldownFormula(baseSec, flatReduce = 0, hastePct = 0, extraMult = 1) {
  const floor = Math.max(0.3, 0.3 * baseSec);
  const tEff = Math.max(floor, baseSec - flatReduce);
  const isNeg = hastePct < 0;
  const s = isNeg ? 1 / (1 - hastePct) : 1 + hastePct;
  const tRaw = (tEff / s) * extraMult;
  const tFinal = Math.max(0.15, tRaw);
  const overflow = Math.max(0, 0.15 / Math.max(0.0001, tRaw) - 1);

  const multStr = Math.abs(extraMult - 1) > 0.001 ? ` × ${extraMult.toFixed(2)}（静滞槽）` : '';
  const speedPart = isNeg
    ? `× (1 + ${(Math.abs(hastePct) * 100).toFixed(0)}% 减速)`
    : `÷ (1 + ${(hastePct * 100).toFixed(0)}% 加速)`;
  let line = `(${baseSec.toFixed(2)}s − ${flatReduce.toFixed(2)}s) ${speedPart}${multStr} = ${tRaw.toFixed(2)}s`;
  if (tRaw < 0.15) {
    line += ` → 实际 0.15s · 溢出转化 +${Math.round(overflow * 100)}% 额外触发`;
  }
  return { tFinal, tRaw, overflow, formula: line };
}

export function formatWeaponDamageSpec(dmg) {
  if (dmg == null) return '—';
  if (typeof dmg === 'number' || typeof dmg === 'string') return String(dmg);
  if (typeof dmg === 'object') {
    const track = dmg.damageTrack === 'magic' ? '法术' : dmg.damageTrack === 'true' ? '真实' : '物理';
    if (Array.isArray(dmg.scalings) && dmg.scalings.length) {
      const parts = dmg.scalings.map((sc) => `${sc.coeff}×${statLabel(sc.stat)}`);
      return `${parts.join(' + ')} (${track})`;
    }
    if (dmg.base != null) return `${dmg.base} (${track})`;
    return track;
  }
  return String(dmg);
}

export function formatSynergyRequirements(syn, revealed = true) {
  if (!revealed && syn.maskedClue) return syn.maskedClue;
  const reqs = syn.requirements;
  if (!reqs) return '未知宝石组合';
  let entries = [];
  if (Array.isArray(reqs)) {
    entries = reqs.map((r) => [r.type, r.minLevel || r.level || 1]);
  } else if (typeof reqs === 'object') {
    entries = Object.entries(reqs);
  }
  if (!entries.length) return '未知宝石组合';
  if (revealed) {
    return entries.map(([t, lv]) => `${DESIGN_TOKENS.gems[t]?.name || t} ≥ ${lv}`).join(' ＋ ');
  }
  const [firstT, firstLv] = entries[0];
  const gName = DESIGN_TOKENS.gems[firstT]?.name || firstT;
  if (entries.length === 1) return `${gName} ≥ ${firstLv}`;
  return `${gName} ≥ ${firstLv} ＋ [某种宝石] ≥ ${entries[1][1]}`;
}

/**
 * Tooltip Manager
 */
let _tooltipEl = null;
let _tooltipSuppressed = false;

function getTooltipEl() {
  if (!_tooltipEl) _tooltipEl = document.getElementById('tooltip-layer');
  return _tooltipEl;
}

export function setTooltipSuppressed(flag) {
  _tooltipSuppressed = Boolean(flag);
  if (_tooltipSuppressed) hideTooltip();
}

export function showTooltip(html, clientX, clientY) {
  if (_tooltipSuppressed || !html) return;
  const box = getTooltipEl();
  if (!box) return;
  box.innerHTML = html;
  box.classList.add('is-visible');
  box.setAttribute('aria-hidden', 'false');
  positionTooltip(clientX, clientY);
}

export function positionTooltip(clientX, clientY) {
  const box = getTooltipEl();
  if (!box || !box.classList.contains('is-visible')) return;
  const pad = 14;
  const rect = box.getBoundingClientRect();
  let x = clientX + pad;
  let y = clientY + pad;
  if (x + rect.width > window.innerWidth - 10) x = clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 10) y = clientY - rect.height - pad;
  if (x < 8) x = 8;
  if (y < 8) y = 8;
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
}

export function hideTooltip() {
  const box = getTooltipEl();
  if (!box) return;
  box.classList.remove('is-visible');
  box.setAttribute('aria-hidden', 'true');
}

export function bindTooltip(node, htmlOrFn) {
  node.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    const html = typeof htmlOrFn === 'function' ? htmlOrFn() : htmlOrFn;
    showTooltip(html, e.clientX, e.clientY);
  });
  node.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    positionTooltip(e.clientX, e.clientY);
  });
  node.addEventListener('pointerleave', hideTooltip);
}

/**
 * Rich Tooltip HTML Builders
 */
export function buildItemTooltipHtml(itemDef, opts = {}) {
  if (!itemDef) return '';
  const tier = itemDef.tier || 1;
  const tierInfo = DESIGN_TOKENS.tiers[tier] || DESIGN_TOKENS.tiers[1];
  const inst = opts.instance || null;
  const lines = [];

  if (itemDef.description) lines.push(`<div class="tt-line secondary">${escHtml(itemDef.description)}</div>`);
  if (itemDef.category === 'weapon' && itemDef.weapon) {
    const w = itemDef.weapon;
    const dmgText = formatWeaponDamageSpec(w.damage ?? w.baseDamage);
    const intervalVal = Number(w.intervalSec ?? w.interval ?? w.baseInterval ?? 1);
    const rangeVal = w.rangePx ?? w.range ?? 240;
    lines.push(`<div class="tt-line">伤害 <b class="mono">${escHtml(dmgText)}</b> · 间隔 <b class="mono">${intervalVal.toFixed(2)}s</b> · 射程 <b class="mono">${rangeVal}px</b></div>`);
    if (w.projectileCount > 1 || w.pierce > 0 || w.bounce > 0) {
      const extras = [];
      if (w.projectileCount > 1) extras.push(`弹道 ${w.projectileCount}`);
      if (w.pierce > 0) extras.push(`穿透 ${w.pierce}`);
      if (w.bounce > 0) extras.push(`弹射 ${w.bounce}`);
      lines.push(`<div class="tt-line mono secondary">${extras.join(' · ')}</div>`);
    }
  }
  const mods = itemDef.modifiers || [];
  if (mods.length) {
    lines.push(`<div class="tt-line" style="margin-top:4px;font-weight:700;">属性词条：</div>`);
    for (const m of mods) {
      const sign = m.value >= 0 ? '+' : '';
      const fmtVal = m.op === 'morePct' || m.op === 'incPct' ? `${sign}${Math.round(m.value * 100)}%` : `${sign}${formatStat(m.stat, m.value)}`;
      lines.push(`<div class="tt-line mono">• ${escHtml(statLabel(m.stat))} ${fmtVal}${m.scope === 'local' ? ' (局部)' : ''}</div>`);
    }
  }
  if (itemDef.category === 'gem' && inst) {
    const prog = gemProgressInfo(inst.totalExp || 1);
    lines.push(`<div class="tt-line" style="margin-top:4px;"><b>Lv.${prog.level}</b> · 总经验 <span class="mono">${prog.totalExp}</span> ${prog.isMax ? '(已满级)' : `(${prog.currentInLevel}/${prog.needForNext})`}</div>`);
  }
  if (inst?.paidPrice != null) {
    lines.push(`<div class="tt-line muted">购入价：${inst.paidPrice} 金${inst.craftLocked ? ' · 🔒已锁合成' : ''}</div>`);
  }
  if (opts.priceFormula) {
    lines.push(`<div class="tt-formula">${escHtml(opts.priceFormula)}</div>`);
  }
  if (opts.extraHint) {
    lines.push(`<div class="tt-line" style="margin-top:4px;color:#0F766E;font-weight:700;">${escHtml(opts.extraHint)}</div>`);
  }

  return `
    <div class="tt-head">
      <div>${safeIcon('item', itemDef.id, { size: 32, tier })}</div>
      <div>
        <div class="tt-title">${escHtml(itemDef.name)}</div>
        <span class="riso-badge" style="color:${tierInfo.ink};background:${tierInfo.bg};border-color:${tierInfo.ink};font-size:10px;">${tierInfo.label}阶 · ${escHtml(itemDef.category || '道具')}</span>
      </div>
    </div>
    ${lines.join('')}
  `;
}

export function buildSkillTooltipHtml(skillDef, opts = {}) {
  if (!skillDef) return '';
  const tier = skillDef.tier || 1;
  const sc = DESIGN_TOKENS.schools[skillDef.school] || DESIGN_TOKENS.schools.arcane;
  const tags = (skillDef.tags || []).map((t) => `<span class="slot-tag">${escHtml(t)}</span>`).join(' ');
  const energyText = skillDef.energyCost ? `能耗 <b class="mono">${skillDef.energyCost}</b>` : '免耗';
  const rechargeText = skillDef.kind === 'charge' ? ` · 回队 <b class="mono">${(skillDef.rechargeSeconds || 0).toFixed(1)}s</b>` : '';
  return `
    <div class="tt-head">
      <div>${safeIcon('skill', skillDef.id, { size: 32, tier, school: skillDef.school })}</div>
      <div>
        <div class="tt-title">${escHtml(skillDef.name)}</div>
        <div style="display:flex;gap:4px;margin-top:2px;">
          <span class="riso-badge tier-${tier}" style="font-size:10px;">${tierName(tier)}</span>
          <span class="riso-badge" style="font-size:10px;color:${sc.ink};background:${sc.bg};border-color:${sc.ink};">${escHtml(sc.name)}</span>
          ${skillDef.isDerived ? '<span class="riso-badge riso-badge-muted" style="font-size:10px;">衍生</span>' : ''}
        </div>
      </div>
    </div>
    <div class="tt-line">${energyText}${rechargeText}</div>
    <div class="tt-line secondary" style="margin-top:4px;">${escHtml(skillDef.description || '无描述')}</div>
    ${tags ? `<div class="slot-tags" style="margin-top:5px;">${tags}</div>` : ''}
    ${opts.extraHtml || ''}
  `;
}

/**
 * Toast Manager (merges engine toastQueue + local transient toasts)
 */
const _localToasts = [];
let _localToastSeq = 1;

export function pushLocalToast(message, kind = 'info', durationMs = 2800) {
  const id = `lt_${_localToastSeq++}`;
  _localToasts.push({ id, message, kind, createdAt: Date.now(), durationMs });
  if (_localToasts.length > 5) _localToasts.shift();
  renderToastLayer(null);
  setTimeout(() => {
    const idx = _localToasts.findIndex((t) => t.id === id);
    if (idx !== -1) {
      _localToasts.splice(idx, 1);
      renderToastLayer(null);
    }
  }, durationMs);
}

let _lastEngineToasts = [];
let _onDismissEngineToast = null;

export function renderToastLayer(engineToasts, onDismiss) {
  const layer = document.getElementById('toast-layer');
  if (!layer) return;
  if (engineToasts !== null) _lastEngineToasts = engineToasts || [];
  if (onDismiss) _onDismissEngineToast = onDismiss;

  clear(layer);
  const combined = [
    ..._lastEngineToasts.slice(-4).map((t) => ({ ...t, isEngine: true })),
    ..._localToasts,
  ];
  for (const t of combined) {
    const kindCls = t.kind === 'error' ? 'is-error'
      : t.kind === 'warn' || t.kind === 'warning' ? 'is-warn'
        : t.kind === 'achievement' ? 'is-achievement'
          : t.kind === 'ok' || t.kind === 'success' ? 'is-ok' : '';
    const item = el('div', { className: `toast-item ${kindCls}` }, [
      el('span', { text: t.message || t.text || String(t) }),
      t.isEngine && _onDismissEngineToast
        ? el('button', {
            className: 'riso-btn riso-btn-sm riso-btn-ghost',
            style: { minHeight: '22px', padding: '0 6px' },
            text: '×',
            onclick: () => _onDismissEngineToast(t.id),
          })
        : null,
    ]);
    layer.appendChild(item);
  }
}

/**
 * Modal Stack Host (supports Esc layering)
 */
const _modalStack = [];
let _modalSeq = 1;

export function hasOpenModal() {
  return _modalStack.length > 0;
}

export function getTopModal() {
  return _modalStack[_modalStack.length - 1] || null;
}

export function closeTopModalDialog() {
  const top = _modalStack.pop();
  if (!top) return false;
  top.backdrop.remove();
  top.onClose?.();
  return true;
}

export function closeAllModals() {
  while (_modalStack.length > 0) {
    closeTopModalDialog();
  }
}

export function openModalDialog({ title, body, footer, size = 'md', onClose, closeOnBackdrop = true, showClose = true, pausedBadge = false }) {
  const layer = document.getElementById('modal-layer');
  const id = `modal_${_modalSeq++}`;
  const closeSelf = () => {
    const idx = _modalStack.findIndex((m) => m.id === id);
    if (idx !== -1) {
      const [entry] = _modalStack.splice(idx, 1);
      entry.backdrop.remove();
      entry.onClose?.();
    }
  };

  const dialog = el('div', {
    className: `modal-dialog ${size === 'xl' ? 'is-xl' : size === 'wide' ? 'is-wide' : ''}`,
    role: 'dialog',
    'aria-modal': 'true',
  }, [
    el('div', { className: 'modal-head' }, [
      el('div', { className: 'modal-title' }, [
        el('span', { text: title || '' }),
        pausedBadge ? el('span', { className: 'riso-badge riso-badge-danger', text: '战斗已暂停' }) : null,
      ]),
      showClose
        ? el('button', {
            className: 'riso-btn riso-btn-sm',
            text: '关闭',
            onclick: closeSelf,
          })
        : null,
    ]),
    el('div', { className: 'modal-body thin-scroll' }, Array.isArray(body) ? body : [body]),
    footer ? el('div', { className: 'modal-foot' }, Array.isArray(footer) ? footer : [footer]) : null,
  ]);

  const backdrop = el('div', {
    className: 'modal-backdrop',
    onclick: (e) => {
      if (closeOnBackdrop && e.target === backdrop) closeSelf();
    },
  }, [dialog]);

  layer.appendChild(backdrop);
  _modalStack.push({ id, backdrop, dialog, onClose, closeSelf });
  return { id, close: closeSelf, dialog };
}

export function confirmDialog({ title, message, detailHtml, confirmText = '确认', cancelText = '取消', danger = false, focusCancel = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      handle.close();
      resolve(val);
    };
    const cancelBtn = el('button', {
      className: 'riso-btn',
      text: cancelText,
      onclick: () => finish(false),
    });
    const okBtn = el('button', {
      className: `riso-btn ${danger ? 'riso-btn-danger' : 'riso-btn-primary'}`,
      text: confirmText,
      onclick: () => finish(true),
    });
    const bodyNodes = [
      el('p', { style: { margin: '0', fontSize: '13.5px', lineHeight: '1.55' }, text: message }),
    ];
    if (detailHtml) {
      bodyNodes.push(el('div', { className: 'paper-panel', style: { padding: '8px 10px', fontSize: '12px' }, html: detailHtml }));
    }
    const handle = openModalDialog({
      title,
      body: bodyNodes,
      footer: [cancelBtn, okBtn],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
    setTimeout(() => (focusCancel ? cancelBtn : okBtn).focus(), 10);
  });
}

export function alertDialog({ title, message, detailHtml, buttonText = '知道了' }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      handle.close();
      resolve();
    };
    const btn = el('button', { className: 'riso-btn riso-btn-primary', text: buttonText, onclick: finish });
    const bodyNodes = [el('p', { style: { margin: 0, fontSize: '13.5px', lineHeight: '1.55' }, text: message })];
    if (detailHtml) {
      bodyNodes.push(el('div', { className: 'paper-panel', style: { padding: '8px 10px', fontSize: '12px' }, html: detailHtml }));
    }
    const handle = openModalDialog({
      title,
      body: bodyNodes,
      footer: [btn],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      },
    });
    setTimeout(() => btn.focus(), 10);
  });
}

/**
 * Shared Character Stats Modal (7 Domains + Dual-Axis Cooldown Formula)
 */
export function openStatsModal({ stats, breakdown, currentHp, maxHp, currentShield, interwaveBaseHp, pausedBadge = false, onClose }) {
  const s = stats || {};
  const armor = Number(s.armor) || 0;
  const mr = Number(s.magicResist) || 0;
  const physDr = armor >= 0 ? armor / (armor + 100) : armor / (100 - armor);
  const magDr = mr >= 0 ? mr / (mr + 100) : mr / (100 - mr);

  const cdPos = formatCooldownFormula(2.0, s.cdFlatReduce || 0, s.cdHastePct || 0, 1);
  const cdStasis = formatCooldownFormula(2.0, s.cdFlatReduce || 0, (s.cdHastePct || 0) + (s.skillRechargeHastePct || 0), 0.6);
  const cdNegDemo = formatCooldownFormula(2.0, 0, -0.5, 1);

  const quickSummary = el('div', { className: 'paper-panel', style: { padding: '10px 12px' } }, [
    el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '核心高频摘要' }),
    el('div', { className: 'stat-mini-grid mono' }, [
      statPair('生命', `${Math.round(currentHp ?? maxHp ?? s.maxHp ?? 0)} / ${Math.round(maxHp ?? s.maxHp ?? 0)}`),
      statPair('护盾 / 上限', `${Math.round(currentShield || 0)} / ${Math.round((s.maxHp || 100) * (s.shieldCapMult || 2))}`),
      statPair('物甲 (折算减伤)', `${Math.round(armor)} (${(physDr * 100).toFixed(1)}%)`),
      statPair('魔抗 (折算减伤)', `${Math.round(mr)} (${(magDr * 100).toFixed(1)}%)`),
      statPair('物理 / 法术强度', `${formatNum(s.attackPower, 1)} / ${formatNum(s.spellPower, 1)}`),
      statPair('暴击率 / 暴伤+', `${formatStat('critRatePct', s.critRatePct)} / ${formatStat('critDmgPct', s.critDmgPct)}`),
      statPair('攻击 / 自动充能', `${formatNum(s.attackCharge, 1)} / ${formatNum(s.autoCharge, 2)}/s`),
      statPair('移速 / 幸运', `${formatNum(s.moveSpeed, 1)} / ${formatNum(s.luck, 1)}`),
    ]),
    interwaveBaseHp != null && interwaveBaseHp > (maxHp ?? s.maxHp ?? 0)
      ? el('div', { className: 'muted', style: { marginTop: '6px', fontSize: '11.5px' }, text: `基准生命 ${Math.round(interwaveBaseHp)}（放回 +maxHp 装备即可无损恢复）` })
      : null,
  ]);

  const cdBox = el('div', { className: 'notice-banner is-indigo', style: { flexDirection: 'column', alignItems: 'flex-start', gap: '4px' } }, [
    el('div', { style: { fontWeight: '800' }, text: '双维冷却透明公式示例（基础 2.00s）' }),
    el('div', { className: 'mono', style: { fontSize: '11.5px' }, text: `当前全局：${cdPos.formula}` }),
    el('div', { className: 'mono', style: { fontSize: '11.5px' }, text: `静滞星匣槽：${cdStasis.formula}` }),
    el('div', { className: 'mono muted', style: { fontSize: '11px' }, text: `负向减速分支(-50%)：${cdNegDemo.formula}` }),
  ]);

  const domainNodes = STAT_DOMAINS.map((dom, idx) => {
    const body = el('div', { className: 'stat-domain-body', style: { display: idx < 2 ? 'grid' : 'none' } });
    for (const k of dom.keys) {
      const val = s[k] ?? 0;
      const srcList = breakdown?.[k];
      const row = el('div', { className: 'stat-row-item' }, [
        el('span', { className: 'secondary', text: statLabel(k) }),
        el('span', { className: 'mono', style: { fontWeight: '700' }, text: formatStat(k, val) }),
      ]);
      if (Array.isArray(srcList) && srcList.length) {
        bindTooltip(row, `<div class="tt-title">${escHtml(statLabel(k))} 分源明细</div>` +
          srcList.map((entry) => `<div class="tt-line mono">• ${escHtml(entry.source || entry.label)}：${entry.value >= 0 ? '+' : ''}${formatStat(k, entry.value)}</div>`).join(''));
      }
      body.appendChild(row);
    }
    const toggleBtn = el('button', {
      className: 'stat-domain-head',
      onclick: () => {
        const open = body.style.display !== 'none';
        body.style.display = open ? 'none' : 'grid';
      },
    }, [
      el('span', { text: `${idx + 1}. ${dom.name}` }),
      el('span', { className: 'muted mono', text: `${dom.keys.length} 项 ▾` }),
    ]);
    return el('div', { className: 'stat-domain-box' }, [toggleBtn, body]);
  });

  return openModalDialog({
    title: '角色属性面板（七大功能域）',
    body: [quickSummary, cdBox, ...domainNodes],
    size: 'wide',
    pausedBadge,
    onClose,
  });
}

function statPair(label, val) {
  return el('div', { className: 'stat-mini-row' }, [
    el('span', { className: 'secondary', text: label }),
    el('b', { text: val }),
  ]);
}

/**
 * Shared Battle Stats Modal (Wave vs Cumulative Breakdown)
 */
export function openBattleStatsModal({ run, combat, data, pausedBadge = false, onClose }) {
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
  const breakdown = run?.runTelemetry?.combatBreakdown || {};
  const weapons = breakdown.weapons || {};
  const skills = breakdown.skills || {};
  const elapsed = combat?.elapsedCombatSec ?? ((run?.runHeader?.elapsedCombatTicks || 0) / 60);

  const wEntries = Object.entries(weapons);
  const sEntries = Object.entries(skills);
  const totalDmg =
    wEntries.reduce((a, [, w]) => a + (w?.totalDamage || 0), 0) +
    sEntries.reduce((a, [, s]) => a + (s?.totalDamage || 0), 0);
  const dps = elapsed > 0 ? (totalDmg / elapsed).toFixed(1) : '—';

  wrap.appendChild(el('div', { className: 'stat-mini-grid paper-panel', style: { padding: '8px 12px' } }, [
    statPair('逻辑用时', formatClock(elapsed)),
    statPair('总有效伤害', formatNum(totalDmg)),
    statPair('平均 DPS', dps),
    statPair('有效击杀', `${run?.runTelemetry?.totalValidKills ?? combat?.waveKills ?? 0}`),
  ]));

  const dmgEntries = [
    ...wEntries.map(([id, w]) => ({ label: `武器 · ${lookupItemDef(data, id)?.name || id}`, dmg: w?.totalDamage || 0 })),
    ...sEntries.map(([id, s]) => ({ label: `技能 · ${lookupSkillDef(data, id)?.name || id}`, dmg: s?.totalDamage || 0 })),
  ].sort((a, b) => b.dmg - a.dmg);

  wrap.appendChild(el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
    el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '有效伤害来源占比（单段严格归属一次）' }),
    dmgEntries.length
      ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        dmgEntries.map((e) => {
          const pct = totalDmg > 0 ? (e.dmg / totalDmg) * 100 : 0;
          return el('div', {}, [
            el('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } }, [
              el('span', { text: e.label }),
              el('span', { className: 'mono', text: `${formatNum(e.dmg)} (${pct.toFixed(1)}%)` }),
            ]),
            el('div', { className: 'bar-track', style: { height: '7px' } }, [
              el('div', { className: 'bar-fill', style: { width: `${Math.max(2, pct)}%` } }),
            ]),
          ]);
        }))
      : el('div', { className: 'muted', text: '暂无有效伤害记录' }),
  ]));

  wrap.appendChild(el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
    el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '武器产电与点火诊断' }),
    wEntries.length
      ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        wEntries.map(([id, w]) => {
          const name = lookupItemDef(data, id)?.name || id;
          return el('div', { className: 'stat-row-item mono' }, [
            el('span', { text: name }),
            el('span', { text: `攻击 ${w.attacks || 0} · 充能 ${formatNum(w.energyGenerated || 0, 1)} · 点火 ${w.triggersFired || 0}` }),
          ]);
        }))
      : el('div', { className: 'muted', text: '暂无武器产电记录' }),
  ]));

  wrap.appendChild(el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
    el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '技能循环效率（原卡点火 vs 多重回响）' }),
    sEntries.length
      ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        sEntries.map(([id, sc]) => {
          const name = lookupSkillDef(data, id)?.name || id;
          return el('div', { className: 'stat-row-item mono' }, [
            el('span', { text: name }),
            el('span', { text: `点火 ${sc.casts || 0} 次 · 回响 ${sc.echoCasts || 0} 次` }),
          ]);
        }))
      : el('div', { className: 'muted', text: '暂无技能施放记录' }),
  ]));

  return openModalDialog({
    title: '📊 战斗统计',
    body: wrap,
    size: 'wide',
    pausedBadge,
    onClose,
  });
}

/**
 * Shared Read-Only Codex Overlay (for Interwave quick reference)
 */
export function openCodexOverlay({ data, metaProfile }) {
  let tab = 'gems';
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
  const activatedSyns = new Set(metaProfile?.codexSeen?.gemSynergiesActivated || []);

  const renderInner = () => {
    clear(wrap);
    wrap.appendChild(el('div', { className: 'tab-bar' }, [
      el('button', { className: `tab-btn ${tab === 'gems' ? 'is-active' : ''}`, text: '晶石配方谱', onclick: () => { tab = 'gems'; renderInner(); } }),
      el('button', { className: `tab-btn ${tab === 'skills' ? 'is-active' : ''}`, text: '流派秘典', onclick: () => { tab = 'skills'; renderInner(); } }),
      el('button', { className: `tab-btn ${tab === 'recipes' ? 'is-active' : ''}`, text: '装备合成配方', onclick: () => { tab = 'recipes'; renderInner(); } }),
    ]));

    if (tab === 'gems') {
      const syns = data?.gemSynergies || [];
      wrap.appendChild(el('div', { className: 'codex-grid' }, syns.map((syn) => {
        const revealed = activatedSyns.has(syn.id);
        return el('div', { className: `paper-card-sm codex-card ${revealed ? '' : 'is-locked'}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', fontWeight: '800' } }, [
            el('span', { text: `${syn.id} · ${revealed ? syn.name : '???'}` }),
            el('span', { className: `riso-badge ${revealed ? 'riso-badge-ok' : 'riso-badge-muted'}`, text: revealed ? '已点亮' : '未激活' }),
          ]),
          el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: formatSynergyRequirements(syn, revealed) }),
          el('div', { style: { fontSize: '12px' }, text: revealed ? (syn.description || '') : '在单局中凑齐对应宝石等级以永久解锁明文' }),
        ]);
      })));
    } else if (tab === 'skills') {
      const skills = data?.skills || [];
      wrap.appendChild(el('div', { className: 'codex-grid' }, skills.map((sk) =>
        el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('skill', sk.id, { size: 30, tier: sk.tier, school: sk.school }) }),
            el('div', {}, [
              el('div', { style: { fontWeight: '800' }, text: sk.name }),
              el('div', { style: { display: 'flex', gap: '4px' } }, [
                el('span', { className: `riso-badge tier-${sk.tier}`, text: tierName(sk.tier) }),
                el('span', { className: 'riso-badge', text: schoolName(sk.school) }),
              ]),
            ]),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: sk.description || '' }),
        ]))));
    } else {
      const recipes = data?.craftRecipes || [];
      wrap.appendChild(el('div', { className: 'codex-grid' }, recipes.map((rc) => {
        const base = lookupItemDef(data, rc.baseId);
        const prod = lookupItemDef(data, rc.resultId);
        const matsText = (rc.materials || []).map((m) => `${lookupItemDef(data, m.defId)?.name || m.defId}${m.isCatalyst ? '(催化保留)' : ''}`).join(' + ');
        return el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: `${base?.name || rc.baseId} + ${matsText} → ${prod?.name || rc.resultId}` }),
          el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: rc.description || '上下左右共边凑齐 · 过关后自动合成' }),
          prod?.description ? el('div', { style: { fontSize: '12px' }, text: prod.description }) : null,
        ]);
      })));
    }
  };

  renderInner();
  return openModalDialog({
    title: '📖 配方与图鉴（只读对照）',
    body: wrap,
    size: 'xl',
  });
}

/**
 * Shared Run Snapshot + Report Card Builder (Settlement & History)
 * Reads both settlement object and runHistory entry cleanly.
 */
export function buildRunReportElement({ report, data }) {
  if (!report) return el('div', { className: 'muted', text: '无战报数据' });
  const outcome = report.outcome || report.result || 'defeat';
  const isWin = outcome === 'victory';
  const snap = report.finalSnapshot || report;
  const heroId = report.primaryHeroId || snap.primaryHeroId || report.heroId;
  const heroDef = lookupHeroDef(data, heroId);
  const links = (report.soulLinkHeroIds || snap.soulLinkHeroIds || []).filter(Boolean);
  const dust = report.dustBreakdown || null;
  const tel = snap.telemetry || report.telemetry || {};

  const root = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });

  root.appendChild(el('div', { className: `settlement-hero-banner ${isWin ? 'is-victory' : 'is-defeat'}` }, [
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px' } }, [
      el('div', { className: 'hud-avatar', style: { width: '54px', height: '54px' }, html: safeIcon('hero', heroId, { size: 46 }) }),
      el('div', {}, [
        el('div', { className: 'serif', style: { fontSize: '22px', fontWeight: '900' }, text: isWin ? '通关胜利！' : (outcome === 'abandoned' ? '主动放弃结算' : '探索陨落') }),
        el('div', { style: { fontSize: '12.5px', fontWeight: '700' }, text: `${heroDef?.name || heroId || '未知'} · 难度 ${report.difficultyId || snap.difficultyId || 1} · ${(report.modeId || snap.modeId) === 'standard_15' ? '标准 15 关' : 'M2 10 关'}` }),
        links.length
          ? el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: `魂印：${links.map((id) => lookupHeroDef(data, id)?.name || id).join(' / ')}` })
          : null,
      ]),
    ]),
    el('div', { style: { textAlign: 'right' } }, [
      el('div', { className: 'mono', style: { fontSize: '13px', fontWeight: '800' }, text: `通过 ${report.clearedWaves ?? snap.clearedWaves ?? 0} / ${report.finalWave ?? snap.finalWave ?? 10} 关 · 逻辑用时 ${formatClock(report.elapsedCombatSec ?? snap.elapsedCombatSec)}` }),
      el('div', { className: 'muted mono', style: { fontSize: '11.5px' }, text: `击杀 ${tel.totalValidKills ?? 0} · 精英 ${tel.eliteKills ?? 0} · 首领 ${tel.bossKills ?? 0}` }),
      report.lethalSource
        ? el('div', { className: 'riso-badge riso-badge-danger', style: { marginTop: '4px' }, text: `致死来源：${report.lethalSource}` })
        : null,
    ]),
  ]));

  // 5-part Stardust Arithmetic Formula
  if (dust) {
    const blockedText = dust.isSandbox
      ? '沙盒/调试局不结算局外收益'
      : dust.antiFarmLocked
        ? '未达最低结算门槛（第 1 关未过且击杀 < 15）· 0 星尘'
        : null;
    root.appendChild(el('div', { className: 'dust-formula-box' }, [
      el('div', { style: { fontWeight: '900', color: '#312E81' }, text: '秘仪星尘五项核算明细' }),
      blockedText
        ? el('div', { className: 'text-danger', style: { fontWeight: '800' }, text: blockedText })
        : el('div', { className: 'dust-terms-row' }, [
            el('span', { className: 'dust-term', text: `① 推进 +${dust.waveScore ?? 0}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `② 讨伐 +${dust.combatScore ?? 0}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `③ 通关 +${dust.clearBonus ?? 0}` }),
            el('span', { text: '×' }),
            el('span', { className: 'dust-term', text: `④ 难度 ×${(dust.diffMult ?? 1).toFixed(1)}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `⑤ 首通 +${dust.firstClearBonus ?? 0}` }),
            el('span', { text: '=' }),
            el('span', { className: 'riso-badge riso-badge-dust mono', style: { fontSize: '14px' }, text: `+${dust.finalDust ?? report.astralDustEarned ?? 0} 星尘` }),
          ]),
    ]));
  }

  // New Unlocks (engine returns { heroes: [], poolItems: [], achievements: [], soulLinkSlots?, difficulties? })
  const unlockLabels = normalizeNewUnlocks(report.newUnlocks, data);
  if (unlockLabels.length) {
    root.appendChild(el('div', { className: 'notice-banner is-teal', style: { flexWrap: 'wrap' } }, [
      el('b', { text: '🎉 本局新解锁：' }),
      ...unlockLabels.map((lb) => el('span', { className: 'riso-badge riso-badge-ok', text: lb })),
    ]));
  }

  // Snapshot
  root.appendChild(buildSnapshotElement(snap, data));
  return root;
}

function normalizeNewUnlocks(nu, data) {
  if (!nu) return [];
  if (Array.isArray(nu)) {
    return nu.map((u) => (typeof u === 'string' ? u : (u.label || u.name || u.id)));
  }
  const out = [];
  for (const hId of nu.heroes || []) out.push(`代行者 · ${lookupHeroDef(data, hId)?.name || hId}`);
  for (const iId of nu.poolItems || []) out.push(`遗物入池 · ${lookupItemDef(data, iId)?.name || iId}`);
  for (const aId of nu.achievements || []) {
    const aDef = (data?.achievements || []).find((a) => a.id === aId);
    out.push(`成就 · ${aDef?.name || aId}`);
  }
  if (nu.newMaxDifficulty) out.push(`难度 ${nu.newMaxDifficulty}`);
  if (nu.newSoulLinkSlot) out.push(`魂印槽 ${nu.newSoulLinkSlot}`);
  return out;
}

export function buildSnapshotElement(snap, data) {
  const box = el('div', { className: 'paper-panel', style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' } });
  box.appendChild(el('div', { style: { fontWeight: '800' }, text: '最终构筑快照（只读）' }));

  const row = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start' } });
  const bpItems = (snap.items || []).filter((i) => i.location === 'backpack');
  if (Array.isArray(snap.unlockedCells) && snap.unlockedCells.length) {
    row.appendChild(el('div', {
      html: safeMiniGridSvg({
        cols: snap.backpackCols || 8,
        rows: snap.backpackRows || 6,
        unlockedCells: snap.unlockedCells,
        occupiedCells: expandItemsToOccupiedCells(bpItems, data),
      }, { cellSize: 20 }),
    }));
  }

  const gemList = snap.gemSockets || [];
  if (gemList.length) {
    row.appendChild(el('div', {}, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: '三槽宝石' }),
      el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        gemList.map((g, i) => {
          if (!g) return el('span', { className: 'riso-badge riso-badge-muted', text: `槽${i + 1} 空` });
          const gType = gemTypeFromDefId(g.defId || g.type);
          const lv = g.level || gemProgressInfo(g.totalExp || 1).level;
          return el('span', { className: 'riso-badge riso-badge-plum', text: `${DESIGN_TOKENS.gems[gType]?.name || gType} Lv.${lv}` });
        })),
    ]));
  }

  const skills = snap.ownedSkills || [];
  if (skills.length) {
    row.appendChild(el('div', { style: { flex: '1 1 220px' } }, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: `最终技能（${skills.length} 张）` }),
      el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
        skills.map((s) => {
          const skId = s.defId || s.skillId || s.id;
          const def = lookupSkillDef(data, skId);
          return el('span', { className: `riso-badge tier-${def?.tier || s.tier || 1}`, text: def?.name || s.name || skId });
        })),
    ]));
  }

  const relics = (snap.items || []).filter((i) => i.category === 'relic');
  if (relics.length) {
    row.appendChild(el('div', {}, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: `核心遗物（${relics.length}）` }),
      el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
        relics.map((r) => el('span', { className: 'riso-badge riso-badge-gold', text: lookupItemDef(data, r.defId)?.name || r.defId }))),
    ]));
  }

  box.appendChild(row);
  return box;
}

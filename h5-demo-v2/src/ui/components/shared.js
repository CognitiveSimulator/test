/**
 * Shared UI DOM helpers, Tooltip manager, Toast stack, Modal host,
 * Risograph SVG icon wrapper, formatters, and shared overlays
 * (Stats Modal, Battle Stats Modal, Read-Only Codex Overlay, Run Report Card).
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
        Object.assign(node.style, v);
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

export function safeMiniGridSvg(cells, opts = {}) {
  try {
    return renderMiniGridSvg(cells, opts);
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

export function rotatePointLocal(x, y, rot, unrotatedW, unrotatedH) {
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return { x, y };
  if (r === 1) return { x: unrotatedH - 1 - y, y: x };
  if (r === 2) return { x: unrotatedW - 1 - x, y: unrotatedH - 1 - y };
  return { x: y, y: unrotatedW - 1 - x };
}

export function getShapeDims(itemDef, rot = 0) {
  const shape = itemDef?.shape || [[0, 0]];
  let maxX = 0;
  let maxY = 0;
  for (const [cx, cy] of shape) {
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }
  const uw = maxX + 1;
  const uh = maxY + 1;
  const r = ((rot % 4) + 4) % 4;
  return r % 2 === 1 ? { w: uh, h: uw, uw, uh } : { w: uw, h: uh, uw, uh };
}

export function getPieceCells(itemDef, rot = 0) {
  const shape = itemDef?.shape || [[0, 0]];
  const { uw, uh } = getShapeDims(itemDef, 0);
  return shape.map(([cx, cy]) => {
    const p = rotatePointLocal(cx, cy, rot, uw, uh);
    return [p.x, p.y];
  });
}

export function getPieceStars(itemDef, rot = 0) {
  const stars = itemDef?.starOffsets || itemDef?.stars || [];
  const { uw, uh } = getShapeDims(itemDef, 0);
  return stars.map((s) => {
    const ox = s.dx ?? s.x ?? 0;
    const oy = s.dy ?? s.y ?? 0;
    const r = ((rot % 4) + 4) % 4;
    let dx = ox;
    let dy = oy;
    if (r === 1) { dx = -oy + (uh - 1); dy = ox; }
    else if (r === 2) { dx = -ox + (uw - 1); dy = -oy + (uh - 1); }
    else if (r === 3) { dx = oy; dy = -ox + (uw - 1); }
    return { ...s, rx: dx, ry: dy };
  });
}

export function starSymbol(group) {
  if (group === 1 || group === 'diamond' || group === '◆') return '◆';
  if (group === 2 || group === 'triangle' || group === '▲') return '▲';
  return '★';
}

export function isTouchDevice() {
  return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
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
  return data.gemMap?.[gemType] || data.gems?.find((g) => g.id === gemType || g.type === gemType) || null;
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
    lines.push(`<div class="tt-line">伤害 <b class="mono">${w.baseDamage ?? w.damage ?? 10}</b> · 间隔 <b class="mono">${(w.interval ?? w.baseInterval ?? 1).toFixed(2)}s</b> · 射程 <b class="mono">${w.range ?? 240}</b></div>`);
    if (w.chargePerHit != null) lines.push(`<div class="tt-line">单次命中充能：<b class="mono">+${w.chargePerHit}</b></div>`);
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
      if (srcList && Array.isArray(srcList) && srcList.length) {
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
  let scope = 'cumulative';
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });

  const renderInner = () => {
    clear(wrap);
    const statsBag = scope === 'wave'
      ? (combat?.waveStats || run?.waveStats || {})
      : (run?.stats || run?.battleStats || {});
    const dmgBySource = statsBag.damageBySource || statsBag.damageSources || {};
    const weaponCharge = statsBag.weaponCharge || statsBag.weapons || {};
    const skillCounts = statsBag.skillCasts || statsBag.skills || {};
    const elapsed = scope === 'wave'
      ? (combat?.waveElapsedSec || 0)
      : (run?.elapsedCombatSec || combat?.elapsedCombatSec || 0);

    const tabs = el('div', { className: 'tab-bar' }, [
      el('button', {
        className: `tab-btn ${scope === 'wave' ? 'is-active' : ''}`,
        text: '本关统计',
        onclick: () => { scope = 'wave'; renderInner(); },
      }),
      el('button', {
        className: `tab-btn ${scope === 'cumulative' ? 'is-active' : ''}`,
        text: '本局累计',
        onclick: () => { scope = 'cumulative'; renderInner(); },
      }),
      el('span', { className: 'riso-badge mono', style: { marginLeft: 'auto' }, text: `逻辑用时 ${formatClock(elapsed)}` }),
    ]);

    const entries = Object.entries(dmgBySource)
      .map(([k, v]) => ({ key: k, dmg: typeof v === 'number' ? v : (v?.damage || v?.total || 0), label: (typeof v === 'object' && v?.name) || resolveSourceLabel(k, data) }))
      .sort((a, b) => b.dmg - a.dmg);
    const totalDmg = entries.reduce((acc, e) => acc + e.dmg, 0);
    const dps = elapsed > 0 ? (totalDmg / elapsed).toFixed(1) : '—';

    const kpiRow = el('div', { className: 'stat-mini-grid paper-panel', style: { padding: '8px 12px' } }, [
      statPair('总有效伤害', formatNum(totalDmg)),
      statPair('平均 DPS', dps),
      statPair('后台自动充能', formatNum(statsBag.autoChargeTotal || 0, 1)),
      statPair('连锁回充总量', formatNum(statsBag.chainChargeTotal || 0, 1)),
    ]);

    const dmgList = el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
      el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '有效伤害来源占比（单段严格归属一次）' }),
      entries.length
        ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          entries.map((e) => {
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
    ]);

    const wEntries = Object.entries(weaponCharge);
    const wBox = el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
      el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '武器产电与点火诊断' }),
      wEntries.length
        ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          wEntries.map(([id, w]) => {
            const name = w.name || lookupItemDef(data, w.defId || id)?.name || id;
            return el('div', { className: 'stat-row-item mono' }, [
              el('span', { text: name }),
              el('span', { text: `攻击 ${w.attacks || 0} · 充能 ${formatNum(w.charge || 0, 1)} · 点火 ${w.triggersFired || 0}` }),
            ]);
          }))
        : el('div', { className: 'muted', text: '暂无武器产电记录' }),
    ]);

    const sEntries = Object.entries(skillCounts);
    const sBox = el('div', { className: 'paper-card-sm', style: { padding: '10px' } }, [
      el('div', { style: { fontWeight: '800', marginBottom: '6px' }, text: '技能循环效率（原卡点火 vs 多重回响）' }),
      sEntries.length
        ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          sEntries.map(([id, sc]) => {
            const name = sc.name || lookupSkillDef(data, sc.skillId || id)?.name || id;
            const casts = typeof sc === 'number' ? sc : (sc.casts || 0);
            const echoes = typeof sc === 'object' ? (sc.echoCasts || 0) : 0;
            return el('div', { className: 'stat-row-item mono' }, [
              el('span', { text: name }),
              el('span', { text: `点火 ${casts} 次 · 回响 ${echoes} 次` }),
            ]);
          }))
        : el('div', { className: 'muted', text: '暂无技能施放记录' }),
    ]);

    wrap.append(tabs, kpiRow, dmgList, wBox, sBox);
  };

  renderInner();
  return openModalDialog({
    title: '📊 战斗统计',
    body: wrap,
    size: 'wide',
    pausedBadge,
    onClose,
  });
}

function resolveSourceLabel(key, data) {
  const sDef = lookupSkillDef(data, key);
  if (sDef) return `技能 · ${sDef.name}`;
  const iDef = lookupItemDef(data, key);
  if (iDef) return `武器 · ${iDef.name}`;
  return key;
}

/**
 * Shared Read-Only Codex Overlay (for Interwave quick reference)
 */
export function openCodexOverlay({ data, metaProfile }) {
  let tab = 'gems';
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
  const activatedSyns = new Set(metaProfile?.codex?.gemSynergies || metaProfile?.codex?.activatedSynergies || []);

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
        const reqText = revealed
          ? (syn.requirements || []).map((r) => `${DESIGN_TOKENS.gems[r.type]?.name || r.type}≥${r.minLevel || r.level}`).join(' + ')
          : maskedSynergyHint(syn);
        return el('div', { className: `paper-card-sm codex-card ${revealed ? '' : 'is-locked'}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', fontWeight: '800' } }, [
            el('span', { text: `${syn.id} · ${revealed ? syn.name : '???'}` }),
            el('span', { className: `riso-badge ${revealed ? 'riso-badge-ok' : 'riso-badge-muted'}`, text: revealed ? '已点亮' : '未激活' }),
          ]),
          el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: reqText }),
          el('div', { style: { fontSize: '12px' }, text: revealed ? (syn.description || syn.effectDesc || '') : '在单局中凑齐对应宝石等级以永久解锁明文' }),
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
        const base = lookupItemDef(data, rc.baseId || rc.baseItemId);
        const mat = lookupItemDef(data, rc.materialId || rc.catalystId);
        const prod = lookupItemDef(data, rc.resultId || rc.productId);
        return el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: `${base?.name || rc.baseId} + ${mat?.name || rc.materialId} → ${prod?.name || rc.resultId}` }),
          el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: rc.retainCatalyst ? '催化剂保留不消耗 · 过关后合成' : '上下左右共边凑齐 · 过关后自动合成' }),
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

export function maskedSynergyHint(syn) {
  const reqs = syn.requirements || [];
  if (!reqs.length) return '未知宝石组合';
  const first = reqs[0];
  const gName = DESIGN_TOKENS.gems[first.type]?.name || first.type;
  const lv = first.minLevel || first.level || 2;
  if (reqs.length === 1) return `${gName} ≥ ${lv}`;
  return `${gName} ≥ ${lv} ＋ [某种宝石] ≥ ${reqs[1].minLevel || reqs[1].level || 2}`;
}

/**
 * Shared Run Snapshot + Report Card Builder (Settlement & History)
 */
export function buildRunReportElement({ report, data }) {
  if (!report) return el('div', { className: 'muted', text: '无战报数据' });
  const isWin = report.result === 'victory' || report.outcome === 'victory';
  const heroDef = lookupHeroDef(data, report.heroId);
  const links = (report.soulLinkIds || report.soulLinks || []).filter(Boolean);
  const dust = report.dustBreakdown || report.stardust || null;

  const root = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });

  root.appendChild(el('div', { className: `settlement-hero-banner ${isWin ? 'is-victory' : 'is-defeat'}` }, [
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px' } }, [
      el('div', { className: 'hud-avatar', style: { width: '54px', height: '54px' }, html: safeIcon('hero', report.heroId, { size: 46 }) }),
      el('div', {}, [
        el('div', { className: 'serif', style: { fontSize: '22px', fontWeight: '900' }, text: isWin ? '通关胜利！' : (report.result === 'abandoned' ? '主动放弃结算' : '探索陨落') }),
        el('div', { style: { fontSize: '12.5px', fontWeight: '700' }, text: `${heroDef?.name || report.heroId || '未知'} · 难度 ${report.difficultyId || report.difficulty || 1} · ${report.modeId === 'standard_15' ? '标准 15 关' : 'M2 10 关'}` }),
        links.length
          ? el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: `魂印：${links.map((id) => lookupHeroDef(data, id)?.name || id).join(' / ')}` })
          : null,
      ]),
    ]),
    el('div', { style: { textAlign: 'right' } }, [
      el('div', { className: 'mono', style: { fontSize: '13px', fontWeight: '800' }, text: `通过 ${report.clearedWaves ?? 0} 关 · 逻辑用时 ${formatClock(report.elapsedCombatSec)}` }),
      el('div', { className: 'muted mono', style: { fontSize: '11.5px' }, text: `击杀 ${report.validKills ?? 0} · 精英 ${report.eliteKills ?? 0} · 首领 ${report.bossKills ?? 0}` }),
      report.lethalSource
        ? el('div', { className: 'riso-badge riso-badge-danger', style: { marginTop: '4px' }, text: `致死来源：${report.lethalSource}` })
        : (report.result === 'abandoned'
          ? el('div', { className: 'riso-badge riso-badge-muted', style: { marginTop: '4px' }, text: '主动放弃结算' })
          : null),
    ]),
  ]));

  // 5-part Stardust Arithmetic Formula
  if (dust) {
    const blockedText = dust.blockedReason || (dust.isSandbox ? '沙盒/调试局不结算局外收益' : (dust.antiFarmZero ? '未达最低结算门槛（第 1 关未过且击杀 < 15）· 0 星尘' : null));
    root.appendChild(el('div', { className: 'dust-formula-box' }, [
      el('div', { style: { fontWeight: '900', color: '#312E81' }, text: '秘仪星尘五项核算明细' }),
      blockedText
        ? el('div', { className: 'text-danger', style: { fontWeight: '800' }, text: blockedText })
        : el('div', { className: 'dust-terms-row' }, [
            el('span', { className: 'dust-term', text: `① 推进 +${dust.wavePts ?? 0}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `② 讨伐 +${dust.killPts ?? 0}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `③ 通关 +${dust.victoryBonus ?? 0}` }),
            el('span', { text: '×' }),
            el('span', { className: 'dust-term', text: `④ 难度 ×${(dust.diffMult ?? 1).toFixed(1)}` }),
            el('span', { text: '+' }),
            el('span', { className: 'dust-term', text: `⑤ 首通 +${dust.firstClearBonus ?? 0}` }),
            el('span', { text: '=' }),
            el('span', { className: 'riso-badge riso-badge-dust mono', style: { fontSize: '14px' }, text: `+${dust.totalDust ?? 0} 星尘` }),
          ]),
    ]));
  }

  // New Unlocks
  const unlocks = report.newUnlocks || [];
  if (unlocks.length) {
    root.appendChild(el('div', { className: 'notice-banner is-teal', style: { flexWrap: 'wrap' } }, [
      el('b', { text: '🎉 本局新解锁：' }),
      ...unlocks.map((u) => el('span', { className: 'riso-badge riso-badge-ok', text: typeof u === 'string' ? u : (u.label || u.name || u.id) })),
    ]));
  }

  // Snapshot (read-only backpack, gems, queue)
  if (report.snapshot) {
    root.appendChild(buildSnapshotElement(report.snapshot, data));
  }

  return root;
}

export function buildSnapshotElement(snap, data) {
  const box = el('div', { className: 'paper-panel', style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' } });
  box.appendChild(el('div', { style: { fontWeight: '800' }, text: '最终构筑快照（只读）' }));

  const row = el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start' } });
  if (Array.isArray(snap.backpackCells) && snap.backpackCells.length) {
    row.appendChild(el('div', { html: safeMiniGridSvg(snap.backpackCells, { cols: snap.cols || 8, rows: snap.rows || 6, cellSize: 20 }) }));
  }

  const gemList = snap.gemSockets || snap.gems || [];
  if (gemList.length) {
    row.appendChild(el('div', {}, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: '三槽宝石' }),
      el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        gemList.map((g, i) => {
          if (!g) return el('span', { className: 'riso-badge riso-badge-muted', text: `槽${i + 1} 空` });
          const gType = g.type || g.gemType || g.defId?.replace(/^gem_/, '');
          const lv = g.level || gemProgressInfo(g.totalExp || 1).level;
          return el('span', { className: 'riso-badge riso-badge-plum', text: `${DESIGN_TOKENS.gems[gType]?.name || gType} Lv.${lv}` });
        })),
    ]));
  }

  const skills = snap.ownedSkills || snap.skills || [];
  if (skills.length) {
    row.appendChild(el('div', { style: { flex: '1 1 220px' } }, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: `最终技能（${skills.length} 张）` }),
      el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
        skills.map((s) => {
          const skId = typeof s === 'string' ? s : (s.skillId || s.defId || s.id);
          const def = lookupSkillDef(data, skId);
          return el('span', { className: `riso-badge tier-${def?.tier || 1}`, text: def?.name || skId });
        })),
    ]));
  }

  const relics = snap.relics || [];
  if (relics.length) {
    row.appendChild(el('div', {}, [
      el('div', { className: 'muted', style: { fontSize: '11px', marginBottom: '4px' }, text: `核心遗物（${relics.length}）` }),
      el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
        relics.map((r) => {
          const rid = typeof r === 'string' ? r : (r.defId || r.id);
          return el('span', { className: 'riso-badge riso-badge-gold', text: lookupItemDef(data, rid)?.name || rid });
        })),
    ]));
  }

  box.appendChild(row);
  return box;
}

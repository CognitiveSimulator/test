// Reusable HTML-string components: cards, item badges, bars, tooltips.
import { ctx } from './context.js';
import {
  esc, icon, normCard, cardKeywords, TYPE_META, RARITY_LABEL, CARD_RARITY_LABEL, ARCH_LABEL,
  itemDef, cardDef, itemMathLines, tagMeta, cardKillGrowthText,
} from './util.js';

export function tagPillsHTML(tags, max = 3) {
  if (!Array.isArray(tags) || !tags.length) return '';
  return `<div class="tag-pills">${tags.slice(0, max).map((t) => {
    const m = tagMeta(t);
    return `<span class="tag-pill" style="--tag-c:${esc(m.color)}"><i>${m.icon}</i>${esc(m.label)}</span>`;
  }).join('')}</div>`;
}

export function synergyMatchHTML(matches) {
  if (!Array.isArray(matches) || !matches.length) return '';
  const list = matches.slice(0, 3).map((n) => `【${esc(n)}】`).join('');
  return `<div class="syn-match">✦ 联动：与${list}协同</div>`;
}

/** Render a card face. mode: 'hand' | 'full' | 'mini' | 'row' */
export function cardHTML(n, o = {}) {
  if (!n) return '';
  const mode = o.mode || 'full';
  const s = n.spec;
  const tm = TYPE_META[s.cardType] || TYPE_META.skill;
  const name = String(s.name || n.cardId).replace(/\+$/, '');
  const cost = o.cost ?? n.cost ?? s.energyCost;
  const kws = cardKeywords(s);
  const attrs = [
    n.uid != null ? `data-uid="${esc(n.uid)}"` : '',
    `data-card-id="${esc(n.cardId)}"`,
    o.act ? `data-act="${esc(o.act)}"` : '',
    ...(o.attrs ? Object.entries(o.attrs).map(([k, v]) => `data-${k}="${esc(v)}"`) : []),
    o.tip ? `data-tip-card="${esc(n.cardId)}|${n.upgraded ? 1 : 0}"` : '',
  ].filter(Boolean).join(' ');
  const cls = [
    'card', `m-${mode}`, tm.cls, `cr-${s.rarity || 'common'}`, `ca-${s.archetype || 'basic'}`,
    n.upgraded ? 'is-up' : '', s.manual ? 'is-manual' : '',
    n.readyState === 'manual_ready' ? 'is-manual-ready' : '',
    n.readyState === 'waiting_target' ? 'is-waiting-target' : '',
    o.selected ? 'selected' : '', o.disabled ? 'disabled' : '', o.cls || '',
  ].filter(Boolean).join(' ');
  const kwClass = (k) => (k === '消耗' ? 'exhaust' : k === '蓄势' ? 'manual' : 'innate');
  const readyBadge = mode === 'hand'
    ? `<div class="ready-pill" data-ready-pill>${n.readyState === 'manual_ready' ? 'Shift / 右键' : n.readyState === 'waiting_target' ? '待敌' : ''}</div>`
    : '';
  const charge = mode === 'hand'
    ? `<div class="card-charge"><div class="charge-fill" style="width:${Math.round((n.ratio || 0) * 100)}%"></div><span class="charge-txt">${n.readyState === 'manual_ready' ? '蓄势待发' : n.readyState === 'waiting_target' ? '待敌' : `${Math.floor(n.energy || 0)} / ${cost}`}</span></div>`
    : '';
  const dynChip = mode === 'hand'
    ? `<div class="dyn-chip ${o.dynPreview ? '' : 'hidden'}" data-dyn-chip>${esc(o.dynPreview || '')}</div>`
    : '';
  const runForKg = o.run ?? ctx.ctl?.getState?.()?.run ?? null;
  const skgTxt = s.skillKillGrowth ? cardKillGrowthText(s, n.uid, runForKg, mode === 'hand') : null;
  const skgHtml = mode === 'hand'
    ? (s.skillKillGrowth ? `<div class="skg-chip" data-skg-chip>${esc(skgTxt || '')}</div>` : '')
    : (skgTxt ? `<div class="skg-chip full">${esc(skgTxt)}</div>` : '');
  const meta = mode === 'mini' || mode === 'row'
    ? ''
    : `<div class="card-meta">${esc(CARD_RARITY_LABEL[s.rarity] || '')}${s.archetype && s.archetype !== 'basic' ? ' · ' + esc(ARCH_LABEL[s.archetype] || s.archetype) : ''}</div>`;
  const tagsHtml = (mode === 'full') && Array.isArray(s.tags) && s.tags.length ? tagPillsHTML(s.tags, 3) : '';
  const matchHtml = o.synergyMatches && o.synergyMatches.length ? synergyMatchHTML(o.synergyMatches) : '';
  const recoverHtml = o.recoverBadge ? `<div class="recover-badge ${o.recoverBadge.permanent ? 'perm' : ''}">${esc(o.recoverBadge.text)}</div>` : '';
  if (mode === 'row') {
    return `<div class="${cls}" ${attrs}><span class="card-cost">${cost}</span><span class="card-title">${esc(name)}${n.upgraded ? '<span class="plus">+</span>' : ''}</span><span class="card-type">${tm.label}</span></div>`;
  }
  return `<div class="${cls}" ${attrs}>
    ${readyBadge}
    <div class="card-cost" title="能量消耗">${cost}</div>
    <div class="card-type">${tm.label}</div>
    <div class="card-title">${esc(name)}${n.upgraded ? '<span class="plus">+</span>' : ''}</div>
    <div class="card-art">${icon('card', n.cardId, { size: mode === 'hand' ? 34 : 52 })}</div>
    ${meta}
    ${tagsHtml}
    <div class="card-desc">${esc(s.description || '')}</div>
    ${dynChip}
    ${skgHtml}
    <div class="card-kw">${kws.map((k) => `<span class="kw kw-${kwClass(k)}">${k}</span>`).join('')}</div>
    ${matchHtml}
    ${recoverHtml}
    ${charge}
  </div>`;
}

export function cardByIdHTML(cardId, upgraded, o = {}) {
  const n = normCard({ cardId, upgraded });
  return cardHTML(n, o);
}

/** Compact item badge for the RoR bar. */
export function itemBadgeHTML(def, id, stacks, o = {}) {
  const rar = def?.rarity || 'white';
  return `<div class="item-badge rar-${rar} ${o.cls || ''}" data-item-id="${esc(id)}" data-tip-item="${esc(id)}|${stacks}">
    <span class="item-ico">${icon('item', id, { size: o.size || 26 })}</span><span class="stack-badge">×${stacks}</span></div>`;
}

/** Rich item card used in multishop / loot / codex. */
export function itemCardHTML(id, o = {}) {
  const def = itemDef(id) || { id, name: id, rarity: 'white', summary: '', stackDesc: '' };
  const owned = o.owned || 0;
  const rar = def.rarity || 'white';
  const act = o.act ? `data-act="${esc(o.act)}"` : '';
  const attrs = o.attrs ? Object.entries(o.attrs).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : '';
  const price = o.price != null ? `<div class="price-tag">🪙 ${o.price}</div>` : '';
  const stackLine = o.showOwned === false ? '' : owned > 0
    ? `<div class="owned-line has">当前持有 <b>×${owned}</b> → <b class="next">×${owned + 1}</b></div>`
    : `<div class="owned-line">尚未持有 · 首次获得 <b class="next">×1</b></div>`;
  const math = owned > 0 && o.showOwned !== false ? itemMathLines(def, owned + 1) : itemMathLines(def, 1);
  const tagsHtml = Array.isArray(def.tags) && def.tags.length ? tagPillsHTML(def.tags, 3) : '';
  return `<div class="item-card rar-${rar} ${o.cls || ''} ${o.disabled ? 'disabled' : ''}" ${act} ${attrs}>
    <div class="item-card-head"><span class="item-card-ico">${icon('item', id, { size: 46 })}</span>
      <div><div class="item-card-name">${esc(def.name)}</div><div class="item-card-rar">${RARITY_LABEL[rar] || rar}${def.stacking ? ' · ' + ({ linear: '线性叠加', hyperbolic: '双曲叠加', diminishing: '递减叠加' }[def.stacking] || '') : ''}</div></div>${price}</div>
    ${tagsHtml}
    <div class="item-card-sum">${esc(def.summary || '')}</div>
    ${def.stackDesc ? `<div class="item-card-stack">叠层：${esc(def.stackDesc)}</div>` : ''}
    ${math.length ? `<div class="item-card-math">${math.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
    ${stackLine}
  </div>`;
}

export function barHTML(pct, cls = '', inner = '') {
  return `<div class="bar ${cls}"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, pct))}%"></div>${inner}</div>`;
}

export function btn(label, act, o = {}) {
  const attrs = o.attrs ? Object.entries(o.attrs).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : '';
  return `<button type="button" class="btn ${o.cls || ''}" data-act="${esc(act)}" ${attrs} ${o.disabled ? 'disabled' : ''}>${label}</button>`;
}

// ---------- global tooltip ----------
let tipEl = null;
function ensureTip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.id = 'tooltip';
    tipEl.className = 'tooltip hidden';
    document.body.appendChild(tipEl);
  }
  return tipEl;
}

function tipItemHTML(id, stacks) {
  const def = itemDef(id);
  if (!def) return `<b>${esc(id)}</b>`;
  const lines = itemMathLines(def, stacks);
  const tagsHtml = Array.isArray(def.tags) && def.tags.length ? tagPillsHTML(def.tags, 3) : '';
  return `<div class="tip-head rar-${def.rarity}"><span class="tip-ico">${icon('item', id, { size: 34 })}</span><div><div class="tip-name">${esc(def.name)} <span class="tip-stack">×${stacks}</span></div><div class="tip-rar">${RARITY_LABEL[def.rarity] || ''}</div></div></div>
    ${tagsHtml}
    <div class="tip-sum">${esc(def.summary || '')}</div>
    ${def.stackDesc ? `<div class="tip-stackdesc">每层：${esc(def.stackDesc)}</div>` : ''}
    ${lines.length ? `<div class="tip-math"><div class="tip-math-h">当前叠层数值（×${stacks}）</div>${lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}`;
}

export function installTooltips() {
  const el = ensureTip();
  let current = null;
  let lastTouchMs = 0;
  const hide = () => { el.classList.add('hidden'); current = null; };
  const fillFor = (t) => {
    if (t.dataset.tipItem) {
      const [id, st] = t.dataset.tipItem.split('|');
      el.innerHTML = tipItemHTML(id, Number(st) || 1);
    } else if (t.dataset.tipCard) {
      const [id, up] = t.dataset.tipCard.split('|');
      const n = normCard({ cardId: id, upgraded: up === '1' });
      el.innerHTML = `<div class="tip-card">${cardHTML(n, { mode: 'full' })}</div>`;
    } else {
      el.innerHTML = t.dataset.tipHtml;
    }
  };
  const place = (x, y) => {
    const r = el.getBoundingClientRect();
    let left = x + 16;
    let top = y + 18;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 16;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    el.style.left = `${Math.max(6, Math.min(window.innerWidth - r.width - 6, left))}px`;
    el.style.top = `${Math.max(6, Math.min(window.innerHeight - r.height - 6, top))}px`;
  };
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    lastTouchMs = performance.now();
    const t = e.target.closest?.('[data-tip-item],[data-tip-card],[data-tip-html]');
    // Only tap-toggle tooltips on non-actionable info badges/chips so buttons & cards never get obstructed
    const isActionable = t && (t.hasAttribute('data-act') || t.closest?.('[data-act]:not([data-act=""])'));
    if (!t || isActionable) {
      if (current) hide();
      return;
    }
    if (current === t) { hide(); return; }
    current = t;
    fillFor(t);
    el.classList.remove('hidden');
    place(e.clientX, e.clientY);
  }, { passive: true });
  document.addEventListener('mouseover', (e) => {
    if (performance.now() - lastTouchMs < 600) return;
    const t = e.target.closest?.('[data-tip-item],[data-tip-card],[data-tip-html]');
    if (!t) { if (current) hide(); return; }
    if (t === current) return;
    current = t;
    fillFor(t);
    el.classList.remove('hidden');
    place(e.clientX, e.clientY);
  });
  document.addEventListener('mousemove', (e) => {
    if (!current || performance.now() - lastTouchMs < 600) return;
    if (!document.body.contains(current)) { hide(); return; }
    place(e.clientX, e.clientY);
  });
  document.addEventListener('mouseleave', hide);
  document.addEventListener('click', () => { if (current && !document.body.contains(current)) hide(); });
  window.addEventListener('blur', hide);
  return { hide };
}

export { cardDef };

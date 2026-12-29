// Modal layer: codex, run history, pile/deck inspector, deck picker, multishop, card shrine, pause, confirm.
import { ctx, on, sfx, setModal, closeModal, patchModal, confirmDialog } from './context.js';
import { cardHTML, itemCardHTML, itemBadgeHTML, btn, tagPillsHTML } from './components.js';
import {
  esc, icon, normCard, groupCounts, TYPE_META, KIND_LABEL, ARCH_LABEL, heroDef, weaponDef, cardDef, itemDef,
  fmtTime, fmtDate, sortedItems, computeSynergyMatches,
} from './util.js';
import { resolveCardSpec, MIN_DECK_SIZE_FOR_REMOVE, CAMPFIRE_REST_RATIO } from '../core/contracts.js';

const MODAL_TITLES = { codex: '星界图鉴', history: '远征记录' };

function shell(title, body, o = {}) {
  const close = o.noClose ? '' : `<button class="modal-x" data-act="modal-close" aria-label="关闭">✕</button>`;
  return `<div class="modal-backdrop ${o.cls || ''}" data-act="${o.backdropAct || ''}">
    <div class="modal ${o.size || 'md'}" role="dialog" aria-modal="true" data-stop="1">
      <div class="modal-head"><h2>${title}</h2>${close}</div>
      <div class="modal-body modal-scroll">${body}</div>
      ${o.foot ? `<div class="modal-foot">${o.foot}</div>` : ''}
    </div></div>`;
}

// ---------------- Codex ----------------
function codexHTML(m) {
  const d = ctx.data;
  const tabs = [['cards', '卡牌'], ['items', '道具'], ['heroes', '英雄']];
  const head = `<div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${m.tab === k ? 'on' : ''}" data-act="codex-tab" data-tab="${k}">${l}</button>`).join('')}</div>`;
  let body = '';
  if (m.tab === 'cards') {
    const types = [['all', '全部'], ['attack', '攻击'], ['skill', '技能'], ['power', '能力'], ['status', '状态']];
    const list = (d.cards || []).filter((c) => m.filter === 'all' || c.cardType === m.filter);
    body = `<div class="filter-row">${types.map(([k, l]) => `<button class="chip ${m.filter === k ? 'on' : ''}" data-act="codex-filter" data-filter="${k}">${l}</button>`).join('')}
      <label class="switch"><input type="checkbox" data-act="codex-up" ${m.up ? 'checked' : ''}/> 显示 + 升级版</label>
      <span class="muted">${list.length} 张</span></div>
      <div class="card-grid">${list.map((c) => cardHTML(normCard({ cardId: c.id, upgraded: m.up && !!c.upgrade }), { mode: 'full' })).join('')}</div>`;
  } else if (m.tab === 'items') {
    const rs = [['all', '全部'], ['white', '白装'], ['green', '绿装'], ['red', '红装']];
    const list = (d.items || []).filter((i) => m.filter === 'all' || i.rarity === m.filter);
    body = `<div class="filter-row">${rs.map(([k, l]) => `<button class="chip rar-chip-${k} ${m.filter === k ? 'on' : ''}" data-act="codex-filter" data-filter="${k}">${l}</button>`).join('')}<span class="muted">${list.length} 件 · 可无限叠层</span></div>
      <div class="item-grid">${list.map((i) => itemCardHTML(i.id, { showOwned: false })).join('')}</div>`;
  } else {
    body = `<div class="hero-codex">${(d.heroes || []).map((h) => heroSummaryHTML(h, { codex: true })).join('')}</div>`;
  }
  return shell(MODAL_TITLES.codex, head + body, { size: 'xl' });
}

export function heroSummaryHTML(h, o = {}) {
  const w = weaponDef(h.weaponId);
  const deck = groupCounts(h.starterDeck || []);
  return `<div class="hero-sum">
    <div class="hero-sum-head">${icon('hero', h.id, { size: 56 })}<div><div class="hero-sum-name">${esc(h.name)}</div><div class="hero-sum-title">${esc(h.title || '')} · ${esc(ARCH_LABEL[h.archetype] || h.archetype || '')}</div></div></div>
    <div class="hero-weapon">${icon('weapon', h.weaponId, { size: 22 })}<b>${esc(w?.name || h.weaponId)}</b>
      <span class="muted">${esc(KIND_LABEL[w?.kind] || '')}${w?.intervalSec ? ' · ' + w.intervalSec + 's/次' : ''}${w?.rangePx ? ' · 射程 ' + w.rangePx : ''}</span></div>
    <div class="hero-talent"><b>天赋 · ${esc(h.talent?.name || '')}</b><div>${esc(h.talent?.summary || '')}</div></div>
    <div class="starter-chips">${deck.map(([id, n]) => {
      const c = normCard({ cardId: id });
      return `<span class="chip-card ${TYPE_META[c.spec.cardType]?.cls || ''} ${c.spec.manual ? 'is-manual' : ''}" data-tip-card="${esc(id)}|0"><i>${c.spec.energyCost}</i>${esc(c.spec.name)}${c.spec.manual ? '<b class="kw-dot" title="蓄势">蓄</b>' : ''}${n > 1 ? `<em>×${n}</em>` : ''}</span>`;
    }).join('')}</div>
    ${tagPillsHTML([...new Set((h.starterDeck || []).flatMap((id) => cardDef(id)?.tags || []))], 4)}</div>`;
}

// ---------------- History ----------------
function historyHTML() {
  const meta = ctx.ctl.getState().meta || {};
  const list = meta.history || meta.runHistory || meta.runs || [];
  let body;
  if (!list.length) body = `<div class="empty">尚无远征记录。开始你的第一局吧！</div>`;
  else {
    body = `<div class="history-list">${list.slice().reverse().map((r) => {
      const win = r.victory ?? (r.result === 'victory' || r.result === 'win');
      const h = heroDef(r.heroId);
      return `<div class="history-row ${win ? 'win' : 'lose'}">
        <span class="hist-res">${win ? '凯旋' : '陨落'}</span>
        <span class="hist-hero">${icon('hero', r.heroId, { size: 28 })}${esc(h?.name || r.heroId || '')}</span>
        <span>第 ${esc(r.stage ?? r.stageReached ?? '-')} 关</span><span>难度 ${esc(r.difficulty ?? '-')}</span>
        <span>用时 ${fmtTime(r.timeSec ?? r.elapsedCombatSec ?? 0)}</span><span>击杀 ${esc(r.kills ?? '-')}</span>
        <span class="muted">${esc(fmtDate(r.at ?? r.endedAt ?? r.time))}</span></div>`;
    }).join('')}</div>`;
  }
  return shell(MODAL_TITLES.history, body, { size: 'lg' });
}

// ---------------- Piles & deck ----------------
const PILE_TITLES = { draw: '抽牌堆', discard: '弃牌堆', exhaust: '消耗堆', deck: '完整牌组', powers: '生效中的能力' };
function pileCards(key) {
  const s = ctx.ctl.getState();
  const ds = s.combat?.deckState || {};
  const src = { draw: ds.drawPile, discard: ds.discardPile, exhaust: ds.exhaustPile, powers: ds.activePowers, deck: s.run?.deck }[key] || [];
  return Array.isArray(src) ? src.map((c) => normCard(c)).filter(Boolean) : [];
}
function pileHTML(m) {
  const cards = pileCards(m.pile);
  let body;
  if (!cards.length) body = `<div class="empty">这里空空如也。</div>`;
  else if (m.pile === 'exhaust') {
    const sorted = cards.slice().sort((a, b) => {
      const ar = a.raw?.recoverRemaining; const br = b.raw?.recoverRemaining;
      const aNum = typeof ar === 'number' && isFinite(ar);
      const bNum = typeof br === 'number' && isFinite(br);
      if (aNum && bNum) return ar - br;
      if (aNum) return -1;
      if (bNum) return 1;
      return String(a.cardId).localeCompare(String(b.cardId));
    });
    body = `<div class="card-grid">${sorted.map((c) => {
      const rem = c.raw?.recoverRemaining;
      const tot = c.raw?.recoverTotal;
      const badge = (typeof rem === 'number' && isFinite(rem) && tot != null)
        ? { text: `🔥 恢复中 ${Math.max(0.1, rem).toFixed(1)}s`, permanent: false }
        : { text: '本关销毁', permanent: true };
      return `<div class="card-stackwrap">${cardHTML(c, { mode: 'full', recoverBadge: badge })}</div>`;
    }).join('')}</div>`;
  } else {
    const grouped = new Map();
    for (const c of cards) {
      const k = c.cardId + (c.upgraded ? '+' : '');
      const g = grouped.get(k) || { c, n: 0 };
      g.n++; grouped.set(k, g);
    }
    const arr = [...grouped.values()].sort((a, b) => (a.c.spec.cardType > b.c.spec.cardType ? 1 : -1) || String(a.c.cardId).localeCompare(String(b.c.cardId)));
    body = `<div class="card-grid">${arr.map(({ c, n }) => `<div class="card-stackwrap">${cardHTML(c, { mode: 'full' })}${n > 1 ? `<span class="count-badge">×${n}</span>` : ''}</div>`).join('')}</div>`;
  }
  const hint = m.pile === 'draw' ? '（抽牌顺序已洗乱，此处按类型整理）' : m.pile === 'exhaust' ? '（恢复倒计时受冷却急速加速，归零后回归弃牌堆）' : '';
  return shell(`${PILE_TITLES[m.pile] || '牌堆'} <small>${cards.length} 张 ${hint}</small>`, body, { size: 'xl', foot: btn(m.resume ? '继续战斗 ▶' : '关闭', 'modal-close', { cls: 'primary' }) });
}

function upgradeNotes(def) {
  const a = resolveCardSpec(def, false);
  const b = resolveCardSpec(def, true);
  const notes = [];
  if (a.energyCost !== b.energyCost) notes.push(`耗能 ${a.energyCost} → <b>${b.energyCost}</b>`);
  if (a.recoverSec != null && b.recoverSec != null && a.recoverSec !== b.recoverSec) notes.push(`消耗恢复 ${a.recoverSec}s → <b>${b.recoverSec}s</b>`);
  if (!!a.exhaust !== !!b.exhaust) notes.push(b.exhaust ? '获得 <b>消耗</b>' : '移除 <b>消耗</b>');
  if (!!a.innate !== !!b.innate) notes.push(b.innate ? '获得 <b>固有</b>' : '移除 <b>固有</b>');
  if (!!a.manual !== !!b.manual) notes.push(b.manual ? '获得 <b>蓄势</b>' : '移除 <b>蓄势</b>');
  if (a.description !== b.description) notes.push('效果强化');
  return notes;
}

function pickerHTML(m) {
  const s = ctx.ctl.getState();
  const deck = (s.run?.deck || []).map((c) => normCard(c)).filter(Boolean);
  const mode = m.mode;
  const ok = (c) => {
    if (mode === 'upgrade') return !c.upgraded && !!c.def.upgrade;
    return true;
  };
  const titles = { upgrade: '锻造升级：选择一张牌', remove: '净化：选择一张要移除的牌', event: m.title || '选择一张牌', inspect: '牌组检视' };
  const sel = deck.find((c) => String(c.uid) === String(m.selectedUid));
  let side = `<div class="picker-empty">${mode === 'inspect' ? '点击卡牌查看详情' : '点击左侧卡牌查看预览'}</div>`;
  if (sel) {
    if (mode === 'upgrade') {
      const notes = upgradeNotes(sel.def);
      side = `<div class="diff"><div class="diff-col"><h4>当前</h4>${cardHTML(normCard({ ...sel.raw, upgraded: false }), { mode: 'full' })}</div>
        <div class="diff-arrow">➜</div>
        <div class="diff-col up"><h4>锻造后 +</h4>${cardHTML(normCard({ ...sel.raw, upgraded: true }), { mode: 'full' })}</div></div>
        <ul class="diff-notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>`;
    } else {
      side = `<div class="diff single">${cardHTML(sel, { mode: 'full' })}</div>`;
    }
  }
  const grid = deck.map((c) => cardHTML(c, {
    mode: 'full', act: mode === 'inspect' ? 'picker-select' : (ok(c) ? 'picker-select' : ''), selected: String(c.uid) === String(m.selectedUid), disabled: !ok(c),
    attrs: { uid: c.uid },
  })).join('');
  let confirmLabel = '确认';
  if (mode === 'upgrade') confirmLabel = '锻造升级 ✦';
  else if (mode === 'remove') confirmLabel = '净化移除 ✕';
  const foot = mode === 'inspect'
    ? btn('关闭', 'modal-close', { cls: 'primary' })
    : `${btn('返回', 'modal-close')}${btn(confirmLabel, 'picker-confirm', { cls: mode === 'remove' ? 'danger' : 'primary', disabled: !sel || !ok(sel) })}`;
  return shell(`${titles[mode] || '选择卡牌'} <small>${deck.length} 张</small>`, `<div class="picker"><div class="picker-grid card-grid">${grid}</div><div class="picker-side">${side}</div></div>`, { size: 'xxl', foot });
}

function confirmHTML(m) {
  return shell('请确认', `<p class="confirm-text">${esc(m.text)}</p>`, {
    size: 'sm', noClose: true,
    foot: `${btn(esc(m.cancelLabel), 'confirm-cancel')}${btn(esc(m.okLabel), 'confirm-ok', { cls: m.danger ? 'danger' : 'primary' })}`,
  });
}

// ---------------- Pause-choice modals ----------------
const optId = (o) => (typeof o === 'string' ? o : o?.itemId ?? o?.cardId ?? o?.id);

function multishopHTML(pc, st) {
  const items = st.run?.items || {};
  const opts = (pc.options || []).map((o, i) => {
    const id = optId(o);
    return `<div class="choice-slot"><div class="choice-key">${i + 1}</div>${itemCardHTML(id, { owned: items[id] || 0, act: 'choice', attrs: { idx: i }, price: o?.price, cls: 'pickable' })}</div>`;
  }).join('');
  return shell(`🛰 ${esc(pc.title || '三选一终端')}`, `<p class="modal-sub">战斗已暂停 · 任选其一（已持有的道具会继续叠层）· 按 <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 快速选择</p><div class="choice-row">${opts}</div>`, { size: 'xl', noClose: true, cls: 'choice-modal' });
}

function cardShrineHTML(pc, st) {
  const details = Array.isArray(pc.optionDetails) ? pc.optionDetails : [];
  const opts = (pc.options || []).map((o, i) => {
    const id = optId(o);
    const up = !!(o && typeof o === 'object' && (o.upgraded || o.isUpgraded));
    const det = details[i] || (typeof o === 'object' ? o : null);
    const c = normCard({ cardId: id, upgraded: up });
    const matches = Array.isArray(det?.synergyMatches) ? det.synergyMatches : computeSynergyMatches(det?.tags || c?.spec?.tags, st?.run);
    return `<div class="choice-slot"><div class="choice-key">${i + 1}</div>${cardHTML(c, { mode: 'full', act: 'choice', attrs: { idx: i }, cls: 'pickable', synergyMatches: matches })}</div>`;
  }).join('');
  return shell(`✦ ${esc(pc.title || '星典祭坛')}`, `<p class="modal-sub">战斗已暂停 · 选择一张卡牌加入牌组，或放弃以换取 1 件随机白色道具 · 按 <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 选择，<kbd>S</kbd> 跳过</p><div class="choice-row">${opts}</div>`, {
    size: 'xl', noClose: true, cls: 'choice-modal',
    foot: btn('跳过 → 获得随机白色道具', 'choice-skip', { cls: 'ghost' }),
  });
}

// ---------------- Pause ----------------
function pauseHTML(st) {
  const c = st.combat;
  const stats = st.run?.stats || {};
  const str = Math.round(stats.strength || 0);
  const dex = Math.round(stats.dexterity || 0);
  const muted = ctx.ui.muted ?? !!st.settings?.muted;
  const autoManual = !!st.settings?.autoCastManual;
  const sp = (v) => `<button class="seg ${c.speed === v ? 'on' : ''}" data-act="set-speed" data-speed="${v}">${v}×</button>`;
  const body = `<div class="pause-grid">
    <div class="pause-col">
      <div class="pause-row"><span>战斗速度</span><div class="segs">${sp(1)}${sp(1.5)}${sp(2)}</div></div>
      <div class="pause-row"><span>自动走位</span><button class="seg ${c.autoMove ? 'on' : ''}" data-act="toggle-auto">${c.autoMove ? '已开启' : '已关闭'}</button></div>
      <div class="pause-row"><span>蓄势托管 <small class="muted">（充满自动释放）</small></span><button class="seg ${autoManual ? 'on' : ''}" data-act="toggle-manual-auto">${autoManual ? '已开启' : '已关闭'}</button></div>
      <div class="pause-row"><span>音效</span><button class="seg ${muted ? '' : 'on'}" data-act="toggle-mute">${muted ? '已静音' : '已开启'}</button></div>
    </div>
    <div class="pause-col">
      <div class="pause-row"><span>四牌堆</span><div class="segs">
        <button class="seg" data-act="pile-open" data-pile="draw">抽牌堆</button><button class="seg" data-act="pile-open" data-pile="discard">弃牌堆</button><button class="seg" data-act="pile-open" data-pile="exhaust">消耗堆</button><button class="seg" data-act="pile-open" data-pile="deck">全牌组</button></div></div>
      <div class="pause-row"><span>核心属性</span><div class="pause-stats">
        <span class="core-stat-pill ${str > 0 ? 'pos' : str < 0 ? 'neg' : ''}">💪 力量 <b>${str > 0 ? '+' + str : str}</b></span>
        <span class="core-stat-pill ${dex > 0 ? 'pos' : dex < 0 ? 'neg' : ''}">🪶 敏捷 <b>${dex > 0 ? '+' + dex : dex}</b></span>
        <span class="core-stat-pill">⚔ 攻击 <b>${Math.round(stats.attackPower || 0)}</b></span>
        <span class="core-stat-pill">✦ 法强 <b>${Math.round(stats.spellPower || 0)}</b></span>
      </div></div>
      <div class="pause-row"><span>操作</span><span class="muted">WASD/触屏摇杆 移动 · F/交互钮 · Shift/右键/蓄势钮 释蓄势 · 空格/Esc 暂停</span></div>
    </div></div>
    <div class="pause-items">${sortedItems(st.run?.items).map((i) => itemBadgeHTML(i.def, i.id, i.n)).join('') || '<span class="muted">尚未获得道具</span>'}</div>`;
  return shell('⏸ 已暂停', body, {
    size: 'lg', noClose: true,
    foot: `${btn('放弃本局', 'abandon', { cls: 'danger' })}${btn('返回主菜单', 'to-menu', { cls: 'ghost' })}${btn('继续战斗 ▶', 'pause-resume', { cls: 'primary' })}`,
  });
}

// ---------------- Dispatcher ----------------
export function currentModal(st) {
  const m = ctx.ui.modal;
  if (m) {
    return { sig: `ui:${ctx.ui.rev}`, type: m.type, html: () => renderUi(m) };
  }
  if (st.screen === 'combat' && st.combat) {
    const pc = st.combat.pendingPauseChoice;
    if (pc) return { sig: `pc:${pc.interactableId}:${pc.kind}`, type: 'pc', html: () => (pc.kind === 'card_shrine' ? cardShrineHTML(pc, st) : multishopHTML(pc, st)) };
    if (st.combat.paused) return { sig: `pause:${st.combat.speed}:${st.combat.autoMove}:${!!st.settings?.autoCastManual}:${ctx.ui.muted ?? !!st.settings?.muted}`, type: 'pause', html: () => pauseHTML(st) };
  }
  return null;
}

function renderUi(m) {
  switch (m.type) {
    case 'codex': return codexHTML(m);
    case 'history': return historyHTML();
    case 'pile': return pileHTML(m);
    case 'picker': return pickerHTML(m);
    case 'confirm': return confirmHTML(m);
    default: return '';
  }
}

export function registerModalActions() {
  const ctl = () => ctx.ctl;
  on('modal-close', () => {
    const m = ctx.ui.modal;
    closeModal();
    if (m?.resume) ctl().togglePause(false);
  });
  on('modal-backdrop', () => {});
  on('codex-open', () => setModal({ type: 'codex', tab: 'cards', filter: 'all', up: false }));
  on('codex-tab', (el) => patchModal({ tab: el.dataset.tab, filter: 'all' }));
  on('codex-filter', (el) => patchModal({ filter: el.dataset.filter }));
  on('codex-up', (el) => patchModal({ up: el.checked }));
  on('history-open', () => setModal({ type: 'history' }));
  on('pile-open', (el) => {
    const st = ctl().getState();
    const inCombat = st.screen === 'combat';
    let resume = false;
    if (inCombat && !st.combat?.paused) { ctl().togglePause(true); resume = true; }
    else if (inCombat) resume = false;
    setModal({ type: 'pile', pile: el.dataset.pile, resume });
  });
  on('deck-open', () => setModal({ type: 'picker', mode: 'inspect', selectedUid: null }));
  on('picker-open', (el) => setModal({ type: 'picker', mode: el.dataset.mode, choiceId: el.dataset.choice || null, title: el.dataset.title || '', selectedUid: null }));
  on('picker-select', (el) => patchModal({ selectedUid: el.dataset.uid }));
  on('picker-confirm', () => {
    const m = ctx.ui.modal;
    if (!m || m.selectedUid == null) return;
    const uid = m.selectedUid;
    const raw = (ctl().getState().run?.deck || []).find((c) => String(c.uid ?? c.id) === String(uid));
    const realUid = raw ? (raw.uid ?? raw.id) : uid;
    closeModal();
    sfx(m.mode === 'upgrade' ? 'campfire_upgrade' : 'loot_pick');
    if (m.mode === 'upgrade') ctl().campfireUpgradeCard(realUid);
    else if (m.mode === 'remove') ctl().campfireRemoveCard(realUid);
    else if (m.mode === 'event') ctl().resolveMysticEvent(m.choiceId, { cardUid: realUid });
  });
  on('confirm-ok', () => { const m = ctx.ui.modal; closeModal(); m?.onOk?.(); });
  on('confirm-cancel', () => { const m = ctx.ui.modal; setModal(m?.back || null); });
  on('choice', (el) => { sfx('loot_pick'); ctl().resolvePauseChoice(Number(el.dataset.idx)); });
  on('choice-skip', () => { sfx('loot_pick'); ctl().resolvePauseChoice('skip'); });
  on('pause-resume', () => ctl().togglePause(false));
  on('abandon', () => confirmDialog('确定放弃本局？当前进度将作废并进入战败结算。', () => ctl().abandonRun(), { danger: true, okLabel: '放弃本局' }));
  on('to-menu', () => confirmDialog('返回主菜单？本关进度不会保留（已通关的关卡存档仍可继续）。', () => ctl().leaveToMainMenu(), { okLabel: '返回主菜单' }));
}

export { CAMPFIRE_REST_RATIO, MIN_DECK_SIZE_FOR_REMOVE, cardDef, itemDef };

// Full-page screens: menu, lobby, loot, campfire, settlement.
import { ctx, on, sfx, confirmDialog, setModal } from './context.js';
import { cardHTML, itemCardHTML, itemBadgeHTML, btn, barHTML } from './components.js';
import { heroSummaryHTML } from './modals.js';
import {
  esc, icon, normCard, groupCounts, sortedItems, TYPE_META, heroDef, cardDef, itemDef, fmtTime, fmtNum, ARCH_LABEL, computeSynergyMatches,
} from './util.js';
import { DIFFICULTY_PRESETS, MIN_DECK_SIZE_FOR_REMOVE, CAMPFIRE_REST_RATIO, GOLD_TO_XP_RATE } from '../core/contracts.js';

const SIGIL = `<svg class="sigil-svg" viewBox="0 0 120 120" aria-hidden="true">
  <defs><linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6d98b"/><stop offset="1" stop-color="#a8832f"/></linearGradient></defs>
  <circle cx="60" cy="60" r="54" fill="none" stroke="url(#brass)" stroke-width="2"/>
  <circle cx="60" cy="60" r="44" fill="none" stroke="rgba(200,164,93,.45)" stroke-width="1" stroke-dasharray="3 5"/>
  <path d="M60 10 L70 50 L110 60 L70 70 L60 110 L50 70 L10 60 L50 50 Z" fill="rgba(251,191,36,.12)" stroke="url(#brass)" stroke-width="2"/>
  <rect x="42" y="42" width="36" height="36" rx="4" transform="rotate(45 60 60)" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <circle cx="60" cy="60" r="6" fill="#fbbf24"/></svg>`;

// ================= MENU =================
function menuHTML(st) {
  const meta = st.meta || {};
  const cp = meta.checkpoint || meta.activeCheckpoint || meta.saveSummary || null;
  const hasCp = !!(meta.hasCheckpoint ?? meta.hasSave ?? cp);
  const cpInfo = cp && typeof cp === 'object'
    ? `<small>${esc(heroDef(cp.heroId)?.name || '')} · 第 ${esc(cp.stage ?? '?')} 关${cp.difficulty ? ' · 难度 ' + esc(cp.difficulty) : ''}</small>` : '';
  return `<div class="screen screen-menu"><div class="menu-stars"></div>
    <div class="menu-center">
      <div class="sigil">${SIGIL}</div>
      <h1 class="game-title">《代号：星界秘匣 V2》</h1>
      <p class="tagline">杀戮尖塔四牌堆构筑 × 雨中冒险地图开箱</p>
      <div class="menu-btns">
        ${hasCp ? btn(`继续远征 ${cpInfo}`, 'menu-continue', { cls: 'primary big' }) : ''}
        ${btn('新的远征', 'menu-new', { cls: (hasCp ? '' : 'primary ') + 'big' })}
        <div class="menu-row">${btn('📖 图鉴', 'codex-open')}${btn('📜 远征记录', 'history-open')}</div>
      </div>
      <div class="menu-hints"><span>抽牌堆 → 手牌 → 弃牌堆 / 消耗堆</span><span>白 / 绿 / 红 道具无限叠层</span><span>地图开箱 · 三选一终端 · 星典祭坛</span></div>
    </div></div>`;
}

// ================= LOBBY =================
function lobbyHTML(st) {
  const L = st.lobby || {};
  const heroes = ctx.data.heroes || [];
  const main = L.heroId || heroes[0]?.id;
  const soul = L.soulLinkIds || [];
  const diff = L.difficulty || 1;
  const stages = L.maxStages ?? L.mode ?? 10;
  const heroCards = heroes.map((h) => `<div class="hero-pick ${h.id === main ? 'on' : ''}" data-act="lobby-hero" data-id="${esc(h.id)}" style="--hero:${esc(h.color || '#38bdf8')}">
      ${h.id === main ? '<div class="pick-flag">出战</div>' : ''}${heroSummaryHTML(h)}</div>`).join('');
  const others = heroes.filter((h) => h.id !== main);
  const soulChips = others.map((h) => `<button class="soul-chip ${soul.includes(h.id) ? 'on' : ''}" data-act="lobby-soul" data-id="${esc(h.id)}">
      ${icon('hero', h.id, { size: 30 })}<span><b>${esc(h.name)}</b><small>${esc(h.talent?.name || '')}</small></span><em>${soul.includes(h.id) ? '已链接' : '链接'}</em></button>`).join('');
  const talents = [main, ...soul].map((id, i) => {
    const h = heroDef(id);
    if (!h) return '';
    return `<div class="talent-line ${i === 0 ? 'main' : ''}"><span class="tl-tag">${i === 0 ? '主魂' : '魂印'}</span><b>${esc(h.talent?.name || '')}</b><span>${esc(h.talent?.summary || '')}</span></div>`;
  }).join('');
  const preview = typeof ctx.ctl?.getLobbyPreview === 'function' ? ctx.ctl.getLobbyPreview() : null;
  const pStats = preview?.stats || null;
  const str0 = Math.round(pStats?.strength || 0);
  const dex0 = Math.round(pStats?.dexterity || 0);
  const statStrip = pStats
    ? `<div class="lobby-stats">
        <span class="core-stat-pill">❤ 生命 <b>${Math.round(pStats.maxHp || 0)}</b></span>
        <span class="core-stat-pill">⚔ 攻击 <b>${Math.round(pStats.attackPower || 0)}</b></span>
        <span class="core-stat-pill">✦ 法强 <b>${Math.round(pStats.spellPower || 0)}</b></span>
        <span class="core-stat-pill ${str0 > 0 ? 'pos' : str0 < 0 ? 'neg' : ''}">💪 力量 <b>${str0 > 0 ? '+' + str0 : str0}</b></span>
        <span class="core-stat-pill ${dex0 > 0 ? 'pos' : dex0 < 0 ? 'neg' : ''}">🪶 敏捷 <b>${dex0 > 0 ? '+' + dex0 : dex0}</b></span>
      </div>` : '';
  const diffs = DIFFICULTY_PRESETS.map((d) => `<button class="diff-pick ${d.id === diff ? 'on' : ''}" data-act="lobby-diff" data-d="${d.id}"><b>${'◆'.repeat(d.id)}${'◇'.repeat(3 - d.id)} ${esc(d.name)}</b><small>${esc(d.desc)}</small></button>`).join('');
  return `<div class="screen screen-lobby">
    <header class="screen-head"><button class="btn ghost" data-act="goto" data-screen="menu">← 主菜单</button><h2>远征编成</h2>
      <div class="head-right"><div class="segs"><button class="seg ${stages === 10 ? 'on' : ''}" data-act="lobby-mode" data-n="10">10 关</button><button class="seg ${stages === 15 ? 'on' : ''}" data-act="lobby-mode" data-n="15">15 关</button></div></div></header>
    <div class="screen-scroll">
      <section class="lobby-sec"><h3>① 选择主角 <small>武器 · 天赋 · 7 张起始卡组</small></h3><div class="hero-row">${heroCards}</div></section>
      <div class="lobby-two">
        <section class="lobby-sec"><h3>② 双魂印 <small>0~2 个，叠加天赋</small></h3><div class="soul-row">${soulChips}</div>
          <div class="talent-box"><div class="talent-h">合并天赋效果</div>${talents}${statStrip}</div></section>
        <section class="lobby-sec"><h3>③ 难度</h3><div class="diff-row">${diffs}</div></section>
      </div>
    </div>
    <footer class="screen-foot"><div class="foot-sum">${esc(heroDef(main)?.name || '')}${soul.length ? ' + ' + soul.map((i) => esc(heroDef(i)?.name || i)).join(' + ') : ''} · 难度 ${diff} · ${stages} 关</div>
      ${btn('启程 · 开始远征 ▶', 'lobby-launch', { cls: 'primary big' })}</footer></div>`;
}

// ================= LOOT =================
function lootKind(e) {
  const opts = e.options || e.choices || [];
  const first = opts[0] && (typeof opts[0] === 'string' ? opts[0] : (opts[0].cardId ?? opts[0].itemId ?? opts[0].id));
  if (first && cardDef(first)) return 'card';
  if (first && itemDef(first)) return 'item';
  const k = String(e.kind || e.type || '');
  if (/card/i.test(k)) return 'card';
  return 'item';
}
const optId = (o) => (typeof o === 'string' ? o : o?.cardId ?? o?.itemId ?? o?.id);
function entryDone(e) {
  return !!(e.done || e.claimed || e.resolved || e.skipped || e.picked != null && e.picked !== false || e.chosenId != null || e.chosen != null);
}

function lootHTML(st) {
  const iw = st.interwave || {};
  const run = st.run || {};
  const list = iw.lootList || [];
  const lv = iw.levelsGained || 0;
  const banner = `<div class="xp-banner ${lv > 0 ? 'levelup' : ''}">
      <div class="xp-banner-main"><span class="xp-gold">🪙 本关余金 <b>${fmtNum(iw.goldConverted)}</b></span><span class="xp-arrow">→</span><span class="xp-gain">+<b>${fmtNum(iw.xpGained)}</b> 经验</span></div>
      <div class="xp-banner-sub">${lv > 0 ? `<span class="lvup-chip">LV UP! +${lv} 级</span>` : ''}<span>当前 <b>Lv.${run.level ?? 1}</b></span><div class="xp-mini">${barHTML(run.xpToNext ? (run.xp / run.xpToNext) * 100 : 0, 'xp')}</div><span class="muted">${fmtNum(run.xp)} / ${fmtNum(run.xpToNext)} · 1 金币 = ${GOLD_TO_XP_RATE} 经验</span></div></div>`;
  const items = run.items || {};
  const entries = list.map((e, idx) => {
    const kind = lootKind(e);
    const done = entryDone(e);
    const opts = e.options || e.choices || [];
    const eid = idx;
    if (kind === 'card') {
      const head = `<div class="loot-head"><span class="loot-tag t-card">星典抉择</span><b>免费 · 三选一技能牌</b><span class="muted">选一张加入牌组，或跳过换取随机白色道具</span></div>`;
      if (done) {
        const chosen = e.chosenId ?? e.chosen ?? e.picked;
        const gift = e.grantedItemId ?? e.itemId ?? e.rewardItemId;
        const txt = e.skipped || gift ? `已跳过 → 获得随机白色道具${gift && itemDef(gift) ? '：<b>' + esc(itemDef(gift).name) + '</b>' : ''}` : `已选择：<b>${esc(cardDef(chosen)?.name || chosen || '')}</b>`;
        return `<div class="loot-entry done">${head}<div class="loot-done">✔ ${txt}</div></div>`;
      }
      const details = Array.isArray(e.optionDetails) ? e.optionDetails : [];
      return `<div class="loot-entry">${head}<div class="loot-options">${opts.map((o, i) => {
        const cid = optId(o);
        const det = details[i] || (typeof o === 'object' ? o : null);
        const c = normCard({ cardId: cid, upgraded: !!(o && o.upgraded) });
        const matches = Array.isArray(det?.synergyMatches) ? det.synergyMatches : computeSynergyMatches(det?.tags || c?.spec?.tags, run);
        return cardHTML(c, { mode: 'full', act: 'loot-card', attrs: { entry: eid, id: cid }, cls: 'pickable', synergyMatches: matches });
      }).join('')}</div>
        <div class="loot-skip">${btn('跳过 → 获得随机白色道具', 'loot-skip', { cls: 'ghost', attrs: { entry: eid } })}</div></div>`;
    }
    const head = `<div class="loot-head"><span class="loot-tag red">Boss 传说</span><b>红色道具 · 三选一</b><span class="muted">击败 Boss 的专属奖励，可无限叠层</span></div>`;
    if (done) {
      const chosen = e.chosenId ?? e.chosen ?? e.picked;
      return `<div class="loot-entry done">${head}<div class="loot-done">✔ 已获得：<b>${esc(itemDef(chosen)?.name || chosen || '')}</b></div></div>`;
    }
    return `<div class="loot-entry red">${head}<div class="loot-options items">${opts.map((o) => itemCardHTML(optId(o), { owned: items[optId(o)] || 0, act: 'loot-red', attrs: { entry: eid, id: optId(o) }, cls: 'pickable' })).join('')}</div></div>`;
  }).join('');
  const allDone = list.every(entryDone);
  return `<div class="screen screen-loot">
    <header class="screen-head"><h2>第 ${run.stage ?? 1} 关 · 战利品</h2><div class="head-right"><span class="gold-chip">🪙 ${fmtNum(run.gold)}</span></div></header>
    <div class="screen-scroll"><div class="loot-col">${banner}${entries || '<div class="empty">本关没有额外战利品。</div>'}</div></div>
    <footer class="screen-foot"><div class="foot-sum">${allDone ? '战利品已全部处理完毕' : '还有未领取的战利品'}</div>${btn('前往星火营地 →', 'loot-proceed', { cls: 'primary big' })}</footer></div>`;
}

// ================= CAMPFIRE =================
function mysticHTML(ev) {
  const def = (ctx.data.mysticEvents || []).find((e) => e.id === (ev.id ?? ev.eventId)) || {};
  const name = ev.name ?? def.name ?? '星界秘境';
  const desc = ev.description ?? ev.desc ?? def.description ?? def.desc ?? '';
  const choices = ev.choices || def.choices || def.options || [];
  const resolved = !!(ev.resolved || ev.done);
  const result = ev.resultText ?? ev.result ?? '';
  const rows = choices.map((c, i) => {
    const cid = c.id ?? i;
    const needsCard = c.needsCard || c.requiresCard || c.needCard || c.pickCard || /duplicate|transform|copy|复制|变换|重塑/i.test(`${cid} ${c.kind || ''} ${c.effect || ''}`);
    return `<button class="event-choice" data-act="event-choice" data-choice="${esc(cid)}" data-needs-card="${needsCard ? 1 : 0}" data-title="${esc(c.label ?? c.name ?? '')}" ${resolved || c.disabled ? 'disabled' : ''}>
      <b>${esc(c.label ?? c.name ?? c.text ?? cid)}</b><span>${esc(c.description ?? c.desc ?? c.summary ?? '')}</span>${needsCard ? '<em>需选择一张牌</em>' : ''}</button>`;
  }).join('');
  return `<section class="event-card ${resolved ? 'resolved' : ''}"><div class="event-badge">星界秘境事件</div><h3>${esc(name)}</h3><p>${esc(desc)}</p>
    <div class="event-choices">${rows}</div>${resolved ? `<div class="event-result">✔ 已解决${result ? '：' + esc(result) : ''}</div>` : '<div class="event-hint">进入下一关前可解决（与营地行动互不冲突）</div>'}</section>`;
}

function campfireHTML(st) {
  const run = st.run || {};
  const iw = st.interwave || {};
  const deckN = (run.deck || []).length;
  const used = !!(iw.campfireUsed || iw.campfireAction);
  const act = (iw.campfireAction && iw.campfireAction.type) || iw.campfireAction;
  const canUp = (run.deck || []).some((c) => { const n = normCard(c); return n && !n.upgraded && n.def.upgrade; });
  const canRemove = deckN > MIN_DECK_SIZE_FOR_REMOVE;
  const heal = Math.max(0, Math.min((run.maxHp || 0) - (run.hp || 0), Math.round((run.maxHp || 0) * CAMPFIRE_REST_RATIO)));
  const mk = (key, ico, title, desc, extra, o) => `<button class="camp-card ${o.disabled ? 'disabled' : ''} ${act === key ? 'chosen' : ''}" data-act="${o.act}" ${o.disabled ? 'disabled' : ''} ${o.attrs || ''}>
      <div class="camp-ico">${ico}</div><div class="camp-title">${title}</div><div class="camp-desc">${desc}</div><div class="camp-extra ${o.warn ? 'warn' : ''}">${extra}</div>${act === key ? '<div class="camp-done">✔ 已选择</div>' : ''}</button>`;
  const cards = [
    mk('upgrade', '🔨', '锻造升级 <span class="plus">+</span>', '永久强化牌组中的 1 张牌，对比升级前后效果。', canUp ? '可升级的牌：' + (run.deck || []).filter((c) => { const n = normCard(c); return !n.upgraded && n.def.upgrade; }).length + ' 张' : '没有可升级的牌', { act: 'picker-open', attrs: 'data-mode="upgrade"', disabled: used || !canUp, warn: !canUp }),
    mk('remove', '🜂', '净化删牌', '永久移除牌组中的 1 张牌，让强力牌更常出现。', canRemove ? `当前牌组 ${deckN} 张` : `牌组仅 ${deckN} 张，至少需保留 ${MIN_DECK_SIZE_FOR_REMOVE} 张，无法净化`, { act: 'picker-open', attrs: 'data-mode="remove"', disabled: used || !canRemove, warn: !canRemove }),
    mk('rest', '🔥', '星火休整', `立即恢复 ${Math.round(CAMPFIRE_REST_RATIO * 100)}% 最大生命。`, `预计 +${heal} HP（${fmtNum(run.hp)} → ${fmtNum((run.hp || 0) + heal)}）`, { act: 'campfire-rest', disabled: used }),
  ].join('');
  const nextStage = (run.stage || 1) + 1;
  return `<div class="screen screen-campfire"><div class="camp-glow"></div>
    <header class="screen-head"><h2>🔥 星火营地 <small>第 ${run.stage ?? 1} 关结束</small></h2><div class="head-right">${btn('🃏 查看牌组', 'deck-open', { cls: 'ghost' })}</div></header>
    <div class="screen-scroll"><div class="camp-layout ${iw.mysticEvent ? 'with-event' : ''}">
      <div class="camp-main">
        <div class="camp-stats">
          <div class="stat"><span>生命</span><b>${fmtNum(run.hp)} / ${fmtNum(run.maxHp)}</b>${barHTML(run.maxHp ? (run.hp / run.maxHp) * 100 : 0, 'hp')}</div>
          <div class="stat"><span>牌组</span><b>${deckN} 张</b></div>
          <div class="stat"><span>等级</span><b>Lv.${run.level ?? 1}</b></div>
          <div class="stat"><span>金币</span><b>🪙 ${fmtNum(run.gold)}</b></div>
          <div class="stat"><span>道具</span><b>${Object.values(run.items || {}).reduce((a, b) => a + b, 0)} 层</b></div>
        </div>
        <div class="camp-prompt">${used ? '已完成营地行动，可前往下一关。' : '三选一 · 免费行动 1 次'}</div>
        <div class="camp-cards">${cards}</div>
        <div class="camp-items">${sortedItems(run.items).map((i) => itemBadgeHTML(i.def, i.id, i.n)).join('')}</div>
      </div>
      ${iw.mysticEvent ? `<aside class="camp-side">${mysticHTML(iw.mysticEvent)}</aside>` : ''}
    </div></div>
    <footer class="screen-foot"><div class="foot-sum">牌组 ${deckN} · Lv.${run.level ?? 1} · HP ${fmtNum(run.hp)}/${fmtNum(run.maxHp)}</div>${btn(`进入第 ${nextStage} 关 ▶`, 'camp-next', { cls: 'primary big' })}</footer></div>`;
}

// ================= SETTLEMENT =================
const STAT_LABEL = {
  kills: '击杀数', elitesKilled: '精英击杀', bossesKilled: '首领击杀', damageDealt: '总伤害', damageTaken: '承受伤害', goldEarned: '累计金币',
  goldSpent: '花费金币', chestsOpened: '开箱次数', cardsCast: '施放卡牌', shuffles: '洗牌次数', timeSec: '总用时', elapsedCombatSec: '战斗用时',
  stageReached: '到达关卡', stage: '到达关卡', level: '等级', maxLevel: '最高等级', itemsCollected: '道具总层数', cardsExhausted: '消耗卡牌', healed: '治疗量',
};
function settlementHTML(st) {
  const s = st.settlement || {};
  const run = st.run || {};
  const win = !!(s.victory ?? (s.result === 'victory' || s.result === 'win'));
  const stats = { ...(run.report || {}), ...(s.stats || s.report || {}) };
  const rows = Object.entries(stats).filter(([, v]) => typeof v === 'number' || typeof v === 'string').slice(0, 18).map(([k, v]) => {
    const val = /sec$/i.test(k) ? fmtTime(v) : (typeof v === 'number' ? fmtNum(v, Number.isInteger(v) ? 0 : 1) : esc(v));
    return `<div class="stat-cell"><span>${esc(STAT_LABEL[k] || k)}</span><b>${val}</b></div>`;
  }).join('');
  const h = heroDef(run.heroId);
  const deck = groupCounts((run.deck || []).map((c) => { const n = normCard(c); return n ? n.cardId + (n.upgraded ? '|1' : '|0') : null; }).filter(Boolean));
  const deckChips = deck.map(([k, n]) => {
    const [id, up] = k.split('|');
    const c = normCard({ cardId: id, upgraded: up === '1' });
    return `<span class="chip-card ${TYPE_META[c.spec.cardType]?.cls || ''}" data-tip-card="${esc(id)}|${up}"><i>${c.spec.energyCost}</i>${esc(String(c.spec.name).replace(/\+$/, ''))}${c.upgraded ? '<span class="plus">+</span>' : ''}${n > 1 ? `<em>×${n}</em>` : ''}</span>`;
  }).join('');
  const items = sortedItems(run.items);
  return `<div class="screen screen-settle ${win ? 'win' : 'lose'}">
    <div class="screen-scroll"><div class="settle-col">
      <div class="settle-banner"><div class="settle-title">${win ? '远征凯旋' : '远征陨落'}</div>
        <div class="settle-sub">${win ? '星界秘匣已被你开启' : `止步于第 ${esc(s.stage ?? s.stageReached ?? run.stage ?? '?')} 关`} · ${icon('hero', run.heroId, { size: 26 })} ${esc(h?.name || '')}${(run.soulLinkIds || []).length ? ' + ' + run.soulLinkIds.map((i) => esc(heroDef(i)?.name || i)).join(' + ') : ''} · 难度 ${esc(run.difficulty ?? '')}</div></div>
      <section class="settle-sec"><h3>战报</h3><div class="stat-grid">${rows || '<span class="muted">暂无统计</span>'}</div></section>
      <section class="settle-sec"><h3>最终牌组 <small>${(run.deck || []).length} 张</small></h3><div class="starter-chips big">${deckChips}</div></section>
      <section class="settle-sec"><h3>道具叠层 <small>${items.reduce((a, b) => a + b.n, 0)} 层</small></h3><div class="settle-items">${items.map((i) => itemBadgeHTML(i.def, i.id, i.n, { size: 30 })).join('') || '<span class="muted">没有获得道具</span>'}</div></section>
    </div></div>
    <footer class="screen-foot">${btn('主菜单', 'settle-menu', { cls: 'ghost' })}${btn('返回大厅', 'settle-lobby')}${btn('再来一局 ▶', 'settle-again', { cls: 'primary big' })}</footer></div>`;
}

// ================= Router =================
export function renderScreen(st) {
  switch (st.screen) {
    case 'menu': return menuHTML(st);
    case 'lobby': return lobbyHTML(st);
    case 'loot': return lootHTML(st);
    case 'campfire': return campfireHTML(st);
    case 'settlement': return settlementHTML(st);
    default: return '';
  }
}

export function registerScreenActions() {
  const c = () => ctx.ctl;
  on('goto', (el) => c().goToScreen(el.dataset.screen));
  on('menu-new', () => c().goToScreen('lobby'));
  on('menu-continue', () => c().continueSavedRun());
  on('lobby-hero', (el) => c().setLobbyHero(el.dataset.id));
  on('lobby-soul', (el) => c().toggleLobbySoulLink(el.dataset.id));
  on('lobby-diff', (el) => c().setLobbyDifficulty(Number(el.dataset.d)));
  on('lobby-mode', (el) => c().setLobbyMode(Number(el.dataset.n)));
  on('lobby-launch', () => { sfx('ui_click'); c().startNewRun(); });
  on('loot-card', (el) => { sfx('loot_pick'); c().pickLootCard(entryId(el), el.dataset.id); });
  on('loot-skip', (el) => { sfx('loot_pick'); c().skipLootCard(entryId(el)); });
  on('loot-red', (el) => { sfx('loot_pick'); c().pickLootRedItem(entryId(el), el.dataset.id); });
  on('loot-proceed', () => {
    const list = c().getState().interwave?.lootList || [];
    if (list.some((e) => !entryDone(e))) confirmDialog('还有未领取的战利品，确定放弃并前往营地吗？', () => c().proceedToCampfire(), { okLabel: '放弃并前往' });
    else c().proceedToCampfire();
  });
  on('campfire-rest', () => { sfx('campfire_rest'); c().campfireRest(); });
  on('event-choice', (el) => {
    if (el.dataset.needsCard === '1') {
      setModal({ type: 'picker', mode: 'event', choiceId: el.dataset.choice, title: el.dataset.title || '选择一张牌', selectedUid: null });
    } else c().resolveMysticEvent(el.dataset.choice);
  });
  on('camp-next', () => {
    const iw = c().getState().interwave || {};
    const go = () => c().startNextStage();
    if (!(iw.campfireUsed || iw.campfireAction)) confirmDialog('星火尚未使用（升级 / 净化 / 休整可免费选 1 项），仍要出发吗？', go, { okLabel: '直接出发' });
    else if (iw.mysticEvent && !(iw.mysticEvent.resolved || iw.mysticEvent.done)) confirmDialog('星界秘境事件尚未解决，仍要出发吗？', go, { okLabel: '直接出发' });
    else go();
  });
  on('settle-menu', () => c().returnToMainMenu());
  on('settle-lobby', () => c().returnToLobby());
  on('settle-again', () => c().restartSameLineup());
}
function entryId(el) {
  const idx = Number(el.dataset.entry);
  const e = (ctx.ctl.getState().interwave?.lootList || [])[idx];
  return e ? (e.id ?? idx) : idx;
}

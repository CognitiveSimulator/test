// Fullscreen combat HUD: top bars, RoR item bar, 4-pile hand bar, card flight layer, loot toasts.
import { ctx, on, sfx } from './context.js';
import { cardHTML, itemBadgeHTML } from './components.js';
import {
  esc, icon, normCard, normSlot, arrLen, fmtTime, fmtNum, clamp, heroDef, sortedItems, RARITY_LABEL,
  computeCardDynamicPreview, cardKillGrowthText, formatBuffSummary,
} from './util.js';
import { computeDifficultyCoeff } from '../core/contracts.js';
import { getSkillVfxSpec } from '../render/skill_vfx.js';

const SPEEDS = [1, 1.5, 2];
const num = (...v) => { for (const x of v) if (typeof x === 'number' && isFinite(x)) return x; return 0; };

const SKELETON = `
<div class="hud-top-left glass">
  <div class="hud-hero">
    <span class="hero-ico" data-r="heroIco"></span>
    <div class="hero-meta"><div class="hero-name" data-r="heroName"></div><div class="hero-sub" data-r="heroSub"></div></div>
    <div class="lv-badge" data-r="lv">Lv.1</div>
  </div>
  <div class="hp-wrap">
    <div class="hp-bar" data-r="hpBar"><div class="hp-fill" data-r="hpFill"></div><div class="shield-fill" data-r="shieldFill"></div><span class="hp-txt" data-r="hpTxt"></span></div>
    <div class="shield-readout" data-r="shieldTxt" title="护盾">🛡 +0</div>
  </div>
  <div class="xp-row"><div class="xp-bar" title="经验（隐式升级）"><div class="xp-fill" data-r="xpFill"></div></div><span class="xp-txt" data-r="xpTxt"></span></div>
  <div class="core-stats-row">
    <span class="core-stat-pill" data-r="strPill" title="力量：每次攻击牌命中与普攻命中附加等额基础伤害">💪 力量 <b data-r="strVal">0</b></span>
    <span class="core-stat-pill" data-r="dexPill" title="敏捷：每次护盾效果附加等额基础护盾">🪶 敏捷 <b data-r="dexVal">0</b></span>
  </div>
  <div class="power-row" data-r="powerRow" title="生效中的能力"></div>
</div>

<div class="hud-left-stack">
  <div class="hud-buffs glass hidden" data-r="buffBar" title="当前生效中的限时增益"></div>
  <div class="hud-synergy glass hidden" data-r="synPanel">
    <div class="syn-counters" data-r="synCounters"></div>
    <div class="syn-feed" data-r="synFeed"></div>
  </div>
</div>

<div class="hud-top-center glass" data-r="center">
  <div class="tc-line">
    <span class="stage-chip" data-r="stage">关卡 1/10</span>
    <span class="tc-label" data-r="progLabel">击杀 0/0</span>
    <span class="time-chip" data-r="time">0:00</span>
    <span class="diff-chip" data-r="diff">D 1.00</span>
  </div>
  <div class="prog-bar" data-r="progBar"><div class="prog-fill" data-r="progFill"></div><i class="tick" style="left:60%"></i><i class="tick" style="left:30%"></i></div>
</div>

<div class="hud-top-right glass">
  <div class="gold-counter" data-r="gold">🪙 0</div>
  <button class="hud-btn" data-act="cycle-speed" data-r="speed" title="战斗速度">1×</button>
  <button class="hud-btn" data-act="toggle-auto" data-r="auto" title="自动走位">自动走位</button>
  <button class="hud-btn" data-act="toggle-manual-auto" data-r="manualAuto" title="蓄势托管：开启后【蓄势】牌充满自动施放">蓄势托管</button>
  <button class="hud-btn icon" data-act="toggle-mute" data-r="mute" title="静音">🔊</button>
  <button class="hud-btn icon" data-act="toggle-pause" title="暂停 (Space / Esc)">⏸</button>
</div>

<div class="hud-itembar glass" data-r="items"></div>
<div class="toast-stack" data-r="toasts"></div>
<div class="key-hint">WASD/方向键 移动 · <kbd>F</kbd> 交互<br/><kbd>Shift</kbd>/右键 释蓄势 · <kbd>Space</kbd> 暂停</div>

<div class="touch-joy hidden" data-r="touchJoy" aria-hidden="true">
  <div class="touch-joy-ring"><div class="touch-joy-knob" data-r="touchKnob"></div></div>
</div>
<div class="touch-actions" data-r="touchActions">
  <button type="button" class="touch-btn touch-manual dim" data-act="touch-manual" data-r="touchManual" aria-label="释放蓄势">
    <span class="tb-ico">⚡</span><span class="tb-lbl" data-r="touchManualLbl">蓄势</span><span class="tb-badge hidden" data-r="touchManualBadge">0</span>
  </button>
  <button type="button" class="touch-btn touch-interact dim" data-act="touch-interact" data-r="touchInteract" aria-label="交互">
    <span class="tb-ico">F</span><span class="tb-lbl" data-r="touchInteractLbl">交互</span>
  </button>
</div>

<div class="hand-bar">
  <button class="pile-btn pile-draw" data-act="pile-open" data-pile="draw" data-r="drawBtn"><span class="pile-ico">▤</span><span class="pile-name">抽牌堆</span><span class="pile-n" data-r="drawN">(0)</span></button>
  <div class="hand-slots" data-r="slots"></div>
  <div class="pile-col">
    <button class="pile-btn pile-discard" data-act="pile-open" data-pile="discard" data-r="discardBtn"><span class="pile-ico">▥</span><span class="pile-name">弃牌堆</span><span class="pile-n" data-r="discardN">(0)</span></button>
    <button class="pile-btn pile-exhaust" data-act="pile-open" data-pile="exhaust" data-r="exhaustBtn"><span class="pile-ico">✺</span><span class="pile-name">消耗堆</span><span class="pile-n" data-r="exhaustN">(0)</span><span class="pile-cd hidden" data-r="exhaustCd"></span></button>
  </div>
</div>
<div class="fx-layer" data-r="fx"></div>`;

export function createCombatHud(root) {
  const r = {};
  let built = false;
  const cache = {};
  let prevSlots = [];
  let prevCounts = null;
  let lastItems = null;
  let lastLevel = null;
  let lastFlightId = -1;
  let lastPulseId = -1;
  let lastAudioVfxId = -1;
  let shuffleAt = 0;
  let heroKey = '';
  let powerSig = '';
  let itemSig = '';
  let buffSig = '';
  let counterSig = '';
  const recentPulses = [];
  const seenToasts = new Set();
  const seenObjs = new WeakSet();

  function build() {
    root.innerHTML = SKELETON;
    root.querySelectorAll('[data-r]').forEach((el) => { r[el.dataset.r] = el; });
    built = true;
  }

  function setText(key, v) {
    if (cache[key] !== v) { cache[key] = v; r[key].textContent = v; }
  }
  function setW(key, pct) {
    const v = Math.round(clamp(pct, 0, 100) * 10) / 10;
    if (cache['w' + key] !== v) { cache['w' + key] = v; r[key].style.width = `${v}%`; }
  }
  const setCls = (el, cls, flag) => el.classList.toggle(cls, !!flag);

  // ---------- toasts ----------
  function toast(html, cls = '', ttl = 4600) {
    const el = document.createElement('div');
    el.className = `toast ${cls}`;
    el.style.setProperty('--ttl', `${ttl}ms`);
    el.innerHTML = html;
    r.toasts.prepend(el);
    while (r.toasts.children.length > 6) r.toasts.lastElementChild.remove();
    setTimeout(() => el.remove(), ttl + 200);
  }

  // ---------- flights ----------
  const rectOf = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width, height: b.height }; };

  function spawnGhost(html, from, to, kind, delay = 0, extra = {}) {
    const g = document.createElement('div');
    g.className = `fly-card fly-${kind}`;
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const mx = dx * 0.3;
    const my = Math.min(dy * 0.4, 0) - (extra.lift ?? 120);
    const ds = clamp(Math.min(to.width / from.width, 0.5), 0.12, 0.5);
    g.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;--dx:${dx}px;--dy:${dy}px;--mx:${mx}px;--my:${my}px;--ds:${ds};--rot:${extra.rot ?? (dx >= 0 ? 14 : -14)}deg;animation-delay:${delay}ms`;
    g.innerHTML = html;
    r.fx.appendChild(g);
    const kill = () => g.remove();
    g.addEventListener('animationend', kill);
    setTimeout(kill, 2000 + delay);
  }

  function destOf(prev, ev) {
    const d = String((ev && (ev.to ?? ev.dest ?? ev.destination ?? ev.pile ?? ev.kind ?? ev.type)) || '').toLowerCase();
    if (d.includes('exhaust')) return 'exhaust';
    if (d.includes('power')) return 'power';
    if (d.includes('discard')) return 'discard';
    if (prev.spec.cardType === 'power') return 'power';
    if (prev.spec.exhaust) return 'exhaust';
    return 'discard';
  }

  function castFlight(slotIdx, prev, evs) {
    const slotEl = r.slots.children[slotIdx];
    if (!slotEl) return;
    const from = rectOf(slotEl);
    const ev = evs.find((e) => (e.uid != null && e.uid === prev.uid) || (e.slot ?? e.slotIndex) === slotIdx);
    const dest = destOf(prev, ev);
    const target = dest === 'exhaust' ? r.exhaustBtn : dest === 'power' ? r.powerRow : r.discardBtn;
    spawnGhost(cardHTML(prev, { mode: 'hand', cost: prev.cost }), from, rectOf(target), dest, 0, dest === 'power' ? { lift: 40 } : {});
    sfx(dest === 'exhaust' ? 'card_exhaust' : 'card_cast');
    setTimeout(() => { target.classList.remove('catch'); void target.offsetWidth; target.classList.add('catch'); }, 380);
  }

  function shuffleFlight() {
    const now = performance.now();
    if (now - shuffleAt < 700) return;
    shuffleAt = now;
    const from = rectOf(r.discardBtn);
    const to = rectOf(r.drawBtn);
    const back = '<div class="card-back"><span>✦</span></div>';
    const base = { left: from.left + from.width / 2 - 30, top: from.top - 20, width: 60, height: 84 };
    const tgt = { left: to.left + to.width / 2 - 30, top: to.top + to.height / 2 - 42, width: 60, height: 84 };
    for (let i = 0; i < 8; i++) {
      spawnGhost(back, base, tgt, 'shuffle', i * 55, { lift: 60 + (i % 4) * 28, rot: (i - 3.5) * 9 });
    }
    r.drawBtn.classList.remove('shuffling'); void r.drawBtn.offsetWidth; r.drawBtn.classList.add('shuffling');
    toast('<span class="toast-ico">♻</span><div><b>洗牌</b><small>弃牌堆洗回抽牌堆</small></div>', 'info', 1800);
    sfx('shuffle');
  }

  function recoverFlight(ev) {
    const from = rectOf(r.exhaustBtn);
    const to = rectOf(r.discardBtn);
    const n = normCard(ev);
    const cardHtml = n ? cardHTML(n, { mode: 'hand' }) : '<div class="card-back"><span>🔥</span></div>';
    const base = { left: from.left + from.width / 2 - 42, top: from.top + from.height / 2 - 56, width: 84, height: 112 };
    const tgt = { left: to.left + to.width / 2 - 42, top: to.top + to.height / 2 - 56, width: 84, height: 112 };
    spawnGhost(cardHtml, base, tgt, 'recover', 0, { lift: 85, rot: -12 });
    r.discardBtn.classList.remove('catch'); void r.discardBtn.offsetWidth; r.discardBtn.classList.add('catch');
    sfx('card_draw');
  }

  function pulseFlash(el) {
    if (!el) return;
    el.classList.remove('syn-flash');
    void el.offsetWidth;
    el.classList.add('syn-flash');
  }

  function drawFlightIn(cardEl, slotEl, order) {
    const sc = rectOf(slotEl);
    const dc = rectOf(r.drawBtn);
    cardEl.style.setProperty('--sx', `${dc.left + dc.width / 2 - (sc.left + sc.width / 2)}px`);
    cardEl.style.setProperty('--sy', `${dc.top + dc.height / 2 - (sc.top + sc.height / 2)}px`);
    cardEl.style.animationDelay = `${order * 70}ms`;
    cardEl.classList.add('drawing');
    cardEl.addEventListener('animationend', () => { cardEl.classList.remove('drawing'); cardEl.style.animationDelay = ''; }, { once: true });
  }

  // ---------- main update ----------
  function update(st) {
    if (!built) build();
    root.classList.remove('hidden');
    const run = st.run || {};
    const c = st.combat || {};
    const ds = c.deckState || {};
    const p = c.player || {};

    const hk = `${run.heroId}`;
    if (hk !== heroKey) {
      heroKey = hk;
      const h = heroDef(run.heroId);
      r.heroIco.innerHTML = icon('hero', run.heroId, { size: 40 });
      r.heroName.textContent = h?.name || '';
      r.heroSub.textContent = h?.title || '';
    }
    const hp = num(p.hp, run.hp);
    const maxHp = Math.max(1, num(p.maxHp, run.maxHp, 1));
    const shield = num(p.shield, run.shield);
    setW('hpFill', (hp / maxHp) * 100);
    setW('shieldFill', Math.min(100, (shield / maxHp) * 100));
    setText('hpTxt', `${Math.ceil(hp)} / ${Math.round(maxHp)}`);
    setCls(r.hpBar, 'low', hp / maxHp < 0.3);
    setText('shieldTxt', `🛡 +${Math.round(shield)}`);
    setCls(r.shieldTxt, 'dim', shield <= 0);
    const level = run.level ?? 1;
    setText('lv', `Lv.${level}`);
    setW('xpFill', run.xpToNext ? (num(run.xp) / run.xpToNext) * 100 : 0);
    setText('xpTxt', `${fmtNum(run.xp)}/${fmtNum(run.xpToNext)}`);

    const str = Math.round(num(run.stats?.strength, 0));
    const dex = Math.round(num(run.stats?.dexterity, 0));
    setText('strVal', str > 0 ? `+${str}` : String(str));
    setText('dexVal', dex > 0 ? `+${dex}` : String(dex));
    r.strPill.classList.toggle('pos', str > 0);
    r.strPill.classList.toggle('neg', str < 0);
    r.dexPill.classList.toggle('pos', dex > 0);
    r.dexPill.classList.toggle('neg', dex < 0);

    if (lastLevel != null && level > lastLevel) {
      toast(`<span class="toast-ico lv">▲</span><div><b>LV UP! Lv.${level}</b><small>生命 +10 · 攻击 +2 · 法强 +2</small></div>`, 'levelup', 3600);
      r.lv.classList.remove('flash'); void r.lv.offsetWidth; r.lv.classList.add('flash');
      sfx('level_up');
    }
    lastLevel = level;

    const powers = (Array.isArray(ds.activePowers) ? ds.activePowers : []).map((x) => normCard(x)).filter(Boolean);
    const psig = powers.map((x) => x.cardId + (x.upgraded ? '+' : '')).join(',');
    if (psig !== powerSig) {
      const grew = powers.length > (powerSig ? powerSig.split(',').length : 0);
      powerSig = psig;
      r.powerRow.innerHTML = powers.map((x) => `<span class="power-ico ${grew ? 'pop' : ''}" data-power-id="${esc(x.cardId)}" data-tip-card="${esc(x.cardId)}|${x.upgraded ? 1 : 0}">${icon('card', x.cardId, { size: 22 })}</span>`).join('') || '<span class="power-empty">能力栏</span>';
    }

    setText('stage', `关卡 ${run.stage ?? 1}/${run.maxStages ?? 10}`);
    setText('time', `⏱ ${fmtTime(run.elapsedCombatSec)}`);
    setText('diff', `D ${computeDifficultyCoeff(run.difficulty ?? 1, run.elapsedCombatSec || 0).toFixed(2)}`);
    const boss = c.bossSpawned && !c.bossDead
      ? (c.enemies || []).find((e) => e.isBoss || e.boss || e.kind === 'boss' || (c.bossId && (e.id === c.bossId || e.templateId === c.bossId || e.defId === c.bossId)))
      : null;
    const pstate = c.portal?.state;
    const bossObj = (c.boss && c.boss.maxHp > 0 && !c.bossDead) ? c.boss : boss;
    if (bossObj && bossObj.maxHp > 0) {
      r.center.classList.add('boss');
      setW('progFill', (bossObj.hp / bossObj.maxHp) * 100);
      const nm = ctx.data?.enemyMap?.[bossObj.templateId || bossObj.defId || c.bossId]?.name || bossObj.name || 'Boss';
      setText('progLabel', `${nm}  ${Math.ceil(bossObj.hp)} / ${Math.round(bossObj.maxHp)}`);
    } else {
      r.center.classList.remove('boss');
      const kg = c.killGoal || 1;
      setW('progFill', ((c.killsThisStage || 0) / kg) * 100);
      let label = `击杀 ${c.killsThisStage || 0}/${c.killGoal || 0}`;
      if (pstate === 'summon_ready') label = '星门已就绪 · 前往中央按 [F] 召唤 Boss';
      else if (pstate === 'boss_active') label = 'Boss 战';
      else if (pstate === 'portal_open') label = '传送门已开启 · 前往中央按 [F]';
      setText('progLabel', label);
    }
    r.center.classList.toggle('portal-open', pstate === 'portal_open');

    setText('gold', `🪙 ${fmtNum(run.gold)}`);
    setText('speed', `${c.speed || 1}×`);
    setCls(r.auto, 'on', c.autoMove);
    setCls(r.manualAuto, 'on', !!st.settings?.autoCastManual);
    if (ctx.ui.muted == null) ctx.ui.muted = !!st.settings?.muted;
    setText('mute', ctx.ui.muted ? '🔇' : '🔊');

    const items = sortedItems(run.items);
    const isig = items.map((i) => `${i.id}:${i.n}`).join(',');
    if (isig !== itemSig) {
      const prev = lastItems || {};
      itemSig = isig;
      r.items.innerHTML = items.map((i) => itemBadgeHTML(i.def, i.id, i.n, { size: 24 })).join('') || '<span class="items-empty">道具栏 · 开箱获得的白 / 绿 / 红道具将在此无限叠层</span>';
      r.items.classList.toggle('empty', !items.length);
      if (lastItems) {
        for (const i of items) {
          if (i.n > (prev[i.id] || 0)) {
            const el = r.items.querySelector(`[data-item-id="${CSS.escape(i.id)}"]`);
            if (el) el.classList.add('bump');
            const rar = i.def?.rarity || 'white';
            toast(`<span class="toast-ico item rar-${rar}">${icon('item', i.id, { size: 30 })}</span><div><b class="rar-text-${rar}">${esc(i.def?.name || i.id)} ×${i.n}</b><small>${RARITY_LABEL[rar] || ''} · ${esc(i.def?.summary || '')}</small></div>`, `item rar-${rar}`, 5200);
            sfx('chest_open');
          }
        }
      }
      lastItems = Object.fromEntries(items.map((i) => [i.id, i.n]));
    }

    // Live temporary buffs + Synergy pulses & stage counters + Combat SFX + Touch Buttons
    updateBuffs(c);
    updateSynergy(c, ds);
    playCombatVfxAudio(c);
    updateTouchActions(c, ds);

    for (const t of st.toasts || []) {
      if (!t || /item|level/i.test(t.kind || '')) continue;
      if (t.id != null) {
        const key = `id:${t.id}`;
        if (seenToasts.has(key)) continue;
        seenToasts.add(key);
      } else {
        if (seenObjs.has(t)) continue;
        seenObjs.add(t);
      }
      toast(`<span class="toast-ico">✦</span><div><b>${esc(t.title || t.text || '')}</b>${t.title && t.text ? `<small>${esc(t.text)}</small>` : ''}</div>`, t.kind || 'info', 3600);
    }

    updateHand(c, ds, run);
  }

  function updateTouchActions(c, ds) {
    if (!r.touchInteract || !r.touchManual) return;
    // 1. Interact button reflects live proximity prompt
    const pr = c.prompt;
    const canAct = Boolean(pr && pr.actionable);
    const afford = Boolean(pr && pr.affordable);
    r.touchInteract.classList.toggle('dim', !canAct);
    r.touchInteract.classList.toggle('ready', canAct && afford);
    r.touchInteract.classList.toggle('warn', canAct && !afford);
    let lbl = '交互';
    if (canAct) {
      if (pr.kind === 'portal') lbl = pr.state === 'summon_ready' ? '召唤首领' : '穿越星门';
      else lbl = pr.price > 0 ? `${pr.price}g 开启` : '开启';
    }
    setText('touchInteractLbl', lbl);

    // 2. Manual cast button reflects count of manual_ready slots
    const slots = Array.isArray(ds.handSlots) ? ds.handSlots : [];
    let readyN = 0;
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && slots[i].readyState === 'manual_ready') readyN += 1;
    }
    r.touchManual.classList.toggle('dim', readyN === 0);
    r.touchManual.classList.toggle('ready', readyN > 0);
    setText('touchManualLbl', readyN > 0 ? '释蓄势' : '蓄势');
    if (r.touchManualBadge) {
      r.touchManualBadge.classList.toggle('hidden', readyN <= 0);
      setText('touchManualBadge', String(readyN));
    }
  }

  function setJoystick(active, ox, oy, dx, dy) {
    if (!r.touchJoy || !r.touchKnob) return;
    r.touchJoy.classList.toggle('hidden', !active);
    if (!active) return;
    r.touchJoy.style.left = `${ox}px`;
    r.touchJoy.style.top = `${oy}px`;
    r.touchKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  function playCombatVfxAudio(c) {
    const list = Array.isArray(c.vfxEvents) ? c.vfxEvents : [];
    if (!list.length) return;
    let maxId = lastAudioVfxId;
    for (let i = 0; i < list.length; i++) {
      const ev = list[i];
      if (!ev || ev.id == null || ev.id <= lastAudioVfxId) continue;
      if (ev.id > maxId) maxId = ev.id;
      const k = String(ev.kind || ev.type || '').toLowerCase();
      if (k === 'card_cast' || k === 'card_aoe' || k === 'card_hit' || k === 'status_catalyst') {
        const spec = getSkillVfxSpec(ev.cardId, { archetype: ev.archetype, radius: ev.r || ev.radius });
        sfx(spec.sfx || 'card_cast', { cardType: ev.cardType });
      } else if (k === 'enemy_death') {
        sfx('enemy_kill', { elite: ev.elite, boss: ev.boss });
      } else if (k === 'damage' && ev.source !== 'dot') {
        sfx('weapon_hit', { crit: ev.crit });
      } else if (k === 'coin_pickup') {
        sfx('coin_pickup');
      } else if (k === 'player_hit') {
        sfx('player_hit');
      } else if (k === 'portal_open') {
        sfx('portal_open');
      } else if (k === 'boss_summon') {
        sfx('boss_summon');
      } else if (k === 'chain' || k === 'chain_lightning') {
        sfx('skill_lightning');
      } else if (k === 'melee_arc') {
        sfx('skill_slash');
      }
    }
    lastAudioVfxId = maxId;
  }

  function updateBuffs(c) {
    const raw = Array.isArray(c.activeBuffs) ? c.activeBuffs : (Array.isArray(c.buffs) ? c.buffs : []);
    const active = raw.filter((b) => b && (b.remaining ?? 0) > 0);
    r.buffBar.classList.toggle('hidden', !active.length);
    if (!active.length) {
      if (buffSig !== '') { buffSig = ''; r.buffBar.innerHTML = ''; }
      return;
    }
    const sig = active.map((b) => `${b.id ?? b.sourceId}:${b.name || ''}:${Math.round((b.remaining || 0) * 10)}`).join('|');
    if (sig === buffSig) return;
    buffSig = sig;
    r.buffBar.innerHTML = active.map((b) => {
      const rem = Math.max(0, Number(b.remaining) || 0);
      const dur = Math.max(0.1, Number(b.duration) || rem || 1);
      const pct = Math.round(clamp((rem / dur) * 100, 0, 100));
      const sum = formatBuffSummary(b);
      const name = b.name || '增益';
      const tip = `<div><b style="color:#fde68a">${esc(name)}</b></div>${sum ? `<div style="color:#cfd8ee;margin-top:2px">${esc(sum)}</div>` : ''}<div style="color:#9aa8c7;margin-top:3px">剩余 ${rem.toFixed(1)}s / ${dur.toFixed(1)}s</div>`;
      return `<div class="buff-pill" data-tip-html="${esc(tip)}">
        <div class="buff-row"><span class="buff-name">✦ ${esc(name)}${sum ? ` · <em>${esc(sum)}</em>` : ''}</span><span class="buff-rem">${rem.toFixed(1)}s</span></div>
        <div class="buff-prog"><div class="buff-prog-fill" style="width:${pct}%"></div></div>
      </div>`;
    }).join('');
  }

  function updateSynergy(c, ds) {
    const ct = ds.counters || {};
    const activeSummons = ct.activeSummons ?? arrLen(c.constructs);
    const items = [
      ct.exhausts > 0 ? `<span class="syn-chip c-ex">🔥 已消耗 <b>${ct.exhausts}</b></span>` : '',
      ct.shuffles > 0 ? `<span class="syn-chip c-sh">♻ 洗牌 <b>${ct.shuffles}</b></span>` : '',
      ct.attacksThisCycle > 0 ? `<span class="syn-chip c-at">🗡 本轮攻击 <b>${ct.attacksThisCycle}</b></span>` : '',
      activeSummons > 0 ? `<span class="syn-chip c-sm">⚙ 构装 <b>${activeSummons}</b></span>` : '',
    ].filter(Boolean);
    const csig = items.join('|');
    if (csig !== counterSig) {
      counterSig = csig;
      r.synCounters.innerHTML = items.join('');
    }

    const pulses = Array.isArray(c.synergyPulses) ? c.synergyPulses : [];
    let added = false;
    for (const p of pulses) {
      if (!p) continue;
      const pid = p.id ?? p.seq;
      if (pid != null) {
        if (pid <= lastPulseId) continue;
        lastPulseId = pid;
      } else continue;
      if (p.sourceKind === 'item' && p.sourceId) {
        pulseFlash(r.items.querySelector(`[data-item-id="${CSS.escape(p.sourceId)}"]`));
      } else if (p.sourceKind === 'power' && p.sourceId) {
        pulseFlash(r.powerRow.querySelector(`[data-power-id="${CSS.escape(p.sourceId)}"]`));
      }
      const txt = p.label || p.text || '';
      if (txt) {
        recentPulses.unshift({ id: pid, txt, kind: p.sourceKind || 'synergy', at: performance.now() });
        added = true;
      }
    }
    const now = performance.now();
    while (recentPulses.length > 3) recentPulses.pop();
    const alive = recentPulses.filter((x) => now - x.at < 4500);
    if (alive.length !== recentPulses.length) {
      recentPulses.length = 0;
      recentPulses.push(...alive);
      added = true;
    }
    if (added) {
      r.synFeed.innerHTML = recentPulses.map((p) => `<div class="syn-pulse p-${esc(p.kind)}">✦ ${esc(p.txt)}</div>`).join('');
    }
    const hasAny = items.length > 0 || recentPulses.length > 0;
    r.synPanel.classList.toggle('hidden', !hasAny);
  }

  function updateHand(c, ds, run) {
    const energyPct = run.stats?.energyCostPct ?? 0;
    const arr = Array.isArray(ds.handSlots) ? ds.handSlots : [];
    const n = Math.max(3, arr.length);
    while (r.slots.children.length < n) {
      const d = document.createElement('div');
      d.className = 'hand-slot';
      d.innerHTML = '<div class="slot-empty"></div>';
      r.slots.appendChild(d);
    }
    while (r.slots.children.length > n) r.slots.lastElementChild.remove();

    const evs = [];
    let maxId = lastFlightId;
    for (const e of c.cardFlightEvents || []) {
      const id = e.id ?? e.seq;
      if (id != null) {
        if (id <= lastFlightId) continue;
        maxId = Math.max(maxId, id);
        evs.push(e);
      } else if (!c.paused) evs.push(e);
    }
    lastFlightId = maxId;

    const counts = { draw: arrLen(ds.drawPile), discard: arrLen(ds.discardPile), exhaust: arrLen(ds.exhaustPile) };
    for (const [k, btnKey, nKey] of [['draw', 'drawBtn', 'drawN'], ['discard', 'discardBtn', 'discardN'], ['exhaust', 'exhaustBtn', 'exhaustN']]) {
      if (cache[nKey] !== counts[k]) {
        const first = cache[nKey] === undefined;
        cache[nKey] = counts[k];
        r[nKey].textContent = `(${counts[k]})`;
        if (!first) { r[btnKey].classList.remove('tick'); void r[btnKey].offsetWidth; r[btnKey].classList.add('tick'); }
      }
    }
    const shuffledByEvent = evs.some((e) => /shuffle/i.test(`${e.kind || ''}${e.type || ''}`));
    const shuffledByDiff = prevCounts && prevCounts.discard - counts.discard >= 2 && counts.draw - prevCounts.draw >= 2;
    prevCounts = counts;

    // Shortest recovery countdown on Exhaust Pile button
    let minRec = Infinity;
    for (const ex of Array.isArray(ds.exhaustPile) ? ds.exhaustPile : []) {
      const rem = ex && ex.recoverRemaining;
      if (typeof rem === 'number' && isFinite(rem) && rem > 0 && rem < minRec) minRec = rem;
    }
    const cdTxt = isFinite(minRec) ? `${Math.ceil(minRec)}s` : '';
    if (cache.exhaustCd !== cdTxt) {
      cache.exhaustCd = cdTxt;
      r.exhaustCd.textContent = cdTxt ? `🔥 ${cdTxt}` : '';
      r.exhaustCd.classList.toggle('hidden', !cdTxt);
    }

    for (const e of evs) {
      const k = `${e.kind || ''}`;
      if (/echo/i.test(k)) {
        const el = r.slots.children[e.slotIndex ?? e.slot];
        if (el) {
          const rc = rectOf(el);
          spawnGhost(cardHTML(normCard(e), { mode: 'hand' }), rc, { left: rc.left, top: rc.top - 60, width: rc.width, height: rc.height }, 'echo', 0, { lift: 20, rot: 0 });
        }
      } else if (/recover/i.test(k)) {
        recoverFlight(e);
      }
    }
    const counters = { ...(ds.counters || {}), activeSummons: ds.counters?.activeSummons ?? arrLen(c.constructs) };
    let drawOrder = 0;
    const slots = [];
    for (let i = 0; i < n; i++) {
      const cur = normSlot(arr[i], energyPct);
      slots.push(cur);
      const prev = prevSlots[i] || null;
      const slotEl = r.slots.children[i];
      const same = prev && cur && prev.cardId === cur.cardId && prev.upgraded === cur.upgraded && prev.uid === cur.uid;
      if (!same) {
        if (prev && (!cur || cur.uid !== prev.uid || cur.uid == null)) castFlight(i, prev, evs);
        if (cur) {
          const dynPreview = computeCardDynamicPreview(cur.spec, counters);
          slotEl.innerHTML = cardHTML(cur, { mode: 'hand', tip: true, act: 'manual-cast', attrs: { slot: i }, dynPreview });
          drawFlightIn(slotEl.firstElementChild, slotEl, drawOrder++);
          sfx('card_draw');
        } else {
          slotEl.innerHTML = '<div class="slot-empty"></div>';
        }
      }
      if (cur) {
        const el = slotEl.firstElementChild;
        if (el && el.classList.contains('card')) {
          const fill = el.querySelector('.charge-fill');
          const txt = el.querySelector('.charge-txt');
          const costEl = el.querySelector('.card-cost');
          const pill = el.querySelector('[data-ready-pill]');
          const dynEl = el.querySelector('[data-dyn-chip]');
          const pct = Math.round(cur.ratio * 1000) / 10;
          if (fill && fill.dataset.p !== String(pct)) { fill.dataset.p = String(pct); fill.style.width = `${pct}%`; }
          const rs = cur.readyState;
          const t = rs === 'manual_ready' ? '蓄势待发' : rs === 'waiting_target' ? '待敌' : (cur.cost > 0 ? `${Math.floor(cur.energy)} / ${cur.cost}` : '即刻');
          if (txt && txt.textContent !== t) txt.textContent = t;
          if (costEl && costEl.textContent !== String(cur.cost)) costEl.textContent = cur.cost;
          el.classList.toggle('is-manual-ready', rs === 'manual_ready');
          el.classList.toggle('is-waiting-target', rs === 'waiting_target');
          el.classList.toggle('near-full', !rs && cur.ratio >= 0.8 && cur.ratio < 1);
          const pillTxt = rs === 'manual_ready' ? 'Shift / 右键' : rs === 'waiting_target' ? '待敌' : '';
          if (pill && pill.textContent !== pillTxt) pill.textContent = pillTxt;
          if (dynEl) {
            const dp = computeCardDynamicPreview(cur.spec, counters) || '';
            if (dynEl.textContent !== dp) { dynEl.textContent = dp; dynEl.classList.toggle('hidden', !dp); }
          }
          const skgEl = el.querySelector('[data-skg-chip]');
          if (skgEl && cur.spec.skillKillGrowth) {
            const stxt = cardKillGrowthText(cur.spec, cur.uid, run, true) || '';
            if (skgEl.textContent !== stxt) skgEl.textContent = stxt;
          }
        }
      }
    }
    prevSlots = slots;
    if (shuffledByEvent || shuffledByDiff) shuffleFlight();
  }

  function hide() {
    if (built) {
      root.classList.add('hidden');
      r.slots.innerHTML = '';
      r.fx.innerHTML = '';
      r.toasts.innerHTML = '';
      r.items.innerHTML = '';
      r.buffBar.innerHTML = '';
      r.buffBar.classList.add('hidden');
      r.synCounters.innerHTML = '';
      r.synFeed.innerHTML = '';
      r.synPanel.classList.add('hidden');
      r.exhaustCd.textContent = '';
      r.exhaustCd.classList.add('hidden');
      if (r.touchJoy) r.touchJoy.classList.add('hidden');
    }
    prevSlots = []; prevCounts = null; lastItems = null; lastLevel = null; lastFlightId = -1; lastPulseId = -1; lastAudioVfxId = -1;
    itemSig = ''; powerSig = ''; heroKey = ''; buffSig = ''; counterSig = '';
    recentPulses.length = 0;
    for (const k of Object.keys(cache)) delete cache[k];
    seenToasts.clear();
  }

  return { update, hide, setJoystick };
}

export function registerHudActions() {
  on('touch-interact', () => { if (typeof ctx.triggerInteract === 'function') ctx.triggerInteract(); });
  on('touch-manual', () => {
    const st = ctx.ctl.getState();
    if (st.screen !== 'combat' || st.combat?.paused || st.combat?.pendingPauseChoice) return;
    if (typeof ctx.ctl.triggerManualCard === 'function') ctx.ctl.triggerManualCard();
  });
  on('toggle-pause', () => ctx.ctl.togglePause());
  on('cycle-speed', () => {
    const cur = ctx.ctl.getState().combat?.speed || 1;
    const i = SPEEDS.indexOf(cur);
    ctx.ctl.setSpeed(SPEEDS[(i + 1) % SPEEDS.length]);
  });
  on('set-speed', (el) => ctx.ctl.setSpeed(Number(el.dataset.speed)));
  on('toggle-auto', () => ctx.ctl.toggleAutoMove());
  on('toggle-manual-auto', () => {
    if (typeof ctx.ctl.toggleAutoCastManual === 'function') ctx.ctl.toggleAutoCastManual();
    else ctx.ctl.updateSettings({ autoCastManual: !ctx.ctl.getState().settings?.autoCastManual });
    ctx.ui.rev++;
    ctx.requestModals();
  });
  on('manual-cast', (el) => {
    const slot = Number(el.dataset.slot);
    if (!Number.isInteger(slot)) return;
    const st = ctx.ctl.getState();
    if (st.screen !== 'combat' || st.combat?.paused || st.combat?.pendingPauseChoice) return;
    if (typeof ctx.ctl.triggerManualCard === 'function') ctx.ctl.triggerManualCard(slot);
  });
  on('toggle-mute', () => {
    ctx.ui.muted = !ctx.ui.muted;
    try { ctx.audio?.setMuted?.(ctx.ui.muted); } catch (_) { /* optional */ }
    try { ctx.ctl.updateSettings({ muted: ctx.ui.muted }); } catch (_) { /* optional */ }
    ctx.ui.rev++;
    ctx.requestModals();
  });
}

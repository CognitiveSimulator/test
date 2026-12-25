/**
 * Combat View — Left Live Canvas (#field) + Right 100% READ-ONLY Column
 * Creates DOM skeleton ONCE on mount and updates incrementally at HUD rate
 * so the Canvas, hover tooltips, and focus never flicker or blow away.
 */

import { DEFAULT_KEYBINDINGS, GAME_CONFIG, PORTAL_STATES } from '../../core/contracts.js';
import { DESIGN_TOKENS } from '../../theme/design_tokens.js';
import {
  el,
  clear,
  safeIcon,
  safeMiniGridSvg,
  formatClock,
  keyCodeLabel,
  tierName,
  schoolName,
  lookupHeroDef,
  lookupItemDef,
  lookupSkillDef,
  bindTooltip,
  buildItemTooltipHtml,
  buildSkillTooltipHtml,
  openModalDialog,
  openStatsModal,
  openBattleStatsModal,
  confirmDialog,
} from '../components/shared.js';

export function createCombatView(ctx) {
  const { controller, data, audio, onOpenSettings } = ctx;

  let root = null;
  let canvas = null;
  let joyEl = null;
  let joyKnob = null;
  let refs = {};
  let mobileTab = 'bag';
  let lastChestCount = 0;
  let lastBagSignature = '';
  let lastStackSignature = '';
  let highlightedSlotBadge = null;
  let pauseModalHandle = null;
  let joyState = { active: false, pointerId: null, ox: 0, oy: 0, dx: 0, dy: 0 };

  function mount(container) {
    clear(container);
    lastBagSignature = '';
    lastStackSignature = '';
    lastChestCount = 0;
    highlightedSlotBadge = null;

    const state = controller.getState();
    const run = state.run || {};
    const heroDef = lookupHeroDef(data, run.heroId);

    // Top 3-part HUD
    const heroAvatar = el('div', { className: 'hud-avatar', html: safeIcon('hero', run.heroId, { size: 30 }) });
    const heroNameEl = el('span', { style: { fontWeight: '900', fontSize: '12.5px' }, text: heroDef?.name || '代行者' });
    const soulChipsEl = el('span', { style: { display: 'inline-flex', gap: '3px' } });
    const reviveBadgeEl = el('span', { className: 'riso-badge riso-badge-gold', style: { display: 'none', fontSize: '10px' }, text: '苏生×1' });
    const hpFillEl = el('div', { className: 'hp-bar-fill', style: { width: '100%' } });
    const hpShieldEl = el('div', { className: 'hp-bar-shield', style: { width: '0%' } });
    const hpTextEl = el('div', { className: 'hp-bar-text', text: '120 / 120' });

    const heroBtn = el('button', {
      className: 'hud-hero-btn',
      title: '点击暂停并查看完整角色属性',
      onclick: () => openPausedStats(),
    }, [
      heroAvatar,
      el('div', { style: { flex: '1', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' } }, [
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, [heroNameEl, soulChipsEl, reviveBadgeEl]),
        el('div', { className: 'hp-bar-wrap' }, [hpFillEl, hpShieldEl, hpTextEl]),
      ]),
    ]);

    const waveTitleEl = el('span', { text: '第 1 / 10 关' });
    const diffClockEl = el('span', { className: 'mono muted', style: { fontSize: '11.5px' }, text: '难1 · 00:00' });
    const dFillEl = el('div', { className: 'd-bar-fill', style: { width: '10%' } });
    const goalTextEl = el('div', { style: { textAlign: 'center', fontSize: '11.5px', fontWeight: '700' }, text: '本关击杀 0 / 30' });

    const goldTextEl = el('div', { className: 'text-gold', style: { fontSize: '13.5px' }, text: '💰 0' });
    const chestBadgeEl = el('div', { className: 'chest-counter-badge', text: '📦 ×0' });

    const hudTop = el('div', { className: 'combat-hud-top' }, [
      el('div', { className: 'hud-box' }, [heroBtn]),
      el('div', { className: 'hud-box hud-wave-block' }, [
        el('div', { className: 'hud-wave-line' }, [waveTitleEl, diffClockEl]),
        el('div', { className: 'd-bar-wrap' }, [dFillEl]),
        goalTextEl,
      ]),
      el('div', { className: 'hud-box hud-right-col' }, [goldTextEl, chestBadgeEl]),
    ]);

    // Boss HP Bar (shown only when boss active)
    const bossNameEl = el('span', { text: '首领' });
    const bossHpTxtEl = el('span', { className: 'mono', text: '0 / 0' });
    const bossFillEl = el('div', { className: 'boss-bar-fill', style: { width: '100%' } });
    const bossBarEl = el('div', { className: 'boss-bar-wrap', style: { display: 'none' } }, [
      el('div', { className: 'boss-bar-head' }, [bossNameEl, bossHpTxtEl]),
      el('div', { className: 'boss-bar-track' }, [
        bossFillEl,
        el('div', { className: 'boss-phase-tick', style: { left: '60%' }, title: '60% 阶段刻度' }),
        el('div', { className: 'boss-phase-tick', style: { left: '30%' }, title: '30% 阶段刻度' }),
      ]),
    ]);

    // Arena Canvas + Floating Joystick
    canvas = el('canvas', { id: 'field' });
    joyKnob = el('div', { id: 'joyKnob' });
    joyEl = el('div', { id: 'joy' }, [joyKnob]);
    const pauseRibbonEl = el('div', { className: 'arena-pause-ribbon', style: { display: 'none' }, text: '战斗已暂停' });

    const stageEl = el('div', { className: 'arena-stage' }, [canvas, joyEl, pauseRibbonEl]);
    bindJoystickEvents(stageEl);

    // Bottom Control Strip
    const autoMoveBtn = el('button', {
      className: 'riso-btn riso-btn-sm',
      text: '自动走位：开',
      onclick: () => { audio?.play('ui_click'); controller.toggleAutoMove(); },
    });
    const speedBtn = el('button', {
      className: 'riso-btn riso-btn-sm mono',
      text: '1×',
      onclick: () => {
        audio?.play('ui_click');
        const cur = controller.getState().combat?.speed || 1;
        const next = cur < 1.25 ? 1.5 : cur < 1.75 ? 2 : 1;
        controller.setSpeed(next);
      },
    });
    const muteBtn = el('button', {
      className: 'riso-btn riso-btn-sm',
      text: '🔊 音效',
      onclick: () => {
        const nextMuted = !audio?.isMuted();
        audio?.setMuted(nextMuted);
        controller.updateSettings({ muted: nextMuted });
      },
    });
    const pauseBtn = el('button', {
      className: 'riso-btn riso-btn-sm riso-btn-primary',
      text: '⏸ 暂停',
      onclick: () => { audio?.play('ui_click'); openPauseMenu(); },
    });

    const controlStrip = el('div', { className: 'combat-controls' }, [
      el('div', { style: { display: 'flex', gap: '6px' } }, [autoMoveBtn, speedBtn]),
      el('div', { style: { display: 'flex', gap: '6px' } }, [muteBtn, pauseBtn]),
    ]);

    const arenaCol = el('div', { className: 'arena-col' }, [hudTop, bossBarEl, stageEl, controlStrip]);

    // Mobile narrow-viewport tabs
    const mobileTabs = el('div', { className: 'combat-mobile-tabs' }, [
      el('button', {
        className: 'tab-btn is-active',
        text: '背包 · 宝石',
        onclick: (e) => {
          mobileTab = 'bag';
          sideCol.dataset.mobileTab = 'bag';
          mobileTabs.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('is-active'));
          e.currentTarget.classList.add('is-active');
        },
      }),
      el('button', {
        className: 'tab-btn',
        text: '充能槽 · 队列',
        onclick: (e) => {
          mobileTab = 'stack';
          sideCol.dataset.mobileTab = 'stack';
          mobileTabs.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('is-active'));
          e.currentTarget.classList.add('is-active');
        },
      }),
    ]);

    // Right 100% READ-ONLY Column
    const expandBadgeEl = el('span', { className: 'riso-badge mono', style: { fontSize: '10.5px' }, text: '可扩充 0' });
    const miniBagWrap = el('div', { className: 'mini-bag-wrap' });
    const gemMiniCol = el('div', { className: 'gem-sockets-mini' });
    const stashSummaryEl = el('div', { className: 'muted', style: { fontSize: '11px', fontWeight: '700' }, text: '暂存 0/8 · 遗物×0' });

    const bagClickBox = el('div', {
      className: 'combat-readonly-bag',
      title: '战斗中 100% 只读；点击暂停打开检视抽屉',
      onclick: () => openPausedBagInspect(),
    }, [miniBagWrap, gemMiniCol]);

    const bagSection = el('div', { className: 'side-card combat-bag-section' }, [
      el('div', { className: 'side-card-head' }, [
        el('span', { text: '背包 · 只读' }),
        expandBadgeEl,
      ]),
      bagClickBox,
      el('div', {
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' },
        onclick: () => openPausedBagInspect(),
      }, [stashSummaryEl, el('span', { className: 'text-hero', style: { fontSize: '11px', fontWeight: '800' }, text: '星标·晶石 ›' })]),
    ]);

    const stackHeaderCounts = el('span', { className: 'mono', style: { fontSize: '11px' }, text: '常驻 1 · 临时 0' });
    const bondBadgesEl = el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } });
    const slotStackEl = el('div', { className: 'slot-stack' });
    const waitingStripEl = el('div', {
      className: 'queue-strip',
      style: { cursor: 'pointer' },
      title: '点击暂停查看完整等待队列',
      onclick: () => openPausedQueueInspect(),
    });
    const rechargeStripEl = el('div', { className: 'queue-strip' });

    const stackSection = el('div', { className: 'side-card combat-stack-section', style: { flex: '1' } }, [
      el('div', { className: 'side-card-head' }, [
        el('span', { text: '充能槽栈（Bottom-First）' }),
        stackHeaderCounts,
      ]),
      bondBadgesEl,
      slotStackEl,
      el('div', { className: 'paper-panel', style: { padding: '5px 7px', display: 'flex', flexDirection: 'column', gap: '4px' } }, [
        el('div', { className: 'muted', style: { fontSize: '10.5px', fontWeight: '700' }, text: '等待队列（队头 → 队尾）：' }),
        waitingStripEl,
      ]),
      el('div', { className: 'paper-panel', style: { padding: '5px 7px', display: 'flex', flexDirection: 'column', gap: '4px' } }, [
        el('div', { className: 'muted', style: { fontSize: '10.5px', fontWeight: '700' }, text: '回队冷却区：' }),
        rechargeStripEl,
      ]),
      el('button', {
        className: 'riso-btn riso-btn-sm',
        style: { marginTop: 'auto', width: '100%' },
        text: '📊 战斗统计',
        onclick: () => openPausedBattleStats(),
      }),
    ]);

    const sideCol = el('div', { className: 'combat-side thin-scroll', dataset: { mobileTab } }, [bagSection, stackSection]);

    root = el('div', { className: 'screen combat-screen' }, [arenaCol, mobileTabs, sideCol]);
    container.appendChild(root);

    refs = {
      heroNameEl, soulChipsEl, reviveBadgeEl, hpFillEl, hpShieldEl, hpTextEl,
      waveTitleEl, diffClockEl, dFillEl, goalTextEl, goldTextEl, chestBadgeEl,
      bossBarEl, bossNameEl, bossHpTxtEl, bossFillEl, pauseRibbonEl,
      autoMoveBtn, speedBtn, muteBtn, pauseBtn,
      expandBadgeEl, miniBagWrap, gemMiniCol, stashSummaryEl,
      stackHeaderCounts, bondBadgesEl, slotStackEl, waitingStripEl, rechargeStripEl,
    };

    update(state);
  }

  function bindJoystickEvents(stageEl) {
    const onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const renderer = ctx.getRenderer?.();
      if (renderer?.hitTestPortalButton?.(e.clientX, e.clientY)) {
        // Click on portal keycap triggers interact!
        ctx.triggerPortalInteract?.();
        return;
      }
      if (controller.getState().combat?.paused) return;
      const rect = stageEl.getBoundingClientRect();
      joyState = {
        active: true,
        pointerId: e.pointerId,
        ox: e.clientX - rect.left,
        oy: e.clientY - rect.top,
        dx: 0,
        dy: 0,
      };
      joyEl.style.left = `${joyState.ox}px`;
      joyEl.style.top = `${joyState.oy}px`;
      joyKnob.style.transform = 'translate(-50%, -50%)';
      joyEl.classList.add('is-active');
      stageEl.setPointerCapture?.(e.pointerId);
    };

    const onMove = (e) => {
      if (!joyState.active || e.pointerId !== joyState.pointerId) return;
      const rect = stageEl.getBoundingClientRect();
      const vx = (e.clientX - rect.left) - joyState.ox;
      const vy = (e.clientY - rect.top) - joyState.oy;
      const maxR = 42;
      const dist = Math.hypot(vx, vy);
      const scale = dist > maxR ? maxR / dist : 1;
      const cx = vx * scale;
      const cy = vy * scale;
      joyKnob.style.transform = `translate(calc(-50% + ${cx}px), calc(-50% + ${cy}px))`;
      joyState.dx = dist > 6 ? cx / maxR : 0;
      joyState.dy = dist > 6 ? cy / maxR : 0;
    };

    const onUp = (e) => {
      if (e.pointerId !== undefined && joyState.pointerId !== e.pointerId) return;
      clearJoystick();
    };

    stageEl.addEventListener('pointerdown', onDown);
    stageEl.addEventListener('pointermove', onMove);
    stageEl.addEventListener('pointerup', onUp);
    stageEl.addEventListener('pointercancel', onUp);
  }

  function clearJoystick() {
    joyState.active = false;
    joyState.pointerId = null;
    joyState.dx = 0;
    joyState.dy = 0;
    if (joyEl) joyEl.classList.remove('is-active');
  }

  function update(state) {
    if (!root) return;
    const run = state.run || {};
    const combat = state.combat || {};
    const player = combat.player || {};
    const stats = run.statsSnapshot || combat.stats || run.computedStats || {};
    const maxHp = Math.max(1, Math.round(player.maxHp ?? stats.maxHp ?? 120));
    const curHp = Math.max(0, Math.round(player.hp ?? player.currentHp ?? run.currentHp ?? maxHp));
    const shield = Math.max(0, Math.round(player.shield ?? player.currentShield ?? 0));

    // Hero HP & Shield
    const hpPct = Math.min(100, (curHp / maxHp) * 100);
    const shPct = Math.min(100, (shield / maxHp) * 100);
    refs.hpFillEl.style.width = `${hpPct}%`;
    refs.hpShieldEl.style.width = `${shPct}%`;
    refs.hpTextEl.textContent = shield > 0 ? `${curHp}/${maxHp} (+${shield})` : `${curHp}/${maxHp}`;

    // Soul links & S05 revive badge
    const links = (run.soulLinkIds || []).filter(Boolean);
    refs.soulChipsEl.textContent = '';
    links.forEach((id) => {
      refs.soulChipsEl.appendChild(el('span', { className: 'riso-badge riso-badge-summon', style: { fontSize: '9.5px', padding: '0 4px' }, text: lookupHeroDef(data, id)?.name?.slice(0, 2) || id }));
    });
    const revives = run.revivesLeft ?? player.revivesLeft ?? 0;
    refs.reviveBadgeEl.style.display = revives > 0 ? 'inline-flex' : 'none';
    refs.reviveBadgeEl.textContent = `苏生×${revives}`;

    // Wave, clock, D bar, portal goal
    const totalWaves = run.totalWaves || (run.modeId === 'standard_15' ? 15 : 10);
    const wave = combat.wave || run.currentWave || (run.clearedWaves || 0) + 1;
    const diffId = run.difficultyId || run.difficulty || 1;
    const elapsed = combat.elapsedCombatSec ?? run.elapsedCombatSec ?? 0;
    const curD = combat.currentD ?? (diffId + elapsed / 300);

    refs.waveTitleEl.textContent = `第 ${wave} / ${totalWaves} 关`;
    refs.diffClockEl.textContent = `难${diffId} · ${formatClock(elapsed)} · D=${curD.toFixed(2)}`;
    refs.dFillEl.style.width = `${Math.min(100, ((curD - 1) / 5) * 100)}%`;

    const portalState = combat.portal?.state || combat.portalState || PORTAL_STATES.DORMANT;
    const kills = combat.waveKills ?? combat.kills ?? 0;
    const killTarget = combat.killTarget ?? 30;
    const interactKey = keyCodeLabel(state.settings?.keybindings?.interactPortal || DEFAULT_KEYBINDINGS.interactPortal);
    if (portalState === PORTAL_STATES.PORTAL_OPEN) {
      refs.goalTextEl.textContent = `传送门已开启 · 前往中央按 [${interactKey}] 进门过关`;
      refs.goalTextEl.style.color = '#0F766E';
    } else if (portalState === PORTAL_STATES.SUMMON_READY) {
      refs.goalTextEl.textContent = `召唤已就绪 · 前往中央按 [${interactKey}] 召唤首领`;
      refs.goalTextEl.style.color = '#B45309';
    } else if (portalState === PORTAL_STATES.BOSS_ACTIVE) {
      refs.goalTextEl.textContent = `讨伐首领中（击败后开启传送门）`;
      refs.goalTextEl.style.color = '#9F1239';
    } else {
      refs.goalTextEl.textContent = `本关击杀 ${kills} / ${killTarget}${combat.isBossWave ? '（达标中央召唤首领）' : ''}`;
      refs.goalTextEl.style.color = '';
    }

    // Gold & Wave Chests
    const gold = run.gold ?? combat.gold ?? 0;
    const waveChests = (combat.waveChests ?? combat.collectedChests?.length ?? 0);
    refs.goldTextEl.textContent = `💰 ${gold}`;
    refs.chestBadgeEl.textContent = `📦 ×${waveChests}`;
    if (waveChests > lastChestCount) {
      refs.chestBadgeEl.classList.remove('is-bump');
      void refs.chestBadgeEl.offsetWidth;
      refs.chestBadgeEl.classList.add('is-bump');
      audio?.play('chest_pickup');
    }
    lastChestCount = waveChests;

    // Boss HP Bar
    const boss = combat.boss || (combat.enemies || combat.monsters || []).find((e) => e.isBoss || e.kind === 'boss');
    if (boss && (boss.hp ?? boss.currentHp ?? 0) > 0) {
      const bMax = Math.max(1, boss.maxHp || 1);
      const bCur = Math.max(0, boss.hp ?? boss.currentHp ?? 0);
      refs.bossBarEl.style.display = 'block';
      refs.bossNameEl.textContent = boss.name || '关底首领';
      refs.bossHpTxtEl.textContent = `${Math.round(bCur)} / ${Math.round(bMax)}`;
      refs.bossFillEl.style.width = `${(bCur / bMax) * 100}%`;
    } else {
      refs.bossBarEl.style.display = 'none';
    }

    // Pause ribbon & Controls
    refs.pauseRibbonEl.style.display = combat.paused ? 'block' : 'none';
    refs.autoMoveBtn.textContent = `自动走位：${combat.autoMove !== false ? '开' : '关'}`;
    refs.autoMoveBtn.classList.toggle('is-active', combat.autoMove !== false);
    refs.speedBtn.textContent = `${combat.speed || 1}×`;
    refs.muteBtn.textContent = audio?.isMuted() ? '🔇 静音' : '🔊 音效';

    // Backpack read-only section (only rebuild DOM when signature changes)
    const inv = run.inventory || {};
    const pendingExp = inv.pendingExpansions ?? run.pendingExpansions ?? 0;
    const expProg = inv.expansionKillProgress ?? 0;
    const expNeed = inv.expansionNextThreshold ?? GAME_CONFIG.EXPANSION_BASE_THRESHOLD;
    const lockedCount = inv.lockedCellsCount ?? 0;
    refs.expandBadgeEl.textContent = lockedCount <= 0
      ? '背包已满'
      : `可扩充 ${pendingExp} · 下次 ${expProg}/${expNeed}`;

    const stashItems = inv.stashItems || [];
    const stashCap = (inv.stashCols || GAME_CONFIG.BASE_STASH_COLS) * (inv.stashRows || GAME_CONFIG.STASH_ROWS);
    const relicCount = stashItems.filter((it) => lookupItemDef(data, it.defId)?.category === 'relic').length;
    refs.stashSummaryEl.textContent = `暂存 ${stashItems.length}/${stashCap} · 遗物×${relicCount}`;

    const gems = inv.gemSockets || [null, null, null];
    const bagSig = `${(inv.items || []).map((i) => `${i.instanceId}@${i.x},${i.y},${i.rot}`).join('|')}__${gems.map((g) => g ? `${g.defId}:${g.totalExp}` : '_').join(',')}`;
    if (bagSig !== lastBagSignature) {
      lastBagSignature = bagSig;
      renderReadonlyBagMini(inv, gems);
    }

    // Charge Slot Stack & Queues
    renderSlotStack(run, combat);
  }

  function renderReadonlyBagMini(inv, gems) {
    clear(refs.miniBagWrap);
    const cells = [];
    for (const it of inv.items || []) {
      const def = lookupItemDef(data, it.defId);
      cells.push({ x: it.x, y: it.y, defId: it.defId, tier: def?.tier || 1, category: def?.category });
    }
    const svgWrap = el('div', { html: safeMiniGridSvg(cells, { cols: inv.cols || 8, rows: inv.rows || 6, cellSize: 22 }) });
    refs.miniBagWrap.appendChild(svgWrap);

    clear(refs.gemMiniCol);
    for (let i = 0; i < 3; i++) {
      const g = gems[i];
      if (!g) {
        refs.gemMiniCol.appendChild(el('div', { className: 'gem-socket-chip muted', text: `槽${i + 1} 空` }));
      } else {
        const gType = g.type || g.gemType || g.defId?.replace(/^gem_/, '');
        const gInfo = DESIGN_TOKENS.gems[gType] || { name: gType };
        const chip = el('div', { className: 'gem-socket-chip is-filled' }, [
          el('span', { html: safeIcon('gem', gType, { size: 18, level: g.level || 1 }) }),
          el('span', { text: `${gInfo.name} Lv${g.level || 1}` }),
        ]);
        const def = lookupItemDef(data, g.defId || `gem_${gType}`);
        if (def) bindTooltip(chip, () => buildItemTooltipHtml(def, { instance: g }));
        refs.gemMiniCol.appendChild(chip);
      }
    }
  }

  function renderSlotStack(run, combat) {
    const queueState = run.queue || combat.queue || {};
    const slots = queueState.slots || queueState.activeSlots || [];
    const permCount = slots.filter((s) => !s.isTemporary && !s.temp).length;
    const tempCount = slots.filter((s) => s.isTemporary || s.temp).length;
    refs.stackHeaderCounts.textContent = `常驻 ${permCount} · 临时 ${tempCount}`;

    // Find bottom-most ready slot (Bottom-First!)
    let bottomReadyIdx = -1;
    for (let i = slots.length - 1; i >= 0; i--) {
      const sl = slots[i];
      const maxE = Math.max(0.01, sl.energyCost ?? sl.maxEnergy ?? 1);
      const curE = sl.energy ?? 0;
      if (sl.skill && curE >= maxE) {
        bottomReadyIdx = i;
        break;
      }
    }

    // Active skill bonds
    const bonds = queueState.activeBonds || run.activeBonds || [];
    clear(refs.bondBadgesEl);
    for (const b of bonds) {
      if ((b.level || 0) <= 0) continue;
      const sc = DESIGN_TOKENS.schools[b.school] || DESIGN_TOKENS.schools.arcane;
      const roman = ['','Ⅰ','Ⅱ','Ⅲ','Ⅳ'][b.level] || b.level;
      refs.bondBadgesEl.appendChild(el('span', {
        className: 'riso-badge',
        style: { color: sc.ink, background: sc.bg, borderColor: sc.ink, fontSize: '10px' },
        text: `${sc.name} ${roman}重`,
      }));
    }

    // Render stack cards
    const stackSig = slots.map((s, i) => `${s.slotId || i}:${s.skill?.skillId || s.skill?.id || '_'}:${Math.floor(s.energy || 0)}:${s.usesLeft ?? ''}:${i === bottomReadyIdx ? 'F' : ''}`).join('|') + `__${highlightedSlotBadge}`;
    if (stackSig !== lastStackSignature) {
      lastStackSignature = stackSig;
      clear(refs.slotStackEl);
      slots.forEach((sl, idx) => {
        const isTemp = Boolean(sl.isTemporary || sl.temp);
        const isBottomReady = idx === bottomReadyIdx;
        const badgeIdx = sl.badgeIndex ?? idx;
        const badge = DESIGN_TOKENS.slotBadges[badgeIdx % DESIGN_TOKENS.slotBadges.length];
        const sk = sl.skill;
        const skDef = sk ? lookupSkillDef(data, sk.skillId || sk.defId || sk.id) : null;
        const maxE = Math.max(1, sl.energyCost ?? skDef?.energyCost ?? 20);
        const curE = Math.min(maxE, sl.energy || 0);
        const pct = sk ? (curE / maxE) * 100 : 0;

        const card = el('div', {
          className: `slot-card ${isTemp ? 'is-temp' : ''} ${isBottomReady ? 'is-bottom-ready' : ''} ${!sk ? 'is-idle' : ''} ${highlightedSlotBadge === badgeIdx ? 'is-linked-highlight' : ''}`,
          onclick: () => openPausedQueueInspect(),
        }, [
          el('div', { className: 'slot-card-row' }, [
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 } }, [
              isTemp
                ? el('span', { className: 'slot-temp-badge', text: `临 · 余 ${sl.usesLeft ?? 1} 次` })
                : el('span', { className: 'slot-roman-badge', style: { color: badge.color, background: badge.bg }, text: badge.roman }),
              el('span', { style: { fontWeight: '800', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, text: skDef?.name || (sk ? sk.name : '待装牌 (idle)') }),
            ]),
            el('span', { className: 'mono', style: { fontSize: '10.5px', fontWeight: '700', flexShrink: 0 }, text: sk ? `${Math.floor(curE)}/${maxE}` : 'idle' }),
          ]),
          el('div', { className: 'slot-energy-track' }, [
            el('div', { className: `slot-energy-fill ${pct >= 100 ? 'is-ready' : ''}`, style: { width: `${pct}%` } }),
          ]),
          el('div', { className: 'slot-tags' }, [
            isBottomReady ? el('span', { className: 'slot-tag is-fire', text: '★ 优先点火' }) : null,
            sl.shrineInscription ? el('span', { className: 'slot-tag', text: sl.shrineInscription.name || '铭刻' }) : null,
            sl.chargeRateMult && sl.chargeRateMult > 1 ? el('span', { className: 'slot-tag', text: `×${sl.chargeRateMult} 充能` }) : null,
            sl.mode === 'fixed' ? el('span', { className: 'slot-tag', text: '固定 · 不入牌库' }) : null,
            sl.disableAutoCharge && sl.disableAttackCharge ? el('span', { className: 'slot-tag', text: '保底 1/s 渗流' })
              : sl.disableAutoCharge ? el('span', { className: 'slot-tag', text: '禁自动' })
                : sl.disableAttackCharge ? el('span', { className: 'slot-tag', text: '禁攻击' }) : null,
          ]),
        ]);

        if (skDef) bindTooltip(card, () => buildSkillTooltipHtml(skDef));
        refs.slotStackEl.appendChild(card);
      });
    }

    // Waiting queue strip
    const waiting = queueState.waiting || queueState.waitingQueue || [];
    clear(refs.waitingStripEl);
    if (!waiting.length) {
      refs.waitingStripEl.appendChild(el('span', { className: 'muted', text: '空' }));
    } else {
      waiting.slice(0, 4).forEach((entry, idx) => {
        const skId = entry.skillId || entry.defId || entry.id;
        const def = lookupSkillDef(data, skId);
        const chip = el('span', {
          className: `queue-chip tier-${def?.tier || 1}`,
          text: `${idx === 0 ? '▶ ' : ''}${def?.name || skId}`,
        });
        if (def) bindTooltip(chip, () => buildSkillTooltipHtml(def));
        refs.waitingStripEl.appendChild(chip);
      });
      if (waiting.length > 4) {
        refs.waitingStripEl.appendChild(el('span', { className: 'riso-badge mono', text: `+${waiting.length - 4}` }));
      }
    }

    // Recharge strip
    const recharging = (queueState.recharging || queueState.cooldownQueue || []).slice().sort((a, b) => (a.remainingSec || 0) - (b.remainingSec || 0));
    clear(refs.rechargeStripEl);
    if (!recharging.length) {
      refs.rechargeStripEl.appendChild(el('span', { className: 'muted', text: '无冷却中技能' }));
    } else {
      recharging.slice(0, 5).forEach((entry) => {
        const def = lookupSkillDef(data, entry.skillId || entry.defId || entry.id);
        refs.rechargeStripEl.appendChild(el('span', {
          className: 'riso-badge mono',
          style: { fontSize: '10.5px' },
          text: `${(def?.name || '').slice(0, 3)} ${(entry.remainingSec || 0).toFixed(1)}s`,
        }));
      });
    }
  }

  function openPausedStats() {
    const wasPaused = Boolean(controller.getState().combat?.paused);
    if (!wasPaused) controller.togglePause(true);
    const st = controller.getState();
    openStatsModal({
      stats: st.run?.computedStats || st.combat?.stats || {},
      breakdown: st.run?.statBreakdown || null,
      currentHp: st.combat?.player?.hp ?? st.run?.currentHp,
      maxHp: st.combat?.player?.maxHp ?? st.run?.computedStats?.maxHp,
      currentShield: st.combat?.player?.shield ?? 0,
      pausedBadge: true,
      onClose: () => { if (!wasPaused) controller.togglePause(false); },
    });
  }

  function openPausedBattleStats() {
    const wasPaused = Boolean(controller.getState().combat?.paused);
    if (!wasPaused) controller.togglePause(true);
    const st = controller.getState();
    openBattleStatsModal({
      run: st.run,
      combat: st.combat,
      data,
      pausedBadge: true,
      onClose: () => { if (!wasPaused) controller.togglePause(false); },
    });
  }

  function openPausedBagInspect() {
    const wasPaused = Boolean(controller.getState().combat?.paused);
    if (!wasPaused) controller.togglePause(true);
    const st = controller.getState();
    const inv = st.run?.inventory || {};
    const items = inv.items || [];
    const stash = inv.stashItems || [];
    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, [
      el('div', { className: 'notice-banner is-amber', text: '战中及其暂停态严格 100% 只读：不可移动、旋转、扩格、镶嵌或切换合成锁。' }),
      el('div', { style: { fontWeight: '800' }, text: `背包内物品 (${items.length})` }),
      el('div', { className: 'codex-grid' }, items.map((it) => {
        const def = lookupItemDef(data, it.defId);
        const card = el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('item', it.defId, { size: 28, tier: def?.tier || 1 }) }),
            el('div', {}, [el('b', { text: def?.name || it.defId }), el('div', { className: 'muted mono', style: { fontSize: '10.5px' }, text: `坐标 (${it.x},${it.y}) · 旋转 ${it.rot * 90}°` })]),
          ]),
          def?.description ? el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: def.description }) : null,
        ]);
        if (def) bindTooltip(card, () => buildItemTooltipHtml(def, { instance: it }));
        return card;
      })),
      el('div', { style: { fontWeight: '800' }, text: `固定格暂存区 (${stash.length})` }),
      stash.length
        ? el('div', { className: 'codex-grid' }, stash.map((it) => {
            const def = lookupItemDef(data, it.defId);
            return el('div', { className: 'paper-card-sm codex-card' }, [
              el('b', { text: `${def?.name || it.defId}` }),
              el('span', { className: 'riso-badge riso-badge-muted', text: def?.category === 'relic' ? '生效中' : def?.category === 'gem' ? '待镶嵌' : '未部署' }),
            ]);
          }))
        : el('div', { className: 'muted', text: '暂存区为空' }),
    ]);

    openModalDialog({
      title: '背包 · 暂存 · 三槽宝石（只读检视）',
      body,
      size: 'wide',
      pausedBadge: true,
      onClose: () => { if (!wasPaused) controller.togglePause(false); },
    });
  }

  function openPausedQueueInspect() {
    const wasPaused = Boolean(controller.getState().combat?.paused);
    if (!wasPaused) controller.togglePause(true);
    const st = controller.getState();
    const qs = st.run?.queue || st.combat?.queue || {};
    const waiting = qs.waiting || qs.waitingQueue || [];
    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
      el('div', { className: 'notice-banner is-indigo', text: '队列严格按出队先后只读显示，不可拖拽改序。' }),
      el('div', { className: 'codex-grid' }, waiting.map((entry, idx) => {
        const def = lookupSkillDef(data, entry.skillId || entry.defId || entry.id);
        return el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: `#${idx + 1} ${def?.name || entry.skillId}` }),
          el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: def?.description || '' }),
        ]);
      })),
    ]);
    openModalDialog({
      title: '完整等待队列（只读）',
      body,
      size: 'wide',
      pausedBadge: true,
      onClose: () => { if (!wasPaused) controller.togglePause(false); },
    });
  }

  function openPauseMenu() {
    if (pauseModalHandle) return;
    controller.togglePause(true);
    const st = controller.getState();
    const run = st.run || {};
    const cleared = run.clearedWaves || 0;
    const kills = st.combat?.validKills ?? run.validKills ?? 0;

    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
      el('button', { className: 'riso-btn riso-btn-primary', text: '▶ 继续战斗', onclick: () => { pauseModalHandle?.close(); controller.togglePause(false); } }),
      el('button', { className: 'riso-btn', text: '角色属性面板', onclick: () => openPausedStats() }),
      el('button', { className: 'riso-btn', text: '📊 战斗统计', onclick: () => openPausedBattleStats() }),
      el('button', { className: 'riso-btn', text: '⚙ 设置', onclick: () => { pauseModalHandle?.close(); onOpenSettings?.({ fromMainMenu: false }); } }),
      el('div', { style: { borderTop: '1.5px dashed rgba(30,36,43,0.25)', margin: '6px 0' } }),
      el('button', {
        className: 'riso-btn riso-btn-gold',
        text: '暂离回主菜单',
        onclick: async () => {
          const msg = cleared === 0
            ? '第 1 关尚未完成，暂离将不保留本局进度（0 星尘）。'
            : `将保留第 ${cleared} 关刚结束时的存档；当前第 ${cleared + 1} 关战斗进度不保存。`;
          const ok = await confirmDialog({ title: '暂离回主菜单', message: msg, confirmText: '确认暂离' });
          if (ok) {
            pauseModalHandle?.close();
            controller.leaveToMainMenu();
          }
        },
      }),
      el('button', {
        className: 'riso-btn riso-btn-danger',
        text: '放弃本局并结算',
        onclick: async () => {
          const lowKills = cleared === 0 && kills < 15;
          const msg = lowKills
            ? '当前未通过第 1 关且有效击杀不足 15，放弃本局将结算 0 星尘且不可恢复！'
            : '立即结束本局并按已过关进度结算秘仪星尘，存档将终结且不可恢复。';
          const ok = await confirmDialog({
            title: '放弃本局并结算',
            message: msg,
            confirmText: '确认放弃结算',
            danger: true,
            focusCancel: true,
          });
          if (ok) {
            pauseModalHandle?.close();
            controller.abandonRun();
          }
        },
      }),
    ]);

    pauseModalHandle = openModalDialog({
      title: '⏸ 暂停菜单',
      body,
      pausedBadge: true,
      closeOnBackdrop: false,
      onClose: () => { pauseModalHandle = null; },
    });
  }

  function destroy() {
    clearJoystick();
    pauseModalHandle?.close();
    pauseModalHandle = null;
    root = null;
    canvas = null;
  }

  return {
    mount,
    update,
    destroy,
    openPauseMenu,
    clearJoystick,
    getCanvas: () => canvas,
    getJoyVector: () => ({ x: joyState.dx, y: joyState.dy }),
  };
}

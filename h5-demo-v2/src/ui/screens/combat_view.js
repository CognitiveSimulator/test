/**
 * Combat View — Left Live Canvas (#field) + Right 100% READ-ONLY Column
 * Strictly aligned to live game_controller.js / combat.js / queue.js schemas.
 */

import { DEFAULT_KEYBINDINGS, GAME_CONFIG, PORTAL_STATES, gemProgressInfo } from '../../core/contracts.js';
import { DESIGN_TOKENS } from '../../theme/design_tokens.js';
import {
  el,
  clear,
  safeIcon,
  safeMiniGridSvg,
  formatClock,
  keyCodeLabel,
  lookupHeroDef,
  lookupItemDef,
  lookupSkillDef,
  gemTypeFromDefId,
  partitionInventoryItems,
  skillUidMap,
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
    const heroId = run.lineup?.primaryHeroId;
    const heroDef = lookupHeroDef(data, heroId);

    const heroAvatar = el('div', { className: 'hud-avatar', html: safeIcon('hero', heroId, { size: 30 }) });
    const heroNameEl = el('span', { style: { fontWeight: '900', fontSize: '12.5px' }, text: heroDef?.shortName || heroDef?.name || '代行者' });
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

    canvas = el('canvas', { id: 'field' });
    joyKnob = el('div', { id: 'joyKnob' });
    joyEl = el('div', { id: 'joy' }, [joyKnob]);
    const pauseRibbonEl = el('div', { className: 'arena-pause-ribbon', style: { display: 'none' }, text: '战斗已暂停' });

    const stageEl = el('div', { className: 'arena-stage' }, [canvas, joyEl, pauseRibbonEl]);
    bindJoystickEvents(stageEl);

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
        controller.updateSettings({ audio: { muted: nextMuted } });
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
    const header = run.runHeader || {};
    const combat = state.combat || {};
    const player = combat.player || {};
    const stats = run.stats || {};
    const maxHp = Math.max(1, Math.round(player.maxHp ?? stats.maxHp ?? 120));
    const curHp = Math.max(0, Math.round(player.currentHp ?? maxHp));
    const shield = Math.max(0, Math.round(player.currentShield ?? 0));

    const hpPct = Math.min(100, (curHp / maxHp) * 100);
    const shPct = Math.min(100, (shield / maxHp) * 100);
    refs.hpFillEl.style.width = `${hpPct}%`;
    refs.hpShieldEl.style.width = `${shPct}%`;
    refs.hpTextEl.textContent = shield > 0 ? `${curHp}/${maxHp} (+${shield})` : `${curHp}/${maxHp}`;

    const links = (run.lineup?.soulLinkHeroIds || []).filter(Boolean);
    refs.soulChipsEl.textContent = '';
    links.forEach((id) => {
      const h = lookupHeroDef(data, id);
      refs.soulChipsEl.appendChild(el('span', { className: 'riso-badge riso-badge-summon', style: { fontSize: '9.5px', padding: '0 4px' }, text: h?.shortName || h?.name?.slice(0, 2) || id }));
    });
    const revives = player.revivesLeft ?? 0;
    refs.reviveBadgeEl.style.display = revives > 0 ? 'inline-flex' : 'none';
    refs.reviveBadgeEl.textContent = `苏生×${revives}`;

    const totalWaves = header.finalWave || (header.modeId === 'standard_15' ? 15 : 10);
    const wave = combat.wave || header.nextWave || (header.clearedWaves || 0) + 1;
    const diffId = header.difficultyId || 1;
    const elapsed = combat.elapsedCombatSec ?? ((header.elapsedCombatTicks || 0) / 60);
    const curD = combat.currentDifficultyD ?? (diffId + elapsed / 300);

    refs.waveTitleEl.textContent = `第 ${wave} / ${totalWaves} 关`;
    refs.diffClockEl.textContent = `难${diffId} · ${formatClock(elapsed)} · D=${curD.toFixed(2)}`;
    refs.dFillEl.style.width = `${Math.min(100, ((curD - 1) / 5) * 100)}%`;

    const portalState = combat.portal?.state || PORTAL_STATES.DORMANT;
    const kills = combat.waveKills ?? 0;
    const killTarget = combat.killTarget ?? 30;
    const interactKey = keyCodeLabel(state.settings?.keybindings?.interactPortal || DEFAULT_KEYBINDINGS.interactPortal);
    if (portalState === PORTAL_STATES.PORTAL_OPEN) {
      refs.goalTextEl.textContent = `传送门已开启 · 前往中央按 [${interactKey}] 进门过关`;
      refs.goalTextEl.style.color = '#0F766E';
    } else if (portalState === PORTAL_STATES.SUMMON_READY) {
      refs.goalTextEl.textContent = `召唤已就绪 · 前往中央按 [${interactKey}] 召唤首领`;
      refs.goalTextEl.style.color = '#B45309';
    } else if (portalState === PORTAL_STATES.BOSS_ACTIVE) {
      refs.goalTextEl.textContent = '讨伐首领中（击败后开启传送门）';
      refs.goalTextEl.style.color = '#9F1239';
    } else {
      const isBossWave = Boolean(combat.bossWave || wave === 10 || wave === 15);
      refs.goalTextEl.textContent = `本关击杀 ${kills} / ${killTarget}${isBossWave ? '（达标中央召唤首领）' : ''}`;
      refs.goalTextEl.style.color = '';
    }

    const gold = run.economyState?.currentGold ?? 0;
    const waveChests = combat.chestCountThisWave ?? 0;
    refs.goldTextEl.textContent = `💰 ${gold}`;
    refs.chestBadgeEl.textContent = `📦 ×${waveChests}`;
    if (waveChests > lastChestCount) {
      refs.chestBadgeEl.classList.remove('is-bump');
      void refs.chestBadgeEl.offsetWidth;
      refs.chestBadgeEl.classList.add('is-bump');
    }
    lastChestCount = waveChests;

    const boss = combat.boss || (combat.enemies || []).find((e) => e.rank === 'boss');
    if (boss && (boss.currentHp ?? boss.hp ?? 0) > 0) {
      const bMax = Math.max(1, boss.maxHp || 1);
      const bCur = Math.max(0, boss.currentHp ?? boss.hp ?? 0);
      refs.bossBarEl.style.display = 'block';
      refs.bossNameEl.textContent = boss.name || '关底首领';
      refs.bossHpTxtEl.textContent = `${Math.round(bCur)} / ${Math.round(bMax)}`;
      refs.bossFillEl.style.width = `${(bCur / bMax) * 100}%`;
    } else {
      refs.bossBarEl.style.display = 'none';
    }

    refs.pauseRibbonEl.style.display = combat.paused ? 'block' : 'none';
    refs.autoMoveBtn.textContent = `自动走位：${combat.autoMove !== false ? '开' : '关'}`;
    refs.autoMoveBtn.classList.toggle('is-active', combat.autoMove !== false);
    refs.speedBtn.textContent = `${combat.speed || 1}×`;
    refs.muteBtn.textContent = audio?.isMuted() ? '🔇 静音' : '🔊 音效';

    // Read-only inventory
    const inv = run.inventoryState || {};
    const exp = inv.expansion || { pending: 0, progress: 0, baseThreshold: 10, stepIncrement: 2, earned: 0 };
    const nextThr = (exp.baseThreshold ?? 10) + (exp.stepIncrement ?? 2) * (exp.earned ?? 0);
    const totalCells = (inv.backpackCols || 8) * (inv.backpackRows || 6);
    const lockedCount = Math.max(0, totalCells - (inv.unlockedCells?.length || 0));
    refs.expandBadgeEl.textContent = lockedCount <= 0
      ? '背包已满'
      : `可扩充 ${exp.pending || 0} · 下次 ${exp.progress || 0}/${nextThr}`;

    const part = partitionInventoryItems(inv);
    const stashCap = (inv.stashCols || GAME_CONFIG.BASE_STASH_COLS) * (inv.stashRows || GAME_CONFIG.STASH_ROWS);
    const relicCount = part.stash.filter((it) => (it.category || lookupItemDef(data, it.defId)?.category) === 'relic').length;
    refs.stashSummaryEl.textContent = `暂存 ${part.stash.length}/${stashCap} · 遗物×${relicCount}`;

    const bagSig = `${part.backpack.map((i) => `${i.instanceId}@${i.gridX},${i.gridY},${i.rotation}`).join('|')}__${part.gemSockets.map((g) => g ? `${g.defId}:${g.totalExp}` : '_').join(',')}`;
    if (bagSig !== lastBagSignature) {
      lastBagSignature = bagSig;
      renderReadonlyBagMini(inv, part);
    }

    renderSlotStack(run, combat);
  }

  function renderReadonlyBagMini(inv, part) {
    clear(refs.miniBagWrap);
    refs.miniBagWrap.appendChild(el('div', {
      html: safeMiniGridSvg({
        cols: inv.backpackCols || 8,
        rows: inv.backpackRows || 6,
        unlockedCells: inv.unlockedCells || [],
        items: part.backpack,
      }, { cellSize: 22 }),
    }));

    clear(refs.gemMiniCol);
    for (let i = 0; i < 3; i++) {
      const g = part.gemSockets[i];
      if (!g) {
        refs.gemMiniCol.appendChild(el('div', { className: 'gem-socket-chip muted', text: `槽${i + 1} 空` }));
      } else {
        const gType = gemTypeFromDefId(g.defId);
        const prog = gemProgressInfo(g.totalExp || 1);
        const gInfo = DESIGN_TOKENS.gems[gType] || { name: gType };
        const chip = el('div', { className: 'gem-socket-chip is-filled' }, [
          el('span', { html: safeIcon('gem', gType, { size: 18, level: prog.level }) }),
          el('span', { text: `${gInfo.name} Lv${prog.level}` }),
        ]);
        const def = lookupItemDef(data, g.defId);
        if (def) bindTooltip(chip, () => buildItemTooltipHtml(def, { instance: g }));
        refs.gemMiniCol.appendChild(chip);
      }
    }
  }

  function renderSlotStack(run) {
    const qState = run.skillQueueState || {};
    const slots = qState.activeSlotStack || [];
    const uidLookup = skillUidMap(qState);
    const permCount = slots.filter((s) => s.slotKind !== 'temporary').length;
    const tempCount = slots.length - permCount;
    refs.stackHeaderCounts.textContent = `常驻 ${permCount} · 临时 ${tempCount}`;

    const bottomReadyId = run.bottomReadySlotId || null;

    // Active skill bonds
    const bonds = run.skillBonds?.activeTierDefs || [];
    clear(refs.bondBadgesEl);
    for (const b of bonds) {
      const sc = DESIGN_TOKENS.schools[b.school] || DESIGN_TOKENS.schools.arcane;
      const roman = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][b.level || 1] || b.level;
      refs.bondBadgesEl.appendChild(el('span', {
        className: 'riso-badge',
        style: { color: sc.ink, background: sc.bg, borderColor: sc.ink, fontSize: '10px' },
        text: `${sc.name} ${roman}重`,
      }));
    }

    const stackSig = slots.map((s) => {
      const sk = s.currentSkillUid ? uidLookup.get(s.currentSkillUid) : null;
      return `${s.slotId}:${sk?.defId || '_'}:${Math.floor(s.currentEnergy || 0)}:${s.usesLeft ?? ''}:${s.slotId === bottomReadyId ? 'F' : ''}`;
    }).join('|') + `__${highlightedSlotBadge}`;

    if (stackSig !== lastStackSignature) {
      lastStackSignature = stackSig;
      clear(refs.slotStackEl);
      slots.forEach((sl, idx) => {
        const isTemp = sl.slotKind === 'temporary';
        const isBottomReady = bottomReadyId ? sl.slotId === bottomReadyId : sl.state === 'ready';
        const badgeIdx = Math.max(0, (sl.badgeIndex ?? (idx + 1)) - 1);
        const badge = DESIGN_TOKENS.slotBadges[badgeIdx % DESIGN_TOKENS.slotBadges.length];
        const skInst = sl.currentSkillUid ? uidLookup.get(sl.currentSkillUid) : null;
        const skDef = skInst ? lookupSkillDef(data, skInst.defId) : null;
        const slotStat = run.slotStats?.[sl.slotId] || {};
        const maxE = Math.max(1, Math.round(skDef ? (skDef.energyCost || 10) * (1 + (slotStat.slotEnergyCostPct || 0)) : 20));
        const curE = Math.min(maxE, sl.currentEnergy || 0);
        const pct = skDef ? (sl.state === 'ready' ? 100 : (curE / maxE) * 100) : 0;

        const card = el('div', {
          className: `slot-card ${isTemp ? 'is-temp' : ''} ${isBottomReady ? 'is-bottom-ready' : ''} ${!skDef ? 'is-idle' : ''} ${highlightedSlotBadge === badgeIdx ? 'is-linked-highlight' : ''}`,
          onclick: () => openPausedQueueInspect(),
        }, [
          el('div', { className: 'slot-card-row' }, [
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 } }, [
              isTemp
                ? el('span', { className: 'slot-temp-badge', text: `临 · 余 ${sl.usesLeft ?? 1} 次` })
                : el('span', { className: 'slot-roman-badge', style: { color: badge.color, background: badge.bg }, text: badge.roman }),
              el('span', { style: { fontWeight: '800', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, text: skDef?.name || '待装牌 (idle)' }),
            ]),
            el('span', { className: 'mono', style: { fontSize: '10.5px', fontWeight: '700', flexShrink: 0 }, text: skDef ? `${Math.floor(curE)}/${maxE}` : 'idle' }),
          ]),
          el('div', { className: 'slot-energy-track' }, [
            el('div', { className: `slot-energy-fill ${pct >= 100 ? 'is-ready' : ''}`, style: { width: `${pct}%` } }),
          ]),
          el('div', { className: 'slot-tags' }, [
            isBottomReady ? el('span', { className: 'slot-tag is-fire', text: '★ 优先点火' }) : null,
            sl.shrineInscription ? el('span', { className: 'slot-tag', text: sl.shrineInscription.name || '铭刻' }) : null,
            sl.chargeRateMult && sl.chargeRateMult > 1 ? el('span', { className: 'slot-tag', text: `×${sl.chargeRateMult} 充能` }) : null,
            sl.sourceMode === 'fixed' ? el('span', { className: 'slot-tag', text: '固定 · 不入牌库' }) : null,
            slotStat.disableAutoCharge && slotStat.disableAttackCharge ? el('span', { className: 'slot-tag', text: '保底 1/s 渗流' })
              : slotStat.disableAutoCharge ? el('span', { className: 'slot-tag', text: '禁自动' })
                : slotStat.disableAttackCharge ? el('span', { className: 'slot-tag', text: '禁攻击' }) : null,
          ]),
        ]);

        if (skDef) bindTooltip(card, () => buildSkillTooltipHtml(skDef));
        refs.slotStackEl.appendChild(card);
      });
    }

    // Waiting queue strip
    const waitingUids = qState.waitingQueueUids || [];
    clear(refs.waitingStripEl);
    if (!waitingUids.length) {
      refs.waitingStripEl.appendChild(el('span', { className: 'muted', text: '空' }));
    } else {
      waitingUids.slice(0, 4).forEach((uid, idx) => {
        const sk = uidLookup.get(uid);
        const def = sk ? lookupSkillDef(data, sk.defId) : null;
        const chip = el('span', {
          className: `queue-chip tier-${def?.tier || 1}`,
          text: `${idx === 0 ? '▶ ' : ''}${def?.name || uid}`,
        });
        if (def) bindTooltip(chip, () => buildSkillTooltipHtml(def));
        refs.waitingStripEl.appendChild(chip);
      });
      if (waitingUids.length > 4) {
        refs.waitingStripEl.appendChild(el('span', { className: 'riso-badge mono', text: `+${waitingUids.length - 4}` }));
      }
    }

    // Recharge strip
    const recharging = (qState.rechargingQueue || []).slice().sort((a, b) => (a.remainingSec || 0) - (b.remainingSec || 0));
    clear(refs.rechargeStripEl);
    if (!recharging.length) {
      refs.rechargeStripEl.appendChild(el('span', { className: 'muted', text: '无冷却中技能' }));
    } else {
      recharging.slice(0, 5).forEach((entry) => {
        const sk = uidLookup.get(entry.uid);
        const def = sk ? lookupSkillDef(data, sk.defId) : null;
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
      stats: st.run?.stats || {},
      breakdown: st.run?.statBreakdown || null,
      currentHp: st.combat?.player?.currentHp,
      maxHp: st.combat?.player?.maxHp ?? st.run?.stats?.maxHp,
      currentShield: st.combat?.player?.currentShield ?? 0,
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
    const part = partitionInventoryItems(st.run?.inventoryState);
    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, [
      el('div', { className: 'notice-banner is-amber', text: '战中及其暂停态严格 100% 只读：不可移动、旋转、扩格、镶嵌或切换合成锁。' }),
      el('div', { style: { fontWeight: '800' }, text: `背包内物品 (${part.backpack.length})` }),
      el('div', { className: 'codex-grid' }, part.backpack.map((it) => {
        const def = lookupItemDef(data, it.defId);
        const card = el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('item', it.defId, { size: 28, tier: def?.tier || 1 }) }),
            el('div', {}, [el('b', { text: def?.name || it.defId }), el('div', { className: 'muted mono', style: { fontSize: '10.5px' }, text: `坐标 (${it.gridX},${it.gridY}) · 旋转 ${it.rotation || 0}°` })]),
          ]),
          def?.description ? el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: def.description }) : null,
        ]);
        if (def) bindTooltip(card, () => buildItemTooltipHtml(def, { instance: it }));
        return card;
      })),
      el('div', { style: { fontWeight: '800' }, text: `固定格暂存区 (${part.stash.length})` }),
      part.stash.length
        ? el('div', { className: 'codex-grid' }, part.stash.map((it) => {
            const def = lookupItemDef(data, it.defId);
            return el('div', { className: 'paper-card-sm codex-card' }, [
              el('b', { text: def?.name || it.defId }),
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
    const qs = st.run?.skillQueueState || {};
    const uidLookup = skillUidMap(qs);
    const waiting = qs.waitingQueueUids || [];
    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
      el('div', { className: 'notice-banner is-indigo', text: '队列严格按出队先后只读显示，不可拖拽改序。' }),
      el('div', { className: 'codex-grid' }, waiting.map((uid, idx) => {
        const sk = uidLookup.get(uid);
        const def = sk ? lookupSkillDef(data, sk.defId) : null;
        return el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: `#${idx + 1} ${def?.name || uid}` }),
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
    const cleared = run.runHeader?.clearedWaves || 0;
    const kills = run.runTelemetry?.totalValidKills ?? st.combat?.waveKills ?? 0;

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

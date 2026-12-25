/**
 * Lobby / Preparation Hall (Aligned 100% to live game_controller.js & DATA_REGISTRY schemas)
 */

import { DIFFICULTY_TABLE, GAME_SCREENS } from '../../core/contracts.js';
import {
  el,
  clear,
  safeIcon,
  safeMiniGridSvg,
  expandItemsToOccupiedCells,
  statLabel,
  formatStat,
  tierName,
  schoolName,
  lookupHeroDef,
  lookupSkillDef,
  confirmDialog,
  pushLocalToast,
} from '../components/shared.js';

export function renderLobbyScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  const screen = el('div', { className: 'screen' });
  const body = el('div', { className: 'lobby-body' });

  const renderContent = () => {
    const state = controller.getState();
    const meta = state.metaProfile || {};
    const lobby = state.lobby || {};
    const dust = meta.currencies?.astralDust ?? 0;
    const unlockedHeroes = new Set(meta.unlocks?.unlockedHeroIds || ['hero_astra', 'hero_vick', 'hero_baal']);
    const maxDiffUnlocked = meta.unlocks?.maxDifficultyUnlocked ?? 1;
    const unlockedSoulSlots = meta.unlocks?.soulLinkSlotsUnlocked ?? 0;
    const debugAll = Boolean(state.debugUnlockAll);

    const preview = controller.getLobbyPreview?.() || lobby.preview || {};
    const conflictObj = preview.conflicts || { hasConflict: false, conflicts: [] };
    const conflicts = Array.isArray(conflictObj) ? conflictObj : (conflictObj.conflicts || []);
    const hasConflict = Boolean(conflictObj.hasConflict || conflicts.length > 0);
    const selectedHeroId = lobby.primaryHeroId || data?.heroes?.[0]?.id || 'hero_astra';
    const selectedLinks = lobby.soulLinkHeroIds || [null, null];
    const selectedDiff = lobby.difficultyId || 1;
    const selectedMode = lobby.modeId || 'standard_15';

    const hasOldCheckpoint = Boolean(state.hasActiveCheckpoint && state.activeCheckpoint);

    clear(screen);
    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '← 主菜单',
          onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.MAIN_MENU); },
        }),
        el('div', { className: 'topbar-title', text: '出战准备大厅' }),
      ]),
      el('div', { className: 'topbar-group' }, [
        el('span', { className: 'riso-badge riso-badge-dust mono', text: `✦ 星尘 ${dust}` }),
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '秘仪星盘',
          onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.ASTROLABE); },
        }),
        el('label', { className: 'riso-btn riso-btn-sm', style: { cursor: 'pointer' } }, [
          el('input', {
            type: 'checkbox',
            checked: Boolean(meta.astrolabe?.disableInNextRun),
            onchange: () => {
              controller.toggleAstrolabeDisabled();
              renderContent();
            },
          }),
          '纯白板挑战',
        ]),
      ]),
    ]));

    clear(body);
    const leftCol = el('div', { className: 'lobby-col thin-scroll' });
    const rightCol = el('div', { className: 'lobby-col thin-scroll' });

    // Mode & Difficulty
    leftCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title' }, [
        el('span', { text: '1. 模式与难度' }),
        el('div', { style: { display: 'flex', gap: '6px' } }, [
          el('button', {
            className: `riso-btn riso-btn-sm ${selectedMode === 'm2_10' ? 'is-active' : ''}`,
            text: 'M2 10 关',
            onclick: () => { controller.setLobbyMode('m2_10'); audio?.play('ui_click'); renderContent(); },
          }),
          el('button', {
            className: `riso-btn riso-btn-sm ${selectedMode === 'standard_15' ? 'is-active' : ''}`,
            text: '标准 15 关',
            onclick: () => { controller.setLobbyMode('standard_15'); audio?.play('ui_click'); renderContent(); },
          }),
        ]),
      ]),
      el('div', { className: 'diff-cards-row' }, DIFFICULTY_TABLE.map((d) => {
        const unlocked = debugAll || d.id <= maxDiffUnlocked;
        const quotaStr = Object.values(d.bookQuota).join('/');
        return el('button', {
          className: `diff-card ${selectedDiff === d.id ? 'is-selected' : ''}`,
          disabled: !unlocked,
          onclick: () => { controller.setLobbyDifficulty(d.id); audio?.play('ui_click'); renderContent(); },
        }, [
          el('b', { text: `难度 ${d.id}` }),
          el('span', { className: 'muted', style: { fontSize: '10.5px' }, text: d.name }),
          el('span', { className: 'mono', style: { fontSize: '10px' }, text: `血×${d.hpMult} 攻×${d.atkMult}` }),
          el('span', { className: 'mono', style: { fontSize: '10px' }, text: `书 ${quotaStr}` }),
          el('span', { className: 'mono', style: { fontSize: '10px' }, text: `回${Math.round(d.interwaveHealPct * 100)}% 尘×${d.dustMult}` }),
        ]);
      })),
    ]));

    // Main Hero Roster
    leftCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title', text: '2. 选择主代行者（决定起始背包与装备）' }),
      el('div', { className: 'hero-roster-grid' }, (data?.heroes || []).map((h) => {
        const isUnlocked = debugAll || Boolean(h.isStarter || h.unlockedByDefault) || unlockedHeroes.has(h.id);
        const isSel = selectedHeroId === h.id;
        const buyout = h.buyoutDust ?? 0;
        const condText = typeof h.unlockCondition === 'string' ? h.unlockCondition : (h.unlockCondition?.text || '');
        return el('div', {
          className: `hero-card ${isSel ? 'is-selected' : ''} ${isUnlocked ? '' : 'is-locked'}`,
          onclick: () => {
            if (!isUnlocked) return;
            const res = controller.setLobbyHero(h.id);
            if (res?.ok === false) pushLocalToast(res.reasonText || res.reason, 'warn');
            else audio?.play('ui_click');
            renderContent();
          },
        }, [
          el('div', { className: 'hero-card-top' }, [
            el('div', { className: 'hero-card-icon', html: safeIcon('hero', h.id, { size: 30 }) }),
            el('div', {}, [
              el('div', { style: { fontWeight: '900' }, text: h.name }),
              isSel ? el('span', { className: 'riso-badge riso-badge-ok', style: { fontSize: '9.5px' }, text: '已选' }) : null,
            ]),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '11px', lineHeight: '1.35' }, text: h.talentSummary || h.description || '' }),
          !isUnlocked
            ? el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: 'auto' } }, [
                condText ? el('div', { className: 'muted', style: { fontSize: '10.5px' }, text: condText }) : null,
                buyout > 0
                  ? el('button', {
                      className: 'riso-btn riso-btn-sm riso-btn-gold',
                      disabled: dust < buyout,
                      text: dust >= buyout ? `花费 ${buyout} 星尘解锁` : `差 ${buyout - dust} 星尘`,
                      onclick: (e) => {
                        e.stopPropagation();
                        const res = controller.unlockHeroWithDust(h.id);
                        if (res?.ok === false) pushLocalToast(res.reasonText || res.reason || '解锁失败', 'warn');
                        else audio?.play('gem_inlay');
                        renderContent();
                      },
                    })
                  : null,
              ])
            : null,
        ]);
      })),
    ]));

    // Dual Soul-Link Slots
    leftCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title', text: '3. 双魂印链接（0～2 个，允许留空）' }),
      el('div', { className: 'soul-slots-row' }, [0, 1].map((slotIdx) => {
        const unlocked = debugAll || unlockedSoulSlots > slotIdx;
        const curLink = selectedLinks[slotIdx] || null;
        const otherLink = selectedLinks[1 - slotIdx] || null;
        const lockCond = slotIdx === 0
          ? '单局通过第 5 关 或 累计完成 2 局'
          : '首次通关 或 累计击败 2 只首领';
        return el('div', { className: `soul-slot-card ${curLink ? 'is-filled' : ''} ${unlocked ? '' : 'is-locked'}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: '800' } }, [
            el('span', { text: `魂印槽 ${slotIdx + 1}` }),
            el('span', { className: `riso-badge ${unlocked ? 'riso-badge-summon' : 'riso-badge-muted'}`, text: unlocked ? (curLink ? '已链接' : '空置') : '未解锁' }),
          ]),
          !unlocked
            ? el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: `解锁条件：${lockCond}` })
            : el('select', {
                className: 'riso-btn riso-btn-sm',
                style: { width: '100%' },
                onchange: (e) => {
                  const res = controller.setLobbySoulLink(slotIdx, e.target.value || null);
                  if (res?.ok === false) pushLocalToast(res.reasonText || res.reason, 'warn');
                  else audio?.play('ui_click');
                  renderContent();
                },
              }, [
                el('option', { value: '', text: '— 留空 —', selected: !curLink }),
                ...(data?.heroes || []).map((h) => {
                  const canPick = (debugAll || h.isStarter || h.unlockedByDefault || unlockedHeroes.has(h.id)) && h.id !== selectedHeroId && h.id !== otherLink;
                  return el('option', {
                    value: h.id,
                    text: `${h.name}${h.id === selectedHeroId ? '（主战）' : h.id === otherLink ? '（他槽已选）' : ''}`,
                    disabled: !canPick && h.id !== curLink,
                    selected: curLink === h.id,
                  });
                }),
              ]),
          curLink
            ? el('div', { className: 'secondary', style: { fontSize: '11px' }, text: lookupHeroDef(data, curLink)?.talentSummary || '' })
            : null,
        ]);
      })),
    ]));

    // Right Column: Conflict Banner, Merged Stats, Backpack Preview, Starter Deck, Seed & Confirm
    if (hasConflict) {
      rightCol.appendChild(el('div', { className: 'notice-banner is-red', style: { flexDirection: 'column', alignItems: 'flex-start', gap: '4px' } }, [
        el('b', { text: '⛔ 检测到 lockSourceTo 锁定冲突，无法出战！' }),
        ...conflicts.map((c) => el('div', { style: { fontSize: '12px' }, text: `• ${c.message || `${statLabel(c.stat || c.key)} 冲突`}` })),
      ]));
    }

    const merged = preview.stats || {};
    rightCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title', text: '合并起始面板预览' }),
      el('div', { className: 'stat-mini-grid mono' },
        ['maxHp', 'initShield', 'attackPower', 'spellPower', 'critRatePct', 'moveSpeed', 'attackCharge', 'autoCharge', 'cdHastePct', 'luck']
          .map((k) => el('div', { className: 'stat-mini-row' }, [
            el('span', { className: 'secondary', text: statLabel(k) }),
            el('b', { text: formatStat(k, merged[k] ?? 0) }),
          ]))),
    ]));

    const heroDef = preview.primaryHero || lookupHeroDef(data, selectedHeroId);
    const unlockedCells = preview.initialGrid?.unlockedCells || heroDef?.initialCells || [];
    const starterItems = (heroDef?.starterItems || []).map((si) => ({ ...si, gridX: si.x, gridY: si.y }));
    rightCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title', text: `起始背包与装备（${heroDef?.shortName || heroDef?.name || ''}）` }),
      unlockedCells.length
        ? el('div', {
            html: safeMiniGridSvg({
              cols: 8,
              rows: 6,
              unlockedCells,
              occupiedCells: expandItemsToOccupiedCells(starterItems, data),
            }, { cellSize: 22 }),
          })
        : el('div', { className: 'muted', text: heroDef?.gridShapeLabel || '默认起始网格' }),
    ]));

    const deck = preview.starterDeck || preview.initialDeck || [];
    rightCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { className: 'lobby-section-title', text: '最终 5 张起始牌预览' }),
      el('div', { className: 'deck-preview-list' },
        deck.length
          ? deck.map((card, i) => {
              const skId = typeof card === 'string' ? card : (card.defId || card.skillId || card.id);
              const def = lookupSkillDef(data, skId);
              return el('div', { className: 'deck-preview-row' }, [
                el('span', {}, [el('b', { className: 'mono', text: `#${i + 1} ` }), def?.name || skId]),
                el('div', { style: { display: 'flex', gap: '4px', alignItems: 'center' } }, [
                  def ? el('span', { className: `riso-badge tier-${def.tier}`, text: tierName(def.tier) }) : null,
                  def ? el('span', { className: 'riso-badge', text: schoolName(def.school) }) : null,
                ]),
              ]);
            })
          : el('div', { className: 'muted', text: '默认起始技能组' })),
      ...(preview.overriddenDeckMods || []).map((ov) =>
        el('div', { className: 'deck-preview-row is-overridden' }, [
          el('span', { text: `槽 #${(ov.slotIndex ?? 0) + 1}：${ov.label || ov.targetSkillId || ov.skillId}（${ov.sourceHeroName || ov.sourceName || ''}）` }),
          el('span', { className: 'riso-badge riso-badge-muted', text: '已被前序天赋覆盖' }),
        ])),
    ]));

    const seedInput = el('input', {
      type: 'text',
      placeholder: '留空自动生成随机种子',
      value: lobby.customSeedText || '',
      className: 'riso-btn riso-btn-sm mono',
      style: { width: '100%', textAlign: 'left', fontWeight: '500', cursor: 'text' },
      oninput: (e) => controller.setLobbyCustomSeed?.(e.target.value),
    });

    rightCol.appendChild(el('div', { className: 'paper-card lobby-section' }, [
      el('div', { style: { fontSize: '12px', fontWeight: '700' }, text: '可选自定义种子' }),
      seedInput,
      el('button', {
        className: 'riso-btn riso-btn-lg riso-btn-primary',
        style: { width: '100%' },
        disabled: hasConflict,
        text: hasConflict ? '存在锁值冲突 · 禁止出战' : '确认出战 · 第 1 关 ▶',
        onclick: async () => {
          if (hasOldCheckpoint) {
            const ok = await confirmDialog({
              title: '覆盖现有残局存档？',
              message: `当前挂有第 ${state.activeCheckpoint?.runHeader?.clearedWaves ?? 1} 关的未完残局。确认新开一局将覆盖旧残局且无法恢复。`,
              confirmText: '覆盖并出战',
              danger: true,
              focusCancel: true,
            });
            if (!ok) return;
          }
          audio?.play('portal_open');
          const res = controller.startNewRun({ forceReplaceOld: true });
          if (res?.ok === false) pushLocalToast(res.reasonText || res.reason || '无法出战', 'error');
        },
      }),
    ]));

    body.append(leftCol, rightCol);
    screen.appendChild(body);
  };

  renderContent();
  container.appendChild(screen);
}

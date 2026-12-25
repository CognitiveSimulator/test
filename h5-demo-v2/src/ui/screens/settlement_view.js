/**
 * Settlement & Battle Report Screen (Doc 18 §5.2 & §6.1)
 * Aligned to exact game_controller.js settlement schema.
 */

import {
  el,
  clear,
  lookupItemDef,
  getPieceCells,
  partitionInventoryItems,
  buildRunReportElement,
  buildItemTooltipHtml,
  bindTooltip,
  safeIcon,
  pushLocalToast,
} from '../components/shared.js';

function findFirstSpot(inv, def, data) {
  const part = partitionInventoryItems(inv);
  const tryGrid = (loc, cols, rows, list, unlockedSet) => {
    const cells = getPieceCells(def, 0);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let ok = true;
        for (const [cx, cy] of cells) {
          const wx = x + cx;
          const wy = y + cy;
          if (wx < 0 || wy < 0 || wx >= cols || wy >= rows) { ok = false; break; }
          if (unlockedSet && !unlockedSet.has(`${wx},${wy}`)) { ok = false; break; }
          for (const other of list) {
            const oDef = lookupItemDef(data, other.defId);
            if (!oDef) continue;
            for (const [ox, oy] of getPieceCells(oDef, other.rotation || 0)) {
              if (other.gridX + ox === wx && other.gridY + oy === wy) { ok = false; break; }
            }
            if (!ok) break;
          }
          if (!ok) break;
        }
        if (ok) return { targetLoc: loc, x, y, rot: 0 };
      }
    }
    return null;
  };
  const unlockedSet = new Set((inv.unlockedCells || []).map(([x, y]) => `${x},${y}`));
  return (
    tryGrid('backpack', inv.backpackCols || 8, inv.backpackRows || 6, part.backpack, unlockedSet) ||
    tryGrid('stash', inv.stashCols || 4, inv.stashRows || 2, part.stash, null)
  );
}

export function renderSettlementScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  const screen = el('div', { className: 'screen' });

  const renderContent = () => {
    clear(screen);
    const state = controller.getState();
    const settlement = state.settlement || {};
    const finalLoot = settlement.finalWaveLootList || [];
    const showingFinalLoot = Boolean(settlement.hasPendingFinalLoot && finalLoot.length > 0);

    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-title', text: showingFinalLoot ? '🎁 终局战利品列表（纯内存态）' : '本局战报与结算' }),
      showingFinalLoot
        ? el('button', {
            className: 'riso-btn riso-btn-primary',
            text: '前进 → 通关胜利结算',
            onclick: () => {
              audio?.play('portal_open');
              controller.finishFinalWaveLoot?.();
              renderContent();
            },
          })
        : null,
    ]));

    const scroll = el('div', { className: 'settlement-scroll thin-scroll' });

    if (showingFinalLoot) {
      const box = el('div', { className: 'paper-card settlement-card' }, [
        el('div', { className: 'notice-banner is-teal', text: '末关已通关并当场落盘结算！以下为末关拾取的纯内存战利品，可开启箱子以点亮图鉴并记入战报快照（无商店/无扩格/无秘境）。' }),
        el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
          finalLoot.map((entry) => {
            const def = lookupItemDef(data, entry.defId);
            const isChest = entry.kind === 'paid_chest';
            const cost = entry.lockedOpenCostGold ?? entry.cost ?? 0;
            const row = el('div', { className: `loot-row ${!isChest ? 'is-paid-ready' : ''}` }, [
              el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, [
                def ? el('span', { html: safeIcon('item', def.id, { size: 28, tier: def.tier || 1 }) }) : el('span', { text: '📦' }),
                el('div', {}, [
                  el('b', { text: entry.label || def?.name || '末关宝箱' }),
                  el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: isChest ? `锁定开启价 ${cost} 金` : '待放入背包/暂存' }),
                ]),
              ]),
              isChest
                ? el('button', {
                    className: 'riso-btn riso-btn-sm riso-btn-gold',
                    text: `开启 (${cost}金)`,
                    onclick: () => {
                      const res = controller.openLootChest?.(entry.entryId);
                      if (res?.ok === false) pushLocalToast(res.reasonText || res.reason || '开启失败', 'warn');
                      renderContent();
                    },
                  })
                : entry.kind === 'chest_three_choice'
                  ? el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                      (entry.candidateItemDefIds || []).map((cid) =>
                        el('button', {
                          className: 'riso-btn riso-btn-sm riso-btn-primary',
                          text: lookupItemDef(data, cid)?.name || cid,
                          onclick: () => { controller.pickChestThreeOption?.(entry.entryId, cid); renderContent(); },
                        })))
                  : el('button', {
                      className: 'riso-btn riso-btn-sm riso-btn-primary',
                      text: '收纳入袋',
                      onclick: () => {
                        const inv = controller.getState().run?.inventoryState;
                        const spot = inv && def ? findFirstSpot(inv, def, data) : null;
                        if (!spot) {
                          pushLocalToast('背包与暂存区已满，无法自动放入', 'warn');
                          return;
                        }
                        const res = controller.placeLootItem?.(entry.entryId, spot.targetLoc, spot.x, spot.y, spot.rot);
                        if (res?.ok === false) pushLocalToast(res.reasonText || res.reason || '放置失败', 'warn');
                        renderContent();
                      },
                    }),
            ]);
            if (def) bindTooltip(row, () => buildItemTooltipHtml(def));
            return row;
          })),
        el('div', { className: 'settlement-actions' }, [
          el('button', {
            className: 'riso-btn riso-btn-lg riso-btn-primary',
            text: '前进 → 通关胜利结算',
            onclick: () => {
              audio?.play('portal_open');
              controller.finishFinalWaveLoot?.();
              renderContent();
            },
          }),
        ]),
      ]);
      scroll.appendChild(box);
    } else {
      const card = el('div', { className: 'paper-card settlement-card' }, [
        buildRunReportElement({ report: settlement, data }),
        el('div', { className: 'settlement-actions' }, [
          el('button', {
            className: 'riso-btn riso-btn-lg riso-btn-primary',
            text: '再来一局（同阵容新种子）',
            onclick: () => {
              audio?.play('portal_open');
              controller.restartSameLineup();
            },
          }),
          el('button', {
            className: 'riso-btn riso-btn-lg',
            text: '调整出战（预填阵容）',
            onclick: () => {
              audio?.play('ui_click');
              controller.returnToLobbyFromSettlement();
            },
          }),
          el('button', {
            className: 'riso-btn riso-btn-lg riso-btn-gold',
            text: '返回主菜单',
            onclick: () => {
              audio?.play('ui_click');
              controller.returnToMainMenuFromSettlement();
            },
          }),
        ]),
      ]);
      scroll.appendChild(card);
    }

    screen.appendChild(scroll);
  };

  renderContent();
  container.appendChild(screen);
}

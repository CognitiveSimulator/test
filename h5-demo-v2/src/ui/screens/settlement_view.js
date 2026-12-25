/**
 * Settlement & Battle Report Screen (Doc 18 §5.2 & §6.1)
 * - Optional in-memory final-wave loot list when final wave had unclaimed chests
 * - Victory/Defeat report card with 5-part Stardust arithmetic formula
 * - Traceable lethal damage source (or "主动放弃结算")
 * - Read-only snapshot + 3 exit buttons (再来一局 / 调整出战 / 返回主菜单)
 */

import {
  el,
  clear,
  lookupItemDef,
  openModalDialog,
  buildRunReportElement,
  buildItemTooltipHtml,
  bindTooltip,
  safeIcon,
} from '../components/shared.js';

export function renderSettlementScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  const screen = el('div', { className: 'screen' });

  const renderContent = () => {
    clear(screen);
    const state = controller.getState();
    const settlement = state.settlement || {};
    const finalLoot = settlement.finalWaveLoot || settlement.pendingLoot || [];
    const showingFinalLoot = finalLoot.length > 0 && !settlement.finalLootDismissed;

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
            const def = lookupItemDef(data, entry.itemDefId || entry.defId);
            const row = el('div', { className: `loot-row ${entry.paid ? 'is-paid-ready' : ''}` }, [
              el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, [
                def ? el('span', { html: safeIcon('item', def.id, { size: 28, tier: def.tier || 1 }) }) : el('span', { text: '📦' }),
                el('div', {}, [
                  el('b', { text: entry.label || def?.name || '末关宝箱' }),
                  el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: entry.paid ? '已开启' : (entry.cost ? `开启花费 ${entry.cost} 金` : '免费待领') }),
                ]),
              ]),
              entry.kind === 'paid_chest' && !entry.paid
                ? el('button', {
                    className: 'riso-btn riso-btn-sm riso-btn-gold',
                    text: `开启 (${entry.cost || 0}金)`,
                    onclick: () => { controller.openLootChest?.(entry.id); renderContent(); },
                  })
                : el('button', {
                    className: 'riso-btn riso-btn-sm riso-btn-primary',
                    text: '收纳入袋',
                    onclick: () => { controller.placeLootItem?.(entry.id, 'auto', 0, 0, 0); renderContent(); },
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
      const report = settlement.report || settlement;
      const card = el('div', { className: 'paper-card settlement-card' }, [
        buildRunReportElement({ report, data }),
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

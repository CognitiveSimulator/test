/**
 * Main Menu — Sunlit Risograph Poster Title Screen
 * Aligned to exact game_controller.js getState() & save.js startupAlerts schemas.
 */

import { GAME_CONFIG, GAME_SCREENS } from '../../core/contracts.js';
import {
  el,
  safeIcon,
  lookupHeroDef,
  openModalDialog,
  pushLocalToast,
} from '../components/shared.js';

export function renderMainMenu(container, ctx) {
  const { controller, data, audio } = ctx;
  const state = controller.getState();
  const meta = state.metaProfile || {};
  const currencies = meta.currencies || {};
  const career = meta.careerStats || {};
  const hasCheckpoint = Boolean(state.hasActiveCheckpoint && state.activeCheckpoint);
  const cp = hasCheckpoint ? state.activeCheckpoint : null;

  const cpCleared = cp?.runHeader?.clearedWaves ?? 0;
  const cpHeroId = cp?.lineup?.primaryHeroId || null;
  const cpDiff = cp?.runHeader?.difficultyId ?? 1;
  const cpHeroName = cpHeroId ? (lookupHeroDef(data, cpHeroId)?.name || cpHeroId) : '';

  const continueBtn = el('button', {
    className: `riso-btn riso-btn-lg ${cp ? 'riso-btn-primary' : ''}`,
    disabled: !cp,
    onclick: () => {
      audio?.play('ui_click');
      const res = controller.continueSavedRun();
      if (res && (res.missingMod || res.reason === 'missing_mod_packs')) {
        showMissingModModal(res, ctx);
      } else if (res && res.ok === false) {
        pushLocalToast(res.reasonText || res.error || res.reason || '无法继续存档', 'error');
      }
    },
  }, [
    cp
      ? `继续游戏 · 第 ${cpCleared} 关已过`
      : '继续游戏（暂无可续存档）',
  ]);

  const newGameBtn = el('button', {
    className: `riso-btn riso-btn-lg ${cp ? '' : 'riso-btn-primary'}`,
    onclick: () => {
      audio?.play('ui_click');
      controller.goToScreen(GAME_SCREENS.LOBBY);
    },
  }, ['新游戏 · 出战大厅']);

  const dust = currencies.astralDust ?? 0;
  const totalPts = currencies.totalAchievementPts ?? 0;
  const spendPts = currencies.spendableAchievementPts ?? 0;
  const maxDiff = career.highestDifficultyCleared ?? 0;

  const posterSvg = `
    <svg class="menu-emblem-svg" viewBox="0 0 240 240" aria-hidden="true">
      <defs>
        <pattern id="menuHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="#E63946" stroke-width="1.6" stroke-opacity="0.35"/>
        </pattern>
      </defs>
      <circle cx="126" cy="126" r="90" fill="rgba(29,78,216,0.14)"/>
      <rect x="66" y="66" width="120" height="120" rx="14" transform="rotate(14 126 126)" fill="rgba(230,57,70,0.12)"/>
      <circle cx="120" cy="120" r="88" fill="#FAF6EE" stroke="#1E242B" stroke-width="3"/>
      <circle cx="120" cy="120" r="76" fill="none" stroke="#1E242B" stroke-width="1.5" stroke-dasharray="5 5"/>
      <polygon points="120,24 148,92 216,120 148,148 120,216 92,148 24,120 92,92" fill="#FEF3C7" stroke="#1E242B" stroke-width="2.5"/>
      <rect x="74" y="74" width="92" height="92" rx="10" transform="rotate(45 120 120)" fill="url(#menuHatch)" stroke="#1E242B" stroke-width="2.5"/>
      <circle cx="120" cy="120" r="34" fill="#1D4ED8" stroke="#1E242B" stroke-width="3"/>
      <polygon points="120,94 142,120 120,146 98,120" fill="#FAF6EE" stroke="#1E242B" stroke-width="2"/>
      <circle cx="120" cy="120" r="7" fill="#E63946"/>
      <line x1="120" y1="8" x2="120" y2="28" stroke="#1E242B" stroke-width="2"/>
      <line x1="120" y1="212" x2="120" y2="232" stroke="#1E242B" stroke-width="2"/>
      <line x1="8" y1="120" x2="28" y2="120" stroke="#1E242B" stroke-width="2"/>
      <line x1="212" y1="120" x2="232" y2="120" stroke="#1E242B" stroke-width="2"/>
    </svg>
  `;

  const screen = el('div', { className: 'screen menu-screen' }, [
    el('div', { className: 'menu-poster' }, [
      el('div', { className: 'menu-poster-art' }, [
        el('div', { className: 'menu-crop-mark menu-crop-tl' }),
        el('div', { className: 'menu-crop-mark menu-crop-tr' }),
        el('div', { className: 'menu-crop-mark menu-crop-bl' }),
        el('div', { className: 'menu-crop-mark menu-crop-br' }),
        el('div', { className: 'menu-edition-tag', text: `SUNLIT RISOGRAPH · v${GAME_CONFIG.APP_VERSION}` }),
        el('div', { className: 'menu-title-wrap' }, [
          el('div', { className: 'menu-title-en', text: 'PROJECT: ASTRAL RELIQUARY' }),
          el('h1', { className: 'menu-title', text: '代号：星界秘匣' }),
          el('p', { className: 'menu-subtitle', text: '日光孔版画 · 纸艺工坊版 ｜ 背包构筑 × 同步充能' }),
        ]),
        el('div', { html: posterSvg }),
        el('div', { className: 'menu-stats-strip' }, [
          el('span', { className: 'riso-badge riso-badge-dust mono', text: `✦ 星尘 ${dust}` }),
          el('span', { className: 'riso-badge riso-badge-gold mono', text: `印记 ${spendPts} / 总 ${totalPts}` }),
          el('span', { className: 'riso-badge mono', text: maxDiff > 0 ? `最高通关 难度 ${maxDiff}` : '尚未首通' }),
        ]),
      ]),

      el('div', { className: 'menu-actions-col' }, [
        continueBtn,
        el('div', {
          className: 'menu-continue-hint',
          text: cp
            ? `直达第 ${cpCleared} 关整备起点（${cpHeroName} / 难度 ${cpDiff}）`
            : '通过第 1 关后自动保存可续局',
        }),
        newGameBtn,

        el('div', { className: 'menu-sub-grid' }, [
          el('button', {
            className: 'riso-btn',
            onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.ASTROLABE); },
          }, [el('span', { html: safeIcon('ui', 'spark', { size: 16 }) }), '秘仪星盘']),
          el('button', {
            className: 'riso-btn',
            onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.GALLERY); },
          }, [el('span', { html: safeIcon('ui', 'seal', { size: 16 }) }), '秘藏馆']),
          el('button', {
            className: 'riso-btn',
            onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.CODEX); },
          }, [el('span', { html: safeIcon('ui', 'book', { size: 16 }) }), '图鉴与战报']),
          el('button', {
            className: 'riso-btn',
            onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.SETTINGS); },
          }, [el('span', { html: safeIcon('ui', 'lock', { size: 16 }) }), '设置']),
        ]),

        meta.astrolabe?.disableInNextRun
          ? el('div', { className: 'notice-banner is-amber', style: { marginTop: '6px' } }, [
              el('span', { text: '已开启「纯白板挑战」（新局停用星盘加成）' }),
            ])
          : null,

        el('div', { className: 'menu-footer-note' }, [
          el('span', { text: '全局单存档 · 战中只读 / 整备构筑' }),
          el('span', { className: 'mono', text: `Schema v${GAME_CONFIG.SAVE_SCHEMA_VERSION}` }),
        ]),
      ]),
    ]),
  ]);

  container.appendChild(screen);

  setTimeout(() => {
    if (cp) continueBtn.focus();
    else newGameBtn.focus();
  }, 20);

  const alerts = state.startupAlerts || [];
  if (alerts.length > 0) {
    showNextStartupAlert(alerts[0], ctx);
  }
}

function showNextStartupAlert(alert, ctx) {
  const { controller } = ctx;
  const type = alert.type || alert.kind || 'info';
  const titleMap = {
    downgrade_guard: '检测到更高版本存档（已保护）',
    astrolabe_reconciled: '秘仪星盘已随版本调谐（100% 退尘）',
    backup_rollback: '已从健康备份无感恢复存档',
    meta_tier4_rebuilt: '局外主档已从历史战报重建预览',
    pending_receipt_recovered: '已补发上次未完成的结算奖励',
    epoch_force_settled: '跨纪元残局已温和结算入账',
    missing_mod_packs: '检测到缺失玩法 Mod 包',
    missing_primary_hero_settled: '残局主战角色缺失，已自动结算',
    run_corrupt_isolated: '单局残局异常，已隔离保护',
    semantic_sanitized: '存档已自动完成局部清洗',
  };
  const title = alert.title || titleMap[type] || '存档提示';
  const buttons = [];
  let modalHandle = null;

  if (type === 'downgrade_guard' || type === 'version_downgrade') {
    buttons.push(el('button', {
      className: 'riso-btn',
      text: '导出当前存档备份',
      onclick: () => {
        const json = controller.exportSaveJson?.();
        if (json) downloadText(json, 'backup.astral.json');
      },
    }));
  } else if (type === 'astrolabe_reconciled' || type === 'astrolabe_refund') {
    buttons.push(el('button', {
      className: 'riso-btn riso-btn-accent',
      text: '前往秘仪星盘',
      onclick: () => {
        controller.dismissStartupAlert?.(alert.id);
        modalHandle?.close();
        controller.goToScreen(GAME_SCREENS.ASTROLABE);
      },
    }));
  }

  buttons.push(el('button', {
    className: 'riso-btn riso-btn-primary',
    text: alert.confirmText || '确认知晓',
    onclick: () => {
      controller.dismissStartupAlert?.(alert.id);
      modalHandle?.close();
    },
  }));

  modalHandle = openModalDialog({
    title,
    body: [
      el('p', { style: { margin: 0, lineHeight: '1.6' }, text: alert.message || alert.reasonText || '检测到存档状态变化，已执行安全处理。' }),
      alert.detail ? el('div', { className: 'paper-panel mono', style: { padding: '8px 10px', fontSize: '12px' }, text: alert.detail }) : null,
    ],
    footer: buttons,
    closeOnBackdrop: false,
  });
}

function showMissingModModal(res, ctx) {
  const { controller } = ctx;
  const missingNames = (res.missingMods || res.missingModIds || res.missingIds || []).join('、') || '未知内容包';
  let handle = null;
  handle = openModalDialog({
    title: '缺少玩法 Mod 包（非破坏拦截）',
    body: [
      el('p', { style: { margin: 0, lineHeight: '1.6' }, text: `当前残局引用了未启用的内容包：${missingNames}。未确认前绝不会修改原残局文件。` }),
    ],
    footer: [
      el('button', { className: 'riso-btn', text: '暂不继续，返回主菜单', onclick: () => handle?.close() }),
      res.canEnableLocally
        ? el('button', {
            className: 'riso-btn riso-btn-accent',
            text: '一键启用并继续',
            onclick: () => { handle?.close(); controller.continueSavedRun({ enableMissingMods: true }); },
          })
        : null,
      el('button', {
        className: 'riso-btn riso-btn-danger',
        text: '剥离缺失内容并退金继续',
        onclick: () => { handle?.close(); controller.continueSavedRun({ stripMissing: true }); },
      }),
    ].filter(Boolean),
    closeOnBackdrop: false,
  });
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

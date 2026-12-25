/**
 * Meta Sub-Screens:
 * 1. Astrolabe (4-quadrant interactive SVG geometric star-track, 20 nodes across 4 rings)
 * 2. Gallery (Achievements + Pure-Visual Cosmetics)
 * 3. Codex (5 Books + Recent 50-run History with filter & Copy Build Summary)
 * 4. Settings (Audio, Display, Keybind Remapper, Export/Import, Main-menu-only Career Reset)
 */

import { DEFAULT_KEYBINDINGS, GAME_SCREENS } from '../../core/contracts.js';
import { DESIGN_TOKENS } from '../../theme/design_tokens.js';
import {
  el,
  clear,
  safeIcon,
  formatClock,
  keyCodeLabel,
  tierName,
  schoolName,
  lookupHeroDef,
  maskedSynergyHint,
  confirmDialog,
  openModalDialog,
  buildRunReportElement,
  pushLocalToast,
} from '../components/shared.js';

const BRANCH_META = {
  S: { name: '命源', color: '#15803D', bg: '#DCFCE7', angleDeg: 225 },
  C: { name: '锋芒', color: '#DC2626', bg: '#FEE2E2', angleDeg: 315 },
  A: { name: '回路', color: '#1D4ED8', bg: '#DBEAFE', angleDeg: 135 },
  E: { name: '行商', color: '#B45309', bg: '#FEF3C7', angleDeg: 45 },
};

function getBranchKey(node) {
  const b = (node.branch || node.id?.[0] || 'S').toUpperCase();
  if (b.startsWith('SURV') || b === 'S' || b === 'LIFE') return 'S';
  if (b.startsWith('COM') || b.startsWith('OFF') || b === 'C') return 'C';
  if (b.startsWith('ARC') || b.startsWith('CIR') || b === 'A') return 'A';
  return 'E';
}

function getNodeLevel(meta, nodeId) {
  return meta?.astrolabe?.levels?.[nodeId] ?? meta?.astrolabeLevels?.[nodeId] ?? 0;
}

function getBranchTotal(nodes, meta, bKey) {
  return nodes
    .filter((n) => getBranchKey(n) === bKey)
    .reduce((sum, n) => sum + getNodeLevel(meta, n.id), 0);
}

function checkRingUnlocked(nodes, meta, node) {
  const ring = node.ring || 1;
  if (ring <= 1) return { ok: true, reason: '' };
  const bKey = getBranchKey(node);
  const bNodes = nodes.filter((n) => getBranchKey(n) === bKey);
  if (ring === 2) {
    const r1 = bNodes.filter((n) => (n.ring || 1) === 1).some((n) => getNodeLevel(meta, n.id) >= 1);
    return { ok: r1, reason: r1 ? '' : '需同轨 1 环 ≥ 1 级' };
  }
  const total = getBranchTotal(nodes, meta, bKey);
  if (ring === 3) return { ok: total >= 4, reason: total >= 4 ? '' : `需同轨累计 ≥ 4 级（当前 ${total}）` };
  return { ok: total >= 8, reason: total >= 8 ? '' : `需同轨累计 ≥ 8 级（当前 ${total}）` };
}

/* ==========================================================================
   1. ASTROLABE SCREEN
   ========================================================================== */
export function renderAstrolabeScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  const nodes = data?.astrolabeNodes || [];
  let selectedId = nodes[0]?.id || null;

  const screen = el('div', { className: 'screen' });
  const body = el('div', { className: 'meta-body' });

  const renderContent = () => {
    const state = controller.getState();
    const meta = state.metaProfile || {};
    const dust = meta.stardust ?? meta.dust ?? 0;
    const cp = meta.activeCheckpointSummary || (state.run && !state.run.terminated && state.run.clearedWaves >= 1 ? state.run : null);

    clear(screen);
    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '← 主菜单',
          onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.MAIN_MENU); },
        }),
        el('div', { className: 'topbar-title', text: '✦ 秘仪星盘' }),
      ]),
      el('div', { className: 'topbar-group' }, [
        el('span', { className: 'riso-badge riso-badge-dust mono', text: `星尘余额 ${dust}` }),
        el('label', { className: 'riso-btn riso-btn-sm', style: { cursor: 'pointer' } }, [
          el('input', {
            type: 'checkbox',
            checked: Boolean(meta.astrolabeDisabled),
            onchange: () => {
              audio?.play('ui_click');
              controller.toggleAstrolabeDisabled();
              renderContent();
            },
          }),
          '本局停用星盘加成（纯白板挑战）',
        ]),
        el('button', {
          className: 'riso-btn riso-btn-sm riso-btn-gold',
          text: '重置全部星盘（100% 退尘）',
          onclick: async () => {
            const ok = await confirmDialog({
              title: '重置全部星盘',
              message: '确定清空所有已点亮节点并 100% 全额退还星尘吗？',
              confirmText: '确认重置',
            });
            if (ok) {
              audio?.play('ui_click');
              controller.resetAstrolabe();
              renderContent();
            }
          },
        }),
      ]),
    ]));

    clear(body);
    if (cp) {
      body.appendChild(el('div', { className: 'notice-banner is-amber' }, [
        el('span', { text: `当前修改仅对下一场新开对局生效，继续第 ${cp.clearedWaves || 1} 关存档仍沿用该局开战时的星盘快照。` }),
      ]));
    }

    const svgWrap = el('div', { className: 'paper-card astrolabe-canvas-card' });
    const svg = buildAstrolabeSvg(nodes, meta, selectedId, {
      onSelect: (id) => { selectedId = id; renderContent(); },
      onUpgrade: (id) => {
        const res = controller.upgradeAstrolabe(id);
        if (res?.ok === false && res.reason) pushLocalToast(res.reason, 'warn');
        else audio?.play('gem_inlay');
        renderContent();
      },
      onDowngrade: async (node) => {
        const res = controller.downgradeAstrolabe(node.id, false);
        if (res?.needsCascadeConfirm || res?.cascadeNodes?.length) {
          const affected = (res.cascadeNodes || []).map((n) => `${n.id} ${n.name || ''}`).join('、');
          const ok = await confirmDialog({
            title: '降级将触发高环退级',
            message: `下调「${node.name}」会导致同轨高环节点不满足门槛。是否一并退级并 100% 全额退还 ${res.refundDust ?? 0} 星尘？`,
            detailHtml: `受影响节点：<b>${affected}</b>`,
            confirmText: '一并退级并退尘',
          });
          if (ok) {
            controller.downgradeAstrolabe(node.id, true);
            audio?.play('ui_click');
            renderContent();
          }
        } else if (res?.ok === false && res.reason) {
          pushLocalToast(res.reason, 'warn');
        } else {
          audio?.play('ui_click');
          renderContent();
        }
      },
    });
    svgWrap.appendChild(svg);

    const side = el('div', { className: 'paper-card astrolabe-side' });
    const branchLegend = el('div', { className: 'astro-legend' },
      Object.entries(BRANCH_META).map(([k, bm]) => {
        const lvSum = getBranchTotal(nodes, meta, k);
        return el('div', {
          className: 'astro-branch-chip',
          style: { background: bm.bg, borderColor: bm.color, color: bm.color },
        }, [el('span', { text: bm.name }), el('span', { className: 'mono', text: `${lvSum} 级` })]);
      })
    );
    side.appendChild(branchLegend);

    const sel = nodes.find((n) => n.id === selectedId);
    if (sel) {
      const bKey = getBranchKey(sel);
      const bm = BRANCH_META[bKey];
      const lv = getNodeLevel(meta, sel.id);
      const maxLv = sel.maxLevel || sel.costs?.length || 1;
      const nextCost = lv < maxLv ? (sel.costs?.[lv] ?? sel.cost ?? 0) : null;
      const gate = checkRingUnlocked(nodes, meta, sel);

      side.appendChild(el('div', { className: 'paper-panel', style: { padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' } }, [
        el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, [
          el('span', { className: 'serif', style: { fontSize: '16px', fontWeight: '900' }, text: `${sel.id} · ${sel.name}` }),
          el('span', { className: 'riso-badge mono', style: { color: bm.color, borderColor: bm.color, background: bm.bg }, text: `${bm.name} ${sel.ring || 1}环` }),
        ]),
        el('div', { className: 'mono', style: { fontWeight: '800' }, text: `当前等级：${lv} / ${maxLv}` }),
        el('div', { className: 'secondary', style: { fontSize: '12.5px', lineHeight: '1.5' }, text: sel.description || sel.effectDesc || '' }),
        !gate.ok
          ? el('div', { className: 'riso-badge riso-badge-danger', text: gate.reason })
          : null,
        el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' } }, [
          el('button', {
            className: 'riso-btn riso-btn-primary',
            disabled: !gate.ok || nextCost === null || dust < nextCost,
            text: nextCost === null ? '已满级' : `升级（${nextCost} 星尘）`,
            onclick: () => {
              const res = controller.upgradeAstrolabe(sel.id);
              if (res?.ok === false && res.reason) pushLocalToast(res.reason, 'warn');
              else audio?.play('gem_inlay');
              renderContent();
            },
          }),
          el('button', {
            className: 'riso-btn',
            disabled: lv <= 0,
            text: '退 1 级 (100% 退尘)',
            onclick: async () => {
              const res = controller.downgradeAstrolabe(sel.id, false);
              if (res?.needsCascadeConfirm || res?.cascadeNodes?.length) {
                const affected = (res.cascadeNodes || []).map((n) => `${n.id} ${n.name || ''}`).join('、');
                const ok = await confirmDialog({
                  title: '降级将触发高环退级',
                  message: `下调「${sel.name}」会导致高环节点不满足门槛，是否一并退级并全额退还 ${res.refundDust ?? 0} 星尘？`,
                  detailHtml: `受影响节点：<b>${affected}</b>`,
                  confirmText: '一并退级并退尘',
                });
                if (ok) {
                  controller.downgradeAstrolabe(sel.id, true);
                  audio?.play('ui_click');
                  renderContent();
                }
              } else {
                audio?.play('ui_click');
                renderContent();
              }
            },
          }),
        ]),
        el('div', { className: 'muted', style: { fontSize: '11px' }, text: '提示：左键节点直接升级，右键节点退 1 级。' }),
      ]));
    }

    side.appendChild(el('div', { className: 'muted', style: { fontSize: '11.5px', lineHeight: '1.5' }, text: '门槛规则：2 环需同轨 1 环 ≥ 1 级；3 环需同轨累计 ≥ 4 级；4 环需同轨累计 ≥ 8 级。' }));

    body.appendChild(el('div', { className: 'astrolabe-layout' }, [svgWrap, side]));
    screen.appendChild(body);
  };

  renderContent();
  container.appendChild(screen);
}

function buildAstrolabeSvg(nodes, meta, selectedId, handlers) {
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs = {}) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const svg = mk('svg', { viewBox: '0 0 600 600', class: 'astrolabe-svg' });
  const cx = 300;
  const cy = 300;
  const ringRadii = { 1: 92, 2: 152, 3: 212, 4: 266 };

  // Concentric archival rings
  for (let r = 1; r <= 4; r++) {
    svg.appendChild(mk('circle', {
      cx, cy, r: ringRadii[r],
      fill: 'none',
      stroke: '#CFC1A5',
      'stroke-width': r === 4 ? 2 : 1.3,
      'stroke-dasharray': r % 2 === 0 ? '6 5' : 'none',
    }));
  }

  // Quadrant axis lines
  svg.appendChild(mk('line', { x1: cx, y1: 18, x2: cx, y2: 582, stroke: '#D8CBB0', 'stroke-width': 1.5 }));
  svg.appendChild(mk('line', { x1: 18, y1: cy, x2: 582, y2: cy, stroke: '#D8CBB0', 'stroke-width': 1.5 }));

  // Compute node positions per branch & ring
  const grouped = {};
  for (const n of nodes) {
    const bKey = getBranchKey(n);
    const key = `${bKey}_${n.ring || 1}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(n);
  }

  const coords = {};
  for (const [key, list] of Object.entries(grouped)) {
    const [bKey, rStr] = key.split('_');
    const ring = Number(rStr) || 1;
    const baseAngle = BRANCH_META[bKey].angleDeg;
    const rad = ringRadii[ring] || 120;
    const spread = list.length === 1 ? 0 : 28;
    list.forEach((n, idx) => {
      const offset = list.length === 1 ? 0 : -spread / 2 + (spread / (list.length - 1)) * idx;
      const a = ((baseAngle + offset) * Math.PI) / 180;
      coords[n.id] = { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad };
    });
  }

  // Tracks from center through nodes
  for (const n of nodes) {
    const p = coords[n.id];
    const bKey = getBranchKey(n);
    const bm = BRANCH_META[bKey];
    const ring = n.ring || 1;
    const prevRing = ring - 1;
    let from = { x: cx, y: cy };
    if (prevRing >= 1) {
      const cand = nodes.find((x) => getBranchKey(x) === bKey && (x.ring || 1) === prevRing);
      if (cand && coords[cand.id]) from = coords[cand.id];
    }
    svg.appendChild(mk('line', {
      x1: from.x, y1: from.y, x2: p.x, y2: p.y,
      stroke: getNodeLevel(meta, n.id) > 0 ? bm.color : '#C9BDA4',
      'stroke-width': getNodeLevel(meta, n.id) > 0 ? 3 : 1.6,
      'stroke-opacity': 0.72,
    }));
  }

  // Quadrant watermarks
  const labels = [
    { x: 118, y: 84, text: '命源 (S)', color: BRANCH_META.S.color },
    { x: 482, y: 84, text: '锋芒 (C)', color: BRANCH_META.C.color },
    { x: 118, y: 526, text: '回路 (A)', color: BRANCH_META.A.color },
    { x: 482, y: 526, text: '行商 (E)', color: BRANCH_META.E.color },
  ];
  for (const lb of labels) {
    const t = mk('text', {
      x: lb.x, y: lb.y, 'text-anchor': 'middle',
      fill: lb.color, 'font-size': 15, 'font-weight': 900,
    });
    t.textContent = lb.text;
    svg.appendChild(t);
  }

  // Center Reliquary Hub
  svg.appendChild(mk('circle', { cx, cy, r: 30, fill: '#FAF6EE', stroke: '#1E242B', 'stroke-width': 3 }));
  svg.appendChild(mk('polygon', { points: `${cx},${cy - 18} ${cx + 18},${cy} ${cx},${cy + 18} ${cx - 18},${cy}`, fill: '#4338CA', stroke: '#1E242B', 'stroke-width': 2 }));

  // Nodes
  for (const n of nodes) {
    const p = coords[n.id];
    const bKey = getBranchKey(n);
    const bm = BRANCH_META[bKey];
    const lv = getNodeLevel(meta, n.id);
    const maxLv = n.maxLevel || n.costs?.length || 1;
    const gate = checkRingUnlocked(nodes, meta, n);

    const g = mk('g', {
      class: `astro-node ${n.id === selectedId ? 'is-selected' : ''} ${!gate.ok ? 'is-locked' : ''}`,
    });
    g.appendChild(mk('circle', {
      cx: p.x, cy: p.y, r: 21,
      fill: lv > 0 ? bm.bg : '#FAF6EE',
      stroke: lv >= maxLv ? '#CA8A04' : (lv > 0 ? bm.color : '#1E242B'),
      'stroke-width': n.id === selectedId ? 3.5 : 2.2,
      class: 'astro-node-ring',
    }));
    const idTxt = mk('text', {
      x: p.x, y: p.y - 2, 'text-anchor': 'middle',
      fill: '#1E242B', 'font-size': 10.5, 'font-weight': 900,
    });
    idTxt.textContent = n.id;
    const lvTxt = mk('text', {
      x: p.x, y: p.y + 11, 'text-anchor': 'middle',
      fill: bm.color, 'font-size': 9.5, 'font-weight': 800,
    });
    lvTxt.textContent = `${lv}/${maxLv}`;
    g.appendChild(idTxt);
    g.appendChild(lvTxt);

    g.addEventListener('click', () => {
      if (selectedId === n.id) handlers.onUpgrade(n.id);
      else handlers.onSelect(n.id);
    });
    g.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      handlers.onSelect(n.id);
      handlers.onDowngrade(n);
    });

    svg.appendChild(g);
  }

  return svg;
}

/* ==========================================================================
   2. GALLERY SCREEN (Cosmetics & Achievements)
   ========================================================================== */
export function renderGalleryScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  let tab = 'cosmetics';
  const screen = el('div', { className: 'screen' });
  const body = el('div', { className: 'meta-body' });

  const slotNames = {
    heroSkin: '代行者皮肤',
    slotFrame: '充能槽边框',
    gridTheme: '背包棋盘',
    portalVfx: '中央传送门特效',
    deskPet: '桌宠底座（远期）',
  };

  const renderContent = () => {
    const meta = controller.getState().metaProfile || {};
    const totalPts = meta.totalAchievementPts ?? meta.achievementPtsTotal ?? 0;
    const spendPts = meta.spendableAchievementPts ?? meta.achievementPtsSpendable ?? 0;
    const owned = new Set(meta.unlocks?.cosmetics || meta.ownedCosmetics || ['default']);
    const equipped = meta.unlocks?.equippedCosmetics || meta.equippedCosmetics || {};
    const doneAch = new Set(meta.achievements?.unlocked || meta.unlockedAchievements || []);

    clear(screen);
    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', { className: 'riso-btn riso-btn-sm', text: '← 主菜单', onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.MAIN_MENU); } }),
        el('div', { className: 'topbar-title', text: '❖ 秘藏馆' }),
      ]),
      el('div', { className: 'topbar-group' }, [
        el('span', { className: 'riso-badge riso-badge-gold mono', text: `累计总印记 ${totalPts}` }),
        el('span', { className: 'riso-badge riso-badge-ok mono', text: `可用印记余额 ${spendPts}` }),
      ]),
    ]));

    clear(body);
    body.appendChild(el('div', { className: 'notice-banner is-teal' }, [
      el('span', { text: '纯视觉外观 · 不改变碰撞体积与任何数值' }),
      el('div', { className: 'tab-bar' }, [
        el('button', { className: `tab-btn ${tab === 'cosmetics' ? 'is-active' : ''}`, text: '外观陈列（5 槽）', onclick: () => { tab = 'cosmetics'; renderContent(); } }),
        el('button', { className: `tab-btn ${tab === 'achievements' ? 'is-active' : ''}`, text: `成就印记 (${doneAch.size}/${(data?.achievements || []).length})`, onclick: () => { tab = 'achievements'; renderContent(); } }),
      ]),
    ]));

    const scroll = el('div', { className: 'codex-scroll' });
    if (tab === 'cosmetics') {
      const cosmetics = data?.cosmetics || [];
      const slots = ['heroSkin', 'slotFrame', 'gridTheme', 'portalVfx', 'deskPet'];
      for (const slot of slots) {
        const list = cosmetics.filter((c) => c.slot === slot);
        scroll.appendChild(el('h3', { className: 'serif', style: { margin: '10px 0 6px' }, text: slotNames[slot] || slot }));
        if (!list.length) {
          scroll.appendChild(el('div', { className: 'paper-panel muted', style: { padding: '10px 12px', marginBottom: '8px' }, text: '筹备中 · 敬请期待后续更新（纯视觉底座，不影响战斗）' }));
          continue;
        }
        scroll.appendChild(el('div', { className: 'gallery-grid' }, list.map((cos) => {
          const isDefault = cos.id === 'default' || cos.cost === 0;
          const isOwned = isDefault || owned.has(cos.id) || owned.has(cos.themeId);
          const isEquipped = (equipped[slot] || 'default') === (cos.themeId || cos.id);
          const swatchColor = cos.previewColor || DESIGN_TOKENS.cosmeticThemes[slot]?.[cos.themeId || cos.id]?.primary || DESIGN_TOKENS.cosmeticThemes[slot]?.[cos.themeId || cos.id]?.boardBg || DESIGN_TOKENS.cosmeticThemes[slot]?.[cos.themeId || cos.id]?.ringA || '#EFE6D5';
          return el('div', { className: 'paper-card cosmetic-card' }, [
            el('div', { className: 'cosmetic-swatch', style: { background: swatchColor, color: '#1E242B' } }, [
              el('span', { className: 'riso-badge', text: cos.name }),
            ]),
            el('div', { className: 'secondary', style: { fontSize: '12px' }, text: cos.description || '纯视觉外观配色' }),
            el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' } }, [
              el('span', { className: 'mono muted', style: { fontSize: '11.5px' }, text: isOwned ? '已拥有' : `${cos.cost || 0} 印记` }),
              isOwned
                ? el('button', {
                    className: `riso-btn riso-btn-sm ${isEquipped ? 'is-active' : 'riso-btn-primary'}`,
                    disabled: isEquipped,
                    text: isEquipped ? '已穿戴' : '穿戴',
                    onclick: () => {
                      controller.equipCosmetic(slot, cos.themeId || cos.id);
                      audio?.play('ui_click');
                      renderContent();
                    },
                  })
                : el('button', {
                    className: 'riso-btn riso-btn-sm riso-btn-gold',
                    disabled: spendPts < (cos.cost || 0),
                    text: `兑换 (${cos.cost || 0})`,
                    onclick: () => {
                      const res = controller.redeemCosmetic(cos.id);
                      if (res?.ok === false && res.reason) pushLocalToast(res.reason, 'warn');
                      else audio?.play('gem_inlay');
                      renderContent();
                    },
                  }),
            ]),
          ]);
        })));
      }
    } else {
      const achs = data?.achievements || [];
      scroll.appendChild(el('div', { className: 'codex-grid' }, achs.map((a) => {
        const done = doneAch.has(a.id);
        return el('div', { className: `paper-card-sm codex-card ${done ? '' : 'is-locked'}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, [
            el('b', { text: a.name }),
            el('span', { className: `riso-badge ${done ? 'riso-badge-ok' : 'riso-badge-muted'}`, text: done ? `已达成 +${a.points || 0}` : `${a.points || 0} 印记` }),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: a.description || a.conditionText || '' }),
        ]);
      })));
    }

    body.appendChild(scroll);
    screen.appendChild(body);
  };

  renderContent();
  container.appendChild(screen);
}

/* ==========================================================================
   3. CODEX (5 Books) & HISTORY (50 Runs)
   ========================================================================== */
export function renderCodexScreen(container, ctx) {
  const { controller, data, audio } = ctx;
  let book = 'heroes';
  let skillSchoolFilter = 'all';
  let skillTierFilter = 0;
  let historyResultFilter = 'all';
  let historyHeroFilter = 'all';
  let historyScrollTop = 0;

  const screen = el('div', { className: 'screen' });
  const body = el('div', { className: 'meta-body' });

  const renderContent = () => {
    const state = controller.getState();
    const meta = state.metaProfile || {};
    const codex = meta.codex || {};
    const unlockedHeroes = new Set(meta.unlocks?.heroes || ['hero_astra', 'hero_vick', 'hero_baal']);
    const unlockedRelics = new Set(meta.unlocks?.relics || []);
    const pickedItems = new Set(codex.pickedItems || codex.items || []);
    const seenSyns = new Set(codex.gemSynergies || codex.activatedSynergies || []);
    const skillCasts = codex.skillCastCounts || {};
    const history = state.runHistory || [];

    clear(screen);
    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', { className: 'riso-btn riso-btn-sm', text: '← 主菜单', onclick: () => { audio?.play('ui_click'); controller.goToScreen(GAME_SCREENS.MAIN_MENU); } }),
        el('div', { className: 'topbar-title', text: '📖 星界图鉴与历史战报' }),
      ]),
      el('div', { className: 'tab-bar' }, [
        tabBtn('heroes', '代行者名录'),
        tabBtn('skills', '流派秘典'),
        tabBtn('items', '百宝货箱'),
        tabBtn('gems', '晶石配方谱'),
        tabBtn('monsters', '怪物与词条'),
        tabBtn('history', `历史战报 (${history.length})`),
      ]),
    ]));

    function tabBtn(id, label) {
      return el('button', {
        className: `tab-btn ${book === id ? 'is-active' : ''}`,
        text: label,
        onclick: () => { book = id; audio?.play('ui_click'); renderContent(); },
      });
    }

    clear(body);
    const scroll = el('div', { className: 'codex-scroll' });

    if (book === 'heroes') {
      scroll.appendChild(el('div', { className: 'codex-grid' }, (data?.heroes || []).map((h) => {
        const isUnlocked = h.starter || unlockedHeroes.has(h.id);
        return el('div', { className: `paper-card-sm codex-card ${isUnlocked ? '' : 'is-locked'}` }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('hero', h.id, { size: 32 }) }),
            el('div', {}, [
              el('div', { style: { fontWeight: '900' }, text: h.name }),
              el('span', { className: `riso-badge ${isUnlocked ? 'riso-badge-ok' : 'riso-badge-muted'}`, text: isUnlocked ? '已解锁' : '未解锁' }),
            ]),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: h.talentDesc || h.description || '' }),
          !isUnlocked && h.unlockCondition?.text
            ? el('div', { className: 'muted', style: { fontSize: '11px' }, text: `解锁条件：${h.unlockCondition.text}` })
            : null,
        ]);
      })));
    } else if (book === 'skills') {
      const filters = el('div', { className: 'tab-bar', style: { marginBottom: '10px' } }, [
        ...['all', 'arcane', 'aegis', 'summon'].map((sc) =>
          el('button', {
            className: `riso-btn riso-btn-sm ${skillSchoolFilter === sc ? 'is-active' : ''}`,
            text: sc === 'all' ? '全部流派' : schoolName(sc),
            onclick: () => { skillSchoolFilter = sc; renderContent(); },
          })),
        ...[0, 1, 2, 3, 4, 5].map((tr) =>
          el('button', {
            className: `riso-btn riso-btn-sm ${skillTierFilter === tr ? 'is-active' : ''}`,
            text: tr === 0 ? '全阶' : tierName(tr),
            onclick: () => { skillTierFilter = tr; renderContent(); },
          })),
      ]);
      body.appendChild(filters);
      const list = (data?.skills || []).filter((s) =>
        (skillSchoolFilter === 'all' || s.school === skillSchoolFilter) &&
        (skillTierFilter === 0 || s.tier === skillTierFilter));
      scroll.appendChild(el('div', { className: 'codex-grid' }, list.map((sk) =>
        el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('skill', sk.id, { size: 30, tier: sk.tier, school: sk.school }) }),
            el('div', {}, [
              el('div', { style: { fontWeight: '800' }, text: sk.name }),
              el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, [
                el('span', { className: `riso-badge tier-${sk.tier}`, text: tierName(sk.tier) }),
                el('span', { className: 'riso-badge', text: schoolName(sk.school) }),
                el('span', { className: 'muted mono', style: { fontSize: '10.5px' }, text: `点火 ${skillCasts[sk.id] || 0}` }),
              ]),
            ]),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: sk.description || '' }),
          el('div', { className: 'muted mono', style: { fontSize: '10.5px' }, text: `能耗 ${sk.energyCost || 0}${sk.kind === 'charge' ? ` · 回队 ${(sk.rechargeSeconds || 0).toFixed(1)}s` : ''}` }),
        ]))));
    } else if (book === 'items') {
      scroll.appendChild(el('div', { className: 'codex-grid' }, (data?.items || []).map((it) => {
        const picked = pickedItems.has(it.id);
        const lockedRelic = it.category === 'relic' && it.unlockRequired && !unlockedRelics.has(it.id);
        const stateLabel = picked ? '已拾取点亮' : (lockedRelic ? '未解锁入池' : '已入池未拾取');
        const badgeCls = picked ? 'riso-badge-ok' : (lockedRelic ? 'riso-badge-muted' : 'riso-badge-gold');
        return el('div', { className: `paper-card-sm codex-card ${lockedRelic ? 'is-locked' : ''}` }, [
          el('div', { className: 'codex-card-head' }, [
            el('div', { className: 'codex-icon-box', html: safeIcon('item', it.id, { size: 30, tier: it.tier || 1 }) }),
            el('div', {}, [
              el('div', { style: { fontWeight: '800' }, text: it.name }),
              el('span', { className: `riso-badge ${badgeCls}`, text: stateLabel }),
            ]),
          ]),
          el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: it.description || '' }),
        ]);
      })));
    } else if (book === 'gems') {
      scroll.appendChild(el('div', { className: 'codex-grid' }, (data?.gemSynergies || []).map((syn) => {
        const revealed = seenSyns.has(syn.id);
        const reqText = revealed
          ? (syn.requirements || []).map((r) => `${DESIGN_TOKENS.gems[r.type]?.name || r.type} ≥ ${r.minLevel || r.level}`).join(' ＋ ')
          : maskedSynergyHint(syn);
        return el('div', { className: `paper-card-sm codex-card ${revealed ? '' : 'is-locked'}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', fontWeight: '800' } }, [
            el('span', { text: `${syn.id} · ${revealed ? syn.name : '???'}` }),
            el('span', { className: `riso-badge ${revealed ? 'riso-badge-ok' : 'riso-badge-muted'}`, text: revealed ? '明文已解锁' : '线索态' }),
          ]),
          el('div', { className: 'mono muted', style: { fontSize: '11.5px' }, text: reqText }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: revealed ? (syn.description || syn.effectDesc || '') : '单局内激活该宝石羁绊后永久点亮明文。' }),
        ]);
      })));
    } else if (book === 'monsters') {
      scroll.appendChild(el('h3', { className: 'serif', style: { margin: '4px 0 8px' }, text: '异界怪物模板' }));
      scroll.appendChild(el('div', { className: 'codex-grid' }, (data?.monsterTemplates || []).map((m) =>
        el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: m.name || m.id }),
          el('div', { className: 'muted mono', style: { fontSize: '11px' }, text: `类型：${m.kind || m.type || 'normal'} · 生命基值 ${m.baseHp ?? '—'}` }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: m.description || '' }),
        ]))));
      scroll.appendChild(el('h3', { className: 'serif', style: { margin: '14px 0 8px' }, text: '词条手记（16 项）' }));
      scroll.appendChild(el('div', { className: 'codex-grid' }, (data?.monsterAffixes || []).map((af) =>
        el('div', { className: 'paper-card-sm codex-card' }, [
          el('div', { style: { fontWeight: '800' }, text: af.name || af.id }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: af.description || '' }),
          af.unlockWave ? el('div', { className: 'muted mono', style: { fontSize: '11px' }, text: `第 ${af.unlockWave} 关起出现` }) : null,
        ]))));
    } else if (book === 'history') {
      const filters = el('div', { className: 'tab-bar', style: { marginBottom: '10px' } }, [
        ...[['all', '全部'], ['victory', '胜利'], ['defeat', '战败'], ['abandoned', '放弃']].map(([k, lb]) =>
          el('button', {
            className: `riso-btn riso-btn-sm ${historyResultFilter === k ? 'is-active' : ''}`,
            text: lb,
            onclick: () => { historyResultFilter = k; renderContent(); },
          })),
        el('select', {
          className: 'riso-btn riso-btn-sm',
          onchange: (e) => { historyHeroFilter = e.target.value; renderContent(); },
        }, [
          el('option', { value: 'all', text: '全部角色', selected: historyHeroFilter === 'all' }),
          ...(data?.heroes || []).map((h) => el('option', { value: h.id, text: h.name, selected: historyHeroFilter === h.id })),
        ]),
      ]);
      body.appendChild(filters);

      const list = history.filter((r) =>
        (historyResultFilter === 'all' || r.result === historyResultFilter) &&
        (historyHeroFilter === 'all' || r.heroId === historyHeroFilter));

      if (!list.length) {
        scroll.appendChild(el('div', { className: 'paper-panel muted', style: { padding: '20px', textAlign: 'center' }, text: '暂无符合条件的历史战报（最近 50 局）' }));
      } else {
        for (const r of list) {
          const heroName = lookupHeroDef(data, r.heroId)?.name || r.heroId;
          const isWin = r.result === 'victory';
          scroll.appendChild(el('div', { className: 'paper-card-sm history-row' }, [
            el('span', { className: `riso-badge ${isWin ? 'riso-badge-ok' : 'riso-badge-danger'}`, text: isWin ? '胜利' : (r.result === 'abandoned' ? '放弃' : '战败') }),
            el('div', {}, [
              el('b', { text: `${heroName} · 难${r.difficultyId || 1}` }),
              el('div', { className: 'muted mono', style: { fontSize: '11px' }, text: `过 ${r.clearedWaves || 0} 关 · ${formatClock(r.elapsedCombatSec)}` }),
            ]),
            el('div', { className: 'mono', style: { fontSize: '11.5px' }, text: `种子 ${r.masterSeedText || r.seed || '未记录'}` }),
            el('div', { className: 'mono text-dust', style: { fontWeight: '800' }, text: `+${r.dustBreakdown?.totalDust ?? r.dustEarned ?? 0} 星尘` }),
            el('div', { style: { display: 'flex', gap: '6px' } }, [
              el('button', {
                className: 'riso-btn riso-btn-sm',
                text: '复制摘要',
                onclick: () => copyBuildSummary(r, data),
              }),
              el('button', {
                className: 'riso-btn riso-btn-sm riso-btn-primary',
                text: '查看战报',
                onclick: () => {
                  historyScrollTop = scroll.scrollTop;
                  openModalDialog({
                    title: '历史战报详情（只读快照）',
                    body: buildRunReportElement({ report: r, data }),
                    size: 'xl',
                    onClose: () => { scroll.scrollTop = historyScrollTop; },
                  });
                },
              }),
            ]),
          ]));
        }
      }
    }

    body.appendChild(scroll);
    screen.appendChild(body);
    if (book === 'history') scroll.scrollTop = historyScrollTop;
  };

  renderContent();
  container.appendChild(screen);
}

function copyBuildSummary(r, data) {
  const hero = lookupHeroDef(data, r.heroId)?.name || r.heroId;
  const links = (r.soulLinkIds || []).map((id) => lookupHeroDef(data, id)?.name || id).join(' / ') || '无';
  const text = [
    `【代号：星界秘匣 构筑摘要】`,
    `结果：${r.result} | 模式：${r.modeId || 'm2_10'} | 难度：${r.difficultyId || 1} | 过关：${r.clearedWaves || 0}`,
    `种子：${r.masterSeedText || r.seed || '未记录'} | 用时：${formatClock(r.elapsedCombatSec)}`,
    `阵容：${hero}（魂印：${links}）`,
    `击杀：${r.validKills || 0} | 星尘：+${r.dustBreakdown?.totalDust ?? r.dustEarned ?? 0}`,
  ].join('\n');
  navigator.clipboard?.writeText(text).then(
    () => pushLocalToast('已复制构筑摘要到剪贴板', 'ok'),
    () => pushLocalToast('剪贴板不可用，请手动复制', 'warn')
  );
}

/* ==========================================================================
   4. SETTINGS SCREEN (fromMainMenu controls Career Reset visibility!)
   ========================================================================== */
export function renderSettingsScreen(container, ctx, opts = {}) {
  const { controller, audio } = ctx;
  const fromMainMenu = opts.fromMainMenu ?? true;
  const onBack = opts.onBack || (() => controller.goToScreen(GAME_SCREENS.MAIN_MENU));

  let listeningKey = null;
  const screen = el('div', { className: 'screen' });
  const body = el('div', { className: 'meta-body thin-scroll' });

  const keyLabels = {
    moveUp: '向上移动',
    moveDown: '向下移动',
    moveLeft: '向左移动',
    moveRight: '向右移动',
    interactPortal: '中央传送门交互',
    pauseToggle: '战中暂停/继续',
    toggleLootList: '收起/呼出战利品列表',
    rotateItem: '旋转物品',
  };

  const handleListenKey = (e) => {
    if (!listeningKey) return;
    e.preventDefault();
    e.stopPropagation();
    const action = listeningKey;
    listeningKey = null;
    window.removeEventListener('keydown', handleListenKey, true);
    if (e.code === 'Escape') { renderContent(); return; }

    const s = controller.getState().settings || {};
    const binds = { ...DEFAULT_KEYBINDINGS, ...(s.keybindings || {}) };
    const conflict = Object.entries(binds).find(([k, v]) => k !== action && v === e.code);
    if (conflict) {
      confirmDialog({
        title: '按键冲突',
        message: `按键 ${keyCodeLabel(e.code)} 已被「${keyLabels[conflict[0]] || conflict[0]}」占用。是否互换绑定？`,
        confirmText: '互换按键',
      }).then((ok) => {
        if (ok) {
          const prev = binds[action];
          binds[action] = e.code;
          binds[conflict[0]] = prev;
          controller.updateSettings({ keybindings: binds });
        }
        renderContent();
      });
      return;
    }
    binds[action] = e.code;
    controller.updateSettings({ keybindings: binds });
    renderContent();
  };

  const renderContent = () => {
    const s = controller.getState().settings || {};
    const binds = { ...DEFAULT_KEYBINDINGS, ...(s.keybindings || {}) };

    clear(screen);
    screen.appendChild(el('div', { className: 'topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '← 返回',
          onclick: () => {
            if (listeningKey) {
              listeningKey = null;
              window.removeEventListener('keydown', handleListenKey, true);
            }
            audio?.play('ui_click');
            onBack();
          },
        }),
        el('div', { className: 'topbar-title', text: '⚙ 设置（本机独立域）' }),
      ]),
    ]));

    clear(body);
    const grid = el('div', { className: 'settings-grid' });

    // Audio Card
    grid.appendChild(el('div', { className: 'paper-card settings-card' }, [
      el('h3', { text: '音频设置' }),
      sliderRow('主音量', s.masterVolume ?? 0.8, (v) => { controller.updateSettings({ masterVolume: v }); audio?.setVolumes({ master: v }); }),
      sliderRow('战斗音效', s.sfxVolume ?? 0.8, (v) => { controller.updateSettings({ sfxVolume: v }); audio?.setVolumes({ sfx: v }); }),
      sliderRow('界面音效', s.uiVolume ?? 0.7, (v) => { controller.updateSettings({ uiVolume: v }); audio?.setVolumes({ ui: v }); }),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '全局静音' }),
        el('input', {
          type: 'checkbox',
          checked: Boolean(s.muted),
          onchange: (e) => {
            controller.updateSettings({ muted: e.target.checked });
            audio?.setMuted(e.target.checked);
          },
        }),
      ]),
    ]));

    // Display & Gameplay Defaults
    grid.appendChild(el('div', { className: 'paper-card settings-card' }, [
      el('h3', { text: '显示与防疲劳' }),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '伤害跳字密度' }),
        el('select', {
          className: 'riso-btn riso-btn-sm',
          onchange: (e) => controller.updateSettings({ damageTextDensity: e.target.value }),
        }, [
          ['full', '完整'],
          ['compact', '精简合批'],
          ['crit_boss', '仅暴击与首领'],
        ].map(([v, lb]) => el('option', { value: v, text: lb, selected: (s.damageTextDensity || 'compact') === v }))),
      ]),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '屏幕震动' }),
        el('input', {
          type: 'checkbox',
          checked: s.screenShake !== false,
          onchange: (e) => controller.updateSettings({ screenShake: e.target.checked }),
        }),
      ]),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '新局默认倍速' }),
        el('select', {
          className: 'riso-btn riso-btn-sm',
          onchange: (e) => controller.updateSettings({ defaultSpeed: Number(e.target.value) }),
        }, [
          el('option', { value: '1', text: '1×', selected: (s.defaultSpeed || 1) === 1 }),
          el('option', { value: '1.5', text: '1.5×', selected: s.defaultSpeed === 1.5 }),
        ]),
      ]),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '新局默认开启自动走位' }),
        el('input', {
          type: 'checkbox',
          checked: s.defaultAutoMove !== false,
          onchange: (e) => controller.updateSettings({ defaultAutoMove: e.target.checked }),
        }),
      ]),
    ]));

    // Keybindings
    grid.appendChild(el('div', { className: 'paper-card settings-card' }, [
      el('h3', { text: '键位绑定（点击后按新键）' }),
      ...Object.entries(keyLabels).map(([action, label]) =>
        el('div', { className: 'setting-row' }, [
          el('span', { text: label }),
          el('button', {
            className: `riso-btn riso-btn-sm keybind-btn ${listeningKey === action ? 'is-listening' : ''}`,
            text: listeningKey === action ? '请按键…' : keyCodeLabel(binds[action]),
            onclick: () => {
              listeningKey = action;
              window.addEventListener('keydown', handleListenKey, true);
              renderContent();
            },
          }),
        ])),
      el('button', {
        className: 'riso-btn riso-btn-sm',
        text: '恢复默认键位',
        onclick: () => { controller.updateSettings({ keybindings: { ...DEFAULT_KEYBINDINGS } }); renderContent(); },
      }),
    ]));

    // Save Data & Career
    const fileInput = el('input', {
      type: 'file',
      accept: '.json,.astral.json',
      style: { display: 'none' },
      onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        const ok = await confirmDialog({
          title: '导入存档包',
          message: '导入将覆盖当前唯一存档，确定继续吗？',
          confirmText: '校验并导入',
          danger: true,
        });
        if (ok) {
          const res = await controller.importSaveJson(text);
          if (res?.ok === false) pushLocalToast(res.error || '导入校验失败', 'error');
          else pushLocalToast('存档导入成功', 'ok');
          renderContent();
        }
      },
    });

    grid.appendChild(el('div', { className: 'paper-card settings-card' }, [
      el('h3', { text: '数据与生涯管理' }),
      el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '导出 .astral.json',
          onclick: () => {
            const txt = controller.exportSaveJson();
            if (!txt) return pushLocalToast('无可导出数据', 'warn');
            const blob = new Blob([txt], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'astral-reliquary.astral.json';
            a.click();
            URL.revokeObjectURL(url);
          },
        }),
        el('button', { className: 'riso-btn riso-btn-sm', text: '导入 .astral.json', onclick: () => fileInput.click() }),
        fileInput,
      ]),
      el('div', { className: 'setting-row' }, [
        el('span', { text: '调试：全解锁预览开关' }),
        el('input', {
          type: 'checkbox',
          checked: Boolean(s.debugUnlockAll),
          onchange: (e) => {
            controller.setDebugUnlockAll(e.target.checked);
            pushLocalToast(e.target.checked ? '已开启调试全解锁（本局不结算局外收益）' : '已关闭调试全解锁', 'warn');
          },
        }),
      ]),
      fromMainMenu
        ? el('div', { style: { marginTop: '6px', paddingTop: '8px', borderTop: '1px dashed rgba(30,36,43,0.25)' } }, [
            el('button', {
              className: 'riso-btn riso-btn-danger',
              style: { width: '100%' },
              text: '开启全新生涯（重置全部存档）',
              onclick: async () => {
                const ok = await confirmDialog({
                  title: '⚠ 开启全新生涯',
                  message: '将永久清空星尘、星盘、解锁、历史战报与当前残局（仅保留本机音画键位设置）。此操作不可撤销！',
                  confirmText: '确认彻底重置',
                  danger: true,
                  focusCancel: true,
                });
                if (ok) {
                  await controller.resetFullCareer();
                  pushLocalToast('已重置为全新生涯', 'ok');
                  renderContent();
                }
              },
            }),
          ])
        : el('div', { className: 'muted', style: { fontSize: '11.5px' }, text: '为防误触，仅在从主菜单打开设置时显示「开启全新生涯」。' }),
    ]));

    body.appendChild(grid);
    screen.appendChild(body);
  };

  renderContent();
  container.appendChild(screen);
}

function sliderRow(label, value, onChange) {
  const num = el('span', { className: 'mono', style: { width: '36px', textAlign: 'right' }, text: `${Math.round(value * 100)}%` });
  return el('div', { className: 'setting-row' }, [
    el('span', { text: label }),
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
      el('input', {
        type: 'range', min: '0', max: '1', step: '0.05', value: String(value),
        oninput: (e) => {
          const v = Number(e.target.value);
          num.textContent = `${Math.round(v * 100)}%`;
          onChange(v);
        },
      }),
      num,
    ]),
  ]);
}

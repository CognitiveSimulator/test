/**
 * Interwave Workbench (Doc 18 §3)
 * Complete tactile tabletop organizer:
 * - Same --grid-cell-size Backpack, Stash, and Merchant grids
 * - Full Drag-and-Drop AND Click-to-Pick-and-Place with ghost shape
 * - R/E/Q/RightClick/Wheel rotate + touch rotate/cancel bar
 * - Ctrl+Click quick-stash, Alt recipe lines, Alt+RightClick craft lock
 * - 4-state star-link markers (★/◆/▲, duplicate dashed, pulse)
 * - 3-slot Gem inlay/fusion, 5-tier Book Shelf, 3 Mystic Events
 * - Tab-hideable Slay-the-Spire Loot List overlay (auto-dim on grab)
 * - Removal consumable modal & 2-stage Start Next Wave validation
 */

import { GAME_CONFIG, SKILL_TIER_NAMES, gemProgressInfo } from '../../core/contracts.js';
import { DESIGN_TOKENS } from '../../theme/design_tokens.js';
import {
  el,
  clear,
  safeIcon,
  lookupItemDef,
  lookupSkillDef,
  tierName,
  schoolName,
  statLabel,
  formatStat,
  getShapeDims,
  getPieceCells,
  getPieceStars,
  starSymbol,
  isTouchDevice,
  bindTooltip,
  buildItemTooltipHtml,
  buildSkillTooltipHtml,
  setTooltipSuppressed,
  openModalDialog,
  openStatsModal,
  openBattleStatsModal,
  openCodexOverlay,
  confirmDialog,
  pushLocalToast,
} from '../components/shared.js';

export function createInterwaveView(ctx) {
  const { controller, data, audio, onOpenSettings } = ctx;

  let root = null;
  let rightTab = 'merchant'; // 'merchant' | 'books' | 'event'
  let expandMode = false;
  let lootVisible = true;
  let lootInitializedForWave = -1;
  let altHeld = false;
  let hoveredItemId = null;
  let hoveredGridLoc = null;
  let dragState = null; // { source, id, defId, instance, rot, originX, originY, originLoc, pointerX, pointerY, pointerMode }
  let dragLayer = null;
  let touchBarEl = null;
  let selectedEventChoice = null;
  let selectedEventSlotIdx = null;
  let activeMenuModal = null;

  function mount(container) {
    clear(container);
    dragLayer = document.getElementById('drag-layer');
    const st = controller.getState();
    const wave = st.run?.clearedWaves || 0;
    if (lootInitializedForWave !== wave) {
      lootInitializedForWave = wave;
      const loot = st.interwave?.lootList || [];
      lootVisible = loot.length > 0;
    }
    const iw = st.interwave || {};
    if (iw.mysticEvent && !iw.mysticEvent.resolved && rightTab === 'event') {
      // keep event tab
    }

    root = el('div', { className: 'screen iw-screen' });
    container.appendChild(root);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('contextmenu', onContextMenu);

    render();
  }

  function destroy() {
    cancelDrag();
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('contextmenu', onContextMenu);
    activeMenuModal?.close();
    activeMenuModal = null;
    if (touchBarEl) { touchBarEl.remove(); touchBarEl = null; }
    root = null;
  }

  function getCellPx() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--grid-cell-size');
    return parseFloat(raw) || 46;
  }
  function getGapPx() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--grid-gap');
    return parseFloat(raw) || 3;
  }

  function isDragging() {
    return Boolean(dragState);
  }

  function toggleLootList() {
    const loot = controller.getState().interwave?.lootList || [];
    if (!loot.length && !lootVisible) {
      pushLocalToast('当前没有待领战利品', 'info');
      return;
    }
    lootVisible = !lootVisible;
    render();
  }

  function handleEsc() {
    if (dragState) {
      cancelDrag();
      audio?.play('ui_click');
      render();
      return true;
    }
    if (expandMode) {
      expandMode = false;
      render();
      return true;
    }
    if (lootVisible && (controller.getState().interwave?.lootList || []).length > 0) {
      lootVisible = false;
      render();
      return true;
    }
    openInterwaveMenu();
    return true;
  }

  function rotateHeld(dir = 1) {
    if (!dragState) return false;
    dragState.rot = (dragState.rot + (dir > 0 ? 1 : 3)) % 4;
    audio?.play('paper_rustle');
    updateDragVisuals();
    return true;
  }

  function startDrag({ source, id, defId, instance, rot = 0, originX = 0, originY = 0, originLoc = 'backpack', clientX = 0, clientY = 0, pointerMode = 'click' }) {
    if (expandMode) expandMode = false;
    dragState = {
      source, // 'backpack' | 'stash' | 'merchant' | 'loot'
      id,
      defId,
      instance: instance || null,
      rot: rot || 0,
      originX,
      originY,
      originLoc,
      pointerX: clientX || window.innerWidth / 2,
      pointerY: clientY || window.innerHeight / 2,
      pointerMode,
      hoverTarget: null,
    };
    setTooltipSuppressed(true);
    audio?.play('paper_rustle');
    if (source === 'loot' && lootVisible) {
      // Keep overlay dimmed in DOM so Escape brings it back!
    }
    render();
    updateDragVisuals();
  }

  function cancelDrag() {
    if (!dragState) return;
    dragState = null;
    setTooltipSuppressed(false);
    if (dragLayer) clear(dragLayer);
    if (touchBarEl) { touchBarEl.remove(); touchBarEl = null; }
    clearDropHighlights();
  }

  function clearDropHighlights() {
    document.querySelectorAll('.grid-cell.cell-valid,.grid-cell.cell-swap,.grid-cell.cell-invalid')
      .forEach((n) => n.classList.remove('cell-valid', 'cell-swap', 'cell-invalid'));
    document.querySelectorAll('.gem-slot-card.is-drop-valid,.gem-slot-card.is-drop-fuse,.gem-slot-card.is-drop-invalid')
      .forEach((n) => n.classList.remove('is-drop-valid', 'is-drop-fuse', 'is-drop-invalid'));
    document.querySelector('.recycle-zone')?.classList.remove('is-hover');
  }

  function onPointerMove(e) {
    if (!dragState) return;
    dragState.pointerX = e.clientX;
    dragState.pointerY = e.clientY;
    updateDragVisuals();
  }

  function onPointerUp(e) {
    if (!dragState) return;
    if (dragState.pointerMode === 'drag' && e.button === 0) {
      attemptDropAt(e.clientX, e.clientY);
    }
  }

  function onWheel(e) {
    if (!dragState) return;
    e.preventDefault();
    rotateHeld(e.deltaY > 0 ? 1 : -1);
  }

  function onKeyDown(e) {
    if (e.key === 'Alt') {
      altHeld = true;
      renderRecipeLines();
    }
    if (dragState) {
      if (e.code === 'KeyR' || e.code === 'KeyE') { e.preventDefault(); rotateHeld(1); }
      else if (e.code === 'KeyQ') { e.preventDefault(); rotateHeld(-1); }
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !dragState) {
      e.preventDefault();
      if (e.shiftKey) { controller.redoLayout?.(); render(); }
      else { controller.undoLayout?.(); render(); }
    } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY' && !dragState) {
      e.preventDefault();
      controller.redoLayout?.();
      render();
    }
  }

  function onKeyUp(e) {
    if (e.key === 'Alt') {
      altHeld = false;
      renderRecipeLines();
    }
  }

  function onContextMenu(e) {
    if (dragState) {
      e.preventDefault();
      rotateHeld(1);
    }
  }

  function hitTestDropTarget(clientX, clientY) {
    // 1. Check Recycle Zone
    const recycle = root?.querySelector('.recycle-zone');
    if (recycle && (dragState.source === 'backpack' || dragState.source === 'stash')) {
      const rr = recycle.getBoundingClientRect();
      if (clientX >= rr.left && clientX <= rr.right && clientY >= rr.top && clientY <= rr.bottom) {
        return { kind: 'recycle' };
      }
    }

    // 2. Check 3 Gem Sockets
    const gemSlots = root?.querySelectorAll('.gem-slot-card') || [];
    for (const gs of gemSlots) {
      const gr = gs.getBoundingClientRect();
      if (clientX >= gr.left && clientX <= gr.right && clientY >= gr.top && clientY <= gr.bottom) {
        return { kind: 'gem_socket', socketIndex: Number(gs.dataset.socketIndex) };
      }
    }

    // 3. Check Backpack & Stash grids
    const boards = root?.querySelectorAll('.grid-board[data-loc="backpack"], .grid-board[data-loc="stash"]') || [];
    const cellPx = getCellPx();
    const gapPx = getGapPx();
    const step = cellPx + gapPx;
    for (const board of boards) {
      const br = board.getBoundingClientRect();
      if (clientX >= br.left && clientX <= br.right && clientY >= br.top && clientY <= br.bottom) {
        const loc = board.dataset.loc;
        const gx = Math.floor((clientX - br.left - 6) / step);
        const gy = Math.floor((clientY - br.top - 6) / step);
        return { kind: 'grid', loc, x: Math.max(0, gx), y: Math.max(0, gy), board };
      }
    }
    return null;
  }

  function evaluateDrop(target) {
    if (!dragState || !target) return { ok: false, kind: 'cancel', reason: '松开或按 Esc 返回原位' };
    const st = controller.getState();
    const inv = st.run?.inventory || {};
    const def = lookupItemDef(data, dragState.defId);
    if (!def) return { ok: false, kind: 'invalid', reason: '未知物品' };

    if (target.kind === 'recycle') {
      const ratio = st.run?.computedStats?.shopSellRatio ?? GAME_CONFIG.DEFAULT_SELL_RATIO;
      const paid = dragState.instance?.paidPrice ?? 0;
      return { ok: true, kind: 'recycle', refund: Math.floor(paid * ratio), reason: `回收 +${Math.floor(paid * ratio)} 金` };
    }

    if (target.kind === 'gem_socket') {
      if (def.category !== 'gem') return { ok: false, kind: 'invalid', reason: '仅宝石可镶嵌于侧面宝石槽' };
      const existing = (inv.gemSockets || [])[target.socketIndex];
      if (!existing) {
        if (dragState.source === 'merchant') return { ok: false, kind: 'invalid', reason: '请先购买放入背包/暂存再镶嵌' };
        return { ok: true, kind: 'inlay', reason: '镶嵌至空槽（需确认）' };
      }
      if (existing.defId === dragState.defId) {
        const prog = gemProgressInfo(existing.totalExp || 1);
        if (prog.isMax) return { ok: false, kind: 'invalid', reason: '已达 5 级上限' };
        const merged = gemProgressInfo((existing.totalExp || 1) + (dragState.instance?.totalExp || 1));
        return { ok: true, kind: 'fuse', reason: `同款融合 → Lv.${merged.level}（经验 ${merged.totalExp}）` };
      }
      return { ok: false, kind: 'invalid', reason: '不可覆盖异种已镶嵌宝石' };
    }

    if (target.kind === 'grid') {
      const cols = target.loc === 'backpack' ? (inv.cols || GAME_CONFIG.BACKPACK_MAX_COLS) : (inv.stashCols || GAME_CONFIG.BASE_STASH_COLS);
      const rows = target.loc === 'backpack' ? (inv.rows || GAME_CONFIG.BACKPACK_MAX_ROWS) : (inv.stashRows || GAME_CONFIG.STASH_ROWS);
      const cells = getPieceCells(def, dragState.rot);
      const worldCells = cells.map(([cx, cy]) => [target.x + cx, target.y + cy]);

      const unlockedSet = target.loc === 'backpack' ? getUnlockedSet(inv) : null;
      for (const [wx, wy] of worldCells) {
        if (wx < 0 || wy < 0 || wx >= cols || wy >= rows) {
          return { ok: false, kind: 'invalid', cells: worldCells, reason: '超出网格边界' };
        }
        if (unlockedSet && !unlockedSet.has(`${wx},${wy}`)) {
          return { ok: false, kind: 'invalid', cells: worldCells, reason: '压住未解锁锁格' };
        }
      }

      // Check permanent slot limit for slotModule
      if (target.loc === 'backpack' && def.category === 'slotModule' && dragState.source !== 'backpack') {
        const permSlots = (st.run?.queue?.slots || []).filter((s) => !s.isTemporary && !s.temp).length;
        if (permSlots >= GAME_CONFIG.MAX_PERMANENT_SLOTS) {
          return { ok: false, kind: 'invalid', cells: worldCells, reason: '常驻槽上限为 6，请先放入暂存区' };
        }
      }

      // Check shop gold
      if (dragState.source === 'merchant') {
        const offer = (st.interwave?.shopOffers || []).find((o) => o.id === dragState.id);
        const price = offer?.effectivePrice ?? offer?.price ?? def.price ?? 0;
        if ((st.run?.gold ?? 0) < price) {
          return { ok: false, kind: 'invalid', cells: worldCells, reason: `金币不足（差 ${price - (st.run?.gold ?? 0)} 金）` };
        }
      }

      // Check overlapping items
      const list = target.loc === 'backpack' ? (inv.items || []) : (inv.stashItems || []);
      const overlaps = new Map();
      for (const other of list) {
        if (dragState.source === target.loc && other.instanceId === dragState.id) continue;
        const oDef = lookupItemDef(data, other.defId);
        if (!oDef) continue;
        for (const [ox, oy] of getPieceCells(oDef, other.rot || 0)) {
          if (worldCells.some(([wx, wy]) => wx === other.x + ox && wy === other.y + oy)) {
            overlaps.set(other.instanceId, other);
          }
        }
      }

      if (overlaps.size === 0) {
        return { ok: true, kind: 'valid', cells: worldCells, reason: dragState.source === 'merchant' ? '点击/松手购入落位' : '合法落位' };
      }
      if (overlaps.size === 1 && (dragState.source === 'backpack' || dragState.source === 'stash')) {
        const swapItem = [...overlaps.values()][0];
        return { ok: true, kind: 'swap', swapItem, cells: worldCells, reason: '交换拿起被覆盖物品' };
      }
      return { ok: false, kind: 'invalid', cells: worldCells, reason: overlaps.size > 1 ? '一次仅可交换单件物品' : '待购商品不可直接压盖交换' };
    }
    return { ok: false, kind: 'invalid', reason: '无法落位' };
  }

  function updateDragVisuals() {
    if (!dragState || !dragLayer) return;
    clear(dragLayer);
    clearDropHighlights();

    const cellPx = getCellPx();
    const gapPx = getGapPx();
    const step = cellPx + gapPx;
    const def = lookupItemDef(data, dragState.defId);
    const cells = getPieceCells(def, dragState.rot);
    const { w, h } = getShapeDims(def, dragState.rot);
    const tierInfo = DESIGN_TOKENS.tiers[def?.tier || 1] || DESIGN_TOKENS.tiers[1];

    const ghost = el('div', {
      className: 'drag-ghost',
      style: {
        left: `${dragState.pointerX - cellPx / 2}px`,
        top: `${dragState.pointerY - cellPx / 2}px`,
        width: `${w * step}px`,
        height: `${h * step}px`,
      },
    });
    for (const [cx, cy] of cells) {
      ghost.appendChild(el('div', {
        className: 'grid-item-cell-tile',
        style: { left: `${cx * step}px`, top: `${cy * step}px`, background: tierInfo.bg, borderColor: tierInfo.ink },
      }));
    }
    ghost.appendChild(el('div', {
      className: 'grid-item-icon-center',
      style: { left: 0, top: 0, width: `${w * step - gapPx}px`, height: `${h * step - gapPx}px` },
      html: safeIcon('item', dragState.defId, { size: Math.min(w, h) * 32, tier: def?.tier || 1 }),
    }));
    dragLayer.appendChild(ghost);

    const target = hitTestDropTarget(dragState.pointerX, dragState.pointerY);
    dragState.hoverTarget = target;
    const verdict = evaluateDrop(target);

    if (target?.kind === 'grid' && verdict.cells) {
      const cls = verdict.kind === 'valid' ? 'cell-valid' : verdict.kind === 'swap' ? 'cell-swap' : 'cell-invalid';
      for (const [wx, wy] of verdict.cells) {
        const cellEl = target.board.querySelector(`.grid-cell[data-x="${wx}"][data-y="${wy}"]`);
        if (cellEl) cellEl.classList.add(cls);
      }
    } else if (target?.kind === 'gem_socket') {
      const gs = root?.querySelector(`.gem-slot-card[data-socket-index="${target.socketIndex}"]`);
      if (gs) gs.classList.add(verdict.kind === 'fuse' ? 'is-drop-fuse' : verdict.ok ? 'is-drop-valid' : 'is-drop-invalid');
    } else if (target?.kind === 'recycle') {
      root?.querySelector('.recycle-zone')?.classList.add('is-hover');
    }

    if (verdict.reason) {
      dragLayer.appendChild(el('div', {
        className: `drag-reason-pill ${verdict.ok ? (verdict.kind === 'swap' ? 'is-swap' : 'is-ok') : 'is-error'}`,
        style: { left: `${dragState.pointerX + 18}px`, top: `${dragState.pointerY + 18}px` },
        text: verdict.reason,
      }));
    }

    // Touch rotate bar
    if (!touchBarEl && isTouchDevice()) {
      touchBarEl = el('div', { className: 'touch-rotate-bar' }, [
        el('button', { className: 'riso-btn riso-btn-primary', text: '↻ 旋转 90°', onclick: () => rotateHeld(1) }),
        el('button', { className: 'riso-btn', text: '放回原位', onclick: () => { cancelDrag(); render(); } }),
      ]);
      document.body.appendChild(touchBarEl);
    }
  }

  async function attemptDropAt(clientX, clientY) {
    if (!dragState) return;
    const held = { ...dragState };
    const target = hitTestDropTarget(clientX, clientY);
    const verdict = evaluateDrop(target);

    if (!target || !verdict.ok) {
      if (verdict.reason && target) pushLocalToast(verdict.reason, 'warn');
      cancelDrag();
      render();
      return;
    }

    if (verdict.kind === 'recycle') {
      const def = lookupItemDef(data, held.defId);
      cancelDrag();
      const res = controller.sellItem(held.id);
      if (res?.ok === false) pushLocalToast(res.reason || '出售失败', 'warn');
      else { audio?.play('coin'); pushLocalToast(`已回收「${def?.name || ''}」+${verdict.refund} 金`, 'ok'); }
      render();
      return;
    }

    if (verdict.kind === 'inlay') {
      cancelDrag();
      const ok = await confirmDialog({
        title: '确认镶嵌宝石',
        message: '镶嵌后不可自由取下（仅特殊事件/效果可摘除），确定镶嵌至该宝石槽吗？',
        confirmText: '确认镶嵌',
      });
      if (ok) {
        const res = controller.socketGem(held.id, target.socketIndex);
        if (res?.ok === false) pushLocalToast(res.reason || '镶嵌失败', 'warn');
        else audio?.play('gem_inlay');
      }
      render();
      return;
    }

    if (verdict.kind === 'fuse') {
      cancelDrag();
      const existing = controller.getState().run?.inventory?.gemSockets?.[target.socketIndex];
      const res = controller.fuseGems(existing?.instanceId || existing?.id, held.id);
      if (res?.ok === false) pushLocalToast(res.reason || '融合失败', 'warn');
      else audio?.play('gem_inlay');
      render();
      return;
    }

    // Grid drop
    let res = null;
    if (held.source === 'merchant') {
      res = controller.buyShopOffer(held.id, target.loc, target.x, target.y, held.rot);
    } else if (held.source === 'loot') {
      res = controller.placeLootItem(held.id, target.loc, target.x, target.y, held.rot);
    } else if (verdict.kind === 'swap' && verdict.swapItem) {
      // Single-item swap: move held into target, then pick up swapItem
      const swap = verdict.swapItem;
      cancelDrag();
      const moveRes = controller.moveItem(held.id, target.loc, target.x, target.y, held.rot, { allowSwap: true });
      if (moveRes?.ok === false) {
        pushLocalToast(moveRes.reason || '交换失败', 'warn');
        render();
        return;
      }
      audio?.play('paper_rustle');
      if (moveRes?.pickedUpItem || swap) {
        const pick = moveRes?.pickedUpItem || swap;
        startDrag({
          source: target.loc,
          id: pick.instanceId,
          defId: pick.defId,
          instance: pick,
          rot: pick.rot || 0,
          originX: pick.x,
          originY: pick.y,
          originLoc: target.loc,
          clientX,
          clientY,
          pointerMode: 'click',
        });
        return;
      }
      render();
      return;
    } else {
      res = controller.moveItem(held.id, target.loc, target.x, target.y, held.rot);
    }

    cancelDrag();
    if (res?.ok === false) pushLocalToast(res.reason || '无法放置', 'warn');
    else audio?.play(held.source === 'merchant' ? 'coin' : 'paper_rustle');
    render();
  }

  function getUnlockedSet(inv) {
    const set = new Set();
    if (Array.isArray(inv.unlockedCells)) {
      for (const c of inv.unlockedCells) {
        set.add(Array.isArray(c) ? `${c[0]},${c[1]}` : (typeof c === 'string' ? c : `${c.x},${c.y}`));
      }
      return set;
    }
    if (inv.unlockedMask && Array.isArray(inv.unlockedMask)) {
      inv.unlockedMask.forEach((row, y) => row.forEach((v, x) => { if (v) set.add(`${x},${y}`); }));
      return set;
    }
    const cols = inv.cols || GAME_CONFIG.BACKPACK_MAX_COLS;
    const rows = inv.rows || GAME_CONFIG.BACKPACK_MAX_ROWS;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) set.add(`${x},${y}`);
    return set;
  }

  function getExpandableSet(inv) {
    const unlocked = getUnlockedSet(inv);
    const cols = inv.cols || GAME_CONFIG.BACKPACK_MAX_COLS;
    const rows = inv.rows || GAME_CONFIG.BACKPACK_MAX_ROWS;
    const out = new Set();
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const key of unlocked) {
      const [x, y] = key.split(',').map(Number);
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !unlocked.has(`${nx},${ny}`)) {
          out.add(`${nx},${ny}`);
        }
      }
    }
    return out;
  }

  function render() {
    if (!root) return;
    clear(root);

    const state = controller.getState();
    const run = state.run || {};
    const iw = state.interwave || {};
    const inv = run.inventory || {};
    const stats = run.computedStats || {};
    const cleared = run.clearedWaves || 0;
    const totalWaves = run.totalWaves || (run.modeId === 'standard_15' ? 15 : 10);
    const lootList = iw.lootList || [];
    const maxHp = Math.max(1, Math.round(stats.maxHp ?? 120));
    const baseHp = Math.round(iw.interwaveBaseHp ?? run.interwaveBaseHp ?? run.currentHp ?? maxHp);
    const previewHp = Math.min(baseHp, maxHp);

    // TOP BAR
    root.appendChild(el('div', { className: 'iw-topbar' }, [
      el('div', { className: 'topbar-group' }, [
        el('span', { className: 'serif', style: { fontSize: '16px', fontWeight: '900' }, text: `第 ${cleared} / ${totalWaves} 关已过` }),
        el('span', { className: 'iw-hp-badge text-danger' }, [
          `♥ ${previewHp}/${maxHp}`,
          baseHp > maxHp ? el('span', { className: 'iw-basehp-fade', text: `基准 ${baseHp}（放回上限装恢复）` }) : null,
          iw.waveHealAmount ? el('span', { className: 'riso-badge riso-badge-ok', text: `本波回血 +${iw.waveHealAmount}` }) : null,
        ]),
        el('span', { className: 'riso-badge riso-badge-shield mono', text: `🛡 下关初盾 +${Math.round(stats.initShield || 0)}` }),
        el('span', { className: 'riso-badge riso-badge-gold mono', style: { fontSize: '13px' }, text: `💰 ${run.gold ?? 0}` }),
      ]),
      el('div', { className: 'topbar-group' }, [
        el('button', {
          className: `riso-btn riso-btn-sm ${lootList.length ? 'riso-btn-gold' : ''}`,
          text: `🎁 待领战利品 (${lootList.length})`,
          onclick: () => toggleLootList(),
        }),
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '📖 配方/图鉴',
          onclick: () => openCodexOverlay({ data, metaProfile: state.metaProfile }),
        }),
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: '菜单',
          onclick: () => openInterwaveMenu(),
        }),
      ]),
    ]));

    // MAIN WORKBENCH
    const leftCol = el('div', { className: 'iw-left-col' });
    const pendingExp = inv.pendingExpansions ?? run.pendingExpansions ?? 0;

    leftCol.appendChild(el('div', { className: 'iw-bag-toolbar' }, [
      el('button', {
        className: `riso-btn riso-btn-sm ${expandMode ? 'is-active' : (pendingExp > 0 ? 'riso-btn-accent' : '')}`,
        disabled: pendingExp <= 0,
        text: expandMode ? `点击高亮锁格确认扩充（余 ${pendingExp}）` : `扩充背包 (${pendingExp})`,
        onclick: () => { expandMode = !expandMode; audio?.play('ui_click'); render(); },
      }),
      el('div', { style: { display: 'flex', gap: '6px' } }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          disabled: !(inv.canUndo ?? iw.canUndo),
          text: '↶ 撤销',
          onclick: () => { controller.undoLayout?.(); audio?.play('ui_click'); render(); },
        }),
        el('button', {
          className: 'riso-btn riso-btn-sm',
          disabled: !(inv.canRedo ?? iw.canRedo),
          text: '↷ 重做',
          onclick: () => { controller.redoLayout?.(); audio?.play('ui_click'); render(); },
        }),
      ]),
    ]));

    const bpBoard = buildGridBoard({
      loc: 'backpack',
      cols: inv.cols || GAME_CONFIG.BACKPACK_MAX_COLS,
      rows: inv.rows || GAME_CONFIG.BACKPACK_MAX_ROWS,
      unlockedSet: getUnlockedSet(inv),
      expandableSet: expandMode ? getExpandableSet(inv) : null,
      items: inv.items || [],
      starLinks: iw.starLinks || inv.starLinks || [],
      craftLinks: iw.craftLinks || [],
    });
    const gemPanel = buildGemPanel(inv.gemSockets || [null, null, null]);
    leftCol.appendChild(el('div', { className: 'iw-bag-row' }, [bpBoard, gemPanel]));

    const stashCols = inv.stashCols || GAME_CONFIG.BASE_STASH_COLS;
    const stashRows = inv.stashRows || GAME_CONFIG.STASH_ROWS;
    leftCol.appendChild(el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, [
      el('div', { style: { fontWeight: '800', fontSize: '12px' }, text: `固定格暂存区（${stashCols}×${stashRows} · Ctrl+左键快存）` }),
      buildGridBoard({
        loc: 'stash',
        cols: stashCols,
        rows: stashRows,
        unlockedSet: null,
        items: inv.stashItems || [],
      }),
    ]));

    // RIGHT COLUMN (Tabs: Merchant / Books / Mystic Event)
    const rightCol = el('div', { className: 'iw-right-col' });
    const hasEvent = Boolean(iw.mysticEvent);
    const eventDone = Boolean(iw.mysticEvent?.resolved);
    rightCol.appendChild(el('div', { className: 'tab-bar' }, [
      el('button', { className: `tab-btn ${rightTab === 'merchant' ? 'is-active' : ''}`, text: '商人货箱', onclick: () => { rightTab = 'merchant'; audio?.play('ui_click'); render(); } }),
      el('button', { className: `tab-btn ${rightTab === 'books' ? 'is-active' : ''}`, text: '五阶书架', onclick: () => { rightTab = 'books'; audio?.play('ui_click'); render(); } }),
      hasEvent
        ? el('button', {
            className: `tab-btn ${rightTab === 'event' ? 'is-active' : ''}`,
            text: eventDone ? '星界秘境（已结清）' : '✦ 星界秘境 (1)',
            onclick: () => { rightTab = 'event'; audio?.play('ui_click'); render(); },
          })
        : null,
    ]));

    if (rightTab === 'merchant') rightCol.appendChild(buildMerchantPanel(run, iw));
    else if (rightTab === 'books') rightCol.appendChild(buildBookShelfPanel(run, iw));
    else rightCol.appendChild(buildMysticEventPanel(run, iw));

    root.appendChild(el('div', { className: 'iw-main thin-scroll' }, [leftCol, rightCol]));

    // BOTTOM SUMMARY & NEXT WAVE BUTTON
    const permSlots = (run.queue?.slots || []).filter((s) => !s.isTemporary && !s.temp).length;
    const totalSkills = (run.queue?.ownedSkills || []).length;
    root.appendChild(el('div', { className: 'iw-bottom-bar' }, [
      el('div', { className: 'topbar-group' }, [
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: `充能槽预览 (${permSlots}/6)`,
          onclick: () => openStatsModal({ stats, breakdown: run.statBreakdown, currentHp: previewHp, maxHp, interwaveBaseHp: baseHp }),
        }),
        el('button', {
          className: 'riso-btn riso-btn-sm',
          text: `技能与统计 (${totalSkills} 张)`,
          onclick: () => openBattleStatsModal({ run, combat: state.combat, data }),
        }),
        el('span', { className: 'muted', style: { fontSize: '11.5px' }, text: 'Alt 查配方 · Alt+右键 切合成锁 · R/E/Q/滚轮 旋转' }),
      ]),
      el('button', {
        className: 'riso-btn riso-btn-lg riso-btn-primary',
        text: `开始第 ${cleared + 1} 关 ▶`,
        onclick: () => handleStartNextWave(),
      }),
    ]));

    // Slay-the-Spire Loot List Overlay
    if (lootVisible && lootList.length > 0) {
      root.appendChild(buildLootOverlay(lootList, run, iw));
    }

    renderRecipeLines();
  }

  function buildGridBoard({ loc, cols, rows, unlockedSet, expandableSet, saleCells, items, starLinks, craftLinks }) {
    const cellPx = getCellPx();
    const gapPx = getGapPx();
    const step = cellPx + gapPx;

    const board = el('div', {
      className: 'grid-board',
      dataset: { loc },
      style: { '--cols': cols, '--rows': rows },
    });

    const saleSet = new Set((saleCells || []).map((c) => Array.isArray(c) ? `${c[0]},${c[1]}` : `${c.x},${c.y}`));

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const key = `${x},${y}`;
        const locked = unlockedSet ? !unlockedSet.has(key) : false;
        const expandable = expandableSet ? expandableSet.has(key) : false;
        const isSale = saleSet.has(key);
        const cell = el('div', {
          className: `grid-cell ${locked ? 'is-locked' : ''} ${expandable ? 'is-expandable' : ''} ${isSale ? 'is-sale' : ''}`,
          dataset: { x, y },
          onclick: () => {
            if (expandable) {
              const res = controller.unlockBackpackCell(x, y);
              if (res?.ok === false) pushLocalToast(res.reason || '扩格失败', 'warn');
              else {
                audio?.play('gem_inlay');
                const left = controller.getState().run?.inventory?.pendingExpansions ?? 0;
                if (left <= 0) expandMode = false;
              }
              render();
            } else if (dragState && (loc === 'backpack' || loc === 'stash')) {
              attemptDropAt(dragState.pointerX, dragState.pointerY);
            }
          },
        });
        board.appendChild(cell);
      }
    }

    // Place items
    const run = controller.getState().run || {};
    const gold = run.gold ?? 0;
    for (const it of items) {
      const defId = it.defId || it.itemId;
      const def = lookupItemDef(data, defId);
      if (!def) continue;
      const rot = it.rot || 0;
      const cells = getPieceCells(def, rot);
      const { w, h } = getShapeDims(def, rot);
      const tierInfo = DESIGN_TOKENS.tiers[def.tier || 1] || DESIGN_TOKENS.tiers[1];
      const itemId = it.instanceId || it.id;
      const isOrigin = dragState && dragState.id === itemId && dragState.source === loc;
      const effPrice = it.effectivePrice ?? it.price ?? def.price ?? 0;
      const cantAfford = loc === 'merchant' && effPrice > gold;

      const piece = el('div', {
        className: `grid-item-piece ${isOrigin ? 'is-dragging-origin' : ''} ${it.locked ? 'is-shop-pinned' : ''} ${cantAfford ? 'is-cant-afford' : ''}`,
        dataset: { itemId, loc },
        style: {
          left: `${6 + it.x * step}px`,
          top: `${6 + it.y * step}px`,
          width: `${w * step - gapPx}px`,
          height: `${h * step - gapPx}px`,
        },
        onpointerenter: () => { hoveredItemId = itemId; hoveredGridLoc = loc; renderRecipeLines(); },
        onpointerleave: () => { if (hoveredItemId === itemId) { hoveredItemId = null; renderRecipeLines(); } },
        onpointerdown: (e) => {
          if (dragState) {
            // Complete click-to-place/swap onto this tile!
            if (e.button === 0 && (loc === 'backpack' || loc === 'stash')) {
              e.stopPropagation();
              attemptDropAt(e.clientX, e.clientY);
            }
            return;
          }
          if (e.button === 2) {
            e.preventDefault();
            e.stopPropagation();
            if (loc === 'merchant') {
              controller.toggleShopLock(itemId);
              audio?.play('ui_click');
              render();
            } else if (e.altKey) {
              controller.toggleCraftLock(itemId);
              audio?.play('ui_click');
              render();
            }
            return;
          }
          if (e.button !== 0) return;
          e.stopPropagation();

          // Ctrl+Click quick-stash / quick-buy-to-stash
          if (e.ctrlKey || e.metaKey) {
            const res = loc === 'merchant'
              ? controller.quickBuyShopOfferToStash(itemId)
              : controller.quickStashItem(itemId);
            if (res?.ok === false) pushLocalToast(res.reason || '暂存区已满', 'warn');
            else audio?.play(loc === 'merchant' ? 'coin' : 'paper_rustle');
            render();
            return;
          }

          // Click-to-use removal consumable in bag/stash
          if (def.category === 'consumable' && (loc === 'backpack' || loc === 'stash') && !it.dragging) {
            const startX = e.clientX;
            const startY = e.clientY;
            const onCheckUp = (upEvt) => {
              window.removeEventListener('pointerup', onCheckUp);
              if (Math.hypot(upEvt.clientX - startX, upEvt.clientY - startY) < 6) {
                cancelDrag();
                openRemovalModal(it, def);
              }
            };
            window.addEventListener('pointerup', onCheckUp);
          }

          startDrag({
            source: loc,
            id: itemId,
            defId,
            instance: it,
            rot,
            originX: it.x,
            originY: it.y,
            originLoc: loc,
            clientX: e.clientX,
            clientY: e.clientY,
            pointerMode: 'drag',
          });
        },
      });

      for (const [cx, cy] of cells) {
        piece.appendChild(el('div', {
          className: 'grid-item-cell-tile',
          style: { left: `${cx * step}px`, top: `${cy * step}px`, background: tierInfo.bg, borderColor: it.locked ? '#B45309' : tierInfo.ink },
        }));
      }
      piece.appendChild(el('div', {
        className: 'grid-item-icon-center',
        style: { left: 0, top: 0, width: `${w * step - gapPx}px`, height: `${h * step - gapPx}px` },
        html: safeIcon('item', defId, { size: Math.min(w, h) * 30, tier: def.tier || 1 }),
      }));

      // Status / Price / Lock badges
      if (loc === 'stash') {
        const badgeTxt = def.category === 'relic' ? '生效中'
          : def.category === 'gem' ? '待镶嵌'
            : def.category === 'consumable' ? '点击使用' : '未部署';
        const badgeCls = def.category === 'relic' ? 'is-active'
          : def.category === 'gem' ? 'is-gem'
            : def.category === 'consumable' ? 'is-use' : 'is-undeployed';
        piece.appendChild(el('span', { className: `item-corner-badge pos-bl ${badgeCls}`, text: badgeTxt }));
      }
      if (it.craftLocked) {
        piece.appendChild(el('span', { className: 'item-corner-badge pos-tl', text: '🔒' }));
      }
      if (loc === 'merchant') {
        piece.appendChild(el('span', {
          className: `item-corner-badge pos-br ${it.isOnSale ? 'is-sale' : ''}`,
          text: `${effPrice}金`,
        }));
        piece.appendChild(el('button', {
          className: 'item-corner-badge pos-tr is-lock',
          text: it.locked ? '🔒' : '🔓',
          title: '锁定商品保留至下波/刷新后',
          onpointerdown: (e) => e.stopPropagation(),
          onclick: (e) => {
            e.stopPropagation();
            controller.toggleShopLock(itemId);
            audio?.play('ui_click');
            render();
          },
        }));
      }

      bindTooltip(piece, () => buildItemTooltipHtml(def, {
        instance: it,
        priceFormula: it.priceFormula || null,
        extraHint: loc === 'merchant' ? '拖拽/点击购入 · Ctrl+点击购入暂存 · 右键锁定'
          : def.category === 'consumable' ? '点击使用删牌 · 拖拽可移动/回收'
            : '拖拽/点击拿起 · Ctrl+点击暂存 · Alt+右键锁合成',
      }));

      board.appendChild(piece);
    }

    // Star-link markers on backpack
    if (loc === 'backpack' && Array.isArray(starLinks) && starLinks.length) {
      for (const stLink of starLinks) {
        const mx = 6 + (stLink.x + 0.5) * cellPx + stLink.x * gapPx;
        const my = 6 + (stLink.y + 0.5) * cellPx + stLink.y * gapPx;
        const sym = starSymbol(stLink.group);
        const stateCls = stLink.state === 'active' ? 'is-active'
          : stLink.state === 'duplicate' ? 'is-duplicate'
            : stLink.state === 'invalid' ? 'is-invalid' : 'is-empty';
        board.appendChild(el('div', {
          className: `star-marker ${stateCls} ${stLink.pulse ? 'is-pulse' : ''}`,
          style: { left: `${mx}px`, top: `${my}px` },
          text: sym,
        }));
      }
    }

    // Overlay SVG for Alt recipe lines
    if (loc === 'backpack') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'grid-overlay-svg');
      svg.dataset.craftLines = '1';
      board.appendChild(svg);
    }

    return board;
  }

  function renderRecipeLines() {
    const svg = root?.querySelector('svg[data-craft-lines="1"]');
    if (!svg) return;
    clear(svg);
    const iw = controller.getState().interwave || {};
    const inv = controller.getState().run?.inventory || {};
    const links = iw.craftLinks || [];
    if (!altHeld && !links.some((l) => l.ready)) return;
    const cellPx = getCellPx();
    const gapPx = getGapPx();
    const step = cellPx + gapPx;

    for (const lk of links) {
      const a = (inv.items || []).find((i) => i.instanceId === lk.fromId);
      const b = (inv.items || []).find((i) => i.instanceId === lk.toId);
      if (!a || !b) continue;
      if (!altHeld && lk.fromId !== hoveredItemId && lk.toId !== hoveredItemId && !lk.ready) continue;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(6 + a.x * step + cellPx / 2));
      line.setAttribute('y1', String(6 + a.y * step + cellPx / 2));
      line.setAttribute('x2', String(6 + b.x * step + cellPx / 2));
      line.setAttribute('y2', String(6 + b.y * step + cellPx / 2));
      line.setAttribute('stroke', lk.locked ? '#94A3B8' : (lk.ready ? '#CA8A04' : '#2563EB'));
      line.setAttribute('stroke-width', lk.ready ? '3.5' : '2.5');
      if (lk.locked) line.setAttribute('stroke-dasharray', '5 4');
      svg.appendChild(line);
    }
  }

  function buildGemPanel(gemSockets) {
    const panel = el('div', { className: 'gem-panel-iw' }, [
      el('div', { style: { fontWeight: '800', fontSize: '12px' }, text: '侧面宝石槽（3 槽）' }),
    ]);

    for (let i = 0; i < 3; i++) {
      const g = gemSockets[i];
      const slot = el('div', {
        className: 'gem-slot-card',
        dataset: { socketIndex: i },
        onclick: () => {
          if (dragState) attemptDropAt(dragState.pointerX, dragState.pointerY);
        },
      });
      if (!g) {
        slot.append(
          el('div', { className: 'muted', style: { fontWeight: '700', fontSize: '11.5px' }, text: `宝石槽 ${i + 1} · 空` }),
          el('div', { className: 'muted', style: { fontSize: '10px' }, text: '拖入宝石镶嵌' }),
        );
      } else {
        const gType = g.type || g.gemType || g.defId?.replace(/^gem_/, '');
        const gInfo = DESIGN_TOKENS.gems[gType] || { name: gType, color: '#7E22CE' };
        const prog = gemProgressInfo(g.totalExp || 1);
        const pct = prog.isMax ? 100 : (prog.currentInLevel / Math.max(1, prog.needForNext)) * 100;
        slot.append(
          el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
            el('span', { html: safeIcon('gem', gType, { size: 22, level: prog.level }) }),
            el('div', {}, [
              el('b', { style: { fontSize: '11.5px' }, text: `${gInfo.name} Lv.${prog.level}` }),
              el('div', { className: 'mono muted', style: { fontSize: '10px' }, text: prog.isMax ? '已满级' : `${prog.currentInLevel}/${prog.needForNext}` }),
            ]),
          ]),
          el('div', { className: 'gem-exp-bar' }, [
            el('div', { className: 'gem-exp-fill', style: { width: `${pct}%`, background: gInfo.color } }),
          ]),
        );
        const def = lookupItemDef(data, g.defId || `gem_${gType}`);
        if (def) bindTooltip(slot, () => buildItemTooltipHtml(def, { instance: g, extraHint: '拖入同款宝石可吞噬融合' }));
      }
      panel.appendChild(slot);
    }

    const activeSyns = controller.getState().run?.activeGemSynergies || [];
    panel.appendChild(el('button', {
      className: 'riso-btn riso-btn-sm',
      text: `晶石羁绊 (${activeSyns.length}) ›`,
      onclick: () => openCodexOverlay({ data, metaProfile: controller.getState().metaProfile }),
    }));
    return panel;
  }

  function buildMerchantPanel(run, iw) {
    const offers = iw.shopOffers || [];
    const saleCells = iw.saleCells || [];
    const freeRerolls = iw.freeRerollsLeft ?? 0;
    const rerollCost = iw.rerollCost ?? 8;
    const gold = run.gold ?? 0;
    const ratio = run.computedStats?.shopSellRatio ?? GAME_CONFIG.DEFAULT_SELL_RATIO;

    return el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
      el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' } }, [
        el('span', { className: 'muted', style: { fontSize: '11.5px', fontWeight: '700' }, text: '金底=-50%特惠 · 琥珀锁=保留原位' }),
        el('button', {
          className: `riso-btn riso-btn-sm ${freeRerolls > 0 ? 'riso-btn-accent' : 'riso-btn-gold'}`,
          disabled: freeRerolls <= 0 && gold < rerollCost,
          text: freeRerolls > 0
            ? `免费刷新（余 ${freeRerolls} 次）`
            : (gold >= rerollCost ? `刷新货箱（${rerollCost} 金）` : `刷新差 ${rerollCost - gold} 金`),
          onclick: () => {
            const res = controller.rerollShop();
            if (res?.ok === false) pushLocalToast(res.reason || '刷新失败', 'warn');
            else audio?.play('paper_rustle');
            render();
          },
        }),
      ]),
      buildGridBoard({
        loc: 'merchant',
        cols: iw.merchantCols || GAME_CONFIG.MERCHANT_COLS,
        rows: iw.merchantRows || GAME_CONFIG.MERCHANT_ROWS,
        unlockedSet: null,
        saleCells,
        items: offers,
      }),
      el('div', { className: 'recycle-zone' }, [
        el('span', { style: { fontWeight: '800', fontSize: '12.5px' }, text: '♻ 商人回收区' }),
        el('span', { className: 'muted mono', style: { fontSize: '11.5px' }, text: `拖入自有物品按 ${Math.round(ratio * 100)}% 实价回收` }),
      ]),
    ]);
  }

  function buildBookShelfPanel(run, iw) {
    const books = iw.skillBooks || [];
    const gold = run.gold ?? 0;
    const pendingBook = iw.pendingBookPick || null;

    const wrap = el('div', { className: 'book-shelf' });
    if (pendingBook) {
      wrap.appendChild(el('div', { className: 'notice-banner is-amber' }, [
        el('span', { text: `尚有 1 本已付费「${tierName(pendingBook.tier)}」盲盒书待选卡！` }),
        el('button', { className: 'riso-btn riso-btn-sm riso-btn-primary', text: '继续选卡', onclick: () => openBookPickModal(pendingBook) }),
      ]));
    }

    for (let t = 1; t <= 5; t++) {
      const b = books.find((x) => x.tier === t) || { tier: t, price: 20 * t, remaining: 0, quota: 1 };
      const soldOut = (b.remaining ?? 0) <= 0;
      const canAfford = gold >= (b.price ?? 0);
      wrap.appendChild(el('div', { className: `book-row tier-${t} ${soldOut ? 'is-soldout' : ''}` }, [
        el('span', { className: `riso-badge tier-${t}`, text: `${SKILL_TIER_NAMES[t] || t + '阶'}` }),
        el('div', {}, [
          el('div', { className: 'mono', style: { fontWeight: '800' }, text: `剩余 ${b.remaining ?? 0} / ${b.quota ?? 1}` }),
          el('div', { className: 'muted mono', style: { fontSize: '11px' }, text: `单价 ${b.price} 金 · 购后余额 ${Math.max(0, gold - b.price)}` }),
        ]),
        el('button', {
          className: `riso-btn riso-btn-sm ${!soldOut && canAfford ? 'riso-btn-primary' : ''}`,
          disabled: soldOut || !canAfford || Boolean(pendingBook),
          text: soldOut ? '已售罄' : (!canAfford ? `差 ${b.price - gold} 金` : `购买 (${b.price}金)`),
          onclick: () => {
            const res = controller.buySkillBook(t);
            if (res?.ok === false) pushLocalToast(res.reason || '购买失败', 'warn');
            else {
              audio?.play('coin');
              const pb = controller.getState().interwave?.pendingBookPick;
              if (pb) openBookPickModal(pb);
            }
            render();
          },
        }),
      ]));
    }
    return wrap;
  }

  function openBookPickModal(pendingBook) {
    const candidates = pendingBook.candidates || pendingBook.options || [];
    let handle = null;
    const grid = el('div', { className: 'pick3-grid' }, candidates.map((cand) => {
      const skId = typeof cand === 'string' ? cand : (cand.skillId || cand.id);
      const def = lookupSkillDef(data, skId);
      return el('button', {
        className: 'pick-card',
        onclick: () => {
          handle?.close();
          controller.pickSkillBookSkill(skId);
          audio?.play('gem_inlay');
          render();
          const nextPb = controller.getState().interwave?.pendingBookPick;
          if (nextPb) openBookPickModal(nextPb);
        },
      }, [
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
          el('span', { html: safeIcon('skill', skId, { size: 32, tier: def?.tier || 1, school: def?.school }) }),
          el('b', { text: def?.name || skId }),
        ]),
        el('div', { style: { display: 'flex', gap: '4px' } }, [
          def ? el('span', { className: `riso-badge tier-${def.tier}`, text: tierName(def.tier) }) : null,
          def ? el('span', { className: 'riso-badge', text: schoolName(def.school) }) : null,
        ]),
        el('div', { className: 'secondary', style: { fontSize: '12px' }, text: def?.description || '' }),
      ]);
    }));
    handle = openModalDialog({
      title: `盲盒技能书（${tierName(pendingBook.tier)}）· 三选一`,
      body: [
        el('div', { className: 'muted', text: '关闭可暂回工作台查看背包与队列，候选已锁定不重抽。' }),
        grid,
      ],
      size: 'wide',
    });
  }

  function buildMysticEventPanel(run, iw) {
    const ev = iw.mysticEvent;
    if (!ev) return el('div', { className: 'muted', text: '本关无秘境事件' });
    if (ev.resolved) {
      return el('div', { className: 'notice-banner is-teal', text: '秘境已结清，每关限提交 1 次。' });
    }

    const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
    const titleMap = {
      shrine_inscribe: '秘境铭刻祭坛（常驻槽附魔）',
      scroll_rubbing: '星界残卷拓印（获卡/易牌）',
      gem_dissolve: '晶匣解离台（无损摘除宝石）',
    };
    wrap.appendChild(el('div', { className: 'paper-panel', style: { padding: '10px 12px' } }, [
      el('b', { className: 'serif', style: { fontSize: '15px' }, text: ev.title || titleMap[ev.type] || '星界秘境' }),
      el('div', { className: 'secondary', style: { fontSize: '12px', marginTop: '3px' }, text: ev.description || '' }),
    ]));

    if (ev.type === 'shrine_inscribe') {
      const options = ev.options || ev.inscriptions || [];
      wrap.appendChild(el('div', { className: 'event-cards-row' }, options.map((opt) =>
        el('div', {
          className: `event-choice-card ${selectedEventChoice === opt.id ? 'is-selected' : ''}`,
          style: { cursor: 'pointer' },
          onclick: () => { selectedEventChoice = opt.id; render(); },
        }, [
          el('b', { text: opt.name }),
          el('div', { className: 'secondary', style: { fontSize: '11.5px' }, text: opt.description || '' }),
        ]))));
      const allSlots = run.queue?.slots || [];
      const permSlots = allSlots.filter((s) => !s.isTemporary && !s.temp);
      const tempCount = allSlots.length - permSlots.length;
      if (selectedEventSlotIdx === null && permSlots.length > 0) {
        const uninscribed = permSlots.findIndex((s) => !s.shrineInscription);
        selectedEventSlotIdx = uninscribed >= 0 ? uninscribed : 0;
      }
      wrap.appendChild(el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }, [
        el('span', { style: { fontWeight: '700' }, text: '选择常驻槽：' }),
        ...permSlots.map((sl, idx) => {
          const b = DESIGN_TOKENS.slotBadges[(sl.badgeIndex ?? idx) % 6];
          return el('button', {
            className: `riso-btn riso-btn-sm ${selectedEventSlotIdx === idx ? 'is-active' : ''}`,
            text: `${b.roman}号槽${sl.shrineInscription ? ' (覆盖旧铭刻)' : ''}`,
            onclick: () => { selectedEventSlotIdx = idx; render(); },
          });
        }),
        tempCount > 0 ? el('span', { className: 'riso-badge riso-badge-muted', title: '临时栏不可挂载附魔', text: `临时栏×${tempCount}（不可铭刻）` }) : null,
      ]));
      wrap.appendChild(el('button', {
        className: 'riso-btn riso-btn-primary',
        disabled: !selectedEventChoice || selectedEventSlotIdx === null,
        text: '确认铭刻',
        onclick: () => {
          const res = controller.resolveMysticEvent({ action: 'inscribe', inscriptionId: selectedEventChoice, slotIndex: selectedEventSlotIdx });
          if (res?.ok === false) pushLocalToast(res.reason || '铭刻失败', 'warn');
          else audio?.play('gem_inlay');
          render();
        },
      }));
    } else if (ev.type === 'scroll_rubbing') {
      const baseHp = iw.interwaveBaseHp ?? run.currentHp ?? 100;
      const afterSac = Math.max(1, Math.floor(baseHp * 0.75));
      wrap.appendChild(el('div', { className: 'event-cards-row' }, [
        el('div', { className: 'event-choice-card' }, [
          el('b', { text: '流派共鸣' }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: '免费抽取一张目标流派技能' }),
          el('button', { className: 'riso-btn riso-btn-sm riso-btn-primary', text: '选择共鸣', onclick: () => { controller.resolveMysticEvent({ action: 'resonance' }); render(); } }),
        ]),
        el('div', { className: 'event-choice-card' }, [
          el('b', { text: '燃血求法' }),
          el('div', { className: 'text-danger', style: { fontSize: '12px', fontWeight: '700' }, text: `扣减 25% 基准生命：${baseHp} → ${afterSac} HP` }),
          el('button', { className: 'riso-btn riso-btn-sm riso-btn-danger', text: '献祭求法', onclick: () => { controller.resolveMysticEvent({ action: 'blood_draft' }); render(); } }),
        ]),
        el('div', { className: 'event-choice-card' }, [
          el('b', { text: '等价易卷' }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: '移除白/绿非衍生技能换高阶（不涨删牌价）' }),
          el('button', { className: 'riso-btn riso-btn-sm', text: '选择易卷', onclick: () => { const r = controller.resolveMysticEvent({ action: 'trade' }); if (r?.ok === false) pushLocalToast(r.reason, 'warn'); render(); } }),
        ]),
      ]));
    } else if (ev.type === 'gem_dissolve') {
      const sockets = run.inventory?.gemSockets || [];
      wrap.appendChild(el('div', { className: 'event-cards-row' }, [
        el('div', { className: 'event-choice-card' }, [
          el('b', { text: '无损解离宝石' }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: '携完整 totalExp 退回背包/暂存区空格' }),
          el('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
            sockets.map((g, i) => g
              ? el('button', {
                  className: 'riso-btn riso-btn-sm riso-btn-accent',
                  text: `摘除槽${i + 1}`,
                  onclick: () => {
                    const r = controller.resolveMysticEvent({ action: 'extract', socketIndex: i });
                    if (r?.ok === false) pushLocalToast(r.reason || '背包与暂存区已满，请先腾出 1 格空位', 'warn');
                    else audio?.play('gem_inlay');
                    render();
                  },
                })
              : el('span', { className: 'riso-badge riso-badge-muted', text: `槽${i + 1}空` }))),
        ]),
        el('div', { className: 'event-choice-card' }, [
          el('b', { text: '晶簇馈赠' }),
          el('div', { className: 'secondary', style: { fontSize: '12px' }, text: '获得 1 颗随机 1 级宝石（满仓进战利品列表）' }),
          el('button', { className: 'riso-btn riso-btn-sm riso-btn-gold', text: '领取宝石', onclick: () => { controller.resolveMysticEvent({ action: 'gift_gem' }); audio?.play('chest_pickup'); render(); } }),
        ]),
      ]));
    }

    wrap.appendChild(el('button', {
      className: 'riso-btn riso-btn-sm riso-btn-ghost',
      style: { alignSelf: 'flex-start' },
      text: '离开秘境（无损放弃）',
      onclick: () => { controller.resolveMysticEvent({ action: 'leave' }); render(); },
    }));
    return wrap;
  }

  function buildLootOverlay(lootList, run, iw) {
    const isDimmed = dragState?.source === 'loot';
    const gold = run.gold ?? 0;

    const listEl = el('div', { className: 'loot-drawer-list' });
    for (const entry of lootList) {
      if (entry.kind === 'free_skill_draft') {
        listEl.appendChild(el('div', { className: 'loot-row' }, [
          el('div', {}, [
            el('b', { text: '✨ 免费技能三选一' }),
            el('div', { className: 'muted', style: { fontSize: '11px' }, text: `跳过 +${run.computedStats?.skipDraftGoldFlat ?? 15} 金${iw.draftRerollsLeft ? ` · 可重随 ${iw.draftRerollsLeft} 次` : ''}` }),
          ]),
          el('button', {
            className: 'riso-btn riso-btn-sm riso-btn-primary',
            text: '展开选卡',
            onclick: () => openFreeDraftModal(entry, run, iw),
          }),
        ]));
      } else if (entry.kind === 'paid_chest' && !entry.opened) {
        const cost = entry.cost ?? 0;
        const canAfford = gold >= cost;
        listEl.appendChild(el('div', { className: `loot-row ${!canAfford ? 'is-disabled' : ''}` }, [
          el('div', {}, [
            el('b', { text: entry.label || (entry.isRelic ? '🏺 遗物箱' : '📦 道具箱') }),
            el('div', { className: 'muted mono', style: { fontSize: '11px' }, text: `锁定开启价 ${cost} 金 · 当前幸运 ${(run.computedStats?.luck || 0).toFixed(1)}` }),
          ]),
          el('button', {
            className: 'riso-btn riso-btn-sm riso-btn-gold',
            disabled: !canAfford,
            text: canAfford ? `开启 (${cost}金)` : `差 ${cost - gold} 金`,
            onclick: () => {
              const res = controller.openLootChest(entry.id);
              if (res?.ok === false) pushLocalToast(res.reason || '开启失败', 'warn');
              else {
                audio?.play('chest_pickup');
                const updated = (controller.getState().interwave?.lootList || []).find((x) => x.id === entry.id);
                if (updated?.threeOptions?.length) openChestThreeModal(updated);
              }
              render();
            },
          }),
        ]));
      } else if (entry.threeOptions?.length) {
        listEl.appendChild(el('div', { className: 'loot-row is-paid-ready' }, [
          el('b', { text: '已付费 · 宝箱三选一待定' }),
          el('button', { className: 'riso-btn riso-btn-sm riso-btn-primary', text: '继续挑选', onclick: () => openChestThreeModal(entry) }),
        ]));
      } else {
        const defId = entry.itemDefId || entry.defId;
        const def = lookupItemDef(data, defId);
        listEl.appendChild(el('div', { className: 'loot-row is-paid-ready' }, [
          el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
            def ? el('span', { html: safeIcon('item', defId, { size: 28, tier: def.tier || 1 }) }) : null,
            el('div', {}, [
              el('b', { text: def?.name || entry.label || defId }),
              el('div', { className: 'text-ok', style: { fontSize: '11px', fontWeight: '700' }, text: entry.paid ? '已付费 · 点击放入网格' : '免费待领 · 点击放入网格' }),
            ]),
          ]),
          el('button', {
            className: 'riso-btn riso-btn-sm riso-btn-accent',
            text: '抓起放置',
            onclick: (e) => startDrag({
              source: 'loot',
              id: entry.id,
              defId,
              instance: entry,
              rot: 0,
              clientX: e.clientX,
              clientY: e.clientY,
              pointerMode: 'click',
            }),
          }),
        ]));
      }
    }

    return el('div', { className: `loot-overlay ${isDimmed ? 'is-dimmed' : ''}` }, [
      el('div', { className: 'paper-card loot-drawer' }, [
        el('div', { className: 'loot-drawer-head' }, [
          el('span', { className: 'serif', style: { fontSize: '16px', fontWeight: '900' }, text: `🎁 过关战利品列表（${lootList.length}）` }),
          el('button', { className: 'riso-btn riso-btn-sm', text: '隐藏 (Tab)', onclick: () => { lootVisible = false; render(); } }),
        ]),
        listEl,
        el('div', { className: 'loot-drawer-foot' }, [
          el('span', { className: 'muted', style: { fontSize: '11px' }, text: '隐藏不会丢失奖励；抓起物品后列表自动半透明退避' }),
          el('button', { className: 'riso-btn riso-btn-sm', text: '整理背包', onclick: () => { lootVisible = false; render(); } }),
        ]),
      ]),
    ]);
  }

  function openFreeDraftModal(entry, run, iw) {
    let handle = null;
    const renderBody = () => {
      const st = controller.getState();
      const freshEntry = (st.interwave?.lootList || []).find((x) => x.id === entry.id) || entry;
      const cands = freshEntry.candidates || freshEntry.options || [];
      const rerolls = st.interwave?.draftRerollsLeft ?? iw.draftRerollsLeft ?? 0;
      const skipGold = st.run?.computedStats?.skipDraftGoldFlat ?? 15;
      return el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, [
        el('div', { className: 'pick3-grid' }, cands.map((cand) => {
          const skId = typeof cand === 'string' ? cand : (cand.skillId || cand.id);
          const def = lookupSkillDef(data, skId);
          return el('button', {
            className: 'pick-card',
            onclick: () => {
              handle?.close();
              controller.pickFreeDraftSkill(entry.id, skId);
              audio?.play('gem_inlay');
              render();
            },
          }, [
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
              el('span', { html: safeIcon('skill', skId, { size: 32, tier: def?.tier || 1, school: def?.school }) }),
              el('b', { text: def?.name || skId }),
            ]),
            el('div', { className: 'secondary', style: { fontSize: '12px' }, text: def?.description || '' }),
          ]);
        })),
        el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } }, [
          el('button', {
            className: 'riso-btn riso-btn-gold',
            text: `跳过选卡 (+${skipGold} 金)`,
            onclick: () => {
              handle?.close();
              controller.skipFreeDraft(entry.id);
              audio?.play('coin');
              render();
            },
          }),
          rerolls > 0
            ? el('button', {
                className: 'riso-btn riso-btn-accent',
                text: `重随候选（本局余 ${rerolls} 次）`,
                onclick: () => {
                  controller.rerollFreeDraft(entry.id);
                  audio?.play('paper_rustle');
                  handle?.close();
                  openFreeDraftModal(entry, controller.getState().run, controller.getState().interwave);
                },
              })
            : null,
        ]),
      ]);
    };
    handle = openModalDialog({ title: '✨ 免费技能三选一', body: renderBody(), size: 'wide' });
  }

  function openChestThreeModal(entry) {
    let handle = null;
    const opts = entry.threeOptions || [];
    const grid = el('div', { className: 'pick3-grid' }, opts.map((opt) => {
      const defId = typeof opt === 'string' ? opt : (opt.defId || opt.id);
      const def = lookupItemDef(data, defId);
      return el('button', {
        className: 'pick-card',
        onclick: () => {
          handle?.close();
          controller.pickChestThreeOption(entry.id, defId);
          audio?.play('gem_inlay');
          render();
        },
      }, [
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
          el('span', { html: safeIcon('item', defId, { size: 32, tier: def?.tier || 1 }) }),
          el('b', { text: def?.name || defId }),
        ]),
        el('div', { className: 'secondary', style: { fontSize: '12px' }, text: def?.description || '' }),
      ]);
    }));
    handle = openModalDialog({
      title: '宝箱三选一（可关闭先看背包形状）',
      body: grid,
      size: 'wide',
    });
  }

  function openRemovalModal(itemInst, itemDef) {
    const preview = controller.previewRemovalConsumable?.(itemInst.instanceId || itemInst.id) || {};
    const candidates = preview.candidates || [];
    if (!candidates.length) {
      pushLocalToast(preview.reason || '至少保留 1 张可循环技能', 'warn');
      return;
    }
    let handle = null;
    const list = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, candidates.map((c) => {
      const def = lookupSkillDef(data, c.skillId || c.id);
      return el('div', { className: 'loot-row' }, [
        el('div', {}, [
          el('b', { text: def?.name || c.skillId }),
          el('div', { className: 'muted', style: { fontSize: '11px' }, text: `${c.locationLabel || ''}${c.bondWarning ? ` · ⚠ ${c.bondWarning}` : ''}` }),
        ]),
        el('button', {
          className: 'riso-btn riso-btn-sm riso-btn-danger',
          text: '移除此牌',
          onclick: () => {
            handle?.close();
            const res = controller.useRemovalConsumable(itemInst.instanceId || itemInst.id, c.uid || c.skillUid);
            if (res?.ok === false) pushLocalToast(res.reason || '移除失败', 'warn');
            else audio?.play('paper_rustle');
            render();
          },
        }),
      ]);
    }));
    handle = openModalDialog({
      title: `使用「${itemDef.name}」`,
      body: [
        el('div', { className: 'notice-banner is-amber', text: preview.mode === 'exact' ? '自选移除 1 张非衍生技能（关闭不消耗）。' : '已为本卷轴缓存 3 张候选（关闭重开不重抽）。' }),
        list,
      ],
      size: 'wide',
    });
  }

  async function handleStartNextWave() {
    const check = controller.checkStartNextWave?.() || { ok: true };
    if (check.hardErrors?.length || check.ok === false) {
      pushLocalToast(check.hardErrors?.[0] || check.reason || '开战校验未通过', 'error', 3600);
      return;
    }
    const unclaimed = controller.getState().interwave?.lootList || [];
    if (unclaimed.length > 0 || check.warnings?.length) {
      const paidUnplaced = unclaimed.filter((x) => x.paid && x.kind !== 'free_skill_draft').length;
      const detail = [
        paidUnplaced ? `<div style="color:#DC2626;font-weight:800;">• 尚有 ${paidUnplaced} 件已付费开出但未放入网格的物品！</div>` : '',
        unclaimed.length - paidUnplaced > 0 ? `<div>• 尚有 ${unclaimed.length - paidUnplaced} 项未处理的战利品/选卡/宝箱</div>` : '',
      ].join('');
      const goBack = await confirmDialog({
        title: '仍有未结清的过关战利品',
        message: '确认要放弃剩余项并直接开始下一关吗？',
        detailHtml: detail,
        confirmText: '放弃剩余项并开战',
        cancelText: '返回战利品列表',
        danger: true,
        focusCancel: true,
      });
      if (!goBack) {
        lootVisible = true;
        render();
        return;
      }
    }
    audio?.play('portal_open');
    controller.startNextWave({ ignoreUnclaimedLoot: true });
  }

  function openInterwaveMenu() {
    if (activeMenuModal) return;
    const run = controller.getState().run || {};
    const cleared = run.clearedWaves || 0;
    const body = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
      el('button', { className: 'riso-btn riso-btn-primary', text: '继续整备', onclick: () => activeMenuModal?.close() }),
      el('button', { className: 'riso-btn', text: '角色属性面板', onclick: () => openStatsModal({ stats: run.computedStats || {}, breakdown: run.statBreakdown, maxHp: run.computedStats?.maxHp }) }),
      el('button', { className: 'riso-btn', text: '⚙ 设置', onclick: () => { activeMenuModal?.close(); onOpenSettings?.({ fromMainMenu: false }); } }),
      el('div', { style: { borderTop: '1.5px dashed rgba(30,36,43,0.25)', margin: '6px 0' } }),
      el('button', {
        className: 'riso-btn riso-btn-gold',
        text: '暂离回主菜单',
        onclick: async () => {
          const ok = await confirmDialog({
            title: '暂离回主菜单',
            message: `将保留第 ${cleared} 关刚结束时的存档；本波整备期间的变动不保存。`,
            confirmText: '确认暂离',
          });
          if (ok) { activeMenuModal?.close(); controller.leaveToMainMenu(); }
        },
      }),
      el('button', {
        className: 'riso-btn riso-btn-danger',
        text: '放弃本局并结算',
        onclick: async () => {
          const ok = await confirmDialog({
            title: '放弃本局并结算',
            message: '立即结束本局并按已过关进度结算秘仪星尘，存档将终结且不可恢复。',
            confirmText: '确认放弃结算',
            danger: true,
            focusCancel: true,
          });
          if (ok) { activeMenuModal?.close(); controller.abandonRun(); }
        },
      }),
    ]);
    activeMenuModal = openModalDialog({ title: '整备菜单', body, onClose: () => { activeMenuModal = null; } });
  }

  return {
    mount,
    destroy,
    render,
    handleEsc,
    toggleLootList,
    cancelDrag,
    isDragging,
  };
}

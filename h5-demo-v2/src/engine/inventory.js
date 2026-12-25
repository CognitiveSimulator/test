/**
 * Spatial Backpack Grid, 0/90/180/270 Rotation, Kill Expansion,
 * 4-State Star-Link Resolver, Post-Wave Crafting, 3-Socket Gem Inlay/Fusion
 * & Pure Layout Undo/Redo Stack (Docs 04, 07, 12, 17, 18)
 */

import {
  GAME_CONFIG,
  ITEM_CATEGORIES,
  gemLevelFromExp,
  gemProgressInfo,
} from '../core/contracts.js';
import { resolveItemDef, resolveGemType } from './stats.js';

export const VALID_ROTATIONS = Object.freeze([0, 90, 180, 270]);

export function normalizeRotation(rot) {
  const r = (((Number(rot) || 0) % 360) + 360) % 360;
  if (r === 90 || r === 180 || r === 270) return r;
  return 0;
}

export function normalizeShape(shape) {
  if (!Array.isArray(shape) || shape.length === 0) return [[0, 0]];
  const pts = [];
  const seen = new Set();
  for (const cell of shape) {
    const x = Array.isArray(cell) ? Math.round(Number(cell[0]) || 0) : Math.round(Number(cell?.x ?? cell?.dx) || 0);
    const y = Array.isArray(cell) ? Math.round(Number(cell[1]) || 0) : Math.round(Number(cell?.y ?? cell?.dy) || 0);
    const key = `${x},${y}`;
    if (!seen.has(key)) {
      seen.add(key);
      pts.push([x, y]);
    }
  }
  return pts.length > 0 ? pts : [[0, 0]];
}

/**
 * Unrotated solid-cell bounding box (width w, height h). Star marks never affect w or h (Doc 07 §2.3).
 */
export function getUnrotatedBounds(shape) {
  const pts = normalizeShape(shape);
  let maxX = 0;
  let maxY = 0;
  for (const [x, y] of pts) {
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    width: Math.max(1, maxX + 1),
    height: Math.max(1, maxY + 1),
  };
}

/**
 * Exact 0°/90°/180°/270° rotation around unrotated bounding box w × h (Doc 07 §2.3).
 * Works identically for solid cells, grab anchors, and negative/out-of-bounds star offsets.
 */
export function rotatePoint(x, y, rotation, width, height) {
  const rot = normalizeRotation(rotation);
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  switch (rot) {
    case 90:
      return [h - 1 - y, x];
    case 180:
      return [w - 1 - x, h - 1 - y];
    case 270:
      return [y, w - 1 - x];
    case 0:
    default:
      return [x, y];
  }
}

export function getRotatedBounds(shape, rotation) {
  const { width, height } = getUnrotatedBounds(shape);
  const rot = normalizeRotation(rotation);
  return rot === 90 || rot === 270
    ? { width: height, height: width }
    : { width, height };
}

export function getItemWorldCells(itemOrSpec, itemDef = null) {
  const rawShape = itemDef?.shape || itemOrSpec?.shape || [[0, 0]];
  const shape = normalizeShape(rawShape);
  const { width, height } = getUnrotatedBounds(shape);
  const gx = Math.round(Number(itemOrSpec?.gridX ?? itemOrSpec?.x) || 0);
  const gy = Math.round(Number(itemOrSpec?.gridY ?? itemOrSpec?.y) || 0);
  const rot = normalizeRotation(itemOrSpec?.rotation ?? itemOrSpec?.rot);

  return shape.map(([lx, ly]) => {
    const [rx, ry] = rotatePoint(lx, ly, rot, width, height);
    return [gx + rx, gy + ry];
  });
}

export function getItemStarGroups(itemDef) {
  if (!itemDef || typeof itemDef !== 'object') return [];
  if (Array.isArray(itemDef.groups)) return itemDef.groups;
  if (Array.isArray(itemDef.starGroups)) return itemDef.starGroups;
  return [];
}

/**
 * Returns rotated world coordinates for every star-link group (`★`, `◆`, `▲`) on an item (Doc 07 §2.3 & §3.1).
 */
export function getItemStarWorldCells(itemOrSpec, itemDef) {
  const groups = getItemStarGroups(itemDef);
  if (groups.length === 0) return [];

  const shape = normalizeShape(itemDef?.shape || itemOrSpec?.shape || [[0, 0]]);
  const { width, height } = getUnrotatedBounds(shape);
  const gx = Math.round(Number(itemOrSpec?.gridX ?? itemOrSpec?.x) || 0);
  const gy = Math.round(Number(itemOrSpec?.gridY ?? itemOrSpec?.y) || 0);
  const rot = normalizeRotation(itemOrSpec?.rotation ?? itemOrSpec?.rot);

  return groups.map((group, idx) => {
    const offsets = Array.isArray(group.offsets) ? group.offsets : [];
    const worldCells = offsets.map((off) => {
      const ox = Array.isArray(off) ? Number(off[0]) || 0 : Number(off?.dx ?? off?.x) || 0;
      const oy = Array.isArray(off) ? Number(off[1]) || 0 : Number(off?.dy ?? off?.y) || 0;
      if (group.boardAligned) {
        // Board-aligned offsets (e.g. "strictly directly above") do not rotate direction
        const anchor = Array.isArray(group.anchorCell) ? group.anchorCell : [0, 0];
        const [arx, ary] = rotatePoint(anchor[0], anchor[1], rot, width, height);
        return [gx + arx + ox, gy + ary + oy];
      }
      const [rx, ry] = rotatePoint(ox, oy, rot, width, height);
      return [gx + rx, gy + ry];
    });
    return {
      groupId: group.id || `group_${idx}`,
      mark: group.mark || '★',
      worldCells,
      group,
    };
  });
}

function cellKey(x, y) {
  return `${x},${y}`;
}

export function buildUnlockedCellSet(inventoryState) {
  const set = new Set();
  for (const cell of inventoryState?.unlockedCells || []) {
    const x = Array.isArray(cell) ? cell[0] : cell.x;
    const y = Array.isArray(cell) ? cell[1] : cell.y;
    set.add(cellKey(x, y));
  }
  return set;
}

/**
 * Validates placing an item in `backpack`, `stash`, or `merchant` grid (Doc 07 §2.1–2.2, §5.2).
 */
export function validateGridPlacement(inventoryState, placement, itemDef, opts = {}, data = null) {
  const location = placement?.location;
  if (location !== 'backpack' && location !== 'stash' && location !== 'merchant') {
    return { valid: false, reason: 'invalid_location', reasonText: '非法放置区域', overlappedIds: [] };
  }

  const cols =
    location === 'backpack'
      ? inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS
      : location === 'stash'
        ? inventoryState.stashCols || GAME_CONFIG.BASE_STASH_COLS
        : opts.merchantCols || GAME_CONFIG.MERCHANT_COLS;

  const rows =
    location === 'backpack'
      ? inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS
      : location === 'stash'
        ? inventoryState.stashRows || GAME_CONFIG.STASH_ROWS
        : opts.merchantRows || GAME_CONFIG.MERCHANT_ROWS;

  const worldCells = getItemWorldCells(placement, itemDef);
  const unlockedSet = location === 'backpack' ? buildUnlockedCellSet(inventoryState) : null;

  for (const [wx, wy] of worldCells) {
    if (wx < 0 || wy < 0 || wx >= cols || wy >= rows) {
      return { valid: false, reason: 'out_of_bounds', reasonText: '超出网格边界', overlappedIds: [], worldCells };
    }
    if (unlockedSet && !unlockedSet.has(cellKey(wx, wy))) {
      return { valid: false, reason: 'locked_cell', reasonText: '压住尚未解锁的背包锁格', overlappedIds: [], worldCells };
    }
  }

  const ignoreSet = new Set(opts.ignoreInstanceIds || []);
  if (placement.instanceId) ignoreSet.add(placement.instanceId);

  // Check permanent slot cap (MAX_PERMANENT_SLOTS = 6) when deploying a new slotModule into backpack
  const category = placement.category || itemDef?.category;
  if (location === 'backpack' && category === ITEM_CATEGORIES.SLOT_MODULE) {
    const basePermSlots = Math.max(1, Number(opts.basePermanentSlots) || 1);
    let existingModulesInBackpack = 0;
    for (const it of inventoryState.items || []) {
      if (ignoreSet.has(it.instanceId)) continue;
      const itDef = data ? resolveItemDef(it.defId, data) : null;
      const cat = it.category || itDef?.category;
      if (it.location === 'backpack' && cat === ITEM_CATEGORIES.SLOT_MODULE) {
        existingModulesInBackpack += 1;
      }
    }
    if (!opts.allowSwap && basePermSlots + existingModulesInBackpack + 1 > GAME_CONFIG.MAX_PERMANENT_SLOTS) {
      return {
        valid: false,
        reason: 'max_permanent_slots',
        reasonText: `常驻槽上限为 ${GAME_CONFIG.MAX_PERMANENT_SLOTS}，请先放入暂存区`,
        overlappedIds: [],
        worldCells,
      };
    }
  }

  const targetCellSet = new Set(worldCells.map(([x, y]) => cellKey(x, y)));
  const overlappedIds = [];
  const existingList =
    location === 'merchant'
      ? opts.merchantOffers || []
      : (inventoryState.items || []).filter((it) => it.location === location);

  for (const other of existingList) {
    const otherId = other.instanceId || other.offerId;
    if (ignoreSet.has(otherId)) continue;
    const otherDef = other.itemDef || (data ? resolveItemDef(other.defId, data) : null);
    const otherCells = getItemWorldCells(other, otherDef);
    for (const [ox, oy] of otherCells) {
      if (targetCellSet.has(cellKey(ox, oy))) {
        overlappedIds.push(otherId);
        break;
      }
    }
  }

  if (overlappedIds.length > 0) {
    if (opts.allowSwap) {
      // If deploying a slotModule via swap, ensure non-swapped modules don't exceed cap 6
      if (location === 'backpack' && category === ITEM_CATEGORIES.SLOT_MODULE) {
        const swapIgnore = new Set([...ignoreSet, ...overlappedIds]);
        const basePermSlots = Math.max(1, Number(opts.basePermanentSlots) || 1);
        let remainingModules = 0;
        for (const it of inventoryState.items || []) {
          if (swapIgnore.has(it.instanceId)) continue;
          const itDef = data ? resolveItemDef(it.defId, data) : null;
          if (it.location === 'backpack' && (it.category || itDef?.category) === ITEM_CATEGORIES.SLOT_MODULE) {
            remainingModules += 1;
          }
        }
        if (basePermSlots + remainingModules + 1 > GAME_CONFIG.MAX_PERMANENT_SLOTS) {
          return {
            valid: false,
            reason: 'max_permanent_slots',
            reasonText: `常驻槽上限为 ${GAME_CONFIG.MAX_PERMANENT_SLOTS}，请先放入暂存区`,
            overlappedIds,
            worldCells,
          };
        }
      }
      return { valid: true, mode: 'swap', overlappedIds, worldCells };
    }
    return { valid: false, reason: 'overlap', reasonText: '与已有物品占格重叠', overlappedIds, worldCells };
  }

  return { valid: true, mode: 'place', overlappedIds: [], worldCells };
}

/**
 * Finds the first valid non-overlapping placement in `targetLoc` (`stash`, `backpack`, or `merchant`).
 */
export function findFirstFreePlacement(inventoryState, targetLoc, itemDef, opts = {}, data = null) {
  const cols =
    targetLoc === 'backpack'
      ? inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS
      : targetLoc === 'stash'
        ? inventoryState.stashCols || GAME_CONFIG.BASE_STASH_COLS
        : opts.merchantCols || GAME_CONFIG.MERCHANT_COLS;
  const rows =
    targetLoc === 'backpack'
      ? inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS
      : targetLoc === 'stash'
        ? inventoryState.stashRows || GAME_CONFIG.STASH_ROWS
        : opts.merchantRows || GAME_CONFIG.MERCHANT_ROWS;

  const pref = normalizeRotation(opts.preferredRotation ?? 0);
  const rotations = opts.fixedRotation
    ? [pref]
    : Array.from(new Set([pref, 0, 90, 180, 270]));

  for (const rot of rotations) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const candidate = {
          location: targetLoc,
          gridX: x,
          gridY: y,
          rotation: rot,
          instanceId: opts.instanceId,
          category: itemDef?.category,
        };
        const check = validateGridPlacement(inventoryState, candidate, itemDef, { ...opts, allowSwap: false }, data);
        if (check.valid) {
          return { gridX: x, gridY: y, rotation: rot, worldCells: check.worldCells };
        }
      }
    }
  }
  return null;
}

// ==================== Kill-Based Backpack Expansion (Doc 07 §1) ====================

export function getExpansionThreshold(expansion) {
  const base = Number(expansion?.baseThreshold) || GAME_CONFIG.EXPANSION_BASE_THRESHOLD;
  const step = Number(expansion?.stepIncrement) || GAME_CONFIG.EXPANSION_STEP_INCREMENT;
  const earned = Math.max(0, Math.floor(Number(expansion?.earned) || 0));
  return base + step * earned;
}

export function getRemainingLockedCellCount(inventoryState) {
  const total =
    (inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS) *
    (inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS);
  const unlocked = (inventoryState.unlockedCells || []).length;
  return Math.max(0, total - unlocked);
}

/**
 * Adds deduplicated valid kills toward backpack expansion (Doc 07 §1.4).
 * Threshold increments by `earned` (`10 + 2 * earned`), caps `pending` at remaining locked cells.
 */
export function addExpansionKills(inventoryState, validKillsCount) {
  const k = Math.max(0, Math.floor(Number(validKillsCount) || 0));
  const exp = inventoryState.expansion;
  const remainingLocked = getRemainingLockedCellCount(inventoryState);

  if (!exp || remainingLocked <= 0) {
    if (exp) exp.progress = 0;
    return { gained: 0, pending: exp?.pending || 0, progress: 0, nextThreshold: null };
  }

  if (exp.pending >= remainingLocked) {
    exp.pending = remainingLocked;
    exp.progress = 0;
    return { gained: 0, pending: exp.pending, progress: 0, nextThreshold: null };
  }

  if (k > 0) {
    exp.progress = Math.max(0, Math.floor(Number(exp.progress) || 0)) + k;
  }

  let gained = 0;
  while (exp.pending < remainingLocked) {
    const threshold = getExpansionThreshold(exp);
    if (exp.progress < threshold) break;
    exp.progress -= threshold;
    exp.earned += 1;
    exp.pending += 1;
    gained += 1;
  }

  if (exp.pending >= remainingLocked) {
    exp.progress = 0;
  }

  return {
    gained,
    pending: exp.pending,
    progress: exp.progress,
    nextThreshold: exp.pending >= remainingLocked ? null : getExpansionThreshold(exp),
  };
}

/**
 * Returns all locked cells in backpack bounds that share a CARDINAL edge with an unlocked cell (Doc 07 §1.4).
 */
export function getExpandableBoundaryCells(inventoryState) {
  const cols = inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS;
  const rows = inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS;
  const unlockedSet = buildUnlockedCellSet(inventoryState);
  const candidates = [];

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (unlockedSet.has(cellKey(x, y))) continue;
      const hasCardinalNeighbor =
        unlockedSet.has(cellKey(x - 1, y)) ||
        unlockedSet.has(cellKey(x + 1, y)) ||
        unlockedSet.has(cellKey(x, y - 1)) ||
        unlockedSet.has(cellKey(x, y + 1));
      if (hasCardinalNeighbor) {
        candidates.push([x, y]);
      }
    }
  }
  return candidates;
}

/**
 * Unlocks one cardinal-adjacent cell during interwave prep, consuming 1 `expansion.pending` (Doc 07 §1.4).
 */
export function unlockCell(inventoryState, x, y, layoutHistory = null) {
  const exp = inventoryState?.expansion;
  if (!exp || exp.pending <= 0) {
    return { ok: false, reason: 'no_pending_expansion', reasonText: '没有可用的扩格次数' };
  }
  const cx = Math.round(Number(x));
  const cy = Math.round(Number(y));
  const cols = inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS;
  const rows = inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS;

  if (!Number.isInteger(cx) || !Number.isInteger(cy) || cx < 0 || cy < 0 || cx >= cols || cy >= rows) {
    return { ok: false, reason: 'out_of_bounds', reasonText: '坐标超出背包范围' };
  }

  const unlockedSet = buildUnlockedCellSet(inventoryState);
  if (unlockedSet.has(cellKey(cx, cy))) {
    return { ok: false, reason: 'already_unlocked', reasonText: '该格已经解锁' };
  }

  const hasCardinal =
    unlockedSet.has(cellKey(cx - 1, cy)) ||
    unlockedSet.has(cellKey(cx + 1, cy)) ||
    unlockedSet.has(cellKey(cx, cy - 1)) ||
    unlockedSet.has(cellKey(cx, cy + 1));

  if (!hasCardinal) {
    return { ok: false, reason: 'not_cardinal_adjacent', reasonText: '只能解锁与已开放区域上下左右共边的格子' };
  }

  inventoryState.unlockedCells.push([cx, cy]);
  exp.pending -= 1;
  // Re-check cap in case all cells are now unlocked
  if (getRemainingLockedCellCount(inventoryState) === 0) {
    exp.progress = 0;
  }
  if (layoutHistory) {
    clearLayoutHistory(layoutHistory);
  }

  return {
    ok: true,
    unlockedCell: [cx, cy],
    pending: exp.pending,
    expandableCells: getExpandableBoundaryCells(inventoryState),
  };
}

// ==================== 4-State Star-Link Resolver (Doc 07 §3 & §5.1) ====================

function matchesStarFilter(targetItem, targetDef, filter) {
  if (!targetItem || !targetDef) return false;
  const cat = targetItem.category || targetDef.category;
  // Gems and relics NEVER participate as star-link targets (Doc 07 §3.2 & §4.3)
  if (cat === ITEM_CATEGORIES.GEM || cat === ITEM_CATEGORIES.RELIC) return false;

  if (!filter || typeof filter !== 'object') return true;

  if (filter.category && cat !== filter.category) return false;
  if (Array.isArray(filter.categories) && !filter.categories.includes(cat)) return false;
  if (Array.isArray(filter.defIds) && !filter.defIds.includes(targetItem.defId)) return false;

  // Check ONLY intrinsic definition tags (never derived tags!) per Doc 07 §3.2
  const intrinsicTags = new Set(targetDef.tags || []);
  if (targetDef.weapon?.kind) intrinsicTags.add(targetDef.weapon.kind);

  if (Array.isArray(filter.allTags)) {
    for (const t of filter.allTags) {
      if (!intrinsicTags.has(t)) return false;
    }
  }
  if (Array.isArray(filter.anyTags) && filter.anyTags.length > 0) {
    let anyMatch = false;
    for (const t of filter.anyTags) {
      if (intrinsicTags.has(t)) {
        anyMatch = true;
        break;
      }
    }
    if (!anyMatch) return false;
  }
  return true;
}

/**
 * Resolves all `★ / ◆ / ▲` star links in the backpack grid (Doc 07 §3.1–3.3).
 */
export function resolveStarLinks(inventoryState, data) {
  const cols = inventoryState?.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS;
  const rows = inventoryState?.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS;
  const unlockedSet = buildUnlockedCellSet(inventoryState);

  const backpackItems = (inventoryState?.items || []).filter((it) => it.location === 'backpack');
  const cellOccupant = new Map();

  for (const item of backpackItems) {
    const def = resolveItemDef(item.defId, data);
    const cells = getItemWorldCells(item, def);
    for (const [wx, wy] of cells) {
      cellOccupant.set(cellKey(wx, wy), { item, def });
    }
  }

  const weaponModifiers = {};
  const slotModifiers = {};
  const globalModifiers = [];
  const bySourceInstanceId = {};
  const allMarks = [];
  const weaponAttackListeners = [];

  function pushWeaponMods(weaponInstanceId, mods, sourceId) {
    if (!weaponInstanceId || !Array.isArray(mods)) return;
    if (!weaponModifiers[weaponInstanceId]) weaponModifiers[weaponInstanceId] = [];
    for (const m of mods) {
      weaponModifiers[weaponInstanceId].push({ ...m, sourceId });
    }
  }

  function pushSlotMods(slotId, mods, sourceId) {
    if (!slotId || !Array.isArray(mods)) return;
    if (!slotModifiers[slotId]) slotModifiers[slotId] = [];
    for (const m of mods) {
      slotModifiers[slotId].push({ ...m, sourceId });
    }
  }

  for (const sourceItem of backpackItems) {
    const sourceDef = resolveItemDef(sourceItem.defId, data);
    if (!sourceDef) continue;
    const sourceCat = sourceItem.category || sourceDef.category;
    if (sourceCat === ITEM_CATEGORIES.GEM || sourceCat === ITEM_CATEGORIES.RELIC) continue;

    const starGroups = getItemStarWorldCells(sourceItem, sourceDef);
    if (starGroups.length === 0 && !sourceDef.starListener) continue;

    const groupResults = {};

    for (const sg of starGroups) {
      const { groupId, mark, worldCells, group } = sg;
      const countBy = group.countBy || 'instance';
      const maxCount = typeof group.maxCount === 'number' ? group.maxCount : Infinity;

      const cellStates = [];
      const activeTargets = [];
      const seenInstances = new Set();
      const seenDefs = new Set();
      const seenCells = new Set();
      let activeCount = 0;

      for (const [wx, wy] of worldCells) {
        const key = cellKey(wx, wy);
        const inBounds = wx >= 0 && wy >= 0 && wx < cols && wy < rows;
        const isUnlocked = inBounds && unlockedSet.has(key);

        if (countBy === 'emptyCell') {
          if (!isUnlocked) {
            cellStates.push({ x: wx, y: wy, mark, state: 'invalid', reason: '此格尚未解锁或越界', targetInstanceId: null });
          } else if (cellOccupant.has(key)) {
            const occ = cellOccupant.get(key);
            cellStates.push({
              x: wx,
              y: wy,
              mark,
              state: 'invalid',
              reason: occ.item.instanceId === sourceItem.instanceId ? '不可指向自身' : '需要空置的已解锁背包格',
              targetInstanceId: occ.item.instanceId,
            });
          } else if (seenCells.has(key)) {
            cellStates.push({ x: wx, y: wy, mark, state: 'duplicate', reason: '该空格已计入', targetInstanceId: null });
          } else if (activeCount >= maxCount) {
            cellStates.push({ x: wx, y: wy, mark, state: 'duplicate', reason: `已达生效上限 (${maxCount})`, targetInstanceId: null });
          } else {
            seenCells.add(key);
            activeCount += 1;
            cellStates.push({ x: wx, y: wy, mark, state: 'active', reason: '空置格加成生效中', targetInstanceId: null });
          }
          continue;
        }

        if (!isUnlocked) {
          cellStates.push({ x: wx, y: wy, mark, state: 'invalid', reason: '此格尚未解锁或越界', targetInstanceId: null });
          continue;
        }

        const occ = cellOccupant.get(key);
        if (!occ) {
          cellStates.push({ x: wx, y: wy, mark, state: 'empty', reason: '空置 · 尚未放置目标物品', targetInstanceId: null });
          continue;
        }

        if (occ.item.instanceId === sourceItem.instanceId) {
          cellStates.push({ x: wx, y: wy, mark, state: 'invalid', reason: '星标落在自身无效', targetInstanceId: sourceItem.instanceId });
          continue;
        }

        if (!matchesStarFilter(occ.item, occ.def, group.filter)) {
          cellStates.push({
            x: wx,
            y: wy,
            mark,
            state: 'invalid',
            reason: group.filterHint || '目标物品种类或标签不匹配',
            targetInstanceId: occ.item.instanceId,
          });
          continue;
        }

        let isDup = false;
        if (countBy === 'instance') {
          if (seenInstances.has(occ.item.instanceId)) isDup = true;
        } else if (countBy === 'definition') {
          if (seenDefs.has(occ.item.defId)) isDup = true;
        } else if (countBy === 'cell') {
          if (seenCells.has(key)) isDup = true;
        }

        if (isDup) {
          cellStates.push({
            x: wx,
            y: wy,
            mark,
            state: 'duplicate',
            reason: countBy === 'definition' ? '同种物品已计入，不重复叠加' : '该物品已被本组另一星标命中，不重复叠加',
            targetInstanceId: occ.item.instanceId,
          });
          continue;
        }

        if (activeCount >= maxCount) {
          cellStates.push({
            x: wx,
            y: wy,
            mark,
            state: 'duplicate',
            reason: `已达本组计数上限 (${maxCount})`,
            targetInstanceId: occ.item.instanceId,
          });
          continue;
        }

        seenInstances.add(occ.item.instanceId);
        seenDefs.add(occ.item.defId);
        seenCells.add(key);
        activeCount += 1;
        activeTargets.push(occ);
        cellStates.push({
          x: wx,
          y: wy,
          mark,
          state: 'active',
          reason: `已联动：${occ.def?.name || occ.item.defId}`,
          targetInstanceId: occ.item.instanceId,
        });
      }

      // Route modifiers according to applyTo
      const applyTo = group.applyTo || (countBy === 'emptyCell' ? 'global' : 'target');
      const mods = Array.isArray(group.modifiers) ? group.modifiers : [];
      const srcTag = `star:${sourceItem.instanceId}:${groupId}`;

      if (mods.length > 0 && activeCount > 0) {
        if (applyTo === 'global' || applyTo === 'player') {
          for (const m of mods) {
            globalModifiers.push({
              stat: m.stat,
              op: m.op || 'flat',
              value: (Number(m.value) || 0) * activeCount,
              scope: 'global',
              sourceId: srcTag,
            });
          }
        } else if (applyTo === 'self') {
          const scaledMods = mods.map((m) => ({
            ...m,
            value: (Number(m.value) || 0) * activeCount,
          }));
          if (sourceCat === ITEM_CATEGORIES.WEAPON) {
            pushWeaponMods(sourceItem.instanceId, scaledMods, srcTag);
          } else if (sourceCat === ITEM_CATEGORIES.SLOT_MODULE && sourceItem.boundSlotId) {
            pushSlotMods(sourceItem.boundSlotId, scaledMods, srcTag);
          } else {
            for (const sm of scaledMods) {
              globalModifiers.push({ ...sm, scope: 'global', sourceId: srcTag });
            }
          }
        } else if (applyTo === 'weapon' || applyTo === 'slot' || applyTo === 'target') {
          // If countBy === 'cell' and multiple cells hit the same target, group hits per target
          if (countBy === 'cell') {
            const hitsByTarget = new Map();
            for (const cs of cellStates) {
              if (cs.state === 'active' && cs.targetInstanceId) {
                hitsByTarget.set(cs.targetInstanceId, (hitsByTarget.get(cs.targetInstanceId) || 0) + 1);
              }
            }
            for (const [tId, mult] of hitsByTarget.entries()) {
              const tItem = backpackItems.find((x) => x.instanceId === tId);
              if (!tItem) continue;
              const scaled = mods.map((m) => ({ ...m, value: (Number(m.value) || 0) * mult }));
              if (applyTo === 'weapon' || tItem.category === ITEM_CATEGORIES.WEAPON) {
                pushWeaponMods(tItem.instanceId, scaled, srcTag);
              } else if ((applyTo === 'slot' || tItem.category === ITEM_CATEGORIES.SLOT_MODULE) && tItem.boundSlotId) {
                pushSlotMods(tItem.boundSlotId, scaled, srcTag);
              }
            }
          } else {
            for (const occ of activeTargets) {
              const tCat = occ.item.category || occ.def?.category;
              if (applyTo === 'weapon' || (applyTo === 'target' && tCat === ITEM_CATEGORIES.WEAPON)) {
                pushWeaponMods(occ.item.instanceId, mods, srcTag);
              } else if (
                (applyTo === 'slot' || (applyTo === 'target' && tCat === ITEM_CATEGORIES.SLOT_MODULE)) &&
                occ.item.boundSlotId
              ) {
                pushSlotMods(occ.item.boundSlotId, mods, srcTag);
              }
            }
          }
        }
      }

      const groupResult = {
        groupId,
        mark,
        countBy,
        activeCount,
        cellStates,
        activeTargetInstanceIds: activeTargets.map((t) => t.item.instanceId),
        activeTargetSlotIds: activeTargets.map((t) => t.item.boundSlotId).filter(Boolean),
        group,
      };
      groupResults[groupId] = groupResult;
      for (const cs of cellStates) {
        allMarks.push({ sourceInstanceId: sourceItem.instanceId, groupId, ...cs });
      }
    }

    // Check activation listeners (e.g. 脉冲匣: ★ weapon attack 3 times -> ◆ slots +2 energy, Doc 07 §3.3)
    const listenerSpecs = [];
    if (sourceDef.starListener) listenerSpecs.push(sourceDef.starListener);
    if (Array.isArray(sourceDef.starListeners)) listenerSpecs.push(...sourceDef.starListeners);
    for (const gr of Object.values(groupResults)) {
      if (gr.group.listener) listenerSpecs.push({ ...gr.group.listener, watchGroupId: gr.groupId });
      if (gr.group.activation) listenerSpecs.push({ ...gr.group.activation, watchGroupId: gr.groupId });
    }
    // Built-in fallback recognition for 脉冲匣 if data defined groups without explicit listener object
    if (
      listenerSpecs.length === 0 &&
      (String(sourceDef.id || '').includes('pulse') || String(sourceDef.name || '').includes('脉冲匣'))
    ) {
      const watchGrp = Object.values(groupResults).find((g) => g.mark === '★') || Object.values(groupResults)[0];
      const recvGrp = Object.values(groupResults).find((g) => g.mark === '◆') || Object.values(groupResults)[1];
      if (watchGrp) {
        listenerSpecs.push({
          id: 'pulse_charge',
          event: 'onWeaponAttack',
          watchGroupId: watchGrp.groupId,
          targetGroupId: recvGrp?.groupId || null,
          every: 3,
          chargeAmount: 2,
        });
      }
    }

    for (const lSpec of listenerSpecs) {
      const ruleId = lSpec.id || lSpec.ruleId || 'star_trigger';
      const watchGroup =
        groupResults[lSpec.watchGroupId] ||
        Object.values(groupResults).find((g) => g.mark === (lSpec.watchMark || '★'));
      const targetGroup =
        (lSpec.targetGroupId && groupResults[lSpec.targetGroupId]) ||
        Object.values(groupResults).find((g) => g.mark === (lSpec.targetMark || '◆'));

      const watchedWeaponIds = watchGroup ? watchGroup.activeTargetInstanceIds : [];
      const targetSlotIds = targetGroup ? targetGroup.activeTargetSlotIds : [];
      const every = Math.max(1, Math.floor(Number(lSpec.every ?? lSpec.threshold) || 3));
      const chargeAmount = Number(lSpec.chargeAmount ?? lSpec.amount ?? lSpec.effect?.amount) || 2;

      if (!sourceItem.starTriggerProgress) {
        sourceItem.starTriggerProgress = {};
      }
      const currentProgress = Number(sourceItem.starTriggerProgress[ruleId]) || 0;

      if (watchedWeaponIds.length > 0) {
        weaponAttackListeners.push({
          sourceInstanceId: sourceItem.instanceId,
          ruleId,
          watchedWeaponIds: new Set(watchedWeaponIds),
          targetSlotIds,
          every,
          chargeAmount,
          currentProgress,
        });
      }

      if (watchGroup) {
        watchGroup.listenerProgress = {
          ruleId,
          current: currentProgress,
          every,
          targetSlotIds,
          chargeAmount,
        };
      }
    }

    bySourceInstanceId[sourceItem.instanceId] = groupResults;
  }

  return {
    bySourceInstanceId,
    allMarks,
    weaponModifiers,
    slotModifiers,
    globalModifiers,
    weaponAttackListeners,
  };
}

/**
 * Advances star-link weapon activation listeners (e.g., 脉冲匣) when a weapon launches an `attackId`.
 * Must be called BEFORE resolving the attack's hits so newly filled slots can ignite on the first hit (Doc 07 §3.3 & Doc 08 §3.2).
 */
export function advanceStarWeaponAttackListeners(inventoryState, starLinks, weaponInstanceId, onChargeTargetSlots) {
  if (!starLinks || !Array.isArray(starLinks.weaponAttackListeners)) return [];
  const firedEvents = [];

  for (const listener of starLinks.weaponAttackListeners) {
    if (!listener.watchedWeaponIds.has(weaponInstanceId)) continue;
    const srcItem = (inventoryState.items || []).find((it) => it.instanceId === listener.sourceInstanceId);
    if (!srcItem || srcItem.location !== 'backpack') continue;

    if (!srcItem.starTriggerProgress) srcItem.starTriggerProgress = {};
    let prog = (Number(srcItem.starTriggerProgress[listener.ruleId]) || 0) + 1;

    while (prog >= listener.every) {
      prog -= listener.every;
      // Consumes trigger even if 0 ◆ target slots are linked (Doc 07 §3.3)
      if (listener.targetSlotIds.length > 0 && typeof onChargeTargetSlots === 'function') {
        onChargeTargetSlots(listener.targetSlotIds, listener.chargeAmount, srcItem.instanceId);
      }
      firedEvents.push({
        sourceInstanceId: srcItem.instanceId,
        ruleId: listener.ruleId,
        targetSlotIds: listener.targetSlotIds,
        chargeAmount: listener.chargeAmount,
      });
    }

    srcItem.starTriggerProgress[listener.ruleId] = prog;
    listener.currentProgress = prog;
  }

  return firedEvents;
}

// ==================== Post-Wave Equipment Crafting (Doc 07 §4.2) ====================

function normalizeCraftRecipe(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id || `recipe_${idx}`;
  const priority = Number(raw.priority) || 0;
  const baseDefId = raw.baseDefId || raw.baseId || raw.base?.defId || (typeof raw.base === 'string' ? raw.base : null);
  const resultDefId = raw.resultDefId || raw.productDefId || raw.outputDefId || raw.resultId || raw.product;
  const rawMats = raw.materials || raw.ingredients || [];
  const materials = rawMats.map((m) => {
    if (typeof m === 'string') {
      return { defId: m, category: null, catalyst: false };
    }
    return {
      defId: m.defId || m.id || m.itemId || null,
      category: m.category || null,
      catalyst: Boolean(m.catalyst || m.isCatalyst || m.keep || m.retained),
    };
  });
  if (!baseDefId || !resultDefId || materials.length === 0) return null;
  return { id, priority, baseDefId, materials, resultDefId };
}

function areItemsCardinallyAdjacent(cellsA, cellsB) {
  for (const [ax, ay] of cellsA) {
    for (const [bx, by] of cellsB) {
      if (Math.abs(ax - bx) + Math.abs(ay - by) === 1) {
        return true;
      }
    }
  }
  return false;
}

function matchesMaterialSpec(item, itemDef, matSpec) {
  if (matSpec.defId && item.defId !== matSpec.defId) return false;
  if (matSpec.category && (item.category || itemDef?.category) !== matSpec.category) return false;
  return true;
}

/**
 * Finds all ready (gold-line) post-wave craft candidates and held (blue-line) recipe clues (Doc 07 §4.2).
 */
export function findCraftCandidates(inventoryState, data) {
  const rawRecipes = Array.isArray(data?.craftRecipes) ? data.craftRecipes : [];
  const recipes = rawRecipes.map(normalizeCraftRecipe).filter(Boolean);
  if (recipes.length === 0) {
    return { readyCandidates: [], selectedBatch: [], conflictingCandidateIds: [], heldBlueLinks: [] };
  }

  const allGridItems = (inventoryState?.items || []).filter(
    (it) =>
      (it.location === 'backpack' || it.location === 'stash') &&
      it.category !== ITEM_CATEGORIES.GEM &&
      it.category !== ITEM_CATEGORIES.RELIC,
  );
  const backpackItems = allGridItems.filter((it) => it.location === 'backpack');

  const itemCellsMap = new Map();
  const itemDefMap = new Map();
  for (const it of allGridItems) {
    const def = resolveItemDef(it.defId, data);
    itemDefMap.set(it.instanceId, def);
    if (it.location === 'backpack') {
      itemCellsMap.set(it.instanceId, getItemWorldCells(it, def));
    }
  }

  // Blue-line held clues (held anywhere in backpack/stash, ignoring adjacency/lock)
  const heldBlueLinks = [];
  for (const recipe of recipes) {
    const bases = allGridItems.filter((it) => it.defId === recipe.baseDefId);
    for (const base of bases) {
      for (const matSpec of recipe.materials) {
        for (const matItem of allGridItems) {
          if (matItem.instanceId === base.instanceId) continue;
          if (matchesMaterialSpec(matItem, itemDefMap.get(matItem.instanceId), matSpec)) {
            heldBlueLinks.push({
              recipeId: recipe.id,
              baseInstanceId: base.instanceId,
              materialInstanceId: matItem.instanceId,
              resultDefId: recipe.resultDefId,
              catalyst: matSpec.catalyst,
              locked: Boolean(base.craftLocked || matItem.craftLocked),
            });
          }
        }
      }
    }
  }

  // Gold-line ready candidates (in backpack, cardinally adjacent to base, NOT craftLocked)
  const allCompleteCandidates = [];
  for (const recipe of recipes) {
    const bases = backpackItems.filter((it) => it.defId === recipe.baseDefId && !it.craftLocked);
    for (const base of bases) {
      const baseCells = itemCellsMap.get(base.instanceId) || [];
      // Backtrack distinct material assignments
      const matPools = recipe.materials.map((mSpec) =>
        backpackItems.filter(
          (it) =>
            it.instanceId !== base.instanceId &&
            !it.craftLocked &&
            matchesMaterialSpec(it, itemDefMap.get(it.instanceId), mSpec) &&
            areItemsCardinallyAdjacent(baseCells, itemCellsMap.get(it.instanceId) || []),
        ),
      );

      if (matPools.some((p) => p.length === 0)) continue;

      function assignMats(idx, chosen, usedIds) {
        if (idx >= matPools.length) {
          allCompleteCandidates.push({
            candidateId: `${recipe.id}::${base.instanceId}::${chosen.map((c) => c.item.instanceId).join('+')}`,
            recipe,
            base,
            materials: chosen,
            resultDefId: recipe.resultDefId,
          });
          return;
        }
        for (const cand of matPools[idx]) {
          if (usedIds.has(cand.instanceId)) continue;
          usedIds.add(cand.instanceId);
          chosen.push({ item: cand, catalyst: recipe.materials[idx].catalyst });
          assignMats(idx + 1, chosen, usedIds);
          chosen.pop();
          usedIds.delete(cand.instanceId);
        }
      }

      assignMats(0, [], new Set([base.instanceId]));
    }
  }

  // Exact Doc 07 §4.2 conflict ordering:
  // 1. base.acquiredOrder asc -> 2. recipe.priority desc -> 3. recipe.id asc -> 4. material acquiredOrder & instanceId asc
  allCompleteCandidates.sort((a, b) => {
    const baseOrd = (a.base.acquiredOrder || 0) - (b.base.acquiredOrder || 0);
    if (baseOrd !== 0) return baseOrd;
    if (b.recipe.priority !== a.recipe.priority) return b.recipe.priority - a.recipe.priority;
    if (a.recipe.id !== b.recipe.id) return a.recipe.id < b.recipe.id ? -1 : 1;
    for (let i = 0; i < Math.min(a.materials.length, b.materials.length); i++) {
      const mOrd = (a.materials[i].item.acquiredOrder || 0) - (b.materials[i].item.acquiredOrder || 0);
      if (mOrd !== 0) return mOrd;
      if (a.materials[i].item.instanceId !== b.materials[i].item.instanceId) {
        return a.materials[i].item.instanceId < b.materials[i].item.instanceId ? -1 : 1;
      }
    }
    return a.base.instanceId < b.base.instanceId ? -1 : 1;
  });

  const claimedInstances = new Set();
  const selectedBatch = [];
  const conflictingCandidateIds = [];

  for (const cand of allCompleteCandidates) {
    const participantIds = [cand.base.instanceId, ...cand.materials.map((m) => m.item.instanceId)];
    if (participantIds.some((id) => claimedInstances.has(id))) {
      conflictingCandidateIds.push(cand.candidateId);
      continue;
    }
    for (const id of participantIds) claimedInstances.add(id);
    selectedBatch.push(cand);
  }

  return {
    readyCandidates: allCompleteCandidates,
    selectedBatch,
    conflictingCandidateIds,
    heldBlueLinks,
  };
}

/**
 * Executes post-wave crafting atomically at wave end (Doc 07 §4.2).
 * Simulates placement on a layout copy first: tries base anchor/orientation in backpack, falls back to stash.
 */
export function applyPostWaveCrafts(inventoryState, data, layoutHistory = null) {
  const { selectedBatch } = findCraftCandidates(inventoryState, data);
  if (selectedBatch.length === 0) {
    return { ok: true, crafted: [], deferredReason: null };
  }

  // Clone items for batch simulation
  const simState = {
    ...inventoryState,
    items: (inventoryState.items || []).map((it) => ({ ...it })),
    nextInstanceOrder: Number(inventoryState.nextInstanceOrder) || (inventoryState.items?.length || 0) + 1,
  };

  const consumedIds = new Set();
  for (const cand of selectedBatch) {
    consumedIds.add(cand.base.instanceId);
    for (const m of cand.materials) {
      if (!m.catalyst) {
        consumedIds.add(m.item.instanceId);
      }
    }
  }

  // Remove consumed items while keeping catalysts in their exact cells
  simState.items = simState.items.filter((it) => !consumedIds.has(it.instanceId));

  const craftedRecords = [];
  for (const cand of selectedBatch) {
    const productDef = resolveItemDef(cand.resultDefId, data);
    if (!productDef) {
      return { ok: false, crafted: [], deferredReason: `missing_product_def:${cand.resultDefId}` };
    }

    // Paid price = sum of consumed items only (catalysts excluded!) per Doc 07 §4.2
    let paidPriceSum = Number(cand.base.paidPrice) || 0;
    for (const m of cand.materials) {
      if (!m.catalyst) {
        paidPriceSum += Number(m.item.paidPrice) || 0;
      }
    }

    const acquiredOrder = simState.nextInstanceOrder++;
    const newInstanceId = `inst_craft_${acquiredOrder}`;

    // Try placing at base's original anchor and rotation in backpack first
    const basePlacement = {
      instanceId: newInstanceId,
      location: 'backpack',
      gridX: cand.base.gridX,
      gridY: cand.base.gridY,
      rotation: cand.base.rotation,
      category: productDef.category,
    };
    const bpCheck = validateGridPlacement(simState, basePlacement, productDef, { allowSwap: false }, data);

    let finalPlacement = null;
    if (bpCheck.valid) {
      finalPlacement = {
        location: 'backpack',
        gridX: cand.base.gridX,
        gridY: cand.base.gridY,
        rotation: cand.base.rotation,
      };
    } else {
      // Fallback to first free legal placement in stash
      const stashSpot = findFirstFreePlacement(
        simState,
        'stash',
        productDef,
        { preferredRotation: cand.base.rotation, instanceId: newInstanceId },
        data,
      );
      if (stashSpot) {
        finalPlacement = {
          location: 'stash',
          gridX: stashSpot.gridX,
          gridY: stashSpot.gridY,
          rotation: stashSpot.rotation,
        };
      }
    }

    if (!finalPlacement) {
      // Per Doc 07 §4.2: if neither backpack anchor nor stash can fit, defer entire batch preserving all original items
      return {
        ok: false,
        crafted: [],
        deferredReason: 'insufficient_space_for_product',
        blockedProductDefId: cand.resultDefId,
      };
    }

    const newItem = {
      instanceId: newInstanceId,
      defId: productDef.id,
      category: productDef.category,
      acquiredOrder,
      paidPrice: paidPriceSum,
      craftLocked: false,
      ...finalPlacement,
    };
    simState.items.push(newItem);
    craftedRecords.push({
      recipeId: cand.recipe.id,
      baseInstanceId: cand.base.instanceId,
      consumedMaterialIds: cand.materials.filter((m) => !m.catalyst).map((m) => m.item.instanceId),
      retainedCatalystIds: cand.materials.filter((m) => m.catalyst).map((m) => m.item.instanceId),
      productItem: newItem,
    });
  }

  // Commit simulation
  inventoryState.items = simState.items;
  inventoryState.nextInstanceOrder = simState.nextInstanceOrder;
  if (layoutHistory) {
    clearLayoutHistory(layoutHistory);
  }

  return { ok: true, crafted: craftedRecords, deferredReason: null };
}

// ==================== 3-Socket Gem Inlay, Same-defId Fusion & Special Extraction ====================

/**
 * Inlays a gem from `backpack` or `stash` into one of the 3 side sockets (`0 | 1 | 2`).
 * If the target socket already holds a non-max gem of the exact same `defId`, fuses into it (Doc 07 §4.4).
 */
export function socketGemItem(inventoryState, instanceId, socketIndex, data = null, layoutHistory = null) {
  const sIdx = Number(socketIndex);
  if (sIdx !== 0 && sIdx !== 1 && sIdx !== 2) {
    return { ok: false, reason: 'invalid_socket_index', reasonText: '非法宝石槽编号' };
  }

  const gem = (inventoryState.items || []).find((it) => it.instanceId === instanceId);
  if (!gem) {
    return { ok: false, reason: 'item_not_found', reasonText: '找不到该宝石实例' };
  }
  const gemDef = data ? resolveItemDef(gem.defId, data) : null;
  const cat = gem.category || gemDef?.category;
  if (cat !== ITEM_CATEGORIES.GEM) {
    return { ok: false, reason: 'not_a_gem', reasonText: '只有 1×1 晶石宝石可镶入侧面宝石槽' };
  }
  if (gem.location === 'socket') {
    return { ok: false, reason: 'already_socketed', reasonText: '已镶嵌的宝石不可自由移动或拖出' };
  }

  const occupant = (inventoryState.items || []).find(
    (it) => it.location === 'socket' && it.socketIndex === sIdx,
  );

  if (occupant) {
    if (occupant.defId !== gem.defId) {
      return {
        ok: false,
        reason: 'different_gem_in_socket',
        reasonText: '不可覆盖异种已镶嵌宝石',
      };
    }
    return fuseGemItems(inventoryState, occupant.instanceId, gem.instanceId, data, layoutHistory);
  }

  // Move into empty socket, freeing its grid coordinates
  delete gem.gridX;
  delete gem.gridY;
  delete gem.rotation;
  gem.location = 'socket';
  gem.socketIndex = sIdx;
  gem.totalExp = Math.max(1, Math.floor(Number(gem.totalExp) || 1));

  if (layoutHistory) {
    clearLayoutHistory(layoutHistory);
  }

  return {
    ok: true,
    action: 'socketed',
    socketIndex: sIdx,
    gem,
    progress: gemProgressInfo(gem.totalExp),
  };
}

/**
 * Same-`defId` gem fusion (`1/3/9/27/81` totalExp, Doc 07 §4.5 & Doc 12 §1).
 * Target can be in `backpack`, `stash`, or `socket`; material MUST be in `backpack` or `stash`.
 */
export function fuseGemItems(inventoryState, targetInstanceId, materialInstanceId, data = null, layoutHistory = null) {
  if (!targetInstanceId || !materialInstanceId || targetInstanceId === materialInstanceId) {
    return { ok: false, reason: 'same_instance', reasonText: '需要两颗不同的同款宝石实例' };
  }

  const items = inventoryState.items || [];
  const target = items.find((it) => it.instanceId === targetInstanceId);
  const material = items.find((it) => it.instanceId === materialInstanceId);

  if (!target || !material) {
    return { ok: false, reason: 'gem_not_found', reasonText: '找不到融合宝石实例' };
  }

  const targetDef = data ? resolveItemDef(target.defId, data) : null;
  const matDef = data ? resolveItemDef(material.defId, data) : null;
  if (
    (target.category || targetDef?.category) !== ITEM_CATEGORIES.GEM ||
    (material.category || matDef?.category) !== ITEM_CATEGORIES.GEM
  ) {
    return { ok: false, reason: 'not_a_gem', reasonText: '非宝石物品不能进行晶石融合' };
  }

  if (material.location === 'socket') {
    return {
      ok: false,
      reason: 'material_is_socketed',
      reasonText: '槽内已镶嵌宝石不能作为融合材料消耗',
    };
  }

  if (target.defId !== material.defId) {
    const tType = resolveGemType(target, targetDef, data);
    const mType = resolveGemType(material, matDef, data);
    if (!tType || tType !== mType) {
      return { ok: false, reason: 'mismatched_def_id', reasonText: '仅相同种类的同款宝石可以吞噬融合' };
    }
  }

  const prevExp = Math.max(1, Math.floor(Number(target.totalExp) || 1));
  const prevLevel = gemLevelFromExp(prevExp);
  if (prevLevel >= GAME_CONFIG.GEM_MAX_LEVEL) {
    return {
      ok: false,
      reason: 'target_max_level',
      reasonText: '目标宝石已达 5 级上限，不再接受新材料',
    };
  }

  const matExp = Math.max(1, Math.floor(Number(material.totalExp) || 1));
  const newExp = prevExp + matExp;
  const newLevel = gemLevelFromExp(newExp);

  target.totalExp = newExp;
  target.paidPrice = (Number(target.paidPrice) || 0) + (Number(material.paidPrice) || 0);

  const matIdx = items.indexOf(material);
  if (matIdx >= 0) {
    items.splice(matIdx, 1);
  }

  if (layoutHistory) {
    clearLayoutHistory(layoutHistory);
  }

  return {
    ok: true,
    action: 'fused',
    target,
    previousExp: prevExp,
    previousLevel: prevLevel,
    newExp,
    newLevel,
    leveledUp: newLevel > prevLevel,
    reachedLv5: newLevel >= GAME_CONFIG.GEM_MAX_LEVEL,
    progress: gemProgressInfo(newExp),
  };
}

/**
 * Special authorized gem extraction (Doc 07 §4.4 & Doc 12 §5, e.g. 晶匣解离台).
 * Preserves 100% of `totalExp`; fails non-destructively if neither backpack nor stash has a free 1×1 cell.
 */
export function extractSocketedGem(inventoryState, socketIndex, data = null, preferredPlacement = null, layoutHistory = null) {
  const sIdx = Number(socketIndex);
  const items = inventoryState.items || [];
  const gem = items.find((it) => it.location === 'socket' && it.socketIndex === sIdx);
  if (!gem) {
    return { ok: false, reason: 'empty_socket', reasonText: '该宝石槽为空' };
  }

  const gemDef = (data ? resolveItemDef(gem.defId, data) : null) || { category: 'gem', shape: [[0, 0]] };
  let dest = null;

  if (
    preferredPlacement &&
    (preferredPlacement.location === 'backpack' || preferredPlacement.location === 'stash')
  ) {
    const check = validateGridPlacement(inventoryState, preferredPlacement, gemDef, { allowSwap: false }, data);
    if (check.valid) {
      dest = {
        location: preferredPlacement.location,
        gridX: preferredPlacement.gridX,
        gridY: preferredPlacement.gridY,
        rotation: 0,
      };
    }
  }

  if (!dest) {
    const bpSpot = findFirstFreePlacement(inventoryState, 'backpack', gemDef, { instanceId: gem.instanceId }, data);
    if (bpSpot) {
      dest = { location: 'backpack', gridX: bpSpot.gridX, gridY: bpSpot.gridY, rotation: 0 };
    } else {
      const stSpot = findFirstFreePlacement(inventoryState, 'stash', gemDef, { instanceId: gem.instanceId }, data);
      if (stSpot) {
        dest = { location: 'stash', gridX: stSpot.gridX, gridY: stSpot.gridY, rotation: 0 };
      }
    }
  }

  if (!dest) {
    return {
      ok: false,
      reason: 'no_free_grid_cell',
      reasonText: '背包与暂存区已满，请先整理或扩格腾出 1 格空位',
    };
  }

  delete gem.socketIndex;
  gem.location = dest.location;
  gem.gridX = dest.gridX;
  gem.gridY = dest.gridY;
  gem.rotation = 0;

  if (layoutHistory) {
    clearLayoutHistory(layoutHistory);
  }

  return {
    ok: true,
    gem,
    destination: dest,
    progress: gemProgressInfo(gem.totalExp),
  };
}

// ==================== Pure Layout Undo / Redo Stack (Doc 07 §2.2 & Doc 18 §3.1) ====================

export function createLayoutHistory(maxDepth = 40) {
  return {
    maxDepth,
    undoStack: [],
    redoStack: [],
  };
}

export function captureLayoutSnapshot(inventoryState) {
  const placements = {};
  for (const it of inventoryState?.items || []) {
    if (it.location === 'backpack' || it.location === 'stash') {
      placements[it.instanceId] = {
        location: it.location,
        gridX: it.gridX,
        gridY: it.gridY,
        rotation: normalizeRotation(it.rotation),
      };
    }
  }
  return placements;
}

export function applyLayoutSnapshotToInventory(inventoryState, snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  for (const it of inventoryState?.items || []) {
    if (it.location === 'socket') continue;
    const snap = snapshot[it.instanceId];
    if (snap) {
      it.location = snap.location;
      it.gridX = snap.gridX;
      it.gridY = snap.gridY;
      it.rotation = snap.rotation;
    }
  }
  return true;
}

export function pushLayoutUndoSnapshot(layoutHistory, snapshotBeforeMove) {
  if (!layoutHistory || !snapshotBeforeMove) return;
  layoutHistory.undoStack.push(snapshotBeforeMove);
  if (layoutHistory.undoStack.length > (layoutHistory.maxDepth || 40)) {
    layoutHistory.undoStack.shift();
  }
  layoutHistory.redoStack.length = 0;
}

export function undoLayoutMove(inventoryState, layoutHistory) {
  if (!layoutHistory || layoutHistory.undoStack.length === 0) {
    return { ok: false, reason: 'nothing_to_undo' };
  }
  const current = captureLayoutSnapshot(inventoryState);
  const prev = layoutHistory.undoStack.pop();
  layoutHistory.redoStack.push(current);
  applyLayoutSnapshotToInventory(inventoryState, prev);
  return {
    ok: true,
    undoCount: layoutHistory.undoStack.length,
    redoCount: layoutHistory.redoStack.length,
  };
}

export function redoLayoutMove(inventoryState, layoutHistory) {
  if (!layoutHistory || layoutHistory.redoStack.length === 0) {
    return { ok: false, reason: 'nothing_to_redo' };
  }
  const current = captureLayoutSnapshot(inventoryState);
  const next = layoutHistory.redoStack.pop();
  layoutHistory.undoStack.push(current);
  applyLayoutSnapshotToInventory(inventoryState, next);
  return {
    ok: true,
    undoCount: layoutHistory.undoStack.length,
    redoCount: layoutHistory.redoStack.length,
  };
}

export function clearLayoutHistory(layoutHistory) {
  if (!layoutHistory) return;
  layoutHistory.undoStack.length = 0;
  layoutHistory.redoStack.length = 0;
}

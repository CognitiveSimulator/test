// 《代号：星界秘匣》数值管线、双维冷却、伤害公式、背包星标、三槽宝石、合成与货箱装箱
// 严格对齐 04, 05, 07, 08, 09, 11, 12, 13 规范
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  const BP_COLS = 8;
  const BP_ROWS = 6;
  const SHOP_COLS = 6;
  const SHOP_ROWS = 4;

  // ==================== 1. 双维冷却加速公式 (Doc 04 §3.4 & 05 §3.3) ====================
  function calcDualCooldown(baseSec, flatReduce, hastePct, extraMult = 1.0) {
    const floorBase = Math.max(0.3, 0.3 * baseSec);
    const effBase = Math.max(floorBase, baseSec - (flatReduce || 0));
    const h = hastePct || 0;
    const speedMult = h >= 0 ? 1 + h : 1 / (1 - h);
    const tRaw = (effBase / speedMult) * (extraMult || 1.0);
    const tFinal = Math.max(0.15, tRaw);
    const extraExpected = tRaw < 0.15 ? 0.15 / tRaw - 1 : 0;
    return { baseSec, flatReduce: flatReduce || 0, hastePct: h, effBase, speedMult, tRaw, tFinal, extraExpected };
  }

  function formatCooldownFormula(res, extraLabel) {
    const f = res.flatReduce >= 0 ? `− ${res.flatReduce.toFixed(2)}s` : `+ ${Math.abs(res.flatReduce).toFixed(2)}s`;
    let s = '';
    if (res.hastePct >= 0) {
      s = `(${res.baseSec.toFixed(2)}s ${f}) ÷ (1 + ${Math.round(res.hastePct * 100)}%)`;
    } else {
      s = `(${res.baseSec.toFixed(2)}s ${f}) × (1 + ${Math.round(-res.hastePct * 100)}% 减速)`;
    }
    if (extraLabel) s += ` ${extraLabel}`;
    s += ` = ${res.tFinal.toFixed(2)}s`;
    if (res.extraExpected > 0.001) {
      s += ` · 溢出 +${Math.round(res.extraExpected * 100)}% 多重触发`;
    }
    return s;
  }

  // ==================== 2. 六步统一伤害管线 (Doc 05 §3.2) ====================
  function hyperbolicDefMult(effDef) {
    if (effDef >= 0) return 100 / (100 + effDef);
    return 2 - 100 / (100 - effDef);
  }

  function calcDamage(params) {
    const {
      stats,
      baseRaw,
      damageTrack = 'physical',
      tags = [],
      target = null,
      slotDmgPct = 0,
      moreList = [],
      canCrit = true,
      rng = null,
      extraCritRate = 0,
      isSummon = false,
    } = params;

    const tagSet = new Set(tags);
    const S = stats;

    // 召唤继承修正
    const inheritMult = isSummon ? Math.max(0.1, 1 + (S.summonInheritMultPct || 0)) : 1.0;

    // L1 全局
    const L1 = Math.max(0.1, 1 + (S.allDmgPct || 0));
    // L2 大类
    let l2Sum = 0;
    if (tagSet.has('physical')) l2Sum += S.physDmgPct || 0;
    if (tagSet.has('magic')) l2Sum += S.magicDmgPct || 0;
    if (tagSet.has('true')) l2Sum += S.trueDmgPct || 0;
    const L2 = Math.max(0.1, 1 + l2Sum);
    // L3 元素
    let l3Sum = 0;
    if (tagSet.has('fire')) l3Sum += S.fireDmgPct || 0;
    if (tagSet.has('frost')) l3Sum += S.frostDmgPct || 0;
    if (tagSet.has('lightning')) l3Sum += S.lightningDmgPct || 0;
    if (tagSet.has('venom')) l3Sum += S.venomDmgPct || 0;
    if (tagSet.has('void')) l3Sum += S.voidDmgPct || 0;
    if (tagSet.has('astral')) l3Sum += S.astralDmgPct || 0;
    const L3 = Math.max(0.1, 1 + l3Sum);
    // L4 机制与异常
    let l4Sum = 0;
    if (tagSet.has('direct')) l4Sum += S.directDmgPct || 0;
    if (tagSet.has('dot')) l4Sum += S.dotDmgPct || 0;
    if (tagSet.has('bleed')) l4Sum += S.bleedDmgPct || 0;
    if (tagSet.has('burn')) l4Sum += S.burnDmgPct || 0;
    if (tagSet.has('poison')) l4Sum += S.poisonDmgPct || 0;
    if (tagSet.has('reflect')) l4Sum += S.reflectDmgPct || 0;
    const L4 = Math.max(0.1, 1 + l4Sum);
    // L5 载体与形态
    let l5Sum = 0;
    if (tagSet.has('weapon')) l5Sum += S.weaponDmgPct || 0;
    if (tagSet.has('skill')) l5Sum += S.skillDmgPct || 0;
    if (tagSet.has('summon')) l5Sum += S.summonDmgPct || 0;
    if (tagSet.has('melee')) l5Sum += S.meleeDmgPct || 0;
    if (tagSet.has('projectile')) l5Sum += S.projDmgPct || 0;
    if (tagSet.has('aoe')) l5Sum += S.aoeDmgPct || 0;
    const L5 = Math.max(0.1, 1 + l5Sum);
    // L6 目标条件
    let l6Sum = 0;
    if (target) {
      if (target.rank === 'normal') l6Sum += S.mobDmgPct || 0;
      if (target.rank === 'elite' || target.rank === 'boss') l6Sum += S.eliteBossDmgPct || 0;
      if (target.shield > 0) l6Sum += S.vsShieldedDmgPct || 0;
      const debuffKinds = target.getDebuffKindCount ? target.getDebuffKindCount() : 0;
      if (debuffKinds > 0) l6Sum += (S.vsDebuffedDmgPct || 0) * debuffKinds;
      if (target.hp / Math.max(1, target.maxHp) <= 0.35) l6Sum += S.executeDmgPct || 0;
    }
    const L6 = Math.max(0.1, 1 + l6Sum);
    // L7 槽位与独立乘区
    let L7 = Math.max(0.1, 1 + (slotDmgPct || 0));
    for (let i = 0; i < moreList.length; i++) {
      L7 *= 1 + moreList[i];
    }

    const layersMult = L1 * L2 * L3 * L4 * L5 * L6 * L7;

    // 暴击
    let isCrit = false;
    let critMult = 1.0;
    if (canCrit) {
      const shockBonus = target && target.statuses && target.statuses.shock ? target.statuses.shock.stacks * 0.01 : 0;
      const rate = Math.max(0, Math.min(1, (S.critRatePct || 0) + (extraCritRate || 0) + shockBonus));
      const roll = rng ? rng.next() : Math.random();
      if (roll < rate) {
        isCrit = true;
        critMult = 1 + Math.max(0, S.critDmgPct || 0.5);
      }
    }

    // 双防与穿透
    let defMult = 1.0;
    if (damageTrack !== 'true' && target) {
      const sunderDrop = target.statuses && target.statuses.sunder ? target.statuses.sunder.stacks * 10 : 0;
      const rawDef = (damageTrack === 'physical' ? target.armor : target.magicResist) - sunderDrop;
      const penPct = Math.min(
        1,
        Math.max(0, (damageTrack === 'physical' ? S.physPenPct || 0 : S.magicPenPct || 0) + (S.allPenPct || 0))
      );
      const penFlat = damageTrack === 'physical' ? S.physPenFlat || 0 : S.magicPenFlat || 0;
      const afterPct = rawDef >= 0 ? rawDef * (1 - penPct) : rawDef;
      const effDef = afterPct - penFlat;
      defMult = hyperbolicDefMult(effDef);
    }

    // 目标承伤易伤乘区
    let takenMult = 1.0;
    if (target) {
      const vuln = target.statuses && target.statuses.vulnerable ? target.statuses.vulnerable.stacks * 0.1 : 0;
      takenMult = Math.max(0.1, 1 + (target.damageTakenPct || 0) + vuln);
    }

    const finalDmg = Math.max(1, Math.round(baseRaw * inheritMult * layersMult * critMult * defMult * takenMult));
    return { amount: finalDmg, isCrit, damageTrack };
  }

  // ==================== 3. 网格形状、旋转与碰撞 (Doc 07 §2.3) ====================
  function getShapeBounds(shape) {
    let maxX = 0;
    let maxY = 0;
    for (const [x, y] of shape) {
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { w: maxX + 1, h: maxY + 1 };
  }

  function rotatePoint(x, y, w, h, rot) {
    const r = ((rot % 4) + 4) % 4;
    if (r === 0) return [x, y];
    if (r === 1) return [h - 1 - y, x];
    if (r === 2) return [w - 1 - x, h - 1 - y];
    return [y, w - 1 - x];
  }

  function getRotatedShape(def, rot) {
    const { w, h } = getShapeBounds(def.shape);
    const cells = def.shape.map(([x, y]) => rotatePoint(x, y, w, h, rot));
    const rw = rot % 2 === 0 ? w : h;
    const rh = rot % 2 === 0 ? h : w;
    return { cells, w: rw, h: rh };
  }

  function getItemAbsCells(def, gx, gy, rot) {
    const { cells } = getRotatedShape(def, rot);
    return cells.map(([dx, dy]) => [gx + dx, gy + dy]);
  }

  function getGroupAbsOffsets(def, group, gx, gy, rot) {
    const { w, h } = getShapeBounds(def.shape);
    return group.offsets.map(([ox, oy]) => {
      const [rx, ry] = rotatePoint(ox, oy, w, h, rot);
      return [gx + rx, gy + ry];
    });
  }

  function buildOccupancyMap(items, excludeInstanceId) {
    const map = new Map();
    const ITEMS = ASTRAL.DATA.ITEMS;
    for (const inst of items) {
      if (inst.instanceId === excludeInstanceId) continue;
      const def = ITEMS[inst.defId];
      if (!def) continue;
      for (const [x, y] of getItemAbsCells(def, inst.x, inst.y, inst.rot)) {
        map.set(`${x},${y}`, inst);
      }
    }
    return map;
  }

  function checkPlacement(def, gx, gy, rot, gridCols, gridRows, mask, items, excludeInstanceId) {
    const cells = getItemAbsCells(def, gx, gy, rot);
    const occ = buildOccupancyMap(items, excludeInstanceId);
    const overlappedMap = new Map();
    for (const [x, y] of cells) {
      if (x < 0 || y < 0 || x >= gridCols || y >= gridRows) {
        return { ok: false, reason: '超出网格边界', cells, overlapped: [] };
      }
      if (mask && !mask[y][x]) {
        return { ok: false, reason: '压住未解锁锁格', cells, overlapped: [] };
      }
      const hit = occ.get(`${x},${y}`);
      if (hit) overlappedMap.set(hit.instanceId, hit);
    }
    const overlapped = Array.from(overlappedMap.values());
    if (overlapped.length > 0) {
      return { ok: false, canSwap: overlapped.length === 1, reason: '与已有物品重叠', cells, overlapped };
    }
    return { ok: true, canSwap: false, reason: '', cells, overlapped: [] };
  }

  function findFirstFit(def, gridCols, gridRows, mask, items) {
    for (let rot = 0; rot < 2; rot++) {
      for (let y = 0; y < gridRows; y++) {
        for (let x = 0; x < gridCols; x++) {
          const chk = checkPlacement(def, x, y, rot, gridCols, gridRows, mask, items, null);
          if (chk.ok) return { x, y, rot };
        }
      }
    }
    return null;
  }

  // 检查某锁格是否与已解锁区上下左右共边 (Doc 07 §1.4)
  function isExpandableCell(mask, x, y) {
    if (y < 0 || y >= BP_ROWS || x < 0 || x >= BP_COLS) return false;
    if (mask[y][x]) return false;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (ny >= 0 && ny < BP_ROWS && nx >= 0 && nx < BP_COLS && mask[ny][nx]) return true;
    }
    return false;
  }

  function countMaskCells(mask) {
    let unlocked = 0;
    let locked = 0;
    for (let y = 0; y < BP_ROWS; y++) {
      for (let x = 0; x < BP_COLS; x++) {
        if (mask[y][x]) unlocked++;
        else locked++;
      }
    }
    return { unlocked, locked };
  }

  // ==================== 4. 星标四态解析器 (Doc 07 §3) ====================
  // 返回: { starMarkersByCell, weaponModsByInst, slotModsByModuleInst, globalMods, pulseBindings }
  function resolveBackpackStars(bpItems, mask) {
    const ITEMS = ASTRAL.DATA.ITEMS;
    const occ = buildOccupancyMap(bpItems, null);
    const weaponModsByInst = {}; // instanceId -> [mod]
    const slotModsByModuleInst = {}; // instanceId -> [mod]
    const globalMods = [];
    const pulseBindings = {}; // pulseInstId -> { weaponIds: [], slotModuleIds: [] }
    const markerList = []; // { sourceId, groupId, mark, x, y, state: 'lit'|'hollow'|'grey'|'dashed', targetId, reason }

    for (const src of bpItems) {
      const def = ITEMS[src.defId];
      if (!def || !def.groups || !def.groups.length) continue;

      if (def.pulseTrigger) {
        pulseBindings[src.instanceId] = { weaponIds: [], slotModuleIds: [] };
      }

      for (const grp of def.groups) {
        const coords = getGroupAbsOffsets(def, grp, src.x, src.y, src.rot);
        const seenInstances = new Set();
        let validCount = 0;

        for (const [tx, ty] of coords) {
          if (tx < 0 || ty < 0 || tx >= BP_COLS || ty >= BP_ROWS) continue;
          const isUnlocked = !!(mask[ty] && mask[ty][tx]);
          const tgt = occ.get(`${tx},${ty}`) || null;

          if (grp.filter && grp.filter.emptyCell) {
            if (!isUnlocked) {
              markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '此格尚未解锁' });
            } else if (tgt) {
              markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '需要空置格' });
            } else {
              const cap = grp.maxCount || 99;
              if (validCount < cap) {
                validCount++;
                markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'lit', reason: '空格已生效' });
                for (const m of grp.modifiers || []) {
                  globalMods.push(Object.assign({}, m, { sourceName: def.name }));
                }
              } else {
                markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'dashed', reason: '已达计数上限' });
              }
            }
            continue;
          }

          if (!isUnlocked) {
            markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '此格尚未解锁' });
            continue;
          }
          if (!tgt) {
            markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'hollow', reason: '目标格空置' });
            continue;
          }
          if (tgt.instanceId === src.instanceId) {
            markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '自身不计入' });
            continue;
          }

          const tDef = ITEMS[tgt.defId];
          // 排除宝石/遗物/消耗品作为星标目标 (Doc 07 §3.2)
          if (!tDef || tDef.category === 'gem' || tDef.category === 'relic' || tDef.category === 'consumable') {
            markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '种类不符' });
            continue;
          }

          const f = grp.filter || {};
          const catOk = !f.categories || f.categories.includes(tDef.category);
          const tagsOk = !f.allTags || f.allTags.every((tg) => (tDef.tags || []).includes(tg));
          if (!catOk || !tagsOk) {
            markerList.push({ sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty, state: 'grey', reason: '目标类型不符' });
            continue;
          }

          if (seenInstances.has(tgt.instanceId)) {
            markerList.push({
              sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty,
              state: 'dashed', targetId: tgt.instanceId, reason: '同一实例已计入（不重复叠加）',
            });
            continue;
          }
          seenInstances.add(tgt.instanceId);
          validCount++;

          markerList.push({
            sourceId: src.instanceId, groupId: grp.id, mark: grp.mark, x: tx, y: ty,
            state: 'lit', targetId: tgt.instanceId, reason: `已强化 ${tDef.name}`,
          });

          if (grp.applyTo === 'listenWeapon' && pulseBindings[src.instanceId]) {
            pulseBindings[src.instanceId].weaponIds.push(tgt.instanceId);
          } else if (grp.applyTo === 'pulseSlot' && pulseBindings[src.instanceId]) {
            pulseBindings[src.instanceId].slotModuleIds.push(tgt.instanceId);
          } else if (grp.applyTo === 'weapon' || (grp.applyTo === 'target' && tDef.category === 'weapon')) {
            weaponModsByInst[tgt.instanceId] = weaponModsByInst[tgt.instanceId] || [];
            for (const m of grp.modifiers || []) {
              weaponModsByInst[tgt.instanceId].push(Object.assign({}, m, { sourceName: def.name }));
            }
          } else if (grp.applyTo === 'slot' || (grp.applyTo === 'target' && tDef.category === 'slotModule')) {
            slotModsByModuleInst[tgt.instanceId] = slotModsByModuleInst[tgt.instanceId] || [];
            for (const m of grp.modifiers || []) {
              slotModsByModuleInst[tgt.instanceId].push(Object.assign({}, m, { sourceName: def.name }));
            }
          }
        }
      }
    }

    return { markerList, weaponModsByInst, slotModsByModuleInst, globalMods, pulseBindings };
  }

  // ==================== 5. 三槽宝石与 23 组羁绊判定 (Doc 12) ====================
  function resolveGemSockets(gemSockets, mode) {
    const { GEMS, GEM_BONDS, getGemLevelInfo } = ASTRAL.DATA;
    const levelsByType = {};
    let totalSocketLevel = 0;
    const gemStatMods = [];

    for (let i = 0; i < 3; i++) {
      const gInst = gemSockets[i];
      if (!gInst) continue;
      const gDef = GEMS[gInst.defId];
      if (!gDef) continue;
      const info = getGemLevelInfo(gInst.totalExp);
      levelsByType[gDef.gemKey] = (levelsByType[gDef.gemKey] || 0) + info.level;
      totalSocketLevel += info.level;
      gemStatMods.push({
        stat: gDef.stat,
        op: gDef.op,
        value: gDef.perLv * info.level,
        sourceName: `${gDef.name} Lv.${info.level}`,
      });
    }

    const activeBonds = [];
    for (const b of GEM_BONDS) {
      // M2(10关) 优先开放全部或前6组：为了完整可玩，全部 23 组均支持激活，M2标记在UI上高亮推荐
      let ok = true;
      for (const [k, reqLv] of Object.entries(b.req)) {
        if ((levelsByType[k] || 0) < reqLv) {
          ok = false;
          break;
        }
      }
      if (ok) activeBonds.push(b);
    }

    return { levelsByType, totalSocketLevel, gemStatMods, activeBonds };
  }

  // ==================== 6. 技能四重羁绊判定 (Doc 11 §3) ====================
  function resolveSchoolBonds(ownedSkills) {
    const SKILLS = ASTRAL.SKILLS_DATA.SKILLS;
    const tiersBySchool = { aegis: new Set(), summon: new Set() };
    for (const card of ownedSkills) {
      const def = SKILLS[card.skillId];
      if (!def || def.kind === 'derived') continue;
      if (tiersBySchool[def.school]) {
        tiersBySchool[def.school].add(def.tier);
      }
    }
    const levels = {
      aegis: Math.max(0, tiersBySchool.aegis.size - 1),
      summon: Math.max(0, tiersBySchool.summon.size - 1),
    };
    return {
      levels,
      tiersBySchool: {
        aegis: Array.from(tiersBySchool.aegis).sort(),
        summon: Array.from(tiersBySchool.summon).sort(),
      },
    };
  }

  // ==================== 7. 战后装备合成检查 (Doc 07 §4.2) ====================
  function areItemsEdgeAdjacent(instA, instB) {
    const ITEMS = ASTRAL.DATA.ITEMS;
    const cellsA = getItemAbsCells(ITEMS[instA.defId], instA.x, instA.y, instA.rot);
    const cellsB = getItemAbsCells(ITEMS[instB.defId], instB.x, instB.y, instB.rot);
    for (const [ax, ay] of cellsA) {
      for (const [bx, by] of cellsB) {
        if (Math.abs(ax - bx) + Math.abs(ay - by) === 1) return true;
      }
    }
    return false;
  }

  function findCraftPreviews(bpItems) {
    const recipes = ASTRAL.DATA.CRAFT_RECIPES;
    const ready = [];
    const potential = [];
    const usedIds = new Set();

    // 按基底获得顺序 + 配方优先级排序
    const sortedBases = bpItems.slice().sort((a, b) => (a.acquiredOrder || 0) - (b.acquiredOrder || 0));
    for (const base of sortedBases) {
      const matchingRecipes = recipes
        .filter((r) => r.baseDefId === base.defId)
        .sort((a, b) => (b.priority || 0) - (a.priority || 0));

      for (const rec of matchingRecipes) {
        const matSpec = rec.materials[0];
        const allMats = bpItems.filter((it) => it.instanceId !== base.instanceId && it.defId === matSpec.defId);
        if (!allMats.length) continue;

        const adjMat = allMats.find((m) => areItemsEdgeAdjacent(base, m));
        if (!adjMat) {
          potential.push({ recipe: rec, base, mat: allMats[0], locked: false, status: 'not_adjacent' });
          continue;
        }
        const isLocked = !!(base.craftLocked || adjMat.craftLocked);
        if (isLocked) {
          potential.push({ recipe: rec, base, mat: adjMat, locked: true, status: 'locked' });
          continue;
        }
        if (usedIds.has(base.instanceId) || usedIds.has(adjMat.instanceId)) continue;
        usedIds.add(base.instanceId);
        usedIds.add(adjMat.instanceId);
        ready.push({ recipe: rec, base, mat: adjMat, catalyst: !!matSpec.catalyst });
      }
    }
    return { ready, potential };
  }

  // ==================== 8. 双魂印开局改牌与冲突检测 (Doc 09) ====================
  function computeStarterDeckPreview(heroId, soulIds) {
    const HEROES = ASTRAL.DATA.HEROES;
    const baseDeck = ['c01', 'c02', 'c01', 'c02', 'c01']; // 3攻2防 攻→防→攻→防→攻
    const orderedHeroIds = [heroId].concat((soulIds || []).filter(Boolean));
    const finalDeck = baseDeck.slice();
    const replacedBy = {}; // pos -> heroName
    const notes = [];
    const lockMap = {}; // stat -> { val, heroName }
    const lockConflicts = [];

    for (const hid of orderedHeroIds) {
      const h = HEROES.find((x) => x.id === hid);
      if (!h || !h.talent) continue;
      for (const rep of h.talent.cardReplaces || []) {
        if (replacedBy[rep.slotPos]) {
          notes.push(`卡位 #${rep.slotPos + 1}：${h.shortName} 的改牌已被 ${replacedBy[rep.slotPos]} 覆盖`);
        } else {
          finalDeck[rep.slotPos] = rep.skillId;
          replacedBy[rep.slotPos] = h.shortName;
          notes.push(`卡位 #${rep.slotPos + 1}：${h.shortName} 替换为 ${ASTRAL.SKILLS_DATA.SKILLS[rep.skillId].name}`);
        }
      }
      for (const conv of h.talent.conversions || []) {
        if (typeof conv.lockSourceTo === 'number') {
          if (lockMap[conv.source] && lockMap[conv.source].val !== conv.lockSourceTo) {
            lockConflicts.push(`属性 [${conv.source}] 锁值冲突：${lockMap[conv.source].heroName} 与 ${h.shortName}`);
          } else {
            lockMap[conv.source] = { val: conv.lockSourceTo, heroName: h.shortName };
          }
        }
      }
    }
    return { finalDeck, notes, lockConflicts };
  }

  // ==================== 9. 三阶段无环属性聚合器 (Doc 05 §3.1 & 09 §4) ====================
  function extractMetaSnapshot(meta) {
    const nodes = ASTRAL.DATA.ASTRAL_NODES;
    const disabled = !!(meta && meta.disableAstralDisk);
    const modifiers = [];
    const rules = {
      interwaveHealBonusPct: 0,
      extraLives: 0,
      startingGoldBonus: 0,
      stashBonusCols: 0,
      draftRerollsPerRun: 0,
    };
    if (!disabled && meta && meta.astralNodes) {
      for (const n of nodes) {
        const lv = meta.astralNodes[n.id] || 0;
        if (lv <= 0) continue;
        if (n.ruleKey) {
          rules[n.ruleKey] += n.perLv * lv;
        } else if (n.multiStats) {
          for (const ms of n.multiStats) {
            modifiers.push({ stat: ms.stat, op: ms.op, value: ms.perLv * lv, sourceName: `星盘·${n.name}` });
          }
        } else if (n.stat) {
          modifiers.push({ stat: n.stat, op: n.op, value: n.perLv * lv, sourceName: `星盘·${n.name}` });
        }
      }
    }
    return { disabled, modifiers, rules };
  }

  function computeFullStats(ctx) {
    const {
      heroId,
      soulIds = [],
      metaSnapshot,
      bpItems = [],
      stashItems = [],
      bpMask,
      gemSockets = [null, null, null],
      ownedSkills = [],
      growthLedger = {},
      activeBuffs = [],
      runtime = {}, // { currentGold, currentShield, activeSummonCount }
      mode = 10,
    } = ctx;

    const { BASE_CHARACTER_STATS, HEROES, ITEMS } = ASTRAL.DATA;

    const flatMap = {};
    const incMap = {};
    const moreMap = {};
    const breakdown = {}; // stat -> [{ source, val, op }]
    const conversions = [];

    function addMod(stat, op, val, sourceName) {
      if (!val) return;
      if (op === 'flat') flatMap[stat] = (flatMap[stat] || 0) + val;
      else if (op === 'incPct') incMap[stat] = (incMap[stat] || 0) + val;
      else if (op === 'morePct') {
        moreMap[stat] = moreMap[stat] || [];
        moreMap[stat].push(val);
      }
      breakdown[stat] = breakdown[stat] || [];
      breakdown[stat].push({ source: sourceName || '其他', op, val });
    }

    // 1. 局外星盘快照
    if (metaSnapshot && metaSnapshot.modifiers) {
      for (const m of metaSnapshot.modifiers) addMod(m.stat, m.op, m.value, m.sourceName);
    }

    // 2. 主代行者 + 双魂印天赋
    const allHeroIds = [heroId].concat((soulIds || []).filter(Boolean));
    for (const hid of allHeroIds) {
      const h = HEROES.find((x) => x.id === hid);
      if (!h || !h.talent) continue;
      for (const m of h.talent.modifiers || []) {
        addMod(m.stat, m.op, m.value, `天赋·${h.shortName}`);
      }
      for (const c of h.talent.conversions || []) {
        conversions.push(Object.assign({ sourceName: `天赋·${h.shortName}` }, c));
      }
    }

    // 3. 背包已部署物品（武器/饰品/模块全局词条 + 遗物）
    for (const inst of bpItems) {
      const def = ITEMS[inst.defId];
      if (!def || def.category === 'gem') continue;
      for (const m of def.modifiers || []) addMod(m.stat, m.op, m.value, def.name);
      for (const c of def.conversions || []) conversions.push(Object.assign({ sourceName: def.name }, c));
    }

    // 4. 固定格暂存区内的遗物（持有即生效！）
    for (const inst of stashItems) {
      const def = ITEMS[inst.defId];
      if (!def || def.category !== 'relic') continue;
      for (const m of def.modifiers || []) addMod(m.stat, m.op, m.value, `${def.name}(暂存)`);
      for (const c of def.conversions || []) conversions.push(Object.assign({ sourceName: `${def.name}(暂存)` }, c));
    }

    // 5. 星标解析
    const stars = bpMask ? resolveBackpackStars(bpItems, bpMask) : { markerList: [], weaponModsByInst: {}, slotModsByModuleInst: {}, globalMods: [], pulseBindings: {} };
    for (const m of stars.globalMods) addMod(m.stat, m.op, m.value, `★${m.sourceName}`);

    // 6. 侧面 3 槽宝石与 23 组宝石羁绊
    const gemsRes = resolveGemSockets(gemSockets, mode);
    for (const m of gemsRes.gemStatMods) addMod(m.stat, m.op, m.value, m.sourceName);

    const activeGemBondIds = new Set(gemsRes.activeBonds.map((b) => b.id));
    if (activeGemBondIds.has('G01')) addMod('goldGainPct', 'flat', 0.12, '晶石·时间淘金者');
    if (activeGemBondIds.has('G02')) {
      addMod('maxHp', 'flat', 20, '晶石·坚定步伐');
      addMod('armor', 'flat', 6, '晶石·坚定步伐');
    }
    if (activeGemBondIds.has('G05')) {
      addMod('armor', 'flat', gemsRes.totalSocketLevel * 2, '晶石·万象归甲');
    }
    if (activeGemBondIds.has('G06')) {
      const bonus = Math.min(0.2, Math.floor((runtime.currentGold || 0) / 50) * 0.05);
      addMod('goldGainPct', 'flat', bonus, '晶石·贪心小鬼');
    }
    if (activeGemBondIds.has('G07')) addMod('allPenPct', 'flat', 0.12, '晶石·真实倾泻');
    if (activeGemBondIds.has('G09')) addMod('damageReductionPct', 'flat', 0.12, '晶石·羊灵声息');
    if (activeGemBondIds.has('G11')) {
      conversions.push({ sourceName: '晶石·活力充沛', phase: 2, source: 'maxHp', perSource: 20, target: 'weaponDmgPct', targetOp: 'flat', ratio: 0.02, maxBonusCap: 0.2 });
    }
    if (activeGemBondIds.has('G13')) {
      const rLv = gemsRes.levelsByType.reality || 0;
      addMod('magicDmgPct', 'flat', Math.min(0.3, rLv * 0.06), '晶石·世界湮灭');
    }
    if (activeGemBondIds.has('G14')) {
      conversions.push({ sourceName: '晶石·攻守自如', phase: 2, source: 'armor', perSource: 5, target: 'attackPower', targetOp: 'flat', ratio: 2, maxBonusCap: 20 });
    }
    if (activeGemBondIds.has('G16')) addMod('voidDmgPct', 'flat', 0.3, '晶石·虚无创造官');

    // 7. 技能四重羁绊 (Doc 11)
    const schoolBonds = resolveSchoolBonds(ownedSkills);
    if (schoolBonds.levels.aegis >= 2) addMod('shieldGainPct', 'flat', 0.25, '星盾Ⅱ·重光');
    if (schoolBonds.levels.aegis >= 3) {
      const sVal = Math.min(0.3, Math.floor((runtime.currentShield || 0) / 10) * 0.03);
      addMod('astralDmgPct', 'flat', sVal, '星盾Ⅲ·折光');
    }
    if (schoolBonds.levels.summon >= 2) {
      addMod('summonDurationPct', 'flat', 0.25, '灵契Ⅱ·久驻');
      addMod('maxSummonCapBonus', 'flat', 1, '灵契Ⅱ·久驻');
    }
    if (schoolBonds.levels.summon >= 3) {
      const hVal = Math.min(0.24, (runtime.activeSummonCount || 0) * 0.04);
      addMod('weaponHastePct', 'flat', hVal, '灵契Ⅲ·同猎');
    }

    // 8. 本局永久成长账本 (属性怪 + growStat 技能)
    for (const [k, v] of Object.entries(growthLedger || {})) {
      if (v) addMod(k, 'flat', v, '本局永久成长');
    }

    // 9. 限时 Buff
    for (const b of activeBuffs || []) {
      if (b.remaining <= 0) continue;
      for (const m of b.modifiers || []) addMod(m.stat, m.op, m.value, `增益·${b.name}`);
    }

    // === 阶段一聚合 ===
    const stats = {};
    for (const [k, base] of Object.entries(BASE_CHARACTER_STATS)) {
      const fl = flatMap[k] || 0;
      const inc = Math.max(0.1, 1 + (incMap[k] || 0));
      let more = 1;
      if (moreMap[k]) for (const mv of moreMap[k]) more *= 1 + mv;
      stats[k] = (base + fl) * inc * more;
    }

    // === 阶段二：单向拓扑属性转化 & lockSourceTo ===
    const locksApplied = {};
    conversions.sort((a, b) => (a.phase || 1) - (b.phase || 1));
    for (const conv of conversions) {
      let srcVal = 0;
      if (conv.source === 'currentGold') srcVal = runtime.currentGold || 0;
      else if (conv.source === 'currentShield') srcVal = runtime.currentShield || 0;
      else if (conv.source === 'activeSummonCount') srcVal = runtime.activeSummonCount || 0;
      else srcVal = stats[conv.source] || 0;

      const steps = conv.perSource >= 1 ? Math.floor(Math.max(0, srcVal) / conv.perSource) : Math.max(0, srcVal) / conv.perSource;
      let delta = steps * conv.ratio;
      if (typeof conv.maxBonusCap === 'number') delta = Math.min(conv.maxBonusCap, delta);
      if (delta !== 0) {
        if (conv.targetOp === 'incPct') stats[conv.target] *= 1 + delta;
        else stats[conv.target] = (stats[conv.target] || 0) + delta;
        breakdown[conv.target] = breakdown[conv.target] || [];
        breakdown[conv.target].push({ source: `转化·${conv.sourceName}`, op: conv.targetOp || 'flat', val: delta });
      }
      if (typeof conv.lockSourceTo === 'number') {
        locksApplied[conv.source] = conv.lockSourceTo;
      }
    }
    for (const [statKey, lockVal] of Object.entries(locksApplied)) {
      stats[statKey] = lockVal;
    }

    // === 阶段三：安全边界钳制 (Doc 05 §2 & 04 §5.3) ===
    stats.maxHp = Math.max(10, Math.round(stats.maxHp));
    stats.attackPower = Math.max(1, +stats.attackPower.toFixed(2));
    stats.spellPower = Math.max(1, +stats.spellPower.toFixed(2));
    stats.moveSpeed = Math.min(520, Math.max(105, stats.moveSpeed));
    stats.pickupRadius = Math.max(35, stats.pickupRadius);
    stats.dodgePct = Math.min(0.6, Math.max(0, stats.dodgePct));
    stats.damageReductionPct = Math.min(0.75, Math.max(-1.0, stats.damageReductionPct));
    stats.critDmgPct = Math.max(0, stats.critDmgPct);
    if (stats.critRatePct > 1 && stats.overCritToDmgRatio > 0) {
      stats.critDmgPct += (stats.critRatePct - 1) * stats.overCritToDmgRatio;
    }
    stats.critRatePct = Math.min(1, Math.max(0, stats.critRatePct));
    stats.invulnDuration = Math.min(1.0, Math.max(0.15, stats.invulnDuration));
    stats.shopSellRatio = Math.min(0.9, Math.max(0.1, stats.shopSellRatio));
    stats.attackCharge = Math.max(0, stats.attackCharge);
    stats.autoCharge = Math.max(0, stats.autoCharge * Math.max(0, 1 + (stats.autoChargePct || 0)));
    stats.removalFreeKeepChancePct = Math.min(0.5, Math.max(0, stats.removalFreeKeepChancePct));
    stats.allPenPct = Math.min(1, Math.max(0, stats.allPenPct));

    // 全局充能双端防归零锁 (Doc 04 §5.3)
    if (stats.attackCharge <= 0 && stats.autoCharge <= 0) {
      stats.autoCharge = 1.0;
    }

    return { stats, breakdown, stars, gemsRes, schoolBonds, locksApplied };
  }

  // ==================== 10. 删牌动态涨价公式 & 商人货箱 2D 装箱 (Doc 04 §4.2, §4.4) ====================
  function calcRemovalPrice(defId, removalBoughtCount, stats, isSaleCell) {
    const def = ASTRAL.DATA.ITEMS[defId];
    const pBase = def ? def.basePrice : 45;
    const gBase = 0.5;
    const gEff = Math.max(0, (gBase + (stats.removalInflationAdd || 0)) * Math.max(0, 1 + (stats.removalInflationMultPct || 0)));
    const pInflated = pBase * (1 + (removalBoughtCount || 0) * gEff);
    const pAfterFlat = Math.max(5, pInflated - (stats.removalPriceFlatReduce || 0));
    const totalMult = Math.max(0.15, 1 + (stats.removalPriceTotalPct || 0));
    let pFinal = Math.max(5, Math.round(pAfterFlat * totalMult));
    if (isSaleCell) pFinal = Math.max(3, Math.floor(pFinal * 0.5));
    return { pBase, gEff, pInflated, pAfterFlat, totalMult, pFinal };
  }

  function calcShopItemPrice(defId, stats, removalBoughtCount, isSaleCell) {
    const def = ASTRAL.DATA.ITEMS[defId];
    if (!def) return 20;
    if (def.category === 'consumable' && def.removalKind) {
      return calcRemovalPrice(defId, removalBoughtCount, stats, isSaleCell).pFinal;
    }
    const mult = Math.max(0.2, 1 + (stats.shopItemPricePct || 0));
    let price = Math.max(5, Math.round(def.basePrice * mult));
    if (isSaleCell) price = Math.max(3, Math.floor(price * 0.5));
    return price;
  }

  function generateMerchantCrate(rng, existingOffers, stats, wave, ownedRelicDefIds) {
    const ITEMS = ASTRAL.DATA.ITEMS;
    // 1. 保留所有锁定商品原坐标、原朝向
    const kept = (existingOffers || []).filter((o) => o.locked);

    // 2. 随机生成 1~2 个金色特惠星格 (-50%)
    const saleCells = [];
    const saleChance = Math.min(0.85, 0.35 + (stats.merchantSaleCellChancePct || 0) + (stats.luck || 0) * 0.015);
    if (rng.next() < saleChance) {
      saleCells.push([rng.int(0, SHOP_COLS - 1), rng.int(0, SHOP_ROWS - 1)]);
      if (rng.next() < saleChance * 0.5) {
        const sx = rng.int(0, SHOP_COLS - 1);
        const sy = rng.int(0, SHOP_ROWS - 1);
        if (sx !== saleCells[0][0] || sy !== saleCells[0][1]) saleCells.push([sx, sy]);
      }
    }

    // 构建候选池
    const allPool = Object.values(ITEMS).filter((it) => {
      if (it.craftOnly) return false;
      if (it.category === 'consumable') return false;
      if (it.category === 'relic' && ownedRelicDefIds && ownedRelicDefIds.has(it.id)) return false;
      return (it.shopWeight || 0) > 0;
    });

    const smallPool = allPool.filter((it) => it.shape.length === 1);
    const placed = kept.slice();
    let bigCount = placed.filter((o) => ITEMS[o.defId].shape.length >= 3).length;
    const targetCount = rng.int(5, 7);

    // 低权重删牌道具判定
    const remSpawnMult = Math.max(0, 1 + (stats.removalSpawnWeightPct || 0));
    const wantRemoval = wave >= 2 && rng.next() < 0.24 * remSpawnMult;

    let attempts = 0;
    while (placed.length < targetCount && attempts < 45) {
      attempts++;
      let chosenDef = null;

      if (wantRemoval && !placed.some((p) => ITEMS[p.defId].removalKind)) {
        const exactShare = Math.min(0.7, 0.3 + (stats.removalExactShareBonus || 0));
        chosenDef = ITEMS[rng.next() < exactShare ? 'con_tome_strip' : 'con_scroll_forget'];
      } else if (placed.length >= targetCount - 2 && placed.filter((p) => ITEMS[p.defId].shape.length === 1).length < 2) {
        chosenDef = rng.weightedPick(smallPool, (it) => it.shopWeight);
      } else {
        const cands = allPool.filter((it) => {
          if (bigCount >= 2 && it.shape.length >= 3) return false;
          if (it.category === 'relic' && placed.some((p) => p.defId === it.id)) return false;
          return true;
        });
        chosenDef = rng.weightedPick(cands, (it) => {
          let w = it.shopWeight;
          if (it.rarity === 'rare') w *= 1 + (stats.luck || 0) * 0.04;
          if (it.rarity === 'mythic') w *= 1 + (stats.luck || 0) * 0.06;
          return w;
        });
      }
      if (!chosenDef) continue;

      // 尝试在货箱 6×4 找空位
      const fit = findFirstFit(chosenDef, SHOP_COLS, SHOP_ROWS, null, placed);
      if (fit) {
        if (chosenDef.shape.length >= 3) bigCount++;
        placed.push({
          offerId: 'off_' + rng.int(100000, 999999) + '_' + placed.length,
          defId: chosenDef.id,
          x: fit.x,
          y: fit.y,
          rot: fit.rot,
          locked: false,
        });
      }
    }

    return { offers: placed, saleCells };
  }

  function isOfferOnSale(offer, saleCells) {
    if (!saleCells || !saleCells.length) return false;
    const def = ASTRAL.DATA.ITEMS[offer.defId];
    if (!def) return false;
    const cells = getItemAbsCells(def, offer.x, offer.y, offer.rot);
    for (const [cx, cy] of cells) {
      for (const [sx, sy] of saleCells) {
        if (cx === sx && cy === sy) return true;
      }
    }
    return false;
  }

  ASTRAL.GRID = {
    BP_COLS,
    BP_ROWS,
    SHOP_COLS,
    SHOP_ROWS,
    calcDualCooldown,
    formatCooldownFormula,
    hyperbolicDefMult,
    calcDamage,
    getShapeBounds,
    rotatePoint,
    getRotatedShape,
    getItemAbsCells,
    getGroupAbsOffsets,
    buildOccupancyMap,
    checkPlacement,
    findFirstFit,
    isExpandableCell,
    countMaskCells,
    resolveBackpackStars,
    resolveGemSockets,
    resolveSchoolBonds,
    findCraftPreviews,
    computeStarterDeckPreview,
    extractMetaSnapshot,
    computeFullStats,
    calcRemovalPrice,
    calcShopItemPrice,
    generateMerchantCrate,
    isOfferOnSale,
  };
})(window);

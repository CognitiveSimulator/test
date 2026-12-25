/**
 * Meta-Progression, 4-Quadrant 20-Node Astrolabe, 5-Part Stardust Settlement,
 * Anti-Farm Locks, Dual-Track Hero Unlocks, Soul-Link & Difficulty Chains,
 * Instant & End-of-Run Achievements, Pure-Visual Gallery & 5-Book Codex (Doc 16 & Doc 17)
 */

import {
  GAME_CONFIG,
  ITEM_CATEGORIES,
  clamp,
  gemLevelFromExp,
} from '../core/contracts.js';
import { resolveHeroDef, resolveItemDef, resolveActiveGemSynergies } from './stats.js';
import { computeSkillBonds, resolveSkillDef } from './queue.js';

// Exact Doc 16 §3.2 20 Astrolabe Nodes (total 58 levels, 4,920 Stardust) fallback if data omits
export const FALLBACK_ASTROLABE_NODES = Object.freeze([
  // Survival (1,265 dust)
  { nodeId: 'S01', branch: 'survival', ring: 1, name: '坚韧躯壳', maxLevel: 5, costsPerLevel: [20, 35, 55, 80, 110], perLevelModifiers: [{ stat: 'maxHp', op: 'flat', value: 6 }] },
  { nodeId: 'S02', branch: 'survival', ring: 2, name: '星纹护具', maxLevel: 3, costsPerLevel: [40, 70, 110], perLevelModifiers: [{ stat: 'armor', op: 'flat', value: 3 }, { stat: 'magicResist', op: 'flat', value: 3 }] },
  { nodeId: 'S03', branch: 'survival', ring: 2, name: '晨星护障', maxLevel: 3, costsPerLevel: [40, 70, 110], perLevelModifiers: [{ stat: 'initShield', op: 'flat', value: 6 }] },
  { nodeId: 'S04', branch: 'survival', ring: 3, name: '秘境休整', maxLevel: 3, costsPerLevel: [50, 85, 130], perLevelRules: { interwaveHealBonusPct: 0.03 } },
  { nodeId: 'S05', branch: 'survival', ring: 4, name: '余烬不灭', maxLevel: 1, costsPerLevel: [260], perLevelRules: { extraLives: 1 } },
  // Offense (1,390 dust)
  { nodeId: 'C01', branch: 'offense', ring: 1, name: '武库淬炼', maxLevel: 5, costsPerLevel: [20, 35, 55, 80, 110], perLevelModifiers: [{ stat: 'attackPower', op: 'flat', value: 1 }, { stat: 'spellPower', op: 'flat', value: 1 }] },
  { nodeId: 'C02', branch: 'offense', ring: 2, name: '迅捷步法', maxLevel: 3, costsPerLevel: [35, 60, 95], perLevelModifiers: [{ stat: 'moveSpeed', op: 'incPct', value: 0.03 }] },
  { nodeId: 'C03', branch: 'offense', ring: 2, name: '洞察弱点', maxLevel: 3, costsPerLevel: [45, 75, 115], perLevelModifiers: [{ stat: 'critRatePct', op: 'flat', value: 0.02 }] },
  { nodeId: 'C04', branch: 'offense', ring: 3, name: '破障锋芒', maxLevel: 3, costsPerLevel: [50, 85, 130], perLevelModifiers: [{ stat: 'allPenPct', op: 'flat', value: 0.02 }] },
  { nodeId: 'C05', branch: 'offense', ring: 3, name: '秘仪强效', maxLevel: 4, costsPerLevel: [50, 80, 115, 155], perLevelModifiers: [{ stat: 'allDmgPct', op: 'flat', value: 0.03 }] },
  // Circuit (890 dust)
  { nodeId: 'A01', branch: 'circuit', ring: 1, name: '引力信标', maxLevel: 3, costsPerLevel: [20, 40, 60], perLevelModifiers: [{ stat: 'pickupRadius', op: 'flat', value: 15 }] },
  { nodeId: 'A02', branch: 'circuit', ring: 2, name: '以太渗流', maxLevel: 3, costsPerLevel: [45, 80, 125], perLevelModifiers: [{ stat: 'autoCharge', op: 'flat', value: 0.15 }] },
  { nodeId: 'A03', branch: 'circuit', ring: 3, name: '精密律动', maxLevel: 3, costsPerLevel: [55, 90, 135], perLevelModifiers: [{ stat: 'cdHastePct', op: 'flat', value: 0.03 }] },
  { nodeId: 'A04', branch: 'circuit', ring: 4, name: '导能调谐', maxLevel: 1, costsPerLevel: [240], perLevelModifiers: [{ stat: 'attackCharge', op: 'flat', value: 0.5 }] },
  // Merchant (1,375 dust)
  { nodeId: 'E01', branch: 'merchant', ring: 1, name: '旅者钱袋', maxLevel: 4, costsPerLevel: [20, 35, 55, 80], perLevelRules: { startingGoldBonus: 10 } },
  { nodeId: 'E02', branch: 'merchant', ring: 2, name: '储物夹层', maxLevel: 2, costsPerLevel: [80, 160], perLevelRules: { stashBonusCols: 1 } },
  { nodeId: 'E03', branch: 'merchant', ring: 2, name: '行商交情', maxLevel: 2, costsPerLevel: [90, 180], perLevelModifiers: [{ stat: 'freeRerollsPerWave', op: 'flat', value: 1 }] },
  { nodeId: 'E04', branch: 'merchant', ring: 3, name: '悬赏折现', maxLevel: 3, costsPerLevel: [45, 75, 110], perLevelModifiers: [{ stat: 'skipDraftGoldFlat', op: 'flat', value: 3 }] },
  { nodeId: 'E05', branch: 'merchant', ring: 3, name: '幸运星眷', maxLevel: 3, costsPerLevel: [45, 75, 110], perLevelModifiers: [{ stat: 'luck', op: 'flat', value: 2 }, { stat: 'merchantSaleCellChancePct', op: 'flat', value: 0.03 }] },
  { nodeId: 'E06', branch: 'merchant', ring: 4, name: '秘典拓印', maxLevel: 1, costsPerLevel: [215], perLevelRules: { draftRerollsPerRun: 2 } },
]);

export const STARTER_HERO_IDS = Object.freeze(['hero_astra', 'hero_vick', 'hero_baal']);

const FALLBACK_HERO_BUYOUT_COSTS = Object.freeze({
  hero_valen: 150,
  hero_lyn: 150,
  hero_cang: 200,
  hero_mammon: 200,
  hero_heka: 250,
  hero_morrow: 250,
  hero_nox: 250,
  hero_io: 300,
  hero_sera: 350,
});

export function getAstrolabeNodeDefs(data) {
  if (Array.isArray(data?.astrolabeNodes) && data.astrolabeNodes.length > 0) {
    return data.astrolabeNodes.map((n) => ({
      ...n,
      nodeId: n.nodeId || n.id,
    }));
  }
  return FALLBACK_ASTROLABE_NODES;
}

export function createDefaultMetaProfile() {
  return {
    profileVersion: 1,
    currencies: {
      astralDust: 0,
      lifetimeAstralDust: 0,
      totalAchievementPts: 0,
      spendableAchievementPts: 0,
    },
    astrolabe: {
      activeLevels: {},
      disableInNextRun: false,
    },
    unlocks: {
      unlockedHeroIds: [...STARTER_HERO_IDS],
      soulLinkSlotsUnlocked: 0,
      maxDifficultyUnlocked: 1,
      unlockedPoolItemIds: [],
      ownedCosmeticIds: ['default', 'heroSkin:default', 'slotFrame:default', 'gridTheme:default', 'portalVfx:default'],
      equippedCosmetics: {
        heroSkin: 'default',
        slotFrame: 'default',
        gridTheme: 'default',
        portalVfx: 'default',
      },
    },
    achievements: {},
    firstClearFlags: [],
    codexSeen: {
      heroes: {},
      skills: {},
      items: {},
      gemSynergiesActivated: [],
      monstersEncountered: [],
      affixesEncountered: [],
    },
    careerStats: {
      totalRuns: 0,
      totalClears: 0,
      highestDifficultyCleared: 0,
      totalKills: 0,
      totalBossKills: 0,
      totalSpecialMonsterKills: 0,
    },
    settledRunIds: [],
    heroPurchaseLedger: {},
    cosmeticDustSpendLedger: {},
    dormantModNamespaces: {},
  };
}

// ==================== 4-Quadrant 20-Node Astrolabe (Doc 16 §3 & Doc 17 §5.3) ====================

export function computeNodeSpentDust(nodeDef, level) {
  const lv = clamp(Math.floor(Number(level) || 0), 0, nodeDef.maxLevel || 0);
  let sum = 0;
  const costs = nodeDef.costsPerLevel || nodeDef.costs || [];
  for (let i = 0; i < lv; i++) {
    sum += Number(costs[i]) || 0;
  }
  return sum;
}

export function computeTotalAstrolabeSpentDust(activeLevels, data = null) {
  const defs = getAstrolabeNodeDefs(data);
  let total = 0;
  for (const def of defs) {
    const lv = activeLevels?.[def.nodeId] || 0;
    if (lv > 0) {
      total += computeNodeSpentDust(def, lv);
    }
  }
  return total;
}

export function checkAstrolabeRingPrerequisite(nodeDef, activeLevels, allNodeDefs) {
  const ring = Number(nodeDef.ring) || 1;
  if (ring <= 1) return { met: true, required: 0, current: 0 };

  const branchNodes = allNodeDefs.filter((n) => n.branch === nodeDef.branch);
  if (ring === 2) {
    let ring1Sum = 0;
    for (const n of branchNodes) {
      if (n.ring === 1) ring1Sum += activeLevels?.[n.nodeId] || 0;
    }
    return { met: ring1Sum >= 1, required: 1, current: ring1Sum, label: '本星轨第 1 环至少点亮 1 级' };
  }

  const req = ring === 3 ? 4 : 8;
  // Lower-ring cumulative levels in same branch (ensures Ring 3/4 cannot self-sustain on downgrade! Doc 16 §8 Use Case 04)
  let lowerRingSum = 0;
  for (const n of branchNodes) {
    if (n.ring < ring) {
      lowerRingSum += activeLevels?.[n.nodeId] || 0;
    }
  }
  return {
    met: lowerRingSum >= req,
    required: req,
    current: lowerRingSum,
    label: `本星轨前序累计投入 ≥ ${req} 级`,
  };
}

export function upgradeAstrolabeNode(metaProfile, nodeId, data = null) {
  const defs = getAstrolabeNodeDefs(data);
  const nodeDef = defs.find((n) => n.nodeId === nodeId);
  if (!nodeDef) {
    return { ok: false, reason: 'node_not_found', reasonText: '找不到该星盘节点' };
  }

  const active = metaProfile.astrolabe.activeLevels;
  const curLv = Math.max(0, Math.floor(Number(active[nodeId]) || 0));
  if (curLv >= nodeDef.maxLevel) {
    return { ok: false, reason: 'max_level_reached', reasonText: '该星盘节点已达最高等级' };
  }

  const prereq = checkAstrolabeRingPrerequisite(nodeDef, active, defs);
  if (!prereq.met) {
    return {
      ok: false,
      reason: 'prerequisite_not_met',
      reasonText: `前置未满足：${prereq.label}（当前 ${prereq.current}/${prereq.required}）`,
    };
  }

  const costs = nodeDef.costsPerLevel || nodeDef.costs || [];
  const nextCost = Math.max(0, Number(costs[curLv]) || 0);
  if (metaProfile.currencies.astralDust < nextCost) {
    return {
      ok: false,
      reason: 'insufficient_dust',
      reasonText: `秘仪星尘不足（需要 ${nextCost}，当前 ${metaProfile.currencies.astralDust}）`,
    };
  }

  metaProfile.currencies.astralDust -= nextCost;
  active[nodeId] = curLv + 1;

  return {
    ok: true,
    nodeId,
    newLevel: curLv + 1,
    spentDust: nextCost,
    remainingDust: metaProfile.currencies.astralDust,
  };
}

/**
 * Single-level downgrade with cascade-check (Doc 16 §3.1, §8 Use Case 04 & Doc 18 §1.3).
 * If lowering `nodeId` invalidates higher-ring nodes in the same branch:
 * - When `cascadeConfirm` is false/omitted: returns `{ ok: false, reason: 'cascade_required', affectedNodeIds, totalRefundDust }`.
 * - When `cascadeConfirm === true`: resets those dependent higher-ring nodes and refunds 100% of affected dust!
 */
export function downgradeAstrolabeNode(metaProfile, nodeId, cascadeConfirm = false, data = null) {
  const defs = getAstrolabeNodeDefs(data);
  const nodeDef = defs.find((n) => n.nodeId === nodeId);
  if (!nodeDef) {
    return { ok: false, reason: 'node_not_found', reasonText: '找不到该星盘节点' };
  }

  const active = metaProfile.astrolabe.activeLevels;
  const curLv = Math.max(0, Math.floor(Number(active[nodeId]) || 0));
  if (curLv <= 0) {
    return { ok: false, reason: 'already_zero', reasonText: '该节点尚未点亮' };
  }

  const simulated = { ...active, [nodeId]: curLv - 1 };
  if (simulated[nodeId] === 0) delete simulated[nodeId];

  // Iteratively find any higher-ring nodes in same branch whose prerequisites break
  const branchDefs = defs
    .filter((n) => n.branch === nodeDef.branch)
    .sort((a, b) => a.ring - b.ring);

  const affectedNodeIds = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const bNode of branchDefs) {
      const bLv = simulated[bNode.nodeId] || 0;
      if (bLv <= 0) continue;
      const check = checkAstrolabeRingPrerequisite(bNode, simulated, defs);
      if (!check.met) {
        affectedNodeIds.push(bNode.nodeId);
        delete simulated[bNode.nodeId];
        changed = true;
      }
    }
  }

  const prevSpent = computeTotalAstrolabeSpentDust(active, data);
  const newSpent = computeTotalAstrolabeSpentDust(simulated, data);
  const totalRefundDust = Math.max(0, prevSpent - newSpent);

  if (affectedNodeIds.length > 0 && !cascadeConfirm) {
    return {
      ok: false,
      reason: 'cascade_required',
      affectedNodeIds,
      totalRefundDust,
      reasonText: `下调该节点将使高环节点 [${affectedNodeIds.join(', ')}] 前置不足，确认后一并退级并全额退还 ${totalRefundDust} 星尘`,
    };
  }

  metaProfile.astrolabe.activeLevels = simulated;
  metaProfile.currencies.astralDust += totalRefundDust;

  return {
    ok: true,
    nodeId,
    newLevel: simulated[nodeId] || 0,
    cascadedNodeIds: affectedNodeIds,
    refundedDust: totalRefundDust,
    remainingDust: metaProfile.currencies.astralDust,
  };
}

export function resetAllAstrolabe(metaProfile, data = null) {
  const spent = computeTotalAstrolabeSpentDust(metaProfile.astrolabe.activeLevels, data);
  metaProfile.astrolabe.activeLevels = {};
  metaProfile.currencies.astralDust += spent;
  return {
    ok: true,
    refundedDust: spent,
    remainingDust: metaProfile.currencies.astralDust,
  };
}

/**
 * Reconciles `astralDust` against `lifetimeAstralDust` ledger identity (Doc 17 §5.3 & §7.3).
 */
export function reconcileAstrolabeLedger(metaProfile, data = null) {
  const defs = getAstrolabeNodeDefs(data);
  const defMap = new Map(defs.map((d) => [d.nodeId, d]));
  const active = metaProfile.astrolabe.activeLevels || {};

  let needsAstrolabeReset = false;
  for (const [nId, lv] of Object.entries(active)) {
    const def = defMap.get(nId);
    if (!def || lv < 0 || lv > def.maxLevel) {
      needsAstrolabeReset = true;
      break;
    }
    const prereq = checkAstrolabeRingPrerequisite(def, active, defs);
    if (lv > 0 && !prereq.met) {
      needsAstrolabeReset = true;
      break;
    }
  }

  let refundedByReset = 0;
  if (needsAstrolabeReset) {
    refundedByReset = computeTotalAstrolabeSpentDust(active, data);
    metaProfile.astrolabe.activeLevels = {};
  }

  const heroSpent = Object.values(metaProfile.heroPurchaseLedger || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const cosmeticSpent = Object.values(metaProfile.cosmeticDustSpendLedger || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const retainedAstrolabeCost = computeTotalAstrolabeSpentDust(metaProfile.astrolabe.activeLevels, data);

  const lifetime = Math.max(
    Number(metaProfile.currencies.lifetimeAstralDust) || 0,
    heroSpent + cosmeticSpent + retainedAstrolabeCost,
  );
  metaProfile.currencies.lifetimeAstralDust = lifetime;
  metaProfile.currencies.astralDust = Math.max(0, lifetime - heroSpent - cosmeticSpent - retainedAstrolabeCost);

  metaProfile.currencies.totalAchievementPts = Math.max(0, Number(metaProfile.currencies.totalAchievementPts) || 0);
  metaProfile.currencies.spendableAchievementPts = clamp(
    Number(metaProfile.currencies.spendableAchievementPts) || 0,
    0,
    metaProfile.currencies.totalAchievementPts,
  );

  return {
    wasReset: needsAstrolabeReset,
    refundedByReset,
    astralDust: metaProfile.currencies.astralDust,
  };
}

/**
 * Freezes an immutable `RunMetaSnapshot` at run start so mid-run astrolabe changes stay 100% isolated (Doc 16 §7.1–7.2).
 */
export function buildRunMetaSnapshot(metaProfile, data = null, overrideDisabled = null) {
  const astrolabeDisabled =
    typeof overrideDisabled === 'boolean'
      ? overrideDisabled
      : Boolean(metaProfile?.astrolabe?.disableInNextRun);

  const rules = {
    startingGoldBonus: 0,
    stashBonusCols: 0,
    interwaveHealBonusPct: 0,
    extraLives: 0,
    draftRerollsPerRun: 0,
    astrolabeDisabled,
  };
  const injectedModifiers = [];

  if (!astrolabeDisabled) {
    const defs = getAstrolabeNodeDefs(data);
    const active = metaProfile?.astrolabe?.activeLevels || {};

    for (const def of defs) {
      const lv = clamp(Math.floor(Number(active[def.nodeId]) || 0), 0, def.maxLevel);
      if (lv <= 0) continue;

      for (const pm of def.perLevelModifiers || []) {
        injectedModifiers.push({
          stat: pm.stat,
          op: pm.op || 'flat',
          value: Math.round(pm.value * lv * 100000) / 100000,
          scope: 'global',
          sourceId: `meta:${def.nodeId}`,
        });
      }

      if (def.perLevelRules) {
        for (const [rKey, rDelta] of Object.entries(def.perLevelRules)) {
          if (typeof rules[rKey] === 'number') {
            rules[rKey] = Math.round((rules[rKey] + Number(rDelta) * lv) * 100000) / 100000;
          }
        }
      }
    }
  }

  return {
    astrolabeDisabled,
    injectedModifiers,
    rules,
    unlockedRelicPoolIds: Array.from(metaProfile?.unlocks?.unlockedPoolItemIds || []),
  };
}

// ==================== Dual-Track Hero Unlock & Cosmetics (Doc 16 §4–5) ====================

export function unlockHeroWithStardust(metaProfile, heroId, data = null) {
  if (!heroId) return { ok: false, reason: 'invalid_hero_id' };
  if (metaProfile.unlocks.unlockedHeroIds.includes(heroId)) {
    return { ok: false, reason: 'already_unlocked', reasonText: '该代行者已解锁' };
  }

  const hDef = resolveHeroDef(heroId, data);
  const buyoutCost = Math.max(
    0,
    Number(hDef?.buyoutDust ?? hDef?.unlockDust ?? FALLBACK_HERO_BUYOUT_COSTS[heroId]) || 200,
  );

  if (metaProfile.currencies.astralDust < buyoutCost) {
    return {
      ok: false,
      reason: 'insufficient_dust',
      reasonText: `秘仪星尘不足（还差 ${buyoutCost - metaProfile.currencies.astralDust} 星尘）`,
    };
  }

  metaProfile.currencies.astralDust -= buyoutCost;
  metaProfile.unlocks.unlockedHeroIds.push(heroId);
  metaProfile.heroPurchaseLedger[heroId] = (metaProfile.heroPurchaseLedger[heroId] || 0) + buyoutCost;

  return {
    ok: true,
    heroId,
    spentDust: buyoutCost,
    remainingDust: metaProfile.currencies.astralDust,
  };
}

export function redeemCosmeticItem(metaProfile, cosmeticId, data = null, preferDust = false) {
  const cDef = (data?.cosmetics || []).find((c) => c.id === cosmeticId);
  if (!cDef) {
    return { ok: false, reason: 'cosmetic_not_found', reasonText: '找不到该秘藏馆外观' };
  }
  if (metaProfile.unlocks.ownedCosmeticIds.includes(cosmeticId)) {
    return { ok: false, reason: 'already_owned', reasonText: '已拥有该外观' };
  }

  const ptsCost = Number(cDef.costPts ?? cDef.achievementPtsCost ?? cDef.pricePts) || 0;
  const dustCost = Number(cDef.costDust ?? cDef.dustCost ?? cDef.priceDust) || 0;

  if (preferDust && dustCost > 0) {
    if (metaProfile.currencies.astralDust < dustCost) {
      return { ok: false, reason: 'insufficient_dust', reasonText: '秘仪星尘不足' };
    }
    metaProfile.currencies.astralDust -= dustCost;
    metaProfile.cosmeticDustSpendLedger[cosmeticId] = dustCost;
    metaProfile.unlocks.ownedCosmeticIds.push(cosmeticId);
    return { ok: true, cosmeticId, currency: 'astralDust', cost: dustCost };
  }

  if (ptsCost > 0) {
    if (metaProfile.currencies.spendableAchievementPts < ptsCost) {
      if (dustCost > 0 && metaProfile.currencies.astralDust >= dustCost) {
        metaProfile.currencies.astralDust -= dustCost;
        metaProfile.cosmeticDustSpendLedger[cosmeticId] = dustCost;
        metaProfile.unlocks.ownedCosmeticIds.push(cosmeticId);
        return { ok: true, cosmeticId, currency: 'astralDust', cost: dustCost };
      }
      return { ok: false, reason: 'insufficient_achievement_pts', reasonText: '可用秘匣印记不足' };
    }
    // Deducts ONLY `spendableAchievementPts`; `totalAchievementPts` NEVER decreases! (Doc 16 §1.2)
    metaProfile.currencies.spendableAchievementPts -= ptsCost;
    metaProfile.unlocks.ownedCosmeticIds.push(cosmeticId);
    return { ok: true, cosmeticId, currency: 'achievementPts', cost: ptsCost };
  }

  if (dustCost > 0) {
    if (metaProfile.currencies.astralDust < dustCost) {
      return { ok: false, reason: 'insufficient_dust', reasonText: '秘仪星尘不足' };
    }
    metaProfile.currencies.astralDust -= dustCost;
    metaProfile.cosmeticDustSpendLedger[cosmeticId] = dustCost;
    metaProfile.unlocks.ownedCosmeticIds.push(cosmeticId);
    return { ok: true, cosmeticId, currency: 'astralDust', cost: dustCost };
  }

  return { ok: false, reason: 'achievement_only_cosmetic', reasonText: '该限定外观需通过对应成就直接解锁' };
}

export function equipCosmeticItem(metaProfile, slot, cosmeticId, data = null) {
  const validSlots = ['heroSkin', 'slotFrame', 'gridTheme', 'portalVfx', 'petBase'];
  if (!validSlots.includes(slot)) {
    return { ok: false, reason: 'invalid_cosmetic_slot' };
  }

  if (!cosmeticId || cosmeticId === 'default') {
    metaProfile.unlocks.equippedCosmetics[slot] = 'default';
    return { ok: true, slot, equipped: 'default' };
  }

  const cDef = (data?.cosmetics || []).find(
    (c) => c.id === cosmeticId || c.themeKey === cosmeticId || (c.slot === slot && c.themeId === cosmeticId),
  );
  const owned =
    metaProfile.unlocks.ownedCosmeticIds.includes(cosmeticId) ||
    (cDef && metaProfile.unlocks.ownedCosmeticIds.includes(cDef.id));
  if (!owned) {
    return { ok: false, reason: 'cosmetic_not_owned', reasonText: '尚未拥有该外观' };
  }

  const themeVal = cDef?.themeKey || cDef?.themeId || cosmeticId;
  metaProfile.unlocks.equippedCosmetics[slot] = themeVal;
  return { ok: true, slot, equipped: themeVal };
}

// ==================== 5-Part Stardust Settlement Formula & Anti-Farm Locks (Doc 16 §2) ====================

export function computeStardustSettlement(runState, outcome, metaProfile) {
  const header = runState.runHeader || {};
  const telemetry = runState.runTelemetry || {};
  const clearedWaves = Math.max(0, Math.floor(Number(header.clearedWaves) || 0));
  const difficultyId = Math.max(1, Math.floor(Number(header.difficultyId) || 1));
  const modeId = header.modeId || 'standard_15';
  const totalValidKills = Math.max(0, Math.floor(Number(telemetry.totalValidKills) || 0));
  const eliteKills = Math.max(0, Math.floor(Number(telemetry.eliteKills) || 0));
  const specialKills = Math.max(0, Math.floor(Number(telemetry.specialMonsterKills) || 0));
  const bossKills = Math.max(0, Math.floor(Number(telemetry.bossKills) || 0));

  // Anti-farm rule 1: Sandbox / debug-cheated run earns 0 dust (Doc 16 §5.2)
  if (header.isSandboxOrCheated) {
    return {
      waveScore: 0,
      bossScore: 0,
      eliteSpecialScore: 0,
      normalKillScore: 0,
      combatScore: 0,
      clearBonus: 0,
      rawTotal: 0,
      diffMult: 1,
      firstClearBonus: 0,
      newFirstClearFlags: [],
      finalDust: 0,
      antiFarmLocked: false,
      isSandbox: true,
    };
  }

  // Anti-farm rule 2: Wave 1 not cleared AND validKills < 15 -> strictly 0 dust! (Doc 16 §2.2)
  if (clearedWaves === 0 && totalValidKills < 15) {
    return {
      waveScore: 0,
      bossScore: 0,
      eliteSpecialScore: 0,
      normalKillScore: 0,
      combatScore: 0,
      clearBonus: 0,
      rawTotal: 0,
      diffMult: 1 + 0.20 * (difficultyId - 1),
      firstClearBonus: 0,
      newFirstClearFlags: [],
      finalDust: 0,
      antiFarmLocked: true,
      isSandbox: false,
    };
  }

  // Part 1: Wave Progression Score (`1..5`: +6, `6..10`: +10, `11..15`: +14)
  let waveScore = 0;
  for (let w = 1; w <= clearedWaves; w++) {
    if (w <= 5) waveScore += 6;
    else if (w <= 10) waveScore += 10;
    else waveScore += 14;
  }

  // Part 2: Combat Performance Score (completely decoupled from `t` and remaining gold!)
  const bossScore = bossKills * 20;
  const eliteSpecialScore = Math.min(40, (eliteKills + specialKills) * 2);
  const normalKillScore = Math.min(30, Math.floor(totalValidKills / 40));
  const combatScore = bossScore + eliteSpecialScore + normalKillScore;

  // Part 3: Final Clear Bonus (`m2_10`: +25, `standard_15`: +45, defeat/abandoned: 0)
  const clearBonus = outcome === 'victory' ? (modeId === 'm2_10' ? 25 : 45) : 0;

  // Part 4: Opening Difficulty Multiplier (`1 + 0.20 * (d - 1)`)
  const diffMult = Math.round((1 + 0.20 * (difficultyId - 1)) * 100) / 100;
  const rawTotal = waveScore + combatScore + clearBonus;

  // Part 5: One-time First-Clear Bonuses (skipped on custom-seeded runs per Doc 17 §9)
  let firstClearBonus = 0;
  const newFirstClearFlags = [];
  const existingFlags = new Set(metaProfile?.firstClearFlags || []);

  if (outcome === 'victory' && !header.isCustomSeededRun) {
    if (modeId === 'm2_10') {
      const diffFlag = `mode10:diff:${difficultyId}`;
      if (!existingFlags.has(diffFlag)) {
        firstClearBonus += 60;
        newFirstClearFlags.push(diffFlag);
      }
    } else {
      const diffFlag = `mode15:diff:${difficultyId}`;
      if (!existingFlags.has(diffFlag)) {
        firstClearBonus += 80 + 20 * difficultyId;
        newFirstClearFlags.push(diffFlag);
      }
      const heroFlag = `mode15:hero:${runState.lineup.primaryHeroId}`;
      if (!existingFlags.has(heroFlag)) {
        firstClearBonus += 80;
        newFirstClearFlags.push(heroFlag);
      }
    }
  }

  const finalDust = Math.round(rawTotal * diffMult) + firstClearBonus;

  return {
    waveScore,
    bossScore,
    eliteSpecialScore,
    normalKillScore,
    combatScore,
    clearBonus,
    rawTotal,
    diffMult,
    firstClearBonus,
    newFirstClearFlags,
    finalDust,
    antiFarmLocked: false,
    isSandbox: false,
  };
}

// ==================== Achievements, Unlocks & 5-Book Codex ====================

const BUILTIN_ACHIEVEMENT_META = Object.freeze({
  ach_first_portal: { name: '初越星门', pts: 5, bonusDust: 30 },
  ach_clear_m2: { name: '十关试印', pts: 10, bonusDust: 40 },
  ach_clear_d1: { name: '秘匣生还者', pts: 10, bonusDust: 0, unlockSoulLink: 2 },
  ach_clear_d3: { name: '星界破局者', pts: 20, bonusDust: 0, unlockHeroId: 'hero_sera' },
  ach_clear_d5: { name: '灾变主宰', pts: 30, bonusDust: 0, unlockCosmeticId: 'slotFrame:abyss_gold_foil' },
  ach_clutch_portal: { name: '死神慢了一步', pts: 15, bonusDust: 50 },
  ach_special_hunter: { name: '秘宝猎人', pts: 15, bonusDust: 0 },
  ach_melee_master: { name: '剑刃登峰', pts: 10, bonusDust: 0, unlockHeroId: 'hero_cang' },
  ach_full_backpack: { name: '寸土必争', pts: 15, bonusDust: 0, unlockCosmeticId: 'gridTheme:bronze_blueprint' },
  ach_six_slots: { name: '六轨齐鸣', pts: 10, bonusDust: 40 },
  ach_temp_slots_3: { name: '超载并轨', pts: 10, bonusDust: 0 },
  ach_minimalist_deck: { name: '孤高极简', pts: 20, bonusDust: 0, unlockItemId: 'astral:item.relic_lone_burin', unlockRelicMatch: 'relic_lone_burin' },
  ach_heavy_library: { name: '万卷秘典', pts: 15, bonusDust: 0 },
  ach_recursion_max: { name: '无限回响', pts: 15, bonusDust: 0, unlockHeroId: 'hero_io' },
  ach_craft_first: { name: '秘匣匠心', pts: 5, bonusDust: 20 },
  ach_aegis_t4: { name: '日冕降临', pts: 15, bonusDust: 40 },
  ach_summon_t4: { name: '万灵合围', pts: 15, bonusDust: 40 },
  ach_dual_school_t4: { name: '双星交辉', pts: 25, bonusDust: 0, unlockCosmeticId: 'portalVfx:twin_spiral' },
  ach_summon_army_15: { name: '构装洪流', pts: 15, bonusDust: 0, unlockHeroId: 'hero_lyn' },
  ach_gem_lv5: { name: '完美结晶', pts: 20, bonusDust: 60 },
  ach_gem_high_recipe: { name: '晶石大炼金', pts: 20, bonusDust: 0, unlockItemId: 'astral:item.relic_prism_resonator', unlockRelicMatch: 'relic_prism_resonator' },
  ach_win_astra: { name: '星轨终章', pts: 15, bonusDust: 0, unlockItemId: 'astral:item.relic_astra_metronome', unlockRelicMatch: 'relic_astra_metronome' },
  ach_win_vick: { name: '炼金终章', pts: 15, bonusDust: 0, unlockItemId: 'astral:item.relic_vick_alembic', unlockRelicMatch: 'relic_vick_alembic' },
  ach_win_baal: { name: '战匠终章', pts: 15, bonusDust: 0, unlockItemId: 'astral:item.relic_baal_furnace', unlockRelicMatch: 'relic_baal_furnace' },
  ach_lone_soul: { name: '孤魂试炼', pts: 20, bonusDust: 0 },
  ach_book_burner: { name: '焚书炼金', pts: 10, bonusDust: 0, unlockHeroId: 'hero_heka' },
  ach_skip_master: { name: '克制之美', pts: 15, bonusDust: 0 },
  ach_purist_d3: { name: '纯粹秘仪师', pts: 30, bonusDust: 0, unlockCosmeticId: 'slotFrame:primal_silver' },
});

function resolveAchievementDef(achId, data) {
  const fromData = (data?.achievements || []).find((a) => a.id === achId || a.achievementId === achId);
  const fb = BUILTIN_ACHIEVEMENT_META[achId] || { name: achId, pts: 10, bonusDust: 0 };
  if (!fromData) {
    return {
      id: achId,
      ...fb,
      unlockPoolItemId: fb.unlockItemId || null,
    };
  }
  return {
    id: achId,
    name: fromData.name || fb.name,
    pts: Number(fromData.pts ?? fromData.points ?? fb.pts) || 10,
    bonusDust: Number(fromData.rewardDust ?? fromData.bonusDust ?? fromData.dustReward ?? fb.bonusDust) || 0,
    unlockHeroId: fromData.unlockHeroId || fb.unlockHeroId || null,
    unlockCosmeticId: fromData.unlockCosmeticId || fb.unlockCosmeticId || null,
    unlockPoolItemId:
      fromData.unlockItemId ||
      fromData.unlockPoolItemId ||
      fromData.unlockRelicId ||
      fb.unlockItemId ||
      null,
    unlockRelicMatch: fb.unlockRelicMatch || null,
    unlockSoulLink: Number(fromData.unlockSoulLink ?? fb.unlockSoulLink) || 0,
  };
}

function grantSingleAchievement(metaProfile, achId, isoNow, data) {
  if (!achId || metaProfile.achievements[achId]) return null;
  const def = resolveAchievementDef(achId, data);

  metaProfile.achievements[achId] = {
    unlockedAtIso: isoNow,
    rewardClaimed: true,
  };
  metaProfile.currencies.totalAchievementPts += def.pts;
  metaProfile.currencies.spendableAchievementPts += def.pts;

  if (def.bonusDust > 0) {
    metaProfile.currencies.astralDust += def.bonusDust;
    metaProfile.currencies.lifetimeAstralDust += def.bonusDust;
  }

  let unlockedHero = null;
  if (def.unlockHeroId && resolveHeroDef(def.unlockHeroId, data) && !metaProfile.unlocks.unlockedHeroIds.includes(def.unlockHeroId)) {
    metaProfile.unlocks.unlockedHeroIds.push(def.unlockHeroId);
    unlockedHero = def.unlockHeroId;
  }

  let unlockedCosmetic = null;
  if (def.unlockCosmeticId && !metaProfile.unlocks.ownedCosmeticIds.includes(def.unlockCosmeticId)) {
    metaProfile.unlocks.ownedCosmeticIds.push(def.unlockCosmeticId);
    unlockedCosmetic = def.unlockCosmeticId;
  }

  let unlockedPoolItem = null;
  let poolId = def.unlockPoolItemId;
  if (!poolId && def.unlockRelicMatch && Array.isArray(data?.items)) {
    const matched = data.items.find(
      (it) => it.category === ITEM_CATEGORIES.RELIC && String(it.id).includes(def.unlockRelicMatch),
    );
    if (matched) poolId = matched.id;
  }
  if (poolId && !metaProfile.unlocks.unlockedPoolItemIds.includes(poolId)) {
    metaProfile.unlocks.unlockedPoolItemIds.push(poolId);
    unlockedPoolItem = poolId;
  }

  if (def.unlockSoulLink > (metaProfile.unlocks.soulLinkSlotsUnlocked || 0)) {
    metaProfile.unlocks.soulLinkSlotsUnlocked = def.unlockSoulLink;
  }

  return {
    achievementId: achId,
    name: def.name,
    pts: def.pts,
    bonusDust: def.bonusDust,
    unlockedHero,
    unlockedCosmetic,
    unlockedPoolItem,
  };
}

/**
 * Evaluates peak/action instant achievements mid-run (preserved even if run later loses! Doc 16 §5.2).
 */
export function evaluateMidRunInstantChecks(runState, metaProfile, isoNow, data = null) {
  if (!runState || !metaProfile || runState.runHeader.isSandboxOrCheated) {
    return { newAchievements: [], newHeroes: [] };
  }

  const candidateAchIds = [];
  const candidateHeroIds = [];
  const peaks = runState.runTelemetry.peaks || {};

  if ((runState.runHeader.clearedWaves || 0) >= 1) {
    candidateAchIds.push('ach_first_portal');
  }
  if (peaks.enteredPortalAt1Hp) {
    candidateAchIds.push('ach_clutch_portal');
  }

  const totalBpCells = (runState.inventoryState.backpackCols || 8) * (runState.inventoryState.backpackRows || 6);
  if ((runState.inventoryState.unlockedCells?.length || 0) >= totalBpCells) {
    candidateAchIds.push('ach_full_backpack');
  }

  if ((peaks.maxPermanentSlotsDeployed || 0) >= 6 && (runState.runHeader.clearedWaves || 0) >= 1) {
    candidateAchIds.push('ach_six_slots');
  }
  if ((peaks.maxPermanentSlotsDeployed || 0) >= 5 && (runState.runHeader.clearedWaves || 0) >= 1) {
    candidateHeroIds.push('hero_nox');
  }
  if ((peaks.maxConcurrentTempSlots || 0) >= 3) {
    candidateAchIds.push('ach_temp_slots_3');
  }
  if ((peaks.maxRecursionDepthReached || 0) >= GAME_CONFIG.MAX_RECURSION_DEPTH) {
    candidateAchIds.push('ach_recursion_max');
  }
  if ((peaks.totalMulticastEchoes || 0) >= 60) {
    candidateHeroIds.push('hero_io');
  }
  if ((peaks.maxShieldReached || 0) >= 120) {
    candidateHeroIds.push('hero_valen');
  }
  if ((peaks.maxActiveSummons || 0) >= 8) {
    candidateHeroIds.push('hero_lyn');
  }
  if ((peaks.maxActiveSummons || 0) >= 15) {
    candidateAchIds.push('ach_summon_army_15');
  }
  if ((peaks.maxGoldHeld || 0) >= 300 || (runState.economyState.currentGold || 0) >= 300) {
    candidateHeroIds.push('hero_mammon');
  }
  if ((runState.economyState.removedSkillCount || 0) >= 4) {
    candidateAchIds.push('ach_book_burner');
    candidateHeroIds.push('hero_heka');
  }
  const hasCraftedItem = (runState.inventoryState.items || []).some((it) => {
    const d = resolveItemDef(it.defId, data);
    return Boolean(d?.craftOnly || d?.craftedOnly || d?.tags?.includes('crafted'));
  });
  if (hasCraftedItem || (runState.runTelemetry.craftsCompleted || 0) >= 1) {
    candidateAchIds.push('ach_craft_first');
  }

  // Skill Bonds T4 checks
  const bonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
  if (bonds.aegis.level >= 4) candidateAchIds.push('ach_aegis_t4');
  if (bonds.summon.level >= 4) candidateAchIds.push('ach_summon_t4');
  const t4Count = Object.values(bonds.schools).filter((s) => s.level >= 4).length;
  if (t4Count >= 2) candidateAchIds.push('ach_dual_school_t4');

  // Gem Lv5 & high-tier gem synergy checks + Codex gem synergy reveal
  const hasLv5Gem = (runState.inventoryState.items || []).some(
    (it) => it.category === ITEM_CATEGORIES.GEM && gemLevelFromExp(it.totalExp || 1) >= 5,
  );
  if (hasLv5Gem) candidateAchIds.push('ach_gem_lv5');

  const gemSyn = resolveActiveGemSynergies(runState.inventoryState.items, data, runState.runHeader.modeId);
  for (const synId of gemSyn.activeIds) {
    if (!metaProfile.codexSeen.gemSynergiesActivated.includes(synId)) {
      metaProfile.codexSeen.gemSynergiesActivated.push(synId);
    }
    const num = Number(String(synId).replace(/\D/g, '')) || 0;
    if (num >= 14) {
      candidateAchIds.push('ach_gem_high_recipe');
    }
  }

  const newAchievements = [];
  const newHeroes = [];

  for (const achId of candidateAchIds) {
    const granted = grantSingleAchievement(metaProfile, achId, isoNow, data);
    if (granted) {
      newAchievements.push(granted);
      if (granted.unlockedHero) newHeroes.push(granted.unlockedHero);
    }
  }

  for (const hId of candidateHeroIds) {
    if (resolveHeroDef(hId, data) && !metaProfile.unlocks.unlockedHeroIds.includes(hId)) {
      metaProfile.unlocks.unlockedHeroIds.push(hId);
      newHeroes.push(hId);
    }
  }

  return { newAchievements, newHeroes };
}

/**
 * Builds the `MetaSettlementReceipt` for terminal Victory / Defeat / Abandon / Epoch-Force-Settle (Doc 17 §3.3).
 */
export function buildMetaSettlementReceipt(runState, outcome, metaProfile, data = null) {
  const dust = computeStardustSettlement(runState, outcome, metaProfile);
  const header = runState.runHeader;
  const telemetry = runState.runTelemetry;
  const clearedWaves = header.clearedWaves || 0;
  const diff = header.difficultyId || 1;

  const unlockedHeroIds = [];
  const unlockedAchievementIds = [];
  let unlockNextDifficulty = null;
  let unlockSoulLinkSlotsTo = null;

  if (!header.isSandboxOrCheated) {
    const simulatedTotalRuns =
      (metaProfile.careerStats?.totalRuns || 0) + (dust.antiFarmLocked ? 0 : 1);
    const simulatedBossKills =
      (metaProfile.careerStats?.totalBossKills || 0) + (telemetry.bossKills || 0);
    const simulatedTotalKills =
      (metaProfile.careerStats?.totalKills || 0) + (telemetry.totalValidKills || 0);
    const simulatedSpecialKills =
      (metaProfile.careerStats?.totalSpecialMonsterKills || 0) + (telemetry.specialMonsterKills || 0);

    // Progressive Soul-Link Unlocks (Doc 16 §4.1: Slot 1 on wave 5 cleared or 2 runs; Slot 2 on victory or 2 bosses)
    const curSoulSlots = metaProfile.unlocks.soulLinkSlotsUnlocked || 0;
    if (curSoulSlots < 1 && (clearedWaves >= 5 || simulatedTotalRuns >= 2)) {
      unlockSoulLinkSlotsTo = 1;
    }
    if ((unlockSoulLinkSlotsTo || curSoulSlots) < 2 && (outcome === 'victory' || simulatedBossKills >= 2)) {
      unlockSoulLinkSlotsTo = 2;
    }

    // Progressive Difficulty Chain 1 -> 5 (Doc 16 §4.3)
    if (outcome === 'victory' && diff >= (metaProfile.unlocks.maxDifficultyUnlocked || 1) && diff < 5) {
      unlockNextDifficulty = diff + 1;
    }

    if (simulatedSpecialKills >= 10) unlockedAchievementIds.push('ach_special_hunter');
    if (simulatedTotalKills >= 1500) unlockedHeroIds.push('hero_morrow');

    if (outcome === 'victory' && !header.isCustomSeededRun) {
      if (header.modeId === 'm2_10') unlockedAchievementIds.push('ach_clear_m2');
      if (diff >= 1) unlockedAchievementIds.push('ach_clear_d1');
      if (diff >= 3) {
        unlockedAchievementIds.push('ach_clear_d3');
        unlockedHeroIds.push('hero_sera');
      }
      if (diff >= 5) unlockedAchievementIds.push('ach_clear_d5');

      const bonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
      if (bonds.nonDerivedOwnedCount <= 3) unlockedAchievementIds.push('ach_minimalist_deck');
      if (bonds.nonDerivedOwnedCount >= 18) unlockedAchievementIds.push('ach_heavy_library');

      const primary = runState.lineup.primaryHeroId;
      if (primary === 'hero_astra') unlockedAchievementIds.push('ach_win_astra');
      if (primary === 'hero_vick') unlockedAchievementIds.push('ach_win_vick');
      if (primary === 'hero_baal') unlockedAchievementIds.push('ach_win_baal');

      if (
        (metaProfile.unlocks.soulLinkSlotsUnlocked || 0) >= 1 &&
        (!runState.lineup.soulLinkHeroIds || runState.lineup.soulLinkHeroIds.length === 0) &&
        diff >= 2
      ) {
        unlockedAchievementIds.push('ach_lone_soul');
      }

      if ((runState.economyState.draftSkippedCount || 0) >= 6) {
        unlockedAchievementIds.push('ach_skip_master');
      }

      if (runState.metaSnapshot?.astrolabeDisabled && diff >= 3) {
        unlockedAchievementIds.push('ach_purist_d3');
      }

      // Melee weapon clear unlocks 玄铁剑圣·苍 (`hero_cang`, Doc 16 §4.2)
      const usedMeleeWeapon = (runState.inventoryState.items || []).some((it) => {
        if (it.location !== 'backpack') return false;
        const d = resolveItemDef(it.defId, data);
        return (it.category || d?.category) === ITEM_CATEGORIES.WEAPON &&
          (d?.weapon?.kind === 'melee' || d?.tags?.includes('melee'));
      });
      if (usedMeleeWeapon) {
        unlockedAchievementIds.push('ach_melee_master');
        unlockedHeroIds.push('hero_cang');
      }
    }
  }

  return {
    runId: header.runId,
    outcome,
    modeId: header.modeId,
    difficultyId: diff,
    primaryHeroId: runState.lineup.primaryHeroId,
    soulLinkHeroIds: [...(runState.lineup.soulLinkHeroIds || [])],
    clearedWaves,
    astralDustEarned: dust.finalDust,
    dustBreakdown: dust,
    newFirstClearFlags: dust.newFirstClearFlags,
    unlockedHeroIds: Array.from(new Set(unlockedHeroIds)),
    unlockedAchievementIds: Array.from(new Set(unlockedAchievementIds)),
    unlockNextDifficulty,
    unlockSoulLinkSlotsTo,
  };
}

/**
 * Idempotently applies a `MetaSettlementReceipt` to `metaProfile` (guarded by `settledRunIds` ring buffer of 128!).
 */
export function applyMetaSettlementReceipt(metaProfile, receipt, runState = null, isoNow = new Date().toISOString(), data = null) {
  if (!receipt || !receipt.runId) {
    return { applied: false, alreadySettled: false, newUnlocks: null };
  }

  if (metaProfile.settledRunIds.includes(receipt.runId)) {
    return { applied: false, alreadySettled: true, newUnlocks: null };
  }

  const newUnlocks = {
    heroes: [],
    difficulty: null,
    soulLinkSlots: null,
    poolItems: [],
    achievements: [],
    cosmetics: [],
  };

  // 1. Add Stardust
  const dust = Math.max(0, Math.floor(Number(receipt.astralDustEarned) || 0));
  if (dust > 0) {
    metaProfile.currencies.astralDust += dust;
    metaProfile.currencies.lifetimeAstralDust += dust;
  }

  // 2. First-clear flags
  for (const flag of receipt.newFirstClearFlags || []) {
    if (!metaProfile.firstClearFlags.includes(flag)) {
      metaProfile.firstClearFlags.push(flag);
    }
  }

  // 3. Difficulty & Soul-Link slots
  if (
    typeof receipt.unlockNextDifficulty === 'number' &&
    receipt.unlockNextDifficulty > (metaProfile.unlocks.maxDifficultyUnlocked || 1)
  ) {
    metaProfile.unlocks.maxDifficultyUnlocked = receipt.unlockNextDifficulty;
    newUnlocks.difficulty = receipt.unlockNextDifficulty;
  }

  if (
    typeof receipt.unlockSoulLinkSlotsTo === 'number' &&
    receipt.unlockSoulLinkSlotsTo > (metaProfile.unlocks.soulLinkSlotsUnlocked || 0)
  ) {
    metaProfile.unlocks.soulLinkSlotsUnlocked = receipt.unlockSoulLinkSlotsTo;
    newUnlocks.soulLinkSlots = receipt.unlockSoulLinkSlotsTo;
  }

  // 4. Achievements & their cascading rewards
  for (const achId of receipt.unlockedAchievementIds || []) {
    const granted = grantSingleAchievement(metaProfile, achId, isoNow, data);
    if (granted) {
      newUnlocks.achievements.push(granted);
      if (granted.unlockedHero && !newUnlocks.heroes.includes(granted.unlockedHero)) {
        newUnlocks.heroes.push(granted.unlockedHero);
      }
      if (granted.unlockedPoolItem && !newUnlocks.poolItems.includes(granted.unlockedPoolItem)) {
        newUnlocks.poolItems.push(granted.unlockedPoolItem);
      }
      if (granted.unlockedCosmetic && !newUnlocks.cosmetics.includes(granted.unlockedCosmetic)) {
        newUnlocks.cosmetics.push(granted.unlockedCosmetic);
      }
    }
  }

  // 5. Direct condition hero unlocks
  for (const hId of receipt.unlockedHeroIds || []) {
    if (resolveHeroDef(hId, data) && !metaProfile.unlocks.unlockedHeroIds.includes(hId)) {
      metaProfile.unlocks.unlockedHeroIds.push(hId);
      if (!newUnlocks.heroes.includes(hId)) newUnlocks.heroes.push(hId);
    }
  }

  // 6. Career stats & 5-Book Codex updates
  if (runState && !runState.runHeader?.isSandboxOrCheated) {
    const antiFarm = receipt.dustBreakdown?.antiFarmLocked;
    if (!antiFarm) {
      metaProfile.careerStats.totalRuns = (metaProfile.careerStats.totalRuns || 0) + 1;
    }
    if (receipt.outcome === 'victory') {
      metaProfile.careerStats.totalClears = (metaProfile.careerStats.totalClears || 0) + 1;
      metaProfile.careerStats.highestDifficultyCleared = Math.max(
        metaProfile.careerStats.highestDifficultyCleared || 0,
        receipt.difficultyId || 1,
      );
      const hKey = receipt.primaryHeroId;
      if (hKey) {
        if (!metaProfile.codexSeen.heroes) metaProfile.codexSeen.heroes = {};
        const prevBest = metaProfile.codexSeen.heroes[hKey]?.highestClearDifficulty || 0;
        metaProfile.codexSeen.heroes[hKey] = {
          highestClearDifficulty: Math.max(prevBest, receipt.difficultyId || 1),
          clears: (metaProfile.codexSeen.heroes[hKey]?.clears || 0) + 1,
        };
      }
    }
    metaProfile.careerStats.totalKills =
      (metaProfile.careerStats.totalKills || 0) + (runState.runTelemetry?.totalValidKills || 0);
    metaProfile.careerStats.totalBossKills =
      (metaProfile.careerStats.totalBossKills || 0) + (runState.runTelemetry?.bossKills || 0);
    metaProfile.careerStats.totalSpecialMonsterKills =
      (metaProfile.careerStats.totalSpecialMonsterKills || 0) + (runState.runTelemetry?.specialMonsterKills || 0);

    recordCodexFromRunSnapshot(metaProfile, runState, receipt.outcome === 'victory', data);
  }

  // 7. Record `runId` in `settledRunIds` ring buffer (cap 128)
  metaProfile.settledRunIds.push(receipt.runId);
  if (metaProfile.settledRunIds.length > GAME_CONFIG.SETTLED_RUN_IDS_CAP) {
    metaProfile.settledRunIds.splice(0, metaProfile.settledRunIds.length - GAME_CONFIG.SETTLED_RUN_IDS_CAP);
  }

  return { applied: true, alreadySettled: false, newUnlocks };
}

export function recordCodexFromRunSnapshot(metaProfile, runState, isVictory = false, data = null) {
  if (!metaProfile?.codexSeen || !runState) return;
  const codex = metaProfile.codexSeen;

  // Items
  const seenDefInRun = new Set();
  for (const it of runState.inventoryState?.items || []) {
    if (!codex.items[it.defId]) codex.items[it.defId] = { pickedCount: 0, clearedCount: 0 };
    if (!seenDefInRun.has(it.defId)) {
      seenDefInRun.add(it.defId);
      codex.items[it.defId].pickedCount += 1;
      if (isVictory) codex.items[it.defId].clearedCount += 1;
    }
  }

  // Skills & cast counts
  const skillBd = runState.runTelemetry?.combatBreakdown?.skills || {};
  const ownedDefInRun = new Set();
  for (const sk of runState.skillQueueState?.ownedSkills || []) {
    if (sk.isDerived) continue;
    if (!codex.skills[sk.defId]) codex.skills[sk.defId] = { pickedCount: 0, castCount: 0 };
    if (!ownedDefInRun.has(sk.defId)) {
      ownedDefInRun.add(sk.defId);
      codex.skills[sk.defId].pickedCount += 1;
    }
  }
  for (const [sId, info] of Object.entries(skillBd)) {
    if (!codex.skills[sId]) codex.skills[sId] = { pickedCount: 0, castCount: 0 };
    codex.skills[sId].castCount += Number(info.casts) || 0;
  }

  // Gem synergies
  const gemSyn = resolveActiveGemSynergies(runState.inventoryState?.items || [], data, runState.runHeader?.modeId);
  for (const synId of gemSyn.activeIds) {
    if (!codex.gemSynergiesActivated.includes(synId)) {
      codex.gemSynergiesActivated.push(synId);
    }
  }
}

export function buildRunBattleReportSummary(runState, receipt, lethalSource = null, settledAtIso = new Date().toISOString(), data = null) {
  const header = runState.runHeader || {};
  const primaryHero = resolveHeroDef(runState.lineup.primaryHeroId, data);
  const sockets = [0, 1, 2].map((idx) => {
    const g = (runState.inventoryState.items || []).find((it) => it.location === 'socket' && it.socketIndex === idx);
    if (!g) return null;
    const gDef = resolveItemDef(g.defId, data);
    return {
      socketIndex: idx,
      defId: g.defId,
      name: gDef?.name || g.defId,
      totalExp: g.totalExp || 1,
      level: gemLevelFromExp(g.totalExp || 1),
    };
  });

  const ownedSkillDefs = (runState.skillQueueState.ownedSkills || [])
    .filter((s) => !s.isDerived)
    .map((s) => {
      const d = resolveSkillDef(s.defId, data);
      return { uid: s.uid, defId: s.defId, name: d?.name || s.defId, school: d?.school, tier: d?.tier };
    });

  const heroName = primaryHero?.name || runState.lineup.primaryHeroId;
  const soulNames = (runState.lineup.soulLinkHeroIds || [])
    .map((id) => resolveHeroDef(id, data)?.name || id)
    .join(' + ');

  const shareSummaryText = [
    `【星界秘匣 · 纸艺工坊 ${GAME_CONFIG.APP_VERSION}】`,
    `结果：${receipt.outcome === 'victory' ? '通关胜利' : receipt.outcome === 'abandoned' ? '主动放弃' : '战败结算'}（已过 ${header.clearedWaves} / ${header.finalWave} 关 · 难度 ${header.difficultyId}）`,
    `阵容：${heroName}${soulNames ? ` [魂印: ${soulNames}]` : ''}${runState.metaSnapshot?.astrolabeDisabled ? ' [纯白板]' : ''}`,
    `三槽晶石：${sockets.map((s) => (s ? `${s.name}Lv.${s.level}` : '空')).join(' / ')}`,
    `核心牌库(${ownedSkillDefs.length}张)：${ownedSkillDefs.slice(0, 8).map((s) => s.name).join('、')}`,
    `种子码：${runState.rngState?.masterSeedText || runState.rng?.masterSeedText || 'AST-SEED'}`,
  ].join('\n');

  return {
    runId: header.runId,
    settledAtIso,
    outcome: receipt.outcome,
    modeId: header.modeId,
    finalWave: header.finalWave,
    clearedWaves: header.clearedWaves,
    difficultyId: header.difficultyId,
    elapsedCombatSec: Math.round(((header.elapsedCombatTicks || 0) / GAME_CONFIG.LOGIC_HZ) * 10) / 10,
    primaryHeroId: runState.lineup.primaryHeroId,
    soulLinkHeroIds: [...(runState.lineup.soulLinkHeroIds || [])],
    astrolabeDisabled: Boolean(runState.metaSnapshot?.astrolabeDisabled),
    masterSeedText: runState.rngState?.masterSeedText || runState.rng?.masterSeedText || '',
    astralDustEarned: receipt.astralDustEarned,
    dustBreakdown: receipt.dustBreakdown,
    lethalSource,
    backpackCols: runState.inventoryState.backpackCols,
    backpackRows: runState.inventoryState.backpackRows,
    unlockedCells: runState.inventoryState.unlockedCells,
    items: (runState.inventoryState.items || []).map((it) => ({ ...it })),
    gemSockets: sockets,
    ownedSkills: ownedSkillDefs,
    slots: (runState.skillQueueState.activeSlotStack || []).map((s) => ({
      slotId: s.slotId,
      slotKind: s.slotKind,
      badgeIndex: s.badgeIndex,
      shrineInscription: s.shrineInscription,
    })),
    telemetry: JSON.parse(JSON.stringify(runState.runTelemetry || {})),
    shareSummaryText,
  };
}

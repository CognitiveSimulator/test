/**
 * Interwave Workbench, 6-Step Portal Exit Pipeline, Slay-the-Spire Loot List,
 * Merchant 2D Bin-Packing Shop, 5-Tier Skill Book Shelf, Cached Removal Consumables,
 * Mystic Events & 2-Stage Next-Wave Validation (Docs 04, 07, 11, 12, 13, 14, 16, 17, 18)
 */

import {
  GAME_CONFIG,
  ITEM_CATEGORIES,
  SKILL_SCHOOLS,
  SKILL_BOOK_BASE_PRICES,
  DIFFICULTY_TABLE,
  EVENT_WAVES_BY_MODE,
  clamp,
} from '../core/contracts.js';
import {
  computeCharacterStats,
  computeRemovalPrice,
  computeResaleValue,
  extractPassiveSpec,
  resolveItemDef,
} from './stats.js';
import {
  normalizeRotation,
  getUnrotatedBounds,
  getItemWorldCells,
  validateGridPlacement,
  findFirstFreePlacement,
  resolveStarLinks,
  applyPostWaveCrafts,
  extractSocketedGem,
  clearLayoutHistory,
} from './inventory.js';
import {
  resolveSkillDef,
  isDerivedSkillDef,
  computeSkillBonds,
  enqueueNewSkill,
  removeOwnedSkillByUid,
  syncPermanentSlotsWithModules,
  describeOwnedSkillLocations,
} from './queue.js';
import { dispatchPassiveEvent } from './combat.js';

// Fallback Doc 04 §5.1 Shrine Inscriptions if data.shrineInscriptions is omitted
const FALLBACK_SHRINE_INSCRIPTIONS = Object.freeze([
  {
    id: 'shrine_gale',
    name: '疾风导能铭刻',
    description: '本槽技能能耗 -35%，本槽技能伤害 -30%',
    modifiers: [
      { stat: 'slotEnergyCostPct', op: 'flat', value: -0.35, scope: 'selfSlot' },
      { stat: 'slotDmgPct', op: 'flat', value: -0.30, scope: 'selfSlot' },
    ],
  },
  {
    id: 'shrine_overload',
    name: '过载重炮铭刻',
    description: '本槽技能伤害 +65%，本槽禁用自动充能',
    modifiers: [
      { stat: 'slotDmgPct', op: 'flat', value: 0.65, scope: 'selfSlot' },
      { stat: 'disableAutoCharge', op: 'flag', value: 1, scope: 'selfSlot' },
    ],
  },
  {
    id: 'shrine_chain',
    name: '连锁蓄能铭刻',
    description: '释放时为其余槽位 +4 能量，本槽技能能耗 +25%',
    modifiers: [
      { stat: 'onCastChargeOthers', op: 'flat', value: 4, scope: 'selfSlot' },
      { stat: 'slotEnergyCostPct', op: 'flat', value: 0.25, scope: 'selfSlot' },
    ],
  },
  {
    id: 'shrine_blood',
    name: '血契回响铭刻',
    description: '释放时 +50% 多重施法率，每次释放扣除 3% 当前生命（非致死）',
    modifiers: [
      { stat: 'multicastChancePct', op: 'flat', value: 0.50, scope: 'selfSlot' },
      { stat: 'slotSelfHpCostPct', op: 'flat', value: 0.03, scope: 'selfSlot' },
    ],
  },
  {
    id: 'shrine_stasis',
    name: '静滞星匣铭刻',
    description: '本槽充能型技能回队冷却 ×0.60，本槽禁用攻击充能',
    chargeSkillRechargeMult: 0.60,
    modifiers: [
      { stat: 'disableAttackCharge', op: 'flag', value: 1, scope: 'selfSlot' },
    ],
  },
]);

export function isRemovalConsumableDef(itemDef) {
  if (!itemDef) return false;
  const cat = itemDef.category;
  if (cat !== ITEM_CATEGORIES.CONSUMABLE) return false;
  const idStr = String(itemDef.id || '');
  return (
    Boolean(itemDef.removalKind || itemDef.consumableKind === 'removal') ||
    idStr.includes('removal') ||
    idStr.includes('scroll') ||
    idStr.includes('tome')
  );
}

export function getRemovalConsumableMode(itemDef) {
  if (!itemDef) return 'scroll';
  if (itemDef.removalKind === 'exact' || itemDef.removalKind === 'tome' || itemDef.exactPick) {
    return 'tome';
  }
  const idStr = String(itemDef.id || '');
  const nameStr = String(itemDef.name || '');
  if (idStr.includes('tome') || nameStr.includes('秘典') || nameStr.includes('真名')) {
    return 'tome';
  }
  return 'scroll';
}

function getDominantOwnedSchool(ownedSkills, data) {
  const counts = {};
  let bestSchool = null;
  let bestCount = 0;
  for (const inst of ownedSkills || []) {
    if (!inst || inst.isDerived) continue;
    const def = resolveSkillDef(inst.defId, data);
    if (!def || isDerivedSkillDef(def) || def.school === SKILL_SCHOOLS.ARCANE) continue;
    counts[def.school] = (counts[def.school] || 0) + 1;
    if (counts[def.school] > bestCount) {
      bestCount = counts[def.school];
      bestSchool = def.school;
    }
  }
  return bestSchool;
}

function getWaveDraftTierWeights(wave) {
  if (wave <= 2) return { 1: 58, 2: 34, 3: 8, 4: 0, 5: 0 };
  if (wave <= 5) return { 1: 34, 2: 40, 3: 20, 4: 6, 5: 0 };
  if (wave <= 8) return { 1: 18, 2: 34, 3: 30, 4: 14, 5: 4 };
  if (wave <= 11) return { 1: 10, 2: 24, 3: 34, 4: 22, 5: 10 };
  return { 1: 6, 2: 16, 3: 32, 4: 28, 5: 18 };
}

/**
 * Draws `count` distinct non-derived skills with wave tier distribution & ~50% soft school affinity.
 */
export function drawSkillCandidates(rngStream, data, opts = {}) {
  const {
    count = 3,
    fixedTier = null,
    minTier = 1,
    maxTier = 5,
    wave = 1,
    dominantSchool = null,
    forceSchool = null,
    excludeSkillIds = [],
  } = opts;

  const excludeSet = new Set(excludeSkillIds);
  const allSkills = (data?.skills || []).filter((s) => {
    if (!s || isDerivedSkillDef(s)) return false;
    if (excludeSet.has(s.id)) return false;
    if (fixedTier !== null && s.tier !== fixedTier) return false;
    if (s.tier < minTier || s.tier > maxTier) return false;
    if (forceSchool && s.school !== forceSchool) return false;
    return true;
  });

  // Fallback without excludeSet if pool was too small to avoid previous candidates
  const pool =
    allSkills.length >= count
      ? allSkills
      : (data?.skills || []).filter((s) => {
          if (!s || isDerivedSkillDef(s)) return false;
          if (fixedTier !== null && s.tier !== fixedTier) return false;
          if (s.tier < minTier || s.tier > maxTier) return false;
          if (forceSchool && s.school !== forceSchool) return false;
          return true;
        });

  const tierWeights = getWaveDraftTierWeights(wave);
  const picked = rngStream.sampleWeightedWithoutReplacement(pool, count, (s) => {
    const tW = fixedTier !== null ? 10 : tierWeights[s.tier] ?? 10;
    if (tW <= 0) return 0;
    const schoolMult = dominantSchool && s.school === dominantSchool ? 1.85 : 1.0;
    return tW * schoolMult;
  });

  return picked.map((s) => s.id);
}

function serializeCarryoverSummons(summons = []) {
  return summons.map((s) => ({
    uid: s.uid,
    spawnSeq: s.spawnSeq,
    sourceSkillId: s.sourceSkillId,
    name: s.name,
    capGroupKey: s.capGroupKey,
    orbitGroupKey: s.orbitGroupKey,
    countsAsSummon: s.countsAsSummon !== false,
    mode: s.mode,
    orbitAngleRad: s.orbitAngleRad || 0,
    groupBaseAngleRad: s.groupBaseAngleRad || 0,
    followPhaseBase: s.followPhaseBase || 0,
    orbitRadiusPx: s.orbitRadiusPx,
    followRadiusPx: s.followRadiusPx,
    angularSpeedRadSec: s.angularSpeedRadSec,
    interceptRadiusPx: s.interceptRadiusPx,
    hitRadiusPx: s.hitRadiusPx,
    perTargetHitCooldownSec: s.perTargetHitCooldownSec,
    moveSpeedPxSec: s.moveSpeedPxSec,
    acquireRangePx: s.acquireRangePx,
    attackRangePx: s.attackRangePx,
    rangePx: s.rangePx,
    aoeRadiusPx: s.aoeRadiusPx,
    attackIntervalSec: s.attackIntervalSec,
    projectileSpeedPxSec: s.projectileSpeedPxSec,
    damage: s.damage,
    attackCdProgress: s.attackCdProgress || 0,
    initialDurationSec: s.initialDurationSec,
    remainingSec: s.remainingSec,
    maxAttackCount: s.maxAttackCount,
    remainingAttacks: s.remainingAttacks,
    maxAbsorbDamage: s.maxAbsorbDamage,
    remainingAbsorbDamage: s.remainingAbsorbDamage,
    maxBlockCount: s.maxBlockCount,
    remainingBlocks: s.remainingBlocks,
    maxDealtDamage: s.maxDealtDamage,
    remainingDealtDamage: s.remainingDealtDamage,
    maxHitCount: s.maxHitCount,
    remainingHits: s.remainingHits,
  }));
}

export function computeLockedChestOpenCost(chestTier, elapsedCombatSec) {
  const basePrice = (Number(chestTier) || 1) >= 2 ? 40 : 20;
  const tMin = Math.max(0, Number(elapsedCombatSec) || 0) / 60;
  return Math.max(1, Math.ceil(basePrice * (1 + 0.05 * tMin)));
}

function collectOwnedSkillSearchTagsUnion(ownedSkills, data) {
  const union = new Set();
  for (const inst of ownedSkills || []) {
    if (!inst || inst.isDerived) continue;
    const def = resolveSkillDef(inst.defId, data);
    if (!def) continue;
    for (const t of def.tags || []) union.add(t);
    for (const eff of def.effects || []) {
      for (const t of eff?.damage?.extraTags || []) union.add(t);
      for (const t of eff?.tickDamage?.extraTags || []) union.add(t);
      for (const t of eff?.damagePerStack?.extraTags || []) union.add(t);
      if (eff?.type === 'summon') union.add('summon');
    }
  }
  return union;
}

/**
 * Checks whether a relic definition is eligible to spawn in shop or relic chest (Doc 06 §3.3 & Doc 16 §4.4).
 */
export function isRelicEligibleForPool(itemDef, runState, data, extraExcludeDefIds = new Set()) {
  if (!itemDef || extraExcludeDefIds.has(itemDef.id)) return false;
  const relicMeta = itemDef.relic || itemDef;

  // Check unlock-gated pool relics against `metaSnapshot.unlockedRelicPoolIds`
  if (
    itemDef.unlockRequired ||
    itemDef.requiresMetaUnlock ||
    relicMeta.unlockRequired ||
    relicMeta.requiresMetaUnlock
  ) {
    const unlockedSet = new Set(runState.metaSnapshot?.unlockedRelicPoolIds || []);
    if (!unlockedSet.has(itemDef.id)) return false;
  }

  const nextWave = runState.runHeader.nextWave || 1;
  const minWave = Number(relicMeta.minWave ?? itemDef.minWave) || 1;
  if (nextWave < minWave) return false;

  // Count owned stacks & exclusive groups across backpack + stash
  const maxStacks = Math.max(1, Math.floor(Number(relicMeta.maxStacks ?? itemDef.maxStacks) || 1));
  const exGroup = relicMeta.exclusiveGroup || itemDef.exclusiveGroup || null;
  let ownedCount = 0;

  for (const owned of runState.inventoryState.items || []) {
    if (owned.location !== 'backpack' && owned.location !== 'stash') continue;
    if (owned.defId === itemDef.id) {
      ownedCount += 1;
    } else if (exGroup) {
      const oDef = resolveItemDef(owned.defId, data);
      const oGroup = oDef?.relic?.exclusiveGroup || oDef?.exclusiveGroup || null;
      if (oGroup === exGroup) return false;
    }
  }
  if (ownedCount >= maxStacks) return false;

  const reqTags = relicMeta.requiresSkillTags || itemDef.requiresSkillTags;
  if (Array.isArray(reqTags) && reqTags.length > 0) {
    // At least ONE single owned non-derived skill must contain ALL required tags (Doc 06 §3.3)
    let matchedCard = false;
    for (const sk of runState.skillQueueState.ownedSkills || []) {
      if (!sk || sk.isDerived) continue;
      const sDef = resolveSkillDef(sk.defId, data);
      if (!sDef) continue;
      const cardTags = collectOwnedSkillSearchTagsUnion([sk], data);
      if (reqTags.every((t) => cardTags.has(t))) {
        matchedCard = true;
        break;
      }
    }
    if (!matchedCard) return false;
  }

  return true;
}

function getItemCellCount(itemDef) {
  return Array.isArray(itemDef?.shape) ? Math.max(1, itemDef.shape.length) : 1;
}

/**
 * Generates / refreshes the 6×4 Merchant Grid Shop via 2D bin-packing (Doc 04 §4.2 & Doc 17 §4.3).
 * - Preserves `locked` offers at their exact `(gridX, gridY, rotation)`!
 * - Lights 1..2 `-50%` `saleCells`.
 * - Packs 5..7 items guaranteeing 1..2 `1×1` small items and capping large (`>= 3` cells) items at `<= 2`.
 */
export function generateMerchantShop(runState, stats, data, previousShop = null, isReroll = false) {
  const merchantRng = runState.rng.merchant;
  const cols = GAME_CONFIG.MERCHANT_COLS;
  const rows = GAME_CONFIG.MERCHANT_ROWS;

  // Retain pinned locked offers in place
  const keptOffers = [];
  const excludedRelicDefs = new Set();
  for (const prev of previousShop?.offers || []) {
    if (prev.locked) {
      const def = resolveItemDef(prev.defId, data);
      if (def) {
        keptOffers.push({
          offerId: prev.offerId,
          defId: prev.defId,
          gridX: prev.gridX,
          gridY: prev.gridY,
          rotation: normalizeRotation(prev.rotation),
          locked: true,
        });
        if (def.category === ITEM_CATEGORIES.RELIC) {
          const maxStacks = Math.max(1, Number(def.relic?.maxStacks ?? def.maxStacks) || 1);
          const ownedSame = (runState.inventoryState.items || []).filter((i) => i.defId === def.id).length;
          if (ownedSame + 1 >= maxStacks) excludedRelicDefs.add(def.id);
        }
      }
    }
  }

  // Roll 1..2 `-50%` gold sale cells
  const saleCells = [];
  const baseSaleChance = clamp(0.45 + (stats.merchantSaleCellChancePct || 0) + (stats.luck || 0) * 0.015, 0.1, 0.95);
  if (merchantRng.chance(baseSaleChance)) {
    saleCells.push([merchantRng.nextInt(0, cols - 1), merchantRng.nextInt(0, rows - 1)]);
    if (merchantRng.chance(clamp(0.20 + (stats.merchantSaleCellChancePct || 0), 0, 0.85))) {
      const sx2 = merchantRng.nextInt(0, cols - 1);
      const sy2 = merchantRng.nextInt(0, rows - 1);
      if (sx2 !== saleCells[0][0] || sy2 !== saleCells[0][1]) {
        saleCells.push([sx2, sy2]);
      }
    }
  }

  // Build eligible item candidate pools (strictly NO skills or skill books!)
  const allItems = (data?.items || []).filter((it) => {
    if (!it || it.shopExcluded || it.craftOnly || it.craftedOnly) return false;
    if (!Object.values(ITEM_CATEGORIES).includes(it.category)) return false;
    if (isRemovalConsumableDef(it) && (stats.removalSpawnWeightPct ?? 0) <= -1) return false;
    if (it.category === ITEM_CATEGORIES.RELIC && !isRelicEligibleForPool(it, runState, data, excludedRelicDefs)) {
      return false;
    }
    return true;
  });

  const smallPool = allItems.filter((it) => getItemCellCount(it) === 1);
  const regularPool = allItems.filter((it) => getItemCellCount(it) > 1);

  function computeItemShopWeight(it) {
    const tier = Number(it.tier) || (it.rarity === 'mythic' ? 5 : it.rarity === 'rare' ? 3 : 1);
    const luckShift = clamp((stats.luck || 0) * 0.06, -0.5, 2.0);
    let w = tier <= 2 ? 28 : tier === 3 ? 16 * (1 + luckShift * 0.5) : 7 * Math.max(0.2, 1 + luckShift);

    if (it.category === ITEM_CATEGORIES.RELIC) {
      w = (Number(it.relic?.weight ?? it.weight) || 6) * 0.8;
    } else if (isRemovalConsumableDef(it)) {
      const spawnMult = Math.max(0, 1 + (stats.removalSpawnWeightPct || 0));
      const exactShare = clamp(0.30 + (stats.removalExactShareBonus || 0), 0.05, 0.95);
      const isTome = getRemovalConsumableMode(it) === 'tome';
      w = 8 * spawnMult * (isTome ? exactShare : 1 - exactShare);
    }
    return Math.max(0, w);
  }

  const targetTotalOffers = merchantRng.nextInt(5, 7);
  const targetSmallOffers = Math.min(2, targetTotalOffers);
  let largeCount = keptOffers.filter((o) => getItemCellCount(resolveItemDef(o.defId, data)) >= 3).length;
  let smallCount = keptOffers.filter((o) => getItemCellCount(resolveItemDef(o.defId, data)) === 1).length;

  let offerSeq = (previousShop?._offerSeq || 1) + 10;
  const dummyInv = { backpackCols: cols, backpackRows: rows, unlockedCells: [], items: [] };

  function tryPackDef(itemDef) {
    if (!itemDef) return false;
    const isLarge = getItemCellCount(itemDef) >= 3 || (getUnrotatedBounds(itemDef.shape).width >= 2 && getUnrotatedBounds(itemDef.shape).height >= 2);
    if (isLarge && largeCount >= 2) return false;

    const rots = merchantRng.shuffled([0, 90, 180, 270]);
    const coords = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        coords.push([x, y]);
      }
    }
    merchantRng.shuffleInPlace(coords);

    for (const rot of rots) {
      for (const [gx, gy] of coords) {
        const cand = { location: 'merchant', gridX: gx, gridY: gy, rotation: rot };
        const check = validateGridPlacement(
          dummyInv,
          cand,
          itemDef,
          { merchantCols: cols, merchantRows: rows, merchantOffers: keptOffers },
          data,
        );
        if (check.valid) {
          keptOffers.push({
            offerId: `offer_${runState.runHeader.clearedWaves || 0}_${offerSeq++}`,
            defId: itemDef.id,
            gridX: gx,
            gridY: gy,
            rotation: rot,
            locked: false,
          });
          if (isLarge) largeCount += 1;
          if (getItemCellCount(itemDef) === 1) smallCount += 1;
          if (itemDef.category === ITEM_CATEGORIES.RELIC) {
            const maxS = Math.max(1, Number(itemDef.relic?.maxStacks ?? itemDef.maxStacks) || 1);
            const ownedSame = (runState.inventoryState.items || []).filter((i) => i.defId === itemDef.id).length;
            const shopSame = keptOffers.filter((o) => o.defId === itemDef.id).length;
            if (ownedSame + shopSame >= maxS) excludedRelicDefs.add(itemDef.id);
          }
          return true;
        }
      }
    }
    return false;
  }

  // 1. Guarantee 1..2 small 1×1 items first (Doc 04 §4.2)
  let guard = 0;
  while (smallCount < targetSmallOffers && keptOffers.length < targetTotalOffers && smallPool.length > 0 && guard++ < 12) {
    const eligibleSmall = smallPool.filter(
      (it) => it.category !== ITEM_CATEGORIES.RELIC || isRelicEligibleForPool(it, runState, data, excludedRelicDefs),
    );
    const chosen = merchantRng.pickWeighted(eligibleSmall, computeItemShopWeight);
    if (!chosen) break;
    tryPackDef(chosen);
  }

  // 2. Fill remaining up to targetTotalOffers
  const combinedPool = regularPool.length > 0 ? allItems : smallPool;
  guard = 0;
  while (keptOffers.length < targetTotalOffers && combinedPool.length > 0 && guard++ < 24) {
    const eligible = combinedPool.filter((it) => {
      if (it.category === ITEM_CATEGORIES.RELIC && !isRelicEligibleForPool(it, runState, data, excludedRelicDefs)) {
        return false;
      }
      const isLarge = getItemCellCount(it) >= 3;
      if (isLarge && largeCount >= 2) return false;
      return true;
    });
    const chosen = merchantRng.pickWeighted(eligible, computeItemShopWeight);
    if (!chosen) break;
    tryPackDef(chosen);
  }

  return {
    cols,
    rows,
    freeRerollsLeft: isReroll
      ? previousShop?.freeRerollsLeft || 0
      : Math.max(0, Math.round(stats.freeRerollsPerWave || 0)),
    paidRerollsUsedThisWave: isReroll ? previousShop?.paidRerollsUsedThisWave || 0 : 0,
    saleCells,
    offers: keptOffers,
    _offerSeq: offerSeq,
  };
}

export function decorateMerchantShopOffers(merchantShop, runState, stats, data) {
  if (!merchantShop) return null;
  const saleSet = new Set((merchantShop.saleCells || []).map(([x, y]) => `${x},${y}`));

  const decoratedOffers = (merchantShop.offers || []).map((offer) => {
    const def = resolveItemDef(offer.defId, data);
    const cells = getItemWorldCells(offer, def);
    const onSaleCell = cells.some(([wx, wy]) => saleSet.has(`${wx},${wy}`));
    const basePrice = Math.max(1, Number(def?.basePrice ?? def?.price) || 20);

    let finalPrice = basePrice;
    let removalPricingDetail = null;

    if (isRemovalConsumableDef(def)) {
      removalPricingDetail = computeRemovalPrice(
        basePrice,
        runState.economyState.removalBoughtCount || 0,
        stats,
      );
      finalPrice = onSaleCell
        ? Math.max(GAME_CONFIG.REMOVAL_MIN_PRICE, Math.round(removalPricingDetail.finalPrice * 0.5))
        : removalPricingDetail.finalPrice;
    } else {
      const mult = Math.max(0.20, 1 + (stats.shopItemPricePct || 0)) * (onSaleCell ? 0.5 : 1.0);
      finalPrice = Math.max(1, Math.round(basePrice * mult));
    }

    return {
      ...offer,
      name: def?.name || offer.defId,
      category: def?.category || 'accessory',
      onSaleCell,
      basePrice,
      finalPrice,
      removalPricingDetail,
    };
  });

  const paidUsed = merchantShop.paidRerollsUsedThisWave || 0;
  const baseReroll = 6 + 3 * paidUsed;
  const nextRerollCost =
    (merchantShop.freeRerollsLeft || 0) > 0
      ? 0
      : Math.max(1, Math.round(baseReroll * Math.max(0.20, 1 + (stats.shopRerollCostPct || 0))));

  return {
    ...merchantShop,
    nextRerollCost,
    offers: decoratedOffers,
  };
}

function generateMysticEventForWave(runState, wave, dominantSchool, data) {
  const modeId = runState.runHeader.modeId || 'standard_15';
  const eventWaves = EVENT_WAVES_BY_MODE[modeId] || EVENT_WAVES_BY_MODE.standard_15;
  if (!eventWaves.includes(wave)) return null;

  const eventRng = runState.rng.event;
  let eventType = 'shrine_inscribe';
  if (wave !== 3) {
    // Subsequent event waves draw among the 3 mystic event archetypes (Doc 14 §1.2 & §6.2)
    const types = ['shrine_inscribe', 'scroll_rubbing', 'gem_dissolve'];
    eventType = eventRng.pickOne(types) || 'shrine_inscribe';
  }

  if (eventType === 'shrine_inscribe') {
    const pool =
      Array.isArray(data?.shrineInscriptions) && data.shrineInscriptions.length >= 3
        ? data.shrineInscriptions
        : FALLBACK_SHRINE_INSCRIPTIONS;
    const picked = eventRng.sampleWithoutReplacement(pool, 3);
    return {
      eventNodeWave: wave,
      eventType: 'shrine_inscribe',
      resolved: false,
      optionsSnapshot: picked.map((ins) => ({
        inscriptionId: ins.id || ins.inscriptionId,
        name: ins.name,
        description: ins.description || '',
        modifiers: ins.modifiers || [],
        chargeSkillRechargeMult: ins.chargeSkillRechargeMult,
      })),
    };
  }

  if (eventType === 'scroll_rubbing') {
    const resonanceSchool = dominantSchool || (eventRng.chance(0.5) ? 'aegis' : 'summon');
    const resonanceCandidates = drawSkillCandidates(eventRng, data, {
      count: 2,
      minTier: 3,
      maxTier: 4,
      wave,
      forceSchool: resonanceSchool,
    });
    const highTierMin = wave >= 10 ? 4 : 3;
    const bloodSacrificeCandidates = drawSkillCandidates(eventRng, data, {
      count: 3,
      minTier: highTierMin,
      maxTier: 5,
      wave,
      dominantSchool,
    });
    return {
      eventNodeWave: wave,
      eventType: 'scroll_rubbing',
      resolved: false,
      optionsSnapshot: [
        {
          choiceId: 'resonance',
          name: '流派共鸣',
          targetSchool: resonanceSchool,
          candidateSkillIds: resonanceCandidates,
        },
        {
          choiceId: 'blood_sacrifice',
          name: '燃血求法',
          hpCostPct: 0.25,
          candidateSkillIds: bloodSacrificeCandidates,
        },
        {
          choiceId: 'equivalent_trade',
          name: '等价易卷',
          allowedMaxTier: 2,
        },
      ],
    };
  }

  // `gem_dissolve` (晶匣解离台)
  const gemItems = (data?.items || []).filter((it) => it.category === ITEM_CATEGORIES.GEM);
  const giftGem = eventRng.pickOne(gemItems);
  return {
    eventNodeWave: wave,
    eventType: 'gem_dissolve',
    resolved: false,
    optionsSnapshot: [
      { choiceId: 'extract', name: '无损解离' },
      { choiceId: 'gift', name: '晶簇馈赠', giftGemDefId: giftGem?.id || 'astral:item.gem_time' },
    ],
  };
}

// ==================== 6-Step Portal Exit Pipeline (Doc 14 §4.1 & §7.1) ====================

export function executePortalExitPipeline(runState, combatState, data = null) {
  const wave = combatState.wave;
  const finalWave = runState.runHeader.finalWave;
  const isFinalWave = wave >= finalWave;

  // Step 1: Lock HP >= 1 & stop combat clock `t`; freeze construct budgets
  let lockedHp = Math.max(1, Math.round(combatState.player.currentHp));
  runState.runHeader.elapsedCombatTicks = combatState.elapsedCombatTicks;
  const elapsedSec = combatState.elapsedCombatTicks / GAME_CONFIG.LOGIC_HZ;
  runState.combatCarryoverState.activeSummons = serializeCarryoverSummons(combatState.summons);

  // Step 2: Vacuum all remaining ground coins, heals, and chests (each counted once!)
  const allWaveChests = [...(combatState.chestsCollectedThisWave || [])];
  let vacuumedGold = 0;
  for (const drop of combatState.loot || []) {
    if (drop.kind === 'gold') {
      vacuumedGold += drop.amount || 0;
    } else if (drop.kind === 'heal') {
      lockedHp = Math.min(combatState.player.maxHp, lockedHp + Math.round(drop.amount || 0));
    } else if (drop.kind === 'chest') {
      allWaveChests.push(drop);
    }
  }
  runState.economyState.currentGold += vacuumedGold;
  combatState.loot = [];

  // Step 3: Zero-reward clear of remaining alive monsters, projectiles, telegraphs & respawn timers
  combatState.enemies = [];
  combatState.monsters = combatState.enemies;
  combatState.friendlyProjectiles = [];
  combatState.enemyProjectiles = [];
  combatState.telegraphs = [];
  combatState.respawnTimers = [];

  // Step 4: Wave-end interest (placed BEFORE draft skip or shop sales! Doc 14 §4.1)
  const preEndStats = combatState.cachedStats;
  let interestEarned = 0;
  if ((preEndStats.interestRatePct || 0) > 0) {
    interestEarned = Math.min(
      preEndStats.interestCap ?? 25,
      Math.max(0, Math.floor(runState.economyState.currentGold * preEndStats.interestRatePct)),
    );
    runState.economyState.currentGold += interestEarned;
  }

  // Step 5: Dispatch `onWaveEnd` triggers + G17 窃贼大师 (every 2 active wave ends -> 1 free Lv1 gem!)
  dispatchPassiveEvent(runState, combatState, 'onWaveEnd', {}, data);
  const bonusPendingItems = [];
  if (combatState.cachedGemSynergies?.activeIds?.includes('G17')) {
    if (!runState.characterState.gemRuntime) runState.characterState.gemRuntime = {};
    const gr = runState.characterState.gemRuntime;
    gr.g17WaveEnds = (gr.g17WaveEnds || 0) + 1;
    while (gr.g17WaveEnds >= 2) {
      gr.g17WaveEnds -= 2;
      const gemItems = (data?.items || []).filter((it) => it.category === ITEM_CATEGORIES.GEM);
      const pickedGem = runState.rng.lootChest.pickOne(gemItems);
      if (pickedGem) {
        bonusPendingItems.push({
          entryId: `loot_g17_w${wave}_${bonusPendingItems.length + 1}`,
          kind: 'free_pending_item',
          defId: pickedGem.id,
          paidPrice: 0,
        });
      }
    }
  }

  // Step 6: Clear temporary wave shield & update wave progress counters
  combatState.player.currentShield = 0;
  runState.runHeader.clearedWaves = wave;
  runState.runHeader.nextWave = wave + 1;

  if (runState.economyState.currentGold > (runState.runTelemetry.peaks.maxGoldHeld || 0)) {
    runState.runTelemetry.peaks.maxGoldHeld = runState.economyState.currentGold;
  }

  // Final Wave Branch: Do NOT heal, craft, or generate shop/draft/mysticEvent! (Doc 14 §7.1 & Doc 17 §2.2)
  if (isFinalWave) {
    runState.characterState.interwaveBaseHp = lockedHp;
    const finalWaveLootList = [];
    allWaveChests.forEach((ch, idx) => {
      finalWaveLootList.push({
        entryId: `loot_chest_w${wave}_${idx + 1}`,
        kind: 'paid_chest',
        chestType: ch.chestType || 'item',
        chestTier: ch.chestTier || 1,
        sourceWave: ch.sourceWave || wave,
        sourceDifficultyD: ch.sourceDifficultyD || combatState.currentDifficultyD,
        lockedOpenCostGold: computeLockedChestOpenCost(ch.chestTier || 1, elapsedSec),
      });
    });
    finalWaveLootList.push(...bonusPendingItems);

    runState.interwaveContext = {
      lootList: finalWaveLootList,
      merchantShop: null,
      mysticEvent: null,
    };

    return {
      isFinalWave: true,
      waveCleared: wave,
      vacuumedGold,
      interestEarned,
      healApplied: 0,
      craftsApplied: [],
      finalWaveLootList,
    };
  }

  // Non-Final Wave Branch:
  // 1. Wave Heal & lock `interwaveBaseHp`
  const diffCfg = DIFFICULTY_TABLE.find((d) => d.id === runState.runHeader.difficultyId) || DIFFICULTY_TABLE[0];
  const healPct = diffCfg.interwaveHealPct + (runState.metaSnapshot?.rules?.interwaveHealBonusPct || 0);
  const maxHpBeforeCraft = preEndStats.maxHp;
  const healApplied = Math.max(1, Math.round(healPct * maxHpBeforeCraft));
  const postHealHp = Math.min(maxHpBeforeCraft, lockedHp + healApplied);
  runState.characterState.interwaveBaseHp = postHealHp;

  // 2. Post-wave Equipment Crafting
  const craftRes = applyPostWaveCrafts(runState.inventoryState, data);

  // 3. Recompute fresh interwave stats after crafting
  const starLinks = resolveStarLinks(runState.inventoryState, data);
  const skillBonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
  const postCraftStatsBundle = computeCharacterStats(
    {
      primaryHeroId: runState.lineup.primaryHeroId,
      soulLinkHeroIds: runState.lineup.soulLinkHeroIds,
      metaSnapshot: runState.metaSnapshot,
      items: runState.inventoryState.items,
      starLinks,
      skillBonds,
      growthLedger: runState.characterState.growthLedger,
      specialMonsterBonuses: runState.characterState.specialMonsterBonuses,
      activeTimedBuffs: runState.combatCarryoverState?.activeTimedBuffs || [],
      runtimeResources: {
        currentGold: runState.economyState.currentGold,
        currentShield: 0,
        currentHp: runState.characterState.interwaveBaseHp,
        ownedSkillCount: skillBonds.nonDerivedOwnedCount,
        removedSkillCount: runState.economyState.removedSkillCount,
        activeSummonCount: (runState.combatCarryoverState.activeSummons || []).filter((s) => s.countsAsSummon !== false).length,
      },
      modeId: runState.runHeader.modeId,
    },
    data,
  );
  const freshStats = postCraftStatsBundle.stats;

  // 4. Generate initial Slay-the-Spire Loot List
  const dominantSchool = getDominantOwnedSchool(runState.skillQueueState.ownedSkills, data);
  const draftCandidates = drawSkillCandidates(runState.rng.draft, data, {
    count: 3,
    wave,
    dominantSchool,
  });

  const lootList = [];
  if (draftCandidates.length > 0) {
    lootList.push({
      entryId: `loot_draft_w${wave}`,
      kind: 'free_skill_draft',
      candidateSkillIds: draftCandidates,
    });
  }
  allWaveChests.forEach((ch, idx) => {
    lootList.push({
      entryId: `loot_chest_w${wave}_${idx + 1}`,
      kind: 'paid_chest',
      chestType: ch.chestType || 'item',
      chestTier: ch.chestTier || 1,
      sourceWave: ch.sourceWave || wave,
      sourceDifficultyD: ch.sourceDifficultyD || combatState.currentDifficultyD,
      lockedOpenCostGold: computeLockedChestOpenCost(ch.chestTier || 1, elapsedSec),
    });
  });
  lootList.push(...bonusPendingItems);

  // 5. Generate Merchant 2D Bin-Packing Shop (retaining previous locked offers!)
  const merchantShop = generateMerchantShop(
    runState,
    freshStats,
    data,
    runState.interwaveContext?.merchantShop || null,
    false,
  );

  // 6. Generate Mystic Event on configured event waves
  const mysticEvent = generateMysticEventForWave(runState, wave, dominantSchool, data);

  runState.interwaveContext = {
    lootList,
    merchantShop,
    mysticEvent,
  };

  return {
    isFinalWave: false,
    waveCleared: wave,
    vacuumedGold,
    interestEarned,
    healApplied,
    craftsApplied: craftRes.crafted || [],
    lootList,
    merchantShop,
    mysticEvent,
  };
}

// ==================== 5-Tier Skill Book Shelf & Removal Consumables ====================

export function getSkillBookShelfView(runState, stats, pendingPick = null) {
  const tiers = {};
  const tierLabels = { 1: '白阶', 2: '绿阶', 3: '蓝阶', 4: '紫阶', 5: '橙阶' };

  for (let t = 1; t <= 5; t++) {
    const key = String(t);
    const saved = runState.economyState.skillBooks?.[key] || {
      baseQuota: 1,
      monsterRewardBonus: 0,
      boughtCount: 0,
      basePrice: SKILL_BOOK_BASE_PRICES[t],
    };
    const passiveBonus = Math.max(0, Math.round(stats[`skillBookQuotaBonus_T${t}`] || 0));
    const maxQuota = Math.max(0, (saved.baseQuota || 0) + passiveBonus + (saved.monsterRewardBonus || 0));
    const boughtCount = Math.max(0, saved.boughtCount || 0);
    const remaining = Math.max(0, maxQuota - boughtCount);
    const basePrice = saved.basePrice || SKILL_BOOK_BASE_PRICES[t];
    const finalPrice = Math.max(
      1,
      Math.round(basePrice * Math.max(0.20, 1 + (stats.skillBookPricePct || 0))),
    );

    tiers[t] = {
      tier: t,
      name: `${tierLabels[t]}秘典`,
      baseQuota: saved.baseQuota || 0,
      passiveBonus,
      monsterRewardBonus: saved.monsterRewardBonus || 0,
      maxQuota,
      boughtCount,
      remaining,
      soldOut: remaining <= 0,
      canAfford: runState.economyState.currentGold >= finalPrice,
      goldShortfall: Math.max(0, finalPrice - runState.economyState.currentGold),
      basePrice,
      finalPrice,
    };
  }

  return {
    tiers,
    pendingPick,
  };
}

export function buySkillBookTier(runState, tier, stats, currentPendingPick, data, layoutHistory = null) {
  if (currentPendingPick) {
    return {
      ok: false,
      reason: 'pending_book_pick_exists',
      reasonText: '请先完成上一本已购买技能书的三选一领牌',
    };
  }

  const t = clamp(Math.floor(Number(tier) || 1), 1, 5);
  const shelf = getSkillBookShelfView(runState, stats, null);
  const info = shelf.tiers[t];
  if (!info || info.remaining <= 0) {
    return { ok: false, reason: 'sold_out', reasonText: '该品阶技能书已售罄' };
  }
  if (runState.economyState.currentGold < info.finalPrice) {
    return {
      ok: false,
      reason: 'insufficient_gold',
      reasonText: `金币不足（还差 ${info.goldShortfall} 金）`,
    };
  }

  const dominantSchool = getDominantOwnedSchool(runState.skillQueueState.ownedSkills, data);
  const candidates = drawSkillCandidates(runState.rng.skillBook, data, {
    count: 3,
    fixedTier: t,
    dominantSchool,
  });
  if (candidates.length === 0) {
    return { ok: false, reason: 'empty_tier_pool', reasonText: '当前品阶无可抽取技能' };
  }

  runState.economyState.currentGold -= info.finalPrice;
  runState.economyState.skillBooks[String(t)].boughtCount += 1;

  const isDoubleRoll = runState.rng.skillBook.chance(stats.skillBookDoubleRollPct || 0);
  const pendingPick = {
    tier: t,
    candidateSkillIds: candidates,
    rollsRemaining: isDoubleRoll ? 2 : 1,
    isDoubleRoll,
  };

  if (layoutHistory) clearLayoutHistory(layoutHistory);

  return {
    ok: true,
    paidGold: info.finalPrice,
    isDoubleRoll,
    pendingPick,
  };
}

export function pickSkillBookCandidate(runState, pendingPick, skillId, data, layoutHistory = null) {
  if (!pendingPick || !Array.isArray(pendingPick.candidateSkillIds)) {
    return { ok: false, reason: 'no_pending_book_pick' };
  }
  if (!pendingPick.candidateSkillIds.includes(skillId)) {
    return { ok: false, reason: 'invalid_candidate', reasonText: '所选技能不在当前技能书候选中' };
  }

  const addedInst = enqueueNewSkill(runState.skillQueueState, skillId, data);
  if (layoutHistory) clearLayoutHistory(layoutHistory);

  if (pendingPick.rollsRemaining > 1) {
    const dominantSchool = getDominantOwnedSchool(runState.skillQueueState.ownedSkills, data);
    const secondRound = drawSkillCandidates(runState.rng.skillBook, data, {
      count: 3,
      fixedTier: pendingPick.tier,
      dominantSchool,
    });
    if (secondRound.length > 0) {
      return {
        ok: true,
        addedSkill: addedInst,
        completedAllRolls: false,
        nextPendingPick: {
          tier: pendingPick.tier,
          candidateSkillIds: secondRound,
          rollsRemaining: pendingPick.rollsRemaining - 1,
          isDoubleRoll: pendingPick.isDoubleRoll,
        },
      };
    }
  }

  return {
    ok: true,
    addedSkill: addedInst,
    completedAllRolls: true,
    nextPendingPick: null,
  };
}

function computeBondLossPreviewForUid(queueState, candidateUid, currentBonds, data) {
  const afterSkills = (queueState.ownedSkills || []).filter((s) => s.uid !== candidateUid);
  const afterBonds = computeSkillBonds(afterSkills, data);
  const inst = (queueState.ownedSkills || []).find((s) => s.uid === candidateUid);
  const def = inst ? resolveSkillDef(inst.defId, data) : null;
  const school = def?.school;
  if (!school || school === SKILL_SCHOOLS.ARCANE) {
    return { willLoseBondLevel: false, school: SKILL_SCHOOLS.ARCANE, fromLevel: 0, toLevel: 0, lostRewardName: null };
  }

  const beforeLv = currentBonds.schools[school]?.level || 0;
  const afterLv = afterBonds.schools[school]?.level || 0;
  if (afterLv < beforeLv) {
    const lostNames = currentBonds.schools[school]?.activeNames?.slice(afterLv) || [];
    return {
      willLoseBondLevel: true,
      school,
      fromLevel: beforeLv,
      toLevel: afterLv,
      lostRewardName: lostNames.join('、') || `第 ${beforeLv} 重`,
    };
  }
  return { willLoseBondLevel: false, school, fromLevel: beforeLv, toLevel: afterLv, lostRewardName: null };
}

/**
 * Previews a removal consumable (`scroll` caches 3 UIDs on the item instance so close/reopen NEVER rerolls;
 * `tome` returns the entire non-derived deck with exact slot/queue positions & bond-loss preview! Doc 04 §4.4 & Doc 18 §3.2).
 */
export function previewRemovalConsumableItem(runState, instanceId, stats, data) {
  const item = (runState.inventoryState.items || []).find((it) => it.instanceId === instanceId);
  if (!item || (item.location !== 'backpack' && item.location !== 'stash')) {
    return { ok: false, reason: 'consumable_not_found', reasonText: '找不到该删牌道具' };
  }
  const itemDef = resolveItemDef(item.defId, data);
  if (!isRemovalConsumableDef(itemDef)) {
    return { ok: false, reason: 'not_removal_consumable', reasonText: '该物品不是删牌消耗品' };
  }

  const nonDerivedOwned = (runState.skillQueueState.ownedSkills || []).filter((s) => {
    if (s.isDerived) return false;
    const d = resolveSkillDef(s.defId, data);
    return !isDerivedSkillDef(d);
  });

  if (nonDerivedOwned.length <= 1) {
    return {
      ok: false,
      reason: 'min_one_skill_required',
      reasonText: '至少保留 1 张可循环技能，当前无法使用删牌道具',
    };
  }

  const mode = getRemovalConsumableMode(itemDef);
  const locMap = describeOwnedSkillLocations(runState.skillQueueState);
  const currentBonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
  const ownedUidSet = new Set(nonDerivedOwned.map((s) => s.uid));

  let candidateUids = [];
  if (mode === 'tome') {
    candidateUids = nonDerivedOwned.map((s) => s.uid);
  } else {
    // Scroll: check cached UIDs first! Only draw on `removal` stream if uncached or invalidated by deck deletion.
    const desiredCount = clamp(3 + Math.round(stats.removalCandidateBonus || 0), 1, 6);
    const validCached = Array.isArray(item.cachedRemovalUids) &&
      item.cachedRemovalUids.length > 0 &&
      item.cachedRemovalUids.every((u) => ownedUidSet.has(u));

    if (validCached) {
      candidateUids = item.cachedRemovalUids;
    } else {
      const sampled = runState.rng.removal.sampleWithoutReplacement(
        nonDerivedOwned.map((s) => s.uid),
        desiredCount,
      );
      item.cachedRemovalUids = sampled;
      candidateUids = sampled;
    }
  }

  const candidates = candidateUids.map((uid) => {
    const inst = nonDerivedOwned.find((s) => s.uid === uid);
    const sDef = inst ? resolveSkillDef(inst.defId, data) : null;
    const loc = locMap[uid] || { zone: 'waiting', label: '队列中' };
    const bondLoss = computeBondLossPreviewForUid(runState.skillQueueState, uid, currentBonds, data);
    return {
      uid,
      defId: inst?.defId,
      name: sDef?.name || inst?.defId,
      school: sDef?.school || SKILL_SCHOOLS.ARCANE,
      tier: sDef?.tier || 1,
      kind: sDef?.kind || 'normal',
      energyCost: sDef?.energyCost || 10,
      location: loc,
      bondLoss,
    };
  });

  return {
    ok: true,
    instanceId,
    mode,
    freeKeepChancePct: clamp(stats.removalFreeKeepChancePct || 0, 0, 0.50),
    candidates,
  };
}

export function useRemovalConsumableItem(runState, instanceId, chosenSkillUid, stats, data, layoutHistory = null) {
  const preview = previewRemovalConsumableItem(runState, instanceId, stats, data);
  if (!preview.ok) return preview;

  const chosen = preview.candidates.find((c) => c.uid === chosenSkillUid);
  if (!chosen) {
    return { ok: false, reason: 'invalid_chosen_skill', reasonText: '所选技能不在本次可移除候选中' };
  }

  const remRes = removeOwnedSkillByUid(runState.skillQueueState, chosenSkillUid, data);
  if (!remRes.ok) return remRes;

  runState.economyState.removedSkillCount = (runState.economyState.removedSkillCount || 0) + 1;

  // Check free-keep preservation chance (`<= 50%` hard cap, Doc 04 §4.4 & Doc 05 §2.7)
  const keepChance = clamp(stats.removalFreeKeepChancePct || 0, 0, 0.50);
  const keptConsumable = runState.rng.removal.chance(keepChance);

  const items = runState.inventoryState.items || [];
  const itemIdx = items.findIndex((it) => it.instanceId === instanceId);
  if (itemIdx >= 0) {
    if (keptConsumable) {
      delete items[itemIdx].cachedRemovalUids;
    } else {
      items.splice(itemIdx, 1);
    }
  }

  // Clear any stale cachedRemovalUids pointing to the deleted card on OTHER scrolls
  for (const other of items) {
    if (Array.isArray(other.cachedRemovalUids) && other.cachedRemovalUids.includes(chosenSkillUid)) {
      delete other.cachedRemovalUids;
    }
  }

  if (layoutHistory) clearLayoutHistory(layoutHistory);

  return {
    ok: true,
    removedSkill: remRes.removedSkill,
    removedCandidateInfo: chosen,
    keptConsumable,
    removedSkillCount: runState.economyState.removedSkillCount,
  };
}

// ==================== Loot List & Mystic Event Resolution ====================

export function computeSkipDraftGoldReward(stats, waveCleared = 1) {
  const flatBase = (Number(stats?.skipDraftGoldFlat) || 15) + Math.floor(Math.max(0, waveCleared - 1) * 0.5);
  const mult = Math.max(0, 1 + (Number(stats?.skipDraftGoldPct) || 0));
  return Math.max(1, Math.round(flatBase * mult));
}

export function openPaidChestInLootList(runState, entryId, stats, rules, data, layoutHistory = null) {
  const list = runState.interwaveContext?.lootList || [];
  const entry = list.find((e) => e.entryId === entryId);
  if (!entry || entry.kind !== 'paid_chest') {
    return { ok: false, reason: 'chest_not_found', reasonText: '找不到该战利品宝箱' };
  }

  const cost = Math.max(0, Number(entry.lockedOpenCostGold) || 20);
  if (runState.economyState.currentGold < cost) {
    return {
      ok: false,
      reason: 'insufficient_gold',
      reasonText: `开启宝箱金币不足（需 ${cost} 金）`,
    };
  }

  // Build eligible item pool reading LIVE `stats.luck`! (Doc 13 §5.2)
  const isRelicChest = entry.chestType === 'relic';
  const candidatesPool = (data?.items || []).filter((it) => {
    if (!it || it.shopExcluded || it.craftOnly || it.craftedOnly) return false;
    if (isRelicChest) {
      return it.category === ITEM_CATEGORIES.RELIC && isRelicEligibleForPool(it, runState, data);
    }
    return it.category !== ITEM_CATEGORIES.RELIC && Object.values(ITEM_CATEGORIES).includes(it.category);
  });

  if (candidatesPool.length === 0) {
    return { ok: false, reason: 'no_eligible_candidates', reasonText: '当前宝箱候选池已无可抽取物品，不扣金币' };
  }

  const luck = Number(stats.luck) || 0;
  const chestTier = Number(entry.chestTier) || 1;

  function weightFn(it) {
    const tier = Number(it.tier) || (it.rarity === 'mythic' ? 5 : it.rarity === 'rare' ? 3 : 1);
    const highBias = clamp(luck * 0.08 + (chestTier - 1) * 0.35, -0.4, 2.5);
    if (tier >= 4) return Math.max(1, 10 * (1 + highBias));
    if (tier === 3) return Math.max(2, 22 * (1 + highBias * 0.5));
    return Math.max(4, 36 * Math.max(0.35, 1 - highBias * 0.2));
  }

  const hasThreeChoice = Boolean(
    rules?.chestThreeChoice ||
      rules?.chestThreePickOne ||
      (runState.inventoryState.items || []).some((it) => {
        if (it.location !== 'backpack' && it.location !== 'stash') return false;
        const d = resolveItemDef(it.defId, data);
        return Boolean(
          d?.chestThreeChoice ||
            d?.chestThreePickOne ||
            d?.passive?.rules?.chestThreeChoice ||
            d?.passive?.rules?.chestThreePickOne ||
            d?.relic?.chestThreeChoice ||
            d?.relic?.chestThreePickOne ||
            d?.tags?.includes('chest_three_choice'),
        );
      }),
  );

  runState.economyState.currentGold -= cost;
  if (layoutHistory) clearLayoutHistory(layoutHistory);

  if (hasThreeChoice) {
    const drawn = runState.rng.lootChest.sampleWeightedWithoutReplacement(candidatesPool, 3, weightFn);
    if (drawn.length === 1) {
      entry.kind = 'opened_pending_item';
      entry.defId = drawn[0].id;
      entry.paidPrice = cost;
      return { ok: true, mode: 'single', entry, paidGold: cost };
    }
    entry.kind = 'chest_three_choice';
    entry.candidateItemDefIds = drawn.map((d) => d.id);
    entry.paidPrice = cost;
    return { ok: true, mode: 'three_choice', entry, paidGold: cost };
  }

  const picked = runState.rng.lootChest.pickWeighted(candidatesPool, weightFn) || candidatesPool[0];
  entry.kind = 'opened_pending_item';
  entry.defId = picked.id;
  entry.paidPrice = cost;

  return { ok: true, mode: 'single', entry, paidGold: cost };
}

export function resolveMysticEventChoice(runState, choicePayload = {}, stats, data, layoutHistory = null) {
  const evt = runState.interwaveContext?.mysticEvent;
  if (!evt || evt.resolved) {
    return { ok: false, reason: 'no_active_mystic_event', reasonText: '本波无未结清的秘境事件' };
  }

  if (!choicePayload || choicePayload.action === 'leave' || choicePayload.choiceId === 'leave') {
    evt.resolved = true;
    return { ok: true, action: 'left_event' };
  }

  if (evt.eventType === 'shrine_inscribe') {
    const insId = choicePayload.inscriptionId;
    const slotId = choicePayload.slotId;
    const insOpt = (evt.optionsSnapshot || []).find((o) => o.inscriptionId === insId);
    if (!insOpt) {
      return { ok: false, reason: 'invalid_inscription', reasonText: '无效的铭刻词条选项' };
    }
    const targetSlot = (runState.skillQueueState.activeSlotStack || []).find((s) => s.slotId === slotId);
    if (!targetSlot) {
      return { ok: false, reason: 'slot_not_found', reasonText: '请选择一个目标充能槽' };
    }
    if (targetSlot.slotKind === 'temporary') {
      return { ok: false, reason: 'temp_slot_forbidden', reasonText: '临时技能栏不可挂载秘境铭刻' };
    }
    const prevInscription = targetSlot.shrineInscription || null;
    targetSlot.shrineInscription = {
      inscriptionId: insOpt.inscriptionId,
      name: insOpt.name,
      modifiers: insOpt.modifiers || [],
      chargeSkillRechargeMult: insOpt.chargeSkillRechargeMult,
    };
    evt.resolved = true;
    if (layoutHistory) clearLayoutHistory(layoutHistory);
    return { ok: true, action: 'inscribed', slotId, inscription: targetSlot.shrineInscription, overwritten: prevInscription };
  }

  if (evt.eventType === 'scroll_rubbing') {
    const cId = choicePayload.choiceId;
    const opt = (evt.optionsSnapshot || []).find((o) => o.choiceId === cId);
    if (!opt) {
      return { ok: false, reason: 'invalid_rubbing_choice', reasonText: '无效的残卷拓印选项' };
    }

    if (cId === 'resonance') {
      const candidates = opt.candidateSkillIds || [];
      const chosenId =
        choicePayload.skillId && candidates.includes(choicePayload.skillId)
          ? choicePayload.skillId
          : candidates[0];
      if (!chosenId) return { ok: false, reason: 'empty_resonance_pool' };
      const added = enqueueNewSkill(runState.skillQueueState, chosenId, data);
      evt.resolved = true;
      if (layoutHistory) clearLayoutHistory(layoutHistory);
      return { ok: true, action: 'resonance_picked', addedSkill: added };
    }

    if (cId === 'blood_sacrifice') {
      const candidates = opt.candidateSkillIds || [];
      const chosenId =
        choicePayload.skillId && candidates.includes(choicePayload.skillId)
          ? choicePayload.skillId
          : candidates[0];
      if (!chosenId) return { ok: false, reason: 'empty_blood_pool' };
      const curBaseHp = Math.max(1, Math.round(runState.characterState.interwaveBaseHp || 1));
      const hpCost = Math.floor(curBaseHp * 0.25);
      // Non-lethal >= 1 HP directly applied to `interwaveBaseHp` (Doc 14 §5.2 & §6.2)
      runState.characterState.interwaveBaseHp = Math.max(1, curBaseHp - hpCost);
      const added = enqueueNewSkill(runState.skillQueueState, chosenId, data);
      evt.resolved = true;
      if (layoutHistory) clearLayoutHistory(layoutHistory);
      return {
        ok: true,
        action: 'blood_sacrifice_picked',
        hpAfter: runState.characterState.interwaveBaseHp,
        addedSkill: added,
      };
    }

    if (cId === 'equivalent_trade') {
      const removeUid = choicePayload.removeSkillUid;
      const nonDerived = (runState.skillQueueState.ownedSkills || []).filter((s) => !s.isDerived);
      if (nonDerived.length <= 1) {
        return { ok: false, reason: 'min_one_skill_required', reasonText: '持有技能不足，无法执行等价易卷' };
      }
      const targetCard = nonDerived.find((s) => s.uid === removeUid);
      if (!targetCard) {
        return { ok: false, reason: 'skill_not_found', reasonText: '请选择要献祭替换的白/绿阶技能' };
      }
      const oldDef = resolveSkillDef(targetCard.defId, data);
      if ((oldDef?.tier || 1) > 2) {
        return { ok: false, reason: 'tier_too_high', reasonText: '等价易卷仅限移除白阶或绿阶技能' };
      }

      const nextTier = Math.min(5, (oldDef?.tier || 1) + 1);
      const newIds = drawSkillCandidates(runState.rng.event, data, {
        count: 1,
        fixedTier: nextTier,
        dominantSchool: oldDef?.school !== SKILL_SCHOOLS.ARCANE ? oldDef?.school : null,
      });
      if (newIds.length === 0) {
        return { ok: false, reason: 'no_higher_tier_skill' };
      }

      removeOwnedSkillByUid(runState.skillQueueState, removeUid, data);
      // Counts toward `removedSkillCount` WITHOUT incrementing `removalBoughtCount`! (Doc 14 §6.2)
      runState.economyState.removedSkillCount = (runState.economyState.removedSkillCount || 0) + 1;
      const added = enqueueNewSkill(runState.skillQueueState, newIds[0], data);
      evt.resolved = true;
      if (layoutHistory) clearLayoutHistory(layoutHistory);
      return { ok: true, action: 'equivalent_traded', removedUid: removeUid, addedSkill: added };
    }
  }

  if (evt.eventType === 'gem_dissolve') {
    const cId = choicePayload.choiceId;
    if (cId === 'extract') {
      const sIdx = Number(choicePayload.socketIndex);
      const extRes = extractSocketedGem(
        runState.inventoryState,
        sIdx,
        data,
        choicePayload.preferredPlacement || null,
        layoutHistory,
      );
      if (!extRes.ok) {
        // Preserves event opportunity when bag & stash are full! (Doc 14 §6.2 & Doc 18 §3.3)
        return extRes;
      }
      evt.resolved = true;
      return { ok: true, action: 'gem_extracted', gem: extRes.gem, destination: extRes.destination };
    }

    if (cId === 'gift') {
      const opt = (evt.optionsSnapshot || []).find((o) => o.choiceId === 'gift');
      const gemDefId = opt?.giftGemDefId || (data?.items || []).find((i) => i.category === ITEM_CATEGORIES.GEM)?.id;
      const gemDef = resolveItemDef(gemDefId, data) || { id: gemDefId, category: 'gem', shape: [[0, 0]] };

      const bpSpot = findFirstFreePlacement(runState.inventoryState, 'backpack', gemDef, {}, data);
      const stSpot = bpSpot ? null : findFirstFreePlacement(runState.inventoryState, 'stash', gemDef, {}, data);
      const spot = bpSpot ? { location: 'backpack', ...bpSpot } : stSpot ? { location: 'stash', ...stSpot } : null;

      evt.resolved = true;
      if (layoutHistory) clearLayoutHistory(layoutHistory);

      if (spot) {
        const ord = runState.inventoryState.nextInstanceOrder++;
        const newGem = {
          instanceId: `inst_evt_${ord}`,
          defId: gemDef.id,
          category: 'gem',
          acquiredOrder: ord,
          paidPrice: 0,
          craftLocked: false,
          totalExp: 1,
          location: spot.location,
          gridX: spot.gridX,
          gridY: spot.gridY,
          rotation: 0,
        };
        runState.inventoryState.items.push(newGem);
        return { ok: true, action: 'gem_gifted_to_grid', gem: newGem };
      }

      // Full inventory fallback: append to lootList as free_pending_item (Doc 18 §3.3)
      const entry = {
        entryId: `loot_evt_gem_w${evt.eventNodeWave}`,
        kind: 'free_pending_item',
        defId: gemDef.id,
        paidPrice: 0,
      };
      runState.interwaveContext.lootList.push(entry);
      return { ok: true, action: 'gem_gifted_to_loot_list', lootEntry: entry };
    }
  }

  return { ok: false, reason: 'unhandled_event_choice' };
}

// ==================== 2-Stage Start-Next-Wave Validation (Doc 14 §4.2 & Doc 18 §3.4) ====================

export function validateStartNextWave(runState, data, uiContext = {}) {
  const hardErrors = [];

  if (uiContext.hasDraggedItem) {
    hardErrors.push({
      code: 'dragged_item_in_hand',
      focusArea: 'backpack',
      message: '手上仍有未落位的物品，请先完成放置或按 Esc 放回',
    });
  }

  if (uiContext.hasPendingBookPick) {
    hardErrors.push({
      code: 'pending_skill_book_pick',
      focusArea: 'skillBookShelf',
      message: '尚有已付费技能书未完成三选一领牌',
    });
  }

  const permSlots = (runState.skillQueueState?.activeSlotStack || []).filter((s) => s.slotKind !== 'temporary');
  if (permSlots.length < 1 || permSlots.length > GAME_CONFIG.MAX_PERMANENT_SLOTS) {
    hardErrors.push({
      code: 'invalid_permanent_slot_count',
      focusArea: 'queue',
      message: `常驻充能槽数量须在 1～${GAME_CONFIG.MAX_PERMANENT_SLOTS} 之间`,
    });
  }

  const deployedWeapons = (runState.inventoryState?.items || []).filter((it) => {
    if (it.location !== 'backpack') return false;
    const def = resolveItemDef(it.defId, data);
    return (it.category || def?.category) === ITEM_CATEGORIES.WEAPON;
  });
  if (deployedWeapons.length < 1) {
    hardErrors.push({
      code: 'no_deployed_weapon',
      focusArea: 'backpack',
      message: '需在背包已解锁格内至少部署 1 把可攻击武器（暂存区不生效）',
    });
  }

  const nonDerivedOwned = (runState.skillQueueState?.ownedSkills || []).filter((s) => {
    if (s.isDerived) return false;
    const d = resolveSkillDef(s.defId, data);
    return !isDerivedSkillDef(d);
  });
  if (nonDerivedOwned.length < 1) {
    hardErrors.push({
      code: 'no_non_derived_skill',
      focusArea: 'queue',
      message: '至少需要持有 1 张非衍生可循环技能',
    });
  }

  // Stage 2: Prioritized Unclaimed Loot & Event Warnings
  const lootList = runState.interwaveContext?.lootList || [];
  const unplacedItems = lootList.filter(
    (e) => e.kind === 'opened_pending_item' || e.kind === 'chest_three_choice',
  );
  const freePendingItems = lootList.filter((e) => e.kind === 'free_pending_item');
  const unclaimedDrafts = lootList.filter((e) => e.kind === 'free_skill_draft');
  const unopenedChests = lootList.filter((e) => e.kind === 'paid_chest');
  const warnings = [];

  if (unplacedItems.length > 0) {
    warnings.push({
      priority: 1,
      severity: 'critical',
      code: 'paid_unplaced_loot_items',
      count: unplacedItems.length,
      message: `尚有 ${unplacedItems.length} 件已付费开出但未放入背包/暂存区的物品！`,
    });
  }
  if (freePendingItems.length > 0) {
    warnings.push({
      priority: 2,
      severity: 'warning',
      code: 'free_unplaced_loot_items',
      count: freePendingItems.length,
      message: `尚有 ${freePendingItems.length} 件免费战利品未放入网格`,
    });
  }
  if (unclaimedDrafts.length > 0) {
    warnings.push({
      priority: 3,
      severity: 'warning',
      code: 'unclaimed_free_draft',
      count: unclaimedDrafts.length,
      message: '尚有未处理的本波免费技能三选一（可领牌或跳过换金）',
    });
  }
  if (unopenedChests.length > 0) {
    warnings.push({
      priority: 4,
      severity: 'info',
      code: 'unopened_paid_chests',
      count: unopenedChests.length,
      message: `尚有 ${unopenedChests.length} 只付费战利品宝箱未开启`,
    });
  }

  return {
    canStartImmediately: hardErrors.length === 0 && warnings.length === 0,
    passedHardChecks: hardErrors.length === 0,
    requiresUnclaimedConfirm: hardErrors.length === 0 && warnings.length > 0,
    hardErrors,
    warnings,
  };
}

/**
 * 3-Phase Acyclic Stat Aggregation, 7-Layer Orthogonal Damage Pipeline,
 * Dual-Axis Cooldown & Dynamic Removal Pricing (Docs 04, 05, 06, 09, 11, 12, 16)
 */

import {
  GAME_CONFIG,
  DEFAULT_BASE_STATS,
  ITEM_CATEGORIES,
  WEAPON_LOCAL_STATS,
  SLOT_LOCAL_STATS,
  clamp,
  gemLevelFromExp,
} from '../core/contracts.js';

const FLAG_STATS = new Set(['disableAutoCharge', 'disableAttackCharge']);

const DISCRETE_STATS = new Set([
  'activeSlotCount',
  'projCountBonus',
  'pierceBonus',
  'bounceBonus',
  'maxSummonCapBonus',
  'freeRerollsPerWave',
  'removalCandidateBonus',
  'triggerBudgetBonus',
]);

const RUNTIME_SOURCES = new Set([
  'currentGold',
  'currentShield',
  'missingHpPct',
  'ownedSkillCount',
  'removedSkillCount',
  'activeSynergyCount',
  'activeSummonCount',
]);

const OUTPUT_STATS = new Set([
  'attackPower', 'spellPower', 'critRatePct', 'critDmgPct', 'overCritToDmgRatio',
  'physPenFlat', 'physPenPct', 'magicPenFlat', 'magicPenPct', 'allPenPct',
  'allDmgPct', 'physDmgPct', 'magicDmgPct', 'trueDmgPct',
  'fireDmgPct', 'frostDmgPct', 'lightningDmgPct', 'venomDmgPct', 'voidDmgPct', 'astralDmgPct',
  'directDmgPct', 'dotDmgPct', 'bleedDmgPct', 'burnDmgPct', 'poisonDmgPct', 'reflectDmgPct',
  'weaponDmgPct', 'skillDmgPct', 'summonDmgPct', 'meleeDmgPct', 'projDmgPct', 'aoeDmgPct',
  'mobDmgPct', 'eliteBossDmgPct', 'vsShieldedDmgPct', 'vsDebuffedDmgPct', 'executeDmgPct',
]);

// Fallback Doc 12 §2 gem stat table if data.gemMap omits explicit modifiers
const FALLBACK_GEM_BONUSES = Object.freeze({
  reality: { stat: 'allPenPct', op: 'flat', perLevel: 0.03 },
  vitality: { stat: 'maxHp', op: 'incPct', perLevel: 0.06 },
  steadfast: { stat: 'armor', op: 'flat', perLevel: 6 },
  time: { stat: 'cdHastePct', op: 'flat', perLevel: 0.04 },
  space: { stat: 'dodgePct', op: 'flat', perLevel: 0.03 },
  energy: { stat: 'autoCharge', op: 'flat', perLevel: 0.3 },
  soul: { stat: 'attackPower', op: 'flat', perLevel: 2 },
  greed: { stat: 'goldGainPct', op: 'flat', perLevel: 0.06 },
  annihilation: { stat: 'magicDmgPct', op: 'flat', perLevel: 0.05 },
});

// Fallback Doc 12 §4 gem synergy requirements
const FALLBACK_GEM_SYNERGIES = Object.freeze([
  { id: 'G01', name: '时间淘金者', req: { space: 1, greed: 1 } },
  { id: 'G02', name: '坚定步伐', req: { vitality: 1, steadfast: 1 } },
  { id: 'G03', name: '欲望渴求', req: { soul: 1, energy: 1 } },
  { id: 'G04', name: '灵魂爬食者', req: { soul: 1, reality: 1 } },
  { id: 'G05', name: '万象归甲', req: { steadfast: 1, annihilation: 1 } },
  { id: 'G06', name: '贪心小鬼', req: { greed: 1, energy: 1 } },
  { id: 'G07', name: '真实倾泻', req: { reality: 1, energy: 1 } },
  { id: 'G08', name: '生生不息', req: { vitality: 3, time: 2 } },
  { id: 'G09', name: '羊灵声息', req: { space: 3, vitality: 2 } },
  { id: 'G10', name: '贪婪时间', req: { greed: 3, time: 2 } },
  { id: 'G11', name: '活力充沛', req: { vitality: 3, energy: 2 } },
  { id: 'G12', name: '真实魂魄', req: { soul: 3, reality: 2 } },
  { id: 'G13', name: '世界湮灭', req: { reality: 3, annihilation: 2 } },
  { id: 'G14', name: '攻守自如', req: { steadfast: 5, energy: 3 } },
  { id: 'G15', name: '时间扭曲者', req: { time: 5, space: 3 } },
  { id: 'G16', name: '虚无创造官', req: { space: 5, annihilation: 3 } },
  { id: 'G17', name: '窃贼大师', req: { greed: 5, vitality: 3 } },
  { id: 'G18', name: '永世长存', req: { steadfast: 5, time: 3 } },
  { id: 'G19', name: '无上仲裁官', req: { annihilation: 5, energy: 3 } },
  { id: 'G20', name: '永生', req: { vitality: 6, soul: 4 } },
  { id: 'G21', name: '饕餮魔王', req: { greed: 6, steadfast: 4 } },
  { id: 'G22', name: '冥王', req: { soul: 6, energy: 4 } },
  { id: 'G23', name: '异度之旅', req: { energy: 4, space: 3, annihilation: 3 } },
]);

/**
 * Extracts normalized { modifiers, conversions, rules, triggers, deckMods, temporarySlots }
 * from any HeroDef, RelicDef, ItemDef, BondTierDef, or GemSynergyDef regardless of nesting.
 */
export function extractPassiveSpec(def) {
  if (!def || typeof def !== 'object') {
    return { modifiers: [], conversions: [], rules: null, triggers: [], deckMods: [], temporarySlots: null };
  }
  const containers = [def];
  if (def.passive && typeof def.passive === 'object') containers.push(def.passive);
  if (def.talent && typeof def.talent === 'object') {
    containers.push(def.talent);
    if (def.talent.passive && typeof def.talent.passive === 'object') {
      containers.push(def.talent.passive);
    }
  }
  if (def.relic && typeof def.relic === 'object') {
    containers.push(def.relic);
    if (def.relic.passive && typeof def.relic.passive === 'object') {
      containers.push(def.relic.passive);
    }
  }

  const seenModArrays = new Set();
  const seenConvArrays = new Set();
  const seenTrigArrays = new Set();
  const modifiers = [];
  const conversions = [];
  const triggers = [];
  const mergedRules = {
    canDotCrit: false,
    canReflectCrit: false,
    chestThreeChoice: false,
    chestThreePickOne: false,
    bookQuotaBonus: [0, 0, 0, 0, 0],
    moreDamage: [],
  };
  let hasAnyRule = false;
  let deckMods = [];
  let temporarySlots = null;

  for (const c of containers) {
    if (Array.isArray(c.modifiers) && !seenModArrays.has(c.modifiers)) {
      seenModArrays.add(c.modifiers);
      modifiers.push(...c.modifiers);
    }
    if (Array.isArray(c.conversions) && !seenConvArrays.has(c.conversions)) {
      seenConvArrays.add(c.conversions);
      conversions.push(...c.conversions);
    }
    if (Array.isArray(c.triggers) && !seenTrigArrays.has(c.triggers)) {
      seenTrigArrays.add(c.triggers);
      triggers.push(...c.triggers);
    }
    if (Array.isArray(c.deckMods) && c.deckMods.length > 0 && deckMods.length === 0) {
      deckMods = c.deckMods;
    }
    if (c.temporarySlots && !temporarySlots) {
      temporarySlots = c.temporarySlots;
    }
    if (c.chestThreeChoice || c.chestThreePickOne) {
      mergedRules.chestThreeChoice = true;
      mergedRules.chestThreePickOne = true;
      hasAnyRule = true;
    }
    if (c.rules && typeof c.rules === 'object') {
      hasAnyRule = true;
      if (c.rules.canDotCrit) mergedRules.canDotCrit = true;
      if (c.rules.canReflectCrit) mergedRules.canReflectCrit = true;
      if (c.rules.chestThreeChoice || c.rules.chestThreePickOne) {
        mergedRules.chestThreeChoice = true;
        mergedRules.chestThreePickOne = true;
      }
      if (Array.isArray(c.rules.bookQuotaBonus)) {
        for (let i = 0; i < 5; i++) {
          mergedRules.bookQuotaBonus[i] += Number(c.rules.bookQuotaBonus[i]) || 0;
        }
      }
      if (Array.isArray(c.rules.moreDamage)) {
        mergedRules.moreDamage.push(...c.rules.moreDamage);
      }
    }
  }

  return {
    modifiers,
    conversions,
    rules: hasAnyRule ? mergedRules : null,
    triggers,
    deckMods,
    temporarySlots,
  };
}

export function resolveHeroDef(heroId, data) {
  if (!heroId || !data) return null;
  if (data.heroMap && data.heroMap[heroId]) return data.heroMap[heroId];
  if (Array.isArray(data.heroes)) return data.heroes.find((h) => h.id === heroId) || null;
  return null;
}

export function resolveItemDef(defId, data) {
  if (!defId || !data) return null;
  const aliased = data.idAliases?.[defId] || defId;
  if (data.itemMap && data.itemMap[aliased]) return data.itemMap[aliased];
  if (Array.isArray(data.items)) return data.items.find((it) => it.id === aliased) || null;
  return null;
}

export function resolveGemType(itemInstance, itemDef, data) {
  if (itemInstance?.gemType) return itemInstance.gemType;
  if (itemDef?.gemType) return itemDef.gemType;
  const rawId = String(itemInstance?.defId || itemDef?.id || '');
  for (const key of Object.keys(FALLBACK_GEM_BONUSES)) {
    if (rawId === key || rawId.endsWith(`.${key}`) || rawId.endsWith(`_${key}`) || rawId.includes(`gem_${key}`)) {
      return key;
    }
  }
  if (data?.gemMap) {
    for (const [k, g] of Object.entries(data.gemMap)) {
      if (g?.itemDefId === rawId || g?.itemId === rawId || g?.id === rawId) return g.type || g.gemType || k;
    }
  }
  return null;
}

export function getGemModifierForLevel(gemType, level, data) {
  const lv = clamp(Math.floor(Number(level) || 1), 1, GAME_CONFIG.GEM_MAX_LEVEL);
  const gemDef =
    data?.gemMap?.[gemType] ||
    (Array.isArray(data?.gems) ? data.gems.find((g) => (g.type || g.gemType || g.id) === gemType) : null);

  if (gemDef) {
    if (Array.isArray(gemDef.modifiersByLevel) && gemDef.modifiersByLevel[lv - 1]) {
      const m = gemDef.modifiersByLevel[lv - 1];
      return Array.isArray(m) ? m : [m];
    }
    if (gemDef.levels && gemDef.levels[lv]) {
      const entry = gemDef.levels[lv];
      if (Array.isArray(entry.modifiers)) return entry.modifiers;
      if (entry.stat) return [{ stat: entry.stat, op: entry.op || 'flat', value: entry.value, scope: 'global' }];
    }
    const lvValues = gemDef.levelValues || gemDef.values;
    if (Array.isArray(lvValues) && gemDef.stat) {
      return [{ stat: gemDef.stat, op: gemDef.op || 'flat', value: lvValues[lv - 1], scope: 'global' }];
    }
    if (gemDef.perLevelModifier || (gemDef.stat && typeof gemDef.perLevel === 'number')) {
      const base = gemDef.perLevelModifier || gemDef;
      return [{
        stat: base.stat,
        op: base.op || 'flat',
        value: (base.value ?? base.perLevel) * lv,
        scope: 'global',
      }];
    }
  }

  const fb = FALLBACK_GEM_BONUSES[gemType];
  if (!fb) return [];
  return [{
    stat: fb.stat,
    op: fb.op,
    value: Math.round(fb.perLevel * lv * 10000) / 10000,
    scope: 'global',
  }];
}

/**
 * Resolves socketed gem level sums and active gem synergies (Doc 12 §3–4).
 */
export function resolveActiveGemSynergies(items, data, modeId = 'standard_15') {
  const levelSums = {};
  let totalSocketLevels = 0;
  const socketedGems = [];

  for (const item of items || []) {
    if (item.location !== 'socket') continue;
    const itemDef = resolveItemDef(item.defId, data);
    const gemType = resolveGemType(item, itemDef, data);
    if (!gemType) continue;
    const level = gemLevelFromExp(item.totalExp ?? 1);
    levelSums[gemType] = (levelSums[gemType] || 0) + level;
    totalSocketLevels += level;
    socketedGems.push({ instanceId: item.instanceId, socketIndex: item.socketIndex, gemType, level, totalExp: item.totalExp ?? 1 });
  }

  const synergyDefs =
    Array.isArray(data?.gemSynergies) && data.gemSynergies.length > 0
      ? data.gemSynergies
      : FALLBACK_GEM_SYNERGIES;

  const allowedSet =
    modeId === 'm2_10' && Array.isArray(data?.m2GemSynergyIds) && data.m2GemSynergyIds.length > 0
      ? new Set(data.m2GemSynergyIds)
      : modeId === 'm2_10'
        ? new Set(['G01', 'G02', 'G03', 'G07', 'G08', 'G13'])
        : null;

  const activeIds = [];
  const activeDefs = [];

  for (const syn of synergyDefs) {
    const synId = syn.id || syn.synergyId;
    if (allowedSet && !allowedSet.has(synId)) continue;

    let reqMap = syn.requirements || syn.req || null;
    if (Array.isArray(reqMap)) {
      const m = {};
      for (const r of reqMap) {
        const gt = r.gemType || r.type || r.gem;
        if (gt) m[gt] = r.minLevel ?? r.level ?? 1;
      }
      reqMap = m;
    }
    if (!reqMap) {
      const fb = FALLBACK_GEM_SYNERGIES.find((x) => x.id === synId);
      reqMap = fb?.req || null;
    }
    if (!reqMap) continue;

    let ok = true;
    for (const [gt, minLv] of Object.entries(reqMap)) {
      if ((levelSums[gt] || 0) < minLv) {
        ok = false;
        break;
      }
    }
    if (ok) {
      activeIds.push(synId);
      activeDefs.push(syn);
    }
  }

  return {
    socketedGems,
    levelSums,
    totalSocketLevels,
    activeIds,
    activeDefs,
  };
}

/**
 * Detects conflicting `lockSourceTo` values across primary hero + soul-link talents (Doc 06 §4.2, Doc 09 §3).
 */
export function detectSoulLinkConflicts(heroIdsOrDefs, data = null) {
  const entries = [];
  for (const item of heroIdsOrDefs || []) {
    if (!item) continue;
    const heroDef = typeof item === 'string' ? resolveHeroDef(item, data) : item;
    if (!heroDef) continue;
    const passive = extractPassiveSpec(heroDef);
    for (const conv of passive.conversions) {
      if (conv && typeof conv.lockSourceTo === 'number') {
        entries.push({
          heroId: heroDef.id || 'unknown',
          heroName: heroDef.name || heroDef.id || '未知角色',
          stat: conv.source,
          lockValue: conv.lockSourceTo,
          conversionId: conv.id,
        });
      }
    }
  }

  const byStat = new Map();
  for (const e of entries) {
    if (!byStat.has(e.stat)) byStat.set(e.stat, []);
    byStat.get(e.stat).push(e);
  }

  const conflicts = [];
  for (const [stat, list] of byStat.entries()) {
    const distinctValues = new Set(list.map((x) => x.lockValue));
    if (distinctValues.size > 1) {
      conflicts.push({
        stat,
        lockValues: Array.from(distinctValues),
        sources: list,
        message: `属性 [${stat}] 存在冲突锁定值：${list.map((s) => `${s.heroName}(锁为 ${s.lockValue})`).join(' vs ')}`,
      });
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
}

function createStatBuckets(baseStats) {
  const buckets = {};
  for (const [key, defVal] of Object.entries(DEFAULT_BASE_STATS)) {
    const bVal = baseStats && typeof baseStats[key] === 'number' ? baseStats[key] : defVal;
    buckets[key] = {
      base: bVal,
      flat: 0,
      growth: 0,
      incPct: 0,
      moreList: [],
      convertedFlat: 0,
      convertedIncPct: 0,
      flag: false,
      sources: [],
    };
  }
  buckets.disableAutoCharge = {
    base: 0, flat: 0, growth: 0, incPct: 0, moreList: [], convertedFlat: 0, convertedIncPct: 0, flag: false, sources: [],
  };
  buckets.disableAttackCharge = {
    base: 0, flat: 0, growth: 0, incPct: 0, moreList: [], convertedFlat: 0, convertedIncPct: 0, flag: false, sources: [],
  };
  return buckets;
}

function evalBucketValue(key, bucket) {
  if (FLAG_STATS.has(key)) {
    return bucket.flag;
  }
  const basePlusFlat = bucket.base + bucket.flat + bucket.growth + bucket.convertedFlat;
  const incSum = bucket.incPct + bucket.convertedIncPct;
  // Floor on incPct multiplier: 0 for general stats (safety clamps run in Phase 3)
  const incMult = Math.max(0, 1 + incSum);
  let val = basePlusFlat * incMult;
  for (let i = 0; i < bucket.moreList.length; i++) {
    val *= Math.max(0, 1 + bucket.moreList[i]);
  }
  if (DISCRETE_STATS.has(key)) {
    return Math.round(val);
  }
  return val;
}

/**
 * 3-Phase Acyclic Character Stat Aggregation (Doc 05 §3.1 & Doc 06 §4).
 */
export function computeCharacterStats(context = {}, data = null) {
  const {
    primaryHeroId = null,
    soulLinkHeroIds = [],
    baseStatsOverride = null,
    metaSnapshot = null,
    items = [],
    starLinks = null,
    skillBonds = null,
    growthLedger = null,
    statGrowthTotals = null,
    specialMonsterBonuses = [],
    activeTimedBuffs = [],
    runtimeResources = {},
    modeId = 'standard_15',
  } = context;

  const primaryHero = primaryHeroId ? resolveHeroDef(primaryHeroId, data) : null;
  const mergedBaseStats = {
    ...DEFAULT_BASE_STATS,
    ...(primaryHero?.baseStats || {}),
    ...(baseStatsOverride || {}),
  };

  const buckets = createStatBuckets(mergedBaseStats);
  const conversions = [];
  const mergedRules = {
    canDotCrit: false,
    canReflectCrit: false,
    chestThreeChoice: false,
    chestThreePickOne: false,
    bookQuotaBonus: [0, 0, 0, 0, 0],
    moreDamage: [],
  };

  // Track permanent-slot-expansion penalties so temporary slots exclude them (Doc 04 §3.2.1 & Doc 05 §2.5)
  const slotExpansionPenalties = {
    slotEnergyCostPct: 0,
    disableAutoCharge: false,
    disableAttackCharge: false,
  };

  let deployedModuleCount = 0;
  let hasLock1HpTalent = false;

  function applyGlobalModifier(mod, sourceLabel, isFromSlotModule = false) {
    if (!mod || typeof mod !== 'object') return;
    if (mod.scope && mod.scope !== 'global') return;
    const stat = mod.stat;
    if (stat === 'slotDmgPct') return; // Never allowed globally per Doc 06 §4.1
    if (!buckets[stat]) return;

    const bucket = buckets[stat];
    const op = mod.op || 'flat';
    const val = Number(mod.value) || 0;

    if (op === 'flag' || FLAG_STATS.has(stat)) {
      if (val === 1 || mod.value === true) {
        bucket.flag = true;
        bucket.sources.push({ source: sourceLabel, op: 'flag', value: 1 });
        if (isFromSlotModule) {
          slotExpansionPenalties[stat] = true;
        }
      }
      return;
    }

    if (op === 'flat') {
      bucket.flat += val;
      if (isFromSlotModule && stat === 'slotEnergyCostPct' && val > 0) {
        slotExpansionPenalties.slotEnergyCostPct += val;
      }
    } else if (op === 'incPct') {
      bucket.incPct += val;
    } else if (op === 'morePct') {
      bucket.moreList.push(val);
    }
    bucket.sources.push({ source: sourceLabel, op, value: val });
  }

  function mergeRules(rulesObj) {
    if (!rulesObj) return;
    if (rulesObj.canDotCrit) mergedRules.canDotCrit = true;
    if (rulesObj.canReflectCrit) mergedRules.canReflectCrit = true;
    if (rulesObj.chestThreeChoice || rulesObj.chestThreePickOne) {
      mergedRules.chestThreeChoice = true;
      mergedRules.chestThreePickOne = true;
    }
    if (Array.isArray(rulesObj.bookQuotaBonus)) {
      for (let i = 0; i < 5; i++) {
        mergedRules.bookQuotaBonus[i] += Number(rulesObj.bookQuotaBonus[i]) || 0;
      }
    }
    if (Array.isArray(rulesObj.moreDamage)) {
      mergedRules.moreDamage.push(...rulesObj.moreDamage);
    }
  }

  function registerPassive(def, sourceLabel, opts = {}) {
    const spec = extractPassiveSpec(def);
    for (const m of spec.modifiers) {
      applyGlobalModifier(m, sourceLabel, opts.isFromSlotModule);
    }
    for (const c of spec.conversions) {
      conversions.push({ ...c, _sourceLabel: sourceLabel, _isCoreHeroTalent: Boolean(opts.isCoreHeroTalent) });
      if (opts.isCoreHeroTalent && c.source === 'maxHp' && c.lockSourceTo === 1) {
        hasLock1HpTalent = true;
      }
    }
    mergeRules(spec.rules);
  }

  // 1. Meta Astrolabe Snapshot
  if (metaSnapshot && !metaSnapshot.astrolabeDisabled && Array.isArray(metaSnapshot.injectedModifiers)) {
    for (const m of metaSnapshot.injectedModifiers) {
      applyGlobalModifier(m, m.sourceId || 'meta:astrolabe');
    }
  }

  // 2. Primary Hero + Dual Soul-Link Talents
  const activeHeroIds = [primaryHeroId, ...(soulLinkHeroIds || [])].filter(Boolean);
  const seenHeroIds = new Set();
  for (const hId of activeHeroIds) {
    if (seenHeroIds.has(hId)) continue;
    seenHeroIds.add(hId);
    const hDef = resolveHeroDef(hId, data);
    if (hDef) {
      if (typeof hDef.baseSlots === 'number' && hId === primaryHeroId) {
        buckets.activeSlotCount.base = hDef.baseSlots;
      }
      registerPassive(hDef, `talent:${hId}`, { isCoreHeroTalent: true });
    }
  }

  // 3. Items: Deployed Backpack Equipment + Relics (Backpack & Stash) + Socketed Gems (3 Sockets ONLY)
  for (const item of items || []) {
    const itemDef = resolveItemDef(item.defId, data);
    const category = item.category || itemDef?.category;

    if (category === ITEM_CATEGORIES.RELIC) {
      // Relics are active in BOTH backpack and stash (Doc 07 §2.1)
      if (item.location === 'backpack' || item.location === 'stash') {
        if (itemDef) {
          registerPassive(itemDef, `relic:${item.instanceId}`);
        }
      }
      continue;
    }

    if (category === ITEM_CATEGORIES.GEM) {
      // Gems ONLY take effect when inlaid in the 3 side sockets (Doc 07 §2.1 & Doc 12 §2)
      if (item.location === 'socket') {
        const gemType = resolveGemType(item, itemDef, data);
        const lv = gemLevelFromExp(item.totalExp ?? 1);
        const gemMods = getGemModifierForLevel(gemType, lv, data);
        for (const gm of gemMods) {
          applyGlobalModifier(gm, `gem:${item.instanceId}:lv${lv}`);
        }
      }
      continue;
    }

    // Weapons, SlotModules, Accessories only take effect when deployed in backpack
    if (item.location === 'backpack') {
      const isMod = category === ITEM_CATEGORIES.SLOT_MODULE;
      if (isMod) {
        deployedModuleCount += 1;
      }
      if (itemDef) {
        registerPassive(itemDef, `item:${item.instanceId}`, { isFromSlotModule: isMod });
      }
    }
  }

  // Each deployed slot module adds +1 permanent active slot (capped in Phase 3 at 6)
  if (deployedModuleCount > 0) {
    applyGlobalModifier(
      { stat: 'activeSlotCount', op: 'flat', value: deployedModuleCount, scope: 'global' },
      'backpack:slotModules',
    );
  }

  // 4. Star-Link Global Bonuses (e.g., 留白护符 emptyCell -> armor)
  if (starLinks && Array.isArray(starLinks.globalModifiers)) {
    for (const sm of starLinks.globalModifiers) {
      applyGlobalModifier(sm, sm.sourceId || 'starLink:global');
    }
  }

  // 5. Active Gem Synergies (3-socket level sums)
  const gemSynergyState = resolveActiveGemSynergies(items, data, modeId);
  const handledBuiltInSynergyMods = new Set();
  for (const synDef of gemSynergyState.activeDefs) {
    const synId = synDef.id || synDef.synergyId;
    const spec = extractPassiveSpec(synDef);
    if (spec.modifiers.length > 0 || spec.conversions.length > 0 || spec.rules) {
      registerPassive(synDef, `gemSynergy:${synId}`);
      handledBuiltInSynergyMods.add(synId);
    }
  }
  // Ensure built-in Doc 12 §4 passive/dynamic stat bonuses always work even if data omits explicit conversion objects
  for (const synId of gemSynergyState.activeIds) {
    if (synId === 'G01' && !handledBuiltInSynergyMods.has('G01')) {
      applyGlobalModifier({ stat: 'goldGainPct', op: 'flat', value: 0.12, scope: 'global' }, 'gemSynergy:G01');
    } else if (synId === 'G02' && !handledBuiltInSynergyMods.has('G02')) {
      applyGlobalModifier({ stat: 'maxHp', op: 'flat', value: 20, scope: 'global' }, 'gemSynergy:G02');
      applyGlobalModifier({ stat: 'armor', op: 'flat', value: 6, scope: 'global' }, 'gemSynergy:G02');
    } else if (synId === 'G05') {
      // Dynamic: +2 armor per total socketed gem level (if not already injected as dynamic modifier by data)
      if (!handledBuiltInSynergyMods.has('G05')) {
        applyGlobalModifier(
          { stat: 'armor', op: 'flat', value: gemSynergyState.totalSocketLevels * 2, scope: 'global' },
          'gemSynergy:G05',
        );
      }
    } else if (synId === 'G06' && !handledBuiltInSynergyMods.has('G06')) {
      conversions.push({
        id: 'g06_gold_greed',
        phase: 1,
        source: 'currentGold',
        perSource: 50,
        target: 'goldGainPct',
        targetOp: 'flat',
        ratio: 0.05,
        maxBonusCap: 0.20,
        _sourceLabel: 'gemSynergy:G06',
      });
    } else if (synId === 'G07' && !handledBuiltInSynergyMods.has('G07')) {
      applyGlobalModifier({ stat: 'allPenPct', op: 'flat', value: 0.12, scope: 'global' }, 'gemSynergy:G07');
    } else if (synId === 'G09' && !handledBuiltInSynergyMods.has('G09')) {
      applyGlobalModifier({ stat: 'damageReductionPct', op: 'flat', value: 0.12, scope: 'global' }, 'gemSynergy:G09');
    } else if (synId === 'G11' && !handledBuiltInSynergyMods.has('G11')) {
      conversions.push({
        id: 'g11_hp_weapon',
        phase: 2,
        source: 'maxHp',
        perSource: 20,
        target: 'weaponDmgPct',
        targetOp: 'flat',
        ratio: 0.02,
        maxBonusCap: 0.20,
        _sourceLabel: 'gemSynergy:G11',
      });
    } else if (synId === 'G13') {
      if (!handledBuiltInSynergyMods.has('G13')) {
        const realitySum = gemSynergyState.levelSums.reality || 0;
        applyGlobalModifier(
          { stat: 'magicDmgPct', op: 'flat', value: Math.min(0.30, realitySum * 0.06), scope: 'global' },
          'gemSynergy:G13',
        );
      }
    } else if (synId === 'G14' && !handledBuiltInSynergyMods.has('G14')) {
      conversions.push({
        id: 'g14_armor_atk',
        phase: 2,
        source: 'armor',
        perSource: 5,
        target: 'attackPower',
        targetOp: 'flat',
        ratio: 2,
        maxBonusCap: 20,
        _sourceLabel: 'gemSynergy:G14',
      });
    } else if (synId === 'G16' && !handledBuiltInSynergyMods.has('G16')) {
      applyGlobalModifier({ stat: 'voidDmgPct', op: 'flat', value: 0.30, scope: 'global' }, 'gemSynergy:G16');
    }
  }

  // 6. Active Skill 4-Tier Bonds (Doc 11 §4–5)
  if (skillBonds && Array.isArray(skillBonds.activeTierDefs)) {
    for (const tierEntry of skillBonds.activeTierDefs) {
      registerPassive(tierEntry.def, `skillBond:${tierEntry.school}:T${tierEntry.level}`);
    }
  }

  // 7. Run Permanent Growth (`growStat` ledger + Special Stat Monster bonuses)
  if (statGrowthTotals && typeof statGrowthTotals === 'object') {
    for (const [stat, delta] of Object.entries(statGrowthTotals)) {
      if (buckets[stat] && Number(delta)) {
        buckets[stat].growth += Number(delta);
        buckets[stat].sources.push({ source: 'run:growStat', op: 'growth', value: Number(delta) });
      }
    }
  } else if (growthLedger && typeof growthLedger === 'object') {
    // Support growthLedger keys formatted as "...::statName" or objects { stat, value }
    for (const [k, entry] of Object.entries(growthLedger)) {
      if (entry && typeof entry === 'object' && entry.stat && buckets[entry.stat]) {
        buckets[entry.stat].growth += Number(entry.value) || 0;
      } else if (typeof entry === 'number') {
        const parts = k.split('::');
        const maybeStat = parts[parts.length - 1];
        if (buckets[maybeStat]) {
          buckets[maybeStat].growth += entry;
        }
      }
    }
  }

  for (const bonus of specialMonsterBonuses || []) {
    if (bonus && buckets[bonus.stat]) {
      if ((bonus.op || 'flat') === 'flat') {
        buckets[bonus.stat].growth += Number(bonus.value) || 0;
        buckets[bonus.stat].sources.push({ source: 'run:specialMonster', op: 'growth', value: Number(bonus.value) || 0 });
      } else {
        applyGlobalModifier(bonus, 'run:specialMonster');
      }
    }
  }

  // 8. Active Timed Global Buffs
  for (const buff of activeTimedBuffs || []) {
    if (!buff || (buff.remainingSec !== undefined && buff.remainingSec <= 0)) continue;
    if (buff.target === 'player' || !buff.target || buff.modifier?.scope === 'global') {
      applyGlobalModifier(buff.modifier, `buff:${buff.buffKey || 'timed'}`);
    }
  }

  // Evaluate Stage 1 Raw Snapshot
  const stats = {};
  for (const [key, bucket] of Object.entries(buckets)) {
    stats[key] = evalBucketValue(key, bucket);
  }

  // Freeze Runtime Resource Snapshot R (Doc 06 §4.2)
  const preConvMaxHp = hasLock1HpTalent ? 1 : Math.max(10, stats.maxHp);
  const currentHpVal =
    typeof runtimeResources.currentHp === 'number' ? runtimeResources.currentHp : preConvMaxHp;
  const missingHpPct = clamp(1 - currentHpVal / preConvMaxHp, 0, 1);

  const resourceSnapshot = {
    currentGold: Math.max(0, Number(runtimeResources.currentGold) || 0),
    currentShield: Math.max(0, Number(runtimeResources.currentShield) || 0),
    missingHpPct,
    ownedSkillCount: Math.max(0, Number(runtimeResources.ownedSkillCount) || 0),
    removedSkillCount: Math.max(0, Number(runtimeResources.removedSkillCount) || 0),
    activeSynergyCount:
      typeof runtimeResources.activeSynergyCount === 'number'
        ? runtimeResources.activeSynergyCount
        : (skillBonds?.activeSynergyCount || 0) + gemSynergyState.activeIds.length,
    activeSummonCount: Math.max(0, Number(runtimeResources.activeSummonCount) || 0),
  };

  // ==================== PHASE 2: Acyclic Topological Conversions ====================
  function computeConversionDelta(conv, snapshotMap) {
    const perSource = Number(conv.perSource);
    if (!Number.isFinite(perSource) || Math.abs(perSource) <= 1e-12) return 0;
    const srcVal =
      RUNTIME_SOURCES.has(conv.source)
        ? snapshotMap[conv.source] ?? 0
        : snapshotMap[conv.source] ?? 0;
    const threshold = Number(conv.threshold) || 0;
    let steps = 0;
    if (perSource > 0) {
      const excess = Math.max(0, srcVal - threshold);
      // Add 1e-9 decimal boundary protection per Doc 06 §4.2 ("避免 0.29 被误算为 28 档 0.01")
      steps = Math.floor((excess + 1e-9) / perSource);
    } else {
      // Negative perSource (e.g. relic_lone_burin: threshold 6, perSource -1 -> bonus per missing card below 6)
      const deficit = Math.max(0, threshold - srcVal);
      steps = Math.floor((deficit + 1e-9) / Math.abs(perSource));
    }
    if (steps <= 0) return 0;
    let bonus = steps * (Number(conv.ratio) || 0);
    if (typeof conv.maxBonusCap === 'number' && conv.maxBonusCap >= 0) {
      const sign = bonus < 0 ? -1 : 1;
      bonus = sign * Math.min(Math.abs(bonus), conv.maxBonusCap);
    }
    return bonus;
  }

  const phase1Conversions = conversions.filter((c) => c.phase === 1);
  const phase2Conversions = conversions.filter((c) => c.phase !== 1);
  const conversionTrace = [];

  // Phase 2A: R -> F
  const phase1Snap = { ...stats, ...resourceSnapshot };
  const touchedPhase1Targets = new Set();
  for (const conv of phase1Conversions) {
    const target = conv.target;
    if (!buckets[target] || FLAG_STATS.has(target)) continue;
    const bonus = computeConversionDelta(conv, phase1Snap);
    if (bonus !== 0) {
      if (conv.targetOp === 'incPct') {
        buckets[target].convertedIncPct += bonus;
      } else {
        buckets[target].convertedFlat += bonus;
      }
      buckets[target].sources.push({
        source: `${conv._sourceLabel}:conv:${conv.id || conv.source}`,
        op: `conv_${conv.targetOp || 'flat'}`,
        value: bonus,
        isConverted: true,
      });
      touchedPhase1Targets.add(target);
    }
    conversionTrace.push({ id: conv.id, phase: 1, source: conv.source, target, bonus });
  }
  for (const target of touchedPhase1Targets) {
    stats[target] = evalBucketValue(target, buckets[target]);
  }

  // Phase 2B: F -> O and R -> O (reads post-2A F values BEFORE lockSourceTo!)
  const phase2Snap = { ...stats, ...resourceSnapshot };
  // Ensure maxHp read by Phase 2 conversions respects safety floor
  phase2Snap.maxHp = hasLock1HpTalent ? 1 : Math.max(10, phase2Snap.maxHp);
  const touchedPhase2Targets = new Set();
  for (const conv of phase2Conversions) {
    const target = conv.target;
    if (!buckets[target] || FLAG_STATS.has(target)) continue;
    // Enforce acyclic direction: Phase 2 only writes to output/non-source stats without chaining
    const bonus = computeConversionDelta(conv, phase2Snap);
    if (bonus !== 0) {
      if (conv.targetOp === 'incPct') {
        buckets[target].convertedIncPct += bonus;
      } else {
        buckets[target].convertedFlat += bonus;
      }
      buckets[target].sources.push({
        source: `${conv._sourceLabel}:conv:${conv.id || conv.source}`,
        op: `conv_${conv.targetOp || 'flat'}`,
        value: bonus,
        isConverted: true,
      });
      touchedPhase2Targets.add(target);
    }
    conversionTrace.push({ id: conv.id, phase: 2, source: conv.source, target, bonus });
  }
  for (const target of touchedPhase2Targets) {
    stats[target] = evalBucketValue(target, buckets[target]);
  }

  // Apply lockSourceTo locks AFTER all Phase 2 conversions have read source values
  const activeLocks = {};
  for (const conv of conversions) {
    if (typeof conv.lockSourceTo === 'number' && conv.source in stats && !OUTPUT_STATS.has(conv.source)) {
      stats[conv.source] = conv.lockSourceTo;
      activeLocks[conv.source] = {
        value: conv.lockSourceTo,
        source: conv._sourceLabel,
      };
    }
  }

  // ==================== PHASE 3: Safety Clamps & Non-Zero Locks ====================
  const baseMoveSpeed = buckets.moveSpeed.base || DEFAULT_BASE_STATS.moveSpeed;
  stats.maxHp = hasLock1HpTalent
    ? 1
    : Math.max(10, Math.round(activeLocks.maxHp ? activeLocks.maxHp.value : stats.maxHp));
  stats.moveSpeed = clamp(stats.moveSpeed, 0.5 * baseMoveSpeed, 520);
  stats.pickupRadius = Math.max(35, stats.pickupRadius);
  stats.attackPower = Math.max(1, stats.attackPower);
  stats.spellPower = Math.max(1, stats.spellPower);

  // Overcrit-to-critDmg conversion (Doc 05 §2.2)
  stats.overCritToDmgRatio = Math.max(0, stats.overCritToDmgRatio);
  stats.critRatePct = Math.max(0, stats.critRatePct);
  if (stats.critRatePct > 1 && stats.overCritToDmgRatio > 0) {
    const excessCrit = stats.critRatePct - 1;
    stats.critDmgPct += excessCrit * stats.overCritToDmgRatio;
  }
  stats.effectiveCritRatePct = clamp(stats.critRatePct, 0, 1);
  stats.critDmgPct = Math.max(0, stats.critDmgPct);

  stats.physPenFlat = Math.max(0, stats.physPenFlat);
  stats.magicPenFlat = Math.max(0, stats.magicPenFlat);
  stats.physPenPct = clamp(stats.physPenPct, 0, 1);
  stats.magicPenPct = clamp(stats.magicPenPct, 0, 1);
  stats.allPenPct = clamp(stats.allPenPct, 0, 1);

  stats.blockFlat = Math.max(0, stats.blockFlat);
  stats.dodgePct = clamp(stats.dodgePct, 0, 0.60);
  stats.damageReductionPct = clamp(stats.damageReductionPct, -1.0, 0.75);
  stats.thornsFlat = Math.max(0, stats.thornsFlat);
  stats.thornsArmorScale = Math.max(0, stats.thornsArmorScale);
  stats.invulnDuration = clamp(stats.invulnDuration, 0.15, 1.0);

  stats.lifeOnHit = Math.max(0, stats.lifeOnHit);
  stats.lifeOnKill = Math.max(0, stats.lifeOnKill);
  stats.lifeOnCast = Math.max(0, stats.lifeOnCast);
  stats.lifestealPct = clamp(stats.lifestealPct, 0, 0.30);
  stats.initShield = Math.max(0, Math.round(stats.initShield));
  stats.shieldCapMult = Math.max(0, stats.shieldCapMult);

  stats.areaSizePct = clamp(stats.areaSizePct, -0.50, 2.00);
  stats.projSpeedPct = clamp(stats.projSpeedPct, -0.40, 2.00);
  stats.statusDurationPct = clamp(stats.statusDurationPct, -0.50, 2.00);
  stats.statusPotencyPct = Math.max(-0.75, stats.statusPotencyPct);

  stats.activeSlotCount = clamp(Math.round(stats.activeSlotCount), 1, GAME_CONFIG.MAX_PERMANENT_SLOTS);
  stats.triggerBudgetBonus = Math.max(0, Math.round(stats.triggerBudgetBonus));
  stats.triggerBudget = Math.max(1, 1 + stats.triggerBudgetBonus);
  stats.multicastChancePct = Math.max(0, stats.multicastChancePct);
  stats.onCastChargeOthers = Math.max(0, stats.onCastChargeOthers);
  stats.slotSelfHpCostPct = Math.max(0, stats.slotSelfHpCostPct);

  stats.shopSellRatio = clamp(stats.shopSellRatio, 0, GAME_CONFIG.MAX_SELL_RATIO);
  stats.skillBookDoubleRollPct = clamp(stats.skillBookDoubleRollPct, 0, 1);
  stats.removalFreeKeepChancePct = clamp(stats.removalFreeKeepChancePct, 0, 0.50);
  stats.interestCap = Math.max(0, Math.round(stats.interestCap));
  stats.freeRerollsPerWave = Math.max(0, Math.round(stats.freeRerollsPerWave));

  // Merge Rules.bookQuotaBonus into skillBookQuotaBonus_T1..T5
  for (let t = 1; t <= 5; t++) {
    const key = `skillBookQuotaBonus_T${t}`;
    stats[key] = Math.max(0, Math.round((stats[key] || 0) + (mergedRules.bookQuotaBonus[t - 1] || 0)));
  }

  // Dual-Charge Non-Zero Lock (Doc 04 §5.3 & Doc 05 §2.5)
  stats.attackCharge = Math.max(0, stats.attackCharge);
  stats.autoCharge = Math.max(0, stats.autoCharge);
  const rawAutoRate = stats.autoCharge * Math.max(0, 1 + stats.autoChargePct);
  const dampenerSuppression = Math.max(0, Number(runtimeResources.dampenerAutoChargeSuppression) || 0);
  const suppressedAutoRate = Math.max(0, rawAutoRate - dampenerSuppression);

  let effectiveAttackCharge = stats.disableAttackCharge ? 0 : stats.attackCharge;
  let effectiveAutoChargePerSec = stats.disableAutoCharge ? 0 : suppressedAutoRate;
  let trickleFallbackActive = false;

  if (effectiveAttackCharge <= 0 && effectiveAutoChargePerSec <= 0) {
    effectiveAutoChargePerSec = 1.0;
    trickleFallbackActive = true;
  }

  stats.effectiveAttackCharge = effectiveAttackCharge;
  stats.effectiveAutoChargePerSec = effectiveAutoChargePerSec;
  stats.trickleFallbackActive = trickleFallbackActive;

  const breakdown = {};
  for (const [k, b] of Object.entries(buckets)) {
    breakdown[k] = {
      base: b.base,
      flat: b.flat,
      growth: b.growth,
      incPct: b.incPct,
      moreList: b.moreList,
      convertedFlat: b.convertedFlat,
      convertedIncPct: b.convertedIncPct,
      lockedTo: activeLocks[k]?.value ?? null,
      final: stats[k],
      sources: b.sources,
    };
  }

  return {
    stats,
    rules: mergedRules,
    gemSynergies: gemSynergyState,
    slotExpansionPenalties,
    activeLocks,
    hasLock1HpTalent,
    conversionTrace,
    breakdown,
  };
}

/**
 * Computes effective local weapon parameters combining global stats + starTarget modifiers (Doc 08 §2–5).
 */
export function computeWeaponLocalStats(globalStats, weaponDef, starTargetModifiers = []) {
  const localAdd = {
    attackPower: 0,
    attackPowerIncPct: 0,
    critRatePct: 0,
    cdFlatReduce: 0,
    weaponHastePct: 0,
    attackRangePct: 0,
    projCountBonus: 0,
    pierceBonus: 0,
    bounceBonus: 0,
  };

  for (const mod of starTargetModifiers || []) {
    if (!mod || !WEAPON_LOCAL_STATS.includes(mod.stat)) continue;
    const val = Number(mod.value) || 0;
    if (mod.stat === 'attackPower' && mod.op === 'incPct') {
      localAdd.attackPowerIncPct += val;
    } else {
      localAdd[mod.stat] = (localAdd[mod.stat] || 0) + val;
    }
  }

  const w = weaponDef?.weapon || weaponDef || {};
  const effectiveAttackPower = Math.max(
    1,
    (globalStats.attackPower + localAdd.attackPower) * Math.max(0.1, 1 + localAdd.attackPowerIncPct),
  );
  const effectiveCritRatePct = clamp(globalStats.critRatePct + localAdd.critRatePct, 0, 1);
  const totalCdFlat = globalStats.cdFlatReduce + localAdd.cdFlatReduce;
  const totalHaste = globalStats.cdHastePct + globalStats.weaponHastePct + localAdd.weaponHastePct;
  const cooldown = computeCooldown(w.intervalSec || 1.0, totalCdFlat, totalHaste, 1);

  const baseRange = w.rangePx || 100;
  const totalRangePct = globalStats.attackRangePct + localAdd.attackRangePct;
  const effectiveRangePx = Math.max(42, 0.5 * baseRange, baseRange * (1 + totalRangePct));

  const projectileCount = Math.max(1, Math.round((w.projectileCount || 1) + globalStats.projCountBonus + localAdd.projCountBonus));
  const pierce = Math.max(0, Math.round((w.pierce || 0) + globalStats.pierceBonus + localAdd.pierceBonus));
  const bounce = Math.max(0, Math.round((w.bounce || 0) + globalStats.bounceBonus + localAdd.bounceBonus));
  const speedPxSec = (w.speedPxSec || 480) * (1 + clamp(globalStats.projSpeedPct, -0.40, 2.00));
  const arcDeg = w.arcDeg ? Math.min(360, w.arcDeg * (1 + clamp(globalStats.areaSizePct, -0.50, 2.00))) : 0;

  return {
    effectiveAttackPower,
    effectiveCritRatePct,
    cooldown,
    effectiveRangePx,
    projectileCount,
    pierce,
    bounce,
    speedPxSec,
    arcDeg,
    localAdd,
  };
}

/**
 * Computes effective local slot stats for a permanent or temporary slot (Doc 04 §3.2.1, §5.1, Doc 07 §5.1).
 */
export function computeSlotLocalStats(
  globalStats,
  slot,
  moduleDef = null,
  starSlotModifiers = [],
  slotTimedBuffs = [],
  slotExpansionPenalties = null,
) {
  if (!slot || slot.slotKind === 'temporary') {
    // Temporary slots receive ZERO enchantments and EXCLUDE permanent-slot-expansion penalties!
    const cleanEnergyCostPct =
      (globalStats.slotEnergyCostPct || 0) - Math.max(0, slotExpansionPenalties?.slotEnergyCostPct || 0);
    const disAuto = slotExpansionPenalties?.disableAutoCharge ? false : Boolean(globalStats.disableAutoCharge);
    const disAtk = slotExpansionPenalties?.disableAttackCharge ? false : Boolean(globalStats.disableAttackCharge);

    let atkRate = disAtk ? 0 : globalStats.attackCharge;
    const fallbackAuto = globalStats.autoCharge * Math.max(0, 1 + (globalStats.autoChargePct || 0));
    let autoRate = disAuto
      ? 0
      : typeof globalStats.effectiveAutoChargePerSec === 'number'
        ? globalStats.effectiveAutoChargePerSec
        : fallbackAuto;
    let trickle = false;
    if (atkRate <= 0 && autoRate <= 0) {
      autoRate = 1.0;
      trickle = true;
    }

    return {
      isTemporary: true,
      critRatePct: globalStats.critRatePct,
      cdFlatReduce: globalStats.cdFlatReduce,
      slotDmgPct: 0,
      slotEnergyCostPct: cleanEnergyCostPct,
      multicastChancePct: globalStats.multicastChancePct,
      onCastChargeOthers: globalStats.onCastChargeOthers,
      slotSelfHpCostPct: globalStats.slotSelfHpCostPct,
      disableAutoCharge: disAuto,
      disableAttackCharge: disAtk,
      chargeSkillRechargeMult: 1.0,
      effectiveAttackCharge: atkRate,
      effectiveAutoChargePerSec: autoRate,
      trickleFallbackActive: trickle,
    };
  }

  const local = {
    critRatePct: 0,
    cdFlatReduce: 0,
    slotDmgPct: 0,
    slotEnergyCostPct: 0,
    multicastChancePct: 0,
    onCastChargeOthers: 0,
    slotSelfHpCostPct: 0,
    disableAutoCharge: false,
    disableAttackCharge: false,
    chargeSkillRechargeMult: 1.0,
  };

  function collectLocalMod(m) {
    if (!m) return;
    if (m.scope && m.scope !== 'selfSlot') return;
    if (!SLOT_LOCAL_STATS.includes(m.stat)) return;
    if (m.stat === 'disableAutoCharge' || m.stat === 'disableAttackCharge') {
      if (m.value === 1 || m.value === true) local[m.stat] = true;
    } else if (m.stat === 'chargeSkillRechargeMult') {
      if (Number(m.value) > 0) local.chargeSkillRechargeMult *= Number(m.value);
    } else {
      local[m.stat] += Number(m.value) || 0;
    }
  }

  // 1. Module intrinsic selfSlot modifiers (`slotConfig.modifiers`, `passive.modifiers`, `slotModifiers`) + stasis check
  if (moduleDef) {
    const spec = extractPassiveSpec(moduleDef);
    for (const m of spec.modifiers) collectLocalMod(m);
    if (Array.isArray(moduleDef.slotConfig?.modifiers)) {
      for (const m of moduleDef.slotConfig.modifiers) collectLocalMod({ ...m, scope: m.scope || 'selfSlot' });
    }
    if (Array.isArray(moduleDef.slotModifiers)) {
      for (const m of moduleDef.slotModifiers) collectLocalMod({ ...m, scope: 'selfSlot' });
    }
    if (typeof moduleDef.chargeSkillRechargeMult === 'number') {
      local.chargeSkillRechargeMult *= moduleDef.chargeSkillRechargeMult;
    } else if (String(moduleDef.id || '').includes('stasis') || String(moduleDef.name || '').includes('静滞')) {
      if (local.chargeSkillRechargeMult === 1.0) local.chargeSkillRechargeMult = 0.60;
    }
  }

  // 2. Star-link enchantments targeting this module's slot
  for (const m of starSlotModifiers || []) {
    collectLocalMod({ ...m, scope: 'selfSlot' });
  }

  // 3. Shrine inscription (up to 1 per permanent slot)
  if (slot.shrineInscription) {
    if (Array.isArray(slot.shrineInscription.modifiers)) {
      for (const m of slot.shrineInscription.modifiers) collectLocalMod({ ...m, scope: 'selfSlot' });
    }
    if (typeof slot.shrineInscription.chargeSkillRechargeMult === 'number') {
      local.chargeSkillRechargeMult *= slot.shrineInscription.chargeSkillRechargeMult;
    } else if (
      String(slot.shrineInscription.inscriptionId || '').includes('stasis') ||
      String(slot.shrineInscription.name || '').includes('静滞')
    ) {
      if (local.chargeSkillRechargeMult === 1.0) local.chargeSkillRechargeMult = 0.60;
    }
  }

  // 4. Active timed selfSlot buffs on this permanent slot
  for (const b of slotTimedBuffs || []) {
    if (b && b.remainingSec > 0 && b.modifier) {
      collectLocalMod({ ...b.modifier, scope: 'selfSlot' });
    }
  }

  const disAuto = Boolean(globalStats.disableAutoCharge || local.disableAutoCharge);
  const disAtk = Boolean(globalStats.disableAttackCharge || local.disableAttackCharge);
  let atkRate = disAtk ? 0 : globalStats.attackCharge;
  let autoRate = disAuto ? 0 : (globalStats.autoCharge * Math.max(0, 1 + globalStats.autoChargePct));
  let trickle = false;
  if (atkRate <= 0 && autoRate <= 0) {
    autoRate = 1.0;
    trickle = true;
  }

  return {
    isTemporary: false,
    critRatePct: clamp(globalStats.critRatePct + local.critRatePct, 0, 1),
    cdFlatReduce: globalStats.cdFlatReduce + local.cdFlatReduce,
    slotDmgPct: local.slotDmgPct,
    slotEnergyCostPct: (globalStats.slotEnergyCostPct || 0) + local.slotEnergyCostPct,
    multicastChancePct: Math.max(0, globalStats.multicastChancePct + local.multicastChancePct),
    onCastChargeOthers: Math.max(0, globalStats.onCastChargeOthers + local.onCastChargeOthers),
    slotSelfHpCostPct: Math.max(0, globalStats.slotSelfHpCostPct + local.slotSelfHpCostPct),
    disableAutoCharge: disAuto,
    disableAttackCharge: disAtk,
    chargeSkillRechargeMult: local.chargeSkillRechargeMult,
    effectiveAttackCharge: atkRate,
    effectiveAutoChargePerSec: autoRate,
    trickleFallbackActive: trickle,
  };
}

/**
 * 7-Layer Orthogonal Damage Pipeline (Doc 05 §3.2 & Doc 06 §6.2).
 */
export function computeDamageEvent({
  damageSpec,
  attackerStats,
  attackerRules = null,
  target = {},
  skillTags = [],
  slotDmgPct = 0,
  localAttackPower = null,
  localCritRatePct = null,
  runtimeResources = {},
  isSummonEntityAttack = false,
  stackMultiplier = 1,
  isTargetMoving = false,
  rng = null,
  forceCrit = null,
}) {
  const spec = damageSpec || { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }] };
  const track = spec.damageTrack || 'physical';

  // Step 1: Base Raw Damage
  let rawBase = 0;
  for (const term of spec.scalings || []) {
    let statVal = 0;
    if (term.stat === 'attackPower' && typeof localAttackPower === 'number') {
      statVal = localAttackPower;
    } else if (term.stat === 'currentShield') {
      statVal = Number(runtimeResources.currentShield) || 0;
    } else if (term.stat === 'currentGold') {
      statVal = Number(runtimeResources.currentGold) || 0;
    } else {
      statVal = Number(attackerStats?.[term.stat]) || 0;
    }
    rawBase += statVal * (Number(term.coeff) || 0);
  }
  rawBase *= Number(stackMultiplier) || 1;
  if (isSummonEntityAttack) {
    rawBase *= Math.max(0.10, 1 + (Number(attackerStats?.summonInheritMultPct) || 0));
  }

  // Step 2: Effective Tags & L1..L7 Layer Multipliers (Additive within layer, Multiplicative across layers)
  const tagSet = new Set([...(skillTags || []), ...(spec.extraTags || [])]);
  if (isSummonEntityAttack) tagSet.add('summon');

  const s = attackerStats || DEFAULT_BASE_STATS;

  // L1: Global
  const L1 = Math.max(0.10, 1 + (s.allDmgPct || 0));

  // L2: Damage Track Tag Layer
  let sumL2 = 0;
  if (tagSet.has('physical')) sumL2 += s.physDmgPct || 0;
  if (tagSet.has('magic')) sumL2 += s.magicDmgPct || 0;
  if (tagSet.has('true')) sumL2 += s.trueDmgPct || 0;
  const L2 = Math.max(0.10, 1 + sumL2);

  // L3: Element Sub-Layer
  let sumL3 = 0;
  if (tagSet.has('fire')) sumL3 += s.fireDmgPct || 0;
  if (tagSet.has('frost')) sumL3 += s.frostDmgPct || 0;
  if (tagSet.has('lightning')) sumL3 += s.lightningDmgPct || 0;
  if (tagSet.has('venom')) sumL3 += s.venomDmgPct || 0;
  if (tagSet.has('void')) sumL3 += s.voidDmgPct || 0;
  if (tagSet.has('astral')) sumL3 += s.astralDmgPct || 0;
  const L3 = Math.max(0.10, 1 + sumL3);

  // L4: Mechanic & DoT Layer
  let sumL4 = 0;
  if (tagSet.has('direct')) sumL4 += s.directDmgPct || 0;
  if (tagSet.has('dot')) sumL4 += s.dotDmgPct || 0;
  if (tagSet.has('bleed')) sumL4 += s.bleedDmgPct || 0;
  if (tagSet.has('burn')) sumL4 += s.burnDmgPct || 0;
  if (tagSet.has('poison')) sumL4 += s.poisonDmgPct || 0;
  if (tagSet.has('reflect')) sumL4 += s.reflectDmgPct || 0;
  const L4 = Math.max(0.10, 1 + sumL4);

  // L5: Carrier & Delivery Layer
  let sumL5 = 0;
  if (tagSet.has('weapon')) sumL5 += s.weaponDmgPct || 0;
  if (tagSet.has('skill')) sumL5 += s.skillDmgPct || 0;
  if (tagSet.has('summon')) sumL5 += s.summonDmgPct || 0;
  if (tagSet.has('melee')) sumL5 += s.meleeDmgPct || 0;
  if (tagSet.has('projectile')) sumL5 += s.projDmgPct || 0;
  if (tagSet.has('aoe')) sumL5 += s.aoeDmgPct || 0;
  const L5 = Math.max(0.10, 1 + sumL5);

  // L6: Target Conditional Layer
  let sumL6 = 0;
  const rank = target.rank || 'normal';
  if (rank === 'normal') sumL6 += s.mobDmgPct || 0;
  if (rank === 'elite' || rank === 'boss') sumL6 += s.eliteBossDmgPct || 0;
  if ((target.currentShield || 0) > 0) sumL6 += s.vsShieldedDmgPct || 0;

  const targetStatuses = target.statuses || {};
  let activeDebuffTypes = 0;
  for (const stVal of Object.values(targetStatuses)) {
    const stacks = typeof stVal === 'number' ? stVal : stVal?.stacks || 0;
    if (stacks > 0) activeDebuffTypes += 1;
  }
  if (activeDebuffTypes > 0) {
    sumL6 += activeDebuffTypes * (s.vsDebuffedDmgPct || 0);
  }
  const targetMaxHp = Math.max(1, Number(target.maxHp) || 100);
  const targetHp = typeof target.hp === 'number' ? target.hp : targetMaxHp;
  if (targetHp / targetMaxHp <= 0.35) {
    sumL6 += s.executeDmgPct || 0;
  }
  const L6 = Math.max(0.10, 1 + sumL6);

  // L7: Slot & Independent More% Layer (summon entities never inherit slotDmgPct per Doc 15 §1.2)
  const effectiveSlotPct = isSummonEntityAttack ? 0 : Number(slotDmgPct) || 0;
  let L7 = Math.max(0.10, 1 + effectiveSlotPct);
  if (attackerRules && Array.isArray(attackerRules.moreDamage)) {
    for (const md of attackerRules.moreDamage) {
      if (!md || typeof md.value !== 'number') continue;
      const reqs = md.requireTags || [];
      let match = true;
      for (const reqTag of reqs) {
        if (!tagSet.has(reqTag)) {
          match = false;
          break;
        }
      }
      if (match) {
        L7 *= Math.max(0, 1 + md.value);
      }
    }
  }

  const layerMult = L1 * L2 * L3 * L4 * L5 * L6 * L7;

  // Step 3: Critical Hit Permission & Roll
  let critEligible = false;
  if (spec.canCrit === false) {
    critEligible = false;
  } else if (tagSet.has('dot')) {
    critEligible = Boolean(attackerRules?.canDotCrit);
  } else if (tagSet.has('reflect')) {
    critEligible = Boolean(attackerRules?.canReflectCrit);
  } else if (tagSet.has('direct') || spec.canCrit === true) {
    critEligible = true;
  }

  const shockStacks =
    typeof targetStatuses.shock === 'number' ? targetStatuses.shock : targetStatuses.shock?.stacks || 0;
  const critChance = critEligible
    ? clamp((typeof localCritRatePct === 'number' ? localCritRatePct : s.critRatePct || 0) + shockStacks * 0.01, 0, 1)
    : 0;

  let isCrit = false;
  if (critEligible) {
    if (typeof forceCrit === 'boolean') {
      isCrit = forceCrit;
    } else if (rng && typeof rng.chance === 'function') {
      isCrit = rng.chance(critChance);
    } else {
      isCrit = critChance >= 1;
    }
  }
  const critMult = isCrit ? 1 + Math.max(0, s.critDmgPct || 0) : 1.0;

  // Step 4: Penetration & Symmetric Hyperbolic Defense (K = 100)
  const bypassesShield = track === 'true';
  let effDef = 0;
  let defMult = 1.0;

  if (!bypassesShield) {
    const sunderStacks =
      typeof targetStatuses.sunder === 'number' ? targetStatuses.sunder : targetStatuses.sunder?.stacks || 0;
    const rawDef =
      (track === 'physical' ? Number(target.armor) || 0 : Number(target.magicResist) || 0) - 10 * sunderStacks;
    const penPct = clamp(
      (track === 'physical' ? s.physPenPct || 0 : s.magicPenPct || 0) + (s.allPenPct || 0),
      0,
      1,
    );
    const penFlat = Math.max(0, track === 'physical' ? s.physPenFlat || 0 : s.magicPenFlat || 0);
    // Percentage pen only reduces positive defense; flat pen can push into negative defense!
    const afterPct = rawDef >= 0 ? rawDef * (1 - penPct) : rawDef;
    effDef = afterPct - penFlat;
    defMult = effDef >= 0 ? 100 / (100 + effDef) : 2 - 100 / (100 - effDef);
  }

  // Step 5: Target Damage Taken Multiplier (Vulnerable + Frost Shatter + Bleed Moving +25%)
  const vulnStacks =
    typeof targetStatuses.vulnerable === 'number'
      ? targetStatuses.vulnerable
      : targetStatuses.vulnerable?.stacks || 0;
  const frostShatterVuln = Number(target.frostShatterVulnPct) || 0;
  const totalDamageTakenPct = (Number(target.damageTakenPct) || 0) + Math.min(10, vulnStacks) * 0.10 + frostShatterVuln;
  let takenMult = Math.max(0.10, 1 + totalDamageTakenPct);
  if (tagSet.has('bleed') && tagSet.has('dot') && isTargetMoving) {
    takenMult *= 1.25;
  }

  // Step 6: Final Rounding (minimum 1 when rawBase > 0)
  const rawFinal = rawBase * layerMult * critMult * defMult * takenMult;
  const finalDamage = rawBase <= 0 ? 0 : Math.max(1, Math.round(rawFinal));

  return {
    finalDamage,
    baseDamage: rawBase,
    damageTrack: track,
    bypassesShield,
    layers: { L1, L2, L3, L4, L5, L6, L7 },
    layerMult,
    isCrit,
    critChance,
    critMult,
    effDef,
    defMult,
    takenMult,
    effectiveTags: Array.from(tagSet),
  };
}

/**
 * Unified Dual-Axis Cooldown Acceleration & Overflow Multi-Trigger Formula (Doc 04 §3.4 & Doc 05 §3.3).
 */
export function computeCooldown(baseSec, flatReduce = 0, hastePct = 0, extraMult = 1) {
  const base = Math.max(0.01, Number(baseSec) || 1);
  const flat = Number(flatReduce) || 0;
  const haste = Number(hastePct) || 0;
  const mult = Number(extraMult) > 0 ? Number(extraMult) : 1;

  const tFloor = Math.max(GAME_CONFIG.COOLDOWN_FLOOR_MIN_SEC, GAME_CONFIG.COOLDOWN_FLOOR_RATIO * base);
  const tEffBase = Math.max(tFloor, base - flat);
  const speedMult = haste >= 0 ? 1 + haste : 1 / (1 - haste);
  const tRaw = (tEffBase / speedMult) * mult;
  const tFinal = Math.max(GAME_CONFIG.MIN_COOLDOWN_SEC, tRaw);
  const overflowExtraExpected =
    tRaw > 0 && tRaw < GAME_CONFIG.MIN_COOLDOWN_SEC
      ? Math.max(0, GAME_CONFIG.MIN_COOLDOWN_SEC / tRaw - 1)
      : 0;

  return {
    baseSec: base,
    flatReduce: flat,
    hastePct: haste,
    extraMult: mult,
    tFloor,
    tEffBase,
    speedMult,
    tRaw,
    tFinal,
    overflowExtraExpected,
  };
}

/**
 * Dynamic Card-Removal Consumable Pricing Formula (Doc 04 §4.4).
 * Uses `removalBoughtCount` (`N_bought`) incremented immediately on purchase (never rolled back on resale).
 */
export function computeRemovalPrice(basePrice, removalBoughtCount = 0, stats = DEFAULT_BASE_STATS) {
  const pBase = Math.max(1, Number(basePrice) || 45);
  const nBought = Math.max(0, Math.floor(Number(removalBoughtCount) || 0));
  const s = stats || DEFAULT_BASE_STATS;

  const gBase = GAME_CONFIG.REMOVAL_BASE_INFLATION;
  const gAdd = Number(s.removalInflationAdd) || 0;
  const gMult = Math.max(0, 1 + (Number(s.removalInflationMultPct) || 0));
  const gEff = Math.max(0, (gBase + gAdd) * gMult);

  const pInflated = pBase * (1 + nBought * gEff);
  const pAfterFlat = Math.max(
    GAME_CONFIG.REMOVAL_MIN_PRICE,
    pInflated - (Number(s.removalPriceFlatReduce) || 0),
  );
  const totalMult = Math.max(
    GAME_CONFIG.REMOVAL_MIN_TOTAL_MULT,
    1 + (Number(s.removalPriceTotalPct) || 0),
  );
  const finalPrice = Math.max(
    GAME_CONFIG.REMOVAL_MIN_PRICE,
    Math.round(pAfterFlat * totalMult),
  );

  return {
    basePrice: pBase,
    removalBoughtCount: nBought,
    gEff,
    pInflated,
    pAfterFlat,
    totalMult,
    finalPrice,
  };
}

/**
 * Strict paidPrice resale calculation (Doc 04 §4.4 & Doc 07 §4.1).
 */
export function computeResaleValue(paidPrice, shopSellRatio = GAME_CONFIG.DEFAULT_SELL_RATIO) {
  const paid = Math.max(0, Number(paidPrice) || 0);
  const ratio = clamp(Number(shopSellRatio) || 0, 0, GAME_CONFIG.MAX_SELL_RATIO);
  return Math.max(0, Math.floor(paid * ratio));
}

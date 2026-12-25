/**
 * Independent Skill Queue, Synchronous Charging, Bottom-First Firing,
 * Temporary Slots (queue / white / fixed), Recharging Cooldown Zone,
 * Module Add/Remove Phase Preservation & 4-Tier Skill Bonds (Docs 04, 06, 07, 09, 11)
 */

import {
  GAME_CONFIG,
  ITEM_CATEGORIES,
  SKILL_SCHOOLS,
  clamp,
  computeSkillBondLevel,
} from '../core/contracts.js';
import {
  computeCooldown,
  computeSlotLocalStats,
  extractPassiveSpec,
  resolveHeroDef,
  resolveItemDef,
} from './stats.js';

export function resolveSkillDef(skillId, data) {
  if (!skillId || !data) return null;
  const aliased = data.idAliases?.[skillId] || skillId;
  if (data.skillMap && data.skillMap[aliased]) return data.skillMap[aliased];
  if (Array.isArray(data.skills)) return data.skills.find((s) => s.id === aliased) || null;
  return null;
}

export function isDerivedSkillDef(skillDef) {
  if (!skillDef) return false;
  return Boolean(skillDef.isDerived || skillDef.kind === 'derived');
}

/**
 * Resolves the 5-card starter deck (`攻→防→攻→防→攻`) and applies hero/soul-link `deckMods`
 * in strict `primaryHero -> soulLink[0] -> soulLink[1]` priority order (Doc 09 §2.1 & Doc 11 §2).
 */
export function buildStarterDeckPreview(primaryHeroId, soulLinkHeroIds = [], data = null) {
  const defaultAtkId = resolveSkillDef('review:skill.c01', data)?.id || data?.skills?.[0]?.id || 'review:skill.c01';
  const defaultDefId = resolveSkillDef('review:skill.c02', data)?.id || data?.skills?.[1]?.id || 'review:skill.c02';

  const slots = [
    { originalIndex: 0, skillId: defaultAtkId, overriddenByHeroId: null, overriddenConflicts: [] },
    { originalIndex: 1, skillId: defaultDefId, overriddenByHeroId: null, overriddenConflicts: [] },
    { originalIndex: 2, skillId: defaultAtkId, overriddenByHeroId: null, overriddenConflicts: [] },
    { originalIndex: 3, skillId: defaultDefId, overriddenByHeroId: null, overriddenConflicts: [] },
    { originalIndex: 4, skillId: defaultAtkId, overriddenByHeroId: null, overriddenConflicts: [] },
  ];
  const appended = [];

  const orderedHeroIds = [primaryHeroId, ...(soulLinkHeroIds || [])].filter(Boolean);
  const seen = new Set();

  for (const hId of orderedHeroIds) {
    if (seen.has(hId)) continue;
    seen.add(hId);
    const hDef = resolveHeroDef(hId, data);
    if (!hDef) continue;
    const spec = extractPassiveSpec(hDef);
    const mods = spec.deckMods || hDef.starterDeckMods || [];

    for (const dm of mods) {
      if (!dm) continue;
      const modAction = dm.action || dm.type;
      const modSkillId = dm.targetSkillId || dm.skillId;
      if ((modAction === 'replace' || typeof dm.slotIndex === 'number' || typeof dm.index === 'number') && modSkillId) {
        // Support 0-based `slotIndex` or 1-based `position`
        const rawIdx =
          typeof dm.slotIndex === 'number'
            ? dm.slotIndex
            : typeof dm.index === 'number'
              ? dm.index
              : typeof dm.position === 'number'
                ? dm.position - 1
                : -1;
        if (rawIdx >= 0 && rawIdx < slots.length) {
          if (slots[rawIdx].overriddenByHeroId === null) {
            slots[rawIdx].skillId = modSkillId;
            slots[rawIdx].overriddenByHeroId = hId;
          } else {
            slots[rawIdx].overriddenConflicts.push({
              heroId: hId,
              heroName: hDef.name || hId,
              attemptedSkillId: modSkillId,
            });
          }
        }
      } else if (modAction === 'append' && modSkillId) {
        const count = Math.max(1, Math.floor(Number(dm.count) || 1));
        for (let c = 0; c < count; c++) {
          appended.push({
            originalIndex: slots.length + appended.length,
            skillId: modSkillId,
            overriddenByHeroId: hId,
            overriddenConflicts: [],
            isAppended: true,
          });
        }
      }
    }
  }

  const combined = [...slots, ...appended].map((entry) => {
    const def = resolveSkillDef(entry.skillId, data);
    return {
      ...entry,
      name: def?.name || entry.skillId,
      school: def?.school || SKILL_SCHOOLS.ARCANE,
      tier: def?.tier || 1,
      energyCost: def?.energyCost || 10,
    };
  });

  return combined;
}

/**
 * Computes 4-tier skill bonds per school (`max(0, distinctTiers - 1)`),
 * excluding `arcane`, `derived` skills, and `fixed` temporary skills (Doc 11 §3–5).
 */
export function computeSkillBonds(ownedSkills = [], data = null) {
  const tiersBySchool = {};
  let nonDerivedOwnedCount = 0;

  for (const inst of ownedSkills || []) {
    if (!inst || inst.isDerived) continue;
    const def = resolveSkillDef(inst.defId, data);
    if (isDerivedSkillDef(def)) continue;
    nonDerivedOwnedCount += 1;

    const school = def?.school || inst.school || SKILL_SCHOOLS.ARCANE;
    if (!school || school === SKILL_SCHOOLS.ARCANE) continue;

    const tier = clamp(Math.floor(Number(def?.tier ?? inst.tier) || 1), 1, 5);
    if (!tiersBySchool[school]) {
      tiersBySchool[school] = new Set();
    }
    tiersBySchool[school].add(tier);
  }

  const schools = {};
  const activeTierDefs = [];
  let activeSynergyCount = 0;

  const bondRegistry = data?.skillBonds || {};
  const allSchoolKeys = new Set(['aegis', 'summon', ...Object.keys(bondRegistry), ...Object.keys(tiersBySchool)]);

  for (const school of allSchoolKeys) {
    if (school === SKILL_SCHOOLS.ARCANE) continue;
    const distinctSet = tiersBySchool[school] || new Set();
    const distinctTiers = Array.from(distinctSet).sort((a, b) => a - b);
    const level = computeSkillBondLevel(distinctTiers.length);
    const schoolBondDefs = Array.isArray(bondRegistry[school]) ? bondRegistry[school] : [];

    const activeNames = [];
    for (let lv = 1; lv <= level; lv++) {
      const def = schoolBondDefs[lv - 1] || null;
      if (def) {
        activeNames.push(def.name || `${school}_T${lv}`);
        activeTierDefs.push({ school, level: lv, def });
      }
    }

    if (level >= 1) {
      activeSynergyCount += 1;
    }

    schools[school] = {
      school,
      distinctTiers,
      distinctTierCount: distinctTiers.length,
      level,
      activeNames,
    };
  }

  return {
    schools,
    aegis: schools.aegis || { school: 'aegis', distinctTiers: [], distinctTierCount: 0, level: 0, activeNames: [] },
    summon: schools.summon || { school: 'summon', distinctTiers: [], distinctTierCount: 0, level: 0, activeNames: [] },
    activeTierDefs,
    activeSynergyCount,
    nonDerivedOwnedCount,
  };
}

/**
 * Computes effective energy cost for a card loaded in a specific slot (Doc 04 §3.2.1, Doc 05 §2.5, Doc 06 §3.2).
 * Temporary slots automatically exclude permanent-slot-expansion penalties!
 */
export function getSlotEffectiveEnergyCost(slot, skillDef, globalStats, slotLocalStats = null, slotExpansionPenalties = null) {
  const baseCost = Math.max(1, Number(skillDef?.energyCost) || 10);
  let costPct = 0;

  if (!slot || slot.slotKind === 'temporary') {
    costPct =
      (Number(globalStats?.slotEnergyCostPct) || 0) -
      Math.max(0, Number(slotExpansionPenalties?.slotEnergyCostPct) || 0);
  } else if (slotLocalStats && typeof slotLocalStats.slotEnergyCostPct === 'number') {
    costPct = slotLocalStats.slotEnergyCostPct;
  } else {
    costPct = Number(globalStats?.slotEnergyCostPct) || 0;
  }

  const floorCost = Math.max(3, 0.25 * baseCost);
  const rawCost = baseCost * (1 + costPct);
  return Math.round(Math.max(floorCost, rawCost) * 1000) / 1000;
}

export function getSkillInstanceByUid(queueState, uid) {
  if (!uid || !queueState?.ownedSkills) return null;
  return queueState.ownedSkills.find((s) => s.uid === uid) || null;
}

export function getSlotLoadedSkillDef(queueState, slot, data) {
  if (!slot) return null;
  if (slot.slotKind === 'temporary' && slot.temporaryMode === 'fixed') {
    return slot.fixedSkillId ? resolveSkillDef(slot.fixedSkillId, data) : null;
  }
  if (!slot.currentSkillUid) return null;
  const inst = getSkillInstanceByUid(queueState, slot.currentSkillUid);
  return inst ? resolveSkillDef(inst.defId, data) : null;
}

/**
 * Refills `idle` slots in `activeSlotStack` from BOTTOM to TOP (Doc 04 §3.2 & Doc 07 §5.2).
 */
export function refillEmptySlots(queueState, data, opts = {}) {
  if (!queueState || !Array.isArray(queueState.activeSlotStack)) return [];
  const loadedSlotIds = [];
  const stack = queueState.activeSlotStack;

  for (let i = stack.length - 1; i >= 0; i--) {
    const slot = stack[i];
    if (!slot || slot.state !== 'idle') continue;

    if (slot.slotKind === 'temporary' && slot.temporaryMode === 'fixed') {
      if (slot.fixedSkillId && slot.usesLeft > 0) {
        slot.currentSkillUid = null;
        slot.currentEnergy = 0;
        slot.state = 'charging';
        if (opts.markJustLoaded) slot._justLoadedThisHit = true;
        loadedSlotIds.push(slot.slotId);
      }
      continue;
    }

    if (slot.slotKind === 'temporary' && slot.temporaryMode === 'white') {
      // Find first white (tier === 1) non-derived card in waitingQueueUids
      let foundIdx = -1;
      for (let q = 0; q < queueState.waitingQueueUids.length; q++) {
        const uid = queueState.waitingQueueUids[q];
        const inst = getSkillInstanceByUid(queueState, uid);
        if (!inst || inst.isDerived) continue;
        const def = resolveSkillDef(inst.defId, data);
        if (def && !isDerivedSkillDef(def) && def.tier === 1) {
          foundIdx = q;
          break;
        }
      }
      if (foundIdx >= 0) {
        const [uid] = queueState.waitingQueueUids.splice(foundIdx, 1);
        slot.currentSkillUid = uid;
        slot.currentEnergy = 0;
        slot.state = 'charging';
        if (opts.markJustLoaded) slot._justLoadedThisHit = true;
        loadedSlotIds.push(slot.slotId);
      }
      continue;
    }

    // Standard permanent slot or temporary `queue` slot: pull from waitingQueue head
    if (queueState.waitingQueueUids.length > 0) {
      const uid = queueState.waitingQueueUids.shift();
      slot.currentSkillUid = uid;
      slot.currentEnergy = 0;
      slot.state = 'charging';
      if (opts.markJustLoaded) slot._justLoadedThisHit = true;
      loadedSlotIds.push(slot.slotId);
    }
  }

  return loadedSlotIds;
}

/**
 * Initializes the skill queue, permanent base + module slots, and initial card loading for a new run.
 */
export function createInitialSkillQueue({
  primaryHeroId,
  soulLinkHeroIds = [],
  inventoryState = null,
  baseSlotCount = 1,
  data = null,
}) {
  const deckEntries = buildStarterDeckPreview(primaryHeroId, soulLinkHeroIds, data);
  let nextSkillUidSeq = 1;
  const ownedSkills = [];
  const waitingQueueUids = [];

  for (const entry of deckEntries) {
    const uid = `sk_${nextSkillUidSeq++}`;
    const def = resolveSkillDef(entry.skillId, data);
    ownedSkills.push({
      uid,
      defId: entry.skillId,
      isDerived: isDerivedSkillDef(def),
    });
    waitingQueueUids.push(uid);
  }

  const activeSlotStack = [];
  const usedBadges = new Set();

  function allocBadge() {
    for (let b = 1; b <= GAME_CONFIG.MAX_PERMANENT_SLOTS; b++) {
      if (!usedBadges.has(b)) {
        usedBadges.add(b);
        return b;
      }
    }
    return 1;
  }

  const baseCount = clamp(Math.round(Number(baseSlotCount) || 1), 1, GAME_CONFIG.MAX_PERMANENT_SLOTS);
  for (let i = 0; i < baseCount; i++) {
    const badge = allocBadge();
    activeSlotStack.push({
      slotKind: 'base',
      slotId: `slot_base_${badge}`,
      badgeIndex: badge,
      shrineInscription: null,
      currentSkillUid: null,
      chargeRateMult: 1,
      currentEnergy: 0,
      state: 'idle',
    });
  }

  // Bind deployed backpack slot modules in acquiredOrder up to MAX_PERMANENT_SLOTS = 6
  const deployedModules = (inventoryState?.items || [])
    .filter((it) => {
      if (it.location !== 'backpack') return false;
      const def = data ? resolveItemDef(it.defId, data) : null;
      return (it.category || def?.category) === ITEM_CATEGORIES.SLOT_MODULE;
    })
    .sort((a, b) => (a.acquiredOrder || 0) - (b.acquiredOrder || 0));

  for (const modItem of deployedModules) {
    if (activeSlotStack.length >= GAME_CONFIG.MAX_PERMANENT_SLOTS) break;
    const badge = allocBadge();
    const slotId = modItem.boundSlotId || `slot_mod_${modItem.instanceId}`;
    modItem.boundSlotId = slotId;
    activeSlotStack.push({
      slotKind: 'module',
      slotId,
      badgeIndex: badge,
      sourceModuleInstanceId: modItem.instanceId,
      shrineInscription: null,
      currentSkillUid: null,
      chargeRateMult: 1,
      currentEnergy: 0,
      state: 'idle',
    });
  }

  const queueState = {
    nextSkillUidSeq,
    nextTempSlotSeq: 1,
    ownedSkills,
    waitingQueueUids,
    rechargingQueue: [],
    activeSlotStack,
  };

  // Initial load: fill slots so e.g. 2-slot start has 1 attack + 1 defense loaded!
  // Note: Doc 09 §2.1 & Doc 11 §2: "按「攻 → 防 → 攻 → 防 → 攻」入队，两个活跃槽先各装一张攻、防牌，等待队列剩攻、防、攻。"
  for (let i = 0; i < queueState.activeSlotStack.length; i++) {
    if (queueState.waitingQueueUids.length === 0) break;
    const slot = queueState.activeSlotStack[i];
    slot.currentSkillUid = queueState.waitingQueueUids.shift();
    slot.currentEnergy = 0;
    slot.state = 'charging';
  }

  return queueState;
}

/**
 * Synchronous charging across all permanent + temporary slots (Doc 04 §3.2 & Doc 05 §2.5).
 * @param {'attack'|'auto'|'direct'} mode
 * @returns {{ totalEnergyAdded: number, perSlotAdded: Record<string, number>, newlyReadySlotIds: string[] }}
 */
export function chargeSlots(queueState, mode, amountOrDt, context = {}, data = null) {
  const {
    globalStats,
    slotStatsMap = {},
    slotExpansionPenalties = null,
    excludeSlotId = null,
    targetSlotIds = null,
    dampenerSuppression = 0,
  } = context;

  let totalEnergyAdded = 0;
  const perSlotAdded = {};
  const newlyReadySlotIds = [];
  const targetSet = Array.isArray(targetSlotIds) ? new Set(targetSlotIds) : null;

  for (const slot of queueState?.activeSlotStack || []) {
    if (!slot || slot.state !== 'charging') continue;
    if (excludeSlotId && slot.slotId === excludeSlotId) continue;
    if (targetSet && !targetSet.has(slot.slotId)) continue;
    if (mode === 'attack' && slot._justLoadedThisHit) continue;

    const skillDef = getSlotLoadedSkillDef(queueState, slot, data);
    if (!skillDef) continue;

    const localStats =
      slotStatsMap[slot.slotId] ||
      computeSlotLocalStats(globalStats, slot, null, [], [], slotExpansionPenalties);
    const maxCost = getSlotEffectiveEnergyCost(slot, skillDef, globalStats, localStats, slotExpansionPenalties);

    let delta = 0;
    if (mode === 'attack') {
      const atkCharge = localStats.disableAttackCharge ? 0 : Math.max(0, Number(globalStats.attackCharge) || 0);
      delta = atkCharge * (Number(slot.chargeRateMult) || 1);
    } else if (mode === 'auto') {
      const dt = Math.max(0, Number(amountOrDt) || 0);
      const atkCharge = localStats.disableAttackCharge ? 0 : Math.max(0, Number(globalStats.attackCharge) || 0);
      const rawAuto =
        Math.max(0, Number(globalStats.autoCharge) || 0) *
        Math.max(0, 1 + (Number(globalStats.autoChargePct) || 0));
      const suppressedAuto = Math.max(0, rawAuto - Math.max(0, dampenerSuppression));
      let autoRate = localStats.disableAutoCharge ? 0 : suppressedAuto;
      // Dual-charge non-zero lock per slot: guarantee >= 1/s trickle if both disabled/zero (Doc 05 §2.5)
      if (atkCharge <= 0 && autoRate <= 0) {
        autoRate = 1.0;
      }
      delta = autoRate * (Number(slot.chargeRateMult) || 1) * dt;
    } else if (mode === 'direct') {
      // Direct energy injection (`charge` effect, `onCastChargeOthers`, 脉冲匣) does NOT multiply by chargeRateMult (Doc 04 §3.2.1)
      delta = Math.max(0, Number(amountOrDt) || 0);
    }

    if (delta <= 0 && slot.currentEnergy + 1e-9 < maxCost) continue;

    const prevEnergy = slot.currentEnergy;
    slot.currentEnergy = Math.min(maxCost, slot.currentEnergy + delta);
    const actualAdded = Math.max(0, slot.currentEnergy - prevEnergy);

    if (actualAdded > 0) {
      totalEnergyAdded += actualAdded;
      perSlotAdded[slot.slotId] = (perSlotAdded[slot.slotId] || 0) + actualAdded;
    }

    if (slot.currentEnergy + 1e-9 >= maxCost) {
      slot.currentEnergy = maxCost;
      slot.state = 'ready';
      newlyReadySlotIds.push(slot.slotId);
    }
  }

  return { totalEnergyAdded, perSlotAdded, newlyReadySlotIds };
}

export function clearJustLoadedFlags(queueState) {
  for (const slot of queueState?.activeSlotStack || []) {
    if (slot && slot._justLoadedThisHit) {
      delete slot._justLoadedThisHit;
    }
  }
}

/**
 * Reconciles slot states (`charging` <-> `ready`) when energy cost modifiers change during interwave preview.
 * Retains raw `currentEnergy` without discarding excess until wave start commit (Doc 07 §5.2).
 */
export function refreshSlotReadyStates(queueState, globalStats, slotStatsMap = {}, slotExpansionPenalties = null, data = null, clampToMax = false) {
  for (const slot of queueState?.activeSlotStack || []) {
    if (!slot || slot.state === 'idle') continue;
    const skillDef = getSlotLoadedSkillDef(queueState, slot, data);
    if (!skillDef) {
      slot.state = 'idle';
      slot.currentEnergy = 0;
      continue;
    }
    const localStats = slotStatsMap[slot.slotId] || null;
    const maxCost = getSlotEffectiveEnergyCost(slot, skillDef, globalStats, localStats, slotExpansionPenalties);
    if (slot.currentEnergy + 1e-9 >= maxCost) {
      if (clampToMax) slot.currentEnergy = maxCost;
      slot.state = 'ready';
    } else {
      slot.state = 'charging';
    }
  }
}

/**
 * Bottom-First Priority: visual stack is top->bottom (`0 .. length-1`), so the LAST ready slot fires first (Doc 04 §3.2).
 */
export function findBottomReadySlot(queueState) {
  const stack = queueState?.activeSlotStack;
  if (!Array.isArray(stack) || stack.length === 0) return null;
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i] && stack[i].state === 'ready') {
      return stack[i];
    }
  }
  return null;
}

/**
 * Creates temporary charge slots for `queue`, `white`, or `fixed` modes (Doc 04 §3.2.1).
 * New slots are placed at the top of `activeSlotStack` in creation order (earlier created below later created).
 */
export function createTemporarySlots(queueState, spec = {}, data = null) {
  if (!queueState || !spec) return [];
  const mode = spec.mode || 'queue';
  const uses = Math.max(1, Math.floor(Number(spec.uses ?? spec.usesLeft) || 1));
  const chargeRateMult = Number(spec.chargeRateMult) > 0 ? Number(spec.chargeRateMult) : mode === 'white' ? 2.5 : 1;
  if (!queueState.nextTempSlotSeq) queueState.nextTempSlotSeq = 1;

  const createdSlots = [];

  if (mode === 'white') {
    const maxSlots = Math.max(1, Math.floor(Number(spec.maxSlots ?? spec.count) || 5));
    const pulledUids = [];
    const remainingWaiting = [];

    for (const uid of queueState.waitingQueueUids) {
      if (pulledUids.length < maxSlots) {
        const inst = getSkillInstanceByUid(queueState, uid);
        const def = inst ? resolveSkillDef(inst.defId, data) : null;
        if (inst && !inst.isDerived && def && !isDerivedSkillDef(def) && def.tier === 1) {
          pulledUids.push(uid);
          continue;
        }
      }
      remainingWaiting.push(uid);
    }

    queueState.waitingQueueUids = remainingWaiting;

    for (const uid of pulledUids) {
      const tSlot = {
        slotKind: 'temporary',
        slotId: `slot_temp_${queueState.nextTempSlotSeq++}`,
        usesLeft: uses,
        temporaryMode: 'white',
        currentSkillUid: uid,
        chargeRateMult,
        currentEnergy: 0,
        state: 'charging',
        _justLoadedThisHit: true,
      };
      // Created in order at stack top: unshift one by one so first created is below later created!
      queueState.activeSlotStack.unshift(tSlot);
      createdSlots.push(tSlot);
    }
    return createdSlots;
  }

  if (mode === 'fixed') {
    const count = Math.max(1, Math.floor(Number(spec.count ?? spec.maxSlots) || 1));
    const fixedSkillId = spec.fixedSkillId || spec.skillId;
    if (!fixedSkillId) return [];

    for (let i = 0; i < count; i++) {
      const tSlot = {
        slotKind: 'temporary',
        slotId: `slot_temp_${queueState.nextTempSlotSeq++}`,
        usesLeft: uses,
        temporaryMode: 'fixed',
        fixedSkillId,
        currentSkillUid: null,
        chargeRateMult,
        currentEnergy: 0,
        state: 'charging',
        _justLoadedThisHit: true,
      };
      queueState.activeSlotStack.unshift(tSlot);
      createdSlots.push(tSlot);
    }
    return createdSlots;
  }

  // `queue` mode (including A15 列阵共振: base minSlots + matching base-energyCost count in waiting queue, Doc 11A §6)
  let count = Math.max(1, Math.floor(Number(spec.count) || 1));
  const targetEnergyCost =
    typeof spec.matchBaseEnergyCost === 'number'
      ? spec.matchBaseEnergyCost
      : typeof spec.referenceEnergyCost === 'number'
        ? spec.referenceEnergyCost
        : null;
  if (
    typeof spec.minSlots === 'number' ||
    typeof spec.maxSlots === 'number' ||
    targetEnergyCost !== null ||
    spec.matchWaitingSameCost
  ) {
    const minS = Math.max(1, Math.floor(Number(spec.minSlots) || 1));
    const maxS = Math.max(minS, Math.floor(Number(spec.maxSlots) || 3));
    const freqByCost = new Map();
    let bestFreq = 0;
    for (const uid of queueState.waitingQueueUids) {
      const inst = getSkillInstanceByUid(queueState, uid);
      const def = inst ? resolveSkillDef(inst.defId, data) : null;
      if (!def) continue;
      const cKey = Number(def.energyCost) || 0;
      const f = (freqByCost.get(cKey) || 0) + 1;
      freqByCost.set(cKey, f);
      if (f > bestFreq) bestFreq = f;
    }
    if (targetEnergyCost !== null) {
      const matchCount = freqByCost.get(targetEnergyCost) || 0;
      count = clamp(minS + matchCount, minS, maxS);
    } else {
      count = clamp(bestFreq, minS, maxS);
    }
  }

  for (let i = 0; i < count; i++) {
    const pulledUid = queueState.waitingQueueUids.length > 0 ? queueState.waitingQueueUids.shift() : null;
    const tSlot = {
      slotKind: 'temporary',
      slotId: `slot_temp_${queueState.nextTempSlotSeq++}`,
      usesLeft: uses,
      temporaryMode: 'queue',
      currentSkillUid: pulledUid,
      chargeRateMult,
      currentEnergy: 0,
      state: pulledUid ? 'charging' : 'idle',
      _justLoadedThisHit: true,
    };
    queueState.activeSlotStack.unshift(tSlot);
    createdSlots.push(tSlot);
  }

  return createdSlots;
}

/**
 * Fires a ready slot, handling temporary slot uses/removal, self-buff redirection,
 * pre-return temporary slot creation, normal/charge/derived card routing, top-reinsert, and bottom-up refill.
 */
export function fireReadySlot(queueState, slotId, context = {}, data = null) {
  const stack = queueState?.activeSlotStack || [];
  const slotIdx = stack.findIndex((s) => s && s.slotId === slotId);
  if (slotIdx < 0) return null;

  const slot = stack[slotIdx];
  if (slot.state !== 'ready') return null;

  const isTemp = slot.slotKind === 'temporary';
  const isFixedTemp = isTemp && slot.temporaryMode === 'fixed';
  const skillUid = isFixedTemp ? `fixed_${slot.slotId}_${slot.usesLeft}` : slot.currentSkillUid;
  const skillInst = isFixedTemp ? null : getSkillInstanceByUid(queueState, skillUid);
  const skillDef = isFixedTemp
    ? resolveSkillDef(slot.fixedSkillId, data)
    : skillInst
      ? resolveSkillDef(skillInst.defId, data)
      : null;

  if (!skillDef) return null;

  const {
    globalStats,
    slotLocalStats = null,
    combatRng = null,
    onBeforeCardReturn = null,
  } = context;

  // Temporary slot self-buff redirection: pick 1 random permanent slot with equal probability (Doc 04 §3.2.1)
  let selfBuffTargetSlotId = slot.slotId;
  let redirectedSelfBuff = false;
  if (isTemp) {
    const permSlots = stack.filter((s) => s && s.slotKind !== 'temporary');
    if (permSlots.length > 0) {
      const picked =
        combatRng && typeof combatRng.pickOne === 'function'
          ? combatRng.pickOne(permSlots)
          : permSlots[0];
      selfBuffTargetSlotId = picked.slotId;
      redirectedSelfBuff = true;
    } else {
      selfBuffTargetSlotId = null;
    }
  }

  // Per Doc 04 §3.2.1: slot-opening skills read waitingQueue & load new temp slots BEFORE returning self to queue/cooldown!
  let createdTempSlots = [];
  if (skillDef.temporarySlots) {
    createdTempSlots = createTemporarySlots(
      queueState,
      {
        ...skillDef.temporarySlots,
        matchBaseEnergyCost:
          skillDef.temporarySlots.matchBaseEnergyCost ??
          skillDef.temporarySlots.referenceEnergyCost ??
          (skillDef.id === 'review:skill.a15' ? skillDef.energyCost : undefined),
      },
      data,
    );
  }
  if (typeof onBeforeCardReturn === 'function') {
    onBeforeCardReturn({ slot, skillDef, skillUid, selfBuffTargetSlotId });
  }

  // Re-locate `slot` index in case `createTemporarySlots` unshifted new temporary slots above it!
  const currentIdx = stack.indexOf(slot);
  if (currentIdx >= 0) {
    stack.splice(currentIdx, 1);
  }

  // Route fired card according to kind (`normal` -> waiting tail, `charge` -> rechargingQueue, `derived` -> destroyed)
  let cardDestination = 'destroyed';
  let rechargeInfo = null;

  if (!isFixedTemp && skillInst) {
    if (skillInst.isDerived || isDerivedSkillDef(skillDef)) {
      // Derived card: permanently destroyed on cast!
      const ownIdx = queueState.ownedSkills.indexOf(skillInst);
      if (ownIdx >= 0) queueState.ownedSkills.splice(ownIdx, 1);
      cardDestination = 'destroyed';
    } else if (skillDef.kind === 'charge' && Number(skillDef.rechargeSeconds) > 0) {
      const flatReduce = slotLocalStats ? slotLocalStats.cdFlatReduce : globalStats?.cdFlatReduce || 0;
      const hastePct = (globalStats?.cdHastePct || 0) + (globalStats?.skillRechargeHastePct || 0);
      const stasisMult = !isTemp && slotLocalStats?.chargeSkillRechargeMult ? slotLocalStats.chargeSkillRechargeMult : 1.0;
      const cd = computeCooldown(skillDef.rechargeSeconds, flatReduce, hastePct, stasisMult);
      rechargeInfo = {
        uid: skillInst.uid,
        remainingSec: cd.tFinal,
        initialTotalSec: cd.tFinal,
        cooldownDetail: cd,
      };
      queueState.rechargingQueue.push({
        uid: skillInst.uid,
        remainingSec: cd.tFinal,
        initialTotalSec: cd.tFinal,
      });
      cardDestination = 'recharging';
    } else {
      queueState.waitingQueueUids.push(skillInst.uid);
      cardDestination = 'waiting';
    }
  }

  // Cycle or destroy the slot itself
  let tempSlotExpired = false;
  if (isTemp) {
    slot.usesLeft = Math.max(0, (Number(slot.usesLeft) || 1) - 1);
    slot.currentSkillUid = null;
    slot.currentEnergy = 0;
    slot.state = 'idle';
    if (slot.usesLeft > 0) {
      stack.unshift(slot);
    } else {
      tempSlotExpired = true;
    }
  } else {
    // Permanent slot keeps slotId, badgeIndex, sourceModuleInstanceId, shrineInscription and reinserts at top!
    slot.currentSkillUid = null;
    slot.chargeRateMult = 1;
    slot.currentEnergy = 0;
    slot.state = 'idle';
    stack.unshift(slot);
  }

  // Refill empty slots from bottom to top, marking newly loaded cards so this exact hit doesn't charge them
  const refilledSlotIds = refillEmptySlots(queueState, data, { markJustLoaded: true });

  return {
    slotId: slot.slotId,
    slotKind: slot.slotKind,
    badgeIndex: slot.badgeIndex || null,
    isTemporarySlot: isTemp,
    tempSlotExpired,
    tempUsesRemaining: isTemp ? slot.usesLeft : null,
    skillUid,
    skillDef,
    cardDestination,
    rechargeInfo,
    selfBuffTargetSlotId,
    redirectedSelfBuff,
    createdTempSlots,
    refilledSlotIds,
  };
}

/**
 * Advances `rechargingQueue` timers during combat (frozen in interwave), returning ready cards to waiting tail.
 */
export function stepRechargingQueue(queueState, dtSec, data = null) {
  const dt = Math.max(0, Number(dtSec) || 0);
  if (dt <= 0 || !Array.isArray(queueState?.rechargingQueue) || queueState.rechargingQueue.length === 0) {
    return [];
  }

  const returnedUids = [];
  const stillRecharging = [];

  for (const entry of queueState.rechargingQueue) {
    entry.remainingSec -= dt;
    if (entry.remainingSec <= 1e-9) {
      queueState.waitingQueueUids.push(entry.uid);
      returnedUids.push(entry.uid);
    } else {
      stillRecharging.push(entry);
    }
  }

  queueState.rechargingQueue = stillRecharging;
  if (returnedUids.length > 0) {
    refillEmptySlots(queueState, data);
  }
  return returnedUids;
}

/**
 * Enqueues a newly acquired skill (from draft, skill book, event) or a derived skill (`enqueueDerived`) at queue tail.
 */
export function enqueueNewSkill(queueState, skillDefId, data = null, opts = {}) {
  if (!queueState || !skillDefId) return null;
  if (!queueState.nextSkillUidSeq) queueState.nextSkillUidSeq = (queueState.ownedSkills?.length || 0) + 1;

  const def = resolveSkillDef(skillDefId, data);
  const isDerived = Boolean(opts.forceDerived || isDerivedSkillDef(def));
  const uid = `sk_${queueState.nextSkillUidSeq++}`;

  const inst = { uid, defId: skillDefId, isDerived };
  queueState.ownedSkills.push(inst);
  queueState.waitingQueueUids.push(uid);

  refillEmptySlots(queueState, data, { markJustLoaded: Boolean(opts.inCombatHit) });
  return inst;
}

/**
 * Permanently removes an owned skill by UID (card removal consumable or scroll rubbing trade, Doc 04 §3.2.1 & Doc 07 §5.2).
 */
export function removeOwnedSkillByUid(queueState, uid, data = null) {
  if (!queueState || !uid) return { ok: false, reason: 'invalid_uid' };
  const idx = (queueState.ownedSkills || []).findIndex((s) => s.uid === uid);
  if (idx < 0) return { ok: false, reason: 'skill_not_owned' };

  const targetInst = queueState.ownedSkills[idx];
  const nonDerivedCount = queueState.ownedSkills.filter((s) => !s.isDerived).length;
  if (!targetInst.isDerived && nonDerivedCount <= 1 && !data?._allowEmptyForMigration) {
    return { ok: false, reason: 'must_keep_at_least_one_skill', reasonText: '至少保留 1 张可循环技能' };
  }

  queueState.ownedSkills.splice(idx, 1);

  // Remove from waitingQueueUids
  const wIdx = queueState.waitingQueueUids.indexOf(uid);
  if (wIdx >= 0) queueState.waitingQueueUids.splice(wIdx, 1);

  // Remove from rechargingQueue
  const rIdx = queueState.rechargingQueue.findIndex((r) => r.uid === uid);
  if (rIdx >= 0) queueState.rechargingQueue.splice(rIdx, 1);

  // Remove from activeSlotStack (preserving permanent slot or temporary slot usesLeft, setting to idle!)
  for (const slot of queueState.activeSlotStack || []) {
    if (slot && slot.currentSkillUid === uid) {
      slot.currentSkillUid = null;
      slot.currentEnergy = 0;
      slot.state = 'idle';
    }
  }

  refillEmptySlots(queueState, data);
  return { ok: true, removedSkill: targetInst };
}

/**
 * Synchronizes permanent slots with deployed backpack `slotModule` items during interwave (Doc 07 §5.2).
 * - Preserves slot identity, badgeIndex, shrineInscription, card UID, and energy when the same module instance stays/returns.
 * - When multiple modules are unequipped/sold, collects their loaded cards from BOTTOM to TOP of original stack order
 *   and prepends them as a batch BEFORE the head of `waitingQueueUids`!
 * - New modules enter at the TOP of `activeSlotStack` in `acquiredOrder` with 0 energy, then refill bottom-to-top.
 */
export function syncPermanentSlotsWithModules(
  queueState,
  inventoryState,
  basePermanentSlotCount = 1,
  data = null,
  interwaveSlotAnchorOrder = null,
) {
  if (!queueState || !inventoryState) return;

  const deployedModules = (inventoryState.items || [])
    .filter((it) => {
      if (it.location !== 'backpack') return false;
      const def = data ? resolveItemDef(it.defId, data) : null;
      return (it.category || def?.category) === ITEM_CATEGORIES.SLOT_MODULE;
    })
    .sort((a, b) => (a.acquiredOrder || 0) - (b.acquiredOrder || 0));

  const maxAllowedModules = Math.max(0, GAME_CONFIG.MAX_PERMANENT_SLOTS - Math.max(1, basePermanentSlotCount));
  const activeModules = deployedModules.slice(0, maxAllowedModules);
  const activeModuleIds = new Set(activeModules.map((m) => m.instanceId));

  // Build ordering lookup from interwave entry anchor (if available) or current stack index
  const orderRank = new Map();
  if (Array.isArray(interwaveSlotAnchorOrder)) {
    interwaveSlotAnchorOrder.forEach((sId, idx) => orderRank.set(sId, idx));
  }
  queueState.activeSlotStack.forEach((s, idx) => {
    if (!orderRank.has(s.slotId)) {
      orderRank.set(s.slotId, 1000 + idx);
    }
  });

  // Identify removed module slots
  const removedModuleSlots = [];
  const keptStack = [];
  for (const slot of queueState.activeSlotStack) {
    if (slot.slotKind === 'module' && !activeModuleIds.has(slot.sourceModuleInstanceId)) {
      removedModuleSlots.push(slot);
    } else {
      keptStack.push(slot);
    }
  }

  // Return cards from removed module slots in BOTTOM-to-TOP original order as a batch BEFORE waitingQueue head (Doc 07 §5.2)!
  if (removedModuleSlots.length > 0) {
    removedModuleSlots.sort((a, b) => (orderRank.get(b.slotId) ?? 0) - (orderRank.get(a.slotId) ?? 0));
    const batchToPrepend = [];
    for (const rSlot of removedModuleSlots) {
      if (rSlot.currentSkillUid && getSkillInstanceByUid(queueState, rSlot.currentSkillUid)) {
        batchToPrepend.push(rSlot.currentSkillUid);
      }
    }
    if (batchToPrepend.length > 0) {
      queueState.waitingQueueUids = [...batchToPrepend, ...queueState.waitingQueueUids];
    }
  }

  // Ensure base permanent slots match `basePermanentSlotCount`
  const usedBadges = new Set(keptStack.filter((s) => s.slotKind !== 'temporary').map((s) => s.badgeIndex));
  function nextBadge() {
    for (let b = 1; b <= GAME_CONFIG.MAX_PERMANENT_SLOTS; b++) {
      if (!usedBadges.has(b)) {
        usedBadges.add(b);
        return b;
      }
    }
    return 1;
  }

  let currentBaseCount = keptStack.filter((s) => s.slotKind === 'base').length;
  while (currentBaseCount < basePermanentSlotCount && keptStack.filter((s) => s.slotKind !== 'temporary').length < GAME_CONFIG.MAX_PERMANENT_SLOTS) {
    const badge = nextBadge();
    keptStack.unshift({
      slotKind: 'base',
      slotId: `slot_base_${badge}`,
      badgeIndex: badge,
      shrineInscription: null,
      currentSkillUid: null,
      chargeRateMult: 1,
      currentEnergy: 0,
      state: 'idle',
    });
    currentBaseCount += 1;
  }

  // Add newly deployed modules at TOP of stack in acquiredOrder (Doc 07 §5.2: "新槽从顶部加入，初始能量为 0。多件按获得顺序依次入栈")
  const existingModuleIds = new Set(
    keptStack.filter((s) => s.slotKind === 'module').map((s) => s.sourceModuleInstanceId),
  );
  for (const modItem of activeModules) {
    if (existingModuleIds.has(modItem.instanceId)) continue;
    const badge = nextBadge();
    const slotId = modItem.boundSlotId || `slot_mod_${modItem.instanceId}`;
    modItem.boundSlotId = slotId;
    keptStack.unshift({
      slotKind: 'module',
      slotId,
      badgeIndex: badge,
      sourceModuleInstanceId: modItem.instanceId,
      shrineInscription: null,
      currentSkillUid: null,
      chargeRateMult: 1,
      currentEnergy: 0,
      state: 'idle',
    });
  }

  queueState.activeSlotStack = keptStack;
  refillEmptySlots(queueState, data);
}

/**
 * Describes where every owned skill currently sits (for 真名剥离秘典 removal UI preview, Doc 18 §3.2).
 */
export function describeOwnedSkillLocations(queueState) {
  const locMap = {};
  if (!queueState) return locMap;

  queueState.waitingQueueUids.forEach((uid, idx) => {
    locMap[uid] = { zone: 'waiting', index: idx + 1, label: `等待顺位 #${idx + 1}` };
  });

  for (const r of queueState.rechargingQueue || []) {
    locMap[r.uid] = {
      zone: 'recharging',
      remainingSec: r.remainingSec,
      label: `回队冷却剩余 ${r.remainingSec.toFixed(1)}s`,
    };
  }

  const romans = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'];
  for (const slot of queueState.activeSlotStack || []) {
    if (!slot?.currentSkillUid) continue;
    if (slot.slotKind === 'temporary') {
      locMap[slot.currentSkillUid] = {
        zone: 'tempSlot',
        slotId: slot.slotId,
        label: `临时栏借用中（余 ${slot.usesLeft} 次）`,
      };
    } else {
      const roman = romans[(slot.badgeIndex || 1) - 1] || `${slot.badgeIndex}`;
      locMap[slot.currentSkillUid] = {
        zone: 'permanentSlot',
        slotId: slot.slotId,
        badgeIndex: slot.badgeIndex,
        label: `${roman}号槽中`,
      };
    }
  }

  return locMap;
}

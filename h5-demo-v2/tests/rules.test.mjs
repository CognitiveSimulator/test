/**
 * H5 Demo v2 — Stage 3 Comprehensive Headless Rules & Cross-Module Regression Suite
 * Covers Docs 04, 05, 06, 07, 08, 09, 10, 11, 11A, 11B, 12, 13, 14, 15, 16, 17, 18.
 * Run with: node --test h5-demo-v2/tests/rules.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GAME_CONFIG,
  GAME_SCREENS,
  PORTAL_STATES,
  SUMMON_MODES,
  DEFAULT_BASE_STATS,
  gemLevelFromExp,
  gemProgressInfo,
} from '../src/core/contracts.js';
import { DESIGN_TOKENS } from '../src/theme/design_tokens.js';
import { DATA_REGISTRY, createDataRegistry } from '../src/data/index.js';
import {
  createRngCluster,
  restoreRngCluster,
  createSfc32Stream,
  computeCharacterStats,
  computeDamageEvent,
  computeCooldown,
  computeRemovalPrice,
  computeResaleValue,
  computeSlotLocalStats,
  detectSoulLinkConflicts,
  resolveActiveGemSynergies,
  rotatePoint,
  getItemWorldCells,
  addExpansionKills,
  unlockCell,
  resolveStarLinks,
  findCraftCandidates,
  applyPostWaveCrafts,
  socketGemItem,
  fuseGemItems,
  extractSocketedGem,
  buildStarterDeckPreview,
  computeSkillBonds,
  createInitialSkillQueue,
  chargeSlots,
  findBottomReadySlot,
  fireReadySlot,
  createTemporarySlots,
  getSlotEffectiveEnergyCost,
  checkCircleInClosedSector,
  sweptSegmentCircleEntry,
  createCombatState,
  stepCombatFrame,
  summonWaveBoss,
  executePortalExitPipeline,
  generateMerchantShop,
  openPaidChestInLootList,
  createDefaultMetaProfile,
  upgradeAstrolabeNode,
  downgradeAstrolabeNode,
  resetAllAstrolabe,
  computeStardustSettlement,
  buildMetaSettlementReceipt,
  applyMetaSettlementReceipt,
  createMemoryStorageAdapter,
  createSaveManager,
  createGameController,
} from '../src/engine/index.js';
import { createArenaRenderer, getSvgIcon, renderMiniGridSvg } from '../src/render/index.js';

const DATA = createDataRegistry();

function approxEqual(actual, expected, eps = 1e-4, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${msg ? `${msg}: ` : ''}expected ${actual} to be within ${eps} of ${expected}`,
  );
}

/**
 * Helper to start a deterministic headless controller with memory storage.
 */
async function bootController({
  heroId = 'hero_astra',
  soulLinks = [],
  modeId = 'm2_10',
  difficultyId = 1,
  seed = 'TEST-SEED-0001',
  metaSetup = null,
  storage = null,
} = {}) {
  const memStorage = storage || createMemoryStorageAdapter();
  let fakeNow = 1700000000000;
  const ctrl = createGameController({
    data: DATA,
    storage: memStorage,
    nowFn: () => (fakeNow += 1000),
  });
  await ctrl.init();
  if (typeof metaSetup === 'function') {
    metaSetup(ctrl.getState().metaProfile, ctrl);
  }
  ctrl.setLobbyMode(modeId);
  ctrl.setLobbyDifficulty(difficultyId);
  ctrl.setLobbyHero(heroId);
  if (soulLinks[0]) ctrl.setLobbySoulLink(0, soulLinks[0]);
  if (soulLinks[1]) ctrl.setLobbySoulLink(1, soulLinks[1]);
  ctrl.setLobbyCustomSeed(seed);
  return { ctrl, storage: memStorage };
}

/**
 * Helper to transition a running combat controller cleanly into Wave 1 interwave.
 */
async function clearWaveOneToInterwave(ctrl) {
  const st = ctrl.getState();
  const combat = st.combat;
  combat.waveKills = combat.killTarget;
  combat.portal.state = PORTAL_STATES.PORTAL_OPEN;
  combat.portal.portalOpen = true;
  combat.player.x = GAME_CONFIG.PORTAL_X;
  combat.player.y = GAME_CONFIG.PORTAL_Y;
  combat.prevInteractDown = false;
  const res = ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
  assert.equal(res.event, 'entered_interwave');
  await ctrl.flushPendingSaves();
  return ctrl.getState();
}

// ============================================================================
// 1. 7-LAYER ORTHOGONAL DAMAGE PIPELINE & DUAL-AXIS COOLDOWN (Doc 05 §3)
// ============================================================================

describe('1. 7-Layer Orthogonal Damage Pipeline & Dual-Axis Cooldown (Doc 05)', () => {
  it('L1..L7 additive inside layer, multiplicative across layers', () => {
    const attackerStats = {
      ...DEFAULT_BASE_STATS,
      spellPower: 100,
      allDmgPct: 0.2,      // L1 = 1.2
      magicDmgPct: 0.3,    // L2 = 1.3
      fireDmgPct: 0.25,    // L3 = 1.25
      directDmgPct: 0.15,  // L4 = 1.15
      skillDmgPct: 0.2,    // L5 = 1 + 0.2 + 0.1 = 1.3 (additive within L5!)
      aoeDmgPct: 0.1,
      eliteBossDmgPct: 0.25, // L6 = 1 + 0.25 + 0.15 + 0.10 = 1.5 (additive within L6!)
      vsShieldedDmgPct: 0.15,
      vsDebuffedDmgPct: 0.10,
      critRatePct: 0,
    };
    const attackerRules = {
      moreDamage: [
        { requireTags: ['fire'], value: 0.2 }, // L7: (1 + 0.5 slot) * 1.2 = 1.8
      ],
    };
    const target = {
      rank: 'elite',
      maxHp: 1000,
      hp: 800,
      currentShield: 50,
      armor: 0,
      magicResist: 0,
      statuses: { burn: { stacks: 2, remainingSec: 2 } }, // 1 active debuff type
    };

    const res = computeDamageEvent({
      damageSpec: {
        damageTrack: 'magic',
        scalings: [{ stat: 'spellPower', coeff: 1.0 }],
        extraTags: ['magic', 'fire', 'direct', 'aoe'],
      },
      attackerStats,
      attackerRules,
      target,
      skillTags: ['skill'],
      slotDmgPct: 0.5,
      forceCrit: false,
    });

    approxEqual(res.layers.L1, 1.2, 1e-6, 'L1');
    approxEqual(res.layers.L2, 1.3, 1e-6, 'L2');
    approxEqual(res.layers.L3, 1.25, 1e-6, 'L3');
    approxEqual(res.layers.L4, 1.15, 1e-6, 'L4');
    approxEqual(res.layers.L5, 1.3, 1e-6, 'L5 additive');
    approxEqual(res.layers.L6, 1.5, 1e-6, 'L6 additive');
    approxEqual(res.layers.L7, 1.8, 1e-6, 'L7 slot * more');

    const expected = Math.round(100 * 1.2 * 1.3 * 1.25 * 1.15 * 1.3 * 1.5 * 1.8);
    assert.equal(res.finalDamage, expected);
  });

  it('crit defaults: direct defaults true, dot and reflect default false unless rules unlock', () => {
    const stats = { ...DEFAULT_BASE_STATS, attackPower: 100, critRatePct: 1.0, critDmgPct: 0.5 };
    const target = { armor: 0, magicResist: 0, maxHp: 500, hp: 500 };

    const directRes = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'direct'] },
      attackerStats: stats,
      target,
    });
    assert.equal(directRes.isCrit, true);
    assert.equal(directRes.finalDamage, 150);

    const dotRes = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'bleed', 'dot'] },
      attackerStats: stats,
      target,
    });
    assert.equal(dotRes.isCrit, false);
    assert.equal(dotRes.finalDamage, 100);

    const dotUnlocked = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'bleed', 'dot'] },
      attackerStats: stats,
      attackerRules: { canDotCrit: true },
      target,
    });
    assert.equal(dotUnlocked.isCrit, true);
    assert.equal(dotUnlocked.finalDamage, 150);

    const reflectRes = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'reflect'] },
      attackerStats: stats,
      target,
    });
    assert.equal(reflectRes.isCrit, false);
    assert.equal(reflectRes.finalDamage, 100);

    const reflectUnlocked = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'reflect'] },
      attackerStats: stats,
      attackerRules: { canReflectCrit: true },
      target,
    });
    assert.equal(reflectUnlocked.isCrit, true);
    assert.equal(reflectUnlocked.finalDamage, 150);
  });

  it('%-then-flat pen, hyperbolic K=100 defense incl. negative defense, and true track shield bypass', () => {
    const baseStats = {
      ...DEFAULT_BASE_STATS,
      attackPower: 100,
      critRatePct: 0,
      physPenPct: 0.5,
      physPenFlat: 80,
    };

    // Target armor 100 -> % pen: 100 * (1 - 0.5) = 50 -> flat pen: 50 - 80 = -30
    // Hyperbolic negative def: 2 - 100 / (100 - (-30)) = 2 - 100/130 ≈ 1.230769
    const negDefRes = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'direct'] },
      attackerStats: baseStats,
      target: { armor: 100, maxHp: 500, hp: 500 },
      forceCrit: false,
    });
    approxEqual(negDefRes.effDef, -30, 1e-6, 'effDef after %-then-flat');
    approxEqual(negDefRes.defMult, 2 - 100 / 130, 1e-6, 'negative hyperbolic defMult');
    assert.equal(negDefRes.finalDamage, Math.round(100 * (2 - 100 / 130)));

    // Positive armor 100 with zero pen -> 100 / (100 + 100) = 0.5 -> 50 dmg
    const posDefRes = computeDamageEvent({
      damageSpec: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['physical', 'direct'] },
      attackerStats: { ...DEFAULT_BASE_STATS, attackPower: 100, critRatePct: 0 },
      target: { armor: 100, maxHp: 500, hp: 500 },
      forceCrit: false,
    });
    approxEqual(posDefRes.defMult, 0.5, 1e-6);
    assert.equal(posDefRes.finalDamage, 50);

    // True damage ignores 500 armor/MR and sets bypassesShield = true
    const trueRes = computeDamageEvent({
      damageSpec: { damageTrack: 'true', scalings: [{ stat: 'attackPower', coeff: 1 }], extraTags: ['true', 'direct'] },
      attackerStats: { ...DEFAULT_BASE_STATS, attackPower: 100, critRatePct: 0 },
      target: { armor: 500, magicResist: 500, currentShield: 200, maxHp: 500, hp: 500 },
      forceCrit: false,
    });
    assert.equal(trueRes.bypassesShield, true);
    approxEqual(trueRes.defMult, 1.0, 1e-6);
    assert.equal(trueRes.finalDamage, 100);
  });

  it('dual-axis cooldown: flat floor, negative-haste smooth branch, and <0.15s overflow multi-trigger', () => {
    // Flat reduce floor: max(0.3, 0.3 * 2.0) = 0.6s even if flatReduce = 1.9
    const floorCd = computeCooldown(2.0, 1.9, 0, 1);
    approxEqual(floorCd.tEffBase, 0.6, 1e-6);
    approxEqual(floorCd.tFinal, 0.6, 1e-6);

    // Negative haste (-50%): S = 1 / (1 - (-0.5)) = 1 / 1.5 -> T_raw = 2.0 * 1.5 = 3.0s
    const negCd = computeCooldown(2.0, 0, -0.5, 1);
    approxEqual(negCd.speedMult, 1 / 1.5, 1e-6);
    approxEqual(negCd.tRaw, 3.0, 1e-6);
    approxEqual(negCd.tFinal, 3.0, 1e-6);
    assert.equal(negCd.overflowExtraExpected, 0);

    // Extreme negative haste (-200%): smooth, never divides by zero -> T_raw = 2.0 * 3.0 = 6.0s
    const extremeNegCd = computeCooldown(2.0, 0, -2.0, 1);
    approxEqual(extremeNegCd.tFinal, 6.0, 1e-6);

    // Overflow <0.15s: base=1.0, flat=0.7 -> tEff=0.30; haste=+200% (S=3) -> tRaw=0.10 < 0.15
    // T_final = 0.15, overflowExtraExpected = 0.15/0.10 - 1 = 0.50
    const overCd = computeCooldown(1.0, 0.7, 2.0, 1);
    approxEqual(overCd.tRaw, 0.10, 1e-6);
    approxEqual(overCd.tFinal, 0.15, 1e-6);
    approxEqual(overCd.overflowExtraExpected, 0.5, 1e-6);
  });
});

// ============================================================================
// 2. BOTTOM-FIRST QUEUE, PERMANENT SLOTS & TEMPORARY SLOTS (Docs 04, 11A)
// ============================================================================

describe('2. Bottom-First Slot Cycling & Temporary Slots (Docs 04, 11A)', () => {
  it('Bottom-First firing, top-reinsert cycling & permanent slot identity/enchant retention', () => {
    const queue = createInitialSkillQueue({
      primaryHeroId: 'hero_astra',
      inventoryState: {
        items: [
          { instanceId: 'mod_1', defId: 'astral:item.mod_gale', category: 'slotModule', location: 'backpack', acquiredOrder: 1 },
        ],
      },
      baseSlotCount: 1,
      data: DATA,
    });

    assert.equal(queue.activeSlotStack.length, 2);
    const topSlot = queue.activeSlotStack[0];
    const bottomSlot = queue.activeSlotStack[1];
    bottomSlot.shrineInscription = { inscriptionId: 'shrine_overload', name: '过载重炮铭刻', modifiers: [{ stat: 'slotDmgPct', op: 'flat', value: 0.65, scope: 'selfSlot' }] };
    const bottomId = bottomSlot.slotId;
    const bottomBadge = bottomSlot.badgeIndex;

    // Fill both slots to ready
    topSlot.state = 'ready';
    topSlot.currentEnergy = 99;
    bottomSlot.state = 'ready';
    bottomSlot.currentEnergy = 99;

    // Bottom-First picks index length-1
    const picked = findBottomReadySlot(queue);
    assert.equal(picked.slotId, bottomId, 'Bottom-most ready slot must fire first');

    const fireRes = fireReadySlot(queue, picked.slotId, { globalStats: DEFAULT_BASE_STATS }, DATA);
    assert.ok(fireRes);
    assert.equal(fireRes.slotId, bottomId);

    // Fired permanent slot reinserts at index 0 (top) keeping identity, badgeIndex, and shrineInscription!
    assert.equal(queue.activeSlotStack[0].slotId, bottomId);
    assert.equal(queue.activeSlotStack[0].badgeIndex, bottomBadge);
    assert.equal(queue.activeSlotStack[0].shrineInscription?.inscriptionId, 'shrine_overload');
    // Former topSlot slid down to index 1 (now bottom-most ready!)
    assert.equal(queue.activeSlotStack[1].slotId, topSlot.slotId);
    assert.equal(findBottomReadySlot(queue).slotId, topSlot.slotId);
  });

  it('temporary slots: white mode (×2.5 charge), fixed mode excluded from ownedSkills/bonds, usesLeft only decrements on cast, self-buff redirects, ignores expansion penalty', () => {
    const queue = createInitialSkillQueue({
      primaryHeroId: 'hero_astra',
      inventoryState: {
        items: [
          { instanceId: 'mod_1', defId: 'astral:item.mod_overload', category: 'slotModule', location: 'backpack', acquiredOrder: 1 },
        ],
      },
      baseSlotCount: 1,
      data: DATA,
    });
    const ownedCountBefore = queue.ownedSkills.length;

    // Fixed temp slot (e.g. G12 blue skill) does NOT enter ownedSkills or skill bonds
    const fixedSlots = createTemporarySlots(
      queue,
      { mode: 'fixed', count: 1, uses: 2, fixedSkillId: 'review:skill.a15', chargeRateMult: 1 },
      DATA,
    );
    assert.equal(fixedSlots.length, 1);
    assert.equal(queue.ownedSkills.length, ownedCountBefore, 'fixed temp slot must not enter ownedSkills');
    assert.equal(computeSkillBonds(queue.ownedSkills, DATA).aegis.distinctTierCount, 0, 'fixed temp slot must not affect bonds');

    // Temporary slot ignores permanent-slot-expansion penalty (+10% energyCost from mod_overload)
    const statsWithPenalty = { ...DEFAULT_BASE_STATS, slotEnergyCostPct: 0.10 };
    const expansionPenalties = { slotEnergyCostPct: 0.10, disableAutoCharge: false, disableAttackCharge: false };
    const permCost = getSlotEffectiveEnergyCost(
      queue.activeSlotStack.find((s) => s.slotKind === 'base'),
      DATA.skillMap['review:skill.c01'],
      statsWithPenalty,
      null,
      expansionPenalties,
    );
    const tempCost = getSlotEffectiveEnergyCost(
      fixedSlots[0],
      DATA.skillMap['review:skill.c01'],
      statsWithPenalty,
      null,
      expansionPenalties,
    );
    assert.ok(permCost > tempCost, `permanent slot (${permCost}) should pay expansion penalty while temp slot (${tempCost}) ignores it`);
    approxEqual(tempCost, 9, 1e-4, 'temp slot ignores permanent expansion penalty');

    // White mode (A24): pulls tier-1 non-derived cards preserving UIDs, with 2.5x attack chargeRateMult
    const whiteSlots = createTemporarySlots(
      queue,
      { mode: 'white', maxSlots: 5, uses: 1, chargeRateMult: 2.5 },
      DATA,
    );
    assert.equal(whiteSlots.length, 3, 'waiting queue had 3 tier-1 starter cards');
    assert.equal(whiteSlots[0].chargeRateMult, 2.5);
    assert.equal(queue.waitingQueueUids.length, 0);

    // Clear _justLoadedThisHit and test 2.5x attack charge: 3 * 2.5 = 7.5 on C01 (cost 9), usesLeft unchanged while charging/ready
    delete whiteSlots[0]._justLoadedThisHit;
    chargeSlots(queue, 'attack', 0, { globalStats: DEFAULT_BASE_STATS, slotExpansionPenalties: expansionPenalties }, DATA);
    approxEqual(whiteSlots[0].currentEnergy, 7.5, 1e-4, 'A24 white slot gets 2.5x attack charge');
    assert.equal(whiteSlots[0].usesLeft, 1, 'usesLeft does NOT decrement on charge');

    // Second attack fills to ready; still usesLeft = 1 until actually fired!
    chargeSlots(queue, 'attack', 0, { globalStats: DEFAULT_BASE_STATS, slotExpansionPenalties: expansionPenalties }, DATA);
    assert.equal(whiteSlots[0].state, 'ready');
    assert.equal(whiteSlots[0].usesLeft, 1, 'usesLeft does NOT decrement just by becoming ready');

    // Firing temp slot redirects self-buff to a permanent slot & removes 1-use temp slot
    const rng = createSfc32Stream('TEMP-REDIRECT');
    const permSlotIds = new Set(queue.activeSlotStack.filter((s) => s.slotKind !== 'temporary').map((s) => s.slotId));
    const fireTempRes = fireReadySlot(queue, whiteSlots[0].slotId, { globalStats: DEFAULT_BASE_STATS, combatRng: rng }, DATA);
    assert.equal(fireTempRes.isTemporarySlot, true);
    assert.equal(fireTempRes.redirectedSelfBuff, true);
    assert.ok(permSlotIds.has(fireTempRes.selfBuffTargetSlotId), 'temp self-buff must redirect to a permanent slot');
    assert.equal(fireTempRes.tempSlotExpired, true);
    assert.equal(queue.activeSlotStack.some((s) => s.slotId === whiteSlots[0].slotId), false);
  });

  it('A15 列阵共振 Doc 11A §6 check: 0/1/2/3 matching 24-cost cards in waiting queue open 1/2/3/3 temp slots', () => {
    const cases = [
      { matching24Count: 0, expectedSlots: 1 },
      { matching24Count: 1, expectedSlots: 2 },
      { matching24Count: 2, expectedSlots: 3 },
      { matching24Count: 3, expectedSlots: 3 },
    ];
    for (const tc of cases) {
      const owned = [
        { uid: 'sk_a15', defId: 'review:skill.a15', isDerived: false },
      ];
      const waiting = [];
      for (let i = 0; i < tc.matching24Count; i++) {
        // review:skill.a16 has energyCost: 24
        const uid = `sk_m_${i}`;
        owned.push({ uid, defId: 'review:skill.a16', isDerived: false });
        waiting.push(uid);
      }
      // Also add a non-24-cost card
      owned.push({ uid: 'sk_other', defId: 'review:skill.c01', isDerived: false });
      waiting.push('sk_other');

      const queue = {
        nextSkillUidSeq: 100,
        nextTempSlotSeq: 1,
        ownedSkills: owned,
        waitingQueueUids: waiting,
        rechargingQueue: [],
        activeSlotStack: [
          { slotKind: 'base', slotId: 'slot_base_1', badgeIndex: 1, shrineInscription: null, currentSkillUid: 'sk_a15', chargeRateMult: 1, currentEnergy: 24, state: 'ready' },
        ],
      };

      const res = fireReadySlot(queue, 'slot_base_1', { globalStats: DEFAULT_BASE_STATS }, DATA);
      assert.equal(
        res.createdTempSlots.length,
        tc.expectedSlots,
        `A15 with ${tc.matching24Count} matching 24-cost cards in waiting queue should open ${tc.expectedSlots} temp slots (Doc 11A §6), got ${res.createdTempSlots.length}`,
      );
    }
  });
});

// ============================================================================
// 3. 3-SOCKET GEMS: LEVEL SUMMING, EXP FUSION & EXTRACTION (Doc 12)
// ============================================================================

describe('3. 3-Socket Gems: Level Summing, 1/3/9/27/81 Fusion & Extraction (Doc 12)', () => {
  it('same-type level summing activates G08 (vitality >= 3, time >= 2) with Lv2+Lv1 vitality + Lv2 time', () => {
    const items = [
      { instanceId: 'g1', defId: 'astral:item.gem_vitality', category: 'gem', location: 'socket', socketIndex: 0, totalExp: 3 },  // Lv2
      { instanceId: 'g2', defId: 'astral:item.gem_vitality', category: 'gem', location: 'socket', socketIndex: 1, totalExp: 1 },  // Lv1 -> sum vitality = 3
      { instanceId: 'g3', defId: 'astral:item.gem_time', category: 'gem', location: 'socket', socketIndex: 2, totalExp: 3 },      // Lv2 -> sum time = 2
    ];
    const syn = resolveActiveGemSynergies(items, DATA, 'standard_15');
    assert.equal(syn.levelSums.vitality, 3);
    assert.equal(syn.levelSums.time, 2);
    assert.ok(syn.activeIds.includes('G08'), 'G08 生生不息 must activate with Lv2+Lv1 vitality and Lv2 time');
  });

  it('exp thresholds 1/3/9/27/81, Lv5 max cap reject, and special extraction preserving full totalExp', () => {
    assert.equal(gemLevelFromExp(1), 1);
    assert.equal(gemLevelFromExp(2), 1);
    assert.equal(gemLevelFromExp(3), 2);
    assert.equal(gemLevelFromExp(8), 2);
    assert.equal(gemLevelFromExp(9), 3);
    assert.equal(gemLevelFromExp(27), 4);
    assert.equal(gemLevelFromExp(81), 5);
    assert.equal(gemProgressInfo(81).isMax, true);

    const inv = {
      backpackCols: 8,
      backpackRows: 6,
      unlockedCells: [[2, 1], [3, 1], [2, 2], [3, 2]],
      stashCols: 4,
      stashRows: 2,
      items: [
        { instanceId: 'sock_g', defId: 'astral:item.gem_time', category: 'gem', location: 'socket', socketIndex: 0, totalExp: 27, paidPrice: 16 },
        { instanceId: 'mat_1', defId: 'astral:item.gem_time', category: 'gem', location: 'backpack', gridX: 2, gridY: 1, rotation: 0, totalExp: 54, paidPrice: 16 },
        { instanceId: 'mat_2', defId: 'astral:item.gem_time', category: 'gem', location: 'backpack', gridX: 3, gridY: 1, rotation: 0, totalExp: 1, paidPrice: 16 },
      ],
    };

    // 27 + 54 = 81 -> Lv5
    const fuse1 = fuseGemItems(inv, 'sock_g', 'mat_1', DATA);
    assert.equal(fuse1.ok, true);
    assert.equal(fuse1.newExp, 81);
    assert.equal(fuse1.newLevel, 5);
    assert.equal(fuse1.reachedLv5, true);

    // Reject fusing into Lv5 max gem
    const fuseMaxReject = fuseGemItems(inv, 'sock_g', 'mat_2', DATA);
    assert.equal(fuseMaxReject.ok, false);
    assert.equal(fuseMaxReject.reason, 'target_max_level');

    // Special extraction returns gem to free cell with full totalExp = 81!
    const ext = extractSocketedGem(inv, 0, DATA);
    assert.equal(ext.ok, true);
    assert.equal(ext.gem.totalExp, 81);
    assert.equal(gemLevelFromExp(ext.gem.totalExp), 5);
    assert.notEqual(ext.gem.location, 'socket');
  });
});

// ============================================================================
// 4. BACKPACK EXPANSION, STAR-LINK DE-DUP & POST-WAVE CRAFTING (Doc 07)
// ============================================================================

describe('4. Backpack Expansion, Star-Link De-Dup & Post-Wave Crafting (Doc 07)', () => {
  it('kill thresholds 10, 12, 14, caps at remaining locked cells, and cardinal-only unlock', () => {
    const inv = {
      backpackCols: 8,
      backpackRows: 6,
      unlockedCells: [[2, 1], [3, 1], [2, 2], [3, 2]], // 4 unlocked -> 44 locked
      expansion: { earned: 0, pending: 0, progress: 0, baseThreshold: 10, stepIncrement: 2 },
    };

    // 10 + 12 + 14 = 36 kills -> 3 pending, 0 progress
    const r1 = addExpansionKills(inv, 10);
    assert.equal(r1.gained, 1);
    assert.equal(r1.nextThreshold, 12);

    const r2 = addExpansionKills(inv, 12);
    assert.equal(r2.gained, 1);
    assert.equal(r2.nextThreshold, 14);

    const r3 = addExpansionKills(inv, 14);
    assert.equal(r3.gained, 1);
    assert.equal(inv.expansion.pending, 3);
    assert.equal(r3.nextThreshold, 16);

    // Diagonal cell [1, 0] is NOT cardinally adjacent -> rejected!
    const diagFail = unlockCell(inv, 1, 0);
    assert.equal(diagFail.ok, false);
    assert.equal(diagFail.reason, 'not_cardinal_adjacent');

    // Cardinal cell [1, 1] succeeds
    const cardOk = unlockCell(inv, 1, 1);
    assert.equal(cardOk.ok, true);
    assert.equal(inv.expansion.pending, 2);

    // Cap at remaining locked cells
    const nearFull = {
      backpackCols: 2,
      backpackRows: 2,
      unlockedCells: [[0, 0], [1, 0], [0, 1]], // only 1 locked cell left!
      expansion: { earned: 0, pending: 0, progress: 0, baseThreshold: 10, stepIncrement: 2 },
    };
    const capRes = addExpansionKills(nearFull, 100);
    assert.equal(capRes.gained, 1);
    assert.equal(nearFull.expansion.pending, 1);
    assert.equal(nearFull.expansion.progress, 0);
  });

  it('star-link de-dup (★/◆, duplicate dashed on multi-cell item, emptyCell maxCount=3)', () => {
    // Place 折光棱镜 (prism: ★ at [0,-1] & [1,-1], ◆ at [1,0]) below a 2×2 scatter_crossbow at (2,0)
    // Both ★ cells [2,1] and [3,1] hit the SAME scatter_crossbow instance -> first is 'active', second is 'duplicate'!
    const inv = {
      backpackCols: 8,
      backpackRows: 6,
      unlockedCells: [
        [2, 0], [3, 0], [4, 0],
        [2, 1], [3, 1], [4, 1],
        [2, 2], [3, 2], [4, 2],
        [2, 3], [3, 3], [4, 3],
      ],
      items: [
        { instanceId: 'w_xbow', defId: 'astral:item.scatter_crossbow', category: 'weapon', location: 'backpack', gridX: 2, gridY: 0, rotation: 0 },
        { instanceId: 'acc_prism', defId: 'astral:item.prism', category: 'accessory', location: 'backpack', gridX: 2, gridY: 2, rotation: 0 },
        { instanceId: 'mod_1', defId: 'astral:item.mod_gale', category: 'slotModule', location: 'backpack', gridX: 3, gridY: 2, rotation: 0, boundSlotId: 'slot_mod_1' },
        // Blank talisman at (4,2) has unlocked empty neighbors at (4,1), (4,3) -> 2 active empty cells (max 3)
        { instanceId: 'acc_blank', defId: 'astral:item.blank_talisman', category: 'accessory', location: 'backpack', gridX: 4, gridY: 2, rotation: 0 },
      ],
    };

    const links = resolveStarLinks(inv, DATA);
    const prismGroups = links.bySourceInstanceId['acc_prism'];
    assert.equal(prismGroups.piercing.activeCount, 1, '2x2 weapon hit by 2 ★ stars must de-dup to 1');
    const states = prismGroups.piercing.cellStates.map((c) => c.state);
    assert.deepEqual(states, ['active', 'duplicate']);
    assert.equal(prismGroups.focus.activeCount, 1, '◆ hits mod_gale slotModule');
    assert.equal(links.slotModifiers['slot_mod_1']?.[0]?.stat, 'slotDmgPct');
    assert.equal(links.slotModifiers['slot_mod_1']?.[0]?.value, 0.25);

    const blankGroup = links.bySourceInstanceId['acc_blank'].empty_cell_armor;
    assert.equal(blankGroup.activeCount, 2);
    const armorGlobal = links.globalModifiers.find((m) => m.stat === 'armor');
    assert.equal(armorGlobal?.value, 4, '2 empty unlocked cardinal cells * 2 armor = 4');
  });

  it('post-wave crafting: cardinal adjacency, catalyst retention, craftLocked blocking', () => {
    const inv = {
      backpackCols: 8,
      backpackRows: 6,
      stashCols: 4,
      stashRows: 2,
      nextInstanceOrder: 10,
      unlockedCells: [[2, 1], [3, 1], [4, 1], [2, 2], [3, 2], [4, 2]],
      items: [
        // short_crossbow (1x2) at (2,1)-(2,2) + ruler (2x1 catalyst) at (3,1)-(4,1) -> cardinally adjacent!
        { instanceId: 'base_xbow', defId: 'astral:item.short_crossbow', category: 'weapon', location: 'backpack', gridX: 2, gridY: 1, rotation: 0, acquiredOrder: 1, paidPrice: 18, craftLocked: true },
        { instanceId: 'cat_ruler', defId: 'astral:item.ruler', category: 'accessory', location: 'backpack', gridX: 3, gridY: 1, rotation: 0, acquiredOrder: 2, paidPrice: 16, craftLocked: false },
      ],
    };

    // While craftLocked = true, candidate is blocked
    const lockedRes = findCraftCandidates(inv, DATA);
    assert.equal(lockedRes.selectedBatch.length, 0, 'craftLocked must block crafting');

    // Unlock and run post-wave craft -> produces calibrated_crossbow, retains catalyst ruler, paidPrice excludes catalyst!
    inv.items[0].craftLocked = false;
    const craftRes = applyPostWaveCrafts(inv, DATA);
    assert.equal(craftRes.ok, true);
    assert.equal(craftRes.crafted.length, 1);
    assert.equal(craftRes.crafted[0].productItem.defId, 'astral:item.calibrated_crossbow');
    assert.equal(craftRes.crafted[0].productItem.paidPrice, 18, 'catalyst paidPrice must NOT be added to product');
    assert.ok(inv.items.some((i) => i.instanceId === 'cat_ruler'), 'catalyst ruler must be retained in place');
    assert.equal(inv.items.some((i) => i.instanceId === 'base_xbow'), false, 'base short_crossbow consumed');
  });
});

// ============================================================================
// 5. WEAPON SWEPT PROJECTILES, MELEE SECTOR, TRIGGER BUDGET & CHARGE ORDER (Doc 08)
// ============================================================================

describe('5. Weapon Geometry, Pierce-Before-Bounce, TriggerBudget & Charge-Before-Trigger (Doc 08)', () => {
  it('melee closed-sector edge-tangent accuracy & finite ray boundary clipping', () => {
    // 90° sector facing +X (angle 0), radius 100 -> boundary rays at -45° and +45°
    // Circle center outside 45° angle, tangent to the +45° ray inside length 100
    const rayAngle = Math.PI / 4;
    const along = 60;
    const perp = 10; // radius = 10 -> tangent!
    const cx = Math.cos(rayAngle) * along - Math.sin(rayAngle) * perp;
    const cy = Math.sin(rayAngle) * along + Math.cos(rayAngle) * perp;
    assert.equal(checkCircleInClosedSector(cx, cy, 10, 0, 0, 100, 0, 90), true, 'tangent circle on finite ray must hit');
    assert.equal(checkCircleInClosedSector(cx, cy, 9.5, 0, 0, 100, 0, 90), false, 'circle just outside ray must miss');

    // Circle past endpoint of ray (120 along ray, radius 10) must NOT hit (distance to endpoint = 20 > 10)
    const farX = Math.cos(rayAngle) * 120;
    const farY = Math.sin(rayAngle) * 120;
    assert.equal(checkCircleInClosedSector(farX, farY, 10, 0, 0, 100, 0, 90), false, 'past ray endpoint must miss');

    // Circle covering origin behind player hits!
    assert.equal(checkCircleInClosedSector(-8, 0, 10, 0, 0, 100, 0, 90), true, 'circle covering origin hits');
  });

  it('swept projectile pierce-before-bounce + shared triggerBudget = 1 + charge-before-trigger', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'WPN-TEST-01' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    const combat = st.combat;
    combat.autoMove = false;

    // Place a single test projectile with pierce=1, bounce=1 and attackId shared budget=1
    // Enemies: A at (560, 320), B at (620, 320), C at (620, 390)
    combat.enemies.length = 0;
    const makeDummy = (uidNum, x, y) => ({
      uid: `en_${uidNum}`,
      uidNum,
      name: `Dummy${uidNum}`,
      rank: 'normal',
      combatType: 'melee',
      occupiesCapSlot: false,
      x, y, vx: 0, vy: 0, radius: 14,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 1, moveSpeed: 0,
      knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    });
    const enA = makeDummy(1, 540, 320);
    const enB = makeDummy(2, 600, 320);
    const enC = makeDummy(3, 600, 400);
    combat.enemies.push(enA, enB, enC);

    // Configure 2 permanent slots at 6/9 energy so 1st hit charges BOTH to 9/9 (ready) and fires Bottom-First ONCE (budget 1 -> 0)!
    const stack = st.run.skillQueueState.activeSlotStack;
    assert.equal(stack.length, 2);
    // Load C01 (energyCost 9) in both slots, pre-charged to 6
    st.run.skillQueueState.ownedSkills[0].defId = 'review:skill.c01';
    st.run.skillQueueState.ownedSkills[1].defId = 'review:skill.c01';
    stack[0].currentSkillUid = st.run.skillQueueState.ownedSkills[0].uid;
    stack[0].currentEnergy = 6;
    stack[0].state = 'charging';
    stack[1].currentSkillUid = st.run.skillQueueState.ownedSkills[1].uid;
    stack[1].currentEnergy = 6;
    stack[1].state = 'charging';

    // Freeze weapon timers so only our controlled test projectile fires
    for (const wt of Object.values(combat.weaponTimers)) wt.cooldownProgress = -100;

    const bowDef = DATA.itemMap['astral:item.pierce_bow'];
    combat.activeAttacks[999] = {
      attackId: 999,
      weaponInstanceId: 'test_wpn',
      weaponDefId: bowDef.id,
      weaponSpec: { ...bowDef.weapon, knockbackPx: 0 },
      localWeaponStats: { effectiveAttackPower: 20, effectiveCritRatePct: 0 },
      aimAngleRad: 0,
      triggerBudget: 1,
      hitEnemyIds: new Set(),
      activeRefCount: 1,
    };

    const hitOrder = [];
    combat.friendlyProjectiles.push({
      uid: 'fp_test',
      sourceType: 'weapon',
      attackId: 999,
      weaponInstanceId: 'test_wpn',
      weaponDefId: bowDef.id,
      x: 490, y: 320, prevX: 490, prevY: 320,
      vx: 600, vy: 0, speed: 600, radius: 5,
      pierceLeft: 1, bounceLeft: 1, bounceRangePx: 260,
      remainingRange: 400, hitSet: new Set(), colorTag: 'physical',
    });

    // Step frames until projectile finishes
    let castsBefore = Object.values(st.run.runTelemetry.combatBreakdown.skills).reduce((s, x) => s + x.casts, 0);
    for (let f = 0; f < 40; f++) {
      const prevA = enA.hp;
      const prevB = enB.hp;
      const prevC = enC.hp;
      ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
      if (enA.hp < prevA && !hitOrder.includes('A')) hitOrder.push('A');
      if (enB.hp < prevB && !hitOrder.includes('B')) hitOrder.push('B');
      if (enC.hp < prevC && !hitOrder.includes('C')) hitOrder.push('C');
    }

    assert.deepEqual(hitOrder, ['A', 'B', 'C'], 'Pierce-before-bounce must hit A -> pierce -> B -> bounce -> C');
    const castsAfter = Object.values(st.run.runTelemetry.combatBreakdown.skills).reduce((s, x) => s + x.casts, 0);
    assert.equal(castsAfter - castsBefore, 1, 'Shared triggerBudget = 1 allows at most 1 ignition across all 3 hits (charge-before-trigger on hit A)');
  });
});

// ============================================================================
// 6. ALL 4 DOC 15 SUMMON MODES & FIFO CAP VS UNLIMITED (Doc 15)
// ============================================================================

describe('6. All 4 Doc 15 Summon Modes & FIFO Cap vs Unlimited (Doc 15)', () => {
  it('orbit_shield intercepts enemy bullet before player & last-block has ZERO bleed-through', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'SUMMON-SHIELD' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    const combat = st.combat;
    combat.autoMove = false;
    combat.enemies.length = 0;
    combat.player.currentHp = 100;
    combat.player.currentShield = 0;

    // Place 1 orbit_shield at angle 0 (directly to right of player, x=480+66=546, y=320) with only 5 absorb HP left!
    combat.summons.push({
      uid: 'sum_shield_1',
      spawnSeq: 1,
      sourceSkillId: 'review:skill.a19',
      capGroupKey: 'review:skill.a19',
      orbitGroupKey: 'orbit_shield::a19',
      countsAsSummon: true,
      mode: SUMMON_MODES.ORBIT_SHIELD,
      x: 546, y: 320, prevX: 546, prevY: 320,
      orbitAngleRad: 0, groupBaseAngleRad: 0,
      orbitRadiusPx: 66, angularSpeedRadSec: 0, // stationary angle for deterministic intercept test
      interceptRadiusPx: 18,
      remainingSec: 10, initialDurationSec: 10,
      maxAbsorbDamage: 60, remainingAbsorbDamage: 5, // only 5 left vs 50 dmg bullet!
      maxBlockCount: 4, remainingBlocks: 1,
      hitFlashTimer: 0,
    });

    // Spawn heavy 50-damage enemy bullet flying left from (570, 320) through shield (546, 320) toward player (480, 320)
    combat.enemyProjectiles.push({
      uid: 'ep_heavy',
      sourceEnemyUid: 'none',
      sourceEnemyName: 'Boss',
      x: 570, y: 320, prevX: 570, prevY: 320,
      vx: -400, vy: 0, speed: 400, radius: 5,
      damage: 50, damageTrack: 'magic', remainingRange: 200,
    });

    for (let i = 0; i < 15; i++) {
      ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    }

    assert.equal(combat.player.currentHp, 100, 'Last block of orbit_shield must absorb 100% with ZERO bleed-through');
    assert.equal(combat.summons.length, 0, 'orbit_shield must shatter after absorbing final hit');
    assert.equal(combat.enemyProjectiles.length, 0, 'intercepted enemy bullet must be destroyed');
  });

  it('orbit_collision swept segment + per-target cooldown + full-damage final hit (no truncation)', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'SUMMON-COLLIDE' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    const combat = st.combat;
    combat.autoMove = false;
    combat.enemies.length = 0;
    for (const wt of Object.values(combat.weaponTimers)) wt.cooldownProgress = -100;

    // Place a dummy enemy on the orbit ring at (480 + 80, 320)
    const dummy = {
      uid: 'en_col', uidNum: 1, name: 'Target', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
      x: 560, y: 320, vx: 0, vy: 0, radius: 14,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 0, moveSpeed: 0,
      knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    };
    combat.enemies.push(dummy);

    // Place orbit_collision blade with remainingDealtDamage = 5 (much less than 100 attackPower * 1.0 = 100!)
    combat.cachedStats = { ...combat.cachedStats, attackPower: 100, critRatePct: 0, allDmgPct: 0, physDmgPct: 0, directDmgPct: 0, summonDmgPct: 0, summonInheritMultPct: 0 };
    combat.summons.push({
      uid: 'sum_blade', spawnSeq: 1, sourceSkillId: 'review:skill.b15',
      capGroupKey: 'b15', orbitGroupKey: 'orbit_collision::b15', countsAsSummon: true,
      mode: SUMMON_MODES.ORBIT_COLLISION,
      x: 560, y: 310, prevX: 560, prevY: 310,
      orbitAngleRad: -0.2, groupBaseAngleRad: -0.2,
      orbitRadiusPx: 80, angularSpeedRadSec: 25.0, // fast enough to sweep right across (560,320) in 1 tick!
      hitRadiusPx: 14, perTargetHitCooldownSec: 0.35,
      remainingSec: 8, initialDurationSec: 8,
      maxDealtDamage: 240, remainingDealtDamage: 5, // only 5 budget left!
      maxHitCount: 10, remainingHits: 5,
      damage: { damageTrack: 'physical', extraTags: ['physical', 'direct', 'summon'], scalings: [{ stat: 'attackPower', coeff: 1.0 }], canCrit: false, procCoeff: 0 },
      perTargetCooldownMap: {}, hitFlashTimer: 0,
    });

    ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    assert.equal(dummy.hp, 400, 'Final orbit_collision hit MUST deal full 100 damage without truncating to remaining budget 5');
    assert.equal(combat.summons.length, 0, 'orbit_collision expires after remainingDealtDamage <= 0');
  });

  it('roaming & follow_ranged fire/expire cleanly, and FIFO cap vs unlimited default works', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'SUMMON-FIFO' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    const combat = st.combat;
    combat.autoMove = false;
    combat.enemies.length = 0;
    for (const wt of Object.values(combat.weaponTimers)) wt.cooldownProgress = -100;

    // Test FIFO cap via A19 (maxCount: 6, count: 2 per cast) -> casting 4 times should cap at 6 and evict oldest spawnSeq!
    const a19Def = DATA.skillMap['review:skill.a19'];
    assert.equal(a19Def.effects.find((e) => e.type === 'summon')?.maxCount, 6);

    // Manually cast A19 4 times via Bottom-First queue ignition
    const stack = st.run.skillQueueState.activeSlotStack;
    for (let k = 0; k < 4; k++) {
      for (const s of stack) {
        s.currentEnergy = 0;
        s.state = 'charging';
      }
      const bottomSlot = stack[stack.length - 1];
      const uid = `sk_a19_${k}`;
      st.run.skillQueueState.ownedSkills.push({ uid, defId: 'review:skill.a19', isDerived: false });
      bottomSlot.currentSkillUid = uid;
      bottomSlot.currentEnergy = 999;
      bottomSlot.state = 'ready';
      combat.enemies = [{
        uid: 'en_p', uidNum: 1, name: 'Dummy', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
        x: 500, y: 320, vx: 0, vy: 0, radius: 14,
        hp: 99999, maxHp: 99999, currentShield: 0, maxShield: 0,
        armor: 0, magicResist: 0, attack: 0, moveSpeed: 0,
        knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
        goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
        statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
      }];
      const firstWpnKey = Object.keys(combat.weaponTimers)[0];
      combat.weaponTimers[firstWpnKey].cooldownProgress = 1.0;
      for (let f = 0; f < 5; f++) ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0 });
    }
    const a19Shields = combat.summons.filter((s) => s.sourceSkillId === 'review:skill.a19');
    assert.equal(a19Shields.length, 6, 'Explicit maxCount=6 caps A19 orbit_shield group via FIFO');
    const minSeq = Math.min(...a19Shields.map((s) => s.spawnSeq));
    assert.ok(minSeq >= 3, 'Oldest 2 spawnSeq instances must have been evicted by FIFO');

    // Test unlimited default (B01 has no maxCount) -> 4 casts * 2 hounds = 8 roaming summons simultaneously
    for (let k = 0; k < 4; k++) {
      for (const s of stack) {
        s.currentEnergy = 0;
        s.state = 'charging';
      }
      const bottomSlot = stack[stack.length - 1];
      const uid = `sk_b01_${k}`;
      st.run.skillQueueState.ownedSkills.push({ uid, defId: 'review:skill.b01', isDerived: false });
      bottomSlot.currentSkillUid = uid;
      bottomSlot.currentEnergy = 999;
      bottomSlot.state = 'ready';
      const firstWpnKey = Object.keys(combat.weaponTimers)[0];
      combat.weaponTimers[firstWpnKey].cooldownProgress = 1.0;
      for (let f = 0; f < 5; f++) ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0 });
    }
    const b01Hounds = combat.summons.filter((s) => s.sourceSkillId === 'review:skill.b01');
    assert.equal(b01Hounds.length, 8, 'Skills without maxCount default to unlimited summons');

    // Test follow_ranged (B02 / A16 style): fires projectile & expires after maxAttackCount without losing in-flight projectile
    combat.summons.push({
      uid: 'sum_drone', spawnSeq: 999, sourceSkillId: 'review:skill.a16',
      capGroupKey: 'a16', orbitGroupKey: 'follow_ranged::a16', countsAsSummon: true,
      mode: SUMMON_MODES.FOLLOW_RANGED,
      x: 480, y: 260, prevX: 480, prevY: 260,
      followRadiusPx: 60, attackIntervalSec: 0.5, rangePx: 260, projectileSpeedPxSec: 480,
      attackCdProgress: 1.0,
      initialDurationSec: 10, remainingSec: 10,
      maxAttackCount: 1, remainingAttacks: 1,
      damage: { damageTrack: 'magic', extraTags: ['magic', 'lightning', 'direct', 'summon'], scalings: [{ stat: 'spellPower', coeff: 1.0 }], canCrit: false, procCoeff: 0 },
      perTargetCooldownMap: {}, hitFlashTimer: 0,
    });
    const hpBeforeDrone = combat.enemies[0].hp;
    for (let f = 0; f < 25; f++) ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0 });
    assert.equal(combat.summons.some((s) => s.uid === 'sum_drone'), false, 'follow_ranged must expire when remainingAttacks hits 0');
    assert.ok(combat.enemies[0].hp < hpBeforeDrone, 'In-flight follow_ranged projectile must still land damage after drone expires');
  });
});

// ============================================================================
// 7. PORTAL 4-STATE FLOW, SAME-TICK PORTAL-VS-LETHAL & S05 REVIVE (Doc 14 §3)
// ============================================================================

describe('7. Portal 4-State Machine, Same-Tick Portal-vs-Lethal & S05 Revive (Doc 14 & 16)', () => {
  it('portal walking over never auto-triggers; held interact key ignored until fresh press', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'PORTAL-FLOW-1' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const combat = ctrl.getState().combat;
    combat.autoMove = false;
    combat.enemies.length = 0;

    // Open portal while standing right on center
    combat.portal.state = PORTAL_STATES.PORTAL_OPEN;
    combat.portal.portalOpen = true;
    combat.player.x = GAME_CONFIG.PORTAL_X;
    combat.player.y = GAME_CONFIG.PORTAL_Y;

    // Walking over without pressing F never triggers exit
    ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    assert.equal(ctrl.getState().screen, GAME_SCREENS.COMBAT);

    // Holding F from outside portal (set prevInteractDown = true) and stepping inside MUST NOT auto-trigger
    combat.prevInteractDown = true;
    ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
    assert.equal(ctrl.getState().screen, GAME_SCREENS.COMBAT, 'Held interact key must NOT trigger portal');

    // Release then fresh press triggers exit!
    ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
    assert.equal(ctrl.getState().screen, GAME_SCREENS.INTERWAVE);
    await ctrl.flushPendingSaves();
  });

  it('CRITICAL: same-tick portal-vs-lethal locks HP=1 WITHOUT consuming S05 revive', async () => {
    const { ctrl } = await bootController({
      heroId: 'hero_astra',
      seed: 'PORTAL-LETHAL-PRIORITY',
      metaSetup: (meta) => {
        meta.currencies.astralDust = 5000;
        meta.currencies.lifetimeAstralDust = 5000;
        // Unlock S01..S05 to get S05 余烬不灭 (1 revive)
        for (let i = 0; i < 5; i++) upgradeAstrolabeNode(meta, 'S01', DATA);
        for (let i = 0; i < 3; i++) upgradeAstrolabeNode(meta, 'S02', DATA);
        upgradeAstrolabeNode(meta, 'S05', DATA);
      },
    });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    assert.equal(st.run.characterState.revivesLeft, 1, 'S05 must grant 1 revive');

    const combat = st.combat;
    combat.autoMove = false;
    combat.enemies.length = 0;
    combat.portal.state = PORTAL_STATES.PORTAL_OPEN;
    combat.portal.portalOpen = true;
    combat.player.x = GAME_CONFIG.PORTAL_X;
    combat.player.y = GAME_CONFIG.PORTAL_Y;
    combat.player.currentHp = 5;
    combat.player.currentShield = 0;
    combat.player.invulnTimer = 0;

    // Place a lethal 999-damage enemy right on top of the player (contact damage triggers same tick!)
    combat.enemies.push({
      uid: 'en_lethal', uidNum: 1, name: 'Lethal', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
      x: GAME_CONFIG.PORTAL_X, y: GAME_CONFIG.PORTAL_Y, vx: 0, vy: 0, radius: 20,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 999, moveSpeed: 0,
      knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      spawnGraceTimer: 0, contactCdTimer: 0,
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    });

    combat.prevInteractDown = false;
    const res = ctrl.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
    assert.equal(res.event, 'entered_interwave', 'Valid portal entry MUST beat same-tick lethal damage');
    assert.equal(st.run.characterState.revivesLeft, 1, 'S05 revive MUST NOT be consumed on same-tick portal escape');
    assert.equal(st.run.runTelemetry.peaks.enteredPortalAt1Hp, true, 'enteredPortalAt1Hp must be recorded');
    await ctrl.flushPendingSaves();
  });

  it('Boss summon same-tick lethal does NOT lock HP (triggers defeat when no S05); S05 revives normally when NOT entering portal', async () => {
    // Part 1: Boss wave summon_ready + lethal same tick (no S05) -> DEFEAT!
    const { ctrl: ctrlBoss } = await bootController({ heroId: 'hero_astra', modeId: 'm2_10', seed: 'BOSS-LETHAL' });
    ctrlBoss.startNewRun({ forceReplaceOld: true });
    const combat1 = ctrlBoss.getState().combat;
    combat1.autoMove = false;
    combat1.bossKind = 'melee';
    combat1.portal.state = PORTAL_STATES.SUMMON_READY;
    combat1.portal.portalOpen = false;
    combat1.player.x = GAME_CONFIG.PORTAL_X;
    combat1.player.y = GAME_CONFIG.PORTAL_Y;
    combat1.player.currentHp = 5;
    combat1.player.currentShield = 0;
    combat1.player.invulnTimer = 0;
    combat1.enemies = [{
      uid: 'en_k', uidNum: 1, name: 'Killer', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
      x: GAME_CONFIG.PORTAL_X, y: GAME_CONFIG.PORTAL_Y, vx: 0, vy: 0, radius: 20,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 999, moveSpeed: 0,
      knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      spawnGraceTimer: 0, contactCdTimer: 0,
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    }];
    combat1.prevInteractDown = false;

    const r1 = ctrlBoss.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
    assert.equal(r1.event, 'defeat_settlement', 'Boss summon same-tick lethal MUST NOT lock HP — must trigger defeat');
    await ctrlBoss.flushPendingSaves();

    // Part 2: S05 normal revive when NOT entering portal (35% maxHp, 1.5s invuln, consumes revive)
    const { ctrl: ctrlS05 } = await bootController({
      heroId: 'hero_astra',
      seed: 'S05-REVIVE-NORM',
      metaSetup: (meta) => {
        meta.currencies.astralDust = 5000;
        meta.currencies.lifetimeAstralDust = 5000;
        for (let i = 0; i < 5; i++) upgradeAstrolabeNode(meta, 'S01', DATA);
        for (let i = 0; i < 3; i++) upgradeAstrolabeNode(meta, 'S02', DATA);
        upgradeAstrolabeNode(meta, 'S05', DATA);
      },
    });
    ctrlS05.startNewRun({ forceReplaceOld: true });
    const combat2 = ctrlS05.getState().combat;
    combat2.autoMove = false;
    combat2.player.currentHp = 5;
    combat2.player.currentShield = 0;
    combat2.player.invulnTimer = 0;
    combat2.enemies = [{
      uid: 'en_k2', uidNum: 1, name: 'Killer2', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
      x: combat2.player.x, y: combat2.player.y, vx: 0, vy: 0, radius: 20,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 999, moveSpeed: 0,
      knockbackResistPct: 0, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      spawnGraceTimer: 0, contactCdTimer: 0,
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    }];

    ctrlS05.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    assert.equal(ctrlS05.getState().screen, GAME_SCREENS.COMBAT, 'S05 must prevent defeat');
    assert.equal(ctrlS05.getState().run.characterState.revivesLeft, 0, 'S05 revive consumed');
    assert.equal(combat2.player.currentHp, Math.round(0.35 * combat2.player.maxHp), 'S05 restores 35% maxHp');
    assert.ok(combat2.player.invulnTimer >= 1.49, 'S05 grants 1.5s invuln');
  });
});

// ============================================================================
// 8. INTERWAVE BASE HP ANTI-HEAL-EXPLOIT & REMOVAL PRICING (Docs 04, 07, 14)
// ============================================================================

describe('8. interwaveBaseHp Anti-Heal-Exploit & Dynamic Removal Pricing (Docs 04, 07, 14)', () => {
  it('unequipping and re-equipping +maxHp item never heals and never permanently loses HP', async () => {
    // Baal starts with blood_chalice (+25 maxHp) in backpack!
    const { ctrl } = await bootController({ heroId: 'hero_baal', seed: 'HP-EXPLOIT-TEST' });
    ctrl.startNewRun({ forceReplaceOld: true });
    // Take damage down to 60 HP before clearing wave 1
    ctrl.getState().combat.player.currentHp = 60;
    const st = await clearWaveOneToInterwave(ctrl);

    const chalice = st.run.inventoryState.items.find((it) => it.defId === 'astral:item.blood_chalice');
    assert.ok(chalice, 'Baal starts with blood_chalice (+25 maxHp)');
    const baseHpInitial = st.interwave.interwaveBaseHp;
    const maxHpWithChalice = st.interwave.currentMaxHp;

    // Move chalice to stash (-25 maxHp) -> interwaveBaseHp stays unchanged!
    const toStash = ctrl.quickStashItem(chalice.instanceId);
    assert.equal(toStash.ok, true);
    assert.equal(ctrl.getState().interwave.currentMaxHp, maxHpWithChalice - 25);
    assert.equal(ctrl.getState().interwave.interwaveBaseHp, baseHpInitial);

    // Move chalice back to backpack (+25 maxHp) -> previewHp returns cleanly to baseHpInitial (no free heal!)
    const backRes = ctrl.quickStashItem(chalice.instanceId);
    assert.equal(backRes.ok, true);
    assert.equal(ctrl.getState().interwave.currentMaxHp, maxHpWithChalice);
    assert.equal(ctrl.getState().interwave.previewHp, baseHpInitial, 're-equipping +maxHp must not grant extra HP');

    // Also test full-HP rotate/unequip without permanent HP loss:
    st.run.characterState.interwaveBaseHp = maxHpWithChalice;
    ctrl.quickStashItem(chalice.instanceId);
    assert.equal(ctrl.getState().interwave.previewHp, maxHpWithChalice - 25);
    ctrl.quickStashItem(chalice.instanceId);
    assert.equal(ctrl.getState().interwave.previewHp, maxHpWithChalice, 'full-HP unequip/re-equip must recover full HP');
  });

  it('removal price increments N_bought immediately on buy, never rolls back on sell, resale strictly uses paidPrice', async () => {
    const p0 = computeRemovalPrice(45, 0, DEFAULT_BASE_STATS);
    const p1 = computeRemovalPrice(45, 1, DEFAULT_BASE_STATS);
    assert.equal(p0.finalPrice, 45);
    assert.equal(p1.finalPrice, 68); // 45 * 1.5 = 67.5 -> 68

    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'REMOVAL-BUY-SELL' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = await clearWaveOneToInterwave(ctrl);

    st.run.economyState.currentGold = 500;
    // Inject a removal_scroll offer directly into shop to deterministically test buy -> sell -> N_bought
    st.run.interwaveContext.merchantShop.offers = [
      { offerId: 'test_rem_1', defId: 'astral:item.removal_scroll', gridX: 0, gridY: 0, rotation: 0, locked: false },
    ];
    st.run.interwaveContext.merchantShop.saleCells = [];

    const buyRes = ctrl.quickBuyShopOfferToStash('test_rem_1');
    assert.equal(buyRes.ok, true);
    assert.equal(buyRes.paidGold, 45);
    assert.equal(st.run.economyState.removalBoughtCount, 1, 'N_bought MUST increment immediately on buy');
    assert.equal(buyRes.item.paidPrice, 45);

    // Sell it back: resale = floor(45 * 0.6) = 27, N_bought stays 1!
    const sellRes = ctrl.sellItem(buyRes.item.instanceId);
    assert.equal(sellRes.ok, true);
    assert.equal(sellRes.refundGold, computeResaleValue(45, 0.6));
    assert.equal(sellRes.refundGold, 27);
    assert.equal(st.run.economyState.removalBoughtCount, 1, 'N_bought MUST NOT roll back on sell');
  });
});

// ============================================================================
// 9. DUAL SOUL-LINK CONFLICTS, STARTER DECK OVERRIDE & DOC 09 STATS (Doc 09)
// ============================================================================

describe('9. Dual Soul-Link Conflicts, Starter Deck Overrides & Doc 09 Exact Stats', () => {
  it('Doc 09 exact starting stats: Astra (105 HP, 210 spd) -> +Vick (105 HP, 4 atkCharge) -> +Baal (140 HP, 193.2 spd)', () => {
    const astraSolo = computeCharacterStats({ primaryHeroId: 'hero_astra', soulLinkHeroIds: [] }, DATA).stats;
    assert.equal(astraSolo.maxHp, 105);
    approxEqual(astraSolo.moveSpeed, 210, 1e-4);
    approxEqual(astraSolo.cdHastePct, 0.15, 1e-4);
    approxEqual(astraSolo.autoCharge, 1.8, 1e-4);
    assert.equal(astraSolo.attackCharge, 3);

    const astraVick = computeCharacterStats({ primaryHeroId: 'hero_astra', soulLinkHeroIds: ['hero_vick'] }, DATA).stats;
    assert.equal(astraVick.maxHp, 105);
    assert.equal(astraVick.attackCharge, 4);
    approxEqual(astraVick.skillDmgPct, 0.18, 1e-4);
    approxEqual(astraVick.weaponDmgPct, -0.15, 1e-4);

    const astraVickBaal = computeCharacterStats(
      { primaryHeroId: 'hero_astra', soulLinkHeroIds: ['hero_vick', 'hero_baal'] },
      DATA,
    ).stats;
    assert.equal(astraVickBaal.maxHp, 140);
    approxEqual(astraVickBaal.moveSpeed, 193.2, 1e-4);
    approxEqual(astraVickBaal.summonDmgPct, 0.25, 1e-4);
    assert.equal(astraVickBaal.attackCharge, 4);
  });

  it('detectSoulLinkConflicts rejects conflicting lockSourceTo on same stat and allows orthogonal locks', () => {
    // Orthogonal locks (hero_sera locks maxHp=1, hero_cang locks cdHastePct=0) -> NO conflict
    const ortho = detectSoulLinkConflicts(['hero_sera', 'hero_cang'], DATA);
    assert.equal(ortho.hasConflict, false);

    // Same stat locked to different values -> CONFLICT!
    const customA = { id: 'hero_lock_1', name: 'A', conversions: [{ id: 'c1', phase: 2, source: 'maxHp', perSource: 1, target: 'initShield', targetOp: 'flat', ratio: 0.2, lockSourceTo: 1 }] };
    const customB = { id: 'hero_lock_50', name: 'B', conversions: [{ id: 'c2', phase: 2, source: 'maxHp', perSource: 1, target: 'armor', targetOp: 'flat', ratio: 0.2, lockSourceTo: 50 }] };
    const conflict = detectSoulLinkConflicts([customA, customB], DATA);
    assert.equal(conflict.hasConflict, true);
    assert.equal(conflict.conflicts[0].stat, 'maxHp');
  });

  it('starter-deck override priority (hero_valen primary + hero_lyn soul-link both replace slotIndex 3)', () => {
    // Doc 09 §2.1: Primary hero (hero_valen -> a03) takes precedence over Soul-Link 1 (hero_lyn -> b01) on slotIndex 3!
    const deck = buildStarterDeckPreview('hero_valen', ['hero_lyn'], DATA);
    assert.equal(deck.length, 5);
    assert.equal(
      deck[3].skillId,
      'review:skill.a03',
      'hero_valen deckMod must replace slot #4 (index 3) with review:skill.a03 (checks heroes.js targetSkillId vs queue.js skillId alignment)',
    );
    assert.equal(
      deck[3].overriddenConflicts.length,
      1,
      'hero_lyn conflicting replacement on slot #4 must be recorded in overriddenConflicts',
    );
  });
});

// ============================================================================
// 10. 7-STREAM PRNG, BROTATO TOMBSTONE, SETTLED IDS & ASTROLABE (Docs 16, 17)
// ============================================================================

describe('10. 7-Stream PRNG, Brotato Single-Save Tombstone & Astrolabe 4,920 Dust (Docs 16, 17)', () => {
  it('7-stream PRNG isolation: rerolling merchant does NOT alter skillBook stream', () => {
    const rngA = createRngCluster('ISO-SEED-777');
    const rngB = createRngCluster('ISO-SEED-777');

    // Advance merchant stream 50 times on rngA
    for (let i = 0; i < 50; i++) rngA.merchant.nextUint32();

    // Compare skillBook stream outputs — must be 100% bit-identical!
    const booksA = Array.from({ length: 10 }, () => rngA.skillBook.nextUint32());
    const booksB = Array.from({ length: 10 }, () => rngB.skillBook.nextUint32());
    assert.deepEqual(booksA, booksB, 'merchant RNG must never perturb skillBook RNG');

    // Serialize & restore produces identical sequence
    const snap = rngA.serialize();
    const restored = restoreRngCluster(snap);
    assert.equal(rngA.combat.nextUint32(), restored.combat.nextUint32());
  });

  it('Brotato save timing: defeat tombstones immediately, final-wave victory settles & tombstones, settledRunIds idempotency, <15 kills anti-farm = 0 dust', async () => {
    // 1. Anti-farm: clearedWaves === 0 && validKills < 15 -> 0 dust
    const { ctrl: ctrlFarm, storage: stFarm } = await bootController({ heroId: 'hero_astra', seed: 'FARM-01' });
    ctrlFarm.startNewRun({ forceReplaceOld: true });
    ctrlFarm.getState().run.runTelemetry.totalValidKills = 14;
    ctrlFarm.abandonRun();
    await ctrlFarm.flushPendingSaves();
    assert.equal(ctrlFarm.getState().settlement.astralDustEarned, 0, 'clearedWaves===0 && validKills<15 must yield 0 dust');
    assert.equal(ctrlFarm.getState().settlement.dustBreakdown.antiFarmLocked, true);
    assert.equal(ctrlFarm.getState().hasActiveCheckpoint, false);

    // 2. Defeat after Wave 1 checkpoint immediately invalidates checkpoint with tombstone
    const { ctrl: ctrlDef, storage: stDef } = await bootController({ heroId: 'hero_astra', seed: 'DEF-TOMB-01' });
    ctrlDef.startNewRun({ forceReplaceOld: true });
    await clearWaveOneToInterwave(ctrlDef);
    assert.equal(ctrlDef.getState().hasActiveCheckpoint, true, 'Wave 1 clear must persist active checkpoint');
    ctrlDef.startNextWave({ ignoreUnclaimedLoot: true });

    // Trigger defeat in Wave 2
    const c2 = ctrlDef.getState().combat;
    c2.autoMove = false;
    c2.player.currentHp = 1;
    c2.player.currentShield = 0;
    c2.player.invulnTimer = 0;
    c2.enemies = [{
      uid: 'en_d', uidNum: 1, name: 'Doom', rank: 'normal', combatType: 'melee', occupiesCapSlot: false,
      x: c2.player.x, y: c2.player.y, vx: 0, vy: 0, radius: 20,
      hp: 500, maxHp: 500, currentShield: 0, maxShield: 0,
      armor: 0, magicResist: 0, attack: 999, moveSpeed: 0,
      knockbackResistPct: 1, ccTenacityPct: 0, immuneHardCC: false,
      goldDrop: 0, killCreditWeight: 1, affixIds: [], activeSkills: [],
      spawnGraceTimer: 0, contactCdTimer: 0,
      statuses: {}, dotBatches: { bleed: [], burn: [], poison: [] },
    }];
    const defEv = ctrlDef.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: false });
    assert.equal(defEv.event, 'defeat_settlement');
    await ctrlDef.flushPendingSaves();
    assert.equal(ctrlDef.getState().hasActiveCheckpoint, false);

    // Reboot fresh controller on same storage -> activeCheckpoint MUST be null (tombstone prevented SL!)
    const { ctrl: ctrlReboot } = await bootController({ storage: stDef });
    assert.equal(ctrlReboot.getState().hasActiveCheckpoint, false, 'Tombstone must invalidate checkpoint after reload');

    // 3. Final-wave victory immediately settles dust & tombstones, and settledRunIds prevents double payout
    const { ctrl: ctrlWin, storage: stWin } = await bootController({ heroId: 'hero_astra', modeId: 'm2_10', seed: 'WIN-TOMB-01' });
    ctrlWin.startNewRun({ forceReplaceOld: true });
    const runWin = ctrlWin.getState().run;
    const combatWin = ctrlWin.getState().combat;
    runWin.runHeader.nextWave = 10;
    combatWin.wave = 10;
    combatWin.finalWave = 10;
    combatWin.portal.state = PORTAL_STATES.PORTAL_OPEN;
    combatWin.portal.portalOpen = true;
    combatWin.player.x = GAME_CONFIG.PORTAL_X;
    combatWin.player.y = GAME_CONFIG.PORTAL_Y;
    combatWin.prevInteractDown = false;

    const winEv = ctrlWin.stepFrame(GAME_CONFIG.FIXED_DT, { moveX: 0, moveY: 0, interactPressed: true });
    assert.equal(winEv.event, 'final_wave_victory');
    await ctrlWin.flushPendingSaves();
    const earned = ctrlWin.getState().settlement.astralDustEarned;
    assert.ok(earned > 0, 'Final-wave victory must settle positive Stardust');
    assert.equal(ctrlWin.getState().hasActiveCheckpoint, false, 'Final-wave victory must tombstone checkpoint');

    // Verify settledRunIds idempotency
    const metaAfter = ctrlWin.getState().metaProfile;
    const dustBeforeReplay = metaAfter.currencies.astralDust;
    const dupReceipt = buildMetaSettlementReceipt(runWin, 'victory', metaAfter, DATA);
    const replayRes = applyMetaSettlementReceipt(metaAfter, dupReceipt, runWin, new Date().toISOString(), DATA);
    assert.equal(replayRes.applied, false);
    assert.equal(replayRes.alreadySettled, true);
    assert.equal(metaAfter.currencies.astralDust, dustBeforeReplay, 'settledRunIds must block double dust credit');
  });

  it('Astrolabe 20 nodes sum = 4,920 dust across 58 levels & cascade downgrade refunds 100%', () => {
    assert.equal(DATA.astrolabeNodes.length, 20);
    let totalLevels = 0;
    let totalDust = 0;
    for (const n of DATA.astrolabeNodes) {
      totalLevels += n.maxLevel;
      for (const c of n.costsPerLevel) totalDust += c;
    }
    assert.equal(totalLevels, 58, 'Astrolabe must have exactly 58 levels');
    assert.equal(totalDust, 4920, 'Astrolabe total cost must equal 4,920 dust');

    // Build Survival branch up to Ring 4 S05: S01(5) + S02(3) = 8 levels -> unlock S05(1)
    const meta = createDefaultMetaProfile();
    meta.currencies.astralDust = 2000;
    meta.currencies.lifetimeAstralDust = 2000;
    for (let i = 0; i < 5; i++) assert.equal(upgradeAstrolabeNode(meta, 'S01', DATA).ok, true);
    for (let i = 0; i < 3; i++) assert.equal(upgradeAstrolabeNode(meta, 'S02', DATA).ok, true);
    assert.equal(upgradeAstrolabeNode(meta, 'S05', DATA).ok, true);

    // Downgrading S02 from 3 -> 2 drops lower-ring sum to 7 < 8 -> breaks S05!
    const preCheck = downgradeAstrolabeNode(meta, 'S02', false, DATA);
    assert.equal(preCheck.ok, false);
    assert.equal(preCheck.reason, 'cascade_required');
    assert.deepEqual(preCheck.affectedNodeIds, ['S05']);
    assert.equal(preCheck.totalRefundDust, 110 + 260, 'Must refund S02 Lv3 (110) + cascaded S05 (260)');

    // Confirm cascade downgrade -> 100% refund
    const dustBefore = meta.currencies.astralDust;
    const confirmed = downgradeAstrolabeNode(meta, 'S02', true, DATA);
    assert.equal(confirmed.ok, true);
    assert.equal(meta.astrolabe.activeLevels['S05'], undefined);
    assert.equal(meta.astrolabe.activeLevels['S02'], 2);
    assert.equal(meta.currencies.astralDust, dustBefore + 370);

    // Full reset returns to original 2000 dust
    resetAllAstrolabe(meta, DATA);
    assert.equal(meta.currencies.astralDust, 2000);
  });
});

// ============================================================================
// 11. @DATA INTEGRITY & CROSS-MODULE CONTRACT ALIGNMENT AUDIT
// ============================================================================

describe('11. @data Integrity & Cross-Module Contract Alignment (Data <-> Engine <-> Render)', () => {
  it('@data counts & critical specs: 57 skills, A15/A24, 9 gems, 23 synergies, 16 affixes, 20 astrolabe nodes', () => {
    assert.equal(DATA.skills.length, 57);
    assert.equal(DATA.gems.length, 9);
    assert.equal(DATA.gemSynergies.length, 23);
    assert.equal(DATA.monsterAffixes.length, 16);
    assert.equal(DATA.astrolabeNodes.length, 20);
    assert.equal(DATA.heroes.length, 9);
    assert.equal(DATA.items.length, 51);

    // A15 & A24 specs
    assert.equal(DATA.skillMap['review:skill.a15'].temporarySlots?.mode, 'queue');
    assert.equal(DATA.skillMap['review:skill.a15'].temporarySlots?.maxSlots, 3);
    assert.equal(DATA.skillMap['review:skill.a24'].temporarySlots?.mode, 'white');
    assert.equal(DATA.skillMap['review:skill.a24'].temporarySlots?.chargeRateMult, 2.5);
    assert.equal(DATA.skillMap['review:skill.a09'].isDerived, true);

    // All 4 summon modes present in skills.js
    const summonModes = new Set();
    for (const sk of DATA.skills) {
      for (const eff of sk.effects || []) {
        if (eff.type === 'summon' && eff.mode) summonModes.add(eff.mode);
      }
    }
    assert.deepEqual(
      Array.from(summonModes).sort(),
      ['follow_ranged', 'orbit_collision', 'orbit_shield', 'roaming'],
    );
  });

  it('[Alignment] Slot modules (mod_gale / mod_overload / mod_blood / mod_stasis) selfSlot modifiers apply in computeSlotLocalStats', () => {
    const permSlot = { slotKind: 'module', slotId: 'slot_m1', badgeIndex: 2 };
    const galeStats = computeSlotLocalStats(DEFAULT_BASE_STATS, permSlot, DATA.itemMap['astral:item.mod_gale']);
    approxEqual(galeStats.slotEnergyCostPct, -0.35, 1e-4, 'mod_gale slotConfig.modifiers must apply -0.35 slotEnergyCostPct');
    approxEqual(galeStats.slotDmgPct, -0.30, 1e-4, 'mod_gale slotConfig.modifiers must apply -0.30 slotDmgPct');

    const overStats = computeSlotLocalStats(DEFAULT_BASE_STATS, permSlot, DATA.itemMap['astral:item.mod_overload']);
    approxEqual(overStats.slotDmgPct, 0.65, 1e-4, 'mod_overload must apply +0.65 slotDmgPct');
    assert.equal(overStats.disableAutoCharge, true, 'mod_overload must set disableAutoCharge');

    const bloodStats = computeSlotLocalStats(DEFAULT_BASE_STATS, permSlot, DATA.itemMap['astral:item.mod_blood']);
    approxEqual(bloodStats.multicastChancePct, 0.50, 1e-4, 'mod_blood must apply +0.50 multicastChancePct');
    approxEqual(bloodStats.slotSelfHpCostPct, 0.03, 1e-4, 'mod_blood must apply 0.03 slotSelfHpCostPct');
  });

  it('[Alignment] relic_treasure_compass enables chest 3-pick-1 (chestThreePickOne vs chestThreeChoice)', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', seed: 'COMPASS-TEST' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = await clearWaveOneToInterwave(ctrl);
    st.run.economyState.currentGold = 200;
    st.run.inventoryState.items.push({
      instanceId: 'inst_compass',
      defId: 'astral:item.relic_treasure_compass',
      category: 'relic',
      location: 'stash',
      gridX: 0,
      gridY: 0,
      rotation: 0,
      acquiredOrder: 99,
      paidPrice: 48,
    });
    st.run.interwaveContext.lootList.push({
      entryId: 'chest_test_1',
      kind: 'paid_chest',
      chestType: 'item',
      chestTier: 1,
      lockedOpenCostGold: 20,
    });
    const openRes = ctrl.openLootChest('chest_test_1');
    assert.equal(openRes.ok, true);
    assert.equal(openRes.mode, 'three_choice', 'relic_treasure_compass must enable chest 3-pick-1');
  });

  it('[Alignment] relic_lone_burin grants +15% skillDmgPct per skill below 6', () => {
    const res = computeCharacterStats(
      {
        primaryHeroId: 'hero_astra',
        items: [{ instanceId: 'lb1', defId: 'astral:item.relic_lone_burin', category: 'relic', location: 'stash' }],
        runtimeResources: { ownedSkillCount: 3 }, // 3 skills below 6 -> +45% skillDmgPct!
      },
      DATA,
    );
    approxEqual(res.stats.skillDmgPct, 0.45, 1e-4, 'relic_lone_burin with 3 owned skills should give +45% skillDmgPct');
  });

  it('[Alignment] Boss phaseSkills parsed as string IDs so Boss casts phase skills', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', modeId: 'm2_10', seed: 'BOSS-PHASE-CHECK' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();

    st.combat.wave = 10;
    st.combat.bossKind = 'melee';
    const boss = summonWaveBoss(st.run, st.combat, DATA);
    assert.ok(boss.activeSkills.length >= 3);
    for (const sk of boss.activeSkills) {
      assert.equal(typeof sk.skillId, 'string', `Boss phaseSkill skillId must be string (e.g. 'affix_quake'), got ${typeof sk.skillId}`);
    }
  });

  it('[Alignment] craftOnly products excluded from merchant shop (craftOnly vs craftedOnly)', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', modeId: 'm2_10', seed: 'CRAFT-ONLY-CHECK' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();

    const craftOnlyIds = new Set(DATA.items.filter((i) => i.craftOnly).map((i) => i.id));
    assert.ok(craftOnlyIds.size >= 3);
    for (let r = 0; r < 40; r++) {
      const shop = generateMerchantShop(st.run, DEFAULT_BASE_STATS, DATA, null, false);
      for (const off of shop.offers) {
        assert.equal(craftOnlyIds.has(off.defId), false, `craftOnly item ${off.defId} must NOT appear in merchant shop`);
      }
    }
  });

  it('[Alignment] unlockRequired relics are gated by metaSnapshot.unlockedRelicPoolIds', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', modeId: 'standard_15', seed: 'RELIC-GATE-CHECK' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    const lockedRelicIds = new Set(DATA.items.filter((i) => i.category === 'relic' && i.unlockRequired).map((i) => i.id));
    assert.ok(lockedRelicIds.size >= 5);
    assert.equal(st.run.metaSnapshot.unlockedRelicPoolIds.length, 0);

    for (let r = 0; r < 50; r++) {
      const shop = generateMerchantShop(st.run, DEFAULT_BASE_STATS, DATA, null, false);
      for (const off of shop.offers) {
        assert.equal(lockedRelicIds.has(off.defId), false, `Locked unlockRequired relic ${off.defId} must NOT spawn before meta unlock`);
      }
    }
  });

  it('[Alignment] Gem Synergy G21 spawns exactly 1 Taotie construct on wave start (no double trigger)', async () => {
    const { ctrl } = await bootController({ heroId: 'hero_astra', modeId: 'standard_15', seed: 'G21-CHECK' });
    ctrl.startNewRun({ forceReplaceOld: true });
    const st = ctrl.getState();
    st.run.inventoryState.items.push(
      { instanceId: 'g_gr1', defId: 'astral:item.gem_greed', category: 'gem', location: 'socket', socketIndex: 0, totalExp: 27 }, // Lv4
      { instanceId: 'g_gr2', defId: 'astral:item.gem_greed', category: 'gem', location: 'socket', socketIndex: 1, totalExp: 3 },  // Lv2
      { instanceId: 'g_st1', defId: 'astral:item.gem_steadfast', category: 'gem', location: 'socket', socketIndex: 2, totalExp: 27 }, // Lv4
    );
    const combat = createCombatState(st.run, DATA);
    const g21Summons = combat.summons.filter((s) => s.mode === SUMMON_MODES.ROAMING);
    assert.equal(g21Summons.length, 1, `G21 should spawn exactly 1 Taotie construct at wave start, got ${g21Summons.length}`);
  });

  it('[Alignment] Renderer draws engine enemy.rank (boss/elite/special) with distinct colors, not fallback normal ink', () => {
    const fillsSeen = [];
    const noop = () => {};
    const mockCtx = {
      save: noop, restore: noop, translate: noop, scale: noop, rotate: noop,
      setTransform: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
      arc: noop, quadraticCurveTo: noop, stroke: noop, fillRect: noop, strokeRect: noop,
      clip: noop, setLineDash: noop, drawImage: noop, fillText: noop, strokeText: noop,
      createPattern: () => null,
      _fillStyle: '',
      set fillStyle(v) { this._fillStyle = v; fillsSeen.push(v); },
      get fillStyle() { return this._fillStyle; },
      fill() { fillsSeen.push(this._fillStyle); },
    };
    const mockCanvas = { width: 960, height: 640, clientWidth: 960, clientHeight: 640, getContext: () => mockCtx };
    const renderer = createArenaRenderer(mockCanvas, { tokens: DESIGN_TOKENS, data: DATA });

    // Engine enemies use `rank: 'boss' | 'elite' | 'special'`, NOT `kind`!
    renderer.render({
      combat: {
        player: { x: 480, y: 320, radius: 16, currentHp: 100, maxHp: 100, currentShield: 0 },
        portal: { x: 480, y: 320, state: PORTAL_STATES.BOSS_ACTIVE, radius: 64 },
        enemies: [
          { uid: 'e1', rank: 'boss', combatType: 'melee', x: 200, y: 200, radius: 38, hp: 2000, maxHp: 2000, statuses: {} },
          { uid: 'e2', rank: 'elite', combatType: 'melee', x: 300, y: 200, radius: 28, hp: 500, maxHp: 500, statuses: {} },
          { uid: 'e3', rank: 'special', rewardType: 'itemChest', combatType: 'melee', x: 400, y: 200, radius: 16, hp: 180, maxHp: 180, statuses: {} },
        ],
        summons: [], telegraphs: [], enemyProjectiles: [], friendlyProjectiles: [], loot: [], floatingTexts: [], particles: [],
      },
      settings: {},
      metaProfile: createDefaultMetaProfile(),
    });

    assert.ok(fillsSeen.includes(DESIGN_TOKENS.palette.bossCrimson), 'Boss with engine field `rank: "boss"` must render with bossCrimson seal');
    assert.ok(fillsSeen.includes(DESIGN_TOKENS.palette.eliteAmber), 'Elite with engine field `rank: "elite"` must render with eliteAmber crown');
    assert.ok(fillsSeen.includes(DESIGN_TOKENS.palette.specialSaffron), 'Special monster with engine field `rank: "special"` must render with specialSaffron wings');
  });

  it('[Alignment] Visuals SVG library renders all 9 heroes, 9 gems, 57 skills without throwing', () => {
    for (const h of DATA.heroes) {
      const svg = getSvgIcon('hero', h.id, { size: 32 });
      assert.ok(svg.includes('<svg'));
    }
    for (const g of DATA.gems) {
      const svg = getSvgIcon('gem', g.id, { size: 32, level: 5 });
      assert.ok(svg.includes('<svg'));
    }
    for (const sk of DATA.skills) {
      const svg = getSvgIcon('skill', sk.id, { size: 32, tier: sk.tier, school: sk.school });
      assert.ok(svg.includes('<svg'));
    }
    const mini = renderMiniGridSvg(DATA.heroMap['hero_astra'].initialCells, { cols: 8, rows: 6, cellSize: 20 });
    assert.ok(mini.includes('<svg'));
  });

  it('[Alignment] All ES module named imports across h5-demo-v2/src/ resolve cleanly', () => {
    const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
    const files = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) walk(full);
        else if (name.endsWith('.js')) files.push(full);
      }
    };
    walk(srcRoot);

    const getExports = (filePath, seen = new Set()) => {
      if (seen.has(filePath)) return new Set();
      seen.add(filePath);
      const src = fs.readFileSync(filePath, 'utf8');
      const ex = new Set();
      for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
        ex.add(m[1]);
      }
      for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
          const tok = part.trim().split(/\s+as\s+/).pop().trim();
          if (tok) ex.add(tok);
        }
      }
      for (const m of src.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) {
        const sub = path.resolve(path.dirname(filePath), m[1]);
        if (fs.existsSync(sub)) {
          for (const item of getExports(sub, seen)) ex.add(item);
        }
      }
      return ex;
    };

    const broken = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
        const target = path.resolve(path.dirname(f), m[2]);
        if (!fs.existsSync(target)) {
          broken.push(`${path.relative(srcRoot, f)} -> missing file ${m[2]}`);
          continue;
        }
        const ex = getExports(target);
        const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
        for (const n of names) {
          if (!ex.has(n)) {
            broken.push(`${path.relative(srcRoot, f)} imports missing '${n}' from ${m[2]}`);
          }
        }
      }
    }
    assert.deepEqual(broken, [], `Broken ES module named imports:\n${broken.join('\n')}`);
  });
});

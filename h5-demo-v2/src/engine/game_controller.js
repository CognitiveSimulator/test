/**
 * Complete Headless Game Controller (`ARCHITECTURE.md` §3.2)
 * Connects Data Registry, 4-Domain Persistence, Meta Astrolabe/Gallery/Codex,
 * Dual Soul-Link Lobby, 60Hz Combat Simulation, Interwave Workbench & Settlement.
 */

import {
  GAME_CONFIG,
  GAME_SCREENS,
  ITEM_CATEGORIES,
  DIFFICULTY_TABLE,
  clamp,
} from '../core/contracts.js';
import {
  createRngCluster,
  restoreRngCluster,
  normalizeSeedText,
  murmurHash3_x86_128,
} from './prng.js';
import {
  computeCharacterStats,
  computeWeaponLocalStats,
  computeSlotLocalStats,
  computeResaleValue,
  detectSoulLinkConflicts,
  extractPassiveSpec,
  resolveHeroDef,
  resolveItemDef,
} from './stats.js';
import {
  normalizeRotation,
  validateGridPlacement,
  findFirstFreePlacement,
  unlockCell,
  getExpandableBoundaryCells,
  resolveStarLinks,
  findCraftCandidates,
  socketGemItem,
  fuseGemItems,
  createLayoutHistory,
  captureLayoutSnapshot,
  pushLayoutUndoSnapshot,
  applyLayoutSnapshotToInventory,
  undoLayoutMove,
  redoLayoutMove,
  clearLayoutHistory,
} from './inventory.js';
import {
  resolveSkillDef,
  buildStarterDeckPreview,
  computeSkillBonds,
  createInitialSkillQueue,
  enqueueNewSkill,
  syncPermanentSlotsWithModules,
  refreshSlotReadyStates,
  findBottomReadySlot,
  createTemporarySlots,
} from './queue.js';
import {
  createCombatState,
  stepCombatFrame,
  dispatchPassiveEvent,
} from './combat.js';
import {
  isRemovalConsumableDef,
  executePortalExitPipeline,
  generateMerchantShop,
  decorateMerchantShopOffers,
  getSkillBookShelfView,
  buySkillBookTier,
  pickSkillBookCandidate,
  previewRemovalConsumableItem,
  useRemovalConsumableItem,
  computeSkipDraftGoldReward,
  openPaidChestInLootList,
  resolveMysticEventChoice,
  validateStartNextWave,
} from './interwave.js';
import {
  STARTER_HERO_IDS,
  createDefaultMetaProfile,
  upgradeAstrolabeNode,
  downgradeAstrolabeNode,
  resetAllAstrolabe,
  buildRunMetaSnapshot,
  unlockHeroWithStardust,
  redeemCosmeticItem,
  equipCosmeticItem,
  evaluateMidRunInstantChecks,
  buildMetaSettlementReceipt,
  applyMetaSettlementReceipt,
  buildRunBattleReportSummary,
} from './meta.js';
import {
  createMemoryStorageAdapter,
  createDefaultClientSettings,
  createDefaultRunHistory,
  createSaveManager,
} from './save.js';

// ==================== Hero Initial Grid & Starter Items Normalizer ====================

function getFallbackHeroCells(heroId) {
  if (heroId === 'hero_vick') {
    // 6×3 = 18 cells centered in 8×6
    const cells = [];
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 6; x++) cells.push([x, y]);
    }
    return cells;
  }
  if (heroId === 'hero_baal') {
    // 16-cell cross fortress centered in 8×6
    return [
      [3, 0], [4, 0],
      [2, 1], [3, 1], [4, 1], [5, 1],
      [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2],
      [2, 3], [3, 3], [4, 3], [5, 3],
    ];
  }
  // Default 4×4 = 16 cells centered in 8×6
  const cells = [];
  for (let y = 1; y <= 4; y++) {
    for (let x = 2; x <= 5; x++) cells.push([x, y]);
  }
  return cells;
}

export function extractHeroUnlockedCells(heroDef) {
  const rawList =
    heroDef?.initialUnlockedCells ||
    heroDef?.unlockedCells ||
    heroDef?.initialCells ||
    heroDef?.initialGrid?.unlockedCells ||
    heroDef?.backpack?.unlockedCells;

  if (Array.isArray(rawList) && rawList.length > 0) {
    // Check if 2D boolean mask vs coordinate pairs
    if (Array.isArray(rawList[0]) && rawList[0].length > 2 && typeof rawList[0][0] !== 'object') {
      const maskCells = [];
      for (let y = 0; y < rawList.length; y++) {
        for (let x = 0; x < rawList[y].length; x++) {
          if (rawList[y][x]) maskCells.push([x, y]);
        }
      }
      if (maskCells.length > 0) return maskCells;
    }
    const coords = [];
    const seen = new Set();
    for (const c of rawList) {
      const x = Array.isArray(c) ? Math.floor(Number(c[0])) : Math.floor(Number(c?.x));
      const y = Array.isArray(c) ? Math.floor(Number(c[1])) : Math.floor(Number(c?.y));
      if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 8 && y < 6) {
        const k = `${x},${y}`;
        if (!seen.has(k)) {
          seen.add(k);
          coords.push([x, y]);
        }
      }
    }
    if (coords.length > 0) return coords;
  }

  if (Array.isArray(heroDef?.gridMask)) {
    const maskCells = [];
    for (let y = 0; y < heroDef.gridMask.length; y++) {
      for (let x = 0; x < (heroDef.gridMask[y]?.length || 0); x++) {
        if (heroDef.gridMask[y][x]) maskCells.push([x, y]);
      }
    }
    if (maskCells.length > 0) return maskCells;
  }

  return getFallbackHeroCells(heroDef?.id);
}

function buildInitialInventoryForHero(heroDef, metaSnapshot, data) {
  const unlockedCells = extractHeroUnlockedCells(heroDef);
  const minX = unlockedCells.reduce((m, c) => Math.min(m, c[0]), 8);
  const minY = unlockedCells.reduce((m, c) => Math.min(m, c[1]), 6);
  const stashCols = GAME_CONFIG.BASE_STASH_COLS + Math.max(0, Math.round(metaSnapshot?.rules?.stashBonusCols || 0));

  const inventoryState = {
    backpackCols: GAME_CONFIG.BACKPACK_MAX_COLS,
    backpackRows: GAME_CONFIG.BACKPACK_MAX_ROWS,
    initialCellCount: unlockedCells.length,
    unlockedCells: unlockedCells.map(([x, y]) => [x, y]),
    expansion: {
      earned: 0,
      pending: 0,
      progress: 0,
      baseThreshold: GAME_CONFIG.EXPANSION_BASE_THRESHOLD,
      stepIncrement: GAME_CONFIG.EXPANSION_STEP_INCREMENT,
    },
    stashCols,
    stashRows: GAME_CONFIG.STASH_ROWS,
    nextInstanceOrder: 1,
    items: [],
  };

  const rawStarters =
    heroDef?.startingItems ||
    heroDef?.initialItems ||
    heroDef?.starterItems ||
    [];

  const baseSlots = Math.max(1, Number(heroDef?.baseSlots) || 1);

  for (const raw of rawStarters) {
    const defId = typeof raw === 'string' ? raw : raw?.defId || raw?.itemId || raw?.id;
    const itemDef = resolveItemDef(defId, data);
    if (!itemDef) continue;

    const ord = inventoryState.nextInstanceOrder++;
    const instanceId = `inst_start_${ord}`;
    const targetLoc = raw?.location === 'stash' ? 'stash' : 'backpack';
    const rot = normalizeRotation(raw?.rotation ?? raw?.rot ?? 0);
    const hasExplicitCoords =
      typeof (raw?.gridX ?? raw?.x) === 'number' && typeof (raw?.gridY ?? raw?.y) === 'number';

    let finalSpot = null;
    if (hasExplicitCoords) {
      const gx = Math.round(raw.gridX ?? raw.x);
      const gy = Math.round(raw.gridY ?? raw.y);
      const directCheck = validateGridPlacement(
        inventoryState,
        { instanceId, location: targetLoc, gridX: gx, gridY: gy, rotation: rot, category: itemDef.category },
        itemDef,
        { basePermanentSlots: baseSlots },
        data,
      );
      if (directCheck.valid) {
        finalSpot = { location: targetLoc, gridX: gx, gridY: gy, rotation: rot };
      } else if (targetLoc === 'backpack') {
        // Try local-to-unlocked-origin offset in case hero startingItems used 0-based local coordinates
        const offsetCheck = validateGridPlacement(
          inventoryState,
          { instanceId, location: 'backpack', gridX: minX + gx, gridY: minY + gy, rotation: rot, category: itemDef.category },
          itemDef,
          { basePermanentSlots: baseSlots },
          data,
        );
        if (offsetCheck.valid) {
          finalSpot = { location: 'backpack', gridX: minX + gx, gridY: minY + gy, rotation: rot };
        }
      }
    }

    if (!finalSpot) {
      const autoBp = findFirstFreePlacement(
        inventoryState,
        targetLoc,
        itemDef,
        { preferredRotation: rot, instanceId, basePermanentSlots: baseSlots },
        data,
      );
      if (autoBp) {
        finalSpot = { location: targetLoc, ...autoBp };
      } else {
        const autoStash = findFirstFreePlacement(
          inventoryState,
          'stash',
          itemDef,
          { preferredRotation: rot, instanceId, basePermanentSlots: baseSlots },
          data,
        );
        if (autoStash) finalSpot = { location: 'stash', ...autoStash };
      }
    }

    if (finalSpot) {
      const inst = {
        instanceId,
        defId: itemDef.id,
        category: itemDef.category,
        acquiredOrder: ord,
        paidPrice: Math.max(0, Number(raw?.paidPrice ?? itemDef.basePrice) || 0),
        craftLocked: false,
        location: finalSpot.location,
        gridX: finalSpot.gridX,
        gridY: finalSpot.gridY,
        rotation: finalSpot.rotation,
      };
      if (itemDef.category === ITEM_CATEGORIES.GEM) {
        inst.totalExp = Math.max(1, Math.floor(Number(raw?.totalExp) || 1));
      }
      inventoryState.items.push(inst);
    }
  }

  return inventoryState;
}

// ==================== Game Controller Implementation ====================

export function createGameController({
  data = {},
  storage = null,
  nowFn = () => Date.now(),
} = {}) {
  const effectiveStorage = storage || createMemoryStorageAdapter();
  const saveManager = createSaveManager({ storage: effectiveStorage, data, nowFn });

  const subscribers = new Set();
  const layoutHistory = createLayoutHistory(50);
  let pendingSaveChain = Promise.resolve();
  let toastSeq = 1;
  let runSeq = 1;
  let interwaveSlotAnchorOrder = null;
  let pendingBookPick = null;
  let lootListHidden = false;

  const defaultHeroId =
    resolveHeroDef('hero_astra', data)?.id ||
    data?.heroes?.[0]?.id ||
    STARTER_HERO_IDS[0];

  const state = {
    initialized: false,
    screen: GAME_SCREENS.MAIN_MENU,
    debugUnlockAll: false,
    metaProfile: createDefaultMetaProfile(),
    runHistory: createDefaultRunHistory(),
    settings: createDefaultClientSettings(),
    activeCheckpoint: null,
    hasActiveCheckpoint: false,
    lobby: {
      primaryHeroId: defaultHeroId,
      soulLinkHeroIds: [null, null],
      difficultyId: 1,
      modeId: 'standard_15',
      customSeedText: '',
      preview: null,
    },
    run: null,
    combat: null,
    interwave: null,
    settlement: null,
    startupAlerts: [],
    toastQueue: [],
    modalStack: [],
    activeModal: null,
  };

  function isoNow() {
    return new Date(Number(nowFn()) || Date.now()).toISOString();
  }

  function enqueueSave(asyncTaskFn) {
    pendingSaveChain = pendingSaveChain
      .then(() => asyncTaskFn())
      .catch(() => null);
    return pendingSaveChain;
  }

  function pushToast(message, kind = 'info', extra = {}) {
    const toast = {
      id: `toast_${toastSeq++}`,
      message,
      kind,
      createdAtMs: Number(nowFn()) || Date.now(),
      ...extra,
    };
    state.toastQueue.push(toast);
    if (state.toastQueue.length > 8) {
      state.toastQueue.splice(0, state.toastQueue.length - 8);
    }
    return toast;
  }

  function notify() {
    state.hasActiveCheckpoint = Boolean(state.activeCheckpoint && state.activeCheckpoint.status === 'active_checkpoint');
    state.activeModal = state.modalStack.length > 0 ? state.modalStack[state.modalStack.length - 1] : null;
    for (const fn of subscribers) {
      try {
        fn(state);
      } catch {
        // Never let a subscriber error break engine determinism
      }
    }
  }

  function isHeroUnlocked(heroId) {
    if (!heroId) return false;
    if (state.debugUnlockAll) return Boolean(resolveHeroDef(heroId, data) || STARTER_HERO_IDS.includes(heroId));
    return state.metaProfile.unlocks.unlockedHeroIds.includes(heroId);
  }

  function getUnlockedSoulLinkSlotCount() {
    if (state.debugUnlockAll) return 2;
    return state.metaProfile.unlocks.soulLinkSlotsUnlocked || 0;
  }

  function getMaxUnlockedDifficulty() {
    if (state.debugUnlockAll) return 5;
    return state.metaProfile.unlocks.maxDifficultyUnlocked || 1;
  }

  // ==================== Derived Run / Interwave View Refresh ====================

  function refreshRunAndInterwaveViews(runState) {
    if (!runState) return null;

    const primaryHero = resolveHeroDef(runState.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);

    // Sync permanent slots with currently deployed backpack modules
    syncPermanentSlotsWithModules(
      runState.skillQueueState,
      runState.inventoryState,
      baseSlots,
      data,
      interwaveSlotAnchorOrder,
    );

    const starLinks = resolveStarLinks(runState.inventoryState, data);
    const craftCandidates = findCraftCandidates(runState.inventoryState, data);
    const skillBonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
    const activeSummonCount = (runState.combatCarryoverState?.activeSummons || []).filter(
      (s) => s.countsAsSummon !== false,
    ).length;

    const statBundle = computeCharacterStats(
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
          currentShield: state.combat ? state.combat.player.currentShield : 0,
          currentHp: state.combat ? state.combat.player.currentHp : runState.characterState.interwaveBaseHp,
          ownedSkillCount: skillBonds.nonDerivedOwnedCount,
          removedSkillCount: runState.economyState.removedSkillCount,
          activeSummonCount,
        },
        modeId: runState.runHeader.modeId,
      },
      data,
    );

    const stats = statBundle.stats;
    const slotStats = {};
    for (const slot of runState.skillQueueState.activeSlotStack) {
      let modDef = null;
      if (slot.slotKind === 'module' && slot.sourceModuleInstanceId) {
        const modIt = runState.inventoryState.items.find((i) => i.instanceId === slot.sourceModuleInstanceId);
        if (modIt) modDef = resolveItemDef(modIt.defId, data);
      }
      const sBuffs = (runState.combatCarryoverState?.activeTimedBuffs || []).filter(
        (b) => b.target && typeof b.target === 'object' && b.target.permanentSlotId === slot.slotId,
      );
      slotStats[slot.slotId] = computeSlotLocalStats(
        stats,
        slot,
        modDef,
        starLinks.slotModifiers[slot.slotId] || [],
        sBuffs,
        statBundle.slotExpansionPenalties,
      );
    }

    // Reconcile ready/charging states without clamping excess energy during interwave preview (Doc 07 §5.2)
    refreshSlotReadyStates(
      runState.skillQueueState,
      stats,
      slotStats,
      statBundle.slotExpansionPenalties,
      data,
      false,
    );

    const weaponStats = {};
    for (const it of runState.inventoryState.items) {
      if (it.location !== 'backpack') continue;
      const def = resolveItemDef(it.defId, data);
      if ((it.category || def?.category) === ITEM_CATEGORIES.WEAPON && def) {
        weaponStats[it.instanceId] = computeWeaponLocalStats(
          stats,
          def,
          starLinks.weaponModifiers[it.instanceId] || [],
        );
      }
    }

    const bottomReady = findBottomReadySlot(runState.skillQueueState);

    runState.derived = {
      stats,
      rules: statBundle.rules,
      breakdown: statBundle.breakdown,
      starLinks,
      craftCandidates,
      skillBonds,
      gemSynergies: statBundle.gemSynergies,
      slotExpansionPenalties: statBundle.slotExpansionPenalties,
      slotStats,
      weaponStats,
      bottomReadySlotId: bottomReady?.slotId || null,
      expandableCells: getExpandableBoundaryCells(runState.inventoryState),
    };
    // Convenience top-level aliases on `state.run` for UI ergonomics
    runState.stats = stats;
    runState.starLinks = starLinks;
    runState.craftCandidates = craftCandidates;
    runState.skillBonds = skillBonds;
    runState.gemSynergies = statBundle.gemSynergies;
    runState.slotStats = slotStats;
    runState.weaponStats = weaponStats;
    runState.bottomReadySlotId = bottomReady?.slotId || null;

    // Check first-time Gem Synergy activations (G01 +15 gold, G12 3-use blue fixed temp slot! Doc 12 §4)
    if (!runState.characterState.gemRuntime) runState.characterState.gemRuntime = {};
    const gr = runState.characterState.gemRuntime;
    if (statBundle.gemSynergies.activeIds.includes('G01') && !gr.g01Claimed) {
      gr.g01Claimed = true;
      runState.economyState.currentGold += 15;
      pushToast('宝石羁绊【G01 时间淘金者】首次激活：获得 +15 金！', 'gold');
    }
    if (statBundle.gemSynergies.activeIds.includes('G12') && !gr.g12Claimed) {
      gr.g12Claimed = true;
      const blueSkills = (data?.skills || []).filter((s) => s && s.tier === 3 && !s.isDerived && s.kind !== 'derived');
      if (blueSkills.length > 0) {
        const pickedBlue = runState.rng.event.pickOne(blueSkills);
        if (pickedBlue) {
          createTemporarySlots(
            runState.skillQueueState,
            { mode: 'fixed', count: 1, uses: 3, fixedSkillId: pickedBlue.id, chargeRateMult: 1 },
            data,
          );
          pushToast(`宝石羁绊【G12 真实魂魄】首次激活：获得 3 次临时技能【${pickedBlue.name}】！`, 'astral');
        }
      }
    }

    // Check mid-run instant achievements (e.g. Lv5 gem fused, 4 cards burned, T4 bond reached)
    const instantRes = evaluateMidRunInstantChecks(runState, state.metaProfile, isoNow(), data);
    if (instantRes.newAchievements.length > 0 || instantRes.newHeroes.length > 0) {
      for (const ach of instantRes.newAchievements) {
        pushToast(`达成成就【${ach.name}】(+${ach.pts} 印记${ach.bonusDust ? ` / +${ach.bonusDust} 星尘` : ''})`, 'achievement');
      }
      for (const hId of instantRes.newHeroes) {
        const hName = resolveHeroDef(hId, data)?.name || hId;
        pushToast(`免费解锁新代行者【${hName}】！`, 'unlock');
      }
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
    }

    // Refresh `state.interwave` view if currently in interwave or final-wave loot
    if (state.interwave) {
      const baseHp = Math.max(1, Math.round(runState.characterState.interwaveBaseHp || stats.maxHp));
      const previewHp = Math.min(baseHp, stats.maxHp);
      const nextInitShield = Math.min(
        Math.round(stats.maxHp * stats.shieldCapMult),
        Math.max(0, Math.round(stats.initShield)),
      );

      state.interwave.interwaveBaseHp = baseHp;
      state.interwave.previewHp = previewHp;
      state.interwave.currentMaxHp = stats.maxHp;
      state.interwave.hpClampedByRemovedGear = baseHp > stats.maxHp;
      state.interwave.nextWaveInitShield = nextInitShield;
      state.interwave.skipDraftGoldReward = computeSkipDraftGoldReward(stats, runState.runHeader.clearedWaves);
      state.interwave.draftRerollsLeft = runState.characterState.draftRerollsLeft || 0;
      state.interwave.lootList = runState.interwaveContext?.lootList || [];
      state.interwave.lootListHidden = lootListHidden;
      state.interwave.merchantShop = runState.interwaveContext?.merchantShop
        ? decorateMerchantShopOffers(runState.interwaveContext.merchantShop, runState, stats, data)
        : null;
      state.interwave.skillBookShelf = state.interwave.isFinalWaveLoot
        ? null
        : getSkillBookShelfView(runState, stats, pendingBookPick);
      state.interwave.mysticEvent = runState.interwaveContext?.mysticEvent || null;
      state.interwave.expandableCells = runState.derived.expandableCells;
      state.interwave.layoutUndoCount = layoutHistory.undoStack.length;
      state.interwave.layoutRedoCount = layoutHistory.redoStack.length;
    }

    return statBundle;
  }

  function serializeRunCheckpoint(runState) {
    return {
      status: 'active_checkpoint',
      runHeader: JSON.parse(JSON.stringify(runState.runHeader)),
      lineup: JSON.parse(JSON.stringify(runState.lineup)),
      metaSnapshot: JSON.parse(JSON.stringify(runState.metaSnapshot)),
      rngState: runState.rng.serialize(),
      characterState: JSON.parse(JSON.stringify(runState.characterState)),
      economyState: JSON.parse(JSON.stringify(runState.economyState)),
      inventoryState: JSON.parse(JSON.stringify(runState.inventoryState)),
      skillQueueState: JSON.parse(JSON.stringify(runState.skillQueueState)),
      combatCarryoverState: JSON.parse(JSON.stringify(runState.combatCarryoverState)),
      interwaveContext: JSON.parse(JSON.stringify(runState.interwaveContext)),
      runTelemetry: JSON.parse(JSON.stringify(runState.runTelemetry)),
    };
  }

  function hydrateRunFromCheckpoint(checkpoint) {
    const cp = JSON.parse(JSON.stringify(checkpoint));
    const rng = restoreRngCluster(cp.rngState);
    return {
      ...cp,
      rng,
    };
  }

  // ==================== Lobby Preview Computation ====================

  function getLobbyPreview() {
    const primaryHeroId = state.lobby.primaryHeroId;
    const primaryHero = resolveHeroDef(primaryHeroId, data);
    const maxLinks = getUnlockedSoulLinkSlotCount();
    const activeLinks = (state.lobby.soulLinkHeroIds || [])
      .slice(0, maxLinks)
      .filter((id) => id && id !== primaryHeroId && isHeroUnlocked(id));
    // Deduplicate soul links
    const dedupLinks = Array.from(new Set(activeLinks));

    const conflictCheck = detectSoulLinkConflicts([primaryHeroId, ...dedupLinks], data);
    const metaSnapshot = buildRunMetaSnapshot(state.metaProfile, data);
    const tempInventory = buildInitialInventoryForHero(primaryHero, metaSnapshot, data);
    const starterDeck = buildStarterDeckPreview(primaryHeroId, dedupLinks, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const tempQueue = createInitialSkillQueue({
      primaryHeroId,
      soulLinkHeroIds: dedupLinks,
      inventoryState: tempInventory,
      baseSlotCount: baseSlots,
      data,
    });
    const starLinks = resolveStarLinks(tempInventory, data);
    const skillBonds = computeSkillBonds(tempQueue.ownedSkills, data);

    const diffId = clamp(state.lobby.difficultyId || 1, 1, getMaxUnlockedDifficulty());
    const diffInfo = DIFFICULTY_TABLE.find((d) => d.id === diffId) || DIFFICULTY_TABLE[0];
    const startingGold = Math.max(0, (Number(primaryHero?.startingGold) || 30) + (metaSnapshot.rules.startingGoldBonus || 0));

    const statBundle = computeCharacterStats(
      {
        primaryHeroId,
        soulLinkHeroIds: dedupLinks,
        metaSnapshot,
        items: tempInventory.items,
        starLinks,
        skillBonds,
        runtimeResources: {
          currentGold: startingGold,
          currentShield: 0,
          ownedSkillCount: skillBonds.nonDerivedOwnedCount,
          removedSkillCount: 0,
          activeSummonCount: 0,
        },
        modeId: state.lobby.modeId,
      },
      data,
    );

    const preview = {
      primaryHeroId,
      primaryHero,
      soulLinkHeroIds: dedupLinks,
      unlockedSoulLinkSlots: maxLinks,
      maxDifficultyUnlocked: getMaxUnlockedDifficulty(),
      difficultyId: diffId,
      difficultyInfo: diffInfo,
      modeId: state.lobby.modeId,
      finalWave: state.lobby.modeId === 'm2_10' ? 10 : 15,
      astrolabeDisabled: metaSnapshot.astrolabeDisabled,
      conflicts: conflictCheck,
      canConfirmStart: !conflictCheck.hasConflict && isHeroUnlocked(primaryHeroId),
      stats: statBundle.stats,
      breakdown: statBundle.breakdown,
      startingGold,
      stashCols: tempInventory.stashCols,
      stashRows: tempInventory.stashRows,
      initialGrid: {
        cols: tempInventory.backpackCols,
        rows: tempInventory.backpackRows,
        unlockedCells: tempInventory.unlockedCells,
        items: tempInventory.items,
      },
      starterDeck,
      initialSkillBonds: skillBonds,
      bookQuotas: { ...diffInfo.bookQuota },
    };

    state.lobby.preview = preview;
    return preview;
  }

  // ==================== Settlement Builder (Victory / Defeat / Abandon) ====================

  function finalizeRunToSettlement(runState, outcome, lethalSource = null, finalWaveLootList = []) {
    const nowIso = isoNow();
    refreshRunAndInterwaveViews(runState);

    const receipt = buildMetaSettlementReceipt(runState, outcome, state.metaProfile, data);
    const applyRes = applyMetaSettlementReceipt(state.metaProfile, receipt, runState, nowIso, data);
    const battleReport = buildRunBattleReportSummary(runState, receipt, lethalSource, nowIso, data);

    // Clear active checkpoint immediately in memory so Main Menu NEVER shows Continue Run!
    state.activeCheckpoint = null;
    state.hasActiveCheckpoint = false;

    // Update runHistory in memory & persist Tombstone + MetaProfile + RunHistory atomically
    state.runHistory.entries.unshift(battleReport);
    if (state.runHistory.entries.length > GAME_CONFIG.HISTORY_MAX_ENTRIES) {
      state.runHistory.entries.length = GAME_CONFIG.HISTORY_MAX_ENTRIES;
    }

    const tombstone = {
      status: 'terminated',
      runId: runState.runHeader.runId,
      reason: outcome,
      terminatedAtIso: nowIso,
      pendingMetaReceipt: receipt,
    };

    enqueueSave(async () => {
      await saveManager.writeTerminalTombstone(tombstone);
      await saveManager.saveMetaProfile(state.metaProfile);
      await saveManager.saveRunHistory(state.runHistory);
    });

    const hasPendingFinalLoot = outcome === 'victory' && Array.isArray(finalWaveLootList) && finalWaveLootList.length > 0;
    if (hasPendingFinalLoot) {
      lootListHidden = false;
      state.interwave = {
        isFinalWaveLoot: true,
        waveCleared: runState.runHeader.clearedWaves,
        nextWave: null,
        healApplied: 0,
        interwaveBaseHp: runState.characterState.interwaveBaseHp,
        previewHp: runState.characterState.interwaveBaseHp,
        currentMaxHp: runState.stats?.maxHp || 120,
        nextWaveInitShield: 0,
        craftsAppliedThisWave: [],
        lootList: finalWaveLootList,
        lootListHidden: false,
        merchantShop: null,
        skillBookShelf: null,
        mysticEvent: null,
        layoutUndoCount: 0,
        layoutRedoCount: 0,
      };
    } else {
      state.interwave = null;
    }

    state.combat = null;
    state.settlement = {
      runId: runState.runHeader.runId,
      outcome,
      modeId: runState.runHeader.modeId,
      difficultyId: runState.runHeader.difficultyId,
      waveReached: outcome === 'victory' ? runState.runHeader.finalWave : (runState.runHeader.clearedWaves || 0) + 1,
      clearedWaves: runState.runHeader.clearedWaves || 0,
      finalWave: runState.runHeader.finalWave,
      elapsedCombatSec: battleReport.elapsedCombatSec,
      lethalSource:
        outcome === 'abandoned'
          ? '主动放弃结算'
          : outcome === 'defeat'
            ? lethalSource || '未知敌方伤害'
            : null,
      astralDustEarned: receipt.astralDustEarned,
      dustBreakdown: receipt.dustBreakdown,
      newUnlocks: applyRes.newUnlocks || {
        heroes: [],
        difficulty: null,
        soulLinkSlots: null,
        poolItems: [],
        achievements: [],
        cosmetics: [],
      },
      hasPendingFinalLoot,
      finalWaveLootList: hasPendingFinalLoot ? finalWaveLootList : [],
      finalSnapshot: battleReport,
      shareSummaryText: battleReport.shareSummaryText,
    };

    state.screen = GAME_SCREENS.SETTLEMENT;
  }

  // ==================== Public Controller API (`ARCHITECTURE.md` §3.2) ====================

  async function init() {
    const loaded = await saveManager.loadAllOnStartup();
    state.metaProfile = loaded.metaProfile;
    state.activeCheckpoint = loaded.activeCheckpoint;
    state.hasActiveCheckpoint = Boolean(loaded.activeCheckpoint);
    state.runHistory = loaded.runHistory;
    state.settings = loaded.settings;
    state.startupAlerts = loaded.startupAlerts || [];
    state.initialized = true;
    state.screen = GAME_SCREENS.MAIN_MENU;

    // Ensure lobby defaults match unlocked heroes/difficulty
    if (!isHeroUnlocked(state.lobby.primaryHeroId)) {
      state.lobby.primaryHeroId = state.metaProfile.unlocks.unlockedHeroIds[0] || defaultHeroId;
    }
    state.lobby.difficultyId = clamp(state.lobby.difficultyId, 1, getMaxUnlockedDifficulty());
    getLobbyPreview();
    notify();
    return state;
  }

  function getState() {
    return state;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  }

  // --- Navigation & Overlays ---

  function goToScreen(screen) {
    if (!Object.values(GAME_SCREENS).includes(screen)) {
      return { ok: false, reason: 'invalid_screen' };
    }
    if (screen === GAME_SCREENS.LOBBY) {
      getLobbyPreview();
    }
    state.screen = screen;
    state.modalStack = [];
    notify();
    return { ok: true, screen };
  }

  function openModal(modal) {
    if (!modal) return { ok: false };
    // Auto-pause combat when inspecting stats/backpack/queue modal during combat (Doc 18 §2.3 & §4.1)
    if (state.screen === GAME_SCREENS.COMBAT && state.combat && !state.combat.paused) {
      state.combat.paused = true;
      state.combat.pauseReason = 'modal_inspect';
    }
    state.modalStack.push(typeof modal === 'string' ? { id: modal, type: modal } : modal);
    notify();
    return { ok: true, activeModal: state.activeModal };
  }

  function closeTopModal() {
    const popped = state.modalStack.pop() || null;
    if (
      state.screen === GAME_SCREENS.COMBAT &&
      state.combat &&
      state.modalStack.length === 0 &&
      state.combat.pauseReason === 'modal_inspect'
    ) {
      state.combat.paused = false;
      state.combat.pauseReason = null;
    }
    notify();
    return { ok: true, closedModal: popped, activeModal: state.activeModal };
  }

  function dismissToast(id) {
    if (!id) {
      state.toastQueue.shift();
    } else {
      state.toastQueue = state.toastQueue.filter((t) => t.id !== id);
    }
    notify();
    return { ok: true };
  }

  function dismissStartupAlert(id) {
    if (!id) {
      state.startupAlerts.shift();
    } else {
      state.startupAlerts = state.startupAlerts.filter((a) => a.id !== id);
    }
    notify();
    return { ok: true };
  }

  // --- Meta Actions ---

  function upgradeAstrolabe(nodeId) {
    const res = upgradeAstrolabeNode(state.metaProfile, nodeId, data);
    if (res.ok) {
      getLobbyPreview();
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      notify();
    }
    return res;
  }

  function downgradeAstrolabe(nodeId, cascadeConfirm = false) {
    const res = downgradeAstrolabeNode(state.metaProfile, nodeId, cascadeConfirm, data);
    if (res.ok) {
      getLobbyPreview();
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      notify();
    }
    return res;
  }

  function resetAstrolabe() {
    const res = resetAllAstrolabe(state.metaProfile, data);
    getLobbyPreview();
    enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
    notify();
    return res;
  }

  function toggleAstrolabeDisabled(forceBool) {
    const next =
      typeof forceBool === 'boolean'
        ? forceBool
        : !state.metaProfile.astrolabe.disableInNextRun;
    state.metaProfile.astrolabe.disableInNextRun = next;
    getLobbyPreview();
    enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
    notify();
    return { ok: true, disableInNextRun: next };
  }

  function unlockHeroWithDust(heroId) {
    const res = unlockHeroWithStardust(state.metaProfile, heroId, data);
    if (res.ok) {
      getLobbyPreview();
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      notify();
    }
    return res;
  }

  function redeemCosmetic(cosmeticId, preferDust = false) {
    const res = redeemCosmeticItem(state.metaProfile, cosmeticId, data, preferDust);
    if (res.ok) {
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      notify();
    }
    return res;
  }

  function equipCosmetic(slot, cosmeticId) {
    const res = equipCosmeticItem(state.metaProfile, slot, cosmeticId, data);
    if (res.ok) {
      enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      notify();
    }
    return res;
  }

  function updateSettings(patch = {}) {
    if (!patch || typeof patch !== 'object') return { ok: false };
    if (patch.audio) state.settings.audio = { ...state.settings.audio, ...patch.audio };
    if (patch.display) state.settings.display = { ...state.settings.display, ...patch.display };
    if (patch.gameplay) state.settings.gameplay = { ...state.settings.gameplay, ...patch.gameplay };
    if (patch.keybindings) state.settings.keybindings = { ...state.settings.keybindings, ...patch.keybindings };
    // Support flat settings patches as well
    for (const [k, v] of Object.entries(patch)) {
      if (k in state.settings.audio) state.settings.audio[k] = v;
      else if (k in state.settings.display) state.settings.display[k] = v;
      else if (k in state.settings.gameplay) state.settings.gameplay[k] = v;
    }
    enqueueSave(() => saveManager.saveClientSettings(state.settings));
    notify();
    return { ok: true, settings: state.settings };
  }

  function exportSaveJson() {
    return saveManager.exportBundleJson({
      metaProfile: state.metaProfile,
      activeCheckpoint: state.activeCheckpoint,
      runHistory: state.runHistory,
      settings: state.settings,
    });
  }

  async function importSaveJson(jsonText) {
    const res = await saveManager.importBundleJson(jsonText);
    if (!res.ok) return res;
    state.metaProfile = res.metaProfile;
    state.activeCheckpoint = res.activeCheckpoint;
    state.hasActiveCheckpoint = Boolean(res.activeCheckpoint);
    state.runHistory = res.runHistory;
    state.settings = res.settings;
    state.run = null;
    state.combat = null;
    state.interwave = null;
    state.settlement = null;
    state.screen = GAME_SCREENS.MAIN_MENU;
    getLobbyPreview();
    notify();
    return { ok: true };
  }

  async function resetFullCareer() {
    // Strictly allowed from Main Menu only per Doc 18 §4.3!
    if (state.screen !== GAME_SCREENS.MAIN_MENU && state.screen !== GAME_SCREENS.SETTINGS && (state.combat || state.interwave)) {
      return { ok: false, reason: 'career_reset_main_menu_only', reasonText: '对局进行中不可执行重置生涯，请先返回主菜单' };
    }
    if (state.run && (state.combat || state.interwave)) {
      return { ok: false, reason: 'career_reset_main_menu_only', reasonText: '仅限从主菜单进入设置时重置全部生涯存档' };
    }
    const fresh = await saveManager.resetCareerCompletely(state.settings);
    state.metaProfile = fresh.metaProfile;
    state.activeCheckpoint = null;
    state.hasActiveCheckpoint = false;
    state.runHistory = fresh.runHistory;
    state.debugUnlockAll = false;
    state.lobby.primaryHeroId = defaultHeroId;
    state.lobby.soulLinkHeroIds = [null, null];
    state.lobby.difficultyId = 1;
    getLobbyPreview();
    notify();
    return { ok: true };
  }

  function setDebugUnlockAll(enabled) {
    state.debugUnlockAll = Boolean(enabled);
    if (state.run) {
      state.run.runHeader.isSandboxOrCheated = state.run.runHeader.isSandboxOrCheated || state.debugUnlockAll;
    }
    getLobbyPreview();
    notify();
    return { ok: true, debugUnlockAll: state.debugUnlockAll };
  }

  // --- Lobby Actions ---

  function setLobbyHero(heroId) {
    if (!heroId || !resolveHeroDef(heroId, data)) {
      return { ok: false, reason: 'hero_not_found' };
    }
    if (!isHeroUnlocked(heroId)) {
      return { ok: false, reason: 'hero_locked', reasonText: '该代行者尚未解锁' };
    }
    state.lobby.primaryHeroId = heroId;
    // Auto-clear any soul-link slot holding the same hero (Doc 09 §3 & Doc 18 §1.3)
    state.lobby.soulLinkHeroIds = state.lobby.soulLinkHeroIds.map((id) => (id === heroId ? null : id));
    const preview = getLobbyPreview();
    notify();
    return { ok: true, preview };
  }

  function setLobbySoulLink(slotIdx, heroIdOrNull) {
    const idx = Number(slotIdx);
    if (idx !== 0 && idx !== 1) return { ok: false, reason: 'invalid_soul_slot' };
    const maxSlots = getUnlockedSoulLinkSlotCount();
    if (idx >= maxSlots) {
      return { ok: false, reason: 'soul_slot_locked', reasonText: '该魂印槽位尚未解锁' };
    }
    if (!heroIdOrNull) {
      state.lobby.soulLinkHeroIds[idx] = null;
      const preview = getLobbyPreview();
      notify();
      return { ok: true, preview };
    }
    if (heroIdOrNull === state.lobby.primaryHeroId) {
      return { ok: false, reason: 'cannot_link_primary_hero', reasonText: '不可链接主战代行者自身' };
    }
    const otherIdx = idx === 0 ? 1 : 0;
    if (state.lobby.soulLinkHeroIds[otherIdx] === heroIdOrNull) {
      return { ok: false, reason: 'duplicate_soul_link', reasonText: '另一魂印槽已链接该角色' };
    }
    if (!isHeroUnlocked(heroIdOrNull)) {
      return { ok: false, reason: 'hero_locked', reasonText: '该角色尚未解锁' };
    }
    state.lobby.soulLinkHeroIds[idx] = heroIdOrNull;
    const preview = getLobbyPreview();
    notify();
    return { ok: true, preview };
  }

  function setLobbyDifficulty(d) {
    const diff = clamp(Math.floor(Number(d) || 1), 1, 5);
    if (diff > getMaxUnlockedDifficulty()) {
      return { ok: false, reason: 'difficulty_locked', reasonText: `请先通关难度 ${diff - 1}` };
    }
    state.lobby.difficultyId = diff;
    const preview = getLobbyPreview();
    notify();
    return { ok: true, preview };
  }

  function setLobbyMode(modeId) {
    if (modeId !== 'm2_10' && modeId !== 'standard_15') {
      return { ok: false, reason: 'invalid_mode' };
    }
    state.lobby.modeId = modeId;
    const preview = getLobbyPreview();
    notify();
    return { ok: true, preview };
  }

  function setLobbyCustomSeed(seedText) {
    state.lobby.customSeedText = typeof seedText === 'string' ? seedText : '';
    notify();
    return { ok: true, customSeedText: state.lobby.customSeedText };
  }

  function startNewRun({ forceReplaceOld = false } = {}) {
    if (state.activeCheckpoint && !forceReplaceOld) {
      return {
        ok: false,
        reason: 'active_checkpoint_exists_confirm_required',
        activeCheckpoint: state.activeCheckpoint,
        reasonText: `已存在第 ${state.activeCheckpoint.runHeader?.clearedWaves} 关未完存档，确认开启新局将直接替换旧存档`,
      };
    }

    const preview = getLobbyPreview();
    if (preview.conflicts.hasConflict) {
      return {
        ok: false,
        reason: 'soul_link_lock_conflict',
        conflicts: preview.conflicts.conflicts,
        reasonText: preview.conflicts.conflicts[0]?.message || '存在属性锁值冲突，禁止出战',
      };
    }
    if (!isHeroUnlocked(preview.primaryHeroId)) {
      return { ok: false, reason: 'hero_locked', reasonText: '主战代行者尚未解锁' };
    }

    // Overwrite old active checkpoint immediately upon confirming new run (Doc 17 §2.2 ①)
    if (state.activeCheckpoint) {
      const oldRunId = state.activeCheckpoint.runHeader?.runId || 'replaced_run';
      state.activeCheckpoint = null;
      state.hasActiveCheckpoint = false;
      enqueueSave(() => saveManager.clearOldRunForNewRun(oldRunId));
    }

    const { masterSeedText, isCustomSeededRun } = normalizeSeedText(state.lobby.customSeedText, nowFn);
    const rng = createRngCluster(masterSeedText);
    const [w0] = murmurHash3_x86_128(`${masterSeedText}::${nowFn()}::${runSeq++}`);
    const runId = `run_${(w0 >>> 0).toString(16).padStart(8, '0')}_${runSeq}`;

    const metaSnapshot = buildRunMetaSnapshot(state.metaProfile, data);
    const primaryHero = resolveHeroDef(preview.primaryHeroId, data);
    const inventoryState = buildInitialInventoryForHero(primaryHero, metaSnapshot, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const skillQueueState = createInitialSkillQueue({
      primaryHeroId: preview.primaryHeroId,
      soulLinkHeroIds: preview.soulLinkHeroIds,
      inventoryState,
      baseSlotCount: baseSlots,
      data,
    });

    const diffCfg = DIFFICULTY_TABLE.find((d) => d.id === preview.difficultyId) || DIFFICULTY_TABLE[0];
    const skillBooks = {};
    for (let t = 1; t <= 5; t++) {
      skillBooks[String(t)] = {
        baseQuota: diffCfg.bookQuota[t] ?? 1,
        monsterRewardBonus: 0,
        boughtCount: 0,
        basePrice: [0, 20, 40, 70, 115, 175][t],
      };
    }

    const runState = {
      status: 'in_progress',
      runHeader: {
        runId,
        modeId: preview.modeId,
        finalWave: preview.finalWave,
        checkpointPhase: 'wave_combat',
        clearedWaves: 0,
        nextWave: 1,
        difficultyId: preview.difficultyId,
        elapsedCombatTicks: 0,
        isSandboxOrCheated: Boolean(state.debugUnlockAll),
        isCustomSeededRun,
      },
      lineup: {
        primaryHeroId: preview.primaryHeroId,
        soulLinkHeroIds: [...preview.soulLinkHeroIds],
      },
      metaSnapshot,
      rng,
      rngState: rng.serialize(),
      characterState: {
        interwaveBaseHp: preview.stats.maxHp,
        revivesLeft: metaSnapshot.rules.extraLives || 0,
        draftRerollsLeft: metaSnapshot.rules.draftRerollsPerRun || 0,
        growthLedger: {},
        specialMonsterBonuses: [],
        gemRuntime: {},
      },
      economyState: {
        currentGold: preview.startingGold,
        removalBoughtCount: 0,
        removedSkillCount: 0,
        draftSkippedCount: 0,
        skillBooks,
      },
      inventoryState,
      skillQueueState,
      combatCarryoverState: {
        passiveStates: [],
        activeTimedBuffs: [],
        activeSummons: [],
      },
      interwaveContext: {
        lootList: [],
        merchantShop: null,
        mysticEvent: null,
      },
      runTelemetry: {
        totalValidKills: 0,
        eliteKills: 0,
        specialMonsterKills: 0,
        bossKills: 0,
        peaks: {
          maxShieldReached: 0,
          maxActiveSummons: 0,
          maxGoldHeld: preview.startingGold,
          maxPermanentSlotsDeployed: 1,
          maxConcurrentTempSlots: 0,
          maxRecursionDepthReached: 0,
          totalMulticastEchoes: 0,
          enteredPortalAt1Hp: false,
        },
        combatBreakdown: {
          weapons: {},
          skills: {},
        },
      },
    };

    clearLayoutHistory(layoutHistory);
    pendingBookPick = null;
    lootListHidden = false;
    interwaveSlotAnchorOrder = null;

    state.run = runState;
    state.interwave = null;
    state.settlement = null;
    refreshRunAndInterwaveViews(runState);
    runState.characterState.interwaveBaseHp = runState.stats.maxHp;

    state.combat = createCombatState(runState, data, {
      speed: state.settings.gameplay?.defaultSpeed || 1,
      autoMove: state.settings.gameplay?.defaultAutoMove !== false,
    });

    // Fire `onAcquire` once at run start for talents & starting held relics (Doc 14 §2 ④)
    dispatchPassiveEvent(runState, state.combat, 'onAcquire', {}, data);
    state.screen = GAME_SCREENS.COMBAT;
    state.modalStack = [];
    notify();

    return { ok: true, runId, masterSeedText };
  }

  // --- Resume Saved Checkpoint ---

  function continueSavedRun() {
    if (!state.activeCheckpoint || state.activeCheckpoint.status !== 'active_checkpoint') {
      return { ok: false, reason: 'no_active_checkpoint', reasonText: '没有可继续的单局存档' };
    }

    const hydrated = hydrateRunFromCheckpoint(state.activeCheckpoint);
    clearLayoutHistory(layoutHistory);
    pendingBookPick = null;
    lootListHidden = false;
    interwaveSlotAnchorOrder = (hydrated.skillQueueState?.activeSlotStack || []).map((s) => s.slotId);

    state.run = hydrated;
    state.combat = null;
    state.settlement = null;
    state.interwave = {
      isFinalWaveLoot: false,
      waveCleared: hydrated.runHeader.clearedWaves,
      nextWave: hydrated.runHeader.nextWave,
      healApplied: 0,
      interwaveBaseHp: hydrated.characterState.interwaveBaseHp,
      previewHp: hydrated.characterState.interwaveBaseHp,
      currentMaxHp: hydrated.characterState.interwaveBaseHp,
      nextWaveInitShield: 0,
      craftsAppliedThisWave: [],
      lootList: hydrated.interwaveContext?.lootList || [],
      lootListHidden: false,
      merchantShop: null,
      skillBookShelf: null,
      mysticEvent: hydrated.interwaveContext?.mysticEvent || null,
      layoutUndoCount: 0,
      layoutRedoCount: 0,
    };

    refreshRunAndInterwaveViews(hydrated);
    state.screen = GAME_SCREENS.INTERWAVE;
    state.modalStack = [];
    notify();
    return { ok: true, clearedWaves: hydrated.runHeader.clearedWaves, nextWave: hydrated.runHeader.nextWave };
  }

  // --- Combat Actions ---

  function stepFrame(dtSec = GAME_CONFIG.FIXED_DT, input = {}) {
    if (state.screen !== GAME_SCREENS.COMBAT || !state.run || !state.combat) {
      return { ok: false, reason: 'not_in_combat' };
    }

    stepCombatFrame(state.run, state.combat, dtSec, input, data);

    // Record encountered monsters & affixes into Codex
    if (state.combat.encounteredMonsters) {
      for (const mId of state.combat.encounteredMonsters) {
        if (!state.metaProfile.codexSeen.monstersEncountered.includes(mId)) {
          state.metaProfile.codexSeen.monstersEncountered.push(mId);
        }
      }
      state.combat.encounteredMonsters.clear();
    }
    if (state.combat.encounteredAffixes) {
      for (const aId of state.combat.encounteredAffixes) {
        if (!state.metaProfile.codexSeen.affixesEncountered.includes(aId)) {
          state.metaProfile.codexSeen.affixesEncountered.push(aId);
        }
      }
      state.combat.encounteredAffixes.clear();
    }

    // Process instant mid-combat achievements (non-blocking, saved immediately!)
    if (state.combat.instantAchievementsUnlocked.length > 0) {
      state.combat.instantAchievementsUnlocked.length = 0;
      const instantRes = evaluateMidRunInstantChecks(state.run, state.metaProfile, isoNow(), data);
      for (const ach of instantRes.newAchievements) {
        pushToast(`达成成就【${ach.name}】(+${ach.pts} 印记)`, 'achievement');
      }
      for (const hId of instantRes.newHeroes) {
        pushToast(`免费解锁新代行者【${resolveHeroDef(hId, data)?.name || hId}】！`, 'unlock');
      }
      if (instantRes.newAchievements.length > 0 || instantRes.newHeroes.length > 0) {
        enqueueSave(() => saveManager.saveMetaProfile(state.metaProfile));
      }
    }

    // Keep top-level `state.run.stats` synced with live combat stats
    state.run.stats = state.combat.cachedStats;
    const bottomReady = findBottomReadySlot(state.run.skillQueueState);
    state.run.bottomReadySlotId = bottomReady?.slotId || null;

    // 1. Portal Exit Triggered (includes same-tick portal-vs-lethal priority!)
    if (state.combat.exitTriggered) {
      const exitRes = executePortalExitPipeline(state.run, state.combat, data);
      clearLayoutHistory(layoutHistory);
      pendingBookPick = null;
      lootListHidden = false;

      if (exitRes.isFinalWave) {
        // Final Wave: DO NOT write active checkpoint; immediately settle Stardust & victory tombstone! (Doc 17 §2.2 ⑥)
        finalizeRunToSettlement(state.run, 'victory', null, exitRes.finalWaveLootList);
        notify();
        return { ok: true, event: 'final_wave_victory', settlement: state.settlement };
      }

      // Non-Final Wave: Save ONE clean wave-end checkpoint (Doc 17 §2.2 ②)
      interwaveSlotAnchorOrder = state.run.skillQueueState.activeSlotStack.map((s) => s.slotId);
      state.combat = null;
      state.interwave = {
        isFinalWaveLoot: false,
        waveCleared: exitRes.waveCleared,
        nextWave: state.run.runHeader.nextWave,
        healApplied: exitRes.healApplied,
        interestEarned: exitRes.interestEarned,
        vacuumedGold: exitRes.vacuumedGold,
        craftsAppliedThisWave: exitRes.craftsApplied,
        interwaveBaseHp: state.run.characterState.interwaveBaseHp,
        previewHp: state.run.characterState.interwaveBaseHp,
        currentMaxHp: state.run.characterState.interwaveBaseHp,
        nextWaveInitShield: 0,
        lootList: exitRes.lootList,
        lootListHidden: false,
        merchantShop: null,
        skillBookShelf: null,
        mysticEvent: exitRes.mysticEvent,
        layoutUndoCount: 0,
        layoutRedoCount: 0,
      };

      refreshRunAndInterwaveViews(state.run);
      const cpSnapshot = serializeRunCheckpoint(state.run);
      state.activeCheckpoint = cpSnapshot;
      state.hasActiveCheckpoint = true;
      enqueueSave(() => saveManager.saveWaveCheckpoint(cpSnapshot));

      state.screen = GAME_SCREENS.INTERWAVE;
      state.modalStack = [];
      notify();
      return { ok: true, event: 'entered_interwave', waveCleared: exitRes.waveCleared };
    }

    // 2. Defeat Triggered: Tombstone & settle Stardust on the EXACT popup frame! (Doc 17 §2.2 ⑤)
    if (state.combat.defeatTriggered) {
      const lethalSource = state.combat.lastDamageSource || `第 ${state.combat.wave} 关 · 敌方攻击`;
      finalizeRunToSettlement(state.run, 'defeat', lethalSource, []);
      state.modalStack = [];
      notify();
      return { ok: true, event: 'defeat_settlement', settlement: state.settlement };
    }

    notify();
    return { ok: true, event: 'tick' };
  }

  function togglePause(forceBool) {
    if (!state.combat) return { ok: false, reason: 'not_in_combat' };
    const next = typeof forceBool === 'boolean' ? forceBool : !state.combat.paused;
    state.combat.paused = next;
    state.combat.pauseReason = next ? 'manual' : null;
    if (next) {
      // Clear held portal key on pause/blur so unpausing never misfires!
      state.combat.prevInteractDown = false;
    }
    notify();
    return { ok: true, paused: next };
  }

  function setSpeed(mult) {
    const allowed = [1, 1.5, 2];
    let next = Number(mult);
    if (!allowed.includes(next)) {
      const cur = state.combat?.speed || 1;
      const idx = allowed.indexOf(cur);
      next = allowed[(idx + 1) % allowed.length];
    }
    if (state.combat) {
      state.combat.speed = next;
    }
    notify();
    return { ok: true, speed: next };
  }

  function toggleAutoMove(forceBool) {
    if (!state.combat) return { ok: false, reason: 'not_in_combat' };
    const next = typeof forceBool === 'boolean' ? forceBool : !state.combat.autoMove;
    state.combat.autoMove = next;
    notify();
    return { ok: true, autoMove: next };
  }

  function abandonRun() {
    if (!state.run) return { ok: false, reason: 'no_active_run' };
    finalizeRunToSettlement(state.run, 'abandoned', '主动放弃结算', []);
    state.modalStack = [];
    notify();
    return { ok: true, settlement: state.settlement };
  }

  function leaveToMainMenu() {
    // Temporary leave to Main Menu: keeps `state.activeCheckpoint` untouched (Wave 1 unfinished has no checkpoint -> 0 dust, Doc 18 §6.1)
    state.run = null;
    state.combat = null;
    state.interwave = null;
    state.settlement = null;
    pendingBookPick = null;
    clearLayoutHistory(layoutHistory);
    state.modalStack = [];
    state.screen = GAME_SCREENS.MAIN_MENU;
    notify();
    return { ok: true, retainedCheckpointWaves: state.activeCheckpoint?.runHeader?.clearedWaves || 0 };
  }

  // --- Interwave Workbench Actions (Strictly Read-Only during Combat!) ---

  function ensureInterwaveEditable() {
    if (state.screen === GAME_SCREENS.INTERWAVE && state.run && state.interwave) {
      return { ok: true };
    }
    if (
      state.screen === GAME_SCREENS.SETTLEMENT &&
      state.run &&
      state.settlement?.hasPendingFinalLoot &&
      state.interwave?.isFinalWaveLoot
    ) {
      return { ok: true, isFinalWaveLoot: true };
    }
    return { ok: false, reason: 'not_in_interwave', reasonText: '战斗中构筑严格只读，仅在波间整备可修改' };
  }

  function unlockBackpackCell(x, y) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) {
      return { ok: false, reason: 'cannot_expand_now', reasonText: '仅限波间整备阶段可扩充背包格' };
    }
    const res = unlockCell(state.run.inventoryState, x, y, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function moveItem(instanceId, targetLoc, x, y, rot) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    if (targetLoc !== 'backpack' && targetLoc !== 'stash') {
      return { ok: false, reason: 'invalid_target_location', reasonText: '目标区域不合法' };
    }

    const inv = state.run.inventoryState;
    const item = inv.items.find((it) => it.instanceId === instanceId);
    if (!item) return { ok: false, reason: 'item_not_found', reasonText: '找不到该物品' };
    if (item.location === 'socket') {
      return { ok: false, reason: 'socketed_gem_locked', reasonText: '已镶嵌宝石不可自由拖出' };
    }

    const itemDef = resolveItemDef(item.defId, data);
    const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const nextRot = normalizeRotation(rot ?? item.rotation);
    const gx = Math.round(Number(x));
    const gy = Math.round(Number(y));

    const check = validateGridPlacement(
      inv,
      { instanceId, location: targetLoc, gridX: gx, gridY: gy, rotation: nextRot, category: item.category || itemDef?.category },
      itemDef,
      { allowSwap: false, basePermanentSlots: baseSlots },
      data,
    );

    if (!check.valid) {
      // Check if swap is possible so UI knows which overlapped items to pick up!
      const swapCheck = validateGridPlacement(
        inv,
        { instanceId, location: targetLoc, gridX: gx, gridY: gy, rotation: nextRot, category: item.category || itemDef?.category },
        itemDef,
        { allowSwap: true, basePermanentSlots: baseSlots },
        data,
      );
      return {
        ok: false,
        reason: check.reason,
        reasonText: check.reasonText,
        canSwap: swapCheck.valid && swapCheck.mode === 'swap',
        overlappedIds: swapCheck.overlappedIds || check.overlappedIds || [],
      };
    }

    const snapBefore = captureLayoutSnapshot(inv);
    item.location = targetLoc;
    item.gridX = gx;
    item.gridY = gy;
    item.rotation = nextRot;
    pushLayoutUndoSnapshot(layoutHistory, snapBefore);

    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, item };
  }

  /**
   * Atomically applies a multi-item swap/rearrangement (`moves = [{ instanceId, targetLoc / location, x / gridX, y / gridY, rot / rotation }]`).
   * Rolls back 100% cleanly to the pre-swap layout if any move in the batch is invalid (Doc 07 §2.2 & Doc 18 §3.1)!
   */
  function swapItems(moves = []) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    if (!Array.isArray(moves) || moves.length === 0) {
      return { ok: false, reason: 'empty_moves' };
    }

    const inv = state.run.inventoryState;
    const snapBefore = captureLayoutSnapshot(inv);
    const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const movingIds = new Set(moves.map((m) => m.instanceId));

    // Apply proposed coordinates temporarily
    for (const m of moves) {
      const it = inv.items.find((x) => x.instanceId === m.instanceId);
      if (!it || it.location === 'socket') {
        applyLayoutSnapshotToInventory(inv, snapBefore);
        return { ok: false, reason: 'invalid_swap_item', reasonText: '交换物品无效或已镶嵌锁定' };
      }
      const loc = m.targetLoc || m.location || it.location;
      if (loc !== 'backpack' && loc !== 'stash') {
        applyLayoutSnapshotToInventory(inv, snapBefore);
        return { ok: false, reason: 'invalid_swap_location' };
      }
      it.location = loc;
      it.gridX = Math.round(Number(m.x ?? m.gridX));
      it.gridY = Math.round(Number(m.y ?? m.gridY));
      it.rotation = normalizeRotation(m.rot ?? m.rotation ?? it.rotation);
    }

    // Validate every item in the batch against all other items (zero overlap, zero locked cells, slot cap <= 6)
    for (const m of moves) {
      const it = inv.items.find((x) => x.instanceId === m.instanceId);
      const def = resolveItemDef(it.defId, data);
      const check = validateGridPlacement(
        inv,
        it,
        def,
        { allowSwap: false, basePermanentSlots: baseSlots, ignoreInstanceIds: [it.instanceId] },
        data,
      );
      if (!check.valid) {
        applyLayoutSnapshotToInventory(inv, snapBefore);
        return { ok: false, reason: check.reason, reasonText: check.reasonText };
      }
    }

    // Double check total deployed modules <= 6 - baseSlots
    const totalDeployedModules = inv.items.filter((it) => {
      if (it.location !== 'backpack') return false;
      const d = resolveItemDef(it.defId, data);
      return (it.category || d?.category) === ITEM_CATEGORIES.SLOT_MODULE;
    }).length;
    if (baseSlots + totalDeployedModules > GAME_CONFIG.MAX_PERMANENT_SLOTS) {
      applyLayoutSnapshotToInventory(inv, snapBefore);
      return {
        ok: false,
        reason: 'max_permanent_slots',
        reasonText: `常驻槽上限为 ${GAME_CONFIG.MAX_PERMANENT_SLOTS}`,
      };
    }

    if (movingIds.size > 0) {
      pushLayoutUndoSnapshot(layoutHistory, snapBefore);
    }
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true };
  }

  function quickStashItem(instanceId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;

    const inv = state.run.inventoryState;
    const item = inv.items.find((it) => it.instanceId === instanceId);
    if (!item) return { ok: false, reason: 'item_not_found' };
    if (item.location === 'socket') {
      return { ok: false, reason: 'socketed_gem_locked', reasonText: '已镶嵌宝石不可移入暂存区' };
    }
    if (item.location === 'stash') {
      // Toggle back to first free backpack placement if already in stash!
      const def = resolveItemDef(item.defId, data);
      const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
      const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
      const bpSpot = findFirstFreePlacement(
        inv,
        'backpack',
        def,
        { preferredRotation: item.rotation, instanceId, basePermanentSlots: baseSlots },
        data,
      );
      if (!bpSpot) {
        return { ok: false, reason: 'no_backpack_space', reasonText: '背包暂无足够空位' };
      }
      return moveItem(instanceId, 'backpack', bpSpot.gridX, bpSpot.gridY, bpSpot.rotation);
    }

    const def = resolveItemDef(item.defId, data);
    const spot = findFirstFreePlacement(
      inv,
      'stash',
      def,
      { preferredRotation: item.rotation, instanceId },
      data,
    );
    if (!spot) {
      return { ok: false, reason: 'stash_full', reasonText: '暂存区没有可容纳该形状的连续空位' };
    }
    return moveItem(instanceId, 'stash', spot.gridX, spot.gridY, spot.rotation);
  }

  function toggleCraftLock(instanceId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const item = state.run.inventoryState.items.find((it) => it.instanceId === instanceId);
    if (!item) return { ok: false, reason: 'item_not_found' };
    item.craftLocked = !item.craftLocked;
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, instanceId, craftLocked: item.craftLocked };
  }

  function undoLayout() {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const res = undoLayoutMove(state.run.inventoryState, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function redoLayout() {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const res = redoLayoutMove(state.run.inventoryState, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function socketGem(instanceId, socketIndex) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const res = socketGemItem(state.run.inventoryState, instanceId, socketIndex, data, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function fuseGems(targetId, materialId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const res = fuseGemItems(state.run.inventoryState, targetId, materialId, data, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  // --- Merchant Shop Transactions ---

  function buyShopOffer(offerId, targetLoc, x, y, rot) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'shop_unavailable' };
    if (targetLoc !== 'backpack' && targetLoc !== 'stash') {
      return { ok: false, reason: 'invalid_target_location' };
    }

    const shop = state.run.interwaveContext?.merchantShop;
    if (!shop) return { ok: false, reason: 'no_merchant_shop' };

    // Price MUST be evaluated on pre-purchase stats (cannot discount itself! Doc 07 §4.1)
    const decorated = decorateMerchantShopOffers(shop, state.run, state.run.stats, data);
    const offer = decorated.offers.find((o) => o.offerId === offerId);
    if (!offer) return { ok: false, reason: 'offer_not_found', reasonText: '找不到该待售商品' };

    if (state.run.economyState.currentGold < offer.finalPrice) {
      return {
        ok: false,
        reason: 'insufficient_gold',
        reasonText: `金币不足（需 ${offer.finalPrice} 金，当前 ${state.run.economyState.currentGold} 金）`,
      };
    }

    const itemDef = resolveItemDef(offer.defId, data);
    if (!itemDef) return { ok: false, reason: 'missing_item_def' };

    const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const gx = Math.round(Number(x));
    const gy = Math.round(Number(y));
    const nextRot = normalizeRotation(rot ?? offer.rotation);

    // Direct purchase requires pure empty space (no direct swap on purchase, Doc 07 §2.2 & Doc 18 §3.1)
    const check = validateGridPlacement(
      state.run.inventoryState,
      { location: targetLoc, gridX: gx, gridY: gy, rotation: nextRot, category: itemDef.category },
      itemDef,
      { allowSwap: false, basePermanentSlots: baseSlots },
      data,
    );
    if (!check.valid) {
      return { ok: false, reason: check.reason, reasonText: check.reasonText };
    }

    state.run.economyState.currentGold -= offer.finalPrice;
    const ord = state.run.inventoryState.nextInstanceOrder++;
    const newItem = {
      instanceId: `inst_shop_${ord}`,
      defId: itemDef.id,
      category: itemDef.category,
      acquiredOrder: ord,
      paidPrice: offer.finalPrice,
      craftLocked: false,
      location: targetLoc,
      gridX: gx,
      gridY: gy,
      rotation: nextRot,
    };
    if (itemDef.category === ITEM_CATEGORIES.GEM) {
      newItem.totalExp = 1;
    }

    state.run.inventoryState.items.push(newItem);
    shop.offers = shop.offers.filter((o) => o.offerId !== offerId);

    // CRITICAL Anti-Exploit Rule: Increment `N_bought` IMMEDIATELY on purchase of any removal consumable! (Doc 04 §4.4)
    if (isRemovalConsumableDef(itemDef)) {
      state.run.economyState.removalBoughtCount = (state.run.economyState.removalBoughtCount || 0) + 1;
    }

    // Fire `onAcquire` once if bought item is a Relic (Doc 07 §4.1)
    if (itemDef.category === ITEM_CATEGORIES.RELIC) {
      fireRelicOnAcquireOnce(newItem, itemDef);
    }

    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, item: newItem, paidGold: offer.finalPrice };
  }

  function quickBuyShopOfferToStash(offerId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'shop_unavailable' };
    const shop = state.run.interwaveContext?.merchantShop;
    const rawOffer = shop?.offers?.find((o) => o.offerId === offerId);
    if (!rawOffer) return { ok: false, reason: 'offer_not_found' };
    const itemDef = resolveItemDef(rawOffer.defId, data);
    if (!itemDef) return { ok: false, reason: 'missing_item_def' };

    const spot = findFirstFreePlacement(
      state.run.inventoryState,
      'stash',
      itemDef,
      { preferredRotation: rawOffer.rotation },
      data,
    );
    if (!spot) {
      return { ok: false, reason: 'stash_full', reasonText: '固定格暂存区空间不足，未扣款' };
    }
    return buyShopOffer(offerId, 'stash', spot.gridX, spot.gridY, spot.rotation);
  }

  function sellItem(instanceId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'shop_unavailable' };

    const items = state.run.inventoryState.items;
    const idx = items.findIndex((it) => it.instanceId === instanceId);
    if (idx < 0) return { ok: false, reason: 'item_not_found' };

    const item = items[idx];
    if (item.location === 'socket') {
      return { ok: false, reason: 'cannot_sell_socketed_gem', reasonText: '已镶嵌宝石不可直接出售' };
    }

    // Strict paidPrice resale; NEVER decrements `removalBoughtCount`! (Doc 04 §4.4 & Doc 07 §4.1)
    const refundGold = computeResaleValue(item.paidPrice, state.run.stats.shopSellRatio);
    items.splice(idx, 1);
    state.run.economyState.currentGold += refundGold;

    if (state.run.economyState.currentGold > (state.run.runTelemetry.peaks.maxGoldHeld || 0)) {
      state.run.runTelemetry.peaks.maxGoldHeld = state.run.economyState.currentGold;
    }

    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, soldItem: item, refundGold };
  }

  function toggleShopLock(offerId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'shop_unavailable' };
    const offer = state.run.interwaveContext?.merchantShop?.offers?.find((o) => o.offerId === offerId);
    if (!offer) return { ok: false, reason: 'offer_not_found' };
    offer.locked = !offer.locked;
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, offerId, locked: offer.locked };
  }

  function rerollShop() {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'shop_unavailable' };
    const shop = state.run.interwaveContext?.merchantShop;
    if (!shop) return { ok: false, reason: 'no_merchant_shop' };

    const decorated = decorateMerchantShopOffers(shop, state.run, state.run.stats, data);
    const cost = decorated.nextRerollCost;

    if (cost > 0 && state.run.economyState.currentGold < cost) {
      return {
        ok: false,
        reason: 'insufficient_gold',
        reasonText: `刷新金币不足（差 ${cost - state.run.economyState.currentGold} 金）`,
      };
    }

    if ((shop.freeRerollsLeft || 0) > 0) {
      shop.freeRerollsLeft -= 1;
    } else {
      state.run.economyState.currentGold -= cost;
      shop.paidRerollsUsedThisWave = (shop.paidRerollsUsedThisWave || 0) + 1;
    }

    state.run.interwaveContext.merchantShop = generateMerchantShop(
      state.run,
      state.run.stats,
      data,
      shop,
      true,
    );

    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, paidGold: cost };
  }

  // --- Skill Books & Removal Consumables ---

  function buySkillBook(tier) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'books_unavailable' };
    const res = buySkillBookTier(state.run, tier, state.run.stats, pendingBookPick, data, layoutHistory);
    if (res.ok) {
      pendingBookPick = res.pendingPick;
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function pickSkillBookSkill(skillId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'books_unavailable' };
    const res = pickSkillBookCandidate(state.run, pendingBookPick, skillId, data, layoutHistory);
    if (res.ok) {
      pendingBookPick = res.nextPendingPick;
      if (res.completedAllRolls) {
        fireInterwavePassiveTrigger('onBookBought', {});
      }
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function previewRemovalConsumable(instanceId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'removal_unavailable' };
    return previewRemovalConsumableItem(state.run, instanceId, state.run.stats, data);
  }

  function useRemovalConsumable(instanceId, chosenSkillUid) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'removal_unavailable' };
    const res = useRemovalConsumableItem(state.run, instanceId, chosenSkillUid, state.run.stats, data, layoutHistory);
    if (res.ok) {
      fireInterwavePassiveTrigger('onSkillRemoved', {
        skillSchool: res.removedCandidateInfo?.school || null,
        removedTier: res.removedCandidateInfo?.tier || 1,
      });
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  // --- Slay-the-Spire Loot List & Mystic Events ---

  function pickFreeDraftSkill(entryId, skillId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'draft_unavailable' };

    const list = state.run.interwaveContext?.lootList || [];
    const idx = list.findIndex((e) => e.entryId === entryId && e.kind === 'free_skill_draft');
    if (idx < 0) return { ok: false, reason: 'draft_entry_not_found' };

    const entry = list[idx];
    if (!entry.candidateSkillIds.includes(skillId)) {
      return { ok: false, reason: 'invalid_draft_candidate' };
    }

    const added = enqueueNewSkill(state.run.skillQueueState, skillId, data);
    list.splice(idx, 1);
    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, addedSkill: added };
  }

  function skipFreeDraft(entryId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'draft_unavailable' };

    const list = state.run.interwaveContext?.lootList || [];
    const idx = list.findIndex((e) => e.entryId === entryId && e.kind === 'free_skill_draft');
    if (idx < 0) return { ok: false, reason: 'draft_entry_not_found' };

    const bountyGold = computeSkipDraftGoldReward(state.run.stats, state.run.runHeader.clearedWaves);
    list.splice(idx, 1);
    state.run.economyState.currentGold += bountyGold;
    state.run.economyState.draftSkippedCount = (state.run.economyState.draftSkippedCount || 0) + 1;
    if (state.run.economyState.currentGold > (state.run.runTelemetry.peaks.maxGoldHeld || 0)) {
      state.run.runTelemetry.peaks.maxGoldHeld = state.run.economyState.currentGold;
    }

    fireInterwavePassiveTrigger('onDraftSkipped', {});
    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, bountyGold, currentGold: state.run.economyState.currentGold };
  }

  function rerollFreeDraft(entryId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'draft_unavailable' };
    if ((state.run.characterState.draftRerollsLeft || 0) <= 0) {
      return { ok: false, reason: 'no_draft_rerolls_left', reasonText: '本局免费选卡重随次数已用完' };
    }

    const list = state.run.interwaveContext?.lootList || [];
    const entry = list.find((e) => e.entryId === entryId && e.kind === 'free_skill_draft');
    if (!entry) return { ok: false, reason: 'draft_entry_not_found' };

    const prevIds = [...(entry.candidateSkillIds || [])];
    const allEligible = (data?.skills || []).filter((s) => s && !s.isDerived && s.kind !== 'derived');
    const filtered = allEligible.filter((s) => !prevIds.includes(s.id));
    const pool = filtered.length >= 3 ? filtered : allEligible;
    const nextPicked = state.run.rng.draft.sampleWithoutReplacement(pool, 3).map((s) => s.id);

    state.run.characterState.draftRerollsLeft -= 1;
    entry.candidateSkillIds = nextPicked;
    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return {
      ok: true,
      candidateSkillIds: nextPicked,
      draftRerollsLeft: state.run.characterState.draftRerollsLeft,
    };
  }

  function openLootChest(entryId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const res = openPaidChestInLootList(
      state.run,
      entryId,
      state.run.stats,
      state.run.derived?.rules,
      data,
      layoutHistory,
    );
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function pickChestThreeOption(entryId, itemDefId) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    const list = state.run.interwaveContext?.lootList || [];
    const entry = list.find((e) => e.entryId === entryId && e.kind === 'chest_three_choice');
    if (!entry) return { ok: false, reason: 'chest_choice_not_found' };
    if (!Array.isArray(entry.candidateItemDefIds) || !entry.candidateItemDefIds.includes(itemDefId)) {
      return { ok: false, reason: 'invalid_chest_choice' };
    }

    entry.kind = 'opened_pending_item';
    entry.defId = itemDefId;
    delete entry.candidateItemDefIds;
    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, entry };
  }

  function placeLootItem(entryId, targetLoc, x, y, rot) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok) return gate;
    if (targetLoc !== 'backpack' && targetLoc !== 'stash') {
      return { ok: false, reason: 'invalid_target_location' };
    }

    const list = state.run.interwaveContext?.lootList || [];
    const idx = list.findIndex(
      (e) => e.entryId === entryId && (e.kind === 'opened_pending_item' || e.kind === 'free_pending_item'),
    );
    if (idx < 0) return { ok: false, reason: 'loot_item_not_found' };

    const entry = list[idx];
    const itemDef = resolveItemDef(entry.defId, data);
    if (!itemDef) return { ok: false, reason: 'missing_item_def' };

    const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    const gx = Math.round(Number(x));
    const gy = Math.round(Number(y));
    const nextRot = normalizeRotation(rot ?? 0);

    const check = validateGridPlacement(
      state.run.inventoryState,
      { location: targetLoc, gridX: gx, gridY: gy, rotation: nextRot, category: itemDef.category },
      itemDef,
      { allowSwap: false, basePermanentSlots: baseSlots },
      data,
    );
    if (!check.valid) {
      // Safe return to loot list without losing reward or double-charging! (Doc 13 §4 & Doc 14 §4.2)
      return { ok: false, reason: check.reason, reasonText: check.reasonText };
    }

    const ord = state.run.inventoryState.nextInstanceOrder++;
    const newItem = {
      instanceId: `inst_loot_${ord}`,
      defId: itemDef.id,
      category: itemDef.category,
      acquiredOrder: ord,
      paidPrice: Number(entry.paidPrice) || 0,
      craftLocked: false,
      location: targetLoc,
      gridX: gx,
      gridY: gy,
      rotation: nextRot,
    };
    if (itemDef.category === ITEM_CATEGORIES.GEM) {
      newItem.totalExp = Math.max(1, Math.floor(Number(entry.totalExp) || 1));
    }

    state.run.inventoryState.items.push(newItem);
    list.splice(idx, 1);

    if (itemDef.category === ITEM_CATEGORIES.RELIC) {
      fireRelicOnAcquireOnce(newItem, itemDef);
    }

    clearLayoutHistory(layoutHistory);
    refreshRunAndInterwaveViews(state.run);
    notify();
    return { ok: true, item: newItem };
  }

  function resolveMysticEvent(choicePayload) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'event_unavailable' };
    const res = resolveMysticEventChoice(state.run, choicePayload, state.run.stats, data, layoutHistory);
    if (res.ok) {
      refreshRunAndInterwaveViews(state.run);
      notify();
    }
    return res;
  }

  function toggleLootList(forceBool) {
    lootListHidden = typeof forceBool === 'boolean' ? forceBool : !lootListHidden;
    if (state.interwave) {
      state.interwave.lootListHidden = lootListHidden;
    }
    notify();
    return { ok: true, lootListHidden };
  }

  function checkStartNextWave(uiContext = {}) {
    if (!state.run) return { passedHardChecks: false, hardErrors: [{ code: 'no_run', message: '无活跃对局' }], warnings: [] };
    return validateStartNextWave(state.run, data, {
      ...uiContext,
      hasPendingBookPick: Boolean(pendingBookPick),
    });
  }

  function startNextWave({ ignoreUnclaimedLoot = false } = {}) {
    const gate = ensureInterwaveEditable();
    if (!gate.ok || gate.isFinalWaveLoot) return { ok: false, reason: 'not_in_interwave' };

    const check = checkStartNextWave();
    if (!check.passedHardChecks) {
      return {
        ok: false,
        reason: 'hard_validation_failed',
        hardErrors: check.hardErrors,
        warnings: check.warnings,
      };
    }

    if (check.requiresUnclaimedConfirm && !ignoreUnclaimedLoot) {
      return {
        ok: false,
        reason: 'unclaimed_loot_confirm_required',
        warnings: check.warnings,
      };
    }

    // Commit final interwave HP (`min(interwaveBaseHp, finalMaxHp)`) and discard unclaimed wave loot
    refreshRunAndInterwaveViews(state.run);
    state.run.characterState.interwaveBaseHp = Math.min(
      Math.max(1, Math.round(state.run.characterState.interwaveBaseHp)),
      state.run.stats.maxHp,
    );
    state.run.interwaveContext.lootList = [];
    clearLayoutHistory(layoutHistory);
    pendingBookPick = null;
    lootListHidden = false;
    interwaveSlotAnchorOrder = null;

    state.interwave = null;
    state.combat = createCombatState(state.run, data, {
      speed: state.settings.gameplay?.defaultSpeed || 1,
      autoMove: state.settings.gameplay?.defaultAutoMove !== false,
    });
    state.screen = GAME_SCREENS.COMBAT;
    state.modalStack = [];
    notify();

    return { ok: true, wave: state.combat.wave };
  }

  function finishFinalWaveLoot() {
    if (!state.settlement) {
      return { ok: false, reason: 'not_in_settlement' };
    }
    if (state.run) {
      refreshRunAndInterwaveViews(state.run);
      // Update final battle report snapshot & codex with any items/relics claimed in final-wave loot!
      const updatedReport = buildRunBattleReportSummary(
        state.run,
        {
          outcome: state.settlement.outcome,
          astralDustEarned: state.settlement.astralDustEarned,
          dustBreakdown: state.settlement.dustBreakdown,
        },
        state.settlement.lethalSource,
        isoNow(),
        data,
      );
      state.settlement.finalSnapshot = updatedReport;
      state.settlement.shareSummaryText = updatedReport.shareSummaryText;
      if (state.runHistory.entries[0]?.runId === state.settlement.runId) {
        state.runHistory.entries[0] = updatedReport;
        enqueueSave(() => saveManager.saveRunHistory(state.runHistory));
      }
    }

    state.settlement.hasPendingFinalLoot = false;
    state.settlement.finalWaveLootList = [];
    state.interwave = null;
    state.screen = GAME_SCREENS.SETTLEMENT;
    notify();
    return { ok: true, settlement: state.settlement };
  }

  // --- Settlement Actions ---

  function restartSameLineup() {
    if (state.settlement?.finalSnapshot) {
      const snap = state.settlement.finalSnapshot;
      if (isHeroUnlocked(snap.primaryHeroId)) {
        state.lobby.primaryHeroId = snap.primaryHeroId;
      }
      const maxLinks = getUnlockedSoulLinkSlotCount();
      state.lobby.soulLinkHeroIds = [
        maxLinks >= 1 && isHeroUnlocked(snap.soulLinkHeroIds?.[0]) ? snap.soulLinkHeroIds[0] : null,
        maxLinks >= 2 && isHeroUnlocked(snap.soulLinkHeroIds?.[1]) ? snap.soulLinkHeroIds[1] : null,
      ];
      state.lobby.difficultyId = clamp(snap.difficultyId || 1, 1, getMaxUnlockedDifficulty());
      state.lobby.modeId = snap.modeId || state.lobby.modeId;
      state.lobby.customSeedText = '';
    }
    return startNewRun({ forceReplaceOld: true });
  }

  function returnToLobbyFromSettlement() {
    if (state.settlement?.finalSnapshot) {
      const snap = state.settlement.finalSnapshot;
      if (isHeroUnlocked(snap.primaryHeroId)) {
        state.lobby.primaryHeroId = snap.primaryHeroId;
      }
      const maxLinks = getUnlockedSoulLinkSlotCount();
      state.lobby.soulLinkHeroIds = [
        maxLinks >= 1 && isHeroUnlocked(snap.soulLinkHeroIds?.[0]) ? snap.soulLinkHeroIds[0] : null,
        maxLinks >= 2 && isHeroUnlocked(snap.soulLinkHeroIds?.[1]) ? snap.soulLinkHeroIds[1] : null,
      ];
      state.lobby.difficultyId = clamp(snap.difficultyId || 1, 1, getMaxUnlockedDifficulty());
      state.lobby.modeId = snap.modeId || state.lobby.modeId;
    }
    state.run = null;
    state.combat = null;
    state.interwave = null;
    state.settlement = null;
    getLobbyPreview();
    state.screen = GAME_SCREENS.LOBBY;
    state.modalStack = [];
    notify();
    return { ok: true };
  }

  function returnToMainMenuFromSettlement() {
    state.run = null;
    state.combat = null;
    state.interwave = null;
    state.settlement = null;
    state.screen = GAME_SCREENS.MAIN_MENU;
    state.modalStack = [];
    notify();
    return { ok: true };
  }

  // --- Interwave Passive Helper (for onAcquire / onSkillRemoved / onDraftSkipped / onBookBought) ---

  function fireRelicOnAcquireOnce(itemInstance, itemDef) {
    if (!state.run || !itemInstance || !itemDef) return;
    const sourceKey = `relic:${itemInstance.instanceId}`;
    const pStates = state.run.combatCarryoverState.passiveStates;
    if (pStates.some((p) => p.sourceKey === sourceKey && p.acquireFired)) return;
    pStates.push({
      sourceKey,
      acquiredOrder: itemInstance.acquiredOrder || 0,
      acquireFired: true,
      triggers: {},
      waveCounts: {},
    });
    const spec = extractPassiveSpec(itemDef);
    for (const trig of spec.triggers || []) {
      if (trig.event !== 'onAcquire') continue;
      for (const eff of trig.effects || []) {
        if (eff.type === 'grantGold') {
          state.run.economyState.currentGold += Math.max(0, Math.floor(Number(eff.amount) || 0));
        } else if (eff.type === 'growStat') {
          const k = `${sourceKey}::${trig.id}::${eff.stat}`;
          const cur = Number(state.run.characterState.growthLedger[k]) || 0;
          state.run.characterState.growthLedger[k] = Math.min(eff.cap, cur + eff.delta);
        }
      }
    }
    if (itemDef.temporarySlots && itemDef.temporarySlots.trigger === 'onAcquire') {
      createTemporarySlots(state.run.skillQueueState, itemDef.temporarySlots, data);
    }
  }

  function fireInterwavePassiveTrigger(eventName, payload = {}) {
    if (!state.run) return;
    const heroIds = [state.run.lineup.primaryHeroId, ...(state.run.lineup.soulLinkHeroIds || [])].filter(Boolean);
    const sources = [];
    heroIds.forEach((hId) => {
      const hDef = resolveHeroDef(hId, data);
      if (hDef) sources.push({ key: `talent:${hId}`, spec: extractPassiveSpec(hDef) });
    });
    for (const it of state.run.inventoryState.items) {
      if (it.location !== 'backpack' && it.location !== 'stash') continue;
      const d = resolveItemDef(it.defId, data);
      if ((it.category || d?.category) === ITEM_CATEGORIES.RELIC && d) {
        sources.push({ key: `relic:${it.instanceId}`, spec: extractPassiveSpec(d) });
      }
    }
    for (const src of sources) {
      for (const trig of src.spec.triggers || []) {
        if (trig.event !== eventName) continue;
        for (const eff of trig.effects || []) {
          if (eff.type === 'grantGold') {
            state.run.economyState.currentGold += Math.max(0, Math.floor(Number(eff.amount) || 0));
          } else if (eff.type === 'growStat') {
            const k = `${src.key}::${trig.id}::${eff.stat}`;
            const cur = Number(state.run.characterState.growthLedger[k]) || 0;
            const mult =
              trig.scaleByRemovedTier && payload.removedTier ? Math.max(1, Number(payload.removedTier)) : 1;
            state.run.characterState.growthLedger[k] = Math.min(eff.cap, cur + eff.delta * mult);
          }
        }
      }
    }
  }

  function previewPlacement(instanceIdOrDefId, targetLoc, x, y, rot, opts = {}) {
    if (!state.run) return { valid: false, reason: 'no_active_run' };
    const inv = state.run.inventoryState;
    const owned = inv.items.find((it) => it.instanceId === instanceIdOrDefId);
    const itemDef = owned ? resolveItemDef(owned.defId, data) : resolveItemDef(instanceIdOrDefId, data);
    if (!itemDef) return { valid: false, reason: 'missing_item_def' };

    const primaryHero = resolveHeroDef(state.run.lineup.primaryHeroId, data);
    const baseSlots = Math.max(1, Number(primaryHero?.baseSlots) || 1);
    return validateGridPlacement(
      inv,
      {
        instanceId: owned?.instanceId,
        location: targetLoc,
        gridX: Math.round(Number(x)),
        gridY: Math.round(Number(y)),
        rotation: normalizeRotation(rot),
        category: itemDef.category,
      },
      itemDef,
      {
        allowSwap: Boolean(owned && opts.allowSwap !== false),
        basePermanentSlots: baseSlots,
      },
      data,
    );
  }

  function consumeSoundEvents() {
    if (!state.combat || !Array.isArray(state.combat.soundEvents)) return [];
    const out = [...state.combat.soundEvents];
    state.combat.soundEvents.length = 0;
    return out;
  }

  async function flushPendingSaves() {
    await pendingSaveChain;
  }

  return {
    init,
    getState,
    subscribe,

    // Navigation & Modals
    goToScreen,
    openModal,
    closeTopModal,
    dismissToast,
    dismissStartupAlert,

    // Meta Actions
    upgradeAstrolabe,
    downgradeAstrolabe,
    resetAstrolabe,
    toggleAstrolabeDisabled,
    unlockHeroWithDust,
    redeemCosmetic,
    equipCosmetic,
    updateSettings,
    exportSaveJson,
    importSaveJson,
    resetFullCareer,
    setDebugUnlockAll,

    // Lobby & Resume Actions
    setLobbyHero,
    setLobbySoulLink,
    setLobbyDifficulty,
    setLobbyMode,
    setLobbyCustomSeed,
    getLobbyPreview,
    startNewRun,
    continueSavedRun,

    // Combat Actions
    stepFrame,
    togglePause,
    setSpeed,
    toggleAutoMove,
    abandonRun,
    leaveToMainMenu,

    // Interwave Workbench Actions
    unlockBackpackCell,
    moveItem,
    swapItems,
    quickStashItem,
    toggleCraftLock,
    undoLayout,
    redoLayout,
    socketGem,
    fuseGems,
    buyShopOffer,
    quickBuyShopOfferToStash,
    sellItem,
    toggleShopLock,
    rerollShop,
    buySkillBook,
    pickSkillBookSkill,
    useRemovalConsumable,
    previewRemovalConsumable,
    pickFreeDraftSkill,
    skipFreeDraft,
    rerollFreeDraft,
    openLootChest,
    pickChestThreeOption,
    placeLootItem,
    resolveMysticEvent,
    checkStartNextWave,
    startNextWave,
    finishFinalWaveLoot,

    // Settlement Actions
    restartSameLineup,
    returnToLobbyFromSettlement,
    returnToMainMenuFromSettlement,

    // Extra UI / Audio / Test Utilities
    toggleLootList,
    previewPlacement,
    consumeSoundEvents,
    flushPendingSaves,
  };
}

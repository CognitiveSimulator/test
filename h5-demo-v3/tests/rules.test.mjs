/**
 * H5 Demo v3 — Headless Core Mechanics & Rules Verification Suite (Node ESM)
 * Asserts ALL V2 core mechanics against live DATA_REGISTRY + createGameController.
 * Usage: node h5-demo-v3/tests/rules.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_REGISTRY } from '../src/data/index.js';
import { createGameController } from '../src/engine/index.js';
import { createMemoryStorage } from '../src/engine/save.js';
import { SKILL_VFX_MAP, spawnSkillVfx } from '../src/render/skill_vfx.js';
import {
  BASE_PLAYER_STATS,
  CARD_TYPES,
  DIFFICULTY_PRESETS,
  ITEM_RARITIES,
  INTERACTABLE_KINDS,
  PORTAL_STATES,
  PORTAL_POS,
  GOLD_TO_XP_RATE,
  MIN_DECK_SIZE_FOR_REMOVE,
  CAMPFIRE_REST_RATIO,
  BASE_HAND_SLOTS,
  MAX_HAND_SLOTS,
  AUTO_CAST_TARGET_RANGE,
  MIN_ACTIVE_CYCLE_CARDS,
  EMERGENCY_RECOVER_FLOOR,
  KILL_GROWTH_WEIGHTS,
  SYNERGY_TAGS,
  isPureOffensiveCard,
  computeDifficultyCoeff,
  computeEnemyCap,
  computeSpawnParams,
  computeInteractablePrice,
  computeLevelBonuses,
  computeHyperbolicStack,
  resolveCardSpec,
} from '../src/core/contracts.js';

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ name, error: err.message });
    console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
  }
}

function makeCtl(seedStorage = {}) {
  const storage = createMemoryStorage(seedStorage);
  let clock = 1700000000000;
  const ctl = createGameController({
    data: DATA_REGISTRY,
    storage,
    nowFn: () => {
      clock += 16;
      return clock;
    },
  });
  ctl.init();
  return { ctl, storage };
}

function advanceToStage(ctl, targetStage) {
  while (ctl.getState().run.stage < targetStage) {
    const st = ctl.getState();
    if (st.screen === 'combat') {
      ctl.debug.openPortal();
      // If boss stage summon_ready, summon & kill boss
      if (ctl.getState().combat.portal.state === PORTAL_STATES.SUMMON_READY) {
        ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
        ctl.stepFrame(1 / 60, { interactPressed: true });
        ctl.debug.killAll();
        ctl.stepFrame(1 / 60, {});
      }
      ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
      ctl.stepFrame(1 / 60, { interactPressed: true });
    }
    if (ctl.getState().screen === 'loot') {
      const iw = ctl.getState().interwave;
      for (const entry of iw.lootList) {
        if (!entry.done && entry.kind === 'card_draft') ctl.skipLootCard(entry.id);
        if (!entry.done && entry.kind === 'red_item') ctl.pickLootRedItem(entry.id, entry.options[0]);
      }
      ctl.proceedToCampfire();
    }
    if (ctl.getState().screen === 'campfire') {
      ctl.startNextStage();
    }
  }
}

console.log('=== H5 Demo v3 Rules Verification Suite ===\n');

// =========================================================================
// 1. DATA REGISTRY & DUAL SOUL-LINK LOBBY PREVIEW
// =========================================================================
console.log('[1] Data Registry & Dual Soul-Link Preview');

test('All 59 cards valid with required fields, SYNERGY_TAGS, valid upgrades, and zero "点火" text', () => {
  const { cards, cardMap } = DATA_REGISTRY;
  assert.equal(cards.length, 59, `Expected 59 cards, got ${cards.length}`);
  const validTypes = new Set(Object.values(CARD_TYPES));
  const validTags = new Set(Object.values(SYNERGY_TAGS));
  const seen = new Set();
  for (const c of cards) {
    assert.ok(c.id && !seen.has(c.id), `Duplicate or missing card id: ${c.id}`);
    seen.add(c.id);
    assert.equal(cardMap[c.id], c);
    assert.ok(c.name && c.description, `Missing name/desc on ${c.id}`);
    assert.ok(validTypes.has(c.cardType), `Invalid cardType ${c.cardType} on ${c.id}`);
    assert.equal(typeof c.energyCost, 'number');
    assert.ok(Array.isArray(c.effects), `effects must be array on ${c.id}`);
    assert.ok(Array.isArray(c.tags), `tags must be array on ${c.id}`);
    for (const tg of c.tags) assert.ok(validTags.has(tg), `Invalid tag ${tg} on ${c.id}`);
    const dump = JSON.stringify(c);
    assert.ok(!dump.includes('点火'), `Found forbidden "点火" in card ${c.id}`);
    if (c.upgrade) {
      const up = resolveCardSpec(c, true);
      assert.ok(up.isUpgraded);
      assert.ok(up.name.endsWith('+'), `Upgraded name should end with + on ${c.id}`);
    }
  }
  const statusCards = cards.filter((c) => c.cardType === CARD_TYPES.STATUS);
  const derivedCards = cards.filter((c) => c.derived);
  const powerCards = cards.filter((c) => c.cardType === CARD_TYPES.POWER);
  const skgCards = cards.filter((c) => c.skillKillGrowth);
  assert.equal(statusCards.length, 2, 'Expected 2 status cards');
  assert.equal(derivedCards.length, 2, 'Expected 2 derived cards');
  assert.ok(powerCards.length >= 6, 'Expected at least 6 power cards');
  assert.equal(skgCards.length, 5, `Expected exact 5 skillKillGrowth cards, got ${skgCards.length}`);
});

test('All 28 RoR items valid (14 white, 9 green, 5 red), 0 item killGrowth, and zero "点火" text', () => {
  const { items, itemMap } = DATA_REGISTRY;
  assert.equal(items.length, 28, `Expected 28 items, got ${items.length}`);
  const counts = { white: 0, green: 0, red: 0 };
  const validRarities = new Set(Object.values(ITEM_RARITIES));
  const seen = new Set();
  for (const it of items) {
    assert.ok(it.id && !seen.has(it.id), `Duplicate or missing item id: ${it.id}`);
    seen.add(it.id);
    assert.equal(itemMap[it.id], it);
    assert.ok(validRarities.has(it.rarity), `Invalid rarity ${it.rarity} on ${it.id}`);
    assert.equal(it.killGrowth, undefined, `V2.3 RoR item ${it.id} must NOT have killGrowth`);
    counts[it.rarity] += 1;
    assert.ok(it.name && it.summary && it.stackDesc, `Missing text on ${it.id}`);
    assert.ok((it.modifiers && it.modifiers.length) || (it.triggers && it.triggers.length), `Item ${it.id} has neither modifiers nor triggers`);
    assert.ok(!JSON.stringify(it).includes('点火'), `Found forbidden "点火" in item ${it.id}`);
  }
  assert.deepEqual(counts, { white: 14, green: 9, red: 5 });
});

test('3 heroes each have valid weapon, talent, and revamped V2.2 7-card instant-combo starter deck', () => {
  const { heroes, weaponMap, cardMap, heroMap } = DATA_REGISTRY;
  assert.equal(heroes.length, 3, `Expected 3 starter heroes, got ${heroes.length}`);
  for (const h of heroes) {
    assert.ok(weaponMap[h.weaponId], `Hero ${h.id} references unknown weapon ${h.weaponId}`);
    assert.ok(h.talent && h.talent.name && h.talent.summary, `Hero ${h.id} missing talent`);
    assert.equal(h.starterDeck.length, 7, `Hero ${h.id} must have 7-card starter deck`);
    for (const cid of h.starterDeck) {
      assert.ok(cardMap[cid], `Hero ${h.id} starterDeck references unknown card ${cid}`);
    }
    assert.ok(!JSON.stringify(h).includes('点火'), `Found forbidden "点火" in hero ${h.id}`);
  }
  assert.deepEqual(heroMap.hero_astra.starterDeck, ['card_strike', 'card_strike', 'card_defend', 'card_defend', 'card_shield_slam', 'card_purify_flame', 'card_ember_fuel']);
  assert.deepEqual(heroMap.hero_vick.starterDeck, ['card_strike', 'card_strike', 'card_defend', 'card_defend', 'card_blade_flurry', 'card_tactical_discard', 'card_shadow_instinct']);
  assert.deepEqual(heroMap.hero_baal.starterDeck, ['card_strike', 'card_strike', 'card_defend', 'card_defend', 'card_grey_hunters', 'card_jade_turret', 'card_swarm_salvo']);
});

test('Dual Soul-Link lobby stat preview aggregates main hero + up to 2 soul links', () => {
  const { ctl } = makeCtl();
  assert.equal(ctl.setLobbyHero('hero_astra'), true);
  const base = ctl.getLobbyPreview();
  assert.equal(base.hero.id, 'hero_astra');
  assert.equal(base.starterDeck.length, 7);
  assert.equal(base.soulLinks.length, 0);

  // Cannot link self
  assert.equal(ctl.toggleLobbySoulLink('hero_astra'), false);

  // Link Vick (+12% critRatePct, +15% weaponHastePct, -10 maxHp)
  assert.equal(ctl.toggleLobbySoulLink('hero_vick'), true);
  const withVick = ctl.getLobbyPreview();
  assert.equal(withVick.soulLinks.length, 1);
  assert.ok(Math.abs(withVick.stats.critRatePct - (base.stats.critRatePct + 0.12)) < 1e-6);
  assert.ok(Math.abs(withVick.stats.weaponHastePct - (base.stats.weaponHastePct + 0.15)) < 1e-6);
  assert.equal(withVick.stats.maxHp, base.stats.maxHp - 10);

  // Link Baal (+25% summonDmgPct, +20% summonDurationPct, -6% weaponHastePct)
  assert.equal(ctl.toggleLobbySoulLink('hero_baal'), true);
  const withBoth = ctl.getLobbyPreview();
  assert.equal(withBoth.soulLinks.length, 2);
  assert.ok(Math.abs(withBoth.stats.summonDmgPct - (withVick.stats.summonDmgPct + 0.25)) < 1e-6);
  assert.ok(withBoth.triggers.length >= 3, 'Expected triggers from main hero + both soul links');

  // Toggle Vick off removes it cleanly
  assert.equal(ctl.toggleLobbySoulLink('hero_vick'), true);
  assert.equal(ctl.getLobbyPreview().soulLinks.length, 1);
});

// =========================================================================
// 2. TRUE 4-PILE CYCLE & AUTO-CAST & ON-SHUFFLE
// =========================================================================
console.log('\n[2] True 4-Pile Deck Engine (Draw -> Hand -> Discard / Exhaust / Powers -> Shuffle)');

test('Draw -> Hand charging -> immediate auto-cast -> Discard -> Shuffle triggers onShuffle', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 101 });
  // Grant Cycle Hourglass (onShuffle: chargeAll +3) to verify onShuffle triggers
  ctl.debug.grantItem('item_cycle_hourglass', 1);

  const ds0 = ctl.getState().combat.deckState;
  assert.equal(ds0.handSlots.filter(Boolean).length, BASE_HAND_SLOTS);
  assert.equal(ds0.drawPile.length, 7 - BASE_HAND_SLOTS);
  assert.equal(ds0.discardPile.length, 0);
  assert.equal(ds0.exhaustPile.length, 0);
  assert.equal(ds0.shuffleCount, 0);

  // Step combat frames until cards charge, cast, refill, and trigger at least 1 shuffle
  let sawCharge = false;
  let sawCast = false;
  let sawShuffle = false;
  let postShuffleEnergy = 0;

  for (let i = 0; i < 60 * 35; i += 1) {
    // Keep player topped up so combat doesn't end early
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    const ds = ctl.getState().combat.deckState;
    if (ds.handSlots.some((s) => s && s.energy > 0)) sawCharge = true;
    if (ds.castCount > 0 && ds.discardPile.length > 0) sawCast = true;
    if (ds.shuffleCount >= 1 && !sawShuffle) {
      sawShuffle = true;
      postShuffleEnergy = ds.handSlots.reduce((sum, s) => sum + (s ? s.energy : 0), 0);
      break;
    }
  }

  assert.ok(sawCharge, 'Hand slots should charge over time / weapon hits');
  assert.ok(sawCast, 'Charged cards should auto-cast to discardPile');
  assert.ok(sawShuffle, 'Exhausting drawPile should shuffle discardPile back into drawPile');
  assert.ok(postShuffleEnergy >= 35, `onShuffle trigger (item_cycle_hourglass +35) should charge hand slots, got total energy ${postShuffleEnergy}`);
  assert.ok(ctl.getState().run.report.shuffles >= 1);
  assert.ok(ctl.getState().run.report.cardsCast >= 4);
});

test('Exhaust cards & Status cards move to exhaustPile on cast and fire onExhaust', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 202 });
  // Replace deck with 1 rare exhaust card + 1 status card + 2 normal defend cards (keeps active >= EMERGENCY_RECOVER_FLOOR=2)
  const run = ctl.getState().run;
  run.deck = [
    { uid: 't1', cardId: 'card_celestial_verdict', upgraded: false },
    { uid: 't2', cardId: 'card_status_burn', upgraded: false },
    { uid: 't3', cardId: 'card_defend', upgraded: false },
    { uid: 't4', cardId: 'card_defend', upgraded: false },
  ];
  // Re-init stage 1 combat with this deck
  const W = ctl.debug.world();
  const prevShield = run.shield;
  // Restart stage via continue-like reseed: start fresh combat on stage 1
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  // Make sure an enemy is nearby so card_celestial_verdict has a target
  ctl.debug.spawnEnemy('melee_grunt', { x: PORTAL_POS.x + 80, y: PORTAL_POS.y + 230 });

  for (let i = 0; i < 60 * 25; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    const ds = ctl.getState().combat.deckState;
    if (ds.handSlots.some((s) => s && s.readyState === 'manual_ready')) {
      ctl.triggerManualCard();
    }
    if (ds.exhaustPile.length >= 2) break;
  }

  const ds = ctl.getState().combat.deckState;
  const exhaustedIds = ds.exhaustPile.map((c) => c.cardId).sort();
  assert.deepEqual(exhaustedIds, ['card_celestial_verdict', 'card_status_burn']);
  assert.ok(ctl.getState().run.report.exhausts >= 2, 'exhausts report should increment');
  // Hero Astra talent gives +6 shield on exhaust (modified by shieldGainPct)
  assert.ok(ctl.getState().run.shield > prevShield, 'onExhaust trigger should have granted shield');
  void W;
});

test('Power cards move to activePowers (removed from piles for stage) and update stats/rules', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 303 });
  const run = ctl.getState().run;
  // card_corrupted_pact applies rule { skillCostPct: -0.35, skillsExhaust: true } and onSkillCast shield
  // card_dauntless_wall applies onExhaust shield +8
  run.deck = [
    { uid: 'p1', cardId: 'card_corrupted_pact', upgraded: false },
    { uid: 'p2', cardId: 'card_dauntless_wall', upgraded: true }, // innate: true!
    { uid: 'p3', cardId: 'card_strike', upgraded: false },
  ];
  // Move to Stage 2 so initDeckForStage runs with this deck
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  const dsStart = ctl.getState().combat.deckState;
  // Upgraded card_dauntless_wall has innate: true, must be in opening hand
  assert.ok(
    dsStart.handSlots.some((s) => s && s.cardId === 'card_dauntless_wall'),
    'Innate upgraded Power card should start in opening hand',
  );

  for (let i = 0; i < 60 * 30; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    if (ctl.getState().combat.deckState.activePowers.length >= 2) break;
  }

  const ds = ctl.getState().combat.deckState;
  assert.equal(ds.activePowers.length, 2, 'Both power cards should be in activePowers');
  const allPileCards = [
    ...ds.drawPile,
    ...ds.discardPile,
    ...ds.exhaustPile,
    ...ds.handSlots.filter(Boolean),
  ];
  assert.ok(
    !allPileCards.some((c) => c.cardId === 'card_corrupted_pact' || c.cardId === 'card_dauntless_wall'),
    'Active powers must be removed from draw/hand/discard/exhaust piles for the stage',
  );
  const W = ctl.debug.world();
  assert.equal(W.rt.rules.skillsExhaust, true, 'Power rule skillsExhaust should be active');
  assert.ok(Math.abs(W.rt.rules.skillCostPct - (-0.35)) < 1e-6, 'Power rule skillCostPct should be active');
});

// =========================================================================
// 3. SINGLE-CARD UPGRADE (+) INCLUDING EXHAUST REMOVAL
// =========================================================================
console.log('\n[3] Single-Card Upgrade (+)');

test('Rare exhaust ultimates keep exhaust + manual on + and reduce recoverSec 26s -> 15s', () => {
  for (const ultId of ['card_celestial_verdict', 'card_finale_blades', 'card_tyrant_construct', 'card_astral_singularity']) {
    const def = DATA_REGISTRY.cardMap[ultId];
    const baseSpec = resolveCardSpec(def, false);
    const upSpec = resolveCardSpec(def, true);
    assert.equal(baseSpec.exhaust, true, `${ultId} base must exhaust`);
    assert.equal(upSpec.exhaust, true, `${ultId}+ must KEEP exhaust in V2.2`);
    assert.equal(baseSpec.manual, true, `${ultId} base must be manual`);
    assert.equal(upSpec.manual, true, `${ultId}+ must KEEP manual`);
    assert.equal(baseSpec.recoverSec, 26, `${ultId} base recoverSec must be 26`);
    assert.equal(upSpec.recoverSec, 15, `${ultId}+ recoverSec must be 15`);
  }

  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 404 });
  ctl.getState().run.deck = [
    { uid: 'u1', cardId: 'card_celestial_verdict', upgraded: true },
    { uid: 'u2', cardId: 'card_strike', upgraded: false },
    { uid: 'u3', cardId: 'card_defend', upgraded: false },
    { uid: 'u4', cardId: 'card_defend', upgraded: false },
  ];
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  ctl.debug.spawnEnemy('melee_grunt', { x: PORTAL_POS.x + 80, y: PORTAL_POS.y + 230 });
  for (let i = 0; i < 60 * 20; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    const ds = ctl.getState().combat.deckState;
    if (ds.handSlots.some((s) => s && s.readyState === 'manual_ready')) {
      ctl.triggerManualCard();
    }
    if (ds.exhaustPile.some((c) => c.cardId === 'card_celestial_verdict')) break;
  }
  const ex = ctl.getState().combat.deckState.exhaustPile.find((c) => c.cardId === 'card_celestial_verdict');
  assert.ok(ex, 'Upgraded 天衡裁决+ should enter exhaustPile with 15s recover timer');
  assert.equal(ex.recoverTotal, 15);
  assert.ok(ex.recoverRemaining > 0 && ex.recoverRemaining <= 15);
});

// =========================================================================
// 4. RISK-OF-RAIN MAP INTERACTABLES & STACKING & TIME-SCALED PRICES
// =========================================================================
console.log('\n[4] Risk-of-Rain Interactables, Infinite Stacking & Price Scaling');

test('White & Green chests grant instant zero-pause drop and support infinite & hyperbolic & capped stacking', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 505 });
  // Advance to Stage 2 which has both White and Green chests
  advanceToStage(ctl, 2);
  ctl.debug.addGold(500);
  ctl.stepFrame(1 / 60, {});

  const st = ctl.getState();
  const whiteChest = st.combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.CHEST_WHITE);
  const greenChest = st.combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.CHEST_GREEN);
  assert.ok(whiteChest && greenChest, 'Stage 2 should spawn both White and Green chests');

  const itemsBefore = Object.values(st.run.items).reduce((a, b) => a + b, 0);
  const goldBefore = st.run.gold;
  ctl.debug.teleportPlayer(whiteChest.x, whiteChest.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(whiteChest.opened, true);
  assert.equal(ctl.getState().combat.paused, false, 'White chest must NOT pause combat');
  assert.equal(ctl.getState().combat.pendingPauseChoice, null);
  assert.equal(ctl.getState().run.gold, goldBefore - whiteChest.price);

  const goldBeforeGreen = ctl.getState().run.gold;
  ctl.debug.teleportPlayer(greenChest.x, greenChest.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(greenChest.opened, true);
  assert.equal(ctl.getState().combat.paused, false, 'Green chest must NOT pause combat');
  assert.equal(ctl.getState().run.gold, goldBeforeGreen - greenChest.price);

  const itemsAfter = Object.values(ctl.getState().run.items).reduce((a, b) => a + b, 0);
  assert.equal(itemsAfter, itemsBefore + 2, 'Opening 2 chests should grant 2 items');

  // Verify infinite linear stacking (item_whetstone base +2 attackPower per stack in V2.2)
  const atk0 = ctl.getState().run.stats.attackPower;
  ctl.debug.grantItem('item_whetstone', 7);
  assert.equal(ctl.getState().run.items.item_whetstone, 7);
  assert.equal(ctl.getState().run.stats.attackPower, atk0 + 14, 'Linear item should stack base modifier (+2 * 7 = +14)');

  // Verify hyperbolic math helper & capped item (item_focus_capacitor maxStacks=2 -> 5 hand slots)
  assert.ok(Math.abs(computeHyperbolicStack(0.25, 4) - 0.5) < 1e-6, 'Hyperbolic 0.25 * 4 / (1 + 1) = 0.5');
  ctl.debug.grantItem('item_focus_capacitor', 2);
  ctl.stepFrame(1 / 60, {});
  assert.equal(ctl.getState().combat.deckState.handSlots.length, MAX_HAND_SLOTS, '2 stacks of focus capacitor should expand hand to 5 slots');
});

test('Multishop Terminal pauses combat, grants chosen item, and resumes', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 606 });
  ctl.debug.addGold(300);
  ctl.stepFrame(1 / 60, {});

  const shop = ctl.getState().combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.MULTISHOP);
  assert.ok(shop, 'Stage 1 should have a Multishop Terminal');
  ctl.debug.teleportPlayer(shop.x, shop.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });

  const c = ctl.getState().combat;
  assert.equal(c.paused, true, 'Multishop must pause combat');
  assert.ok(c.pendingPauseChoice && c.pendingPauseChoice.kind === 'multishop');
  assert.equal(c.pendingPauseChoice.options.length, 3);

  const chosenId = c.pendingPauseChoice.options[1].itemId;
  const beforeCount = ctl.getState().run.items[chosenId] || 0;
  assert.equal(ctl.resolvePauseChoice(1), true);
  assert.equal(ctl.getState().combat.paused, false);
  assert.equal(ctl.getState().combat.pendingPauseChoice, null);
  assert.equal(ctl.getState().run.items[chosenId], beforeCount + 1);
});

test('Chance Shrine escalates cost per use and guarantees win on 3-fail pity', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 707 });
  ctl.debug.addGold(2000);
  ctl.stepFrame(1 / 60, {});

  const shrine = ctl.getState().combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.SHRINE_CHANCE);
  assert.ok(shrine, 'Stage 1 should have a Chance Shrine');
  const price0 = shrine.price;

  // Trigger 1st use
  ctl.debug.teleportPlayer(shrine.x, shrine.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(shrine.uses, 1);
  assert.ok(shrine.price > price0, `Chance Shrine price must escalate after use (${price0} -> ${shrine.price})`);

  // Force 3 consecutive fails to verify 3-fail pity guarantee
  shrine.opened = false;
  shrine.wins = 0;
  shrine.fails = 3;
  const itemsBeforePity = Object.values(ctl.getState().run.items).reduce((a, b) => a + b, 0);
  ctl.debug.teleportPlayer(shrine.x, shrine.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(shrine.wins, 1, '3-fail pity MUST guarantee a win');
  assert.equal(shrine.fails, 0, 'Pity win must reset fails counter');
  const itemsAfterPity = Object.values(ctl.getState().run.items).reduce((a, b) => a + b, 0);
  assert.equal(itemsAfterPity, itemsBeforePity + 1);
});

test('Card Shrine pauses combat, supports Skip -> Random White Item, and Pick -> Deck + Discard', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 808 });
  // Stage 3 has a Card Shrine
  advanceToStage(ctl, 3);
  ctl.debug.addGold(500);
  ctl.stepFrame(1 / 60, {});

  const cardShrine = ctl.getState().combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.SHRINE_CARD);
  assert.ok(cardShrine, 'Stage 3 should have a Card Shrine');

  // Test 1: Skip -> grants random White Item
  const whiteBefore = Object.entries(ctl.getState().run.items)
    .filter(([id]) => DATA_REGISTRY.itemMap[id]?.rarity === 'white')
    .reduce((s, [, n]) => s + n, 0);
  ctl.debug.teleportPlayer(cardShrine.x, cardShrine.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl.getState().combat.paused, true);
  assert.equal(ctl.getState().combat.pendingPauseChoice.kind, 'card_shrine');
  assert.equal(ctl.getState().combat.pendingPauseChoice.options.length, 3);
  assert.equal(ctl.resolvePauseChoice('skip'), true);
  assert.equal(ctl.getState().combat.paused, false);
  const whiteAfter = Object.entries(ctl.getState().run.items)
    .filter(([id]) => DATA_REGISTRY.itemMap[id]?.rarity === 'white')
    .reduce((s, [, n]) => s + n, 0);
  assert.equal(whiteAfter, whiteBefore + 1, 'Skipping Card Shrine must grant 1 random White item');

  // Test 2: Re-open same shrine (reset opened flag) and pick option 0 -> adds to deck & discardPile
  cardShrine.opened = false;
  const deckBefore = ctl.getState().run.deck.length;
  const discardBefore = ctl.getState().combat.deckState.discardPile.length;
  ctl.debug.teleportPlayer(cardShrine.x, cardShrine.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  const chosenCardId = ctl.getState().combat.pendingPauseChoice.options[0].cardId;
  assert.equal(ctl.resolvePauseChoice(0), true);
  assert.equal(ctl.getState().run.deck.length, deckBefore + 1);
  assert.equal(ctl.getState().run.deck.at(-1).cardId, chosenCardId);
  assert.ok(ctl.getState().combat.deckState.discardPile.length >= discardBefore + 1);
});

test('Time-scaled price growth scales interactable costs with difficultyCoeff = d + t/300', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', difficulty: 1, seed: 909 });
  const chest = ctl.getState().combat.interactables.find((i) => i.kind === INTERACTABLE_KINDS.CHEST_WHITE);
  const priceT0 = chest.price;
  assert.equal(priceT0, computeInteractablePrice(chest.baseCost, computeDifficultyCoeff(1, 0), 0));

  // Simulate 600s elapsed combat time (D rises from 1.0 to 3.0)
  ctl.getState().run.elapsedCombatSec = 600;
  ctl.stepFrame(1 / 60, {});
  const D = ctl.getState().combat.difficultyCoeff;
  assert.ok(D >= 3.0, `Expected difficultyCoeff >= 3.0 at t=600s, got ${D}`);
  const expectedPrice = computeInteractablePrice(chest.baseCost, D, 0);
  assert.equal(chest.price, expectedPrice);
  assert.ok(chest.price > priceT0, `Price should grow over time (${priceT0} -> ${chest.price})`);
});

// =========================================================================
// 5. CENTRAL TELEPORTER 4-STATE MACHINE & SAME-FRAME SURVIVAL LOCK
// =========================================================================
console.log('\n[5] Central Teleporter 4-State Machine & Same-Frame Survival Lock');

test('Normal Stage Teleporter: dormant -> killGoal -> portal_open -> [F] exits stage', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_baal', seed: 1010 });
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.DORMANT);

  // Reaching killGoal opens portal
  ctl.debug.openPortal();
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.PORTAL_OPEN);

  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl.getState().screen, 'loot');
});

test('Stage 5 Boss Teleporter: dormant -> summon_ready -> [F] boss_active -> kill boss -> portal_open -> Boss Red Loot', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 1111 });
  advanceToStage(ctl, 5);
  assert.equal(ctl.getState().run.stage, 5);
  assert.equal(ctl.getState().combat.bossId, 'boss_5');
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.DORMANT);

  // Reach killGoal -> SUMMON_READY (not portal_open!)
  ctl.debug.openPortal();
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.SUMMON_READY);

  // Press [F] at portal -> BOSS_ACTIVE & boss_5 spawns
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.BOSS_ACTIVE);
  assert.equal(ctl.getState().combat.bossSpawned, true);
  assert.ok(ctl.getState().combat.enemies.some((e) => e.isBoss && e.templateId === 'boss_5'));

  // Kill Boss -> PORTAL_OPEN
  ctl.debug.killAll();
  ctl.stepFrame(1 / 60, {});
  assert.equal(ctl.getState().combat.bossDead, true);
  assert.equal(ctl.getState().combat.portal.state, PORTAL_STATES.PORTAL_OPEN);

  // Press [F] at portal -> loot screen with Boss 3-choice Red Item!
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl.getState().screen, 'loot');
  const redEntry = ctl.getState().interwave.lootList.find((e) => e.kind === 'red_item');
  assert.ok(redEntry, 'Boss stage clear MUST include red_item loot entry');
  assert.equal(redEntry.options.length, 3);
  const chosenRed = redEntry.options[0];
  assert.equal(DATA_REGISTRY.itemMap[chosenRed].rarity, 'red');
  assert.equal(ctl.pickLootRedItem(redEntry.id, chosenRed), true);
  assert.equal(ctl.getState().run.items[chosenRed], 1);
});

test('Same-frame portal survival lock: lethal damage + valid [F] portal entry on same step survives with hp = 1', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 1212 });
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);

  // Put player at 1 HP, zero shield, zero invuln, and place an imminent lethal telegraph right on top of the player!
  const c = ctl.getState().combat;
  ctl.getState().run.hp = 1;
  ctl.getState().run.shield = 0;
  c.player.hp = 1;
  c.player.shield = 0;
  c.player.invulnSec = 0;
  c.telegraphs.push({
    id: 'lethal_tg',
    kind: 'circle',
    x: PORTAL_POS.x,
    y: PORTAL_POS.y,
    r: 120,
    t: 0.999,
    dur: 1.0,
    dmg: 9999,
    track: 'true',
    ownerId: null,
  });

  // Same frame: player presses [F] at open portal AND telegraph explodes for 9999 true damage!
  ctl.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl.getState().screen, 'loot', 'Same-frame portal entry MUST win over lethal damage');
  assert.ok(ctl.getState().run.hp >= 1, `Player MUST survive with hp >= 1, got ${ctl.getState().run.hp}`);
  assert.equal(ctl.getState().settlement, null, 'Must NOT trigger defeat settlement');
});

// =========================================================================
// 6. PORTAL EXIT: 100% GOLD -> IMPLICIT XP (1.5x) & AUTO LV UP!
// =========================================================================
console.log('\n[6] Portal Exit Gold -> Implicit XP & Automatic LV UP!');

test('Portal exit converts 100% leftover Gold -> XP (1.5x) and auto-levels (+10 maxHp, +2 atk, +2 spell)', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 1313 });
  const runBefore = ctl.getState().run;
  const maxHpLv1 = runBefore.maxHp;
  const atkLv1 = runBefore.stats.attackPower;
  const spLv1 = runBefore.stats.spellPower;

  // Give 100 Gold + 10 Gold coin on floor (should be vacuumed too)
  ctl.getState().run.gold = 100;
  ctl.getState().combat.coins.push({ id: 'coin_1', x: 100, y: 100, value: 10, age: 1, vx: 0, vy: 0, magnet: false });

  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });

  const st = ctl.getState();
  assert.equal(st.screen, 'loot');
  assert.equal(st.run.gold, 0, '100% leftover gold must be converted (gold resets to 0)');
  assert.equal(st.interwave.goldConverted, 110, '100 held + 10 vacuumed coin = 110 gold converted');
  assert.equal(st.interwave.xpGained, Math.round(110 * GOLD_TO_XP_RATE), 'XP gained must equal gold * 1.5');
  assert.ok(st.interwave.levelsGained >= 2, `165 XP should grant >= 2 levels, got ${st.interwave.levelsGained}`);

  const bonuses = computeLevelBonuses(st.run.level);
  assert.equal(st.run.maxHp, maxHpLv1 + bonuses.maxHp, '+10 maxHp per level');
  assert.equal(st.run.stats.attackPower, atkLv1 + bonuses.attackPower, '+2 attackPower per level');
  assert.equal(st.run.stats.spellPower, spLv1 + bonuses.spellPower, '+2 spellPower per level');
});

// =========================================================================
// 7. POST-STAGE LOOT, STARFIRE CAMPFIRE & STAGE 3 MYSTIC EVENT
// =========================================================================
console.log('\n[7] Post-Stage Loot, Starfire Campfire & Stage 3 Mystic Event');

test('Loot List card draft pick & skip -> random White Item', () => {
  // Pick branch
  const { ctl: c1 } = makeCtl();
  c1.startNewRun({ heroId: 'hero_astra', seed: 1414 });
  c1.debug.openPortal();
  c1.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  c1.stepFrame(1 / 60, { interactPressed: true });
  const e1 = c1.getState().interwave.lootList[0];
  assert.equal(e1.kind, 'card_draft');
  assert.equal(e1.options.length, 3);
  assert.equal(c1.pickLootCard(e1.id, e1.options[0]), true);
  assert.equal(c1.getState().run.deck.length, 8);

  // Skip branch
  const { ctl: c2 } = makeCtl();
  c2.startNewRun({ heroId: 'hero_astra', seed: 1414 });
  c2.debug.openPortal();
  c2.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  c2.stepFrame(1 / 60, { interactPressed: true });
  const e2 = c2.getState().interwave.lootList[0];
  assert.equal(c2.skipLootCard(e2.id), true);
  assert.equal(c2.getState().run.deck.length, 7, 'Skip must not add a card');
  assert.ok(e2.rewardItemId && DATA_REGISTRY.itemMap[e2.rewardItemId].rarity === 'white', 'Skip must grant random White item');
  assert.equal(c2.getState().run.items[e2.rewardItemId], 1);
});

test('Starfire Campfire: Upgrade (+), Remove blocked at <=3 cards, Rest 35%, Stage 3 Mystic Event', () => {
  // Campfire Upgrade + single-use lock
  const { ctl: cUp } = makeCtl();
  cUp.startNewRun({ heroId: 'hero_astra', seed: 1515 });
  cUp.debug.openPortal();
  cUp.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cUp.stepFrame(1 / 60, { interactPressed: true });
  cUp.proceedToCampfire();
  assert.equal(cUp.getState().screen, 'campfire');
  const uid = cUp.getState().run.deck[0].uid;
  assert.equal(cUp.campfireUpgradeCard(uid), true);
  assert.equal(cUp.getState().run.deck[0].upgraded, true);
  assert.equal(cUp.getState().interwave.campfireUsed, true);
  assert.equal(cUp.campfireRest(), false, 'Cannot use 2nd campfire action after Upgrade');

  // Campfire Remove blocked at <= 3 cards
  const { ctl: cRem } = makeCtl();
  cRem.startNewRun({ heroId: 'hero_astra', seed: 1516 });
  cRem.debug.openPortal();
  cRem.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cRem.stepFrame(1 / 60, { interactPressed: true });
  cRem.proceedToCampfire();
  // Trim deck down to exactly MIN_DECK_SIZE_FOR_REMOVE (3)
  cRem.getState().run.deck = cRem.getState().run.deck.slice(0, MIN_DECK_SIZE_FOR_REMOVE);
  assert.equal(cRem.canRemoveCard(), false);
  assert.equal(cRem.campfireRemoveCard(cRem.getState().run.deck[0].uid), false, 'Remove MUST be blocked when deck <= 3');
  assert.equal(cRem.getState().run.deck.length, MIN_DECK_SIZE_FOR_REMOVE);

  // Campfire Rest heals 35% of maxHp
  const { ctl: cRest } = makeCtl();
  cRest.startNewRun({ heroId: 'hero_astra', seed: 1517 });
  cRest.debug.openPortal();
  cRest.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cRest.stepFrame(1 / 60, { interactPressed: true });
  cRest.proceedToCampfire();
  const maxHp = cRest.getState().run.maxHp;
  cRest.getState().run.hp = 20;
  assert.equal(cRest.campfireRest(), true);
  assert.equal(cRest.getState().run.hp, 20 + Math.round(maxHp * CAMPFIRE_REST_RATIO));

  // Stage 3 Mystic Event
  const { ctl: cEv } = makeCtl();
  cEv.startNewRun({ heroId: 'hero_baal', seed: 1518 });
  advanceToStage(cEv, 3);
  cEv.debug.openPortal();
  cEv.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cEv.stepFrame(1 / 60, { interactPressed: true });
  cEv.proceedToCampfire();
  const ev = cEv.getState().interwave.mysticEvent;
  assert.ok(ev, 'Stage 3 interwave MUST spawn a Mystic Event');
  assert.equal(ev.resolved, false);
  const choice = ev.choices[0];
  const payload = choice.needsCard ? { cardUid: cEv.getState().run.deck[0].uid } : {};
  assert.equal(cEv.resolveMysticEvent(choice.id, payload), true);
  assert.equal(cEv.getState().interwave.mysticEvent.resolved, true);
});

// =========================================================================
// 8. DETERMINISTIC PRNG, SAVE/LOAD CHECKPOINT & DEFEAT TOMBSTONE
// =========================================================================
console.log('\n[8] Deterministic PRNG, Save/Load Checkpoint & Defeat Tombstone');

test('Deterministic PRNG produces bit-identical simulation with same seed & inputs', () => {
  function runTrace(seed) {
    const { ctl } = makeCtl();
    ctl.startNewRun({ heroId: 'hero_vick', soulLinkIds: ['hero_astra'], seed });
    for (let f = 0; f < 180; f += 1) {
      ctl.stepFrame(1 / 60, { moveX: f % 60 < 30 ? 1 : -1, moveY: f % 40 < 20 ? 1 : -1 });
    }
    const s = ctl.getState();
    return {
      interactables: s.combat.interactables.map((i) => ({ kind: i.kind, x: i.x, y: i.y, price: i.price })),
      player: { x: s.combat.player.x, y: s.combat.player.y, hp: s.run.hp, shield: s.run.shield },
      deck: {
        draw: s.combat.deckState.drawPile.map((c) => c.cardId),
        hand: s.combat.deckState.handSlots.map((c) => (c ? `${c.cardId}:${c.energy.toFixed(3)}` : null)),
        discard: s.combat.deckState.discardPile.map((c) => c.cardId),
      },
      enemies: s.combat.enemies.map((e) => ({ tpl: e.templateId, x: Math.round(e.x), y: Math.round(e.y), hp: Math.round(e.hp) })),
      report: s.run.report,
    };
  }
  const t1 = runTrace(987654321);
  const t2 = runTrace(987654321);
  assert.deepEqual(t1, t2, 'Identical seed and inputs MUST produce identical simulation traces');
});

test('Per-stage Save/Load checkpoint restores run & Defeat writes tombstone', () => {
  const sharedStorage = createMemoryStorage();
  const ctl1 = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000001000 });
  ctl1.init();
  ctl1.startNewRun({ heroId: 'hero_astra', soulLinkIds: ['hero_baal'], seed: 2026 });
  ctl1.debug.addGold(80);
  ctl1.debug.openPortal();
  ctl1.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl1.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(ctl1.getState().screen, 'loot');
  assert.equal(ctl1.getState().meta.hasCheckpoint, true);

  // Restore into brand-new controller sharing same storage
  const ctl2 = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000002000 });
  ctl2.init();
  assert.equal(ctl2.getState().meta.hasCheckpoint, true);
  assert.equal(ctl2.continueSavedRun(), true);
  assert.equal(ctl2.getState().screen, 'loot');
  assert.equal(ctl2.getState().run.heroId, 'hero_astra');
  assert.deepEqual(ctl2.getState().run.soulLinkIds, ['hero_baal']);
  assert.equal(ctl2.getState().interwave.stageCleared, 1);

  // Proceed to Stage 2 combat, then trigger defeat -> checkpoint must be tombstoned!
  ctl2.proceedToCampfire();
  ctl2.startNextStage();
  assert.equal(ctl2.getState().screen, 'combat');
  ctl2.getState().run.hp = 0;
  ctl2.getState().combat.player.hp = 0;
  ctl2.stepFrame(1 / 60, {});
  assert.equal(ctl2.getState().screen, 'settlement');
  assert.equal(ctl2.getState().settlement.victory, false);
  assert.equal(ctl2.getState().meta.hasCheckpoint, false, 'Defeat MUST tombstone checkpoint');
  assert.equal(ctl2.getState().meta.history.length, 1, 'Defeat MUST record run history');

  // Fresh controller cannot continue a tombstoned checkpoint
  const ctl3 = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000003000 });
  ctl3.init();
  assert.equal(ctl3.getState().meta.hasCheckpoint, false);
  assert.equal(ctl3.continueSavedRun(), false, 'Tombstoned checkpoint must not be resumable');
});

// =========================================================================
// 9. V2.1 FUSION RELEASE MODE (NO-TARGET HOLD & MANUAL 【蓄势】)
// =========================================================================
console.log('\n[9] V2.1 Fusion Release Mode (No-Target Hold & Manual 【蓄势】)');

test('Exact 9 cards have manual: true on both base & +, and all other 50 cards remain auto', () => {
  const expectedManual = new Set([
    'card_celestial_verdict',
    'card_finale_blades',
    'card_tyrant_construct',
    'card_astral_singularity',
    'card_purify_flame',
    'card_eternal_bastion',
    'card_molten_burst',
    'card_venom_catalyst',
    'card_limit_break',
  ]);
  const actualManual = [];
  for (const c of DATA_REGISTRY.cards) {
    const base = resolveCardSpec(c, false);
    const up = resolveCardSpec(c, true);
    if (expectedManual.has(c.id)) {
      actualManual.push(c.id);
      assert.equal(base.manual, true, `${c.id} base must have manual: true`);
      assert.equal(up.manual, true, `${c.id}+ upgrade must preserve manual: true`);
      assert.ok(base.description.includes('蓄势'), `${c.id} description must mention 蓄势`);
      assert.ok(up.description.includes('蓄势'), `${c.id}+ description must mention 蓄势`);
    } else {
      assert.equal(base.manual, false, `${c.id} must remain auto (manual: false)`);
      assert.equal(up.manual, false, `${c.id}+ must remain auto (manual: false)`);
    }
  }
  assert.equal(actualManual.length, 9, `Expected exact 9 manual cards, got ${actualManual.length}`);
  for (const autoId of ['card_shiv', 'card_crystal_shard', 'card_status_burn', 'card_status_rot']) {
    assert.equal(resolveCardSpec(DATA_REGISTRY.cardMap[autoId], false).manual, false);
  }
});

test('No-target hold: pure offensive card holds waiting_target outside 680px and casts on first step enemy enters range; defend casts immediately', () => {
  assert.equal(AUTO_CAST_TARGET_RANGE, 680);
  assert.equal(isPureOffensiveCard(resolveCardSpec(DATA_REGISTRY.cardMap['card_strike'], false)), true);
  assert.equal(isPureOffensiveCard(resolveCardSpec(DATA_REGISTRY.cardMap['card_defend'], false)), false);

  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 2101 });
  ctl.getState().run.deck = [
    { uid: 'nt1', cardId: 'card_strike', upgraded: false },
    { uid: 'nt2', cardId: 'card_defend', upgraded: false },
    { uid: 'nt3', cardId: 'card_strike', upgraded: false },
  ];
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  // Move player to corner (60, 60) and remove all enemies -> place 1 enemy far away at (1500, 960) (> 680px)
  ctl.debug.teleportPlayer(60, 60);
  const c = ctl.getState().combat;
  c.enemies = [];
  ctl.debug.spawnEnemy('melee_grunt', { x: 1500, y: 960 });

  // Charge hand past cost while keeping enemies outside 680px
  for (let i = 0; i < 60 * 10; i += 1) {
    for (const e of c.enemies) { e.x = 1500; e.y = 960; }
    ctl.stepFrame(1 / 60, {});
  }

  const ds = ctl.getState().combat.deckState;
  // Non-pure-offensive card_defend must have cast immediately (0 enemies in range)
  assert.ok(ctl.getState().run.shield > 0, 'card_defend must cast immediately even with 0 enemies in range');
  // Pure offensive card_strike must hold at energy === cost with readyState === 'waiting_target'
  const heldStrikes = ds.handSlots.filter((s) => s && s.cardId === 'card_strike' && s.readyState === 'waiting_target');
  assert.ok(heldStrikes.length >= 1, 'Pure offensive card_strike must hold in waiting_target when no enemy within 680px');
  for (const s of heldStrikes) {
    assert.equal(s.energy, s.cost, 'waiting_target card must clamp energy at cost');
  }

  // Move enemy into AUTO_CAST_TARGET_RANGE (e.g., 400px away) -> must auto-cast on the VERY FIRST step!
  const castsBefore = ctl.getState().run.report.cardsCast;
  c.enemies[0].x = 460;
  c.enemies[0].y = 60;
  ctl.stepFrame(1 / 60, {});
  assert.ok(ctl.getState().run.report.cardsCast > castsBefore, 'Held waiting_target card MUST auto-cast on the first step an enemy enters 680px');
});

test('Manual 【蓄势】 hold, monotonic readySince, oldest-first & explicit-slot trigger, manualCastPressed, pause block & autoCastManual persistence', () => {
  const sharedStorage = createMemoryStorage();
  const ctl = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000005000 });
  ctl.init();
  assert.equal(ctl.getState().settings.autoCastManual, false);

  ctl.startNewRun({ heroId: 'hero_astra', seed: 2102 });
  // Put 2 manual cards with different costs + 1 auto card so first becomes manual_ready before second
  ctl.getState().run.deck = [
    { uid: 'm1', cardId: 'card_purify_flame', upgraded: false }, // cost 11 (faster -> smaller readySince)
    { uid: 'm2', cardId: 'card_celestial_verdict', upgraded: false }, // cost 20 (slower -> larger readySince)
    { uid: 'm3', cardId: 'card_defend', upgraded: false }, // auto card -> cycles freely
  ];
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  // Place an enemy nearby so manual cards could deal damage when triggered
  ctl.debug.spawnEnemy('tank_golem', { x: PORTAL_POS.x + 110, y: PORTAL_POS.y + 230 });

  // Advance frames until both manual cards reach manual_ready while card_defend keeps cycling
  for (let i = 0; i < 60 * 20; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    const ds = ctl.getState().combat.deckState;
    const readyCount = ds.handSlots.filter((s) => s && s.readyState === 'manual_ready').length;
    if (readyCount === 2) break;
  }

  const ds = ctl.getState().combat.deckState;
  const readySlots = ds.handSlots
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s && s.readyState === 'manual_ready');
  assert.equal(readySlots.length, 2, 'Both manual cards must hold at readyState: manual_ready');
  for (const { s } of readySlots) {
    assert.equal(s.manual, true);
    assert.equal(s.energy, s.cost, 'manual_ready card must clamp energy at cost');
    assert.equal(typeof s.readySince, 'number');
  }
  const slotPurify = readySlots.find(({ s }) => s.cardId === 'card_purify_flame');
  const slotVerdict = readySlots.find(({ s }) => s.cardId === 'card_celestial_verdict');
  assert.ok(slotPurify && slotVerdict);
  assert.ok(slotPurify.s.readySince < slotVerdict.s.readySince, 'Earlier-ready manual card must have strictly smaller monotonic readySince');
  assert.ok(ctl.getState().run.report.cardsCast >= 1, 'Auto card_defend must have cycled while manual cards held');

  // Blocked while paused
  ctl.togglePause(true);
  assert.equal(ctl.triggerManualCard(), false, 'triggerManualCard must return false while paused');
  ctl.togglePause(false);

  // Explicit slotIndex trigger fires slotVerdict (newer one) while leaving slotPurify held
  assert.equal(ctl.triggerManualCard(slotVerdict.i), true);
  assert.ok(ctl.getState().combat.deckState.exhaustPile.some((c) => c.cardId === 'card_celestial_verdict'));
  assert.equal(ctl.getState().combat.deckState.handSlots[slotPurify.i]?.readyState, 'manual_ready', 'Other held manual card must remain ready');

  // Re-test oldest-first trigger via triggerManualCard() (no arg) & input.manualCastPressed
  // First trigger remaining slotPurify via stepFrame manualCastPressed
  const castsPreInput = ctl.getState().run.report.cardsCast;
  ctl.stepFrame(1 / 60, { manualCastPressed: true });
  assert.ok(ctl.getState().run.report.cardsCast > castsPreInput, 'input.manualCastPressed must fire held manual card');

  // Now put 4 manual cards + 1 extra card in deck (2 cards left in drawPile), charge until 3 are manual_ready, then test oldest-first no-arg triggerManualCard()
  ctl.getState().run.deck = [
    { uid: 'm4', cardId: 'card_purify_flame', upgraded: false }, // cost 11
    { uid: 'm5', cardId: 'card_eternal_bastion', upgraded: false }, // cost 16
    { uid: 'm6', cardId: 'card_molten_burst', upgraded: false }, // cost 15
    { uid: 'm7', cardId: 'card_celestial_verdict', upgraded: false }, // cost 20
    { uid: 'm8', cardId: 'card_finale_blades', upgraded: false }, // cost 18 (keeps drawPile >= 2 so exhaustOther refill doesn't immediately reshuffle)
  ];
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();
  ctl.debug.spawnEnemy('tank_golem', { x: PORTAL_POS.x + 110, y: PORTAL_POS.y + 230 });

  for (let i = 0; i < 60 * 25; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    if (ctl.getState().combat.deckState.handSlots.filter((s) => s && s.readyState === 'manual_ready').length === 3) break;
  }
  const oldestBefore = ctl.getState().combat.deckState.handSlots
    .filter((s) => s && s.readyState === 'manual_ready')
    .sort((a, b) => a.readySince - b.readySince)[0];
  assert.ok(oldestBefore, 'Expected at least 1 manual_ready card');
  assert.equal(ctl.triggerManualCard(), true);
  assert.equal(
    ctl.getState().run.recentCardEvents.at(-1)?.cardId,
    oldestBefore.cardId,
    'triggerManualCard() with no arg MUST fire the oldest readySince card',
  );
  assert.ok(
    ctl.getState().combat.deckState.discardPile.some((c) => c.cardId === oldestBefore.cardId)
      || ctl.getState().combat.deckState.exhaustPile.some((c) => c.cardId === oldestBefore.cardId),
    'Fired oldest manual card must move to discardPile or exhaustPile',
  );

  // toggleAutoCastManual(true) immediately releases remaining held manual cards AND persists across reload!
  const remainingBeforeToggle = ctl.getState().combat.deckState.handSlots.filter((s) => s && s.readyState === 'manual_ready').length;
  assert.ok(remainingBeforeToggle >= 1);
  assert.equal(ctl.toggleAutoCastManual(true), true);
  assert.equal(ctl.getState().settings.autoCastManual, true);
  assert.equal(
    ctl.getState().combat.deckState.handSlots.filter((s) => s && s.readyState === 'manual_ready').length,
    0,
    'toggleAutoCastManual(true) MUST immediately release held manual_ready cards',
  );

  const ctlReloaded = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000006000 });
  ctlReloaded.init();
  assert.equal(ctlReloaded.getState().settings.autoCastManual, true, 'settings.autoCastManual must persist via save.js');
});

// =========================================================================
// 10. V2.2 GRAND SYNERGY, BANISH & RECOVER & KILL-THRESHOLD INFINITE STACKING
// =========================================================================
console.log('\n[10] V2.2 Grand Synergy, Banish & Recover & Kill-Threshold Stacking');

test('Banish & Recover: derived/status stay permanent; real cards recover to discardPile, emit recover flight & fire onRecover (cdHastePct accelerates)', () => {
  for (const permId of ['card_shiv', 'card_crystal_shard', 'card_status_burn', 'card_status_rot']) {
    assert.equal(resolveCardSpec(DATA_REGISTRY.cardMap[permId], false).recoverSec, null, `${permId} must have recoverSec: null`);
  }

  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 2201 });
  // Deck with card_ember_reignite (Power: onRecover -> chargeAll +6 & aoeBurst), card_celestial_verdict+ (recoverSec 15), status burn, and filler
  ctl.getState().run.deck = [
    { uid: 'r1', cardId: 'card_ember_reignite', upgraded: true }, // innate power
    { uid: 'r2', cardId: 'card_celestial_verdict', upgraded: true }, // recoverSec 15
    { uid: 'r3', cardId: 'card_status_burn', upgraded: false }, // recoverSec null
    { uid: 'r4', cardId: 'card_defend', upgraded: false },
    { uid: 'r5', cardId: 'card_defend', upgraded: false },
    { uid: 'r6', cardId: 'card_defend', upgraded: false },
  ];
  // Grant cdHastePct via item_astral_clock (if present) or buff so recovery is accelerated
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  // Add +100% cdHastePct buff to verify cdHastePct accelerates recovery countdown
  ctl.debug.world().rt.buffs.push({
    id: 'test_haste',
    sourceId: 'test_haste',
    name: 'Test Haste',
    remaining: 30,
    duration: 30,
    modifiers: [{ stat: 'cdHastePct', op: 'flat', value: 1.0 }],
  });
  ctl.debug.world().rt.statsDirty = true;

  ctl.debug.spawnEnemy('tank_golem', { x: PORTAL_POS.x + 110, y: PORTAL_POS.y + 230 });

  let sawExhaustVerdict = false;
  let sawRecoverFlight = false;
  let recoverElapsedSec = 0;
  let exhaustAtSec = 0;
  for (let i = 0; i < 60 * 35; i += 1) {
    ctl.debug.setHp(ctl.getState().run.maxHp);
    ctl.stepFrame(1 / 60, {});
    const c = ctl.getState().combat;
    const ds = c.deckState;
    if (ds.handSlots.some((s) => s && s.readyState === 'manual_ready')) {
      ctl.triggerManualCard();
    }
    if (!sawExhaustVerdict && ds.exhaustPile.some((x) => x.cardId === 'card_celestial_verdict')) {
      sawExhaustVerdict = true;
      exhaustAtSec = c.time;
    }
    if (c.cardFlightEvents.some((f) => f.kind === 'recover' && f.cardId === 'card_celestial_verdict')) {
      sawRecoverFlight = true;
      recoverElapsedSec = c.time - exhaustAtSec;
      break;
    }
  }
  assert.ok(sawExhaustVerdict, 'card_celestial_verdict+ should exhaust first');
  assert.ok(sawRecoverFlight, 'card_celestial_verdict+ MUST recover with kind: recover flight');
  assert.ok(recoverElapsedSec < 11, `With +100% cdHastePct, 15s recoverSec should finish in ~7.5s, took ${recoverElapsedSec.toFixed(2)}s`);
  assert.ok(ctl.getState().combat.deckState.counters.recovers >= 1, 'deckState.counters.recovers should increment');
  assert.ok(
    ctl.getState().combat.synergyPulses.some((p) => p.label && p.label.includes('余烬重燃'))
      || ctl.getState().combat.synergyPulses.some((p) => p.kind === 'recover' || p.sourceId === 'card_ember_reignite'),
    'onRecover trigger / recover pulse should fire',
  );
  // Status burn must NEVER recover (remains permanent in exhaustPile if exhausted)
  const burnEx = ctl.getState().combat.deckState.exhaustPile.find((x) => x.cardId === 'card_status_burn');
  if (burnEx) {
    assert.equal(burnEx.recoverRemaining, null, 'Status card must have null recoverRemaining and never recover');
  }
});

test('EMERGENCY_RECOVER_FLOOR = 2 immediately recovers shortest timer to drawPile & Smart Fuel Priority guards MIN_ACTIVE_CYCLE_CARDS = 3', () => {
  assert.equal(MIN_ACTIVE_CYCLE_CARDS, 3);
  assert.equal(EMERGENCY_RECOVER_FLOOR, 2);

  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 2202 });
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  // Case A: Smart Fuel Priority for exhaustOther -> picks status > onExhausted (card_ember_fuel) > derived > starter, and refuses to drop real active below 3
  const ds = ctl.getState().combat.deckState;
  ds.drawPile = [];
  ds.discardPile = [];
  ds.exhaustPile = [];
  ds.handSlots = [
    { uid: 'sf1', cardId: 'card_purify_flame', upgraded: false, name: '净焰焚毁', cardType: 'skill', archetype: 'aegis', energy: 150, cost: 150, manual: true, readyState: 'manual_ready', readySince: 1 },
    { uid: 'sf2', cardId: 'card_ember_fuel', upgraded: false, name: '星火燃料', cardType: 'skill', archetype: 'aegis', energy: 10, cost: 100, manual: false, readyState: null, readySince: null },
    { uid: 'sf3', cardId: 'card_defend', upgraded: false, name: '星盾格挡', cardType: 'skill', archetype: 'basic', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
  ];
  // Add 1 extra real card in drawPile so total real active = 4 > MIN_ACTIVE_CYCLE_CARDS (3) -> exhaustOther picks card_ember_fuel (onExhausted) over card_defend!
  ds.drawPile.push({ uid: 'sf4', cardId: 'card_strike', upgraded: false });
  assert.equal(ctl.triggerManualCard(0), true);
  assert.ok(ds.exhaustPile.some((c) => c.cardId === 'card_ember_fuel'), 'Smart fuel priority MUST pick onExhausted (card_ember_fuel) over card_defend');
  // Verify card_ember_fuel onExhausted fired: derived 2 card_crystal_shard!
  const allShards = [...ds.handSlots.filter(Boolean), ...ds.drawPile, ...ds.discardPile, ...ds.exhaustPile].filter((c) => c.cardId === 'card_crystal_shard');
  assert.ok(allShards.length >= 2, `card_ember_fuel onExhausted MUST derive 2 card_crystal_shard, got ${allShards.length}`);

  // Case B: When real active cards === 3 (MIN_ACTIVE_CYCLE_CARDS), exhaustOther must NOT exhaust real cards!
  ds.drawPile = [];
  ds.discardPile = [];
  ds.exhaustPile = [];
  ds.handSlots = [
    { uid: 'g1', cardId: 'card_purify_flame', upgraded: false, name: '净焰焚毁', cardType: 'skill', archetype: 'aegis', energy: 150, cost: 150, manual: true, readyState: 'manual_ready', readySince: 10 },
    { uid: 'g2', cardId: 'card_defend', upgraded: false, name: '星盾格挡', cardType: 'skill', archetype: 'basic', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
    { uid: 'g3', cardId: 'card_strike', upgraded: false, name: '普通斩击', cardType: 'attack', archetype: 'basic', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
  ];
  assert.equal(ctl.triggerManualCard(0), true);
  assert.equal(ds.exhaustPile.length, 0, 'exhaustOther MUST NOT exhaust real cards when active cycle cards <= MIN_ACTIVE_CYCLE_CARDS (3)');

  // Case C: EMERGENCY_RECOVER_FLOOR = 2 -> drop active real cards to 1 with 2 recoverable cards in exhaustPile -> shortest timer recovers into drawPile!
  ds.drawPile = [];
  ds.discardPile = [];
  ds.handSlots = [
    { uid: 'e1', cardId: 'card_defend', upgraded: false, name: '星盾格挡', cardType: 'skill', archetype: 'basic', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
    null,
    null,
  ];
  ds.exhaustPile = [
    { uid: 'ex_long', cardId: 'card_strike', upgraded: false, recoverTotal: 45, recoverRemaining: 40 },
    { uid: 'ex_short', cardId: 'card_shield_slam', upgraded: false, recoverTotal: 18, recoverRemaining: 6 },
  ];
  ctl.stepFrame(1 / 60, {});
  const recoveredShort = [...ds.drawPile, ...ds.handSlots.filter(Boolean)].some((c) => c.uid === 'ex_short');
  assert.ok(recoveredShort, 'EMERGENCY_RECOVER_FLOOR must immediately recover shortest recoverRemaining card into active cycle');
  assert.ok(ds.exhaustPile.some((c) => c.uid === 'ex_long'), 'Longer timer card should stay in exhaustPile');
});

test('Bidirectional hooks (onDiscarded), multiplyStatus, commandSummons & scaleByCounter dynamic scaling', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 2203 });
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  const c = ctl.getState().combat;
  const ds = c.deckState;
  const dummy = ctl.debug.spawnEnemy('tank_golem', { x: c.player.x + 90, y: c.player.y });
  dummy.hp = 5000;
  dummy.maxHp = 5000;

  // 1) discardOther prioritizes card_shadow_instinct (onDiscarded) -> deals homing bleed dmg + chargeAll +5
  ds.drawPile = [
    { uid: 'x0', cardId: 'card_defend', upgraded: false },
    { uid: 'x1', cardId: 'card_defend', upgraded: false },
    { uid: 'x2', cardId: 'card_defend', upgraded: false },
  ];
  ds.discardPile = [];
  ds.handSlots = [
    { uid: 'd1', cardId: 'card_tactical_discard', upgraded: false, name: '战术弃置', cardType: 'skill', archetype: 'shiv', energy: 100, cost: 100, manual: false, readyState: null, readySince: null },
    { uid: 'd2', cardId: 'card_shadow_instinct', upgraded: false, name: '影刃本能', cardType: 'skill', archetype: 'shiv', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
    { uid: 'd3', cardId: 'card_defend', upgraded: false, name: '星盾格挡', cardType: 'skill', archetype: 'basic', energy: 0, cost: 150, manual: false, readyState: null, readySince: null },
  ];
  const hpBeforeShadow = dummy.hp;
  ctl.stepFrame(1 / 60, {});
  assert.ok(ds.discardPile.some((x) => x.cardId === 'card_shadow_instinct'), 'discardOther MUST prioritize onDiscarded (card_shadow_instinct)');
  assert.ok(c.synergyPulses.some((p) => p.sourceId === 'card_shadow_instinct' && p.event === 'onDiscarded'), 'onDiscarded synergyPulse must fire');
  assert.ok(dummy.hp < hpBeforeShadow, 'card_shadow_instinct onDiscarded MUST deal damage');
  assert.ok((dummy.statuses.bleed?.stacks || 0) >= 1, 'card_shadow_instinct onDiscarded MUST apply bleed');

  // 2) card_venom_catalyst multiplyStatus doubles bleed & poison stacks (base 2x)
  dummy.statuses.bleed = { stacks: 3, t: 5 };
  dummy.statuses.poison = { stacks: 4, t: 5 };
  ds.handSlots[0] = { uid: 'vc1', cardId: 'card_venom_catalyst', upgraded: false, name: '剧毒催化', cardType: 'skill', archetype: 'shiv', energy: 200, cost: 200, manual: true, readyState: 'manual_ready', readySince: 99 };
  assert.equal(ctl.triggerManualCard(0), true);
  assert.equal(dummy.statuses.bleed.stacks, 6, 'card_venom_catalyst base MUST double bleed (3 -> 6)');
  assert.equal(dummy.statuses.poison.stacks, 8, 'card_venom_catalyst base MUST double poison (4 -> 8)');

  // 3) scaleByCounter + commandSummons: card_swarm_salvo scales with activeSummons and commands summons to attack
  c.constructs = [
    { id: 'k1', kind: 'hunter', x: dummy.x - 10, y: dummy.y, r: 11, angle: 0, orbitR: 0, remaining: 10, duration: 10, intervalSec: 0.8, cd: 0.8, rangePx: 260, scaleStat: 'spellPower', coeff: 0.8, blockCount: 0, hitCd: {}, targetId: dummy.id },
    { id: 'k2', kind: 'turret', x: c.player.x + 30, y: c.player.y, r: 14, angle: 0, orbitR: 0, remaining: 10, duration: 10, intervalSec: 0.8, cd: 0.8, rangePx: 330, scaleStat: 'spellPower', coeff: 0.9, blockCount: 0, hitCd: {}, targetId: dummy.id },
  ];
  const hpBeforeSalvo = dummy.hp;
  ds.drawPile.push({ uid: 'x3', cardId: 'card_defend', upgraded: false });
  ds.handSlots[1] = { uid: 'ss1', cardId: 'card_swarm_salvo', upgraded: false, name: '星群齐射', cardType: 'attack', archetype: 'summon', energy: 150, cost: 150, manual: false, readyState: null, readySince: null };
  ctl.stepFrame(1 / 60, {});
  assert.ok(dummy.hp < hpBeforeSalvo, 'card_swarm_salvo + commandSummons MUST deal scaled damage');
  assert.equal(ds.counters.activeSummons, 2);

  // 4) deckState.counters tracks attacksThisCycle and resets it on shuffle; card_ember_storm / card_finisher_strike / card_cycle_nova have scaleByCounter
  for (const cid of ['card_ember_storm', 'card_finisher_strike', 'card_swarm_salvo', 'card_cycle_nova']) {
    const def = DATA_REGISTRY.cardMap[cid];
    assert.ok(def.effects.some((e) => e.scaleByCounter), `${cid} must declare scaleByCounter`);
  }
  assert.ok(ds.counters.attacksThisCycle >= 1, 'Casting attack card should increment counters.attacksThisCycle');
  // Force a shuffle -> attacksThisCycle resets to 0 and shuffles increments
  ds.drawPile = [];
  ds.shuffleLockSec = 0;
  ds.discardPile = [{ uid: 'sh1', cardId: 'card_defend', upgraded: false }];
  ds.handSlots[0] = null;
  ctl.stepFrame(1 / 60, {});
  assert.equal(ds.counters.attacksThisCycle, 0, 'Shuffle MUST reset counters.attacksThisCycle to 0');
  assert.ok(ds.counters.shuffles >= 1);
});

test('Pure ×N RoR Items (whetstone +strength, steel_plate +dexterity, zero item killGrowth) & Crit Overflow >100% -> CritDmg', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 2204 });
  const s0 = ctl.getState().run.stats;
  assert.equal(s0.strength, 0);
  assert.equal(s0.dexterity, 0);

  // item_whetstone ×2 -> immediately +4 strength, +4 attackPower
  ctl.debug.grantItem('item_whetstone', 2);
  const s1 = ctl.getState().run.stats;
  assert.equal(s1.strength, 4, 'item_whetstone x2 must immediately grant +4 strength');
  assert.equal(s1.attackPower, s0.attackPower + 4, 'item_whetstone x2 must immediately grant +4 attackPower');

  // item_steel_plate ×2 -> immediately +4 dexterity, +16 armor
  ctl.debug.grantItem('item_steel_plate', 2);
  const s2 = ctl.getState().run.stats;
  assert.equal(s2.dexterity, 4, 'item_steel_plate x2 must immediately grant +4 dexterity');
  assert.equal(s2.armor, s0.armor + 16, 'item_steel_plate x2 must immediately grant +16 armor');

  // Killing enemies does NOT mutate item bonuses (pure ×N stacking!)
  const lvBefore = ctl.getState().run.level;
  const c = ctl.getState().combat;
  c.enemies = [];
  ctl.debug.spawnEnemy('boss_5', { x: 500, y: 400, isBoss: true });
  ctl.debug.killAll();
  ctl.stepFrame(1 / 60, {});
  const lvAtkDelta = computeLevelBonuses(ctl.getState().run.level).attackPower - computeLevelBonuses(lvBefore).attackPower;
  assert.equal(ctl.getState().run.stats.strength, 4, 'Kills must NOT mutate pure ×N item strength');
  assert.equal(ctl.getState().run.stats.attackPower, s2.attackPower + lvAtkDelta, 'Kills must NOT mutate pure ×N item attackPower');

  // Crit Overflow > 1.0 converts 1:1 into critDmgPct (item_crit_lens +10% per stack)
  const baseCritRate = ctl.getState().run.stats.critRatePct;
  const baseCritDmg = ctl.getState().run.stats.critDmgPct;
  ctl.debug.grantItem('item_crit_lens', 12);
  const newRate = ctl.getState().run.stats.critRatePct;
  const newDmg = ctl.getState().run.stats.critDmgPct;
  const expectedOverflow = Math.max(0, baseCritRate + 12 * 0.10 - 1.0);
  assert.ok(Math.abs(newRate - 1.0) < 1e-6, `critRatePct must clamp at 1.0, got ${newRate}`);
  assert.ok(Math.abs(newDmg - (baseCritDmg + expectedOverflow)) < 1e-6, `critRatePct overflow (${expectedOverflow}) MUST convert 1:1 into critDmgPct`);
});

// =========================================================================
// 11. V2.3 STRENGTH/DEXTERITY, PER-SKILL KILL-STACKING & LIVE TEMPORARY BUFFS
// =========================================================================
console.log('\n[11] V2.3 Strength/Dexterity, Per-Skill Kill-Stacking & Temporary Buffs');

test('Strength scales EVERY hit of multi-hit attacks, shivs & weapons; Dexterity scales shield; card_limit_break doubles Strength for stage', () => {
  // 1) Multi-hit attack card (card_shadow_volley: 3 hits) & shiv scaling with Strength
  function measureMultiHit(extraStr) {
    const { ctl } = makeCtl();
    ctl.startNewRun({ heroId: 'hero_astra', seed: 2301 });
    // Set critRatePct = 0 via no-crit check: zero enemy armor & force critRatePct 0 via buff so damage is exact!
    const c = ctl.getState().combat;
    c.enemies = [];
    const target = ctl.debug.spawnEnemy('melee_grunt', { x: c.player.x + 120, y: c.player.y });
    target.armor = 0;
    target.magicResist = 0;
    target.hp = 5000;
    target.maxHp = 5000;
    c.player.weaponCd = 99;
    // Neutralize crit variance & optionally add +extraStr strength
    const mods = [{ stat: 'critRatePct', op: 'flat', value: -10 }];
    if (extraStr) mods.push({ stat: 'strength', op: 'flat', value: extraStr });
    ctl.debug.world().rt.buffs.push({ id: 'b_test', sourceId: 'b_test', name: 'Test', remaining: 10, duration: 10, modifiers: mods });
    ctl.debug.world().rt.statsDirty = true;
    ctl.stepFrame(1 / 60, {});

    const ds = c.deckState;
    ds.handSlots = [
      { uid: 'sv1', cardId: 'card_shadow_volley', upgraded: false, name: '影袭连发', cardType: 'attack', archetype: 'shiv', energy: 200, cost: 200, manual: false, readyState: null, readySince: null },
      { uid: 'shv1', cardId: 'card_shiv', upgraded: false, name: '星屑飞刃', cardType: 'attack', archetype: 'shiv', energy: 0, cost: 0, manual: false, readyState: null, readySince: null },
      null,
    ];
    const hpBefore = target.hp;
    ctl.stepFrame(1 / 60, {});
    return hpBefore - target.hp;
  }
  const dmgStr0 = measureMultiHit(0);
  const dmgStr10 = measureMultiHit(10);
  // card_shadow_volley (3 hits) + card_shiv (1 hit) = 4 hits -> +10 strength adds exact +40 base damage!
  assert.ok(Math.abs((dmgStr10 - dmgStr0) - 40) < 1, `Expected +10 strength across 3+1=4 hits to add +40 dmg, got +${(dmgStr10 - dmgStr0).toFixed(2)}`);

  // 2) Weapon hit scaling with Strength
  function measureWeaponHit(extraStr) {
    const { ctl } = makeCtl();
    ctl.startNewRun({ heroId: 'hero_baal', seed: 2302 }); // melee Titan Blade hits immediately in range
    const c = ctl.getState().combat;
    c.enemies = [];
    const target = ctl.debug.spawnEnemy('melee_grunt', { x: c.player.x + 60, y: c.player.y });
    target.armor = 0;
    target.hp = 5000;
    target.maxHp = 5000;
    c.deckState.handSlots = [null, null, null];
    c.deckState.drawPile = [];
    const mods = [{ stat: 'critRatePct', op: 'flat', value: -10 }];
    if (extraStr) mods.push({ stat: 'strength', op: 'flat', value: extraStr });
    ctl.debug.world().rt.buffs.push({ id: 'bw_test', sourceId: 'bw_test', name: 'Test', remaining: 10, duration: 10, modifiers: mods });
    ctl.debug.world().rt.statsDirty = true;
    c.player.weaponCd = 0;
    const hpBefore = target.hp;
    ctl.stepFrame(1 / 60, {});
    return hpBefore - target.hp;
  }
  const wDmg0 = measureWeaponHit(0);
  const wDmg10 = measureWeaponHit(10);
  assert.ok(Math.abs((wDmg10 - wDmg0) - 10) < 1, `Expected +10 strength on melee weapon hit to add +10 dmg, got +${(wDmg10 - wDmg0).toFixed(2)}`);

  // 3) Dexterity scales shield before shieldGainPct
  const { ctl: cDex } = makeCtl();
  cDex.startNewRun({ heroId: 'hero_vick', seed: 2303 }); // shieldGainPct = 0
  const cd = cDex.getState().combat;
  cd.enemies = [];
  cDex.debug.grantItem('item_steel_plate', 5); // +10 dexterity
  assert.equal(cDex.getState().run.stats.dexterity, 10);
  cd.deckState.handSlots = [
    { uid: 'def1', cardId: 'card_defend', upgraded: false, name: '星盾格挡', cardType: 'skill', archetype: 'basic', energy: 150, cost: 150, manual: false, readyState: null, readySince: null },
    null,
    null,
  ];
  cd.deckState.drawPile = [];
  cDex.getState().run.shield = 0;
  cDex.stepFrame(1 / 60, {});
  assert.equal(cDex.getState().run.shield, 14 + 10, 'Dexterity (+10) must add flat +10 to card_defend (14 -> 24)');

  // 4) card_limit_break (doubleStat: strength) doubles Strength for stage & resets on stage exit
  const { ctl: cLB } = makeCtl();
  cLB.startNewRun({ heroId: 'hero_vick', seed: 2304 });
  cLB.debug.grantItem('item_whetstone', 3); // +6 strength
  assert.equal(cLB.getState().run.stats.strength, 6);
  const clb = cLB.getState().combat;
  clb.deckState.handSlots[0] = { uid: 'lb1', cardId: 'card_limit_break', upgraded: false, name: '突破极限', cardType: 'skill', archetype: 'echo', energy: 200, cost: 200, manual: true, readyState: 'manual_ready', readySince: 1 };
  assert.equal(cLB.triggerManualCard(0), true);
  // Base 6 + doubled stageStrengthBonus 6 + temporary buff (+2 for 5s) = 14!
  assert.equal(cLB.getState().combat.deckState.counters.stageStrengthBonus, 6, 'card_limit_break must double current strength (6 -> +6 stageStrengthBonus)');
  assert.equal(cLB.getState().run.stats.strength, 14, 'Strength after limit_break should be 6 base + 6 doubled + 2 temp buff = 14');

  // Exiting stage clears stageStrengthBonus & activeBuffs cleanly back to base 6
  cLB.debug.openPortal();
  cLB.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cLB.stepFrame(1 / 60, { interactPressed: true });
  assert.equal(cLB.getState().run.stats.strength, 6, 'Stage exit must clear stageStrengthBonus and temp buffs back to base strength');
});

test('Per-Skill Kill-Threshold Infinite Stacking (card_blade_temper, card_soul_harvest + selfBonusPct, card_feast_fang summons) ignores non-skill kills & persists across checkpoints', () => {
  assert.deepEqual(KILL_GROWTH_WEIGHTS, { normal: 1, elite: 3, boss: 10 });
  const sharedStorage = createMemoryStorage();
  const ctl = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000030000 });
  ctl.init();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 2305 });
  // Put 3 skillKillGrowth cards into deck
  const run = ctl.getState().run;
  run.deck = [
    { uid: 'sk_bt', cardId: 'card_blade_temper', upgraded: false }, // 5 kills -> +1 strength
    { uid: 'sk_sh', cardId: 'card_soul_harvest', upgraded: false }, // 6 kills -> +3 spellPower + 12% selfBonusPct
    { uid: 'sk_ff', cardId: 'card_feast_fang', upgraded: false },   // 6 kills -> +8 maxHp + healOnProc (incl. summoned hunter!)
    { uid: 'sk_fill', cardId: 'card_defend', upgraded: false },
  ];
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  ctl.proceedToCampfire();
  ctl.startNextStage();

  const c = ctl.getState().combat;
  c.enemies = [];
  c.player.weaponCd = 99;

  // A) Non-skill kill (debug.killAll / weapon kill) MUST NOT advance any cardKillGrowth!
  ctl.debug.spawnEnemy('melee_grunt', { x: c.player.x + 120, y: c.player.y, elite: true });
  ctl.debug.killAll();
  ctl.stepFrame(1 / 60, {});
  assert.equal(Object.keys(ctl.getState().run.cardKillGrowth || {}).length, 0, 'Non-skill kills MUST NOT advance run.cardKillGrowth');

  // B) Kills dealt BY card_blade_temper (2 elites = weight 6 >= 5 -> 1 proc -> +1 strength, progress 1)
  const strBefore = ctl.getState().run.stats.strength;
  for (let k = 0; k < 2; k += 1) {
    const e = ctl.debug.spawnEnemy('melee_grunt', { x: c.player.x + 80, y: c.player.y, elite: true });
    e.hp = 1;
    c.deckState.handSlots = [
      { uid: 'sk_bt', cardId: 'card_blade_temper', upgraded: false, name: '锋刃磨砺', cardType: 'attack', archetype: 'shiv', energy: 150, cost: 150, manual: false, readyState: null, readySince: null },
      null,
      null,
    ];
    c.deckState.drawPile = [];
    ctl.stepFrame(1 / 60, {});
  }
  const kgBt = ctl.getState().run.cardKillGrowth['sk_bt'];
  assert.ok(kgBt && kgBt.procs === 1 && kgBt.totalBonus === 1 && kgBt.progress === 1, `Expected blade_temper procs=1 bonus=1 progress=1, got ${JSON.stringify(kgBt)}`);
  assert.equal(ctl.getState().run.stats.strength, strBefore + 1);

  // C) Kills dealt BY card_soul_harvest (1 boss = weight 10 >= 6 -> 1 proc -> +3 spellPower + 0.12 selfBonusPct, progress 4)
  c.enemies = [];
  const spBefore = ctl.getState().run.stats.spellPower;
  const lvBefore = ctl.getState().run.level;
  const boss = ctl.debug.spawnEnemy('boss_5', { x: c.player.x + 90, y: c.player.y, isBoss: true });
  boss.hp = 1;
  boss.invulnSec = 0;
  boss.spawnSec = 0;
  c.deckState.handSlots = [
    { uid: 'sk_sh', cardId: 'card_soul_harvest', upgraded: false, name: '噬魂星陨', cardType: 'attack', archetype: 'echo', energy: 200, cost: 200, manual: false, readyState: null, readySince: null },
    null,
    null,
  ];
  c.deckState.drawPile = [];
  ctl.stepFrame(1 / 60, {});
  const kgSh = ctl.getState().run.cardKillGrowth['sk_sh'];
  assert.ok(kgSh && kgSh.procs === 1 && kgSh.totalBonus === 3 && Math.abs(kgSh.selfBonusPct - 0.12) < 1e-6 && kgSh.progress === 4, `Expected soul_harvest procs=1 bonus=3 selfBonusPct=0.12 progress=4, got ${JSON.stringify(kgSh)}`);
  const lvSpDelta = computeLevelBonuses(ctl.getState().run.level).spellPower - computeLevelBonuses(lvBefore).spellPower;
  assert.equal(ctl.getState().run.stats.spellPower, spBefore + 3 + lvSpDelta);

  // D) Kill dealt BY summon spawned by card_feast_fang attributes kill to sk_ff!
  c.enemies = [];
  c.constructs = [];
  const maxHpBefore = ctl.getState().run.maxHp;
  const lvBeforeFF = ctl.getState().run.level;
  // Spawn card_feast_fang hunter construct with sourceCardUid = 'sk_ff' (by casting card_feast_fang once with no enemy nearby first)
  c.deckState.handSlots = [
    { uid: 'sk_ff', cardId: 'card_feast_fang', upgraded: false, name: '贪饕猎牙', cardType: 'attack', archetype: 'summon', energy: 200, cost: 200, manual: false, readyState: null, readySince: null },
    null,
    null,
  ];
  c.deckState.drawPile = [];
  ctl.stepFrame(1 / 60, {});
  const hunter = c.constructs.find((k) => k.sourceCardUid === 'sk_ff');
  assert.ok(hunter, 'card_feast_fang summon MUST record sourceCardUid = sk_ff');
  // Place a 1-HP elite right next to the hunter (weight 3) twice -> weight 6 -> procs +8 maxHp + healOnProc!
  ctl.getState().run.hp = 30;
  for (let n = 0; n < 2; n += 1) {
    const prey = ctl.debug.spawnEnemy('melee_grunt', { x: hunter.x + 8, y: hunter.y, elite: true });
    prey.hp = 1;
    prey.spawnSec = 0;
    hunter.cd = 0;
    hunter.targetId = prey.id;
    ctl.stepFrame(1 / 60, {});
  }
  const kgFf = ctl.getState().run.cardKillGrowth['sk_ff'];
  assert.ok(kgFf && kgFf.procs === 1 && kgFf.totalBonus === 8 && kgFf.progress === 0, `Expected feast_fang summon kill procs=1 bonus=8 progress=0, got ${JSON.stringify(kgFf)}`);
  const lvHpDelta = computeLevelBonuses(ctl.getState().run.level).maxHp - computeLevelBonuses(lvBeforeFF).maxHp;
  assert.equal(ctl.getState().run.maxHp, maxHpBefore + 8 + lvHpDelta, 'feast_fang summon kill growth must permanently raise maxHp by +8');
  assert.ok(ctl.getState().run.hp >= 38, 'feast_fang healOnProc must heal on proc');

  // E) Persistence across stage exit & save/load checkpoint!
  ctl.debug.openPortal();
  ctl.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  ctl.stepFrame(1 / 60, { interactPressed: true });
  const ctl2 = createGameController({ data: DATA_REGISTRY, storage: sharedStorage, nowFn: () => 1700000040000 });
  ctl2.init();
  assert.equal(ctl2.continueSavedRun(), true);
  assert.equal(ctl2.getState().run.cardKillGrowth['sk_bt'].totalBonus, 1);
  assert.equal(ctl2.getState().run.cardKillGrowth['sk_sh'].totalBonus, 3);
  assert.equal(ctl2.getState().run.cardKillGrowth['sk_ff'].totalBonus, 8);
});

test('Live Temporary Buffs (combat.activeBuffs): card_flex_surge grants 星脉力量 (+6 str, 6s), refreshes on recast, ticks down & expires cleanly', () => {
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_vick', seed: 2306 });
  const c = ctl.getState().combat;
  c.enemies = [];
  const baseStr = ctl.getState().run.stats.strength;

  // Cast card_flex_surge -> 星脉力量 (+6 strength, 6s)
  c.deckState.handSlots = [
    { uid: 'flx1', cardId: 'card_flex_surge', upgraded: false, name: '星脉爆发', cardType: 'skill', archetype: 'shiv', energy: 100, cost: 100, manual: false, readyState: null, readySince: null },
    null,
    null,
  ];
  c.deckState.drawPile = [];
  ctl.stepFrame(1 / 60, {});

  assert.equal(c.activeBuffs.length, 1);
  assert.equal(c.activeBuffs[0].name, '星脉力量');
  assert.equal(ctl.getState().run.stats.strength, baseStr + 6);

  // Advance 2 seconds -> remaining ticks down to ~4s
  for (let i = 0; i < 120; i += 1) ctl.stepFrame(1 / 60, {});
  assert.ok(c.activeBuffs[0].remaining > 3.5 && c.activeBuffs[0].remaining < 4.5, `Expected ~4s remaining, got ${c.activeBuffs[0].remaining}`);

  // Recast card_flex_surge -> refreshes cleanly back to ~6s without duplicating!
  c.deckState.handSlots[0] = { uid: 'flx2', cardId: 'card_flex_surge', upgraded: false, name: '星脉爆发', cardType: 'skill', archetype: 'shiv', energy: 100, cost: 100, manual: false, readyState: null, readySince: null };
  ctl.stepFrame(1 / 60, {});
  assert.equal(c.activeBuffs.length, 1, 'Recasting same buff source must refresh, not duplicate');
  assert.ok(c.activeBuffs[0].remaining >= 5.9, `Expected refreshed remaining >= 5.9s, got ${c.activeBuffs[0].remaining}`);
  assert.equal(ctl.getState().run.stats.strength, baseStr + 6);

  // Advance 6.2 seconds -> buff expires cleanly & strength returns to baseStr!
  c.deckState.handSlots = [null, null, null];
  c.deckState.drawPile = [];
  for (let i = 0; i < 60 * 6 + 20; i += 1) ctl.stepFrame(1 / 60, {});
  assert.equal(c.activeBuffs.length, 0, 'Temporary buff must expire cleanly');
  assert.equal(ctl.getState().run.stats.strength, baseStr, 'Strength must return to base after temporary buff expires');
});

test('Archetype-Scoped Draft Pool (solo vs Dual Soul-Link) & synergyMatches on optionDetails', () => {
  // Solo hero_astra -> only { aegis, echo }
  const { ctl: cSolo } = makeCtl();
  cSolo.startNewRun({ heroId: 'hero_astra', soulLinkIds: [], seed: 2205 });
  cSolo.debug.openPortal();
  cSolo.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
  cSolo.stepFrame(1 / 60, { interactPressed: true });
  const soloDraft = cSolo.getState().interwave.lootList.find((e) => e.kind === 'card_draft');
  assert.ok(soloDraft && soloDraft.optionDetails.length === 3);
  for (const det of soloDraft.optionDetails) {
    assert.ok(['aegis', 'echo'].includes(det.archetype), `Solo Astra draft must stay in {aegis, echo}, got ${det.archetype} (${det.cardId})`);
    assert.ok(Array.isArray(det.tags), 'optionDetails must include tags');
    assert.ok(Array.isArray(det.synergyMatches), 'optionDetails must include synergyMatches');
  }
  assert.ok(soloDraft.optionDetails.some((d) => d.synergyMatches.length > 0), 'At least one draft option should have synergyMatches with starter deck');

  // Dual Soul-Link hero_astra + hero_vick -> { aegis, shiv, echo } (never summon)
  const seenArchetypes = new Set();
  for (let s = 0; s < 12; s += 1) {
    const { ctl: cDual } = makeCtl();
    cDual.startNewRun({ heroId: 'hero_astra', soulLinkIds: ['hero_vick'], seed: 2300 + s });
    cDual.debug.openPortal();
    cDual.debug.teleportPlayer(PORTAL_POS.x, PORTAL_POS.y);
    cDual.stepFrame(1 / 60, { interactPressed: true });
    const d = cDual.getState().interwave.lootList.find((e) => e.kind === 'card_draft');
    for (const det of d.optionDetails) {
      assert.ok(['aegis', 'shiv', 'echo'].includes(det.archetype), `Astra+Vick draft must stay in {aegis, shiv, echo}, got ${det.archetype}`);
      seenArchetypes.add(det.archetype);
    }
  }
  assert.ok(seenArchetypes.has('shiv'), 'Linking hero_vick MUST unlock shiv cards in draft pool');
  assert.ok(!seenArchetypes.has('summon'), 'Unlinked summon archetype MUST NOT appear');
});

// =========================================================================
// 12. V2.4 50-MULTIPLE ENERGY COST SCALE (150 BASELINE) & ENGINE CLEANUP
// =========================================================================
console.log('\n[12] V2.4 50-Multiple Energy Scale & Dead killGrowth Cleanup');

test('All 59 cards use exact 50-multiple energyCost (base & +) anchored at 150; only derived are 0; contracts attackCharge=5 / autoCharge=18', () => {
  assert.equal(BASE_PLAYER_STATS.attackCharge, 5, 'BASE_PLAYER_STATS.attackCharge must be 5');
  assert.equal(BASE_PLAYER_STATS.autoCharge, 18, 'BASE_PLAYER_STATS.autoCharge must be 18');

  const zeroCards = [];
  for (const c of DATA_REGISTRY.cards) {
    assert.ok(c.energyCost === 0 || (c.energyCost >= 50 && c.energyCost % 50 === 0), `Card ${c.id} base energyCost=${c.energyCost} must be 0 or multiple of 50`);
    if (c.energyCost === 0) zeroCards.push(c.id);
    if (c.upgrade) {
      const upCost = resolveCardSpec(c, true).energyCost;
      assert.ok(upCost === 0 || (upCost >= 50 && upCost % 50 === 0), `Card ${c.id}+ upgrade energyCost=${upCost} must be 0 or multiple of 50`);
    }
  }
  assert.deepEqual(zeroCards.sort(), ['card_crystal_shard', 'card_shiv'], 'Only derived cards may have energyCost 0');

  for (const cid of ['card_strike', 'card_defend', 'card_shield_slam']) {
    assert.equal(DATA_REGISTRY.cardMap[cid].energyCost, 150, `${cid} base energyCost must be 150`);
    assert.equal(resolveCardSpec(DATA_REGISTRY.cardMap[cid], true).energyCost, 100, `${cid}+ energyCost must be 100`);
  }

  // Verify 0 dead \bkillGrowth\b references remain anywhere in src/engine/
  const engineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'engine');
  for (const fname of fs.readdirSync(engineDir).filter((f) => f.endsWith('.js'))) {
    const content = fs.readFileSync(path.join(engineDir, fname), 'utf8');
    assert.ok(!/\bkillGrowth\b/.test(content), `Found dead killGrowth reference in src/engine/${fname}`);
  }
});

// =========================================================================
// 13. PER-SKILL VFX COVERAGE & DIFFICULTY-SCALED ENEMY COUNT
// =========================================================================
console.log('\n[13] Per-Skill VFX Coverage & Difficulty-Scaled Enemy Count');

test('All 59 cards have bespoke SKILL_VFX_MAP entries and produce visual primitives on cast', () => {
  for (const card of DATA_REGISTRY.cards) {
    const spec = SKILL_VFX_MAP[card.id];
    assert.ok(spec, `Card ${card.id} (${card.name}) MUST have an explicit entry in SKILL_VFX_MAP`);
    assert.ok(typeof spec.motif === 'string' && spec.motif.length > 0, `${card.id} must define motif`);
    assert.ok(typeof spec.color === 'string' && spec.color.startsWith('#'), `${card.id} must define hex color`);
    assert.ok(typeof spec.secondary === 'string' && spec.secondary.startsWith('#'), `${card.id} must define secondary color`);
    assert.ok(typeof spec.sfx === 'string' && spec.sfx.length > 0, `${card.id} must define sfx`);

    let drawn = 0;
    const mockApi = {
      slashLine: () => { drawn += 1; },
      beam: () => { drawn += 1; },
      pillar: () => { drawn += 1; },
      glyph: () => { drawn += 1; },
      ring: () => { drawn += 1; },
      sparks: () => { drawn += 1; },
      lightning: () => { drawn += 1; },
      callout: () => {},
      shake: () => {},
    };
    spawnSkillVfx(mockApi, {
      cardId: card.id,
      cardName: card.name,
      cardType: card.cardType,
      archetype: card.archetype,
      x: 820,
      y: 520,
      fromX: 720,
      fromY: 520,
      r: 160,
      hits: 3,
      targets: [{ x: 820, y: 520 }],
    });
    assert.ok(drawn >= 2, `${card.id} (${spec.motif}) must emit at least 2 visual primitives, got ${drawn}`);
  }

  // Verify live engine emits card-specific VFX events with cardId for attack, skill, power & status cards
  const { ctl } = makeCtl();
  ctl.startNewRun({ heroId: 'hero_astra', seed: 3101 });
  const c = ctl.getState().combat;
  ctl.debug.spawnEnemy('tank_golem', { x: c.player.x + 80, y: c.player.y });
  const seenSkillVfx = [];
  for (let f = 0; f < 720; f += 1) {
    ctl.debug.setHp(9999);
    ctl.stepFrame(1 / 60, { manualCastPressed: f % 60 === 0 });
    for (const ev of ctl.getState().combat.vfxEvents || []) {
      if (['card_cast', 'card_aoe', 'card_hit', 'status_catalyst'].includes(ev.kind) && ev.cardId) {
        seenSkillVfx.push(ev);
      }
    }
  }
  assert.ok(seenSkillVfx.length >= 4, `Expected multiple card-specific VFX events during combat, got ${seenSkillVfx.length}`);
});

test('Enemy count, cap, initial wave, and spawn speed strictly scale up with difficulty and time', () => {
  assert.ok(DIFFICULTY_PRESETS[0].enemyCountMult < DIFFICULTY_PRESETS[1].enemyCountMult);
  assert.ok(DIFFICULTY_PRESETS[1].enemyCountMult < DIFFICULTY_PRESETS[2].enemyCountMult);

  const cap1 = computeEnemyCap(12, 1, 1);
  const cap2 = computeEnemyCap(12, 2, 2);
  const cap3 = computeEnemyCap(12, 3, 3);
  assert.ok(cap1 < cap2 && cap2 < cap3, `Expected cap1(${cap1}) < cap2(${cap2}) < cap3(${cap3})`);
  assert.ok(computeEnemyCap(12, 1, 2.5) > cap1, 'Enemy cap must also grow as time difficulty D rises');

  const sp1 = computeSpawnParams(1, 1);
  const sp2 = computeSpawnParams(2, 2);
  const sp3 = computeSpawnParams(3, 3);
  assert.ok(sp1.intervalSec > sp2.intervalSec && sp2.intervalSec > sp3.intervalSec, 'Spawn interval must tighten on higher difficulties');
  assert.ok(sp3.batchSize >= 2, 'Highest difficulty should spawn enemies in denser packs');

  // Verify live combat stage 1 spawns more enemies at D3 than D1
  const counts = [];
  for (const diff of [1, 2, 3]) {
    const { ctl } = makeCtl();
    ctl.startNewRun({ heroId: 'hero_astra', difficulty: diff, seed: 4242 });
    const initialCount = ctl.getState().combat.enemies.length;
    const initialCap = ctl.getState().combat.enemyCap;
    // Let enemies spawn for 8 seconds (move player away / keep HP full)
    for (let f = 0; f < 480; f += 1) {
      ctl.debug.setHp(9999);
      ctl.stepFrame(1 / 60, {});
    }
    counts.push({ diff, initialCount, initialCap, after8s: ctl.getState().combat.enemies.length, killGoal: ctl.getState().combat.killGoal });
  }
  assert.ok(counts[0].initialCap < counts[1].initialCap && counts[1].initialCap < counts[2].initialCap, 'Live combat enemyCap must increase across D1 < D2 < D3');
  assert.ok(counts[0].initialCount < counts[1].initialCount && counts[1].initialCount < counts[2].initialCount, 'Initial wave size must increase across D1 < D2 < D3');
  assert.ok(counts[2].after8s > counts[0].after8s, `D3 (${counts[2].after8s}) must field more enemies than D1 (${counts[0].after8s})`);
});

console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) {
  process.exit(1);
}

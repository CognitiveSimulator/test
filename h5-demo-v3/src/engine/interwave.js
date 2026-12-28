// Between-stage flow: portal exit settlement (gold→XP), Spire loot list, Starfire Campfire, Mystic Events.

import {
  GOLD_TO_XP_RATE,
  MIN_DECK_SIZE_FOR_REMOVE,
  CAMPFIRE_REST_RATIO,
} from '../core/contracts.js';
import { grantXp, refreshStats, healPlayer } from './actions.js';
import {
  vacuumCoins,
  rollCardOptions,
  computeSynergyMatches,
  rollItem,
  grantItem,
  newCardUid,
  stageConfigFor,
} from './combat.js';

export function createEmptyInterwave() {
  return {
    stageCleared: 0,
    goldConverted: 0,
    xpGained: 0,
    levelsGained: 0,
    levelBefore: 1,
    levelAfter: 1,
    lootList: [],
    campfireUsed: false,
    campfireAction: null,
    mysticEvent: null,
    isBossStage: false,
    nextStage: 0,
  };
}

function cardSummary(W, cardId) {
  const d = W.data.cardMap[cardId];
  if (!d) return { cardId, id: cardId, name: cardId, tags: [], synergyMatches: [] };
  return {
    cardId,
    id: cardId,
    name: d.name,
    cardType: d.cardType,
    archetype: d.archetype,
    rarity: d.rarity,
    tags: d.tags || [],
    synergyMatches: computeSynergyMatches(W, d),
    energyCost: d.energyCost,
    exhaust: !!d.exhaust,
    innate: !!d.innate,
    manual: !!d.manual,
    recoverSec: d.recoverSec ?? null,
    description: d.description,
    upgradeDescription: d.upgrade ? d.upgrade.description : null,
  };
}

function itemSummary(W, itemId) {
  const d = W.data.itemMap[itemId];
  if (!d) return { itemId, id: itemId, name: itemId };
  return { itemId, id: itemId, name: d.name, rarity: d.rarity, summary: d.summary, stackDesc: d.stackDesc, owned: W.state.run.items[itemId] || 0 };
}

function buildMysticEvent(W) {
  const events = W.data.mysticEvents || [];
  if (!events.length) return null;
  const run = W.state.run;
  run.seenEvents = run.seenEvents || [];
  let pool = events.filter((e) => !run.seenEvents.includes(e.id));
  if (!pool.length) pool = events;
  const ev = W.rng.event.pick(pool);
  run.seenEvents.push(ev.id);
  return {
    id: ev.id,
    eventId: ev.id,
    name: ev.name,
    description: ev.description,
    choices: (ev.choices || []).map((ch) => ({
      id: ch.id,
      label: ch.label,
      description: ch.description,
      needsCard: !!ch.needsCard,
      effect: ch.effect ? { ...ch.effect } : { type: 'none' },
    })),
    resolved: false,
    resultText: '',
    chosenId: null,
  };
}

/**
 * Called when the player enters the open portal. Converts gold → XP, builds loot list.
 * Returns 'victory' when the final stage was cleared, otherwise 'loot'.
 */
export function exitStage(W) {
  const run = W.state.run;
  const c = W.state.combat;
  const stage = run.stage;
  const cfg = stageConfigFor(stage, run.maxStages);
  // 1. Vacuum floor coins into gold
  vacuumCoins(W);
  // 2. Deactivate combat (powers / buffs no longer apply)
  const shieldBefore = run.shield || 0;
  W.rt.buffs = [];
  if (c) {
    c.active = false;
    c.paused = false;
    c.pendingPauseChoice = null;
    c.telegraphs = [];
    c.projectiles = [];
    c.activeBuffs = [];
    c.buffs = [];
  }
  refreshStats(W);
  const persist = (W.rt.rules && W.rt.rules.shieldPersistPct) || 0;
  run.shield = Math.round(Math.min(shieldBefore * persist, run.maxHp));
  // 3. Gold → XP (100%), reset gold
  const goldConverted = Math.max(0, Math.floor(run.gold));
  const xpBonus = 1 + ((run.stats && run.stats.xpGainPct) || 0);
  const xpGained = Math.round(goldConverted * GOLD_TO_XP_RATE * xpBonus);
  run.gold = 0;
  run.goldFrac = 0;
  const levelBefore = run.level;
  grantXp(W, xpGained, { applyBonus: false, quiet: true });
  const levelsGained = run.level - levelBefore;
  if (levelsGained > 0) {
    W.toast({ kind: 'level_up', title: 'LV UP!', text: `余金转化 · 升至 Lv.${run.level}（+${levelsGained}）` });
  }
  run.report.stagesCleared = Math.max(run.report.stagesCleared || 0, stage);
  run.report.goldConverted = (run.report.goldConverted || 0) + goldConverted;
  run.report.timeSec = Math.round(run.elapsedCombatSec);

  const iw = createEmptyInterwave();
  iw.stageCleared = stage;
  iw.goldConverted = goldConverted;
  iw.xpGained = xpGained;
  iw.levelsGained = levelsGained;
  iw.levelBefore = levelBefore;
  iw.levelAfter = run.level;
  iw.isBossStage = !!cfg.boss;
  iw.nextStage = stage + 1;
  W.state.interwave = iw;

  if (stage >= run.maxStages) return 'victory';

  // 4. Spire loot list
  const cardIds = rollCardOptions(W, W.rng.loot, 3);
  iw.lootList.push({
    id: `loot_card_${stage}`,
    kind: 'card_draft',
    title: '卡牌奖励 · 三选一',
    options: cardIds,
    optionDetails: cardIds.map((id) => cardSummary(W, id)),
    done: false,
    claimed: false,
    skipped: false,
    chosenId: null,
    rewardItemId: null,
  });
  if (cfg.boss) {
    const reds = [];
    for (let i = 0; i < 3; i += 1) {
      const id = rollItem(W, 'red', W.rng.loot, reds);
      if (id && !reds.includes(id)) reds.push(id);
    }
    iw.lootList.push({
      id: `loot_red_${stage}`,
      kind: 'red_item',
      title: '首领战利品 · 传说红装三选一',
      options: reds,
      optionDetails: reds.map((id) => itemSummary(W, id)),
      done: false,
      claimed: false,
      skipped: false,
      chosenId: null,
    });
  }
  // 5. Mystic event on eventAfter stages
  if (cfg.eventAfter) iw.mysticEvent = buildMysticEvent(W);
  return 'loot';
}

function findEntry(W, entryId, kind) {
  const iw = W.state.interwave;
  if (!iw) return null;
  const e = iw.lootList.find((x) => x.id === entryId) || (entryId == null ? iw.lootList.find((x) => x.kind === kind && !x.done) : null);
  if (!e || e.done || (kind && e.kind !== kind)) return null;
  return e;
}

export function pickLootCard(W, entryId, cardId) {
  const e = findEntry(W, entryId, 'card_draft');
  if (!e || !e.options.includes(cardId)) return false;
  W.state.run.deck.push({ uid: newCardUid(W), cardId, upgraded: false });
  e.done = true;
  e.claimed = true;
  e.chosenId = cardId;
  W.state.run.report.cardsAcquired = (W.state.run.report.cardsAcquired || 0) + 1;
  W.toast({ kind: 'card', title: `获得卡牌：${W.data.cardMap[cardId].name}`, text: '已加入卡组', cardId });
  return true;
}

export function skipLootCard(W, entryId) {
  const e = findEntry(W, entryId, 'card_draft');
  if (!e) return false;
  const itemId = rollItem(W, 'white', W.rng.loot);
  if (itemId) grantItem(W, itemId, 'loot_skip');
  e.done = true;
  e.skipped = true;
  e.claimed = true;
  e.chosenId = null;
  e.rewardItemId = itemId;
  return true;
}

export function pickLootRedItem(W, entryId, itemId) {
  const e = findEntry(W, entryId, 'red_item');
  if (!e || !e.options.includes(itemId)) return false;
  grantItem(W, itemId, 'boss_loot');
  e.done = true;
  e.claimed = true;
  e.chosenId = itemId;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Campfire
// ---------------------------------------------------------------------------------------------
export function campfireUpgradeCard(W, cardUid) {
  const iw = W.state.interwave;
  if (!iw || iw.campfireUsed) return false;
  const inst = W.state.run.deck.find((c) => c.uid === cardUid);
  if (!inst || inst.upgraded) return false;
  const def = W.data.cardMap[inst.cardId];
  if (!def || !def.upgrade) return false;
  inst.upgraded = true;
  iw.campfireUsed = true;
  iw.campfireAction = { type: 'upgrade', cardUid, cardId: inst.cardId };
  W.toast({ kind: 'campfire', title: '锻造升级', text: `${def.upgrade.name || def.name + '+'} 已强化` });
  return true;
}

export function campfireRemoveCard(W, cardUid) {
  const iw = W.state.interwave;
  const run = W.state.run;
  if (!iw || iw.campfireUsed) return false;
  if (run.deck.length <= MIN_DECK_SIZE_FOR_REMOVE) return false;
  const idx = run.deck.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return false;
  const [removed] = run.deck.splice(idx, 1);
  iw.campfireUsed = true;
  iw.campfireAction = { type: 'remove', cardUid, cardId: removed.cardId };
  const def = W.data.cardMap[removed.cardId];
  W.toast({ kind: 'campfire', title: '净化删牌', text: `${def ? def.name : removed.cardId} 已移出卡组` });
  return true;
}

export function campfireRest(W) {
  const iw = W.state.interwave;
  const run = W.state.run;
  if (!iw || iw.campfireUsed) return false;
  const before = run.hp;
  run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * CAMPFIRE_REST_RATIO));
  iw.campfireUsed = true;
  iw.campfireAction = { type: 'rest', healed: run.hp - before };
  W.toast({ kind: 'campfire', title: '星火休整', text: `回复 ${run.hp - before} 生命` });
  return true;
}

// ---------------------------------------------------------------------------------------------
// Mystic events
// ---------------------------------------------------------------------------------------------
function upgradableCards(W) {
  return W.state.run.deck.filter((c) => !c.upgraded && W.data.cardMap[c.cardId] && W.data.cardMap[c.cardId].upgrade);
}

export function resolveMysticEvent(W, choiceId, payload = {}) {
  const iw = W.state.interwave;
  const run = W.state.run;
  const ev = iw && iw.mysticEvent;
  if (!ev || ev.resolved) return false;
  const choice = ev.choices.find((c) => c.id === choiceId);
  if (!choice) return false;
  const eff = choice.effect || { type: 'none' };
  const cardUid = payload && (payload.cardUid || payload.uid);
  let text = '';
  switch (eff.type) {
    case 'duplicateCard': {
      const inst = run.deck.find((c) => c.uid === cardUid);
      if (!inst) return false;
      run.deck.push({ uid: newCardUid(W), cardId: inst.cardId, upgraded: inst.upgraded });
      text = `复刻了【${W.data.cardMap[inst.cardId].name}${inst.upgraded ? '+' : ''}】`;
      break;
    }
    case 'transformCard': {
      const idx = run.deck.findIndex((c) => c.uid === cardUid);
      if (idx < 0) return false;
      const old = run.deck[idx];
      const rar = eff.rarities || ['uncommon', 'rare'];
      const pool = (W.data.cards || []).filter((cd) => rar.includes(cd.rarity) && !cd.derived && cd.cardType !== 'status' && cd.id !== old.cardId);
      const pick = W.rng.event.pick(pool);
      if (!pick) return false;
      run.deck[idx] = { uid: newCardUid(W), cardId: pick.id, upgraded: false };
      text = `【${W.data.cardMap[old.cardId].name}】蜕变为【${pick.name}】`;
      break;
    }
    case 'gainGold':
      run.gold += eff.amount || 0;
      text = `获得 ${eff.amount || 0} 金币（下一关可用于开箱）`;
      break;
    case 'healPct': {
      const healed = Math.round(run.maxHp * (eff.pct || 0.2));
      const before = run.hp;
      run.hp = Math.min(run.maxHp, run.hp + healed);
      text = `回复 ${run.hp - before} 生命`;
      break;
    }
    case 'bloodForRedItem': {
      const cost = Math.round(run.maxHp * (eff.hpCostPct ?? 0.25));
      run.hp = Math.max(1, run.hp - cost);
      const itemId = rollItem(W, 'red', W.rng.event);
      if (itemId) grantItem(W, itemId, 'event_blood_red');
      text = `献祭 ${cost} 生命，获得红装【${itemId ? W.data.itemMap[itemId].name : '—'}】`;
      break;
    }
    case 'upgradeRandomAndAddStatus': {
      const ups = W.rng.event.sample(upgradableCards(W), eff.count || 2);
      for (const u of ups) u.upgraded = true;
      const statusId = eff.statusCardId || 'card_status_rot';
      if (W.data.cardMap[statusId]) run.deck.push({ uid: newCardUid(W), cardId: statusId, upgraded: false });
      text = `强化了 ${ups.map((u) => W.data.cardMap[u.cardId].name + '+').join('、') || '0 张卡牌'}，并混入 1 张【${W.data.cardMap[statusId] ? W.data.cardMap[statusId].name : statusId}】`;
      break;
    }
    case 'none':
    default:
      text = '你平静地离开了。';
      break;
  }
  ev.resolved = true;
  ev.chosenId = choiceId;
  ev.resultText = text;
  W.toast({ kind: 'event', title: ev.name, text });
  refreshStats(W);
  void healPlayer;
  return true;
}

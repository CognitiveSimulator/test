// Real-time arena simulation: player, weapon, enemies, elites, bosses, summons, map interactables,
// central teleporter, coins, implicit XP. 100% headless.

import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  PORTAL_POS,
  PORTAL_INTERACT_RADIUS,
  CHEST_INTERACT_RADIUS,
  FIXED_DT,
  STAGE_TABLE,
  DIFFICULTY_PRESETS,
  INTERACTABLE_KINDS,
  INTERACTABLE_BASE_COSTS,
  PORTAL_STATES,
  computeDifficultyCoeff,
  computeEnemyCap,
  computeSpawnParams,
  computeInteractablePrice,
  computeEffectiveCooldown,
} from '../core/contracts.js';
import {
  nextId,
  dist2,
  clamp,
  getStat,
  findNearestEnemy,
  enemiesInRadius,
  dealDamage,
  damagePlayer,
  healPlayer,
  grantGold,
  refreshStats,
  syncActiveBuffs,
  STATUS_DEFS,
} from './actions.js';
import {
  initDeckForStage,
  chargeHand,
  processHand,
  syncHandSize,
  refillHand,
  tickExhaustRecovery,
  triggerManualCard,
  addStatusCardsToDiscard,
} from './deck.js';
import { tickTriggerCooldowns } from './triggers.js';

const PLAYER_RADIUS = 14;
const PLAYER_START = Object.freeze({ x: PORTAL_POS.x, y: PORTAL_POS.y + 230 });
const RESPAWN_INTERVAL = 0.5;
const MAX_VFX_PER_FRAME = 240;
// Global tuning knobs (applied on top of data templates × STAGE_TABLE × DIFFICULTY_PRESETS)
const ENEMY_HP_GLOBAL = 2.2;
const BOSS_HP_GLOBAL = 2.0;
const ENEMY_DMG_GLOBAL = 1.3;

const ENEMY_DEFAULTS = {
  melee_grunt: { behavior: 'melee', hp: 44, damage: 10, speed: 98, radius: 15, xp: 8, gold: 5, attackIntervalSec: 1.15, weight: 45, minStage: 1 },
  ranged_acolyte: { behavior: 'ranged', hp: 34, damage: 11, speed: 84, radius: 14, xp: 10, gold: 7, rangePx: 310, preferredRangePx: 250, attackIntervalSec: 2.1, projectileSpeed: 245, weight: 26, minStage: 1 },
  fast_stalker: { behavior: 'stalker', hp: 28, damage: 9, speed: 152, radius: 12, xp: 9, gold: 6, attackIntervalSec: 0.85, weight: 22, minStage: 2 },
  tank_golem: { behavior: 'golem', hp: 118, damage: 17, speed: 64, radius: 22, xp: 18, gold: 13, attackIntervalSec: 1.65, weight: 14, minStage: 2 },
  boss_5: { behavior: 'boss', isBoss: true, hp: 760, damage: 22, speed: 88, radius: 34, xp: 90, gold: 65, attackIntervalSec: 1.8, projectileSpeed: 290, phases: [0.6, 0.3] },
  boss_10: { behavior: 'boss', isBoss: true, hp: 1480, damage: 28, speed: 96, radius: 40, xp: 160, gold: 120, attackIntervalSec: 1.5, projectileSpeed: 320, phases: [0.6, 0.3] },
};

const DEFAULT_BOSS_SKILLS = {
  boss_5: [
    { id: 'radial_volley', cooldownSec: 4.5, telegraphSec: 0.85, projectiles: 10 },
    { id: 'molten_slam', cooldownSec: 6.2, telegraphSec: 1.0, radiusPx: 145, injectCardId: 'card_status_burn' },
  ],
  boss_10: [
    { id: 'spiral_barrage', cooldownSec: 4.0, telegraphSec: 0.8, projectiles: 14 },
    { id: 'eclipse_nova', cooldownSec: 5.8, telegraphSec: 1.05, radiusPx: 185, injectCardId: 'card_status_rot' },
    { id: 'dash_cleave', cooldownSec: 7.5, telegraphSec: 0.75, radiusPx: 110 },
  ],
};

const INTERACTABLE_NAMES = {
  chest_white: '星辉小箱',
  chest_green: '秘仪大箱',
  multishop: '三选一终端',
  shrine_chance: '命运祭坛',
  shrine_card: '星典祭坛',
};

// ---------------------------------------------------------------------------------------------
// Stage config (supports 10 & 15 stage modes)
// ---------------------------------------------------------------------------------------------
export function stageConfigFor(stage, maxStages = 10) {
  if (stage <= STAGE_TABLE.length) {
    const base = STAGE_TABLE[Math.max(0, stage - 1)];
    return { ...base, budget: { ...base.budget } };
  }
  const last = STAGE_TABLE[STAGE_TABLE.length - 1];
  const k = stage - STAGE_TABLE.length;
  return {
    stage,
    cap: Math.min(40, last.cap + 2 * k),
    killGoal: last.killGoal + 8 * k,
    hpMult: +(last.hpMult * Math.pow(1.2, k)).toFixed(2),
    dmgMult: +(last.dmgMult * Math.pow(1.1, k)).toFixed(2),
    boss: stage >= maxStages ? 'boss_10' : null,
    eventAfter: stage === 13,
    budget: { white: 4, green: 3, multi: 2, chance: 1, card: k % 2 },
  };
}

export function difficultyPreset(d) {
  return DIFFICULTY_PRESETS[clamp((d || 1) - 1, 0, DIFFICULTY_PRESETS.length - 1)];
}

export function currentDifficultyCoeff(W) {
  const run = W.state.run;
  return computeDifficultyCoeff(run.difficulty || 1, run.elapsedCombatSec || 0);
}

function interactableDef(W, kind) {
  return (W.data.interactables && W.data.interactables[kind]) || { kind, baseCost: INTERACTABLE_BASE_COSTS[kind], name: INTERACTABLE_NAMES[kind] };
}

// ---------------------------------------------------------------------------------------------
// Item / card rolling (shared with interwave)
// ---------------------------------------------------------------------------------------------
export function rollRarity(rng, weights) {
  const w = weights || { white: 0.8, green: 0.18, red: 0.02 };
  return rng.weighted([
    { value: 'white', weight: w.white || 0 },
    { value: 'green', weight: w.green || 0 },
    { value: 'red', weight: w.red || 0 },
  ]);
}

export function itemPool(W, rarity, exclude = []) {
  const run = W.state.run;
  const items = W.data.items || [];
  const ok = (it) => !exclude.includes(it.id) && !(it.maxStacks && (run.items[it.id] || 0) >= it.maxStacks);
  let pool = items.filter((it) => it.rarity === rarity && ok(it));
  if (!pool.length) pool = items.filter(ok);
  return pool;
}

export function rollItem(W, rarity, rng, exclude = []) {
  const pool = itemPool(W, rarity, exclude);
  const it = rng.pick(pool);
  return it ? it.id : null;
}

export function grantItem(W, itemId, source = '') {
  const run = W.state.run;
  const def = W.data.itemMap && W.data.itemMap[itemId];
  if (!def) return false;
  run.items[itemId] = (run.items[itemId] || 0) + 1;
  run.report.itemsCollected += 1;
  refreshStats(W);
  const c = W.state.combat;
  if (c && c.active && c.deckState) syncHandSize(W);
  W.toast({ kind: 'item', itemId, rarity: def.rarity, title: def.name, text: def.summary, stacks: run.items[itemId], source });
  W.pushVfx({ kind: 'item_get', itemId, rarity: def.rarity, x: c && c.player ? c.player.x : 0, y: c && c.player ? c.player.y : 0, stacks: run.items[itemId] });
  return true;
}

export function draftableCards(W) {
  return (W.data.cards || []).filter(
    (cd) => cd.cardType !== 'status' && !cd.derived && cd.rarity !== 'special' && cd.rarity !== 'starter',
  );
}

/** Collect map of tag -> Set<owned card/item name> for affinity & synergy match badges. */
export function collectOwnedTagSources(W) {
  const run = W.state.run;
  const map = {};
  if (!run) return map;
  const add = (tags, name) => {
    if (!name || !Array.isArray(tags)) return;
    for (const tag of tags) {
      if (!map[tag]) map[tag] = new Set();
      map[tag].add(name);
    }
  };
  const cardMap = (W.data && W.data.cardMap) || {};
  const itemMap = (W.data && W.data.itemMap) || {};
  for (const inst of run.deck || []) {
    const def = cardMap[inst.cardId];
    if (def && def.rarity !== 'starter') add(def.tags, def.name);
  }
  for (const [itemId, stacks] of Object.entries(run.items || {})) {
    if (!(stacks > 0)) continue;
    const def = itemMap[itemId];
    if (def) add(def.tags, def.name);
  }
  return map;
}

/** Names of owned non-starter cards/items sharing >=1 synergy tag with `cardDef`. */
export function computeSynergyMatches(W, cardDef, ownedTagMap = null) {
  if (!cardDef || !Array.isArray(cardDef.tags) || cardDef.tags.length === 0) return [];
  const tagMap = ownedTagMap || collectOwnedTagSources(W);
  const matches = [];
  const seen = new Set();
  for (const tag of cardDef.tags) {
    const names = tagMap[tag];
    if (!names) continue;
    for (const nm of names) {
      if (nm === cardDef.name || seen.has(nm)) continue;
      seen.add(nm);
      matches.push(nm);
    }
  }
  return matches.slice(0, 4);
}

export function getAllowedDraftArchetypes(W) {
  const run = W.state.run;
  const heroMap = (W.data && W.data.heroMap) || {};
  const allowed = new Set(['echo']);
  if (!run) return allowed;
  const hero = heroMap[run.heroId];
  if (hero && hero.archetype) allowed.add(hero.archetype);
  for (const sid of run.soulLinkIds || []) {
    const sh = heroMap[sid];
    if (sh && sh.archetype) allowed.add(sh.archetype);
  }
  return allowed;
}

export function rollCardOptions(W, rng, n = 3) {
  const allowed = getAllowedDraftArchetypes(W);
  const allDraft = draftableCards(W);
  let pool = allDraft.filter((cd) => allowed.has(cd.archetype));
  if (pool.length < n) pool = allDraft;
  const ownedTagMap = collectOwnedTagSources(W);
  const picks = [];
  const used = new Set();
  for (let i = 0; i < n && used.size < pool.length; i += 1) {
    const entries = pool
      .filter((cd) => !used.has(cd.id))
      .map((cd) => {
        const rw = cd.rarity === 'rare' ? 12 : cd.rarity === 'uncommon' ? 32 : 56;
        const sharesTag = Array.isArray(cd.tags) && cd.tags.some((t) => ownedTagMap[t] && ownedTagMap[t].size > 0);
        const affinity = sharesTag ? 2.2 : 1.0;
        return { value: cd.id, weight: rw * affinity };
      });
    const id = rng.weighted(entries);
    if (!id) break;
    used.add(id);
    picks.push(id);
  }
  return picks;
}

export function newCardUid(W) {
  const run = W.state.run;
  run.uidSeq = (run.uidSeq || 0) + 1;
  return `c${run.uidSeq}`;
}

// ---------------------------------------------------------------------------------------------
// Stage creation
// ---------------------------------------------------------------------------------------------
function placeInteractables(W, cfg) {
  const rng = W.rng.interactable;
  const kinds = [];
  const b = cfg.budget || {};
  for (let i = 0; i < (b.white || 0); i += 1) kinds.push(INTERACTABLE_KINDS.CHEST_WHITE);
  for (let i = 0; i < (b.green || 0); i += 1) kinds.push(INTERACTABLE_KINDS.CHEST_GREEN);
  for (let i = 0; i < (b.multi || 0); i += 1) kinds.push(INTERACTABLE_KINDS.MULTISHOP);
  for (let i = 0; i < (b.chance || 0); i += 1) kinds.push(INTERACTABLE_KINDS.SHRINE_CHANCE);
  for (let i = 0; i < (b.card || 0); i += 1) kinds.push(INTERACTABLE_KINDS.SHRINE_CARD);
  const placed = [];
  const margin = 110;
  for (const kind of kinds) {
    let best = null;
    let bestScore = -Infinity;
    for (let tries = 0; tries < 60; tries += 1) {
      const x = rng.range(margin, ARENA_WIDTH - margin);
      const y = rng.range(margin, ARENA_HEIGHT - margin);
      const dPortal = Math.sqrt(dist2(x, y, PORTAL_POS.x, PORTAL_POS.y));
      if (dPortal < 250) continue;
      const dStart = Math.sqrt(dist2(x, y, PLAYER_START.x, PLAYER_START.y));
      if (dStart < 150) continue;
      let minD = Infinity;
      for (const p of placed) minD = Math.min(minD, Math.sqrt(dist2(x, y, p.x, p.y)));
      if (minD >= 230) {
        best = { x, y };
        break;
      }
      if (minD > bestScore) {
        bestScore = minD;
        best = { x, y };
      }
    }
    if (!best) best = { x: rng.range(margin, ARENA_WIDTH - margin), y: rng.range(margin, 240) };
    const def = interactableDef(W, kind);
    placed.push({
      id: nextId(W, 'i'),
      kind,
      name: def.name || INTERACTABLE_NAMES[kind],
      x: Math.round(best.x),
      y: Math.round(best.y),
      baseCost: def.baseCost ?? INTERACTABLE_BASE_COSTS[kind],
      price: def.baseCost ?? INTERACTABLE_BASE_COSTS[kind],
      uses: 0,
      wins: 0,
      opened: false,
      affordable: false,
      pausesCombat: kind === INTERACTABLE_KINDS.MULTISHOP || kind === INTERACTABLE_KINDS.SHRINE_CARD,
    });
  }
  return placed;
}

export function createCombatForStage(W, stage) {
  const run = W.state.run;
  const cfg = stageConfigFor(stage, run.maxStages);
  const diff = difficultyPreset(run.difficulty);
  const D = currentDifficultyCoeff(W);
  const liveCap = computeEnemyCap(cfg.cap, run.difficulty, D);
  const scaledKillGoal = Math.max(cfg.killGoal, Math.round(cfg.killGoal * (diff.killGoalMult || 1)));
  const prev = W.state.combat || {};
  const c = {
    active: true,
    paused: false,
    speed: prev.speed || W.state.settings.speed || 1,
    autoMove: prev.autoMove != null ? prev.autoMove : !!W.state.settings.autoMoveDefault,
    arenaW: ARENA_WIDTH,
    arenaH: ARENA_HEIGHT,
    stage,
    stageConfig: cfg,
    enemyCap: liveCap,
    time: 0,
    difficultyCoeff: D,
    player: {
      x: PLAYER_START.x,
      y: PLAYER_START.y,
      r: PLAYER_RADIUS,
      radius: PLAYER_RADIUS,
      vx: 0,
      vy: 0,
      facing: -Math.PI / 2,
      facingAngle: -Math.PI / 2,
      aim: -Math.PI / 2,
      aimAngle: -Math.PI / 2,
      hp: run.hp,
      maxHp: run.maxHp,
      shield: run.shield,
      invulnSec: 1.0,
      hitFlash: 0,
      weaponCd: 0.4,
      moving: false,
      statuses: {},
    },
    enemies: [],
    projectiles: [],
    constructs: [],
    coins: [],
    interactables: [],
    portal: { x: PORTAL_POS.x, y: PORTAL_POS.y, state: PORTAL_STATES.DORMANT, radius: PORTAL_INTERACT_RADIUS },
    telegraphs: [],
    vfxEvents: [],
    cardFlightEvents: [],
    synergyPulses: [],
    pendingPauseChoice: null,
    killsThisStage: 0,
    killGoal: scaledKillGoal,
    bossSpawned: false,
    bossDead: false,
    bossId: cfg.boss || null,
    bossEnemyId: null,
    boss: null,
    buffs: [],
    activeBuffs: [],
    deckState: null,
    spawnTimer: 0,
    prompt: null,
    pendingDefeat: false,
    exitRequested: false,
    result: null,
  };
  W.state.combat = c;
  W.rt.triggerState = {};
  W.rt.lastHitTargetId = null;
  W.rt.castsThisFrame = 0;
  W.rt.echoDepth = 0;
  W.rt.hookDepth = 0;
  W.rt.readySeq = 0;
  W.rt.buffs = [];
  refreshStats(W);
  c.interactables = placeInteractables(W, cfg);
  updatePrices(W);
  initDeckForStage(W);
  // initial wave scales with difficulty & stage
  const initial = Math.min(liveCap, Math.round((5 + Math.floor(stage / 2)) * (diff.enemyCountMult || 1)));
  for (let i = 0; i < initial; i += 1) spawnNormalEnemy(W);
  W.fire('onStageStart', { stage });
  processHand(W);
  return c;
}

// ---------------------------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------------------------
function enemyTemplate(W, id) {
  const base = ENEMY_DEFAULTS[id] || ENEMY_DEFAULTS.melee_grunt;
  const tpl = (W.data.enemyMap && W.data.enemyMap[id]) || {};
  return { id, ...base, ...tpl };
}

function enemyScaling(W) {
  const run = W.state.run;
  const c = W.state.combat;
  const diff = difficultyPreset(run.difficulty);
  const D = currentDifficultyCoeff(W);
  const extra = Math.max(0, D - (run.difficulty || 1));
  return {
    hp: c.stageConfig.hpMult * diff.enemyHpMult * (1 + 0.22 * extra),
    dmg: c.stageConfig.dmgMult * diff.enemyDmgMult * (1 + 0.12 * extra),
    gold: 1 + 0.2 * Math.max(0, D - 1),
    eliteChance: diff.eliteChance + 0.006 * (c.stage - 1),
  };
}

function randomSpawnPoint(W, minDist = 420) {
  const c = W.state.combat;
  const rng = W.rng.combat;
  const p = c.player;
  for (let i = 0; i < 30; i += 1) {
    const edge = rng.int(0, 3);
    let x;
    let y;
    if (edge === 0) { x = rng.range(30, ARENA_WIDTH - 30); y = rng.range(30, 120); }
    else if (edge === 1) { x = rng.range(30, ARENA_WIDTH - 30); y = rng.range(ARENA_HEIGHT - 120, ARENA_HEIGHT - 30); }
    else if (edge === 2) { x = rng.range(30, 140); y = rng.range(30, ARENA_HEIGHT - 30); }
    else { x = rng.range(ARENA_WIDTH - 140, ARENA_WIDTH - 30); y = rng.range(30, ARENA_HEIGHT - 30); }
    if (dist2(x, y, p.x, p.y) >= minDist * minDist) return { x, y };
  }
  // fallback: opposite side of player
  return { x: p.x < ARENA_WIDTH / 2 ? ARENA_WIDTH - 60 : 60, y: p.y < ARENA_HEIGHT / 2 ? ARENA_HEIGHT - 60 : 60 };
}

export function spawnEnemy(W, templateId, opts = {}) {
  const c = W.state.combat;
  const tpl = enemyTemplate(W, templateId);
  const sc = enemyScaling(W);
  const pos = opts.x != null ? { x: opts.x, y: opts.y } : randomSpawnPoint(W);
  const isBoss = !!(opts.isBoss || tpl.isBoss || tpl.behavior === 'boss');
  let hpMult = sc.hp * (isBoss ? BOSS_HP_GLOBAL : ENEMY_HP_GLOBAL);
  let dmgMult = sc.dmg * ENEMY_DMG_GLOBAL;
  let speedMult = 1;
  let intervalMult = 1;
  let armorFlat = 0;
  const affixes = [];
  const affixIds = [];
  if (isBoss) affixIds.push(...(tpl.guaranteedAffixes || []));
  if (opts.elite) {
    const pool = (W.data.affixes || []).filter((a) => !a.bossOnly);
    const n = c.stage >= 6 ? 2 : 1;
    for (const a of W.rng.combat.sample(pool, n)) affixIds.push(a.id);
    hpMult *= 2.6;
    dmgMult *= 1.3;
  }
  for (const aid of affixIds) {
    const a = W.data.affixMap && W.data.affixMap[aid];
    if (!a) continue;
    affixes.push(a);
    hpMult *= a.hpMult || 1;
    dmgMult *= a.dmgMult || 1;
    speedMult *= a.speedMult || 1;
    intervalMult *= a.intervalMult || 1;
    armorFlat += a.armorFlat || 0;
  }
  const maxHp = Math.round((tpl.hp || 40) * hpMult);
  const rad = Math.round((tpl.radius || 14) * (opts.elite ? 1.25 : 1));
  const e = {
    id: nextId(W, 'm'),
    templateId: tpl.id,
    name: tpl.name || tpl.id,
    title: tpl.title,
    behavior: tpl.behavior || 'melee',
    color: tpl.color,
    x: pos.x,
    y: pos.y,
    r: rad,
    radius: rad,
    hp: maxHp,
    maxHp,
    dmg: (tpl.damage || 8) * dmgMult,
    speed: (tpl.speed || 90) * speedMult,
    armor: (tpl.armor || 0) + armorFlat + (opts.elite ? 6 : 0),
    magicResist: (tpl.magicResist || 0) + (opts.elite ? 6 : 0),
    xp: (tpl.xp || 6) * (opts.elite ? 2 : 1),
    gold: opts.isAdd ? 0 : Math.max(1, Math.round((tpl.gold || 4) * sc.gold * (opts.elite ? 3 : 1))),
    rangePx: tpl.rangePx || 30,
    preferredRangePx: tpl.preferredRangePx || Math.max(160, (tpl.rangePx || 300) * 0.8),
    attackIntervalSec: (tpl.attackIntervalSec || 1.2) * intervalMult,
    projectileSpeed: tpl.projectileSpeed || 250,
    projectileRadius: tpl.projectileRadius || 6,
    elite: !!opts.elite,
    isElite: !!opts.elite,
    isBoss,
    isAdd: !!opts.isAdd,
    affixes: affixes.map((a) => a.id),
    affixLabels: affixes.map((a) => a.shortLabel || a.name),
    statuses: {},
    atkCd: 0.6 + W.rng.combat.range(0, 0.6),
    spawnSec: isBoss ? 1.2 : 0.45,
    hitFlash: 0,
    kbx: 0,
    kby: 0,
    dotTimer: 0,
    injectCd: 0,
    novaCd: 3,
    dashSec: 0,
    dashCd: 2 + W.rng.combat.range(0, 2),
    slamCd: 2.5,
    phase: 1,
    phases: tpl.phases || [0.6, 0.3],
    invulnSec: 0,
    skills: isBoss ? (tpl.skills || DEFAULT_BOSS_SKILLS[tpl.id] || []).map((s) => ({ ...s, cd: (s.cooldownSec || 5) * 0.6 })) : [],
    spiral: null,
    dead: false,
  };
  c.enemies.push(e);
  if (isBoss) {
    c.bossEnemyId = e.id;
    W.pushVfx({ kind: 'boss_summon', x: e.x, y: e.y, bossId: e.templateId });
  }
  return e;
}

function pickNormalTemplate(W) {
  const c = W.state.combat;
  const list = (W.data.enemies && W.data.enemies.length ? W.data.enemies : Object.keys(ENEMY_DEFAULTS).map((id) => ({ id, ...ENEMY_DEFAULTS[id] })))
    .filter((e) => !(e.isBoss || e.behavior === 'boss'))
    .filter((e) => (e.minStage || 1) <= c.stage);
  return W.rng.combat.weighted(list.map((e) => ({ value: e.id, weight: e.weight || 10 }))) || 'melee_grunt';
}

function spawnNormalEnemy(W, anchorPos = null) {
  const sc = enemyScaling(W);
  const elite = W.rng.combat.chance(sc.eliteChance);
  let opts = { elite };
  if (anchorPos) {
    const ang = W.rng.combat.range(0, Math.PI * 2);
    const dist = W.rng.combat.range(24, 64);
    opts.x = clamp(anchorPos.x + Math.cos(ang) * dist, 30, ARENA_WIDTH - 30);
    opts.y = clamp(anchorPos.y + Math.sin(ang) * dist, 30, ARENA_HEIGHT - 30);
  }
  return spawnEnemy(W, pickNormalTemplate(W), opts);
}

function normalAliveCount(c) {
  let n = 0;
  for (const e of c.enemies) if (!e.dead && !e.isBoss && !e.isAdd) n += 1;
  return n;
}

function updateSpawning(W, dt) {
  const c = W.state.combat;
  const run = W.state.run;
  const D = currentDifficultyCoeff(W);
  let cap = computeEnemyCap(c.stageConfig.cap, run.difficulty, D);
  if (c.portal.state === PORTAL_STATES.BOSS_ACTIVE) cap = Math.ceil(cap * 0.45);
  if (c.portal.state === PORTAL_STATES.PORTAL_OPEN) cap = Math.ceil(cap * 0.65);
  c.enemyCap = cap;
  const { intervalSec, batchSize } = computeSpawnParams(run.difficulty, D);
  const alive = normalAliveCount(c);
  if (alive >= cap) {
    c.spawnTimer = Math.min(c.spawnTimer, intervalSec);
    return;
  }
  c.spawnTimer -= dt;
  if (c.spawnTimer <= 0) {
    c.spawnTimer += intervalSec;
    if (c.spawnTimer < 0) c.spawnTimer = 0;
    const toSpawn = Math.min(batchSize, cap - alive);
    const first = spawnNormalEnemy(W);
    const anchor = first ? { x: first.x, y: first.y } : null;
    for (let i = 1; i < toSpawn; i += 1) {
      spawnNormalEnemy(W, anchor);
    }
  }
}

function fireEnemyBullet(W, e, angle, speed, opts = {}) {
  const c = W.state.combat;
  const r = opts.r || e.projectileRadius || 6;
  const track = opts.track || 'magic';
  c.projectiles.push({
    id: nextId(W, 'p'),
    side: 'enemy',
    team: 'enemy',
    isEnemy: true,
    kind: opts.kind || 'bullet',
    x: e.x + Math.cos(angle) * (e.r + 4),
    y: e.y + Math.sin(angle) * (e.r + 4),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    r,
    radius: r,
    dmg: opts.dmg != null ? opts.dmg : e.dmg,
    track,
    damageTrack: track,
    life: opts.life || 4,
    ownerId: e.id,
    inject: opts.inject || null,
  });
}

function addTelegraph(W, tg) {
  const c = W.state.combat;
  const t = { id: nextId(W, 't'), t: 0, color: 'red', ...tg };
  c.telegraphs.push(t);
  return t;
}

function tryInject(W, e) {
  if (!e || e.injectCd > 0) return;
  for (const aid of e.affixes) {
    const a = W.data.affixMap && W.data.affixMap[aid];
    if (!a || !a.injectCardId) continue;
    if (W.rng.combat.chance(a.injectChance ?? 0.5)) {
      addStatusCardsToDiscard(W, a.injectCardId, 1, aid);
      e.injectCd = a.injectCooldownSec || 6;
      return;
    }
  }
}

function onEnemyHitPlayer(W, e, dealt) {
  if (!e || !(dealt > 0)) return;
  tryInject(W, e);
  for (const aid of e.affixes) {
    const a = W.data.affixMap && W.data.affixMap[aid];
    if (a && a.lifestealPct) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * a.lifestealPct);
  }
}

function enemySpeedMult(e) {
  if (e.statuses.freeze) return 0;
  const chill = e.statuses.chill ? e.statuses.chill.stacks : 0;
  return Math.max(0.4, 1 - chill * 0.1);
}

function moveToward(e, tx, ty, speed, dt) {
  const dx = tx - e.x;
  const dy = ty - e.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  e.x += (dx / d) * speed * dt;
  e.y += (dy / d) * speed * dt;
  return d;
}

function updateBoss(W, e, dt) {
  const c = W.state.combat;
  const p = c.player;
  // phase transitions at 60% / 30%
  const ratio = e.hp / e.maxHp;
  const thresholds = e.phases || [0.6, 0.3];
  const targetPhase = 1 + thresholds.filter((t) => ratio <= t).length;
  if (targetPhase > e.phase) {
    e.phase = targetPhase;
    e.invulnSec = 0.8;
    c.telegraphs = c.telegraphs.filter((t) => t.ownerId !== e.id);
    W.pushVfx({ kind: 'boss_phase', x: e.x, y: e.y, phase: e.phase, bossId: e.templateId });
    W.toast({ kind: 'boss', title: `${e.name} · 第 ${e.phase} 阶段`, text: e.phase >= 3 ? '首领狂暴！召唤援军并加速施法' : '首领进入强化阶段，攻势加剧' });
    if (e.phase >= 3) {
      for (let i = 0; i < 3; i += 1) {
        const a = (Math.PI * 2 * i) / 3;
        spawnEnemy(W, i === 0 ? 'tank_golem' : 'fast_stalker', { x: clamp(e.x + Math.cos(a) * 120, 40, ARENA_WIDTH - 40), y: clamp(e.y + Math.sin(a) * 120, 40, ARENA_HEIGHT - 40), isAdd: true });
      }
    }
  }
  const cdMult = e.phase === 1 ? 1 : e.phase === 2 ? 0.8 : 0.65;
  const speed = e.speed * enemySpeedMult(e) * (e.phase >= 3 ? 1.15 : 1);
  const d = Math.sqrt(dist2(e.x, e.y, p.x, p.y));
  const ranged = e.templateId === 'boss_10';

  // Movement (paused while dashing)
  if (e.dashSec > 0) {
    e.dashSec -= dt;
    e.x += e.dashVx * dt;
    e.y += e.dashVy * dt;
  } else if (ranged) {
    const want = 300;
    if (d > want + 40) moveToward(e, p.x, p.y, speed, dt);
    else if (d < want - 60) moveToward(e, e.x - (p.x - e.x), e.y - (p.y - e.y), speed * 0.8, dt);
    else {
      // strafe
      const ang = Math.atan2(e.y - p.y, e.x - p.x) + 0.6 * dt;
      e.x = p.x + Math.cos(ang) * d;
      e.y = p.y + Math.sin(ang) * d;
    }
  } else if (d > e.r + p.r + 6) {
    moveToward(e, p.x, p.y, speed, dt);
  }
  // Contact damage
  if (d < e.r + p.r + 4 && e.atkCd <= 0) {
    const dealt = damagePlayer(W, e.dmg * 0.8, { track: 'physical', enemy: e, source: e.templateId });
    onEnemyHitPlayer(W, e, dealt);
    e.atkCd = 0.9;
  }
  // Basic aimed fan
  e.basicCd = (e.basicCd ?? e.attackIntervalSec) - dt;
  if (e.basicCd <= 0) {
    e.basicCd = e.attackIntervalSec * cdMult;
    const n = ranged ? 5 : 3;
    const spread = ranged ? 0.5 : 0.36;
    const base = Math.atan2(p.y - e.y, p.x - e.x);
    for (let i = 0; i < n; i += 1) {
      const a = base + (i - (n - 1) / 2) * (spread / Math.max(1, n - 1)) * 2;
      fireEnemyBullet(W, e, a, e.projectileSpeed, { dmg: e.dmg * 0.55, r: e.projectileRadius || 8 });
    }
  }
  // Spiral emitter
  if (e.spiral) {
    e.spiral.t -= dt;
    e.spiral.acc += dt;
    while (e.spiral.acc >= 0.09) {
      e.spiral.acc -= 0.09;
      e.spiral.ang += 0.42;
      const arms = e.phase >= 2 ? 3 : 2;
      for (let k = 0; k < arms; k += 1) {
        fireEnemyBullet(W, e, e.spiral.ang + (Math.PI * 2 * k) / arms, e.projectileSpeed * 0.75, { dmg: e.dmg * 0.45, r: 7 });
      }
    }
    if (e.spiral.t <= 0) e.spiral = null;
  }
  // Skills
  for (const s of e.skills) {
    s.cd -= dt;
    if (s.cd > 0) continue;
    s.cd = (s.cooldownSec || 5) * cdMult;
    const tSec = s.telegraphSec || 0.9;
    switch (s.id) {
      case 'radial_volley':
        addTelegraph(W, { kind: 'circle', x: e.x, y: e.y, r: e.r + 40, dur: tSec, dmg: 0, ownerId: e.id, follow: true, action: { type: 'radial', count: (s.projectiles || 10) + (e.phase - 1) * 4 } });
        break;
      case 'molten_slam': {
        const spots = e.phase >= 3 ? 3 : e.phase >= 2 ? 2 : 1;
        for (let k = 0; k < spots; k += 1) {
          const ox = k === 0 ? 0 : W.rng.combat.range(-160, 160);
          const oy = k === 0 ? 0 : W.rng.combat.range(-160, 160);
          addTelegraph(W, { kind: 'circle', x: clamp(p.x + ox, 20, ARENA_WIDTH - 20), y: clamp(p.y + oy, 20, ARENA_HEIGHT - 20), r: s.radiusPx || 145, dur: tSec + k * 0.15, dmg: e.dmg * 1.5, track: 'magic', ownerId: e.id, inject: e.phase >= 2 ? s.injectCardId : null });
        }
        break;
      }
      case 'spiral_barrage':
        addTelegraph(W, { kind: 'circle', x: e.x, y: e.y, r: e.r + 50, dur: tSec, dmg: 0, ownerId: e.id, follow: true, action: { type: 'spiral', duration: 1.4 + 0.3 * e.phase } });
        break;
      case 'eclipse_nova': {
        const spots = e.phase >= 3 ? 3 : e.phase >= 2 ? 2 : 1;
        for (let k = 0; k < spots; k += 1) {
          const ox = k === 0 ? 0 : W.rng.combat.range(-200, 200);
          const oy = k === 0 ? 0 : W.rng.combat.range(-200, 200);
          addTelegraph(W, { kind: 'circle', x: clamp(p.x + ox, 20, ARENA_WIDTH - 20), y: clamp(p.y + oy, 20, ARENA_HEIGHT - 20), r: s.radiusPx || 185, dur: tSec + k * 0.2, dmg: e.dmg * 1.4, track: 'magic', ownerId: e.id, inject: e.phase >= 2 ? s.injectCardId : null });
        }
        break;
      }
      case 'dash_cleave':
      default: {
        const ang = Math.atan2(p.y - e.y, p.x - e.x);
        const len = 560;
        const x2 = clamp(e.x + Math.cos(ang) * len, 30, ARENA_WIDTH - 30);
        const y2 = clamp(e.y + Math.sin(ang) * len, 30, ARENA_HEIGHT - 30);
        addTelegraph(W, { kind: 'line', x: e.x, y: e.y, x2, y2, width: (s.radiusPx || 70) * 1.2, dur: tSec, dmg: e.dmg * 1.6, track: 'physical', ownerId: e.id, action: { type: 'dash' } });
        break;
      }
    }
  }
}

function updateEnemies(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  for (const e of c.enemies) {
    if (e.dead) continue;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.injectCd > 0) e.injectCd -= dt;
    if (e.invulnSec > 0) e.invulnSec -= dt;
    // Statuses & DoTs
    e.dotTimer += dt;
    const tick = e.dotTimer >= 0.5;
    if (tick) e.dotTimer -= 0.5;
    for (const [sid, st] of Object.entries(e.statuses)) {
      st.t -= dt;
      const def = STATUS_DEFS[sid];
      if (tick && def && def.dotStat) {
        const amount = st.stacks * def.dotCoeff * getStat(W, def.dotStat) * 0.5;
        dealDamage(W, e, { amount, track: def.track, kind: 'dot', canCrit: false, noTriggers: true });
        if (e.dead) break;
      }
      if (st.t <= 0) delete e.statuses[sid];
    }
    if (e.dead) continue;
    if (e.spawnSec > 0) {
      e.spawnSec -= dt;
      continue;
    }
    if (e.atkCd > 0) e.atkCd -= dt;
    // knockback
    if (e.kbx || e.kby) {
      e.x += e.kbx * dt;
      e.y += e.kby * dt;
      const decay = Math.exp(-10 * dt);
      e.kbx *= decay;
      e.kby *= decay;
      if (Math.abs(e.kbx) < 2 && Math.abs(e.kby) < 2) { e.kbx = 0; e.kby = 0; }
    }
    // Elite frost nova affix
    if (e.affixes.includes('affix_frost_nova')) {
      e.novaCd -= dt;
      if (e.novaCd <= 0) {
        const a = W.data.affixMap && W.data.affixMap.affix_frost_nova;
        e.novaCd = (a && a.novaIntervalSec) || 6.5;
        addTelegraph(W, { kind: 'circle', x: e.x, y: e.y, r: (a && a.novaRadiusPx) || 130, dur: 1.0, dmg: e.dmg * 0.6, track: 'magic', ownerId: e.id, follow: true, playerStatus: 'chill' });
      }
    }
    if (e.isBoss) {
      updateBoss(W, e, dt);
      continue;
    }
    const spMult = enemySpeedMult(e);
    const d = Math.sqrt(dist2(e.x, e.y, p.x, p.y));
    switch (e.behavior) {
      case 'ranged': {
        if (d > e.preferredRangePx + 30) moveToward(e, p.x, p.y, e.speed * spMult, dt);
        else if (d < e.preferredRangePx - 60) moveToward(e, 2 * e.x - p.x, 2 * e.y - p.y, e.speed * spMult * 0.7, dt);
        if (d <= e.rangePx + 40 && e.atkCd <= 0) {
          e.atkCd = e.attackIntervalSec;
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          fireEnemyBullet(W, e, a, e.projectileSpeed, { dmg: e.dmg, track: 'magic' });
          if (e.elite) {
            fireEnemyBullet(W, e, a - 0.25, e.projectileSpeed, { dmg: e.dmg * 0.7 });
            fireEnemyBullet(W, e, a + 0.25, e.projectileSpeed, { dmg: e.dmg * 0.7 });
          }
        }
        break;
      }
      case 'stalker': {
        e.dashCd -= dt;
        if (e.dashSec > 0) {
          e.dashSec -= dt;
          e.x += e.dashVx * dt;
          e.y += e.dashVy * dt;
        } else if (e.dashCd <= 0 && d < 280 && d > 80) {
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          e.dashVx = Math.cos(a) * e.speed * 2.8;
          e.dashVy = Math.sin(a) * e.speed * 2.8;
          e.dashSec = 0.32;
          e.dashCd = 3.2;
        } else {
          moveToward(e, p.x, p.y, e.speed * spMult, dt);
        }
        break;
      }
      case 'golem': {
        e.slamCd -= dt;
        if (d < 130 && e.slamCd <= 0) {
          e.slamCd = 4.5;
          addTelegraph(W, { kind: 'circle', x: e.x, y: e.y, r: 100, dur: 0.95, dmg: e.dmg * 1.3, track: 'physical', ownerId: e.id });
        } else if (d > e.r + p.r) {
          moveToward(e, p.x, p.y, e.speed * spMult, dt);
        }
        break;
      }
      case 'melee':
      default:
        if (d > e.r + p.r) moveToward(e, p.x, p.y, e.speed * spMult, dt);
        break;
    }
    // Contact damage for melee-type enemies
    if (e.behavior !== 'ranged' && d < e.r + p.r + 4 && e.atkCd <= 0) {
      const dealt = damagePlayer(W, e.dmg, { track: 'physical', enemy: e, source: e.templateId });
      onEnemyHitPlayer(W, e, dealt);
      e.atkCd = e.attackIntervalSec;
    }
  }
  // Separation (soft collision between enemies)
  const list = c.enemies.filter((e) => !e.dead);
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j += 1) {
      const b = list[j];
      const rr = a.r + b.r;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0 && d2 < rr * rr) {
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        const nx = dx / d;
        const ny = dy / d;
        const wa = a.isBoss ? 0.1 : 1;
        const wb = b.isBoss ? 0.1 : 1;
        a.x -= nx * push * wa;
        a.y -= ny * push * wa;
        b.x += nx * push * wb;
        b.y += ny * push * wb;
      }
    }
  }
  for (const e of list) {
    e.x = clamp(e.x, e.r, ARENA_WIDTH - e.r);
    e.y = clamp(e.y, e.r, ARENA_HEIGHT - e.r);
  }
  // Boss HUD summary
  const boss = c.bossEnemyId ? c.enemies.find((e) => e.id === c.bossEnemyId) : null;
  c.boss = boss
    ? { id: boss.id, templateId: boss.templateId, name: boss.name, title: boss.title, hp: Math.max(0, boss.hp), maxHp: boss.maxHp, phase: boss.phase, phases: boss.phases, dead: !!boss.dead }
    : c.boss && c.bossDead ? { ...c.boss, hp: 0, dead: true } : null;
}

// ---------------------------------------------------------------------------------------------
// Telegraphs
// ---------------------------------------------------------------------------------------------
function pointSegDist2(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
  return dist2(px, py, x1 + t * dx, y1 + t * dy);
}

function updateTelegraphs(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  const keep = [];
  for (const tg of c.telegraphs) {
    const owner = tg.ownerId ? c.enemies.find((e) => e.id === tg.ownerId) : null;
    if (tg.ownerId && (!owner || owner.dead)) continue;
    if (tg.follow && owner) { tg.x = owner.x; tg.y = owner.y; }
    tg.t += dt;
    tg.progress = Math.min(1, tg.t / tg.dur);
    if (tg.t < tg.dur) {
      keep.push(tg);
      continue;
    }
    // resolve
    let inside = false;
    if (tg.kind === 'circle') inside = dist2(p.x, p.y, tg.x, tg.y) <= (tg.r + p.r) ** 2;
    else if (tg.kind === 'line') inside = pointSegDist2(p.x, p.y, tg.x, tg.y, tg.x2, tg.y2) <= (tg.width / 2 + p.r) ** 2;
    if (inside && tg.dmg > 0) {
      const dealt = damagePlayer(W, tg.dmg, { track: tg.track || 'magic', enemy: owner, source: 'telegraph', ignoreInvuln: true });
      if (dealt > 0 && tg.inject) addStatusCardsToDiscard(W, tg.inject, 1, owner ? owner.templateId : 'boss');
      else if (dealt > 0 && owner) onEnemyHitPlayer(W, owner, dealt);
    }
    if (inside && tg.playerStatus) p.statuses[tg.playerStatus] = { t: 2.5 };
    W.pushVfx({ kind: 'telegraph_burst', x: tg.x, y: tg.y, x2: tg.x2, y2: tg.y2, r: tg.r, shape: tg.kind, width: tg.width });
    if (tg.action && owner) {
      if (tg.action.type === 'radial') {
        const n = tg.action.count || 10;
        const off = W.rng.combat.range(0, Math.PI);
        for (let i = 0; i < n; i += 1) fireEnemyBullet(W, owner, off + (Math.PI * 2 * i) / n, owner.projectileSpeed, { dmg: owner.dmg * 0.6, r: 8 });
      } else if (tg.action.type === 'spiral') {
        owner.spiral = { t: tg.action.duration || 1.6, acc: 0, ang: W.rng.combat.range(0, Math.PI * 2) };
      } else if (tg.action.type === 'dash') {
        const dur = 0.25;
        owner.dashVx = (tg.x2 - owner.x) / dur;
        owner.dashVy = (tg.y2 - owner.y) / dur;
        owner.dashSec = dur;
      }
    }
  }
  c.telegraphs = keep;
}

// ---------------------------------------------------------------------------------------------
// Player: movement, autoMove AI, weapon
// ---------------------------------------------------------------------------------------------
function autoMoveVector(W) {
  const c = W.state.combat;
  const p = c.player;
  const run = W.state.run;
  let fx = 0;
  let fy = 0;
  // Goal selection
  let goal = null;
  if (c.portal.state === PORTAL_STATES.PORTAL_OPEN || c.portal.state === PORTAL_STATES.SUMMON_READY) {
    goal = { x: c.portal.x, y: c.portal.y, stop: 20 };
  } else {
    let best = null;
    let bestD = Infinity;
    for (const it of c.interactables) {
      if (it.opened || it.price > run.gold) continue;
      const d = dist2(p.x, p.y, it.x, it.y);
      if (d < bestD) { bestD = d; best = it; }
    }
    if (best) goal = { x: best.x, y: best.y, stop: 12 };
  }
  if (!goal) {
    let bestCoin = null;
    let bd = 380 * 380;
    for (const co of c.coins) {
      const d = dist2(p.x, p.y, co.x, co.y);
      if (d < bd) { bd = d; bestCoin = co; }
    }
    if (bestCoin) goal = { x: bestCoin.x, y: bestCoin.y, stop: 0 };
  }
  if (!goal) {
    // kite around the arena on a wide orbit
    const ang = c.time * 0.35;
    goal = { x: ARENA_WIDTH / 2 + Math.cos(ang) * 420, y: ARENA_HEIGHT / 2 + Math.sin(ang) * 260, stop: 0, weak: true };
  }
  {
    const dx = goal.x - p.x;
    const dy = goal.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d > goal.stop) {
      const w = goal.weak ? 0.6 : 1.2;
      fx += (dx / d) * w;
      fy += (dy / d) * w;
    }
  }
  // Danger avoidance: enemies
  for (const e of c.enemies) {
    if (e.dead) continue;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const R = 150 + e.r + (e.isBoss ? 120 : 0);
    if (d < R) {
      const w = ((R - d) / R) * (e.isBoss ? 3 : 1.6);
      fx += (dx / d) * w;
      fy += (dy / d) * w;
    }
  }
  // enemy bullets
  for (const pr of c.projectiles) {
    if (pr.side !== 'enemy') continue;
    const dx = p.x - pr.x;
    const dy = p.y - pr.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d > 150) continue;
    const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy) || 1;
    const approaching = (dx * pr.vx + dy * pr.vy) / (d * sp);
    if (approaching < 0.3) continue;
    // move perpendicular to bullet velocity, away side
    let px = -pr.vy / sp;
    let py = pr.vx / sp;
    if (px * dx + py * dy < 0) { px = -px; py = -py; }
    const w = ((150 - d) / 150) * 2.4;
    fx += px * w;
    fy += py * w;
  }
  // telegraphs
  for (const tg of c.telegraphs) {
    if (!(tg.dmg > 0) && !tg.playerStatus) continue;
    if (tg.kind === 'circle') {
      const dx = p.x - tg.x;
      const dy = p.y - tg.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const R = tg.r + p.r + 30;
      if (d < R) {
        const w = 4 * (1 - d / R) + 1.5;
        fx += (dx / d) * w;
        fy += (dy / d) * w;
      }
    } else if (tg.kind === 'line') {
      const lx = tg.x2 - tg.x;
      const ly = tg.y2 - tg.y;
      const l = Math.sqrt(lx * lx + ly * ly) || 1;
      const d2l = pointSegDist2(p.x, p.y, tg.x, tg.y, tg.x2, tg.y2);
      const R = tg.width / 2 + p.r + 30;
      if (d2l < R * R) {
        let nx = -ly / l;
        let ny = lx / l;
        if (nx * (p.x - tg.x) + ny * (p.y - tg.y) < 0) { nx = -nx; ny = -ny; }
        fx += nx * 4.5;
        fy += ny * 4.5;
      }
    }
  }
  // walls
  const m = 90;
  if (p.x < m) fx += (m - p.x) / m * 2;
  if (p.x > ARENA_WIDTH - m) fx -= (p.x - (ARENA_WIDTH - m)) / m * 2;
  if (p.y < m) fy += (m - p.y) / m * 2;
  if (p.y > ARENA_HEIGHT - m) fy -= (p.y - (ARENA_HEIGHT - m)) / m * 2;
  const len = Math.sqrt(fx * fx + fy * fy);
  if (len < 0.05) return { x: 0, y: 0 };
  return { x: fx / len, y: fy / len };
}

function updatePlayer(W, dt, input) {
  const c = W.state.combat;
  const p = c.player;
  if (p.invulnSec > 0) p.invulnSec -= dt;
  if (p.hitFlash > 0) p.hitFlash -= dt;
  for (const [k, st] of Object.entries(p.statuses)) {
    st.t -= dt;
    if (st.t <= 0) delete p.statuses[k];
  }
  let mv;
  const manualX = Number(input.moveX) || 0;
  const manualY = Number(input.moveY) || 0;
  if (c.autoMove && !manualX && !manualY) mv = autoMoveVector(W);
  else {
    const len = Math.sqrt(manualX * manualX + manualY * manualY);
    mv = len > 1 ? { x: manualX / len, y: manualY / len } : { x: manualX, y: manualY };
  }
  const speed = getStat(W, 'moveSpeed') * (p.statuses.chill ? 0.7 : 1);
  p.vx = mv.x * speed;
  p.vy = mv.y * speed;
  p.moving = Math.abs(mv.x) + Math.abs(mv.y) > 0.01;
  p.x = clamp(p.x + p.vx * dt, p.r, ARENA_WIDTH - p.r);
  p.y = clamp(p.y + p.vy * dt, p.r, ARENA_HEIGHT - p.r);
  if (p.moving) {
    p.facing = Math.atan2(mv.y, mv.x);
    p.facingAngle = p.facing;
  }
}

function currentWeapon(W) {
  const run = W.state.run;
  return (W.data.weaponMap && W.data.weaponMap[run.weaponId]) || {
    id: 'wpn_default', kind: 'ranged', intervalSec: 0.6, rangePx: 420, coeff: 1, procCoeff: 1, projectileCount: 1, speedPxSec: 700, radiusPx: 6, spreadDeg: 8, pierce: 0, bounce: 0, bounceRangePx: 160, statKey: 'attackPower', damageTrack: 'physical', knockbackPx: 20,
  };
}

/** Weapon hit: damage + attackCharge to all hand slots + onWeaponHit/onCrit triggers. */
export function weaponHit(W, e, amount, w, chargeFactor = 1, from = null) {
  const c = W.state.combat;
  const fx = from ? from.x : c.player.x;
  const fy = from ? from.y : c.player.y;
  const res = dealDamage(W, e, { amount, track: w.damageTrack || 'physical', kind: 'weapon', source: w.id, fromX: fx, fromY: fy });
  W.rt.lastHitTargetId = e.dead ? W.rt.lastHitTargetId : e.id;
  // knockback
  if (!e.dead && w.knockbackPx) {
    const dx = e.x - fx;
    const dy = e.y - fy;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const resist = e.isBoss ? 0.08 : e.behavior === 'golem' ? 0.35 : e.elite ? 0.6 : 1;
    e.kbx += (dx / d) * w.knockbackPx * 6 * resist;
    e.kby += (dy / d) * w.knockbackPx * 6 * resist;
  }
  const loh = getStat(W, 'lifeOnHit');
  if (loh > 0) healPlayer(W, loh * (w.procCoeff ?? 1), 'lifeOnHit');
  W.fire('onWeaponHit', { target: e, damage: res.dmg, crit: res.crit, procCoeff: w.procCoeff ?? 1 });
  if (chargeFactor > 0) chargeHand(W, getStat(W, 'attackCharge') * (w.procCoeff ?? 1) * chargeFactor);
  return res;
}

function updateWeapon(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  const w = currentWeapon(W);
  p.weaponCd -= dt;
  if (p.weaponCd > 0) return;
  const range = (w.rangePx || 400) * (w.kind === 'melee' ? 1 + getStat(W, 'areaSizePct') : 1);
  const target = findNearestEnemy(W, p.x, p.y, range + 20);
  if (!target) {
    p.weaponCd = 0;
    return;
  }
  const cd = computeEffectiveCooldown(w.intervalSec || 0.6, 0, getStat(W, 'weaponHastePct')).finalSec;
  p.weaponCd += cd;
  if (p.weaponCd < 0) p.weaponCd = cd * 0.5;
  const rawWeaponAmt = getStat(W, w.statKey || 'attackPower') * (w.coeff ?? 1);
  const str = getStat(W, 'strength');
  const amount = rawWeaponAmt > 0 ? Math.max(1, rawWeaponAmt + str) : Math.max(0, rawWeaponAmt + str);
  const ang = Math.atan2(target.y - p.y, target.x - p.x);
  p.aim = ang;
  p.aimAngle = ang;
  if (w.kind === 'melee') {
    const arc = ((w.arcDeg || 120) * Math.PI) / 180;
    W.pushVfx({ kind: 'melee_arc', x: p.x, y: p.y, angle: ang, arc, r: range, weaponId: w.id });
    let hits = 0;
    for (const e of c.enemies) {
      if (e.dead) continue;
      const d = Math.sqrt(dist2(p.x, p.y, e.x, e.y));
      if (d > range + e.r) continue;
      let da = Math.atan2(e.y - p.y, e.x - p.x) - ang;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) > arc / 2 + Math.atan2(e.r, Math.max(1, d))) continue;
      weaponHit(W, e, amount, w, hits < 5 ? 1 : 0);
      hits += 1;
      if (!c.active) return;
    }
  } else {
    const count = Math.max(1, (w.projectileCount || 1) + Math.floor(getStat(W, 'projCountBonus')));
    const spread = ((w.spreadDeg || 8) * Math.PI) / 180;
    const speed = w.speedPxSec || 700;
    for (let i = 0; i < count; i += 1) {
      const a = count === 1 ? ang : ang + (i - (count - 1) / 2) * spread;
      const prRadius = w.radiusPx || 6;
      const prTrack = w.damageTrack || 'physical';
      c.projectiles.push({
        id: nextId(W, 'p'),
        side: 'player',
        team: 'player',
        isEnemy: false,
        kind: 'weapon',
        weaponId: w.id,
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: prRadius,
        radius: prRadius,
        dmg: amount,
        track: prTrack,
        damageTrack: prTrack,
        life: (range * 1.25) / speed,
        pierce: (w.pierce || 0) + Math.floor(getStat(W, 'pierceBonus')),
        bounce: (w.bounce || 0) + Math.floor(getStat(W, 'bounceBonus')),
        bounceRangePx: w.bounceRangePx || 180,
        hitIds: [],
        charged: false,
      });
    }
    W.pushVfx({ kind: 'weapon_fire', x: p.x, y: p.y, angle: ang, weaponId: w.id });
  }
}

// ---------------------------------------------------------------------------------------------
// Projectiles
// ---------------------------------------------------------------------------------------------
function updateProjectiles(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  const w = currentWeapon(W);
  const shields = c.constructs.filter((k) => k.kind === 'orbit_shield' && k.blockCount > 0);
  const out = [];
  for (const pr of c.projectiles) {
    if (!c.active) break;
    pr.life -= dt;
    if (pr.life <= 0) continue;
    if (pr.homing && pr.side === 'player') {
      let t = pr.targetId ? c.enemies.find((e) => e.id === pr.targetId && !e.dead) : null;
      if (!t) {
        t = findNearestEnemy(W, pr.x, pr.y, 700);
        pr.targetId = t ? t.id : null;
      }
      if (t) {
        const dx = t.x - pr.x;
        const dy = t.y - pr.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const sp = pr.speed || 520;
        const steer = Math.min(1, 7 * dt);
        pr.vx += ((dx / d) * sp - pr.vx) * steer;
        pr.vy += ((dy / d) * sp - pr.vy) * steer;
      }
    }
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    if (pr.x < -40 || pr.y < -40 || pr.x > ARENA_WIDTH + 40 || pr.y > ARENA_HEIGHT + 40) continue;
    let alive = true;
    if (pr.side === 'enemy') {
      for (const s of shields) {
        if (s.blockCount <= 0) continue;
        if (dist2(pr.x, pr.y, s.x, s.y) <= (pr.r + s.r + 4) ** 2) {
          s.blockCount -= 1;
          W.pushVfx({ kind: 'shield_block', x: s.x, y: s.y });
          alive = false;
          break;
        }
      }
      if (alive && dist2(pr.x, pr.y, p.x, p.y) <= (pr.r + p.r) ** 2) {
        const owner = pr.ownerId ? c.enemies.find((e) => e.id === pr.ownerId) : null;
        const dealt = damagePlayer(W, pr.dmg, { track: pr.track || 'magic', enemy: owner, source: 'bullet' });
        if (dealt > 0 && owner) onEnemyHitPlayer(W, owner, dealt);
        alive = false;
      }
    } else {
      for (const e of c.enemies) {
        if (e.dead || e.spawnSec > 0.3) continue;
        if (pr.hitIds.includes(e.id)) continue;
        if (dist2(pr.x, pr.y, e.x, e.y) > (pr.r + e.r) ** 2) continue;
        pr.hitIds.push(e.id);
        if (pr.kind === 'weapon') {
          weaponHit(W, e, pr.dmg, w, 1, { x: pr.x - pr.vx * 0.05, y: pr.y - pr.vy * 0.05 });
          pr.charged = true;
        } else if (pr.kind === 'summon_bolt') {
          dealDamage(W, e, { amount: pr.dmg, track: pr.track || 'magic', kind: 'summon', source: pr.sourceCardId || 'turret', sourceCardUid: pr.sourceCardUid, sourceCardId: pr.sourceCardId });
          W.fire('onSummonHit', { target: e, constructKind: 'turret' });
        } else {
          dealDamage(W, e, { amount: pr.dmg, track: pr.track || 'magic', kind: pr.dmgKind || 'proc', noTriggers: true });
        }
        if (pr.pierce > 0) {
          pr.pierce -= 1;
        } else if (pr.bounce > 0) {
          pr.bounce -= 1;
          const nxt = findNearestEnemy(W, pr.x, pr.y, pr.bounceRangePx || 180, new Set(pr.hitIds));
          if (nxt) {
            const sp = Math.sqrt(pr.vx * pr.vx + pr.vy * pr.vy);
            const dx = nxt.x - pr.x;
            const dy = nxt.y - pr.y;
            const d = Math.sqrt(dx * dx + dy * dy) || 1;
            pr.vx = (dx / d) * sp;
            pr.vy = (dy / d) * sp;
            pr.life = Math.max(pr.life, 0.6);
          } else alive = false;
        } else {
          alive = false;
        }
        break;
      }
    }
    if (alive) out.push(pr);
  }
  // keep any projectiles spawned during iteration (e.g. missiles from triggers)
  const known = new Set(c.projectiles.map((x) => x.id));
  const spawned = [];
  for (const pr of c.projectiles) if (!known.has(pr.id)) spawned.push(pr);
  c.projectiles = out.concat(spawned);
}

// ---------------------------------------------------------------------------------------------
// Constructs (friendly summons)
// ---------------------------------------------------------------------------------------------
function updateConstructs(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  const keep = [];
  for (const k of c.constructs) {
    k.remaining -= dt;
    if (k.remaining <= 0 || (k.kind === 'orbit_shield' && k.blockCount <= 0)) {
      W.pushVfx({ kind: 'summon_expire', x: k.x, y: k.y, summonKind: k.kind });
      continue;
    }
    keep.push(k);
    if (k.cd > 0) k.cd -= dt;
    const dmg = getStat(W, k.scaleStat || 'spellPower') * (k.coeff || 0);
    switch (k.kind) {
      case 'hunter': {
        let t = k.targetId ? c.enemies.find((e) => e.id === k.targetId && !e.dead) : null;
        if (!t || dist2(t.x, t.y, p.x, p.y) > (k.rangePx + 160) ** 2) {
          t = findNearestEnemy(W, p.x, p.y, k.rangePx + 60);
          k.targetId = t ? t.id : null;
        }
        if (t) {
          const d = moveToward(k, t.x, t.y, 300, 0) ;
          if (d > k.r + t.r + 4) moveToward(k, t.x, t.y, 300, dt);
          else if (k.cd <= 0) {
            k.cd = k.intervalSec || 0.8;
            dealDamage(W, t, { amount: dmg, track: 'physical', kind: 'summon', source: k.sourceCardId, sourceCardUid: k.sourceCardUid, sourceCardId: k.sourceCardId });
            W.pushVfx({ kind: 'summon_hit', x: t.x, y: t.y, summonKind: 'hunter' });
            W.fire('onSummonHit', { target: t, constructKind: 'hunter' });
          }
        } else {
          const ox = p.x + Math.cos(k.angle) * 50;
          const oy = p.y + Math.sin(k.angle) * 50;
          if (dist2(k.x, k.y, ox, oy) > 100) moveToward(k, ox, oy, 280, dt);
        }
        break;
      }
      case 'turret': {
        k.angle += 0.8 * dt;
        const tx = p.x + Math.cos(k.angle) * 56;
        const ty = p.y + Math.sin(k.angle) * 56;
        moveToward(k, tx, ty, Math.min(600, Math.sqrt(dist2(k.x, k.y, tx, ty)) * 6), dt);
        if (k.cd <= 0) {
          const t = findNearestEnemy(W, k.x, k.y, k.rangePx || 330);
          if (t) {
            k.cd = k.intervalSec || 0.8;
            const a = Math.atan2(t.y - k.y, t.x - k.x);
            c.projectiles.push({
              id: nextId(W, 'p'), side: 'player', team: 'player', isEnemy: false, kind: 'summon_bolt', x: k.x, y: k.y,
              vx: Math.cos(a) * 640, vy: Math.sin(a) * 640, r: 5, radius: 5, dmg, track: 'magic', damageTrack: 'magic', life: 1.2,
              pierce: 0, bounce: 0, hitIds: [], sourceCardId: k.sourceCardId, sourceCardUid: k.sourceCardUid,
            });
          }
        }
        break;
      }
      case 'orbit_shield': {
        k.angle += 2.4 * dt;
        k.x = p.x + Math.cos(k.angle) * k.orbitR;
        k.y = p.y + Math.sin(k.angle) * k.orbitR;
        break;
      }
      case 'orbit_blade': {
        k.angle += 3.6 * dt;
        k.x = p.x + Math.cos(k.angle) * k.orbitR;
        k.y = p.y + Math.sin(k.angle) * k.orbitR;
        for (const id of Object.keys(k.hitCd)) {
          k.hitCd[id] -= dt;
          if (k.hitCd[id] <= 0) delete k.hitCd[id];
        }
        for (const e of c.enemies) {
          if (e.dead || k.hitCd[e.id]) continue;
          if (dist2(k.x, k.y, e.x, e.y) > (k.r + e.r + 6) ** 2) continue;
          k.hitCd[e.id] = k.intervalSec || 0.45;
          dealDamage(W, e, { amount: dmg, track: 'physical', kind: 'summon', source: k.sourceCardId, sourceCardUid: k.sourceCardUid, sourceCardId: k.sourceCardId });
          W.fire('onSummonHit', { target: e, constructKind: 'orbit_blade' });
          if (!c.active) break;
        }
        break;
      }
      default:
        break;
    }
  }
  // keep constructs added during this update
  const ids = new Set(keep.map((k) => k.id));
  const removed = new Set(c.constructs.filter((k) => !ids.has(k.id) && (k.remaining <= 0 || (k.kind === 'orbit_shield' && k.blockCount <= 0))).map((k) => k.id));
  c.constructs = c.constructs.filter((k) => ids.has(k.id) || !removed.has(k.id));
  if (c.deckState && c.deckState.counters) c.deckState.counters.activeSummons = c.constructs.length;
}

// ---------------------------------------------------------------------------------------------
// Coins
// ---------------------------------------------------------------------------------------------
function updateCoins(W, dt) {
  const c = W.state.combat;
  const p = c.player;
  const pickR = getStat(W, 'pickupRadius');
  const keep = [];
  for (const co of c.coins) {
    co.age += dt;
    if (co.vx || co.vy) {
      co.x += co.vx * dt;
      co.y += co.vy * dt;
      const f = Math.exp(-5 * dt);
      co.vx *= f;
      co.vy *= f;
      if (Math.abs(co.vx) < 3 && Math.abs(co.vy) < 3) { co.vx = 0; co.vy = 0; }
    }
    const d2 = dist2(co.x, co.y, p.x, p.y);
    if (co.age > 0.25 && d2 <= pickR * pickR) {
      co.magnet = true;
    }
    if (co.magnet) {
      const d = Math.sqrt(d2) || 1;
      const sp = 520 + co.age * 200;
      const step = Math.min(d, sp * dt);
      co.x += ((p.x - co.x) / d) * step;
      co.y += ((p.y - co.y) / d) * step;
    }
    if (dist2(co.x, co.y, p.x, p.y) <= (p.r + 10) ** 2) {
      const g = grantGold(W, co.value);
      if (g > 0) W.pushVfx({ kind: 'coin_pickup', x: p.x, y: p.y, amount: g });
      continue;
    }
    keep.push(co);
  }
  c.coins = keep;
}

// ---------------------------------------------------------------------------------------------
// Interactables & teleporter
// ---------------------------------------------------------------------------------------------
export function updatePrices(W) {
  const c = W.state.combat;
  const D = currentDifficultyCoeff(W);
  c.difficultyCoeff = Math.round(D * 1000) / 1000;
  const gold = W.state.run.gold;
  for (const it of c.interactables) {
    const uses = it.kind === INTERACTABLE_KINDS.SHRINE_CHANCE ? it.uses : 0;
    it.price = computeInteractablePrice(it.baseCost, D, uses);
    it.affordable = !it.opened && gold >= it.price;
  }
}

export function findInteractTarget(W) {
  const c = W.state.combat;
  const p = c.player;
  let best = null;
  let bestD = Infinity;
  const pd = Math.sqrt(dist2(p.x, p.y, c.portal.x, c.portal.y));
  if (pd <= PORTAL_INTERACT_RADIUS && c.portal.state !== PORTAL_STATES.BOSS_ACTIVE) {
    best = { type: 'portal', ref: c.portal, dist: pd };
    bestD = pd;
  }
  for (const it of c.interactables) {
    if (it.opened) continue;
    const d = Math.sqrt(dist2(p.x, p.y, it.x, it.y));
    if (d <= CHEST_INTERACT_RADIUS && d < bestD) {
      bestD = d;
      best = { type: 'interactable', ref: it, dist: d };
    }
  }
  return best;
}

function updatePrompt(W) {
  const c = W.state.combat;
  const t = findInteractTarget(W);
  if (!t) {
    c.prompt = null;
    return;
  }
  if (t.type === 'portal') {
    const st = c.portal.state;
    c.prompt = {
      kind: 'portal',
      id: 'portal',
      x: c.portal.x,
      y: c.portal.y,
      state: st,
      label: st === PORTAL_STATES.PORTAL_OPEN ? '[F] 进入传送门' : st === PORTAL_STATES.SUMMON_READY ? '[F] 召唤首领' : `击杀进度 ${c.killsThisStage}/${c.killGoal}`,
      actionable: st === PORTAL_STATES.PORTAL_OPEN || st === PORTAL_STATES.SUMMON_READY,
      price: 0,
      affordable: true,
    };
  } else {
    const it = t.ref;
    c.prompt = {
      kind: it.kind,
      id: it.id,
      x: it.x,
      y: it.y,
      label: `[F] ${it.name} · ${it.price} 金`,
      actionable: true,
      price: it.price,
      affordable: W.state.run.gold >= it.price,
    };
  }
}

function payPrice(W, it) {
  const run = W.state.run;
  if (run.gold < it.price) {
    W.toast({ kind: 'deny', title: '金币不足', text: `${it.name} 需要 ${it.price} 金（当前 ${run.gold}）` });
    W.pushVfx({ kind: 'deny', x: it.x, y: it.y });
    return false;
  }
  run.gold -= it.price;
  run.report.goldSpent = (run.report.goldSpent || 0) + it.price;
  return true;
}

export function openInteractable(W, it) {
  const c = W.state.combat;
  const run = W.state.run;
  const rng = W.rng.interactable;
  const def = interactableDef(W, it.kind);
  updatePrices(W);
  if (it.opened) return false;
  if (!payPrice(W, it)) return false;
  run.report.chestsOpened += 1;
  switch (it.kind) {
    case INTERACTABLE_KINDS.CHEST_WHITE:
    case INTERACTABLE_KINDS.CHEST_GREEN: {
      it.opened = true;
      const weights = def.weights || (it.kind === INTERACTABLE_KINDS.CHEST_GREEN ? { green: 0.8, red: 0.2 } : { white: 0.8, green: 0.18, red: 0.02 });
      const rarity = rollRarity(rng, weights);
      const itemId = rollItem(W, rarity, rng);
      W.pushVfx({ kind: 'chest_open', x: it.x, y: it.y, chestKind: it.kind, rarity, itemId });
      if (itemId) grantItem(W, itemId, it.kind);
      break;
    }
    case INTERACTABLE_KINDS.SHRINE_CHANCE: {
      it.uses += 1;
      const winChance = def.winChance ?? 0.55;
      const maxWins = def.maxWins ?? 2;
      const pity = (it.fails || 0) >= 3;
      if (pity || rng.chance(winChance)) {
        it.fails = 0;
        it.wins += 1;
        const rarity = rollRarity(rng, def.weights || { white: 0.6, green: 0.33, red: 0.07 });
        const itemId = rollItem(W, rarity, rng);
        W.pushVfx({ kind: 'shrine_win', x: it.x, y: it.y, rarity, itemId });
        if (itemId) grantItem(W, itemId, it.kind);
        if (it.wins >= maxWins) it.opened = true;
      } else {
        it.fails = (it.fails || 0) + 1;
        W.pushVfx({ kind: 'shrine_fail', x: it.x, y: it.y });
        W.toast({ kind: 'shrine', title: '祭坛沉默', text: '命运未予回应……价格上涨了' });
      }
      break;
    }
    case INTERACTABLE_KINDS.MULTISHOP: {
      it.opened = true;
      const n = def.optionCount || 3;
      const ids = [];
      for (let i = 0; i < n; i += 1) {
        const rarity = rollRarity(rng, def.weights || { white: 0.75, green: 0.22, red: 0.03 });
        const id = rollItem(W, rarity, rng, ids);
        if (id) ids.push(id);
      }
      c.paused = true;
      c.pendingPauseChoice = {
        kind: 'multishop',
        interactableId: it.id,
        title: def.name || '三选一终端',
        allowSkip: true,
        options: ids.map((itemId) => {
          const d = W.data.itemMap[itemId];
          return { itemId, id: itemId, name: d.name, rarity: d.rarity, summary: d.summary, stackDesc: d.stackDesc, owned: run.items[itemId] || 0 };
        }),
      };
      W.pushVfx({ kind: 'terminal_open', x: it.x, y: it.y });
      break;
    }
    case INTERACTABLE_KINDS.SHRINE_CARD: {
      it.opened = true;
      const ids = rollCardOptions(W, rng, def.optionCount || 3);
      c.paused = true;
      c.pendingPauseChoice = {
        kind: 'card_shrine',
        interactableId: it.id,
        title: def.name || '星典祭坛',
        allowSkip: true,
        skipReward: 'random_white_item',
        options: ids.map((cardId) => {
          const d = W.data.cardMap[cardId];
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
            manual: Boolean(d.manual),
            exhaust: Boolean(d.exhaust),
            innate: Boolean(d.innate),
            recoverSec: d.recoverSec ?? null,
            description: d.description,
          };
        }),
      };
      W.pushVfx({ kind: 'shrine_open', x: it.x, y: it.y });
      break;
    }
    default:
      it.opened = true;
      break;
  }
  updatePrices(W);
  return true;
}

export function resolvePauseChoice(W, choice) {
  const c = W.state.combat;
  if (!c || !c.pendingPauseChoice) return false;
  const pc = c.pendingPauseChoice;
  const run = W.state.run;
  const skip = choice === 'skip' || choice === null || choice === undefined || choice === -1;
  const idx = typeof choice === 'number' ? choice : parseInt(choice, 10);
  if (pc.kind === 'multishop') {
    if (!skip && pc.options[idx]) grantItem(W, pc.options[idx].itemId, 'multishop');
  } else if (pc.kind === 'card_shrine') {
    if (!skip && pc.options[idx]) {
      const cardId = pc.options[idx].cardId;
      const inst = { uid: newCardUid(W), cardId, upgraded: false };
      run.deck.push(inst);
      if (c.deckState) {
        c.deckState.discardPile.push({ ...inst });
        const d = W.data.cardMap[cardId];
        W.emitFlight({ kind: 'acquire', uid: inst.uid, cardId, cardName: d.name, cardType: d.cardType, archetype: d.archetype, upgraded: false, to: 'discard' });
      }
      W.toast({ kind: 'card', title: `获得卡牌：${W.data.cardMap[cardId].name}`, text: '已加入卡组（本关进入弃牌堆）', cardId });
      run.report.cardsAcquired = (run.report.cardsAcquired || 0) + 1;
    } else {
      const itemId = rollItem(W, 'white', W.rng.interactable);
      if (itemId) grantItem(W, itemId, 'card_shrine_skip');
    }
  }
  c.pendingPauseChoice = null;
  c.paused = false;
  return true;
}

function enterPortalOrSummon(W) {
  const c = W.state.combat;
  const st = c.portal.state;
  if (st === PORTAL_STATES.PORTAL_OPEN) {
    c.exitRequested = true;
    return 'portal';
  }
  if (st === PORTAL_STATES.SUMMON_READY && c.bossId) {
    c.portal.state = PORTAL_STATES.BOSS_ACTIVE;
    c.bossSpawned = true;
    const boss = spawnEnemy(W, c.bossId, { x: c.portal.x, y: c.portal.y - 170, isBoss: true });
    W.toast({ kind: 'boss', title: `首领降临：${boss.name}`, text: boss.title || '击败首领以开启传送门' });
    return 'summon';
  }
  W.toast({ kind: 'portal', title: '传送门尚未开启', text: `击杀进度 ${c.killsThisStage}/${c.killGoal}` });
  return null;
}

function handleInteract(W) {
  const t = findInteractTarget(W);
  if (!t) return null;
  if (t.type === 'portal') return enterPortalOrSummon(W);
  openInteractable(W, t.ref);
  return 'interactable';
}

// ---------------------------------------------------------------------------------------------
// Buffs
// ---------------------------------------------------------------------------------------------
function updateBuffs(W, dt) {
  const list = W.rt.buffs || [];
  if (!list.length) {
    if (W.state.combat && W.state.combat.activeBuffs && W.state.combat.activeBuffs.length) {
      syncActiveBuffs(W);
    }
    return;
  }
  for (const b of list) b.remaining -= dt;
  const keep = list.filter((b) => b.remaining > 0);
  const changed = keep.length !== list.length;
  W.rt.buffs = keep;
  syncActiveBuffs(W);
  if (changed) refreshStats(W);
}

// ---------------------------------------------------------------------------------------------
// Main step
// ---------------------------------------------------------------------------------------------
function stepOnce(W, dt, input) {
  const c = W.state.combat;
  const run = W.state.run;
  W.rt.castsThisFrame = 0;
  c.time += dt;
  run.elapsedCombatSec += dt;
  if (W.rt.statsDirty) refreshStats(W);
  updatePrices(W);

  // Interaction ([F]) is evaluated first so that portal entry wins same-frame lethal damage.
  let wantPortal = false;
  if (input.interactPressed) {
    const p = c.player;
    wantPortal =
      c.portal.state === PORTAL_STATES.PORTAL_OPEN &&
      dist2(p.x, p.y, c.portal.x, c.portal.y) <= PORTAL_INTERACT_RADIUS * PORTAL_INTERACT_RADIUS;
    handleInteract(W);
    if (c.pendingPauseChoice) {
      updatePrompt(W);
      return;
    }
  }

  updatePlayer(W, dt, input);
  syncHandSize(W);
  if (c.active) tickExhaustRecovery(W, dt);
  {
    const ds = c.deckState;
    if (ds.shuffleLockSec > 0) ds.shuffleLockSec = Math.max(0, ds.shuffleLockSec - dt);
    if (ds.handSlots.some((s) => !s)) refillHand(W);
  }
  if (input.manualCastPressed && c.active) {
    if (typeof input.manualCastPressed === 'number') triggerManualCard(W, input.manualCastPressed);
    else triggerManualCard(W);
  }
  updateWeapon(W, dt);
  if (c.active) chargeHand(W, getStat(W, 'autoCharge') * dt);
  if (c.active) updateConstructs(W, dt);
  if (c.active) updateEnemies(W, dt);
  if (c.active) updateProjectiles(W, dt);
  if (c.active) updateTelegraphs(W, dt);
  if (c.active) updateCoins(W, dt);
  if (c.active) updateBuffs(W, dt);
  if (c.active) updateSpawning(W, dt);
  tickTriggerCooldowns(W, dt);
  if (c.active) processHand(W);

  // cleanup
  if (c.enemies.some((e) => e.dead)) c.enemies = c.enemies.filter((e) => !e.dead);
  c.player.hp = run.hp;
  c.player.maxHp = run.maxHp;
  c.player.shield = run.shield;
  updatePrompt(W);

  // STRICT same-frame portal survival lock
  if (wantPortal || c.exitRequested) {
    if (run.hp <= 0) {
      run.hp = Math.max(1, run.hp);
      W.pushVfx({ kind: 'survival_lock', x: c.player.x, y: c.player.y });
    }
    run.hp = Math.max(1, run.hp);
    c.player.hp = run.hp;
    c.pendingDefeat = false;
    c.exitRequested = true;
    c.result = 'cleared';
    return;
  }
  if (run.hp <= 0) {
    run.hp = 0;
    c.player.hp = 0;
    c.result = 'defeat';
  }
}

/**
 * Advances the simulation. Returns 'cleared' | 'defeat' | null.
 */
export function stepCombat(W, dtSec, input = {}) {
  const c = W.state.combat;
  if (!c || !c.active || c.result) return c ? c.result : null;
  if (c.paused || c.pendingPauseChoice) return null;
  const real = clamp(Number(dtSec) || 0, 0, 0.1);
  let remaining = real * (c.speed || 1);
  let first = true;
  const maxStep = FIXED_DT * 2;
  let guard = 0;
  while ((remaining > 1e-6 || first) && guard < 20) {
    guard += 1;
    const h = Math.min(maxStep, remaining);
    remaining -= h;
    stepOnce(W, Math.max(h, 0), first ? input : { ...input, interactPressed: false, manualCastPressed: false });
    first = false;
    if (c.result || c.paused || c.pendingPauseChoice) break;
  }
  return c.result;
}

export function vacuumCoins(W) {
  const c = W.state.combat;
  if (!c) return 0;
  let total = 0;
  for (const co of c.coins) total += grantGold(W, co.value);
  c.coins = [];
  return total;
}

export { PLAYER_START, enemyTemplate, MAX_VFX_PER_FRAME };

// Frozen Core Contracts for H5 Demo v3 (Spire Deck × Risk-of-Rain Chests)

export const ARENA_WIDTH = 1600;
export const ARENA_HEIGHT = 1040;
export const PORTAL_POS = Object.freeze({ x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 });
export const PORTAL_INTERACT_RADIUS = 72;
export const CHEST_INTERACT_RADIUS = 64;
export const FIXED_DT = 1 / 60;
export const MAX_HAND_SLOTS = 5;
export const BASE_HAND_SLOTS = 3;
export const AUTO_CAST_TARGET_RANGE = 680;
export const MIN_DECK_SIZE_FOR_REMOVE = 3;
export const MIN_ACTIVE_CYCLE_CARDS = 3;
export const EMERGENCY_RECOVER_FLOOR = 2;
export const MAX_RECURSION_DEPTH = 5;
export const GOLD_TO_XP_RATE = 1.5;
export const CAMPFIRE_REST_RATIO = 0.35;
export const KILL_GROWTH_WEIGHTS = Object.freeze({ normal: 1, elite: 3, boss: 10 });

export const CARD_TYPES = Object.freeze({
  ATTACK: 'attack',
  SKILL: 'skill',
  POWER: 'power',
  STATUS: 'status',
});

export const CARD_ARCHETYPES = Object.freeze({
  BASIC: 'basic',
  AEGIS: 'aegis',
  SHIV: 'shiv',
  SUMMON: 'summon',
  ECHO: 'echo',
  STATUS: 'status',
});

export const SYNERGY_TAGS = Object.freeze({
  SHIELD: 'shield',
  EXHAUST: 'exhaust',
  SHIV: 'shiv',
  DISCARD: 'discard',
  BLEED_POISON: 'bleed_poison',
  SUMMON: 'summon',
  SHUFFLE_ECHO: 'shuffle_echo',
});

export const SYNERGY_TAG_META = Object.freeze({
  shield:       { label: '护盾', color: '#38BDF8', icon: '🛡' },
  exhaust:      { label: '消耗', color: '#FB923C', icon: '🔥' },
  shiv:         { label: '飞刃', color: '#34D399', icon: '🗡' },
  discard:      { label: '弃牌', color: '#C084FC', icon: '♻' },
  bleed_poison: { label: '毒血', color: '#F43F5E', icon: '🩸' },
  summon:       { label: '构装', color: '#2DD4BF', icon: '⚙' },
  shuffle_echo: { label: '洗牌回响', color: '#FBBF24', icon: '⚡' },
});

export const ITEM_RARITIES = Object.freeze({
  WHITE: 'white',
  GREEN: 'green',
  RED: 'red',
});

export const INTERACTABLE_KINDS = Object.freeze({
  CHEST_WHITE: 'chest_white',
  CHEST_GREEN: 'chest_green',
  MULTISHOP: 'multishop',
  SHRINE_CHANCE: 'shrine_chance',
  SHRINE_CARD: 'shrine_card',
});

export const INTERACTABLE_BASE_COSTS = Object.freeze({
  [INTERACTABLE_KINDS.CHEST_WHITE]: 25,
  [INTERACTABLE_KINDS.CHEST_GREEN]: 55,
  [INTERACTABLE_KINDS.MULTISHOP]: 35,
  [INTERACTABLE_KINDS.SHRINE_CHANCE]: 20,
  [INTERACTABLE_KINDS.SHRINE_CARD]: 40,
});

export const PORTAL_STATES = Object.freeze({
  DORMANT: 'dormant',
  SUMMON_READY: 'summon_ready',
  BOSS_ACTIVE: 'boss_active',
  PORTAL_OPEN: 'portal_open',
});

export const BASE_PLAYER_STATS = Object.freeze({
  maxHp: 110,
  attackPower: 20,
  spellPower: 20,
  strength: 0,
  dexterity: 0,
  armor: 0,
  magicResist: 0,
  moveSpeed: 235,
  pickupRadius: 115,
  attackCharge: 5,
  autoCharge: 18,
  cdHastePct: 0,
  weaponHastePct: 0,
  critRatePct: 0.08,
  critDmgPct: 0.50,
  allDmgPct: 0,
  skillDmgPct: 0,
  weaponDmgPct: 0,
  summonDmgPct: 0,
  areaSizePct: 0,
  shieldGainPct: 0,
  shieldCapMult: 2.0,
  dodgePct: 0,
  dmgReductionPct: 0,
  goldGainPct: 0,
  xpGainPct: 0,
  handSlotBonus: 0,
  energyCostPct: 0,
  multicastChancePct: 0,
  pierceBonus: 0,
  bounceBonus: 0,
  projCountBonus: 0,
  summonDurationPct: 0,
  lifeOnKill: 0,
  lifeOnHit: 0,
  armorPenPct: 0,
});

export const STAGE_TABLE = Object.freeze([
  { stage: 1,  cap: 12, killGoal: 24, hpMult: 1.00, dmgMult: 1.00, boss: null,     eventAfter: false, budget: { white: 3, green: 0, multi: 1, chance: 1, card: 0 } },
  { stage: 2,  cap: 14, killGoal: 30, hpMult: 1.25, dmgMult: 1.12, boss: null,     eventAfter: false, budget: { white: 3, green: 1, multi: 1, chance: 1, card: 0 } },
  { stage: 3,  cap: 16, killGoal: 36, hpMult: 1.55, dmgMult: 1.25, boss: null,     eventAfter: true,  budget: { white: 3, green: 1, multi: 1, chance: 1, card: 1 } },
  { stage: 4,  cap: 18, killGoal: 42, hpMult: 1.90, dmgMult: 1.40, boss: null,     eventAfter: false, budget: { white: 4, green: 1, multi: 1, chance: 1, card: 0 } },
  { stage: 5,  cap: 20, killGoal: 48, hpMult: 2.30, dmgMult: 1.55, boss: 'boss_5', eventAfter: false, budget: { white: 3, green: 2, multi: 1, chance: 1, card: 1 } },
  { stage: 6,  cap: 22, killGoal: 54, hpMult: 2.80, dmgMult: 1.72, boss: null,     eventAfter: false, budget: { white: 4, green: 2, multi: 1, chance: 1, card: 0 } },
  { stage: 7,  cap: 24, killGoal: 60, hpMult: 3.40, dmgMult: 1.90, boss: null,     eventAfter: true,  budget: { white: 4, green: 2, multi: 1, chance: 1, card: 1 } },
  { stage: 8,  cap: 26, killGoal: 68, hpMult: 4.10, dmgMult: 2.10, boss: null,     eventAfter: false, budget: { white: 4, green: 2, multi: 2, chance: 1, card: 0 } },
  { stage: 9,  cap: 28, killGoal: 76, hpMult: 4.90, dmgMult: 2.32, boss: null,     eventAfter: false, budget: { white: 4, green: 2, multi: 2, chance: 1, card: 1 } },
  { stage: 10, cap: 30, killGoal: 84, hpMult: 5.85, dmgMult: 2.55, boss: 'boss_10',eventAfter: false, budget: { white: 4, green: 3, multi: 2, chance: 1, card: 1 } },
]);

export const DIFFICULTY_PRESETS = Object.freeze([
  { id: 1, name: '星尘 · 启程', enemyHpMult: 1.00, enemyDmgMult: 1.00, enemyCountMult: 1.00, spawnRateMult: 1.00, killGoalMult: 1.00, eliteChance: 0.08, desc: '标准难度，熟悉四牌堆循环与地图开箱节奏' },
  { id: 2, name: '星蚀 · 进阶', enemyHpMult: 1.25, enemyDmgMult: 1.20, enemyCountMult: 1.40, spawnRateMult: 1.35, killGoalMult: 1.20, eliteChance: 0.14, desc: '怪群 +40%、刷怪提速，精英与状态干扰牌更频繁' },
  { id: 3, name: '深渊 · 灾变', enemyHpMult: 1.55, enemyDmgMult: 1.45, enemyCountMult: 1.85, spawnRateMult: 1.75, killGoalMult: 1.45, eliteChance: 0.22, desc: '海量兽潮（+85% 怪群）与高压时间曲线，极致割草挑战' },
]);

// Pure shared formulas
export function computeDifficultyCoeff(baseDiff, elapsedCombatSec) {
  return baseDiff + elapsedCombatSec / 300;
}

export function computeEnemyCap(baseCap, difficulty, difficultyCoeff) {
  const idx = Math.max(0, Math.min(DIFFICULTY_PRESETS.length - 1, (Number(difficulty) || 1) - 1));
  const preset = DIFFICULTY_PRESETS[idx];
  const baseMult = preset.enemyCountMult ?? 1;
  const timeExtra = Math.max(0, (Number(difficultyCoeff) || Number(difficulty) || 1) - (Number(difficulty) || 1));
  const timeMult = 1 + Math.min(0.85, timeExtra * 0.35);
  return Math.min(90, Math.max(baseCap, Math.round(baseCap * baseMult * timeMult)));
}

export function computeSpawnParams(difficulty, difficultyCoeff) {
  const idx = Math.max(0, Math.min(DIFFICULTY_PRESETS.length - 1, (Number(difficulty) || 1) - 1));
  const preset = DIFFICULTY_PRESETS[idx];
  const rateMult = preset.spawnRateMult ?? 1;
  const timeExtra = Math.max(0, (Number(difficultyCoeff) || Number(difficulty) || 1) - (Number(difficulty) || 1));
  const totalRate = rateMult * (1 + Math.min(1.0, timeExtra * 0.4));
  const intervalSec = Math.max(0.18, 0.5 / totalRate);
  const batchSize = totalRate >= 2.2 ? 3 : totalRate >= 1.45 ? 2 : 1;
  return { intervalSec, batchSize, totalRate };
}

export function computeInteractablePrice(baseCost, difficultyCoeff, shrineUses = 0) {
  const timeMult = Math.pow(1 + 0.22 * Math.max(0, difficultyCoeff - 1), 1.08);
  const shrineMult = shrineUses > 0 ? Math.pow(1.45, shrineUses) : 1;
  return Math.max(5, Math.ceil(baseCost * timeMult * shrineMult));
}

export function computeXpToNextLevel(level) {
  return Math.round(45 + (level - 1) * 32 + Math.pow(level - 1, 1.45) * 12);
}

export function computeLevelBonuses(level) {
  const gained = Math.max(0, level - 1);
  return {
    maxHp: gained * 10,
    attackPower: gained * 2,
    spellPower: gained * 2,
  };
}

export function computeDefenseMult(defenseValue) {
  if (defenseValue >= 0) return 100 / (100 + defenseValue);
  return 2 - 100 / (100 - defenseValue);
}

export function computeEffectiveCooldown(baseSec, flatReduce, hastePct, minSec = 0.14) {
  const effBase = Math.max(Math.min(0.3, baseSec * 0.35), baseSec - flatReduce);
  const speedMult = hastePct >= 0 ? 1 + hastePct : 1 / (1 - hastePct);
  const raw = effBase / speedMult;
  const finalSec = Math.max(minSec, raw);
  const extraTriggerChance = raw < minSec ? (minSec / raw) - 1 : 0;
  return { finalSec, raw, extraTriggerChance };
}

export function computeEffectiveCardCost(baseCost, energyCostPct) {
  if (baseCost <= 0) return 0;
  const minCost = Math.max(25, Math.round(baseCost * 0.25));
  return Math.max(minCost, Math.round(baseCost * Math.max(0.25, 1 + energyCostPct)));
}

export function computeHyperbolicStack(perStackChance, stacks) {
  if (stacks <= 0) return 0;
  const x = perStackChance * stacks;
  return x / (1 + x);
}

export function getStageConfig(stage) {
  const idx = Math.max(0, Math.min(STAGE_TABLE.length - 1, stage - 1));
  return STAGE_TABLE[idx];
}

export function isPureOffensiveCard(spec) {
  if (!spec || spec.cardType === CARD_TYPES.POWER || spec.cardType === CARD_TYPES.STATUS) return false;
  const effects = Array.isArray(spec.effects) ? spec.effects : [];
  if (effects.length === 0) return false;
  return effects.every((eff) => eff && eff.type === 'damage');
}

export function resolveCardSpec(cardDef, upgraded) {
  const defaultRecover = (cardDef.derived || cardDef.cardType === CARD_TYPES.STATUS || cardDef.cardType === CARD_TYPES.POWER)
    ? null
    : (cardDef.recoverSec !== undefined ? cardDef.recoverSec : (cardDef.rarity === 'starter' ? 45 : 18));
  if (upgraded && cardDef.upgrade) {
    const upgRecover = cardDef.upgrade.recoverSec !== undefined ? cardDef.upgrade.recoverSec : defaultRecover;
    return {
      ...cardDef,
      name: cardDef.upgrade.name ?? `${cardDef.name}+`,
      energyCost: cardDef.upgrade.energyCost ?? cardDef.energyCost,
      exhaust: cardDef.upgrade.exhaust ?? cardDef.exhaust ?? false,
      innate: cardDef.upgrade.innate ?? cardDef.innate ?? false,
      manual: cardDef.upgrade.manual ?? cardDef.manual ?? false,
      recoverSec: upgRecover,
      tags: cardDef.upgrade.tags ?? cardDef.tags ?? [],
      description: cardDef.upgrade.description ?? cardDef.description,
      effects: cardDef.upgrade.effects ?? cardDef.effects,
      onExhausted: cardDef.upgrade.onExhausted ?? cardDef.onExhausted ?? null,
      onDiscarded: cardDef.upgrade.onDiscarded ?? cardDef.onDiscarded ?? null,
      skillKillGrowth: cardDef.upgrade.skillKillGrowth ?? cardDef.skillKillGrowth ?? null,
      isUpgraded: true,
    };
  }
  return {
    ...cardDef,
    exhaust: Boolean(cardDef.exhaust),
    innate: Boolean(cardDef.innate),
    manual: Boolean(cardDef.manual),
    recoverSec: defaultRecover,
    tags: cardDef.tags ?? [],
    onExhausted: cardDef.onExhausted ?? null,
    onDiscarded: cardDef.onDiscarded ?? null,
    skillKillGrowth: cardDef.skillKillGrowth ?? null,
    isUpgraded: false,
  };
}

/**
 * Frozen Core Contracts, Constants, Stat Dictionary, Tables & Pure Shared Helpers
 * Authoritative alignment: docs/04 through docs/18
 */

export const GAME_CONFIG = Object.freeze({
  LOGIC_HZ: 60,
  FIXED_DT: 1 / 60,
  MAX_FRAME_DT: 0.1,
  ARENA_WIDTH: 960,
  ARENA_HEIGHT: 640,
  PLAYER_RADIUS: 16,
  PORTAL_X: 480,
  PORTAL_Y: 320,
  PORTAL_INTERACT_RADIUS: 64,
  BOSS_SPAWN_GRACE_SEC: 0.8,
  RESPAWN_DELAY_SEC: 0.5,
  CONTACT_HIT_INTERVAL_SEC: 0.5,
  MONSTER_GLOBAL_SKILL_GAP_SEC: 0.5,
  MAX_PERMANENT_SLOTS: 6,
  MIN_COOLDOWN_SEC: 0.15,
  COOLDOWN_FLOOR_RATIO: 0.3,
  COOLDOWN_FLOOR_MIN_SEC: 0.3,
  MAX_RECURSION_DEPTH: 5,
  MAX_SUMMON_HARD_CAP: 256,
  SUMMON_RENDER_DEGRADE_THRESHOLD: 80,
  BACKPACK_MAX_COLS: 8,
  BACKPACK_MAX_ROWS: 6,
  BASE_STASH_COLS: 4,
  STASH_ROWS: 2,
  MERCHANT_COLS: 6,
  MERCHANT_ROWS: 4,
  GEM_SOCKET_COUNT: 3,
  GEM_MAX_LEVEL: 5,
  EXPANSION_BASE_THRESHOLD: 10,
  EXPANSION_STEP_INCREMENT: 2,
  SPECIAL_MONSTER_BASE_THRESHOLD: 10,
  SPECIAL_MONSTER_BASE_CHANCE: 1 / 500,
  REMOVAL_BASE_INFLATION: 0.5,
  REMOVAL_MIN_PRICE: 5,
  REMOVAL_MIN_TOTAL_MULT: 0.15,
  DEFAULT_SELL_RATIO: 0.6,
  MAX_SELL_RATIO: 0.9,
  HISTORY_MAX_ENTRIES: 50,
  SETTLED_RUN_IDS_CAP: 128,
  SAVE_MAGIC: 'ASTRAL_RELIQUARY_SAVE',
  SAVE_SCHEMA_VERSION: 1,
  RUN_COMPAT_EPOCH: 1,
  APP_VERSION: '0.2.0-v2',
});

export const GAME_SCREENS = Object.freeze({
  MAIN_MENU: 'main_menu',
  ASTROLABE: 'astrolabe',
  GALLERY: 'gallery',
  CODEX: 'codex',
  SETTINGS: 'settings',
  LOBBY: 'lobby',
  COMBAT: 'combat',
  INTERWAVE: 'interwave',
  SETTLEMENT: 'settlement',
});

export const PORTAL_STATES = Object.freeze({
  DORMANT: 'dormant',
  SUMMON_READY: 'summon_ready',
  BOSS_ACTIVE: 'boss_active',
  PORTAL_OPEN: 'portal_open',
});

export const DAMAGE_TRACKS = Object.freeze(['physical', 'magic', 'true']);
export const ELEMENT_TAGS = Object.freeze(['fire', 'frost', 'lightning', 'venom', 'void', 'astral']);
export const MECHANIC_TAGS = Object.freeze(['direct', 'dot', 'bleed', 'burn', 'poison', 'reflect']);
export const DELIVERY_TAGS = Object.freeze(['weapon', 'skill', 'summon', 'melee', 'projectile', 'aoe']);

export const SKILL_SCHOOLS = Object.freeze({
  ARCANE: 'arcane',
  AEGIS: 'aegis',
  SUMMON: 'summon',
});

export const SKILL_TIERS = Object.freeze([1, 2, 3, 4, 5]);
export const SKILL_TIER_NAMES = Object.freeze({
  1: '白阶',
  2: '绿阶',
  3: '蓝阶',
  4: '紫阶',
  5: '橙阶',
});

export const SKILL_BOOK_BASE_PRICES = Object.freeze({
  1: 20,
  2: 40,
  3: 70,
  4: 115,
  5: 175,
});

export const ITEM_CATEGORIES = Object.freeze({
  WEAPON: 'weapon',
  SLOT_MODULE: 'slotModule',
  ACCESSORY: 'accessory',
  GEM: 'gem',
  RELIC: 'relic',
  CONSUMABLE: 'consumable',
});

export const SUMMON_MODES = Object.freeze({
  ROAMING: 'roaming',
  FOLLOW_RANGED: 'follow_ranged',
  ORBIT_SHIELD: 'orbit_shield',
  ORBIT_COLLISION: 'orbit_collision',
});

export const RNG_STREAM_IDS = Object.freeze([
  'combat',
  'draft',
  'skillBook',
  'merchant',
  'lootChest',
  'removal',
  'event',
]);

export const SAVE_DOMAINS = Object.freeze([
  'active_run',
  'meta_profile',
  'run_history',
  'client_settings',
]);

export const GEM_EXP_THRESHOLDS = Object.freeze([1, 3, 9, 27, 81]);

export const GEM_TYPES = Object.freeze([
  'reality',
  'vitality',
  'steadfast',
  'time',
  'space',
  'energy',
  'soul',
  'greed',
  'annihilation',
]);

export const STATUS_IDS = Object.freeze([
  'bleed',
  'burn',
  'poison',
  'soaked',
  'shock',
  'chill',
  'freeze',
  'vulnerable',
  'weak',
  'sunder',
]);

/**
 * 15-Wave Schedule (Doc 10 §5.2 & Doc 14 §1.2)
 * M2 10-wave mode ends at wave 10; Standard 15-wave mode runs 1..15.
 */
export const WAVE_TABLE = Object.freeze([
  Object.freeze({ wave: 1, maxOnField: 12, killTarget: 30, hpMult: 1.0, atkMult: 1.0, bossKind: null, unlockAffixes: ['affix_stout', 'affix_light_armor', 'affix_fleet'] }),
  Object.freeze({ wave: 2, maxOnField: 14, killTarget: 36, hpMult: 1.2, atkMult: 1.02, bossKind: null, unlockAffixes: ['affix_might'] }),
  Object.freeze({ wave: 3, maxOnField: 16, killTarget: 42, hpMult: 1.4, atkMult: 1.05, bossKind: null, unlockAffixes: ['affix_armored'] }),
  Object.freeze({ wave: 4, maxOnField: 18, killTarget: 48, hpMult: 1.7, atkMult: 1.08, bossKind: null, unlockAffixes: ['affix_dash'] }),
  Object.freeze({ wave: 5, maxOnField: 20, killTarget: 55, hpMult: 2.0, atkMult: 1.1, bossKind: null, unlockAffixes: ['affix_colossus', 'affix_quake'] }),
  Object.freeze({ wave: 6, maxOnField: 22, killTarget: 62, hpMult: 2.4, atkMult: 1.12, bossKind: null, unlockAffixes: ['affix_phase_shield'] }),
  Object.freeze({ wave: 7, maxOnField: 24, killTarget: 70, hpMult: 2.9, atkMult: 1.15, bossKind: null, unlockAffixes: ['affix_starfall'] }),
  Object.freeze({ wave: 8, maxOnField: 26, killTarget: 78, hpMult: 3.5, atkMult: 1.18, bossKind: null, unlockAffixes: ['affix_arcane_veil', 'affix_splitter'] }),
  Object.freeze({ wave: 9, maxOnField: 28, killTarget: 86, hpMult: 4.2, atkMult: 1.2, bossKind: null, unlockAffixes: ['affix_haste'] }),
  Object.freeze({ wave: 10, maxOnField: 28, killTarget: 95, hpMult: 5.0, atkMult: 1.22, bossKind: 'melee', unlockAffixes: ['affix_star_cut'] }),
  Object.freeze({ wave: 11, maxOnField: 30, killTarget: 105, hpMult: 6.0, atkMult: 1.25, bossKind: null, unlockAffixes: ['affix_dampener'] }),
  Object.freeze({ wave: 12, maxOnField: 32, killTarget: 115, hpMult: 7.2, atkMult: 1.28, bossKind: null, unlockAffixes: ['affix_thorns'] }),
  Object.freeze({ wave: 13, maxOnField: 34, killTarget: 125, hpMult: 8.6, atkMult: 1.3, bossKind: null, unlockAffixes: [] }),
  Object.freeze({ wave: 14, maxOnField: 36, killTarget: 135, hpMult: 10.3, atkMult: 1.32, bossKind: null, unlockAffixes: [] }),
  Object.freeze({ wave: 15, maxOnField: 36, killTarget: 145, hpMult: 12.3, atkMult: 1.35, bossKind: 'ranged', unlockAffixes: [] }),
]);

export const EVENT_WAVES_BY_MODE = Object.freeze({
  m2_10: Object.freeze([3, 7]),
  standard_15: Object.freeze([3, 6, 10, 13]),
});

/**
 * Difficulty Tiers 1..5 (Doc 10 §6.4 & Doc 16 §4.3)
 */
export const DIFFICULTY_TABLE = Object.freeze([
  Object.freeze({ id: 1, name: '初稿试印', hpMult: 1.0, atkMult: 1.0, bookQuota: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 }, interwaveHealPct: 0.25, dustMult: 1.0 }),
  Object.freeze({ id: 2, name: '双色套版', hpMult: 1.1, atkMult: 1.05, bookQuota: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 }, interwaveHealPct: 0.25, dustMult: 1.2 }),
  Object.freeze({ id: 3, name: '重墨压印', hpMult: 1.2, atkMult: 1.1, bookQuota: { 1: 2, 2: 1, 3: 1, 4: 1, 5: 1 }, interwaveHealPct: 0.25, dustMult: 1.4 }),
  Object.freeze({ id: 4, name: '红印急件', hpMult: 1.35, atkMult: 1.18, bookQuota: { 1: 2, 2: 2, 3: 1, 4: 1, 5: 1 }, interwaveHealPct: 0.2, dustMult: 1.6 }),
  Object.freeze({ id: 5, name: '绝版终刻', hpMult: 1.55, atkMult: 1.28, bookQuota: { 1: 2, 2: 2, 3: 2, 4: 1, 5: 1 }, interwaveHealPct: 0.15, dustMult: 1.8 }),
]);

/**
 * Full Character Stat Base Dictionary (Doc 05 §2.1–2.7)
 */
export const DEFAULT_BASE_STATS = Object.freeze({
  // 2.1 Survival & Defense
  maxHp: 120,
  hpRegen: 0,
  lifeOnHit: 0,
  lifeOnKill: 0,
  lifeOnCast: 0,
  lifestealPct: 0,
  initShield: 0,
  shieldGainPct: 0,
  shieldCapMult: 2.0,
  armor: 0,
  magicResist: 0,
  blockFlat: 0,
  dodgePct: 0,
  damageReductionPct: 0,
  thornsFlat: 0,
  thornsArmorScale: 0,
  invulnDuration: 0.35,

  // 2.2 Offense, Penetration & Crit
  attackPower: 20,
  spellPower: 20,
  critRatePct: 0.05,
  critDmgPct: 0.5,
  overCritToDmgRatio: 0,
  physPenFlat: 0,
  physPenPct: 0,
  magicPenFlat: 0,
  magicPenPct: 0,
  allPenPct: 0,

  // 2.3 Layered Tag Damage (L1-L6)
  allDmgPct: 0,
  physDmgPct: 0,
  magicDmgPct: 0,
  trueDmgPct: 0,
  fireDmgPct: 0,
  frostDmgPct: 0,
  lightningDmgPct: 0,
  venomDmgPct: 0,
  voidDmgPct: 0,
  astralDmgPct: 0,
  directDmgPct: 0,
  dotDmgPct: 0,
  bleedDmgPct: 0,
  burnDmgPct: 0,
  poisonDmgPct: 0,
  reflectDmgPct: 0,
  weaponDmgPct: 0,
  skillDmgPct: 0,
  summonDmgPct: 0,
  meleeDmgPct: 0,
  projDmgPct: 0,
  aoeDmgPct: 0,
  mobDmgPct: 0,
  eliteBossDmgPct: 0,
  vsShieldedDmgPct: 0,
  vsDebuffedDmgPct: 0,
  executeDmgPct: 0,

  // 2.4 Cooldown, Weapon Spatial & Mobility
  cdFlatReduce: 0,
  cdHastePct: 0,
  weaponHastePct: 0,
  skillRechargeHastePct: 0,
  attackRangePct: 0,
  areaSizePct: 0,
  projCountBonus: 0,
  pierceBonus: 0,
  bounceBonus: 0,
  projSpeedPct: 0,
  knockbackForcePct: 0,
  moveSpeed: 210,
  pickupRadius: 75,

  // 2.5 Sync Charge, Skill Queue & Statuses
  attackCharge: 3.0,
  autoCharge: 1.2,
  autoChargePct: 0,
  activeSlotCount: 1,
  triggerBudgetBonus: 0,
  slotEnergyCostPct: 0,
  multicastChancePct: 0,
  onCastChargeOthers: 0,
  slotSelfHpCostPct: 0,
  statusDurationPct: 0,
  statusPotencyPct: 0,

  // 2.6 Summons & Constructs
  maxSummonCapBonus: 0,
  summonDurationPct: 0,
  summonInheritMultPct: 0,
  summonToughnessPct: 0,

  // 2.7 Economy, Merchant, Skill Books & Card Removal
  goldGainPct: 0,
  interestRatePct: 0,
  interestCap: 25,
  skipDraftGoldFlat: 15,
  skipDraftGoldPct: 0,
  luck: 0,
  cashoutStackMultPct: 0,
  shopRerollCostPct: 0,
  freeRerollsPerWave: 0,
  shopItemPricePct: 0,
  shopSellRatio: 0.6,
  merchantSaleCellChancePct: 0,
  skillBookPricePct: 0,
  skillBookQuotaBonus_T1: 0,
  skillBookQuotaBonus_T2: 0,
  skillBookQuotaBonus_T3: 0,
  skillBookQuotaBonus_T4: 0,
  skillBookQuotaBonus_T5: 0,
  skillBookDoubleRollPct: 0,
  removalPriceFlatReduce: 0,
  removalPriceTotalPct: 0,
  removalInflationAdd: 0,
  removalInflationMultPct: 0,
  removalSpawnWeightPct: 0,
  removalExactShareBonus: 0,
  removalCandidateBonus: 0,
  removalFreeKeepChancePct: 0,
  specialMonsterRatePct: 0,
});

export const STAT_DOMAINS = Object.freeze([
  { id: 'survival', name: '生存与防御', keys: ['maxHp', 'hpRegen', 'lifeOnHit', 'lifeOnKill', 'lifeOnCast', 'lifestealPct', 'initShield', 'shieldGainPct', 'shieldCapMult', 'armor', 'magicResist', 'blockFlat', 'dodgePct', 'damageReductionPct', 'thornsFlat', 'thornsArmorScale', 'invulnDuration'] },
  { id: 'offense', name: '基础输出与穿透暴击', keys: ['attackPower', 'spellPower', 'critRatePct', 'critDmgPct', 'overCritToDmgRatio', 'physPenFlat', 'physPenPct', 'magicPenFlat', 'magicPenPct', 'allPenPct'] },
  { id: 'layers', name: '七层标签增伤', keys: ['allDmgPct', 'physDmgPct', 'magicDmgPct', 'trueDmgPct', 'fireDmgPct', 'frostDmgPct', 'lightningDmgPct', 'venomDmgPct', 'voidDmgPct', 'astralDmgPct', 'directDmgPct', 'dotDmgPct', 'bleedDmgPct', 'burnDmgPct', 'poisonDmgPct', 'reflectDmgPct', 'weaponDmgPct', 'skillDmgPct', 'summonDmgPct', 'meleeDmgPct', 'projDmgPct', 'aoeDmgPct', 'mobDmgPct', 'eliteBossDmgPct', 'vsShieldedDmgPct', 'vsDebuffedDmgPct', 'executeDmgPct'] },
  { id: 'mobility', name: '双维冷却与武器机动', keys: ['cdFlatReduce', 'cdHastePct', 'weaponHastePct', 'skillRechargeHastePct', 'attackRangePct', 'areaSizePct', 'projCountBonus', 'pierceBonus', 'bounceBonus', 'projSpeedPct', 'knockbackForcePct', 'moveSpeed', 'pickupRadius'] },
  { id: 'charge', name: '同步充能与异常控制', keys: ['attackCharge', 'autoCharge', 'autoChargePct', 'activeSlotCount', 'triggerBudgetBonus', 'slotEnergyCostPct', 'multicastChancePct', 'onCastChargeOthers', 'slotSelfHpCostPct', 'statusDurationPct', 'statusPotencyPct'] },
  { id: 'summon', name: '召唤与构装军团', keys: ['maxSummonCapBonus', 'summonDurationPct', 'summonInheritMultPct', 'summonToughnessPct'] },
  { id: 'economy', name: '经济、货箱、购书与删牌', keys: ['goldGainPct', 'interestRatePct', 'interestCap', 'skipDraftGoldFlat', 'skipDraftGoldPct', 'luck', 'shopRerollCostPct', 'freeRerollsPerWave', 'shopItemPricePct', 'shopSellRatio', 'merchantSaleCellChancePct', 'skillBookPricePct', 'skillBookDoubleRollPct', 'removalPriceFlatReduce', 'removalPriceTotalPct', 'removalInflationAdd', 'removalInflationMultPct', 'removalSpawnWeightPct', 'removalExactShareBonus', 'removalCandidateBonus', 'removalFreeKeepChancePct', 'specialMonsterRatePct'] },
]);

export const STAT_LABELS = Object.freeze({
  maxHp: { name: '最大生命', fmt: 'int' },
  hpRegen: { name: '每秒回血', fmt: 'dec1' },
  lifeOnHit: { name: '命中回血', fmt: 'dec1' },
  lifeOnKill: { name: '击杀回血', fmt: 'dec1' },
  lifeOnCast: { name: '施法回血', fmt: 'dec1' },
  lifestealPct: { name: '生命偷取', fmt: 'pct' },
  initShield: { name: '波次初盾', fmt: 'int' },
  shieldGainPct: { name: '护盾效率', fmt: 'pct' },
  shieldCapMult: { name: '护盾上限倍率', fmt: 'pct' },
  armor: { name: '物理护甲', fmt: 'int' },
  magicResist: { name: '法术抗性', fmt: 'int' },
  blockFlat: { name: '固定格挡', fmt: 'int' },
  dodgePct: { name: '闪避率', fmt: 'pct' },
  damageReductionPct: { name: '全局减伤', fmt: 'pct' },
  thornsFlat: { name: '固定反伤', fmt: 'int' },
  thornsArmorScale: { name: '护甲反伤率', fmt: 'pct' },
  invulnDuration: { name: '无敌帧(s)', fmt: 'dec2' },
  attackPower: { name: '物理强度', fmt: 'dec1' },
  spellPower: { name: '法术强度', fmt: 'dec1' },
  critRatePct: { name: '暴击率', fmt: 'pct' },
  critDmgPct: { name: '暴击伤害+', fmt: 'pct' },
  overCritToDmgRatio: { name: '溢出暴击转爆伤', fmt: 'pct' },
  physPenFlat: { name: '固定物穿', fmt: 'int' },
  physPenPct: { name: '百分比物穿', fmt: 'pct' },
  magicPenFlat: { name: '固定法穿', fmt: 'int' },
  magicPenPct: { name: '百分比法穿', fmt: 'pct' },
  allPenPct: { name: '全能穿透', fmt: 'pct' },
  allDmgPct: { name: '全局伤害', fmt: 'pct' },
  physDmgPct: { name: '物理伤害', fmt: 'pct' },
  magicDmgPct: { name: '法术伤害', fmt: 'pct' },
  trueDmgPct: { name: '真实伤害', fmt: 'pct' },
  fireDmgPct: { name: '火焰伤害', fmt: 'pct' },
  frostDmgPct: { name: '冰霜伤害', fmt: 'pct' },
  lightningDmgPct: { name: '雷电伤害', fmt: 'pct' },
  venomDmgPct: { name: '蚀毒伤害', fmt: 'pct' },
  voidDmgPct: { name: '虚空伤害', fmt: 'pct' },
  astralDmgPct: { name: '星辉伤害', fmt: 'pct' },
  directDmgPct: { name: '直伤加成', fmt: 'pct' },
  dotDmgPct: { name: '持续伤害', fmt: 'pct' },
  bleedDmgPct: { name: '流血伤害', fmt: 'pct' },
  burnDmgPct: { name: '灼烧伤害', fmt: 'pct' },
  poisonDmgPct: { name: '中毒伤害', fmt: 'pct' },
  reflectDmgPct: { name: '反伤加成', fmt: 'pct' },
  weaponDmgPct: { name: '武器伤害', fmt: 'pct' },
  skillDmgPct: { name: '技能伤害', fmt: 'pct' },
  summonDmgPct: { name: '召唤物伤害', fmt: 'pct' },
  meleeDmgPct: { name: '近战伤害', fmt: 'pct' },
  projDmgPct: { name: '投射物伤害', fmt: 'pct' },
  aoeDmgPct: { name: '范围伤害', fmt: 'pct' },
  mobDmgPct: { name: '对小怪增伤', fmt: 'pct' },
  eliteBossDmgPct: { name: '对精英/首领', fmt: 'pct' },
  vsShieldedDmgPct: { name: '破盾增伤', fmt: 'pct' },
  vsDebuffedDmgPct: { name: '异常增伤', fmt: 'pct' },
  executeDmgPct: { name: '斩杀增伤', fmt: 'pct' },
  cdFlatReduce: { name: '固定减秒(s)', fmt: 'dec2' },
  cdHastePct: { name: '全局冷却加速', fmt: 'pct' },
  weaponHastePct: { name: '武器攻速', fmt: 'pct' },
  skillRechargeHastePct: { name: '回队加速', fmt: 'pct' },
  attackRangePct: { name: '射程/挥砍半径', fmt: 'pct' },
  areaSizePct: { name: '范围面积', fmt: 'pct' },
  projCountBonus: { name: '额外弹道', fmt: 'int' },
  pierceBonus: { name: '额外穿透', fmt: 'int' },
  bounceBonus: { name: '额外弹射', fmt: 'int' },
  projSpeedPct: { name: '弹道速度', fmt: 'pct' },
  knockbackForcePct: { name: '击退力度', fmt: 'pct' },
  moveSpeed: { name: '移动速度', fmt: 'dec1' },
  pickupRadius: { name: '拾取半径', fmt: 'int' },
  attackCharge: { name: '攻击充能', fmt: 'dec1' },
  autoCharge: { name: '自动充能/s', fmt: 'dec2' },
  autoChargePct: { name: '自动充能效率', fmt: 'pct' },
  activeSlotCount: { name: '常驻槽数', fmt: 'int' },
  triggerBudgetBonus: { name: '单击点火配额+', fmt: 'int' },
  slotEnergyCostPct: { name: '技能能耗修正', fmt: 'pct' },
  multicastChancePct: { name: '多重施法率', fmt: 'pct' },
  onCastChargeOthers: { name: '施法回充他槽', fmt: 'dec1' },
  slotSelfHpCostPct: { name: '施法自损血%', fmt: 'pct' },
  statusDurationPct: { name: '异常时长', fmt: 'pct' },
  statusPotencyPct: { name: '异常效能', fmt: 'pct' },
  maxSummonCapBonus: { name: '构装上限+', fmt: 'int' },
  summonDurationPct: { name: '召唤时长', fmt: 'pct' },
  summonInheritMultPct: { name: '召唤继承修正', fmt: 'pct' },
  summonToughnessPct: { name: '环绕盾耐久', fmt: 'pct' },
  goldGainPct: { name: '金币掉落+', fmt: 'pct' },
  interestRatePct: { name: '波末利息率', fmt: 'pct' },
  interestCap: { name: '利息上限', fmt: 'int' },
  skipDraftGoldFlat: { name: '跳卡赏金', fmt: 'int' },
  skipDraftGoldPct: { name: '跳卡赏金%', fmt: 'pct' },
  luck: { name: '幸运', fmt: 'dec1' },
  cashoutStackMultPct: { name: '收菜收益%', fmt: 'pct' },
  shopRerollCostPct: { name: '货箱刷新费%', fmt: 'pct' },
  freeRerollsPerWave: { name: '每波免费刷新', fmt: 'int' },
  shopItemPricePct: { name: '货箱价格%', fmt: 'pct' },
  shopSellRatio: { name: '回收系数', fmt: 'pct' },
  merchantSaleCellChancePct: { name: '特惠格率+', fmt: 'pct' },
  skillBookPricePct: { name: '书架价格%', fmt: 'pct' },
  skillBookDoubleRollPct: { name: '双倍开书率', fmt: 'pct' },
  removalPriceFlatReduce: { name: '删牌固定减金', fmt: 'int' },
  removalPriceTotalPct: { name: '删牌总价%', fmt: 'pct' },
  removalInflationAdd: { name: '删牌涨幅增减', fmt: 'pct' },
  removalInflationMultPct: { name: '删牌涨幅倍率', fmt: 'pct' },
  removalSpawnWeightPct: { name: '删牌权重%', fmt: 'pct' },
  removalExactShareBonus: { name: '精准秘典占比+', fmt: 'pct' },
  removalCandidateBonus: { name: '卷轴候选+', fmt: 'int' },
  removalFreeKeepChancePct: { name: '删牌免毁率', fmt: 'pct' },
  specialMonsterRatePct: { name: '特殊怪概率+', fmt: 'pct' },
});

export const WEAPON_LOCAL_STATS = Object.freeze([
  'attackPower', 'critRatePct', 'cdFlatReduce', 'weaponHastePct',
  'attackRangePct', 'projCountBonus', 'pierceBonus', 'bounceBonus',
]);

export const SLOT_LOCAL_STATS = Object.freeze([
  'critRatePct', 'cdFlatReduce', 'slotDmgPct', 'slotEnergyCostPct',
  'multicastChancePct', 'onCastChargeOthers', 'slotSelfHpCostPct',
  'disableAutoCharge', 'disableAttackCharge', 'chargeSkillRechargeMult',
]);

export const DEFAULT_KEYBINDINGS = Object.freeze({
  moveUp: 'KeyW',
  moveDown: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  interactPortal: 'KeyF',
  pauseToggle: 'Space',
  toggleLootList: 'Tab',
  rotateItem: 'KeyR',
});

// ==================== Shared Pure Helper Functions ====================

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function gemLevelFromExp(totalExp) {
  const exp = Math.max(1, Math.floor(Number(totalExp) || 1));
  for (let i = GEM_EXP_THRESHOLDS.length - 1; i >= 0; i--) {
    if (exp >= GEM_EXP_THRESHOLDS[i]) return i + 1;
  }
  return 1;
}

export function gemProgressInfo(totalExp) {
  const exp = Math.max(1, Math.floor(Number(totalExp) || 1));
  const level = gemLevelFromExp(exp);
  const isMax = level >= GAME_CONFIG.GEM_MAX_LEVEL;
  const startExp = GEM_EXP_THRESHOLDS[level - 1];
  const needForNext = isMax ? 0 : 2 * startExp;
  const currentInLevel = isMax ? 0 : exp - startExp;
  return { level, totalExp: exp, isMax, startExp, currentInLevel, needForNext };
}

export function computeSkillBondLevel(distinctTierCount) {
  return Math.max(0, Math.min(4, distinctTierCount - 1));
}

export function computeCurrentDifficultyD(difficultyId, elapsedCombatSec) {
  const tMin = Math.max(0, elapsedCombatSec) / 60;
  return difficultyId + tMin / 5;
}

export function computeAffixScaleK(difficultyD) {
  const delta = Math.max(0, difficultyD - 1);
  return 1 + 0.9 * delta + 0.1 * delta * delta;
}

export function computeEliteChance(difficultyId, elapsedCombatSec) {
  const tMin = Math.max(0, elapsedCombatSec) / 60;
  const s = tMin + 5 * (difficultyId - 1);
  const x = s / (s + 15);
  return { x, eliteChance: 0.01 + 0.06 * x };
}

export function canonicalizeJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalizeJson).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalizeJson(value[k])).join(',') + '}';
}

export function crc32Hex(str) {
  let crc = 0xffffffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i);
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

export function formatStatValue(key, value) {
  const meta = STAT_LABELS[key];
  if (!meta) return String(Math.round(value * 100) / 100);
  if (meta.fmt === 'pct') return `${Math.round(value * 1000) / 10}%`;
  if (meta.fmt === 'int') return `${Math.round(value)}`;
  if (meta.fmt === 'dec1') return `${(Math.round(value * 10) / 10).toFixed(1)}`;
  if (meta.fmt === 'dec2') return `${(Math.round(value * 100) / 100).toFixed(2)}`;
  return String(value);
}

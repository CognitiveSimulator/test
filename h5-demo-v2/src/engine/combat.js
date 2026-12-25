/**
 * 60Hz Deterministic Arena Combat Simulation (Docs 04, 05, 06, 08, 10, 11, 12, 13, 14, 15, 16, 18)
 * - Weapons: dual-axis cooldown, nearest-then-lowest-UID targeting, exact closed-sector melee,
 *   swept segment-vs-circle projectiles (pierce-before-bounce, 260px bounce, shared triggerBudget, charge-before-trigger)
 * - 4 Construct Modes: roaming, follow_ranged, orbit_shield (pre-player intercept + non-bleed-through),
 *   orbit_collision (swept segment + perTargetHitCooldownSec + full-damage final hit), FIFO skill cap vs unlimited
 * - Monsters: 16 affixes with K curve, multi-skill rotation alternating with basic attack, 0.5s per-slot respawn,
 *   0/10 special monster counter, Boss 60%/30% phases, 10 statuses + CC diminishing returns + Boss frost-shatter
 * - Central Portal 4-state machine + CRITICAL same-tick portal-vs-lethal priority (locks >=1 HP, preserves S05 revive!)
 * - Smooth Auto-Move AI & isolated cosmeticRng VFX/audio emitters
 */

import {
  GAME_CONFIG,
  PORTAL_STATES,
  ITEM_CATEGORIES,
  SUMMON_MODES,
  WAVE_TABLE,
  DIFFICULTY_TABLE,
  clamp,
  computeCurrentDifficultyD,
  computeAffixScaleK,
  computeEliteChance,
} from '../core/contracts.js';
import { cosmeticRng } from './prng.js';
import {
  computeCharacterStats,
  computeWeaponLocalStats,
  computeSlotLocalStats,
  computeDamageEvent,
  computeCooldown,
  extractPassiveSpec,
  resolveHeroDef,
  resolveItemDef,
} from './stats.js';
import {
  addExpansionKills,
  resolveStarLinks,
  advanceStarWeaponAttackListeners,
} from './inventory.js';
import {
  resolveSkillDef,
  computeSkillBonds,
  chargeSlots,
  clearJustLoadedFlags,
  findBottomReadySlot,
  fireReadySlot,
  stepRechargingQueue,
  enqueueNewSkill,
  createTemporarySlots,
  refreshSlotReadyStates,
} from './queue.js';

// ==================== Exact 2D Analytical Geometry Helpers ====================

export function normalizeAngleSigned(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Shortest distance from point (px, py) to FINITE segment (x1, y1)->(x2, y2).
 * Clamps projection to [0, 1] so points past segment endpoints measure to the endpoint (Doc 08 §4).
 */
export function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Exact circle-vs-closed-sector intersection including tangency and finite boundary rays (Doc 08 §4).
 */
export function checkCircleInClosedSector(cx, cy, circleRadius, originX, originY, sectorRadius, centerAngleRad, totalArcDeg) {
  const r = Math.max(0, circleRadius);
  const R = Math.max(0, sectorRadius);
  const d = Math.hypot(cx - originX, cy - originY);

  // 1. Circle covers sector origin (including behind)
  if (d <= r + 1e-9) return true;
  // 2. Outside outer bounding radius
  if (d > R + r + 1e-9) return false;
  // 3. Full 360° circle sweep
  if (totalArcDeg >= 359.999) return true;

  // 4. Center angle inside half-arc
  const halfArcRad = (clamp(totalArcDeg, 0, 360) * Math.PI) / 360;
  const angleToTarget = Math.atan2(cy - originY, cx - originX);
  const diff = Math.abs(normalizeAngleSigned(angleToTarget - centerAngleRad));
  if (diff <= halfArcRad + 1e-9) return true;

  // 5. Shortest distance to either finite boundary ray segment <= r
  const leftAngle = centerAngleRad - halfArcRad;
  const rightAngle = centerAngleRad + halfArcRad;
  const lx = originX + Math.cos(leftAngle) * R;
  const ly = originY + Math.sin(leftAngle) * R;
  const rx = originX + Math.cos(rightAngle) * R;
  const ry = originY + Math.sin(rightAngle) * R;

  const dLeft = pointToSegmentDistance(cx, cy, originX, originY, lx, ly);
  if (dLeft <= r + 1e-9) return true;
  const dRight = pointToSegmentDistance(cx, cy, originX, originY, rx, ry);
  return dRight <= r + 1e-9;
}

/**
 * Exact swept segment (x0,y0)->(x1,y1) vs circle (cx,cy,combinedRadius) first-entry fraction t ∈ [0, 1].
 * Returns 0 if start point is already inside/tangent, or null if no intersection (Doc 08 §5.1).
 */
export function sweptSegmentCircleEntry(x0, y0, x1, y1, cx, cy, combinedRadius) {
  const R = Math.max(0, combinedRadius);
  const fx = x0 - cx;
  const fy = y0 - cy;
  const rSq = R * R;
  const startDistSq = fx * fx + fy * fy;

  if (startDistSq <= rSq + 1e-9) {
    return 0;
  }

  const dx = x1 - x0;
  const dy = y1 - y0;
  const a = dx * dx + dy * dy;
  if (a <= 1e-12) {
    return null;
  }

  const b = fx * dx + fy * dy;
  const c = startDistSq - rSq;
  const disc = b * b - a * c;
  if (disc < -1e-9) {
    return null;
  }

  const sqrtDisc = Math.sqrt(Math.max(0, disc));
  const t1 = (-b - sqrtDisc) / a;
  if (t1 >= -1e-9 && t1 <= 1 + 1e-9) {
    return clamp(t1, 0, 1);
  }
  return null;
}

/**
 * Checks if circle (cx, cy, r) intersects wide capsule band (x1,y1)->(x2,y2) with halfWidth.
 */
export function checkCircleInLineBand(cx, cy, circleRadius, x1, y1, x2, y2, bandHalfWidth) {
  const dist = pointToSegmentDistance(cx, cy, x1, y1, x2, y2);
  return dist <= circleRadius + bandHalfWidth + 1e-9;
}

// ==================== Monster & Affix Fallback Templates ====================

const FALLBACK_MONSTER_TEMPLATES = Object.freeze({
  normal_melee: { id: 'normal_melee', name: '墨影步卒', rank: 'normal', combatType: 'melee', maxHp: 68, attack: 11, armor: 5, magicResist: 5, moveSpeed: 84, radius: 14, knockbackResistPct: 0.1, ccTenacityPct: 0, immuneHardCC: false, goldDrop: 3, killCreditWeight: 1 },
  normal_ranged: { id: 'normal_ranged', name: '折纸羽卫', rank: 'normal', combatType: 'ranged', maxHp: 52, attack: 10, armor: 0, magicResist: 8, moveSpeed: 72, radius: 13, knockbackResistPct: 0, ccTenacityPct: 0, immuneHardCC: false, goldDrop: 3, killCreditWeight: 1 },
  elite_melee: { id: 'elite_melee', name: '重印铁卫', rank: 'elite', combatType: 'melee', maxHp: 580, attack: 26, armor: 45, magicResist: 25, moveSpeed: 88, radius: 28, knockbackResistPct: 0.65, ccTenacityPct: 0.4, immuneHardCC: false, goldDrop: 32, killCreditWeight: 5 },
  elite_ranged: { id: 'elite_ranged', name: '朱砂司祭', rank: 'elite', combatType: 'ranged', maxHp: 460, attack: 24, armor: 20, magicResist: 50, moveSpeed: 78, radius: 26, knockbackResistPct: 0.5, ccTenacityPct: 0.35, immuneHardCC: false, goldDrop: 32, killCreditWeight: 5 },
  boss_10: { id: 'boss_10', name: '镇匣巨像·墨钢裁决者', rank: 'boss', combatType: 'melee', maxHp: 2800, attack: 40, armor: 80, magicResist: 60, moveSpeed: 82, radius: 40, knockbackResistPct: 1.0, ccTenacityPct: 0.8, immuneHardCC: true, goldDrop: 95, killCreditWeight: 15, phaseSkills: ['affix_quake', 'affix_dash', 'affix_star_cut'] },
  boss_15: { id: 'boss_15', name: '星穹主印·万象观测者', rank: 'boss', combatType: 'ranged', maxHp: 4200, attack: 46, armor: 70, magicResist: 95, moveSpeed: 76, radius: 42, knockbackResistPct: 1.0, ccTenacityPct: 0.8, immuneHardCC: true, goldDrop: 120, killCreditWeight: 15, phaseSkills: ['affix_starfall', 'affix_quake', 'affix_star_cut'] },
  special_stat: { id: 'special_stat', name: '金箔秘偶·淬体', rank: 'special', rewardType: 'stat', combatType: 'melee', maxHp: 190, attack: 10, armor: 10, magicResist: 10, moveSpeed: 108, radius: 16, knockbackResistPct: 0.2, ccTenacityPct: 0.2, immuneHardCC: false, goldDrop: 8, killCreditWeight: 0 },
  special_skillBook: { id: 'special_skillBook', name: '金箔秘偶·典藏', rank: 'special', rewardType: 'skillBook', combatType: 'ranged', maxHp: 180, attack: 10, armor: 10, magicResist: 15, moveSpeed: 105, radius: 16, knockbackResistPct: 0.2, ccTenacityPct: 0.2, immuneHardCC: false, goldDrop: 8, killCreditWeight: 0 },
  special_itemChest: { id: 'special_itemChest', name: '金箔秘偶·百宝', rank: 'special', rewardType: 'itemChest', combatType: 'melee', maxHp: 210, attack: 11, armor: 12, magicResist: 12, moveSpeed: 106, radius: 16, knockbackResistPct: 0.2, ccTenacityPct: 0.2, immuneHardCC: false, goldDrop: 10, killCreditWeight: 0 },
  special_relicChest: { id: 'special_relicChest', name: '金箔秘偶·圣遗', rank: 'special', rewardType: 'relicChest', combatType: 'ranged', maxHp: 230, attack: 12, armor: 15, magicResist: 15, moveSpeed: 104, radius: 16, knockbackResistPct: 0.25, ccTenacityPct: 0.25, immuneHardCC: false, goldDrop: 12, killCreditWeight: 0 },
});

const ACTIVE_SKILL_AFFIX_IDS = new Set([
  'affix_dash',
  'affix_starfall',
  'affix_quake',
  'affix_star_cut',
]);

const DAMAGE_SKILL_AFFIX_IDS = new Set([
  'affix_starfall',
  'affix_quake',
  'affix_star_cut',
]);

function getWaveConfig(waveNum) {
  const idx = clamp(Math.floor(Number(waveNum) || 1) - 1, 0, WAVE_TABLE.length - 1);
  return WAVE_TABLE[idx];
}

function getDifficultyConfig(difficultyId) {
  return DIFFICULTY_TABLE.find((d) => d.id === difficultyId) || DIFFICULTY_TABLE[0];
}

function getUnlockedAffixIdsUpToWave(waveNum) {
  const unlocked = [];
  const maxW = clamp(Math.floor(Number(waveNum) || 1), 1, WAVE_TABLE.length);
  for (let i = 0; i < maxW; i++) {
    for (const aId of WAVE_TABLE[i].unlockAffixes || []) {
      if (!unlocked.includes(aId)) unlocked.push(aId);
    }
  }
  return unlocked;
}

function resolveMonsterTemplate(kindKey, combatType, rewardType, data) {
  const templates = Array.isArray(data?.monsterTemplates) ? data.monsterTemplates : [];
  if (templates.length > 0) {
    if (kindKey === 'boss_10' || kindKey === 'boss_15') {
      const b = templates.find((t) => t.id === kindKey || (t.rank === 'boss' && t.combatType === combatType));
      if (b) return b;
    } else if (kindKey === 'special') {
      const sp = templates.find((t) => t.rank === 'special' && (t.rewardType === rewardType || t.specialType === rewardType));
      if (sp) return sp;
    } else {
      const m = templates.find((t) => t.rank === kindKey && t.combatType === combatType);
      if (m) return m;
    }
  }
  if (kindKey === 'boss_10') return FALLBACK_MONSTER_TEMPLATES.boss_10;
  if (kindKey === 'boss_15') return FALLBACK_MONSTER_TEMPLATES.boss_15;
  if (kindKey === 'special') {
    return FALLBACK_MONSTER_TEMPLATES[`special_${rewardType}`] || FALLBACK_MONSTER_TEMPLATES.special_itemChest;
  }
  return FALLBACK_MONSTER_TEMPLATES[`${kindKey}_${combatType}`] || FALLBACK_MONSTER_TEMPLATES.normal_melee;
}

function rollAffixCount(rank, x, combatRng) {
  // Exact Doc 10 §6.2 probability curves
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  if (rank === 'boss') {
    p1 = 0.70 + (0.98 - 0.70) * x;
    p2 = 0.35 + (0.75 - 0.35) * x;
    p3 = 0.10 + (0.40 - 0.10) * x;
  } else if (rank === 'elite' || rank === 'special') {
    p1 = 0.30 + (0.70 - 0.30) * x;
    p2 = 0.08 + (0.32 - 0.08) * x;
    p3 = 0.02 + (0.10 - 0.02) * x;
  } else {
    p1 = 0.06 + (0.30 - 0.06) * x;
    p2 = 0.01 + (0.09 - 0.01) * x;
    p3 = 0.002 + (0.018 - 0.002) * x;
  }
  const u = combatRng.nextFloat();
  if (u < p3) return 3;
  if (u < p2) return 2;
  if (u < p1) return 1;
  return 0;
}

function filterCandidateAffixes({ wave, rank, combatType, isSplittingChild, excludeIds = [] }) {
  const unlocked = getUnlockedAffixIdsUpToWave(wave);
  const ex = new Set(excludeIds);
  return unlocked.filter((aId) => {
    if (ex.has(aId)) return false;
    // Melee normal & melee special exclude extra damage skill affixes (Doc 10 §6.3)
    if ((rank === 'normal' || rank === 'special') && combatType === 'melee' && DAMAGE_SKILL_AFFIX_IDS.has(aId)) {
      return false;
    }
    // Thorns only on elite and boss (Doc 05 §4.4 & Doc 10 §6.3)
    if (aId === 'affix_thorns' && rank !== 'elite' && rank !== 'boss') {
      return false;
    }
    // Splitting children cannot roll splitter again (Doc 10 §6.3)
    if (isSplittingChild && aId === 'affix_splitter') {
      return false;
    }
    return true;
  });
}

// ==================== Active Summon Helpers (Doc 15) ====================

function inferSummonMode(effSpec, sourceSkillId = '') {
  if (effSpec.mode && Object.values(SUMMON_MODES).includes(effSpec.mode)) {
    return effSpec.mode;
  }
  // Doc 15 §5.2 mapping for review-11 v1 JSON skills without explicit mode
  const sId = String(sourceSkillId || '');
  if (
    sId.endsWith('.b01') ||
    sId.endsWith('.b10') ||
    sId.endsWith('.b22') ||
    sId.endsWith('.b26') ||
    sId.includes('G21') ||
    sId.includes('taotie')
  ) {
    return SUMMON_MODES.ROAMING;
  }
  return SUMMON_MODES.FOLLOW_RANGED;
}

export function computeSummonExpiryMeta(summon) {
  const ratios = [];
  if (typeof summon.remainingSec === 'number' && typeof summon.initialDurationSec === 'number' && summon.initialDurationSec > 0) {
    ratios.push(clamp(summon.remainingSec / summon.initialDurationSec, 0, 1));
  }
  if (typeof summon.remainingAttacks === 'number' && typeof summon.maxAttackCount === 'number' && summon.maxAttackCount > 0) {
    ratios.push(clamp(summon.remainingAttacks / summon.maxAttackCount, 0, 1));
  }
  if (typeof summon.remainingAbsorbDamage === 'number' && typeof summon.maxAbsorbDamage === 'number' && summon.maxAbsorbDamage > 0) {
    ratios.push(clamp(summon.remainingAbsorbDamage / summon.maxAbsorbDamage, 0, 1));
  }
  if (typeof summon.remainingBlocks === 'number' && typeof summon.maxBlockCount === 'number' && summon.maxBlockCount > 0) {
    ratios.push(clamp(summon.remainingBlocks / summon.maxBlockCount, 0, 1));
  }
  if (typeof summon.remainingDealtDamage === 'number' && typeof summon.maxDealtDamage === 'number' && summon.maxDealtDamage > 0) {
    ratios.push(clamp(summon.remainingDealtDamage / summon.maxDealtDamage, 0, 1));
  }
  if (typeof summon.remainingHits === 'number' && typeof summon.maxHitCount === 'number' && summon.maxHitCount > 0) {
    ratios.push(clamp(summon.remainingHits / summon.maxHitCount, 0, 1));
  }

  const remainingBudgetRatio = ratios.length > 0 ? Math.min(...ratios) : 1;
  const impendingExpiry =
    (typeof summon.remainingSec === 'number' && summon.remainingSec <= 1.5) ||
    summon.remainingAttacks === 1 ||
    summon.remainingBlocks === 1 ||
    summon.remainingHits === 1 ||
    remainingBudgetRatio <= 0.25;

  summon.remainingBudgetRatio = remainingBudgetRatio;
  summon.impendingExpiry = impendingExpiry;
  return summon;
}

function rebalanceOrbitAndFollowAngles(summons, playerX, playerY, snapPrev = false) {
  const orbitGroups = new Map();
  const followList = [];

  for (const s of summons) {
    if (s.mode === SUMMON_MODES.ORBIT_SHIELD || s.mode === SUMMON_MODES.ORBIT_COLLISION) {
      const key = s.orbitGroupKey || `${s.mode}::${s.sourceSkillId}`;
      if (!orbitGroups.has(key)) orbitGroups.set(key, []);
      orbitGroups.get(key).push(s);
    } else if (s.mode === SUMMON_MODES.FOLLOW_RANGED) {
      followList.push(s);
    }
  }

  for (const group of orbitGroups.values()) {
    const m = group.length;
    if (m === 0) continue;
    const baseAngle = typeof group[0].groupBaseAngleRad === 'number' ? group[0].groupBaseAngleRad : group[0].orbitAngleRad || 0;
    for (let i = 0; i < m; i++) {
      const s = group[i];
      s.groupBaseAngleRad = baseAngle;
      s.orbitAngleRad = baseAngle + (Math.PI * 2 * i) / m;
      const rad = s.orbitRadiusPx || (s.mode === SUMMON_MODES.ORBIT_SHIELD ? 66 : 82);
      const nx = playerX + Math.cos(s.orbitAngleRad) * rad;
      const ny = playerY + Math.sin(s.orbitAngleRad) * rad;
      if (snapPrev || typeof s.x !== 'number') {
        s.prevX = nx;
        s.prevY = ny;
      } else {
        s.prevX = s.x;
        s.prevY = s.y;
      }
      s.x = nx;
      s.y = ny;
    }
  }

  const fCount = followList.length;
  for (let i = 0; i < fCount; i++) {
    const s = followList[i];
    const base = typeof s.orbitAngleRad === 'number' ? s.orbitAngleRad : (Math.PI * 2 * i) / Math.max(1, fCount);
    const targetAngle = (s.followPhaseBase || 0) + (Math.PI * 2 * i) / Math.max(1, fCount);
    s.orbitAngleRad = targetAngle || base;
    const rad = s.followRadiusPx || 58;
    const nx = playerX + Math.cos(s.orbitAngleRad) * rad;
    const ny = playerY + Math.sin(s.orbitAngleRad) * rad;
    s.prevX = typeof s.x === 'number' && !snapPrev ? s.x : nx;
    s.prevY = typeof s.y === 'number' && !snapPrev ? s.y : ny;
    s.x = nx;
    s.y = ny;
  }
}

// ==================== Cosmetic VFX & Sound Emitters (Zero Gameplay RNG Touch!) ====================

function emitFloatingText(combatState, x, y, text, kind = 'normal', opts = {}) {
  const jx = (cosmeticRng.nextFloat() - 0.5) * 16;
  const jy = (cosmeticRng.nextFloat() - 0.5) * 10;
  combatState.floatingTexts.push({
    id: `ft_${combatState.nextFxSeq++}`,
    x: x + jx,
    y: y - 10 + jy,
    vx: (cosmeticRng.nextFloat() - 0.5) * 18,
    vy: kind === 'crit' ? -52 : -36,
    text: String(text),
    kind,
    isCrit: Boolean(opts.isCrit),
    isBossTarget: Boolean(opts.isBossTarget),
    ageSec: 0,
    durationSec: kind === 'crit' ? 0.85 : 0.65,
  });
  if (combatState.floatingTexts.length > 140) {
    combatState.floatingTexts.splice(0, combatState.floatingTexts.length - 140);
  }
}

function emitParticles(combatState, x, y, colorTag, count = 4) {
  for (let i = 0; i < count; i++) {
    const ang = cosmeticRng.nextFloat() * Math.PI * 2;
    const spd = 35 + cosmeticRng.nextFloat() * 85;
    combatState.particles.push({
      id: `pt_${combatState.nextFxSeq++}`,
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      size: 2.5 + cosmeticRng.nextFloat() * 3,
      colorTag,
      ageSec: 0,
      durationSec: 0.25 + cosmeticRng.nextFloat() * 0.22,
    });
  }
  if (combatState.particles.length > 220) {
    combatState.particles.splice(0, combatState.particles.length - 220);
  }
}

function emitSound(combatState, name, payload = {}) {
  combatState.soundEvents.push({
    id: `snd_${combatState.nextFxSeq++}`,
    name,
    pitchStep: payload.pitchStep ?? 0,
    jitter: (cosmeticRng.nextFloat() - 0.5) * 0.04,
    payload,
    tick: combatState.waveTicks,
  });
  if (combatState.soundEvents.length > 64) {
    combatState.soundEvents.splice(0, combatState.soundEvents.length - 64);
  }
}

// ==================== Create Combat State ====================

export function createCombatState(runState, data = null, opts = {}) {
  const wave = runState.runHeader.nextWave || 1;
  const finalWave = runState.runHeader.finalWave || 15;
  const difficultyId = runState.runHeader.difficultyId || 1;
  const waveCfg = getWaveConfig(wave);

  // Recompute fresh stats at wave start
  const starLinks = resolveStarLinks(runState.inventoryState, data);
  const skillBonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
  const carryoverSummons = runState.combatCarryoverState?.activeSummons || [];
  const activeSummonCount = carryoverSummons.filter((s) => s.countsAsSummon !== false).length;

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
        currentShield: 0,
        currentHp: runState.characterState.interwaveBaseHp,
        ownedSkillCount: skillBonds.nonDerivedOwnedCount,
        removedSkillCount: runState.economyState.removedSkillCount,
        activeSummonCount,
      },
      modeId: runState.runHeader.modeId,
    },
    data,
  );

  const stats = statBundle.stats;
  const maxHp = stats.maxHp;
  const startHp = clamp(Math.round(runState.characterState.interwaveBaseHp || maxHp), 1, maxHp);
  const maxShield = Math.round(maxHp * stats.shieldCapMult);
  const initShield = Math.min(maxShield, Math.max(0, Math.round(stats.initShield)));

  // Clamp slot energies at wave start commit (Doc 07 §5.2 & Doc 14 §4.2)
  const slotStatsMap = buildSlotStatsMap(runState, stats, starLinks, statBundle.slotExpansionPenalties, data);
  refreshSlotReadyStates(
    runState.skillQueueState,
    stats,
    slotStatsMap,
    statBundle.slotExpansionPenalties,
    data,
    true,
  );

  // Build weapon runtime timers (all deployed weapons start ready on wave start!)
  const weaponTimers = {};
  for (const it of runState.inventoryState.items || []) {
    if (it.location !== 'backpack') continue;
    const def = resolveItemDef(it.defId, data);
    if ((it.category || def?.category) === ITEM_CATEGORIES.WEAPON) {
      weaponTimers[it.instanceId] = { cooldownProgress: 1.0 };
    }
  }

  // Restore carryover summons around player center (480, 320)
  const summons = carryoverSummons.map((s, idx) => {
    const ang = (Math.PI * 2 * idx) / Math.max(1, carryoverSummons.length);
    const rx = s.mode === SUMMON_MODES.ROAMING ? GAME_CONFIG.PORTAL_X + Math.cos(ang) * 32 : GAME_CONFIG.PORTAL_X;
    const ry = s.mode === SUMMON_MODES.ROAMING ? GAME_CONFIG.PORTAL_Y + Math.sin(ang) * 32 : GAME_CONFIG.PORTAL_Y;
    return computeSummonExpiryMeta({
      ...s,
      x: rx,
      y: ry,
      prevX: rx,
      prevY: ry,
      facingAngle: 0,
      hitFlashTimer: 0,
      perTargetCooldownMap: {},
    });
  });
  rebalanceOrbitAndFollowAngles(summons, GAME_CONFIG.PORTAL_X, GAME_CONFIG.PORTAL_Y, true);

  // Reset per-wave passive trigger counts (`maxPerWave`)
  for (const ps of runState.combatCarryoverState?.passiveStates || []) {
    ps.waveCounts = {};
  }

  const elapsedSec = (runState.runHeader.elapsedCombatTicks || 0) / GAME_CONFIG.LOGIC_HZ;
  const currentD = computeCurrentDifficultyD(difficultyId, elapsedSec);

  const combatState = {
    wave,
    finalWave,
    bossKind: waveCfg.bossKind || null,
    maxOnField: waveCfg.maxOnField,
    killTarget: waveCfg.killTarget,
    difficultyId,
    waveTicks: 0,
    elapsedCombatTicks: runState.runHeader.elapsedCombatTicks || 0,
    elapsedCombatSec: elapsedSec,
    currentDifficultyD: currentD,
    affixScaleK: computeAffixScaleK(currentD),
    eliteChance: computeEliteChance(difficultyId, elapsedSec).eliteChance,

    paused: Boolean(opts.paused),
    pauseReason: opts.paused ? 'manual' : null,
    speed: opts.speed || 1,
    autoMove: opts.autoMove !== undefined ? Boolean(opts.autoMove) : true,
    tickAccumulator: 0,

    // Edge-triggered portal key tracking: held key from outside never auto-triggers!
    prevInteractDown: Boolean(opts.initialInteractHeld),

    nextEntityUidNum: 1,
    nextAttackId: 1,
    nextSpawnSeq: summons.reduce((mx, s) => Math.max(mx, s.spawnSeq || 0), 0) + 1,
    nextFxSeq: 1,

    statsDirty: false,
    cachedStats: stats,
    cachedRules: statBundle.rules,
    cachedGemSynergies: statBundle.gemSynergies,
    cachedStarLinks: starLinks,
    cachedSkillBonds: skillBonds,
    cachedSlotExpansionPenalties: statBundle.slotExpansionPenalties,
    cachedBreakdown: statBundle.breakdown,
    cachedSlotStatsMap: slotStatsMap,
    cachedWeaponStatsMap: buildWeaponStatsMap(runState, stats, starLinks, data),

    player: {
      x: GAME_CONFIG.PORTAL_X,
      y: GAME_CONFIG.PORTAL_Y,
      vx: 0,
      vy: 0,
      radius: GAME_CONFIG.PLAYER_RADIUS,
      facingAngle: 0,
      currentHp: startHp,
      maxHp,
      currentShield: initShield,
      maxShield,
      invulnTimer: 0,
      dodgeFlashTimer: 0,
      hitFlashTimer: 0,
      revivesLeft: runState.characterState.revivesLeft || 0,
    },

    portal: {
      x: GAME_CONFIG.PORTAL_X,
      y: GAME_CONFIG.PORTAL_Y,
      radius: GAME_CONFIG.PORTAL_INTERACT_RADIUS,
      state: PORTAL_STATES.DORMANT,
      portalOpen: false,
      inRange: true,
      canInteract: false,
      promptText: null,
    },

    boss: null,
    waveKills: 0,
    specialKillProgress: 0,
    specialSpawnsThisWave: 0,
    skipNextRespawnCount: 0,
    respawnTimers: [],
    chestsCollectedThisWave: [],
    chestCountThisWave: 0,
    goldEarnedThisWave: 0,
    g10GoldTriggersThisWave: 0,
    g23NormalKillsThisWave: 0,
    gemPeriodicTimers: { G08: 0, G15: 0, G20: 0, G18_cd: 0 },
    castPitchChain: { count: 0, resetTimer: 0 },
    lastDamageSource: null,

    weaponTimers,
    activeAttacks: {},
    pendingMeleeStrikes: [],
    enemies: [],
    deadEnemyUidSet: new Set(),
    telegraphs: [],
    enemyProjectiles: [],
    friendlyProjectiles: [],
    summons,
    loot: [],
    slashArcs: [],
    aoeRipples: [],
    floatingTexts: [],
    particles: [],
    soundEvents: [],
    screenShake: { intensity: 0, remainingSec: 0 },

    waveStats: {
      weapons: {},
      skills: {},
      summonDamage: 0,
      passiveDamage: 0,
      autoChargeGenerated: 0,
      chainChargeGenerated: 0,
      totalWaveDamage: 0,
      elapsedWaveSec: 0,
    },

    exitTriggered: false,
    enteredPortalAt1Hp: false,
    defeatTriggered: false,
    ended: false,
    instantAchievementsUnlocked: [],
  };

  // Alias `monsters` to `enemies` for defensive renderer compatibility
  combatState.monsters = combatState.enemies;

  // Track peak permanent slots deployed
  const permSlotCount = runState.skillQueueState.activeSlotStack.filter((s) => s.slotKind !== 'temporary').length;
  if (permSlotCount > (runState.runTelemetry.peaks.maxPermanentSlotsDeployed || 0)) {
    runState.runTelemetry.peaks.maxPermanentSlotsDeployed = permSlotCount;
  }
  if (initShield > (runState.runTelemetry.peaks.maxShieldReached || 0)) {
    runState.runTelemetry.peaks.maxShieldReached = initShield;
  }

  // Spawn initial wave monsters at arena perimeter up to `maxOnField`
  for (let i = 0; i < waveCfg.maxOnField; i++) {
    spawnRegularMonster(runState, combatState, data);
  }

  // Dispatch `onWaveStart` triggers (including G21 Taotie construct & start-of-wave temporary slot talents)
  dispatchPassiveEvent(runState, combatState, 'onWaveStart', {}, data);
  if (combatState.cachedGemSynergies.activeIds.includes('G21') && !hasDeclarativeGemTrigger(combatState, 'G21')) {
    spawnSummonEntities(
      runState,
      combatState,
      {
        type: 'summon',
        mode: SUMMON_MODES.ROAMING,
        count: 1,
        durationSec: 30,
        attackIntervalSec: 1.5,
        attackRangePx: 240,
        damage: {
          damageTrack: 'physical',
          extraTags: ['physical', 'direct', 'summon'],
          scalings: [{ stat: 'attackPower', coeff: 1.6 }],
          procCoeff: 0.25,
        },
      },
      { sourceSkillId: 'gemSynergy:G21', name: '饕餮构装体', anchorX: combatState.player.x, anchorY: combatState.player.y },
      data,
    );
  }

  // Hero / Soul-Link start-of-wave temporary slots (if configured on hero talent)
  if (!opts.skipWaveStartTempSlots) {
    const heroIds = [runState.lineup.primaryHeroId, ...(runState.lineup.soulLinkHeroIds || [])].filter(Boolean);
    for (const hId of heroIds) {
      const hDef = resolveHeroDef(hId, data);
      const spec = extractPassiveSpec(hDef);
      if (spec.temporarySlots && (spec.temporarySlots.trigger === 'onWaveStart' || (wave === 1 && spec.temporarySlots.trigger !== 'manual'))) {
        createTemporarySlots(runState.skillQueueState, spec.temporarySlots, data);
      }
    }
    clearJustLoadedFlags(runState.skillQueueState);
  }

  updatePeakTelemetry(runState, combatState);
  return combatState;
}

function buildSlotStatsMap(runState, globalStats, starLinks, slotExpansionPenalties, data) {
  const map = {};
  const timedBuffs = runState.combatCarryoverState?.activeTimedBuffs || [];
  for (const slot of runState.skillQueueState.activeSlotStack || []) {
    let modDef = null;
    if (slot.slotKind === 'module' && slot.sourceModuleInstanceId) {
      const modItem = (runState.inventoryState.items || []).find((it) => it.instanceId === slot.sourceModuleInstanceId);
      if (modItem) modDef = resolveItemDef(modItem.defId, data);
    }
    const starMods = starLinks?.slotModifiers?.[slot.slotId] || [];
    const slotBuffs = timedBuffs.filter(
      (b) => b.target && typeof b.target === 'object' && b.target.permanentSlotId === slot.slotId,
    );
    map[slot.slotId] = computeSlotLocalStats(
      globalStats,
      slot,
      modDef,
      starMods,
      slotBuffs,
      slotExpansionPenalties,
    );
  }
  return map;
}

function buildWeaponStatsMap(runState, globalStats, starLinks, data) {
  const map = {};
  for (const it of runState.inventoryState.items || []) {
    if (it.location !== 'backpack') continue;
    const def = resolveItemDef(it.defId, data);
    if ((it.category || def?.category) === ITEM_CATEGORIES.WEAPON && def) {
      const starMods = starLinks?.weaponModifiers?.[it.instanceId] || [];
      map[it.instanceId] = computeWeaponLocalStats(globalStats, def, starMods);
    }
  }
  return map;
}

function recomputeLiveCombatStats(runState, combatState, data) {
  // Compute strongest affix_dampener aura around player (Doc 05 §4.4: radius 4*R, 1% of A per sec)
  let maxDampener = 0;
  const px = combatState.player.x;
  const py = combatState.player.y;
  for (const e of combatState.enemies) {
    if (e.hp <= 0 || !e.affixIds?.includes('affix_dampener')) continue;
    const d = Math.hypot(e.x - px, e.y - py);
    if (d <= 4 * e.radius + combatState.player.radius) {
      const sup = 0.01 * e.attack * (e.affixScale || 1);
      if (sup > maxDampener) maxDampener = sup;
    }
  }

  const skillBonds = computeSkillBonds(runState.skillQueueState.ownedSkills, data);
  const activeSummonCount = combatState.summons.filter((s) => s.countsAsSummon !== false).length;

  const statBundle = computeCharacterStats(
    {
      primaryHeroId: runState.lineup.primaryHeroId,
      soulLinkHeroIds: runState.lineup.soulLinkHeroIds,
      metaSnapshot: runState.metaSnapshot,
      items: runState.inventoryState.items,
      starLinks: combatState.cachedStarLinks,
      skillBonds,
      growthLedger: runState.characterState.growthLedger,
      specialMonsterBonuses: runState.characterState.specialMonsterBonuses,
      activeTimedBuffs: runState.combatCarryoverState?.activeTimedBuffs || [],
      runtimeResources: {
        currentGold: runState.economyState.currentGold,
        currentShield: combatState.player.currentShield,
        currentHp: combatState.player.currentHp,
        ownedSkillCount: skillBonds.nonDerivedOwnedCount,
        removedSkillCount: runState.economyState.removedSkillCount,
        activeSummonCount,
        dampenerAutoChargeSuppression: maxDampener,
      },
      modeId: runState.runHeader.modeId,
    },
    data,
  );

  const stats = statBundle.stats;
  combatState.cachedStats = stats;
  combatState.cachedRules = statBundle.rules;
  combatState.cachedGemSynergies = statBundle.gemSynergies;
  combatState.cachedSkillBonds = skillBonds;
  combatState.cachedSlotExpansionPenalties = statBundle.slotExpansionPenalties;
  combatState.cachedBreakdown = statBundle.breakdown;
  combatState.cachedSlotStatsMap = buildSlotStatsMap(
    runState,
    stats,
    combatState.cachedStarLinks,
    statBundle.slotExpansionPenalties,
    data,
  );
  combatState.cachedWeaponStatsMap = buildWeaponStatsMap(runState, stats, combatState.cachedStarLinks, data);

  combatState.player.maxHp = stats.maxHp;
  combatState.player.currentHp = Math.min(combatState.player.currentHp, stats.maxHp);
  combatState.player.maxShield = Math.round(stats.maxHp * stats.shieldCapMult);
  combatState.player.currentShield = Math.min(combatState.player.currentShield, combatState.player.maxShield);

  refreshSlotReadyStates(
    runState.skillQueueState,
    stats,
    combatState.cachedSlotStatsMap,
    statBundle.slotExpansionPenalties,
    data,
    false,
  );
  combatState.statsDirty = false;
}

function updatePeakTelemetry(runState, combatState) {
  const peaks = runState.runTelemetry.peaks;
  if (combatState.player.currentShield > (peaks.maxShieldReached || 0)) {
    peaks.maxShieldReached = Math.round(combatState.player.currentShield);
  }
  const activeSummons = combatState.summons.filter((s) => s.countsAsSummon !== false).length;
  if (activeSummons > (peaks.maxActiveSummons || 0)) {
    peaks.maxActiveSummons = activeSummons;
  }
  if (runState.economyState.currentGold > (peaks.maxGoldHeld || 0)) {
    peaks.maxGoldHeld = runState.economyState.currentGold;
  }
  const tempCount = runState.skillQueueState.activeSlotStack.filter((s) => s.slotKind === 'temporary').length;
  if (tempCount > (peaks.maxConcurrentTempSlots || 0)) {
    peaks.maxConcurrentTempSlots = tempCount;
  }
}

// ==================== Monster Spawning (Doc 05 §4.4 & Doc 10 §5–6) ====================

function pickPerimeterSpawnPoint(combatRng, margin = 26) {
  const w = GAME_CONFIG.ARENA_WIDTH;
  const h = GAME_CONFIG.ARENA_HEIGHT;
  const side = combatRng.nextInt(0, 3);
  if (side === 0) return [combatRng.nextRange(margin, w - margin), margin];
  if (side === 1) return [w - margin, combatRng.nextRange(margin, h - margin)];
  if (side === 2) return [combatRng.nextRange(margin, w - margin), h - margin];
  return [margin, combatRng.nextRange(margin, h - margin)];
}

function instantiateMonster(runState, combatState, opts, data) {
  const combatRng = runState.rng.combat;
  const wave = combatState.wave;
  const waveCfg = getWaveConfig(wave);
  const diffCfg = getDifficultyConfig(combatState.difficultyId);
  const elapsedSec = combatState.elapsedCombatSec;
  const tMin = Math.max(0, elapsedSec) / 60;
  const D = computeCurrentDifficultyD(combatState.difficultyId, elapsedSec);
  const K = computeAffixScaleK(D);
  const { x: curveX } = computeEliteChance(combatState.difficultyId, elapsedSec);

  const rank = opts.rank;
  const combatType = opts.combatType;
  const rewardType = opts.rewardType || null;
  const isSplittingChild = Boolean(opts.isSplittingChild);
  const isWaveBoss = Boolean(opts.isWaveBoss);
  const template = resolveMonsterTemplate(
    rank === 'boss' ? (wave <= 10 ? 'boss_10' : 'boss_15') : rank,
    combatType,
    rewardType,
    data,
  );

  // Record encounter in codex telemetry
  if (!combatState.encounteredMonsters) combatState.encounteredMonsters = new Set();
  combatState.encounteredMonsters.add(template.id);

  // Base H0 and A0 before affixes (Doc 10 §6.4)
  const H0 =
    typeof opts.overrideBaseHp === 'number'
      ? opts.overrideBaseHp
      : (Number(template.maxHp) || 60) * waveCfg.hpMult * diffCfg.hpMult * (1 + 0.04 * tMin);
  const A0 =
    (Number(template.attack) || 10) * waveCfg.atkMult * diffCfg.atkMult * (1 + 0.02 * tMin);

  // Roll affixes (Doc 10 §6.2–6.3)
  const rawBossPhaseSkills =
    rank === 'boss'
      ? template.phaseSkills || (combatType === 'melee' ? ['affix_quake', 'affix_dash', 'affix_star_cut'] : ['affix_starfall', 'affix_quake', 'affix_star_cut'])
      : [];
  const normalizedBossPhaseSkills = rawBossPhaseSkills
    .map((ps, idx) => {
      const fallbackHpPct = idx === 0 ? 1.0 : idx === 1 ? 0.60 : 0.30;
      if (typeof ps === 'string') {
        return { skillId: ps, unlockHpPct: fallbackHpPct };
      }
      if (ps && typeof ps === 'object') {
        const sId = ps.affixId || ps.skillId || ps.id;
        const uPct = typeof ps.unlockHpPct === 'number' ? ps.unlockHpPct : fallbackHpPct;
        return sId ? { skillId: String(sId), unlockHpPct: uPct } : null;
      }
      return null;
    })
    .filter(Boolean);
  const bossPhaseSkillIds = normalizedBossPhaseSkills.map((p) => p.skillId);

  const desiredAffixCount =
    typeof opts.forceAffixCount === 'number' ? opts.forceAffixCount : rollAffixCount(rank, curveX, combatRng);
  const pool = filterCandidateAffixes({
    wave,
    rank,
    combatType,
    isSplittingChild,
    excludeIds: bossPhaseSkillIds,
  });
  const affixIds = Array.isArray(opts.forceAffixIds)
    ? opts.forceAffixIds
    : combatRng.sampleWithoutReplacement(pool, desiredAffixCount);

  if (!combatState.encounteredAffixes) combatState.encounteredAffixes = new Set();
  for (const aId of affixIds) combatState.encounteredAffixes.add(aId);

  // Step 1: Additive stat increments on H0, A0, baseSpeed, baseRadius (Doc 10 §6.6)
  let hpAddPct = 0;
  let atkAddPct = 0;
  let speedAddPct = 0;
  let radiusAddPct = 0;
  let armorAdd = 0;
  let mrAdd = 0;
  let kbReduceSum = 0;
  let ccReduceSum = 0;
  let shieldAddPct = 0;
  let basicCdSpeedAdd = 0;

  for (const aId of affixIds) {
    if (aId === 'affix_stout') hpAddPct += 0.15;
    else if (aId === 'affix_light_armor') armorAdd += 0.50 * K * A0;
    else if (aId === 'affix_fleet') speedAddPct += 0.10;
    else if (aId === 'affix_might') atkAddPct += 0.50;
    else if (aId === 'affix_armored') {
      armorAdd += 2.00 * K * A0;
      hpAddPct += 0.25;
      kbReduceSum += 0.40;
    } else if (aId === 'affix_arcane_veil') {
      mrAdd += 2.00 * K * A0;
      hpAddPct += 0.25;
    } else if (aId === 'affix_phase_shield') {
      shieldAddPct += 2.00;
    } else if (aId === 'affix_haste') {
      speedAddPct += 0.35;
      basicCdSpeedAdd += 0.30;
    } else if (aId === 'affix_colossus') {
      hpAddPct += 0.80;
      radiusAddPct += 0.30;
      ccReduceSum += 0.50;
      kbReduceSum += 0.60;
    }
  }

  const finalMaxHp = Math.max(1, H0 * (1 + K * hpAddPct));
  const finalAttack = Math.max(1, A0 * (1 + K * atkAddPct));
  const finalMoveSpeed = Math.max(20, (Number(template.moveSpeed) || 75) * (1 + K * speedAddPct));
  const finalRadius = Math.max(8, (Number(template.radius) || 14) * (1 + K * radiusAddPct));
  const finalArmor = (Number(template.armor) || 0) + armorAdd;
  const finalMr = (Number(template.magicResist) || 0) + mrAdd;

  const r0Kb = clamp(Number(template.knockbackResistPct) || 0, 0, 1);
  const finalKbResist = clamp(r0Kb + (1 - r0Kb) * Math.min(1, kbReduceSum * K), 0, 1);
  const r0Cc = clamp(Number(template.ccTenacityPct) || 0, 0, 1);
  const finalCcTenacity = clamp(r0Cc + (1 - r0Cc) * Math.min(1, ccReduceSum * K), 0, 1);

  const baseTemplateShield = Number(template.maxShield) || 0;
  const finalMaxShield = baseTemplateShield + finalMaxHp * shieldAddPct * K;
  const shieldRegenDelay = affixIds.includes('affix_phase_shield') ? 3.5 : Number(template.shieldRegenDelay) || 0;

  // Build ordered active skill rotation list: Boss phase skills first, then active affix skills (Doc 10 §3.1 & §5.3)
  const activeSkills = [];
  for (let i = 0; i < normalizedBossPhaseSkills.length; i++) {
    const ps = normalizedBossPhaseSkills[i];
    activeSkills.push({
      skillId: ps.skillId,
      isPhaseSkill: true,
      unlockHpPct: ps.unlockHpPct,
      unlocked: i === 0 || ps.unlockHpPct >= 0.999, // Phase 1 unlocked on entry, 60% unlocks idx 1, 30% unlocks idx 2
      phaseIndex: i,
      cooldownTimer: 0,
    });
  }
  for (const aId of affixIds) {
    if (ACTIVE_SKILL_AFFIX_IDS.has(aId) && !activeSkills.some((s) => s.skillId === aId)) {
      activeSkills.push({
        skillId: aId,
        isPhaseSkill: false,
        unlocked: true,
        phaseIndex: -1,
        cooldownTimer: 0,
      });
    }
  }

  const hasBasicAttack =
    combatType === 'ranged' || ((rank === 'elite' || rank === 'boss') && combatType === 'melee');
  const baseBasicCd = combatType === 'ranged' ? 2.5 : 2.0;
  const basicAttackCooldownSec = baseBasicCd / (1 + basicCdSpeedAdd * K);

  const uidNum = combatState.nextEntityUidNum++;
  const uid = `en_${uidNum}`;

  const enemy = {
    uid,
    uidNum,
    templateId: template.id,
    name: template.name || '异界纸偶',
    rank,
    combatType,
    rewardType,
    isWaveBoss,
    isSplittingChild,
    occupiesCapSlot: rank !== 'special',

    x: opts.x,
    y: opts.y,
    vx: 0,
    vy: 0,
    facingAngle: Math.atan2(combatState.player.y - opts.y, combatState.player.x - opts.x),
    radius: finalRadius,

    hp: finalMaxHp,
    maxHp: finalMaxHp,
    currentShield: finalMaxShield,
    maxShield: finalMaxShield,
    shieldRegenDelay,
    timeSinceLastDamaged: 0,

    armor: finalArmor,
    magicResist: finalMr,
    damageTakenPct: Number(template.damageTakenPct) || 0,
    frostShatterVulnPct: 0,
    frostShatterTimer: 0,

    attack: finalAttack,
    moveSpeed: finalMoveSpeed,
    knockbackResistPct: finalKbResist,
    ccTenacityPct: finalCcTenacity,
    immuneHardCC: Boolean(template.immuneHardCC || rank === 'boss'),

    goldDrop: isSplittingChild ? 0 : Number(template.goldDrop) || 3,
    killCreditWeight: isSplittingChild || rank === 'special' ? 0 : Number(template.killCreditWeight ?? 1),

    affixIds,
    affixScale: K,
    thornsCdTimer: 0,
    spawnGraceTimer: Number(opts.spawnGraceSec) || 0,
    contactCdTimer: 0,
    hitFlashTimer: 0,

    // Rotation & Action state (Doc 10 §3)
    hasBasicAttack,
    basicAttackCooldownSec,
    basicCooldownTimer: 0,
    activeSkills,
    rotationCursor: 0,
    lastActionWasSkill: false,
    globalActionGapTimer: 0,
    activeTelegraphId: null,
    phase60Unlocked: false,
    phase30Unlocked: false,

    // 10 Standardized Statuses + CC Diminishing Returns (Doc 05 §4.3 & Doc 06 §6.3)
    statuses: {},
    dotBatches: {
      bleed: [],
      burn: [],
      poison: [],
    },
    poisonTickClock: 0,
    hardCcWindowTimer: 0,
    hardCcCountInWindow: 0,
    unstoppableTimer: 0,
  };

  combatState.enemies.push(enemy);
  return enemy;
}

export function spawnRegularMonster(runState, combatState, data, opts = {}) {
  const combatRng = runState.rng.combat;
  const [sx, sy] = opts.position || pickPerimeterSpawnPoint(combatRng);
  // 28% ranged, 72% melee from Wave 2+, Wave 1 mostly melee with occasional ranged
  const combatType =
    opts.combatType || (combatRng.chance(combatState.wave === 1 ? 0.2 : 0.32) ? 'ranged' : 'melee');
  const { eliteChance } = computeEliteChance(combatState.difficultyId, combatState.elapsedCombatSec);
  const isElite = !opts.forceNormal && combatRng.chance(eliteChance);

  return instantiateMonster(
    runState,
    combatState,
    {
      rank: isElite ? 'elite' : 'normal',
      combatType,
      x: sx,
      y: sy,
      isSplittingChild: opts.isSplittingChild,
      overrideBaseHp: opts.overrideBaseHp,
    },
    data,
  );
}

export function spawnSpecialRewardMonster(runState, combatState, data, forceRewardType = null) {
  const combatRng = runState.rng.combat;
  const types = ['stat', 'skillBook', 'itemChest', 'relicChest'];
  const rewardType = forceRewardType || combatRng.pickOne(types) || 'itemChest';
  const [sx, sy] = pickPerimeterSpawnPoint(combatRng);
  const combatType = rewardType === 'skillBook' || rewardType === 'relicChest' ? 'ranged' : 'melee';

  return instantiateMonster(
    runState,
    combatState,
    {
      rank: 'special',
      rewardType,
      combatType,
      x: sx,
      y: sy,
    },
    data,
  );
}

export function summonWaveBoss(runState, combatState, data) {
  const combatType = combatState.bossKind === 'ranged' ? 'ranged' : 'melee';
  const occupiedSlots =
    combatState.enemies.filter((e) => e.hp > 0 && e.occupiesCapSlot).length +
    combatState.respawnTimers.length;

  // Boss never blocks on full cap: temporarily overflow +1 and skip next 0.5s respawn (Doc 10 §5.1 & Doc 14 §3.1)
  if (occupiedSlots >= combatState.maxOnField) {
    combatState.skipNextRespawnCount += 1;
  }

  const boss = instantiateMonster(
    runState,
    combatState,
    {
      rank: 'boss',
      combatType,
      isWaveBoss: true,
      x: GAME_CONFIG.PORTAL_X,
      y: GAME_CONFIG.PORTAL_Y,
      spawnGraceSec: GAME_CONFIG.BOSS_SPAWN_GRACE_SEC,
    },
    data,
  );

  combatState.boss = boss;
  combatState.portal.state = PORTAL_STATES.BOSS_ACTIVE;
  combatState.portal.portalOpen = false;
  combatState.aoeRipples.push({
    id: `rip_${combatState.nextFxSeq++}`,
    x: GAME_CONFIG.PORTAL_X,
    y: GAME_CONFIG.PORTAL_Y,
    radius: 96,
    ageSec: 0,
    durationSec: 0.7,
    colorTag: 'boss',
    isEnemy: true,
  });
  emitSound(combatState, 'boss_summon', { bossId: boss.templateId });
  return boss;
}

// ==================== Status Application & DoT Batches (Doc 05 §4.3 & Doc 06 §6.3) ====================

const DEFAULT_STATUS_DURATIONS = Object.freeze({
  soaked: 6.0,
  shock: 5.0,
  chill: 4.0,
  freeze: 1.5,
  vulnerable: 5.0,
  weak: 5.0,
  sunder: 6.0,
});

const STATUS_STACK_CAPS = Object.freeze({
  bleed: 999,
  burn: 999,
  poison: 9999,
  soaked: 3,
  shock: 10,
  chill: 10,
  freeze: 1,
  vulnerable: 10,
  weak: 8,
  sunder: 15,
});

export function getEnemyStatusStacks(enemy, statusId) {
  const entry = enemy?.statuses?.[statusId];
  if (!entry) return 0;
  return typeof entry === 'number' ? entry : entry.stacks || 0;
}

function syncDoTStatusSummary(enemy, statusId) {
  const batches = enemy.dotBatches[statusId] || [];
  let totalStacks = 0;
  let maxRem = 0;
  for (const b of batches) {
    totalStacks += b.stacks;
    if ((b.remainingSec || 99) > maxRem) maxRem = b.remainingSec || 99;
  }
  if (totalStacks > 0) {
    enemy.statuses[statusId] = { stacks: totalStacks, remainingSec: maxRem };
  } else {
    delete enemy.statuses[statusId];
  }
}

function interruptEnemyTelegraph(combatState, enemy) {
  if (!enemy.activeTelegraphId) return;
  const idx = combatState.telegraphs.findIndex((t) => t.id === enemy.activeTelegraphId);
  if (idx >= 0) combatState.telegraphs.splice(idx, 1);
  enemy.activeTelegraphId = null;
  enemy.globalActionGapTimer = GAME_CONFIG.MONSTER_GLOBAL_SKILL_GAP_SEC;
}

export function applyStatusToEnemy(runState, combatState, enemy, spec, ctx = {}, data = null) {
  if (!enemy || enemy.hp <= 0) return;
  const statusId = spec.statusId;
  const stats = combatState.cachedStats;
  const combatRng = runState.rng.combat;

  // Scale stacks by statusPotencyPct (fractional probability carry, Doc 05 §2.5 & Doc 06 §6.3)
  let rawStacks = Math.max(1, Number(spec.stacks) || 1);
  if (statusId === 'poison') {
    const soakedStacks = getEnemyStatusStacks(enemy, 'soaked');
    if (soakedStacks > 0) {
      rawStacks += soakedStacks;
    }
  }
  const potencyMult = Math.max(0.25, 1 + (stats.statusPotencyPct || 0));
  const scaled = statusId === 'freeze' ? 1 : rawStacks * potencyMult;
  let finalStacks = Math.floor(scaled);
  const frac = scaled - finalStacks;
  if (frac > 1e-6 && combatRng.chance(frac)) {
    finalStacks += 1;
  }
  finalStacks = Math.max(1, finalStacks);

  const durMult = 1 + clamp(stats.statusDurationPct || 0, -0.50, 2.00);

  if (statusId === 'bleed' || statusId === 'burn') {
    const cap = STATUS_STACK_CAPS[statusId];
    const currentTotal = getEnemyStatusStacks(enemy, statusId);
    const toAdd = Math.max(0, Math.min(finalStacks, cap - currentTotal));
    if (toAdd <= 0) return;
    const baseDur = Math.max(0.5, Number(spec.durationSec) || 3.0);
    const intrinsicTags = statusId === 'bleed' ? ['physical', 'bleed', 'dot'] : ['magic', 'fire', 'burn', 'dot'];
    enemy.dotBatches[statusId].push({
      stacks: toAdd,
      remainingSec: baseDur * durMult,
      tickTimer: 0.5,
      tickDamage: {
        ...spec.tickDamage,
        damageTrack: statusId === 'bleed' ? 'physical' : 'magic',
        extraTags: Array.from(new Set([...(spec.tickDamage?.extraTags || []), ...intrinsicTags])),
      },
      skillTags: ctx.skillTags || [],
      skillSchool: ctx.skillSchool || null,
      sourceId: ctx.sourceId || 'status',
      slotDmgPct: Number(ctx.slotDmgPct) || 0,
    });
    syncDoTStatusSummary(enemy, statusId);
    return;
  }

  if (statusId === 'poison') {
    const wasEmpty = enemy.dotBatches.poison.length === 0;
    enemy.dotBatches.poison.push({
      stacks: finalStacks,
      tickDamage: {
        ...spec.tickDamage,
        damageTrack: 'magic',
        extraTags: Array.from(new Set([...(spec.tickDamage?.extraTags || []), 'magic', 'venom', 'poison', 'dot'])),
      },
      skillTags: ctx.skillTags || [],
      skillSchool: ctx.skillSchool || null,
      sourceId: ctx.sourceId || 'status',
      slotDmgPct: Number(ctx.slotDmgPct) || 0,
    });
    if (wasEmpty) {
      enemy.poisonTickClock = 1.0;
    }
    syncDoTStatusSummary(enemy, 'poison');
    return;
  }

  if (statusId === 'freeze') {
    // Boss / immuneHardCC converts Freeze into immediate Frost Shatter damage + 3s +20% vuln without interrupting! (Doc 05 §4.3)
    if (enemy.immuneHardCC) {
      enemy.frostShatterVulnPct = 0.20;
      enemy.frostShatterTimer = 3.0;
      dealDamageToEnemy(
        runState,
        combatState,
        enemy,
        {
          damageTrack: 'magic',
          extraTags: ['magic', 'frost', 'direct'],
          scalings: [
            { stat: 'spellPower', coeff: 1.4 },
            { stat: 'attackPower', coeff: 0.6 },
          ],
          procCoeff: 0,
        },
        { sourceType: 'passive', sourceId: 'frost_shatter', slotDmgPct: 0 },
        data,
      );
      emitFloatingText(combatState, enemy.x, enemy.y - enemy.radius, '霜爆!', 'status', { isBossTarget: enemy.rank === 'boss' });
      return;
    }

    // CC Diminishing Returns on non-boss enemies (Doc 05 §4.3: 6s window, 0.6x per repeat, 3rd grants 1.5s unstoppable)
    if (enemy.unstoppableTimer > 0) {
      return;
    }
    const dimMult = Math.pow(0.6, enemy.hardCcCountInWindow);
    const freezeDur = 1.5 * Math.max(0.1, 1 - enemy.ccTenacityPct) * dimMult;
    enemy.statuses.freeze = { stacks: 1, remainingSec: freezeDur };
    interruptEnemyTelegraph(combatState, enemy);

    enemy.hardCcWindowTimer = 6.0;
    enemy.hardCcCountInWindow += 1;
    if (enemy.hardCcCountInWindow >= 3) {
      enemy.unstoppableTimer = 1.5;
      enemy.hardCcCountInWindow = 0;
    }
    return;
  }

  if (statusId === 'chill') {
    const prev = getEnemyStatusStacks(enemy, 'chill');
    const next = prev + finalStacks;
    if (next >= 10) {
      delete enemy.statuses.chill;
      applyStatusToEnemy(runState, combatState, enemy, { statusId: 'freeze', stacks: 1 }, ctx, data);
    } else {
      enemy.statuses.chill = { stacks: next, remainingSec: DEFAULT_STATUS_DURATIONS.chill * durMult };
    }
    return;
  }

  // Standard capped duration statuses: soaked, shock, vulnerable, weak, sunder
  const cap = STATUS_STACK_CAPS[statusId] || 10;
  const baseDur = DEFAULT_STATUS_DURATIONS[statusId] || 5.0;
  const prev = getEnemyStatusStacks(enemy, statusId);
  enemy.statuses[statusId] = {
    stacks: Math.min(cap, prev + finalStacks),
    remainingSec: baseDur * durMult,
  };
}

// ==================== Damage Application, Kills & Passive Triggers ====================

function recordDamageTelemetry(runState, combatState, sourceType, sourceId, actualDamage) {
  if (actualDamage <= 0) return;
  combatState.waveStats.totalWaveDamage += actualDamage;
  const bd = runState.runTelemetry.combatBreakdown;

  if (sourceType === 'weapon' && sourceId) {
    if (!bd.weapons[sourceId]) {
      bd.weapons[sourceId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
    }
    bd.weapons[sourceId].totalDamage += actualDamage;
    if (!combatState.waveStats.weapons[sourceId]) {
      combatState.waveStats.weapons[sourceId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
    }
    combatState.waveStats.weapons[sourceId].totalDamage += actualDamage;
  } else if (sourceType === 'skill' && sourceId) {
    if (!bd.skills[sourceId]) {
      bd.skills[sourceId] = { casts: 0, echoCasts: 0, totalDamage: 0 };
    }
    bd.skills[sourceId].totalDamage += actualDamage;
    if (!combatState.waveStats.skills[sourceId]) {
      combatState.waveStats.skills[sourceId] = { casts: 0, echoCasts: 0, totalDamage: 0 };
    }
    combatState.waveStats.skills[sourceId].totalDamage += actualDamage;
  } else if (sourceType === 'summon') {
    combatState.waveStats.summonDamage += actualDamage;
    if (sourceId && !sourceId.startsWith('gemSynergy:') && !sourceId.startsWith('skillBond:')) {
      if (!bd.skills[sourceId]) bd.skills[sourceId] = { casts: 0, echoCasts: 0, totalDamage: 0 };
      bd.skills[sourceId].totalDamage += actualDamage;
    }
  } else {
    combatState.waveStats.passiveDamage += actualDamage;
  }
}

function dealDamageToEnemy(runState, combatState, enemy, damageSpec, ctx = {}, data = null) {
  if (!enemy || enemy.hp <= 0) return { actualDamage: 0, killed: false, dmgEvent: null };

  const stats = combatState.cachedStats;
  const isMoving = Math.hypot(enemy.vx || 0, enemy.vy || 0) > 5;

  const dmgEvent = computeDamageEvent({
    damageSpec,
    attackerStats: stats,
    attackerRules: combatState.cachedRules,
    target: enemy,
    skillTags: ctx.skillTags || [],
    slotDmgPct: ctx.slotDmgPct || 0,
    localAttackPower: ctx.localAttackPower ?? null,
    localCritRatePct: ctx.localCritRatePct ?? null,
    runtimeResources: {
      currentShield: combatState.player.currentShield,
      currentGold: runState.economyState.currentGold,
    },
    isSummonEntityAttack: Boolean(ctx.isSummonEntityAttack),
    stackMultiplier: ctx.stackMultiplier || 1,
    isTargetMoving: isMoving,
    rng: runState.rng.combat,
  });

  if (dmgEvent.finalDamage <= 0) {
    return { actualDamage: 0, killed: false, dmgEvent };
  }

  let remaining = dmgEvent.finalDamage;
  let shieldAbsorbed = 0;
  let hpRemoved = 0;

  if (!dmgEvent.bypassesShield && enemy.currentShield > 0) {
    shieldAbsorbed = Math.min(enemy.currentShield, remaining);
    enemy.currentShield -= shieldAbsorbed;
    remaining -= shieldAbsorbed;
  }
  if (remaining > 0) {
    hpRemoved = Math.min(enemy.hp, remaining);
    enemy.hp -= hpRemoved;
  }

  const actualDamage = shieldAbsorbed + hpRemoved;
  enemy.timeSinceLastDamaged = 0;
  enemy.hitFlashTimer = 0.12;

  recordDamageTelemetry(runState, combatState, ctx.sourceType || 'passive', ctx.sourceId, actualDamage);

  // Lifesteal healing
  if (actualDamage > 0 && stats.lifestealPct > 0 && !dmgEvent.effectiveTags.includes('reflect')) {
    healPlayer(combatState, actualDamage * stats.lifestealPct, false);
  }

  // Emit floating damage stamp
  const ftKind = dmgEvent.isCrit ? 'crit' : dmgEvent.effectiveTags.includes('dot') ? 'dot' : 'normal';
  emitFloatingText(combatState, enemy.x, enemy.y - enemy.radius * 0.5, Math.round(dmgEvent.finalDamage), ftKind, {
    isCrit: dmgEvent.isCrit,
    isBossTarget: enemy.rank === 'boss',
  });

  // Shock bonus lightning pop on direct hit (Doc 05 §4.3)
  const shockStacks = getEnemyStatusStacks(enemy, 'shock');
  if (
    shockStacks > 0 &&
    enemy.hp > 0 &&
    dmgEvent.effectiveTags.includes('direct') &&
    !ctx.isShockBonusPop
  ) {
    dealDamageToEnemy(
      runState,
      combatState,
      enemy,
      {
        damageTrack: 'magic',
        extraTags: ['magic', 'lightning'],
        scalings: [{ stat: 'spellPower', coeff: 0.08 * shockStacks }],
        canCrit: false,
        procCoeff: 0,
      },
      { sourceType: 'passive', sourceId: 'status:shock', isShockBonusPop: true },
      data,
    );
  }

  // Monster affix_thorns reflection (elite/boss close range direct hit, 0.4s icd, Doc 05 §4.4)
  if (
    enemy.affixIds?.includes('affix_thorns') &&
    enemy.thornsCdTimer <= 0 &&
    dmgEvent.effectiveTags.includes('direct') &&
    !dmgEvent.effectiveTags.includes('reflect')
  ) {
    const dist = Math.hypot(enemy.x - combatState.player.x, enemy.y - combatState.player.y);
    if (dist <= 150 + enemy.radius) {
      enemy.thornsCdTimer = 0.4;
      applyDamageToPlayer(
        runState,
        combatState,
        0.10 * enemy.attack * (enemy.affixScale || 1),
        'magic',
        `第 ${combatState.wave} 关 · ${enemy.name} [荆棘反甲]`,
        enemy,
        data,
        true,
      );
    }
  }

  const procCoeff = typeof damageSpec?.procCoeff === 'number' ? damageSpec.procCoeff : 1;

  // Dispatch `onDamageDealt` unless deferNotifications is requested (Weapon Step 2 defers until Step 5!)
  const deferredNotifications = [];
  if (actualDamage > 0) {
    const payload = {
      eventTarget: enemy,
      anchorX: enemy.x,
      anchorY: enemy.y,
      actualDamage,
      procCoeff,
      sourceTags: new Set(dmgEvent.effectiveTags),
      skillSchool: ctx.skillSchool || null,
    };
    if (ctx.deferNotifications) {
      deferredNotifications.push({ eventName: 'onDamageDealt', payload });
    } else {
      dispatchPassiveEvent(runState, combatState, 'onDamageDealt', payload, data);
    }
  }

  // Check Boss 60% / 30% phase unlocks (Doc 10 §5.3)
  if (enemy.rank === 'boss' && enemy.hp > 0) {
    const hpRatio = enemy.hp / enemy.maxHp;
    if (!enemy.phase60Unlocked && hpRatio <= 0.60) {
      enemy.phase60Unlocked = true;
    }
    if (!enemy.phase30Unlocked && hpRatio <= 0.30) {
      enemy.phase30Unlocked = true;
    }
    for (const sk of enemy.activeSkills) {
      if (!sk.isPhaseSkill || sk.unlocked) continue;
      const thresh = typeof sk.unlockHpPct === 'number' ? sk.unlockHpPct : sk.phaseIndex === 1 ? 0.60 : 0.30;
      if (hpRatio <= thresh + 1e-9) {
        sk.unlocked = true;
      }
    }
  }

  let killed = false;
  if (enemy.hp <= 0 && !combatState.deadEnemyUidSet.has(enemy.uid)) {
    killed = true;
    const killPayload = handleEnemyDeath(runState, combatState, enemy, dmgEvent.effectiveTags, ctx.skillSchool, data);
    if (ctx.deferNotifications && killPayload) {
      deferredNotifications.push({ eventName: 'onKill', payload: killPayload });
    } else if (killPayload) {
      dispatchPassiveEvent(runState, combatState, 'onKill', killPayload, data);
    }
  }

  return { actualDamage, killed, dmgEvent, deferredNotifications };
}

function handleEnemyDeath(runState, combatState, enemy, killingTags = [], skillSchool = null, data = null) {
  if (combatState.deadEnemyUidSet.has(enemy.uid)) return null;
  combatState.deadEnemyUidSet.add(enemy.uid);
  enemy.hp = 0;
  interruptEnemyTelegraph(combatState, enemy);
  emitParticles(combatState, enemy.x, enemy.y, enemy.rank === 'special' ? 'gold' : 'enemy', 6);

  const stats = combatState.cachedStats;

  // Life on kill weighted by killCreditWeight (Doc 05 §2.1 & §4.1)
  if (stats.lifeOnKill > 0 && enemy.killCreditWeight > 0) {
    healPlayer(combatState, stats.lifeOnKill * enemy.killCreditWeight, false);
  }

  // Drop gold coin
  if (enemy.goldDrop > 0) {
    const goldAmt = Math.max(1, Math.round(enemy.goldDrop * Math.max(0, 1 + (stats.goldGainPct || 0))));
    combatState.loot.push({
      uid: `loot_${combatState.nextFxSeq++}`,
      kind: 'gold',
      amount: goldAmt,
      x: enemy.x,
      y: enemy.y,
      radius: 10,
      spawnAgeSec: 0,
    });
  }

  // Fallback Gem synergy Kill-Weight trackers when data omits declarative triggers (Doc 12 §4)
  const activeGems = combatState.cachedGemSynergies.activeIds;
  if (enemy.killCreditWeight > 0) {
    if (!runState.characterState.gemRuntime) runState.characterState.gemRuntime = {};
    const gr = runState.characterState.gemRuntime;

    if (activeGems.includes('G03') && !hasDeclarativeGemTrigger(combatState, 'G03')) {
      gr.g03KillWeight = (gr.g03KillWeight || 0) + enemy.killCreditWeight;
      while (gr.g03KillWeight >= 50) {
        gr.g03KillWeight -= 50;
        const cRes = chargeSlots(
          runState.skillQueueState,
          'direct',
          6,
          {
            globalStats: stats,
            slotStatsMap: combatState.cachedSlotStatsMap,
            slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
          },
          data,
        );
        combatState.waveStats.chainChargeGenerated += cRes.totalEnergyAdded;
      }
    }

    if (activeGems.includes('G04') && !hasDeclarativeGemTrigger(combatState, 'G04')) {
      gr.g04KillWeight = (gr.g04KillWeight || 0) + enemy.killCreditWeight;
      while (gr.g04KillWeight >= 25) {
        gr.g04KillWeight -= 25;
        applyGrowStat(runState, combatState, 'gemSynergy:G04::attackPower', 'attackPower', 1, 10);
      }
    }

    if (activeGems.includes('G22') && !hasDeclarativeGemTrigger(combatState, 'G22')) {
      gr.g22KillWeight = (gr.g22KillWeight || 0) + enemy.killCreditWeight;
      while (gr.g22KillWeight >= 50) {
        gr.g22KillWeight -= 50;
        applyTimedBuff(runState, combatState, 'gemSynergy:G22:atk', 'player', { stat: 'attackPower', op: 'incPct', value: 0.50, scope: 'global' }, 8);
        applyTimedBuff(runState, combatState, 'gemSynergy:G22:spl', 'player', { stat: 'spellPower', op: 'incPct', value: 0.50, scope: 'global' }, 8);
      }
    }

    if (activeGems.includes('G23') && !hasDeclarativeGemTrigger(combatState, 'G23') && enemy.rank === 'normal' && combatState.g23NormalKillsThisWave < 5) {
      combatState.g23NormalKillsThisWave += 1;
      runState.economyState.currentGold += 3;
      combatState.goldEarnedThisWave += 3;
      updatePeakTelemetry(runState, combatState);
    }
  }

  // Special Reward Monster Exclusive Rewards (Doc 10 §4 & Doc 13 §3)
  if (enemy.rank === 'special') {
    runState.runTelemetry.specialMonsterKills = (runState.runTelemetry.specialMonsterKills || 0) + 1;
    const rType = enemy.rewardType || 'itemChest';
    if (rType === 'stat') {
      const statPool = [
        { stat: 'attackPower', op: 'flat', value: 2, label: '永久物理强度 +2' },
        { stat: 'spellPower', op: 'flat', value: 2, label: '永久法术强度 +2' },
        { stat: 'maxHp', op: 'flat', value: 12, label: '永久最大生命 +12' },
        { stat: 'armor', op: 'flat', value: 5, label: '永久物理护甲 +5' },
      ];
      const pick = runState.rng.combat.pickOne(statPool) || statPool[0];
      runState.characterState.specialMonsterBonuses.push({
        stat: pick.stat,
        op: pick.op,
        value: pick.value,
        scope: 'global',
      });
      combatState.statsDirty = true;
      emitFloatingText(combatState, enemy.x, enemy.y - 20, pick.label, 'info');
    } else if (rType === 'skillBook') {
      const tierWeights = [
        { tier: '1', w: 20 },
        { tier: '2', w: 30 },
        { tier: '3', w: 28 },
        { tier: '4', w: 15 },
        { tier: '5', w: 7 },
      ];
      const picked = runState.rng.combat.pickWeighted(tierWeights, (x) => x.w) || tierWeights[2];
      const bookEntry = runState.economyState.skillBooks[picked.tier];
      if (bookEntry) {
        bookEntry.monsterRewardBonus = (bookEntry.monsterRewardBonus || 0) + 1;
      }
      emitFloatingText(combatState, enemy.x, enemy.y - 20, `T${picked.tier} 技能书可购 +1`, 'info');
    } else {
      const chestType = rType === 'relicChest' ? 'relic' : 'item';
      const chestTier = combatState.currentDifficultyD >= 3.5 || combatState.wave >= 8 ? 2 : 1;
      combatState.loot.push({
        uid: `loot_${combatState.nextFxSeq++}`,
        kind: 'chest',
        chestType,
        chestTier,
        sourceWave: combatState.wave,
        sourceDifficultyD: combatState.currentDifficultyD,
        x: enemy.x,
        y: enemy.y,
        radius: 14,
        spawnAgeSec: 0,
      });
    }
  } else if (!enemy.isSplittingChild) {
    // Valid kills: normal, elite, boss (Doc 10 §5.1 table)
    runState.runTelemetry.totalValidKills = (runState.runTelemetry.totalValidKills || 0) + 1;
    if (enemy.rank === 'elite') {
      runState.runTelemetry.eliteKills = (runState.runTelemetry.eliteKills || 0) + 1;
    } else if (enemy.rank === 'boss') {
      runState.runTelemetry.bossKills = (runState.runTelemetry.bossKills || 0) + 1;
      // Standard 15-wave Wave 10 mid-boss drops a guaranteed relic chest (Doc 14 §1.1)
      if (runState.runHeader.modeId === 'standard_15' && combatState.wave === 10) {
        combatState.loot.push({
          uid: `loot_${combatState.nextFxSeq++}`,
          kind: 'chest',
          chestType: 'relic',
          chestTier: 2,
          sourceWave: combatState.wave,
          sourceDifficultyD: combatState.currentDifficultyD,
          x: enemy.x,
          y: enemy.y,
          radius: 15,
          spawnAgeSec: 0,
        });
      }
    }

    combatState.waveKills += 1;

    // 1. Backpack Kill Expansion (`10 + 2 * earned`, Doc 07 §1)
    const expRes = addExpansionKills(runState.inventoryState, 1);
    if (expRes.gained > 0) {
      emitFloatingText(combatState, combatState.player.x, combatState.player.y - 26, `可扩充 +${expRes.gained}`, 'info');
      if (getRemainingCellsCountAfterPending(runState.inventoryState) === 0) {
        combatState.instantAchievementsUnlocked.push('ach_full_backpack_ready');
      }
    }

    // 2. Per-wave 0/10 Special Monster Roll (`1/500 * (1 + specialMonsterRatePct)`, +1 threshold per spawn, Doc 13 §2)
    combatState.specialKillProgress += 1;
    const spThreshold = GAME_CONFIG.SPECIAL_MONSTER_BASE_THRESHOLD + combatState.specialSpawnsThisWave;
    if (combatState.specialKillProgress >= spThreshold) {
      combatState.specialKillProgress -= spThreshold;
      const spProb = clamp(
        GAME_CONFIG.SPECIAL_MONSTER_BASE_CHANCE * (1 + (stats.specialMonsterRatePct || 0)),
        0,
        1,
      );
      if (runState.rng.combat.chance(spProb)) {
        combatState.specialSpawnsThisWave += 1;
        spawnSpecialRewardMonster(runState, combatState, data);
        emitSound(combatState, 'special_spawn');
      }
    }

    // 3. Portal State Transition Immediately in Step 1 (Doc 14 §3.1–3.2!)
    if (!combatState.bossKind) {
      if (combatState.portal.state === PORTAL_STATES.DORMANT && combatState.waveKills >= combatState.killTarget) {
        combatState.portal.state = PORTAL_STATES.PORTAL_OPEN;
        combatState.portal.portalOpen = true;
        emitSound(combatState, 'portal_open');
      }
    } else {
      if (combatState.portal.state === PORTAL_STATES.DORMANT && combatState.waveKills >= combatState.killTarget) {
        combatState.portal.state = PORTAL_STATES.SUMMON_READY;
        emitSound(combatState, 'summon_ready');
      } else if (enemy.isWaveBoss && combatState.portal.state === PORTAL_STATES.BOSS_ACTIVE) {
        combatState.portal.state = PORTAL_STATES.PORTAL_OPEN;
        combatState.portal.portalOpen = true;
        combatState.boss = null;
        emitSound(combatState, 'portal_open');
      }
    }
  }

  // Independent 0.5s Respawn Reservation & Splitter Children (Doc 10 §5.1)
  if (enemy.occupiesCapSlot) {
    if (enemy.affixIds?.includes('affix_splitter') && !enemy.isSplittingChild) {
      // Check unreserved free slots BEFORE booking own respawn
      const aliveCounted = combatState.enemies.filter((e) => e.hp > 0 && e.occupiesCapSlot).length;
      const freeUnreserved = Math.max(0, combatState.maxOnField - (aliveCounted + combatState.respawnTimers.length));
      const splitCount = Math.min(2, freeUnreserved);
      const childH0 = 0.30 * enemy.maxHp * (enemy.affixScale || 1);
      for (let c = 0; c < splitCount; c++) {
        const offsetX = c === 0 ? -14 : 14;
        spawnRegularMonster(runState, combatState, data, {
          position: [
            clamp(enemy.x + offsetX, 20, GAME_CONFIG.ARENA_WIDTH - 20),
            clamp(enemy.y + (c === 0 ? 10 : -10), 20, GAME_CONFIG.ARENA_HEIGHT - 20),
          ],
          combatType: enemy.combatType,
          forceNormal: true,
          isSplittingChild: true,
          overrideBaseHp: childH0,
        });
      }
      // Recompute remaining capacity to book 1 respawn if still under cap
      const postSplitAlive = combatState.enemies.filter((e) => e.hp > 0 && e.occupiesCapSlot).length;
      if (postSplitAlive + combatState.respawnTimers.length < combatState.maxOnField) {
        combatState.respawnTimers.push(GAME_CONFIG.RESPAWN_DELAY_SEC);
      }
    } else if (combatState.skipNextRespawnCount > 0) {
      combatState.skipNextRespawnCount -= 1;
    } else {
      combatState.respawnTimers.push(GAME_CONFIG.RESPAWN_DELAY_SEC);
    }
  }

  return {
    eventTarget: enemy,
    anchorX: enemy.x,
    anchorY: enemy.y,
    killCreditWeight: enemy.killCreditWeight,
    sourceTags: new Set(killingTags || []),
    skillSchool,
  };
}

function getRemainingCellsCountAfterPending(inv) {
  const total = (inv.backpackCols || 8) * (inv.backpackRows || 6);
  return Math.max(0, total - inv.unlockedCells.length - (inv.expansion?.pending || 0));
}

// ==================== Effect Interpreter & Passive Trigger Engine (Doc 06 §5–6) ====================

function healPlayer(combatState, rawAmount, showText = true) {
  const amt = Number(rawAmount) || 0;
  if (amt <= 0) return 0;
  const prev = combatState.player.currentHp;
  combatState.player.currentHp = Math.min(combatState.player.maxHp, prev + amt);
  const actual = combatState.player.currentHp - prev;
  if (showText && actual >= 1) {
    emitFloatingText(combatState, combatState.player.x, combatState.player.y - 18, `+${Math.round(actual)}`, 'heal');
  }
  return actual;
}

function grantPlayerShield(runState, combatState, baseAmount) {
  const amt = Number(baseAmount) || 0;
  if (amt <= 0) return 0;
  const stats = combatState.cachedStats;
  const scaled = amt * Math.max(0, 1 + (stats.shieldGainPct || 0));
  const cap = combatState.player.maxHp * Math.max(0, stats.shieldCapMult);
  const prev = combatState.player.currentShield;
  combatState.player.currentShield = Math.min(cap, prev + scaled);
  if (combatState.player.currentShield !== prev) {
    combatState.statsDirty = true;
    updatePeakTelemetry(runState, combatState);
    if (combatState.player.currentShield >= 120) {
      combatState.instantAchievementsUnlocked.push('hero_unlock_valen_shield_120');
    }
  }
  return Math.max(0, combatState.player.currentShield - prev);
}

function applyTimedBuff(runState, combatState, buffKey, target, modifier, durationSec) {
  if (!modifier || !(durationSec > 0)) return;
  if (!runState.combatCarryoverState.activeTimedBuffs) {
    runState.combatCarryoverState.activeTimedBuffs = [];
  }
  const list = runState.combatCarryoverState.activeTimedBuffs;
  const existing = list.find((b) => b.buffKey === buffKey);
  if (existing) {
    existing.remainingSec = durationSec;
    existing.modifier = { ...modifier };
  } else {
    list.push({
      buffKey,
      target,
      modifier: { ...modifier },
      remainingSec: durationSec,
    });
  }
  combatState.statsDirty = true;
}

function applyGrowStat(runState, combatState, ledgerKeyPrefix, stat, delta, cap) {
  if (!stat || !(delta > 0) || !(cap > 0)) return 0;
  const fullKey = `${ledgerKeyPrefix}::${stat}`;
  const ledger = runState.characterState.growthLedger;
  const current = Number(ledger[fullKey]) || 0;
  const add = Math.max(0, Math.min(delta, cap - current));
  if (add > 0) {
    ledger[fullKey] = Math.round((current + add) * 100000) / 100000;
    combatState.statsDirty = true;
  }
  return add;
}

function evaluateConditions(whenList, ctx, targetEnemy = null, combatState, runState) {
  if (!Array.isArray(whenList) || whenList.length === 0) return true;
  const stats = combatState.cachedStats;
  const activeSummonCount = combatState.summons.filter((s) => s.countsAsSummon !== false).length;
  const missingHpPct = clamp(1 - combatState.player.currentHp / Math.max(1, combatState.player.maxHp), 0, 1);

  for (const cond of whenList) {
    if (!cond) continue;
    if (cond.type === 'sourceTag') {
      if (!ctx.sourceTags || !ctx.sourceTags.has(cond.tag)) return false;
    } else if (cond.type === 'skillSchool') {
      if (!ctx.skillSchool || ctx.skillSchool !== cond.school) return false;
    } else if (cond.type === 'targetRank') {
      const t = targetEnemy || ctx.eventTarget;
      if (!t) return false;
      if (cond.rank === 'minion') {
        if (!t.isSplittingChild) return false;
      } else if (t.rank !== cond.rank) {
        return false;
      }
    } else if (cond.type === 'targetStatus') {
      const t = targetEnemy || ctx.eventTarget;
      if (!t) return false;
      const minS = Math.max(1, Number(cond.minStacks) || 1);
      if (getEnemyStatusStacks(t, cond.statusId) < minS) return false;
    } else if (cond.type === 'minKillCreditWeight') {
      const t = targetEnemy || ctx.eventTarget;
      const kw = typeof ctx.killCreditWeight === 'number' ? ctx.killCreditWeight : (Number(t?.killCreditWeight) || 0);
      if (kw + 1e-9 < (Number(cond.value) || 0)) return false;
    } else if (cond.type === 'atLeast') {
      let val = 0;
      if (cond.source === 'currentGold') val = runState.economyState.currentGold;
      else if (cond.source === 'currentShield') val = combatState.player.currentShield;
      else if (cond.source === 'missingHpPct') val = missingHpPct;
      else if (cond.source === 'ownedSkillCount') val = combatState.cachedSkillBonds.nonDerivedOwnedCount;
      else if (cond.source === 'removedSkillCount') val = runState.economyState.removedSkillCount;
      else if (cond.source === 'activeSummonCount') val = activeSummonCount;
      else if (cond.source === 'activeSynergyCount') {
        val = combatState.cachedSkillBonds.activeSynergyCount + combatState.cachedGemSynergies.activeIds.length;
      } else {
        val = Number(stats[cond.source]) || 0;
      }
      if (val + 1e-9 < Number(cond.value)) return false;
    }
  }
  return true;
}

function selectTargetEnemies(targetSpec, anchorX, anchorY, eventTarget, combatState) {
  if (targetSpec === 'eventTarget') {
    if (eventTarget && eventTarget.hp > 0) return [eventTarget];
    return [];
  }
  if (targetSpec && typeof targetSpec === 'object' && typeof targetSpec.radiusPx === 'number') {
    const areaMult = 1 + clamp(combatState.cachedStats.areaSizePct || 0, -0.50, 2.00);
    const effRadius = targetSpec.radiusPx * areaMult;
    const limit = Math.max(1, Math.floor(Number(targetSpec.limit) || 999));

    const candidates = [];
    for (const e of combatState.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - anchorX, e.y - anchorY);
      if (d <= effRadius + e.radius + 1e-9) {
        candidates.push({ enemy: e, dist: d });
      }
    }
    candidates.sort((a, b) => (Math.abs(a.dist - b.dist) > 1e-6 ? a.dist - b.dist : a.enemy.uidNum - b.enemy.uidNum));
    return candidates.slice(0, limit).map((c) => c.enemy);
  }
  return [];
}

function spawnSummonEntities(runState, combatState, eff, ctx, data) {
  const stats = combatState.cachedStats;
  const sourceSkillId = ctx.sourceSkillId || ctx.sourceId || 'summon';
  const mode = inferSummonMode(eff, sourceSkillId);
  const count = Math.max(1, Math.floor(Number(eff.count) || 1));
  const capGroupKey = eff.capGroupKey || sourceSkillId;
  const orbitGroupKey = eff.orbitGroupKey || `${mode}::${sourceSkillId}`;
  const hasExplicitCap = typeof eff.maxCount === 'number' && eff.maxCount > 0;
  const effectiveCap = hasExplicitCap
    ? Math.max(1, Math.round(eff.maxCount + (stats.maxSummonCapBonus || 0)))
    : Infinity;

  const durMult = Math.max(0.30, 1 + (stats.summonDurationPct || 0));
  const toughMult = Math.max(0.30, 1 + (stats.summonToughnessPct || 0));

  const durationSec = typeof eff.durationSec === 'number' && eff.durationSec > 0 ? eff.durationSec * durMult : null;
  const maxAttackCount = typeof eff.maxAttackCount === 'number' && eff.maxAttackCount > 0 ? Math.floor(eff.maxAttackCount) : null;
  const maxAbsorbDamage = typeof eff.maxAbsorbDamage === 'number' && eff.maxAbsorbDamage > 0 ? eff.maxAbsorbDamage * toughMult : null;
  const maxBlockCount = typeof eff.maxBlockCount === 'number' && eff.maxBlockCount > 0 ? Math.floor(eff.maxBlockCount) : null;
  const maxDealtDamage = typeof eff.maxDealtDamage === 'number' && eff.maxDealtDamage > 0 ? eff.maxDealtDamage : null;
  const maxHitCount = typeof eff.maxHitCount === 'number' && eff.maxHitCount > 0 ? Math.floor(eff.maxHitCount) : null;

  for (let i = 0; i < count; i++) {
    // Skill-level FIFO replacement when explicit maxCount is configured (Doc 15 §2.2)
    if (Number.isFinite(effectiveCap)) {
      const sameGroup = combatState.summons.filter((s) => s.capGroupKey === capGroupKey);
      while (sameGroup.length >= effectiveCap) {
        sameGroup.sort((a, b) => a.spawnSeq - b.spawnSeq);
        const oldest = sameGroup.shift();
        const idx = combatState.summons.indexOf(oldest);
        if (idx >= 0) combatState.summons.splice(idx, 1);
      }
    }

    // Global engine memory safety ceiling (256, Doc 15 §2.3)
    if (combatState.summons.length >= GAME_CONFIG.MAX_SUMMON_HARD_CAP) {
      combatState.summons.sort((a, b) => a.spawnSeq - b.spawnSeq);
      combatState.summons.shift();
    }

    const spawnSeq = combatState.nextSpawnSeq++;
    const ang = ((spawnSeq % 12) / 12) * Math.PI * 2;
    const baseAnchorX = typeof ctx.anchorX === 'number' ? ctx.anchorX : combatState.player.x;
    const baseAnchorY = typeof ctx.anchorY === 'number' ? ctx.anchorY : combatState.player.y;
    const sx = mode === SUMMON_MODES.ROAMING
      ? clamp(baseAnchorX + Math.cos(ang) * 28, 20, GAME_CONFIG.ARENA_WIDTH - 20)
      : combatState.player.x;
    const sy = mode === SUMMON_MODES.ROAMING
      ? clamp(baseAnchorY + Math.sin(ang) * 28, 20, GAME_CONFIG.ARENA_HEIGHT - 20)
      : combatState.player.y;

    const entity = computeSummonExpiryMeta({
      uid: `sum_${combatState.nextEntityUidNum++}`,
      spawnSeq,
      sourceSkillId,
      name: ctx.name || eff.name || '秘仪构装体',
      capGroupKey,
      orbitGroupKey,
      countsAsSummon: eff.countsAsSummon !== false,
      mode,
      x: sx,
      y: sy,
      prevX: sx,
      prevY: sy,
      facingAngle: ang,
      orbitAngleRad: ang,
      groupBaseAngleRad: 0,
      followPhaseBase: 0,
      orbitRadiusPx: eff.orbitRadiusPx || (mode === SUMMON_MODES.ORBIT_SHIELD ? 66 : 82),
      followRadiusPx: eff.followRadiusPx || 58,
      angularSpeedRadSec: eff.angularSpeedRadSec ?? (mode === SUMMON_MODES.ORBIT_SHIELD ? 2.2 : 3.0),
      interceptRadiusPx: eff.interceptRadiusPx || 16,
      hitRadiusPx: eff.hitRadiusPx || 14,
      perTargetHitCooldownSec: eff.perTargetHitCooldownSec ?? 0.35,
      moveSpeedPxSec: eff.moveSpeedPxSec || null,
      acquireRangePx: eff.acquireRangePx || null,
      attackRangePx: eff.attackRangePx || (mode === SUMMON_MODES.ROAMING ? Math.min(54, eff.rangePx || 40) : eff.rangePx || 240),
      rangePx: eff.rangePx || eff.attackRangePx || 240,
      aoeRadiusPx: eff.aoeRadiusPx || null,
      attackIntervalSec: eff.attackIntervalSec || 1.1,
      projectileSpeedPxSec: eff.projectileSpeedPxSec || null,
      damage: eff.damage
        ? {
            ...eff.damage,
            extraTags: Array.from(new Set([...(eff.damage.extraTags || []), 'summon'])),
          }
        : null,
      attackCdProgress: 0.65,

      initialDurationSec: durationSec,
      remainingSec: durationSec,
      maxAttackCount,
      remainingAttacks: maxAttackCount,
      maxAbsorbDamage,
      remainingAbsorbDamage: maxAbsorbDamage,
      maxBlockCount,
      remainingBlocks: maxBlockCount,
      maxDealtDamage,
      remainingDealtDamage: maxDealtDamage,
      maxHitCount,
      remainingHits: maxHitCount,
      perTargetCooldownMap: {},
      hitFlashTimer: 0,
    });

    combatState.summons.push(entity);
  }

  rebalanceOrbitAndFollowAngles(combatState.summons, combatState.player.x, combatState.player.y, true);
  combatState.statsDirty = true;
  updatePeakTelemetry(runState, combatState);

  const totalCounted = combatState.summons.filter((s) => s.countsAsSummon !== false).length;
  if (totalCounted >= 8) combatState.instantAchievementsUnlocked.push('hero_unlock_lyn_summons_8');
  if (totalCounted >= 15) combatState.instantAchievementsUnlocked.push('ach_summon_army_15');
}

function executeEffectList(runState, combatState, effects, ctx = {}, data = null) {
  if (!Array.isArray(effects) || effects.length === 0) return;

  for (let idx = 0; idx < effects.length; idx++) {
    const eff = effects[idx];
    if (!eff) continue;
    const actionPath = `${ctx.actionPathPrefix || 'eff'}[${idx}]`;

    // For non-target effects check conditions immediately; for target effects check per target!
    if (eff.type === 'use') {
      if (!evaluateConditions(eff.when, ctx, ctx.eventTarget, combatState, runState)) continue;
      const block =
        data?.effectMap?.[eff.effectId] ||
        (Array.isArray(data?.effects) ? data.effects.find((b) => b.id === eff.effectId) : null);
      if (block && Array.isArray(block.effects)) {
        executeEffectList(runState, combatState, block.effects, { ...ctx, actionPathPrefix: `${actionPath}->${eff.effectId}` }, data);
      }
      continue;
    }

    if (eff.type === 'damage') {
      const targets = selectTargetEnemies(eff.target, ctx.anchorX, ctx.anchorY, ctx.eventTarget, combatState);
      if (eff.target && typeof eff.target === 'object' && eff.target.radiusPx) {
        combatState.aoeRipples.push({
          id: `rip_${combatState.nextFxSeq++}`,
          x: ctx.anchorX,
          y: ctx.anchorY,
          radius: eff.target.radiusPx * (1 + clamp(combatState.cachedStats.areaSizePct || 0, -0.5, 2.0)),
          ageSec: 0,
          durationSec: 0.28,
          colorTag: eff.damage?.damageTrack || 'magic',
          isEnemy: false,
        });
      }
      for (const target of targets) {
        if (target.hp <= 0) continue;
        if (!evaluateConditions(eff.when, ctx, target, combatState, runState)) continue;
        dealDamageToEnemy(runState, combatState, target, eff.damage, ctx, data);
      }
      continue;
    }

    if (eff.type === 'applyStatus') {
      const targets = selectTargetEnemies(eff.target, ctx.anchorX, ctx.anchorY, ctx.eventTarget, combatState);
      for (const target of targets) {
        if (target.hp <= 0) continue;
        if (!evaluateConditions(eff.when, ctx, target, combatState, runState)) continue;
        applyStatusToEnemy(runState, combatState, target, eff, ctx, data);
      }
      continue;
    }

    if (eff.type === 'detonate') {
      const targets = selectTargetEnemies(eff.target, ctx.anchorX, ctx.anchorY, ctx.eventTarget, combatState);
      for (const target of targets) {
        if (target.hp <= 0) continue;
        if (!evaluateConditions(eff.when, ctx, target, combatState, runState)) continue;
        const stacks = getEnemyStatusStacks(target, eff.statusId);
        if (stacks <= 0) continue;
        target.dotBatches[eff.statusId] = [];
        delete target.statuses[eff.statusId];
        dealDamageToEnemy(
          runState,
          combatState,
          target,
          eff.damagePerStack,
          { ...ctx, stackMultiplier: stacks },
          data,
        );
      }
      continue;
    }

    if (!evaluateConditions(eff.when, ctx, ctx.eventTarget, combatState, runState)) continue;

    if (eff.type === 'heal') {
      healPlayer(combatState, eff.amount, true);
    } else if (eff.type === 'grantShield') {
      grantPlayerShield(runState, combatState, eff.amount);
    } else if (eff.type === 'grantGold') {
      const g = Math.max(0, Math.floor(Number(eff.amount) || 0));
      if (g > 0) {
        runState.economyState.currentGold += g;
        combatState.goldEarnedThisWave += g;
        updatePeakTelemetry(runState, combatState);
      }
    } else if (eff.type === 'grantGoldByOwnedSkills') {
      const owned = combatState.cachedSkillBonds?.nonDerivedOwnedCount || 0;
      const baseG = Number(eff.baseGold) || 1;
      const perFive = Number(eff.perFiveSkills) || 1;
      const capG = Number(eff.cap) || 3;
      const bonusG = Math.min(capG, baseG + Math.floor(owned / 5) * perFive);
      if (bonusG > 0) {
        runState.economyState.currentGold += bonusG;
        combatState.goldEarnedThisWave += bonusG;
        updatePeakTelemetry(runState, combatState);
      }
    } else if (eff.type === 'charge') {
      if (eff.slots === 'others' && !ctx.sourceSlotId) continue;
      const cRes = chargeSlots(
        runState.skillQueueState,
        'direct',
        eff.amount,
        {
          globalStats: combatState.cachedStats,
          slotStatsMap: combatState.cachedSlotStatsMap,
          slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
          excludeSlotId: eff.slots === 'others' ? ctx.sourceSlotId : null,
        },
        data,
      );
      combatState.waveStats.chainChargeGenerated += cRes.totalEnergyAdded;
    } else if (eff.type === 'buff') {
      const mod = eff.modifier;
      if (!mod) continue;
      if (mod.scope === 'selfSlot') {
        if (!ctx.selfBuffTargetSlotId) continue;
        const bKey = `${ctx.ledgerPrefix || 'skill'}::${actionPath}::slot:${ctx.selfBuffTargetSlotId}`;
        applyTimedBuff(runState, combatState, bKey, { permanentSlotId: ctx.selfBuffTargetSlotId }, mod, eff.durationSec);
      } else {
        const bKey = `${ctx.ledgerPrefix || 'skill'}::${actionPath}::player`;
        applyTimedBuff(runState, combatState, bKey, 'player', mod, eff.durationSec);
      }
    } else if (eff.type === 'growStat') {
      applyGrowStat(runState, combatState, `${ctx.ledgerPrefix || 'skill'}::${actionPath}`, eff.stat, eff.delta, eff.cap);
    } else if (eff.type === 'enqueueDerived') {
      enqueueNewSkill(runState.skillQueueState, eff.skillId, data, {
        forceDerived: true,
        inCombatHit: Boolean(ctx.inWeaponHit),
      });
      combatState.statsDirty = true;
    } else if (eff.type === 'summon') {
      spawnSummonEntities(runState, combatState, eff, ctx, data);
    } else if (eff.type === 'castSkill') {
      // Legacy placeholder guard: if A15 / A24 already handled temporarySlots via `skillDef.temporarySlots`, skip placeholder castSkill!
      if (ctx.skipLegacyTempSlotCastSkill) continue;
      const nextDepth = (ctx.recursionDepth || 0) + 1;
      if (nextDepth > GAME_CONFIG.MAX_RECURSION_DEPTH) continue;
      if (nextDepth > (runState.runTelemetry.peaks.maxRecursionDepthReached || 0)) {
        runState.runTelemetry.peaks.maxRecursionDepthReached = nextDepth;
        if (nextDepth >= GAME_CONFIG.MAX_RECURSION_DEPTH) {
          combatState.instantAchievementsUnlocked.push('ach_recursion_max');
        }
      }
      const targetDef = resolveSkillDef(eff.skillId, data);
      if (targetDef && targetDef.imitable !== false) {
        executeSingleSkillCast(
          runState,
          combatState,
          targetDef,
          {
            anchorX: ctx.anchorX,
            anchorY: ctx.anchorY,
            eventTarget: ctx.eventTarget,
            sourceSlotId: null,
            selfBuffTargetSlotId: null,
            slotDmgPct: 0, // Explicit castSkill never inherits L7 slotDmgPct (Doc 06 §5.3)
            recursionDepth: nextDepth,
            isEchoOrShadow: true,
            inWeaponHit: Boolean(ctx.inWeaponHit),
          },
          data,
        );
      }
    }

    if (combatState.statsDirty) {
      recomputeLiveCombatStats(runState, combatState, data);
    }
  }
}

function collectSkillSearchTags(skillDef) {
  const set = new Set(skillDef?.tags || ['skill']);
  for (const eff of skillDef?.effects || []) {
    if (!eff) continue;
    for (const t of eff.damage?.extraTags || []) set.add(t);
    for (const t of eff.tickDamage?.extraTags || []) set.add(t);
    for (const t of eff.damagePerStack?.extraTags || []) set.add(t);
    if (eff.type === 'summon') set.add('summon');
    if (eff.type === 'applyStatus' && (eff.statusId === 'bleed' || eff.statusId === 'burn' || eff.statusId === 'poison')) {
      set.add('dot');
      set.add(eff.statusId);
    }
  }
  return set;
}

function executeSingleSkillCast(runState, combatState, skillDef, castCtx, data) {
  const searchTags = collectSkillSearchTags(skillDef);
  let anchorX = combatState.player.x;
  let anchorY = combatState.player.y;
  if (skillDef.castAnchor === 'hitTarget' && typeof castCtx.anchorX === 'number') {
    anchorX = castCtx.anchorX;
    anchorY = castCtx.anchorY;
  }

  const baseExecCtx = {
    sourceType: 'skill',
    sourceId: skillDef.id,
    sourceSkillId: skillDef.id,
    name: skillDef.name,
    skillTags: skillDef.tags || ['skill'],
    sourceTags: searchTags,
    skillSchool: skillDef.school,
    anchorX,
    anchorY,
    eventTarget: castCtx.eventTarget || null,
    sourceSlotId: castCtx.sourceSlotId || null,
    selfBuffTargetSlotId: castCtx.selfBuffTargetSlotId || null,
    slotDmgPct: castCtx.slotDmgPct || 0,
    recursionDepth: castCtx.recursionDepth || 0,
    inWeaponHit: Boolean(castCtx.inWeaponHit),
    ledgerPrefix: `player::${skillDef.id}`,
    actionPathPrefix: 'effects',
    skipLegacyTempSlotCastSkill: Boolean(
      skillDef.temporarySlots && (skillDef.id === 'review:skill.a15' || skillDef.id === 'review:skill.a24'),
    ),
  };

  // Projectile skill 2-phase execution (Doc 06 §5.3)
  if (skillDef.castAnchor === 'projectile') {
    const launchEffects = [];
    const hitEffects = [];
    for (const eff of skillDef.effects || []) {
      if (eff?.type === 'damage' || eff?.type === 'applyStatus' || eff?.type === 'detonate') {
        hitEffects.push(eff);
      } else {
        launchEffects.push(eff);
      }
    }
    executeEffectList(runState, combatState, launchEffects, baseExecCtx, data);

    let aimTarget = castCtx.eventTarget && castCtx.eventTarget.hp > 0 ? castCtx.eventTarget : findNearestAliveEnemy(combatState, combatState.player.x, combatState.player.y, 9999);
    if (aimTarget && hitEffects.length > 0) {
      const count = skillDef.multiProjScalable
        ? Math.max(1, 1 + Math.round(combatState.cachedStats.projCountBonus || 0))
        : 1;
      const baseAngle = Math.atan2(aimTarget.y - combatState.player.y, aimTarget.x - combatState.player.x);
      const speed = 500 * (1 + clamp(combatState.cachedStats.projSpeedPct || 0, -0.40, 2.00));
      for (let i = 0; i < count; i++) {
        const offsetRad = ((i - (count - 1) / 2) * 10 * Math.PI) / 180;
        const ang = baseAngle + offsetRad;
        combatState.friendlyProjectiles.push({
          uid: `fp_${combatState.nextEntityUidNum++}`,
          sourceType: 'skill',
          skillId: skillDef.id,
          skillEffectsOnHit: hitEffects,
          skillExecCtx: { ...baseExecCtx },
          x: combatState.player.x,
          y: combatState.player.y,
          prevX: combatState.player.x,
          prevY: combatState.player.y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          speed,
          radius: 6,
          pierceLeft: 0,
          bounceLeft: 0,
          bounceRangePx: 240,
          remainingRange: 440,
          hitSet: new Set(),
          colorTag: skillDef.school || 'arcane',
        });
      }
    }
    return;
  }

  executeEffectList(runState, combatState, skillDef.effects || [], baseExecCtx, data);
}

/**
 * Fires the bottom-most ready slot upon weapon hit with `triggerBudget > 0` (Doc 04 §3.2 & Doc 08 §6.2).
 */
function executeSkillIgnition(runState, combatState, readySlot, hitTarget, hitX, hitY, data) {
  const stats = combatState.cachedStats;
  const localSlotStats =
    combatState.cachedSlotStatsMap[readySlot.slotId] ||
    computeSlotLocalStats(stats, readySlot, null, [], [], combatState.cachedSlotExpansionPenalties);

  // Fire & cycle slot in queueState
  const fireRes = fireReadySlot(
    runState.skillQueueState,
    readySlot.slotId,
    {
      globalStats: stats,
      slotLocalStats: localSlotStats,
      combatRng: runState.rng.combat,
    },
    data,
  );
  if (!fireRes) return null;

  const { skillDef, selfBuffTargetSlotId, isTemporarySlot } = fireRes;
  combatState.statsDirty = true;

  // Record skill cast telemetry & Codex cast count
  const bd = runState.runTelemetry.combatBreakdown;
  if (!bd.skills[skillDef.id]) bd.skills[skillDef.id] = { casts: 0, echoCasts: 0, totalDamage: 0 };
  bd.skills[skillDef.id].casts += 1;
  if (!combatState.waveStats.skills[skillDef.id]) {
    combatState.waveStats.skills[skillDef.id] = { casts: 0, echoCasts: 0, totalDamage: 0 };
  }
  combatState.waveStats.skills[skillDef.id].casts += 1;

  // Non-lethal self HP cost on permanent slots (e.g. 血契回响槽 3% currentHp, min 1 HP, Doc 04 §5.3 & Doc 05 §2.5)
  if (!isTemporarySlot && localSlotStats.slotSelfHpCostPct > 0 && combatState.player.currentHp > 1) {
    const selfCost = Math.floor(combatState.player.currentHp * localSlotStats.slotSelfHpCostPct);
    combatState.player.currentHp = Math.max(1, combatState.player.currentHp - Math.max(1, selfCost));
  }

  // Life on cast
  if (stats.lifeOnCast > 0) {
    healPlayer(combatState, stats.lifeOnCast, false);
  }

  // On-cast charge other slots (e.g. 连锁蓄能槽 +4 energy to others)
  if (localSlotStats.onCastChargeOthers > 0) {
    const cRes = chargeSlots(
      runState.skillQueueState,
      'direct',
      localSlotStats.onCastChargeOthers,
      {
        globalStats: stats,
        slotStatsMap: combatState.cachedSlotStatsMap,
        slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
        excludeSlotId: fireRes.slotId,
      },
      data,
    );
    combatState.waveStats.chainChargeGenerated += cRes.totalEnergyAdded;
  }

  // Pitch escalation audio event (Doc 18 §7.2: 7-step pitch climb within 0.8s window)
  const pitchStep = Math.min(6, combatState.castPitchChain.count);
  combatState.castPitchChain.count += 1;
  combatState.castPitchChain.resetTimer = 0.8;
  emitSound(combatState, 'skill_cast', { skillId: skillDef.id, school: skillDef.school, pitchStep });

  // Dispatch `onCast` passive triggers ONCE for original card ignition (before echoes; echoes do NOT dispatch onCast!)
  // Notice Doc 11 §4: 星盾一重「引光」 fires on onCast BEFORE 四重「日冕」 reads updated shield!
  const searchTags = collectSkillSearchTags(skillDef);
  dispatchPassiveEvent(
    runState,
    combatState,
    'onCast',
    {
      eventTarget: hitTarget,
      anchorX: hitX,
      anchorY: hitY,
      sourceTags: searchTags,
      skillSchool: skillDef.school,
      sourceSlotId: fireRes.slotId,
      selfBuffTargetSlotId,
    },
    data,
  );

  // Gem Synergy G10 贪婪时间 fallback when data omits declarative triggers
  if (
    combatState.cachedGemSynergies.activeIds.includes('G10') &&
    !hasDeclarativeGemTrigger(combatState, 'G10') &&
    combatState.g10GoldTriggersThisWave < 5
  ) {
    if (!runState.characterState.gemRuntime) runState.characterState.gemRuntime = {};
    const gr = runState.characterState.gemRuntime;
    gr.g10CastCount = (gr.g10CastCount || 0) + 1;
    if (gr.g10CastCount >= 6) {
      gr.g10CastCount -= 6;
      combatState.g10GoldTriggersThisWave += 1;
      const owned = combatState.cachedSkillBonds.nonDerivedOwnedCount;
      const bonusG = Math.min(3, 1 + Math.floor(owned / 5));
      runState.economyState.currentGold += bonusG;
      combatState.goldEarnedThisWave += bonusG;
    }
  }

  if (combatState.statsDirty) {
    recomputeLiveCombatStats(runState, combatState, data);
  }

  // Execute original card cast
  executeSingleSkillCast(
    runState,
    combatState,
    skillDef,
    {
      anchorX: hitX,
      anchorY: hitY,
      eventTarget: hitTarget,
      sourceSlotId: fireRes.slotId,
      selfBuffTargetSlotId,
      slotDmgPct: localSlotStats.slotDmgPct || 0,
      recursionDepth: 0,
      isEchoOrShadow: false,
      inWeaponHit: true,
    },
    data,
  );

  // Multicast Echoes (`multicastChancePct`, integer guaranteed + fractional roll, capped at MAX_RECURSION_DEPTH = 5, Doc 06 §5.3)
  if (skillDef.imitable !== false && localSlotStats.multicastChancePct > 0) {
    const mc = localSlotStats.multicastChancePct;
    let echoCount = Math.floor(mc);
    if (runState.rng.combat.chance(mc - echoCount)) {
      echoCount += 1;
    }
    echoCount = Math.min(echoCount, GAME_CONFIG.MAX_RECURSION_DEPTH);

    for (let e = 1; e <= echoCount; e++) {
      bd.skills[skillDef.id].echoCasts += 1;
      combatState.waveStats.skills[skillDef.id].echoCasts += 1;
      runState.runTelemetry.peaks.totalMulticastEchoes = (runState.runTelemetry.peaks.totalMulticastEchoes || 0) + 1;
      if (e > (runState.runTelemetry.peaks.maxRecursionDepthReached || 0)) {
        runState.runTelemetry.peaks.maxRecursionDepthReached = e;
      }
      if (e >= GAME_CONFIG.MAX_RECURSION_DEPTH) {
        combatState.instantAchievementsUnlocked.push('ach_recursion_max');
      }
      if (runState.runTelemetry.peaks.totalMulticastEchoes >= 60) {
        combatState.instantAchievementsUnlocked.push('hero_unlock_io_multicast_60');
      }

      executeSingleSkillCast(
        runState,
        combatState,
        skillDef,
        {
          anchorX: hitX,
          anchorY: hitY,
          eventTarget: hitTarget,
          sourceSlotId: fireRes.slotId,
          selfBuffTargetSlotId,
          slotDmgPct: localSlotStats.slotDmgPct || 0, // Same-slot echo inherits slotDmgPct snapshot (Doc 06 §5.3)
          recursionDepth: e,
          isEchoOrShadow: true,
          inWeaponHit: true,
        },
        data,
      );
    }
  }

  updatePeakTelemetry(runState, combatState);
  return fireRes;
}

function hasDeclarativeGemTrigger(combatState, synId) {
  const defs = combatState.cachedGemSynergies?.activeDefs || [];
  const def = defs.find((d) => (d.id || d.synergyId) === synId);
  if (!def) return false;
  const spec = extractPassiveSpec(def);
  return Array.isArray(spec.triggers) && spec.triggers.length > 0;
}

/**
 * Collects all active passive sources (Talents, Relics, Skill Bonds, Gem Synergies) and dispatches `eventName` (Doc 06 §5.1–5.3).
 */
export function dispatchPassiveEvent(runState, combatState, eventName, eventPayload = {}, data = null) {
  if (!runState.combatCarryoverState) {
    runState.combatCarryoverState = { passiveStates: [], activeTimedBuffs: [], activeSummons: [] };
  }
  const pStates = runState.combatCarryoverState.passiveStates;

  function ensurePassiveState(sourceKey, acquiredOrder) {
    let ps = pStates.find((p) => p.sourceKey === sourceKey);
    if (!ps) {
      ps = { sourceKey, acquiredOrder, acquireFired: true, triggers: {}, waveCounts: {} };
      pStates.push(ps);
    }
    if (!ps.triggers) ps.triggers = {};
    if (!ps.waveCounts) ps.waveCounts = {};
    return ps;
  }

  const sources = [];
  // 1. Primary Hero + Soul-Links
  const heroIds = [runState.lineup.primaryHeroId, ...(runState.lineup.soulLinkHeroIds || [])].filter(Boolean);
  heroIds.forEach((hId, idx) => {
    const hDef = resolveHeroDef(hId, data);
    if (hDef) {
      sources.push({ sourceKey: `talent:${hId}`, acquiredOrder: idx, spec: extractPassiveSpec(hDef) });
    }
  });

  // 2. Active Skill Bonds (ordered low tier to high tier per Doc 11 §6.1: 引光 before 日冕!)
  if (combatState.cachedSkillBonds?.activeTierDefs) {
    combatState.cachedSkillBonds.activeTierDefs.forEach((tb, idx) => {
      sources.push({
        sourceKey: `skillBond:${tb.school}:T${tb.level}`,
        acquiredOrder: 100 + idx,
        spec: extractPassiveSpec(tb.def),
      });
    });
  }

  // 3. Held Relics in backpack & stash
  const heldRelics = (runState.inventoryState.items || [])
    .filter((it) => {
      if (it.location !== 'backpack' && it.location !== 'stash') return false;
      const def = resolveItemDef(it.defId, data);
      return (it.category || def?.category) === ITEM_CATEGORIES.RELIC;
    })
    .sort((a, b) => (a.acquiredOrder || 0) - (b.acquiredOrder || 0));

  for (const rItem of heldRelics) {
    const rDef = resolveItemDef(rItem.defId, data);
    if (rDef) {
      sources.push({
        sourceKey: `relic:${rItem.instanceId}`,
        acquiredOrder: 500 + (rItem.acquiredOrder || 0),
        spec: extractPassiveSpec(rDef),
      });
    }
  }

  // 4. Active Gem Synergies with declarative triggers
  if (combatState.cachedGemSynergies?.activeDefs) {
    combatState.cachedGemSynergies.activeDefs.forEach((gDef, idx) => {
      sources.push({
        sourceKey: `gemSynergy:${gDef.id || idx}`,
        acquiredOrder: 900 + idx,
        spec: extractPassiveSpec(gDef),
      });
    });
  }

  const activeReentrancyGuard = combatState._activeTriggerGuard || new Set();
  combatState._activeTriggerGuard = activeReentrancyGuard;

  for (const src of sources) {
    const triggers = src.spec.triggers || [];
    if (triggers.length === 0) continue;
    const ps = ensurePassiveState(src.sourceKey, src.acquiredOrder);

    for (const trig of triggers) {
      if (!trig || trig.event !== eventName) continue;
      const guardKey = `${src.sourceKey}::${trig.id}`;
      if (activeReentrancyGuard.has(guardKey)) continue; // Causal branch non-reentrancy (Doc 06 §5.3)

      if (!evaluateConditions(trig.when, eventPayload, eventPayload.eventTarget, combatState, runState)) {
        continue;
      }

      if (!ps.triggers[trig.id]) {
        ps.triggers[trig.id] = { remainder: 0, cooldownRemainingSec: 0 };
      }
      const tState = ps.triggers[trig.id];
      const every = Math.max(1, Math.floor(Number(trig.every) || 1));
      const baseChance = typeof trig.chance === 'number' ? trig.chance : 1;
      const procCoeff = typeof eventPayload.procCoeff === 'number' ? eventPayload.procCoeff : 1;

      // Exact Doc 06 §5.2 progress & per-attempt probability rules
      let progress = 1;
      let attemptChance = baseChance;
      if (eventName === 'onWeaponHit' || eventName === 'onDamageDealt') {
        if (procCoeff <= 0) continue;
        if (every === 1) {
          progress = 1;
          attemptChance = baseChance * procCoeff;
        } else {
          progress = procCoeff;
          attemptChance = baseChance;
        }
      } else if (eventName === 'onKill') {
        const kw = Number(eventPayload.killCreditWeight) || 0;
        if (trig.useKillWeight) {
          progress = kw;
        } else {
          progress = kw > 0 ? 1 : 0;
        }
        if (progress <= 0) continue;
      }

      const totalProg = Math.round((tState.remainder + progress) * 1000000) / 1000000;
      const attempts = Math.floor((totalProg + 1e-9) / every);
      tState.remainder = Math.max(0, Math.round((totalProg - attempts * every) * 1000000) / 1000000);

      for (let a = 0; a < attempts; a++) {
        if (tState.cooldownRemainingSec > 1e-9) continue;
        if (typeof trig.maxPerWave === 'number' && (ps.waveCounts[trig.id] || 0) >= trig.maxPerWave) {
          continue;
        }
        if (!runState.rng.combat.chance(attemptChance)) {
          continue;
        }

        ps.waveCounts[trig.id] = (ps.waveCounts[trig.id] || 0) + 1;
        if (typeof trig.cooldownSec === 'number' && trig.cooldownSec > 0) {
          tState.cooldownRemainingSec = trig.cooldownSec;
        }

        activeReentrancyGuard.add(guardKey);
        try {
          executeEffectList(
            runState,
            combatState,
            trig.effects || [],
            {
              sourceType: 'passive',
              sourceId: src.sourceKey,
              name: src.sourceKey === 'gemSynergy:G21' ? '饕餮构装体' : undefined,
              anchorX: typeof eventPayload.anchorX === 'number' ? eventPayload.anchorX : combatState.player.x,
              anchorY: typeof eventPayload.anchorY === 'number' ? eventPayload.anchorY : combatState.player.y,
              eventTarget: eventPayload.eventTarget || null,
              sourceSlotId: eventName === 'onCast' ? eventPayload.sourceSlotId : null,
              selfBuffTargetSlotId: eventName === 'onCast' ? eventPayload.selfBuffTargetSlotId : null,
              slotDmgPct: 0,
              ledgerPrefix: `${src.sourceKey}::${trig.id}`,
              actionPathPrefix: 'effects',
            },
            data,
          );
        } finally {
          activeReentrancyGuard.delete(guardKey);
        }
      }
    }
  }

  // Fallback Gem Synergy event triggers when data omits declarative triggers: G18 (onPlayerHit) & G19 (onWeaponHit)
  const activeGems = combatState.cachedGemSynergies?.activeIds || [];
  if (
    eventName === 'onPlayerHit' &&
    activeGems.includes('G18') &&
    !hasDeclarativeGemTrigger(combatState, 'G18') &&
    combatState.gemPeriodicTimers.G18_cd <= 0
  ) {
    if (runState.rng.combat.chance(0.20)) {
      combatState.gemPeriodicTimers.G18_cd = 2.0;
      const cRes = chargeSlots(
        runState.skillQueueState,
        'direct',
        5,
        {
          globalStats: combatState.cachedStats,
          slotStatsMap: combatState.cachedSlotStatsMap,
          slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
        },
        data,
      );
      combatState.waveStats.chainChargeGenerated += cRes.totalEnergyAdded;
    }
  }

  if (eventName === 'onWeaponHit' && activeGems.includes('G19') && !hasDeclarativeGemTrigger(combatState, 'G19')) {
    const pCoeff = typeof eventPayload.procCoeff === 'number' ? eventPayload.procCoeff : 1;
    if (pCoeff > 0 && runState.rng.combat.chance(0.08 * pCoeff)) {
      executeEffectList(
        runState,
        combatState,
        [
          {
            type: 'damage',
            target: { radiusPx: 96, limit: 8 },
            damage: {
              damageTrack: 'physical',
              extraTags: ['physical', 'direct', 'aoe'],
              scalings: [{ stat: 'attackPower', coeff: 1.8 }],
              canCrit: false,
              procCoeff: 0,
            },
          },
        ],
        {
          sourceType: 'passive',
          sourceId: 'gemSynergy:G19',
          anchorX: eventPayload.anchorX ?? combatState.player.x,
          anchorY: eventPayload.anchorY ?? combatState.player.y,
        },
        data,
      );
    }
  }
}

// ==================== Weapons, Targeting & 5-Step Hit Pipeline (Doc 08) ====================

function findNearestAliveEnemy(combatState, originX, originY, maxRangeWithRadiusFn, excludeSet = null) {
  let best = null;
  let bestDist = Infinity;

  for (const e of combatState.enemies) {
    if (e.hp <= 0) continue;
    if (excludeSet && excludeSet.has(e.uid)) continue;
    const d = Math.hypot(e.x - originX, e.y - originY);
    const maxDist =
      typeof maxRangeWithRadiusFn === 'function' ? maxRangeWithRadiusFn(e) : maxRangeWithRadiusFn;
    if (d <= maxDist + 1e-9) {
      if (d < bestDist - 1e-6 || (Math.abs(d - bestDist) <= 1e-6 && (!best || e.uidNum < best.uidNum))) {
        best = e;
        bestDist = d;
      }
    }
  }
  return best;
}

function applyKnockbackToEnemy(enemy, pushDirX, pushDirY, baseKnockbackPx, stats) {
  if (!enemy || enemy.hp <= 0 || enemy.immuneHardCC || !(baseKnockbackPx > 0)) return;
  const dist = baseKnockbackPx * Math.max(0, 1 + (stats.knockbackForcePct || 0)) * (1 - clamp(enemy.knockbackResistPct || 0, 0, 1));
  if (dist <= 0.1) return;
  const len = Math.hypot(pushDirX, pushDirY) || 1;
  const nx = pushDirX / len;
  const ny = pushDirY / len;
  enemy.x = clamp(enemy.x + nx * dist, enemy.radius, GAME_CONFIG.ARENA_WIDTH - enemy.radius);
  enemy.y = clamp(enemy.y + ny * dist, enemy.radius, GAME_CONFIG.ARENA_HEIGHT - enemy.radius);
}

/**
 * Exact 5-Step Per-Weapon-Hit Resolution (Doc 08 §6.2):
 * 1. Confirm contact & save pre-knockback hit position
 * 2. Deal weapon damage & knockback
 * 3. Synchronous attack charge across all eligible slots
 * 4. Check shared `triggerBudget > 0` & ignite bottom-most ready slot
 * 5. Dispatch `onWeaponHit` + `onDamageDealt` / `onKill` notifications
 */
function resolveSingleWeaponHit(runState, combatState, attackCtx, enemy, pushDirX, pushDirY, data) {
  if (!enemy || enemy.hp <= 0) return;

  // Step 1: Record hit & pre-knockback center
  attackCtx.hitEnemyIds.add(enemy.uid);
  const hitX = enemy.x;
  const hitY = enemy.y;
  const stats = combatState.cachedStats;
  const wSpec = attackCtx.weaponSpec;
  const procCoeff = typeof wSpec.damage?.procCoeff === 'number' ? wSpec.damage.procCoeff : 1;

  // Step 2: Weapon damage (no slotDmgPct!) + lifeOnHit + knockback
  const dmgRes = dealDamageToEnemy(
    runState,
    combatState,
    enemy,
    wSpec.damage,
    {
      sourceType: 'weapon',
      sourceId: attackCtx.weaponDefId,
      localAttackPower: attackCtx.localWeaponStats.effectiveAttackPower,
      localCritRatePct: attackCtx.localWeaponStats.effectiveCritRatePct,
      slotDmgPct: 0,
      deferNotifications: true,
    },
    data,
  );

  if (stats.lifeOnHit > 0 && procCoeff > 0) {
    healPlayer(combatState, stats.lifeOnHit * procCoeff, false);
  }
  if (enemy.hp > 0) {
    applyKnockbackToEnemy(enemy, pushDirX, pushDirY, wSpec.knockbackPx || 0, stats);
  }

  // Step 3: Synchronous Attack Charge across all charging slots (before trigger check!)
  const chargeRes = chargeSlots(
    runState.skillQueueState,
    'attack',
    0,
    {
      globalStats: stats,
      slotStatsMap: combatState.cachedSlotStatsMap,
      slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
    },
    data,
  );

  if (chargeRes.totalEnergyAdded > 0) {
    const bd = runState.runTelemetry.combatBreakdown;
    if (!bd.weapons[attackCtx.weaponDefId]) {
      bd.weapons[attackCtx.weaponDefId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
    }
    bd.weapons[attackCtx.weaponDefId].energyGenerated += chargeRes.totalEnergyAdded;
    if (!combatState.waveStats.weapons[attackCtx.weaponDefId]) {
      combatState.waveStats.weapons[attackCtx.weaponDefId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
    }
    combatState.waveStats.weapons[attackCtx.weaponDefId].energyGenerated += chargeRes.totalEnergyAdded;
  }

  // Step 4: Check shared `triggerBudget > 0` and fire Bottom-Most ready slot!
  if (attackCtx.triggerBudget > 0) {
    const bottomReady = findBottomReadySlot(runState.skillQueueState);
    if (bottomReady) {
      attackCtx.triggerBudget -= 1;
      const bd = runState.runTelemetry.combatBreakdown;
      if (!bd.weapons[attackCtx.weaponDefId]) {
        bd.weapons[attackCtx.weaponDefId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
      }
      bd.weapons[attackCtx.weaponDefId].triggersFired += 1;
      if (!combatState.waveStats.weapons[attackCtx.weaponDefId]) {
        combatState.waveStats.weapons[attackCtx.weaponDefId] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
      }
      combatState.waveStats.weapons[attackCtx.weaponDefId].triggersFired += 1;

      executeSkillIgnition(runState, combatState, bottomReady, enemy, hitX, hitY, data);
    }
  }

  clearJustLoadedFlags(runState.skillQueueState);

  // Step 5: Dispatch `onWeaponHit` and deferred `onDamageDealt` / `onKill` notifications
  dispatchPassiveEvent(
    runState,
    combatState,
    'onWeaponHit',
    {
      attackId: attackCtx.attackId,
      eventTarget: enemy,
      anchorX: hitX,
      anchorY: hitY,
      procCoeff,
      sourceTags: new Set(dmgRes.dmgEvent?.effectiveTags || wSpec.damage?.extraTags || ['weapon']),
    },
    data,
  );

  for (const defEv of dmgRes.deferredNotifications || []) {
    dispatchPassiveEvent(runState, combatState, defEv.eventName, defEv.payload, data);
  }
}

function executeMeleeStrike(runState, combatState, attackCtx, strikeIndex, data) {
  const px = combatState.player.x;
  const py = combatState.player.y;
  const R = attackCtx.localWeaponStats.effectiveRangePx;
  const arcDeg = attackCtx.localWeaponStats.arcDeg || 90;
  const centerAngle = attackCtx.aimAngleRad;

  combatState.slashArcs.push({
    id: `sl_${combatState.nextFxSeq++}`,
    x: px,
    y: py,
    angle: centerAngle,
    arcDeg,
    radius: R,
    ageSec: 0,
    durationSec: 0.22,
    isEnemy: false,
    track: attackCtx.weaponSpec.damage?.damageTrack || 'physical',
  });
  emitSound(combatState, 'weapon_melee', { weaponDefId: attackCtx.weaponDefId });

  // Snapshot intersecting enemies at strike start, sorted by (dist, uidNum) (Doc 08 §4)
  const hitCandidates = [];
  for (const e of combatState.enemies) {
    if (e.hp <= 0) continue;
    if (checkCircleInClosedSector(e.x, e.y, e.radius, px, py, R, centerAngle, arcDeg)) {
      hitCandidates.push({ enemy: e, dist: Math.hypot(e.x - px, e.y - py) });
    }
  }
  hitCandidates.sort((a, b) => (Math.abs(a.dist - b.dist) > 1e-6 ? a.dist - b.dist : a.enemy.uidNum - b.enemy.uidNum));

  const strikeHitSet = new Set();
  for (const cand of hitCandidates) {
    const enemy = cand.enemy;
    if (enemy.hp <= 0 || strikeHitSet.has(enemy.uid)) continue;
    strikeHitSet.add(enemy.uid);
    let pushX = enemy.x - px;
    let pushY = enemy.y - py;
    if (Math.hypot(pushX, pushY) < 1e-4) {
      pushX = Math.cos(centerAngle);
      pushY = Math.sin(centerAngle);
    }
    resolveSingleWeaponHit(runState, combatState, attackCtx, enemy, pushX, pushY, data);
  }
}

function stepPlayerWeaponsAndProjectiles(runState, combatState, dt, data) {
  const stats = combatState.cachedStats;
  const deployedWeapons = (runState.inventoryState.items || [])
    .filter((it) => {
      if (it.location !== 'backpack') return false;
      const def = resolveItemDef(it.defId, data);
      return (it.category || def?.category) === ITEM_CATEGORIES.WEAPON;
    })
    .sort((a, b) => {
      const ord = (a.acquiredOrder || 0) - (b.acquiredOrder || 0);
      if (ord !== 0) return ord;
      return a.instanceId < b.instanceId ? -1 : 1;
    });

  for (const wItem of deployedWeapons) {
    const wDef = resolveItemDef(wItem.defId, data);
    if (!wDef) continue;
    const wSpec = wDef.weapon || wDef;
    const localW =
      combatState.cachedWeaponStatsMap[wItem.instanceId] ||
      computeWeaponLocalStats(stats, wDef, combatState.cachedStarLinks?.weaponModifiers?.[wItem.instanceId] || []);

    if (!combatState.weaponTimers[wItem.instanceId]) {
      combatState.weaponTimers[wItem.instanceId] = { cooldownProgress: 1.0 };
    }
    const timer = combatState.weaponTimers[wItem.instanceId];
    timer.cooldownProgress += dt / localW.cooldown.tFinal;

    if (timer.cooldownProgress < 1.0) {
      continue;
    }

    const projRadius = wSpec.kind === 'ranged' ? Number(wSpec.radiusPx) || 5 : 0;
    const firstTarget = findNearestAliveEnemy(
      combatState,
      combatState.player.x,
      combatState.player.y,
      (e) => localW.effectiveRangePx + e.radius + projRadius,
    );

    if (!firstTarget) {
      // No target in range: park progress at 1.0 without firing or activating listeners (Doc 08 §3.1)
      timer.cooldownProgress = 1.0;
      continue;
    }

    // Preserve sub-frame fractional remainder without stacking extra full attacks from idle waiting
    timer.cooldownProgress = Math.min(0.999, Math.max(0, timer.cooldownProgress - 1.0));

    const extraExpected = localW.cooldown.overflowExtraExpected || 0;
    let totalAttacks = 1 + Math.floor(extraExpected);
    if (runState.rng.combat.chance(extraExpected - Math.floor(extraExpected))) {
      totalAttacks += 1;
    }

    for (let burstIdx = 0; burstIdx < totalAttacks; burstIdx++) {
      const target =
        burstIdx === 0
          ? firstTarget
          : findNearestAliveEnemy(
              combatState,
              combatState.player.x,
              combatState.player.y,
              (e) => localW.effectiveRangePx + e.radius + projRadius,
            );
      if (!target) break; // Extra overflow shots abort if no alive target remains (Doc 08 §3.1)

      const dx = target.x - combatState.player.x;
      const dy = target.y - combatState.player.y;
      const aimAngleRad =
        Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : combatState.player.facingAngle || 0;
      combatState.player.facingAngle = aimAngleRad;

      const attackId = combatState.nextAttackId++;
      const attackCtx = {
        attackId,
        weaponInstanceId: wItem.instanceId,
        weaponDefId: wDef.id,
        weaponSpec: wSpec,
        localWeaponStats: localW,
        aimAngleRad,
        triggerBudget: Math.max(1, 1 + Math.round(stats.triggerBudgetBonus || 0)),
        hitEnemyIds: new Set(),
        activeRefCount: 0,
      };
      combatState.activeAttacks[attackId] = attackCtx;

      // Record attack count in telemetry
      const bd = runState.runTelemetry.combatBreakdown;
      if (!bd.weapons[wDef.id]) {
        bd.weapons[wDef.id] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
      }
      bd.weapons[wDef.id].attacks += 1;
      if (!combatState.waveStats.weapons[wDef.id]) {
        combatState.waveStats.weapons[wDef.id] = { attacks: 0, energyGenerated: 0, triggersFired: 0, totalDamage: 0 };
      }
      combatState.waveStats.weapons[wDef.id].attacks += 1;

      // Step 4 of Doc 08 §3.2: Register star-link activation (e.g. 脉冲匣) BEFORE resolving strike/projectiles!
      advanceStarWeaponAttackListeners(
        runState.inventoryState,
        combatState.cachedStarLinks,
        wItem.instanceId,
        (targetSlotIds, chargeAmount) => {
          const cRes = chargeSlots(
            runState.skillQueueState,
            'direct',
            chargeAmount,
            {
              globalStats: stats,
              slotStatsMap: combatState.cachedSlotStatsMap,
              slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
              targetSlotIds,
            },
            data,
          );
          combatState.waveStats.chainChargeGenerated += cRes.totalEnergyAdded;
        },
      );

      if (wSpec.kind === 'melee') {
        executeMeleeStrike(runState, combatState, attackCtx, 1, data);
        const strikeCount = Math.max(1, Math.floor(Number(wSpec.strikeCount) || 1));
        const strikeGap = Math.max(0.05, Number(wSpec.strikeGapSec) || 0.12);
        for (let s = 2; s <= strikeCount; s++) {
          attackCtx.activeRefCount += 1;
          combatState.pendingMeleeStrikes.push({
            attackId,
            strikeIndex: s,
            remainingDelaySec: (s - 1) * strikeGap,
          });
        }
        if (attackCtx.activeRefCount === 0) {
          delete combatState.activeAttacks[attackId];
        }
      } else {
        // Ranged weapon projectiles
        const N = localW.projectileCount;
        const spreadDeg = Number(wSpec.spreadDeg) ?? 12.6;
        const speed = localW.speedPxSec;
        const pRad = Number(wSpec.radiusPx) || 5;
        emitSound(combatState, 'weapon_ranged', { weaponDefId: wDef.id, count: N });

        for (let i = 0; i < N; i++) {
          const offsetRad = (((i - (N - 1) / 2) * spreadDeg) * Math.PI) / 180;
          const ang = aimAngleRad + offsetRad;
          attackCtx.activeRefCount += 1;
          combatState.friendlyProjectiles.push({
            uid: `fp_${combatState.nextEntityUidNum++}`,
            sourceType: 'weapon',
            attackId,
            weaponInstanceId: wItem.instanceId,
            weaponDefId: wDef.id,
            x: combatState.player.x,
            y: combatState.player.y,
            prevX: combatState.player.x,
            prevY: combatState.player.y,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            speed,
            radius: pRad,
            pierceLeft: localW.pierce,
            bounceLeft: localW.bounce,
            bounceRangePx: Number(wSpec.bounceRangePx) || 260,
            remainingRange: localW.effectiveRangePx,
            hitSet: new Set(),
            colorTag: wSpec.damage?.damageTrack || 'physical',
          });
        }
      }
    }
  }

  // Due follow-up melee strikes
  if (combatState.pendingMeleeStrikes.length > 0) {
    const remainingStrikes = [];
    for (const ms of combatState.pendingMeleeStrikes) {
      ms.remainingDelaySec -= dt;
      if (ms.remainingDelaySec <= 1e-9) {
        const attackCtx = combatState.activeAttacks[ms.attackId];
        if (attackCtx) {
          executeMeleeStrike(runState, combatState, attackCtx, ms.strikeIndex, data);
          attackCtx.activeRefCount -= 1;
          if (attackCtx.activeRefCount <= 0) delete combatState.activeAttacks[ms.attackId];
        }
      } else {
        remainingStrikes.push(ms);
      }
    }
    combatState.pendingMeleeStrikes = remainingStrikes;
  }

  // Advance all friendly projectiles with exact swept segment-vs-circle & pierce-before-bounce (Doc 08 §5)
  const survivingProjs = [];
  for (const proj of combatState.friendlyProjectiles) {
    proj.prevX = proj.x;
    proj.prevY = proj.y;

    let stepBudget = proj.speed * dt;
    let destroyed = false;
    let safetyIter = 0;

    while (!destroyed && safetyIter++ < 16) {
      const moveLen = Math.min(stepBudget, proj.remainingRange);
      const lenV = Math.hypot(proj.vx, proj.vy) || 1;
      const dirX = proj.vx / lenV;
      const dirY = proj.vy / lenV;
      const endX = proj.x + dirX * moveLen;
      const endY = proj.y + dirY * moveLen;

      // Find earliest entry along segment (proj.x, proj.y) -> (endX, endY)
      let earliestEnemy = null;
      let earliestT = Infinity;

      for (const e of combatState.enemies) {
        if (e.hp <= 0 || proj.hitSet.has(e.uid)) continue;
        const tHit = sweptSegmentCircleEntry(proj.x, proj.y, endX, endY, e.x, e.y, e.radius + proj.radius);
        if (tHit !== null) {
          if (
            tHit < earliestT - 1e-9 ||
            (Math.abs(tHit - earliestT) <= 1e-9 && (!earliestEnemy || e.uidNum < earliestEnemy.uidNum))
          ) {
            earliestT = tHit;
            earliestEnemy = e;
          }
        }
      }

      if (!earliestEnemy) {
        proj.x = endX;
        proj.y = endY;
        proj.remainingRange -= moveLen;
        stepBudget -= moveLen;
        if (
          proj.remainingRange <= 1e-6 ||
          proj.x < 0 ||
          proj.y < 0 ||
          proj.x > GAME_CONFIG.ARENA_WIDTH ||
          proj.y > GAME_CONFIG.ARENA_HEIGHT
        ) {
          destroyed = true;
        }
        break;
      }

      // Move projectile to exact contact point
      const traveled = moveLen * earliestT;
      proj.x += dirX * traveled;
      proj.y += dirY * traveled;
      proj.remainingRange -= traveled;
      stepBudget = Math.max(0, stepBudget - traveled);
      proj.hitSet.add(earliestEnemy.uid);

      // Resolve hit according to projectile sourceType
      if (proj.sourceType === 'weapon') {
        const attackCtx = combatState.activeAttacks[proj.attackId];
        if (attackCtx) {
          resolveSingleWeaponHit(runState, combatState, attackCtx, earliestEnemy, dirX, dirY, data);
        }
      } else if (proj.sourceType === 'skill' && proj.skillEffectsOnHit) {
        executeEffectList(
          runState,
          combatState,
          proj.skillEffectsOnHit,
          {
            ...proj.skillExecCtx,
            anchorX: earliestEnemy.x,
            anchorY: earliestEnemy.y,
            eventTarget: earliestEnemy,
          },
          data,
        );
      } else if (proj.sourceType === 'summon' && proj.damageSpec) {
        dealDamageToEnemy(
          runState,
          combatState,
          earliestEnemy,
          proj.damageSpec,
          {
            sourceType: 'summon',
            sourceId: proj.sourceSkillId,
            isSummonEntityAttack: true,
            slotDmgPct: 0,
          },
          data,
        );
      }

      // Branch selection: STRICT Pierce-before-Bounce (Doc 08 §5.2)
      if (proj.pierceLeft > 0) {
        proj.pierceLeft -= 1;
        // Keep direction, speed, and remainingRange; continue checking remaining stepBudget / zero-distance overlaps!
      } else if (proj.bounceLeft > 0) {
        const bounceTarget = findNearestAliveEnemy(
          combatState,
          proj.x,
          proj.y,
          proj.bounceRangePx || 260,
          proj.hitSet,
        );
        if (bounceTarget) {
          proj.bounceLeft -= 1;
          const bdx = bounceTarget.x - proj.x;
          const bdy = bounceTarget.y - proj.y;
          const bAngle = Math.hypot(bdx, bdy) > 1e-6 ? Math.atan2(bdy, bdx) : Math.atan2(dirY, dirX);
          proj.vx = Math.cos(bAngle) * proj.speed;
          proj.vy = Math.sin(bAngle) * proj.speed;
          proj.remainingRange = proj.bounceRangePx || 260;
        } else {
          destroyed = true;
        }
      } else {
        destroyed = true;
      }

      if (!destroyed && stepBudget <= 1e-7) {
        // Still check if another unhit enemy overlaps at zero distance on the exact contact point (Doc 08 §5.1 step 4)
        let hasZeroOverlap = false;
        for (const e of combatState.enemies) {
          if (e.hp <= 0 || proj.hitSet.has(e.uid)) continue;
          if (Math.hypot(e.x - proj.x, e.y - proj.y) <= e.radius + proj.radius + 1e-9) {
            hasZeroOverlap = true;
            break;
          }
        }
        if (!hasZeroOverlap) {
          if (
            proj.remainingRange <= 1e-6 ||
            proj.x < 0 ||
            proj.y < 0 ||
            proj.x > GAME_CONFIG.ARENA_WIDTH ||
            proj.y > GAME_CONFIG.ARENA_HEIGHT
          ) {
            destroyed = true;
          }
          break;
        }
      }
    }

    if (destroyed) {
      if (proj.sourceType === 'weapon' && combatState.activeAttacks[proj.attackId]) {
        combatState.activeAttacks[proj.attackId].activeRefCount -= 1;
        if (combatState.activeAttacks[proj.attackId].activeRefCount <= 0) {
          delete combatState.activeAttacks[proj.attackId];
        }
      }
    } else {
      survivingProjs.push(proj);
    }
  }

  combatState.friendlyProjectiles = survivingProjs;
}

// ==================== Friendly Summons & Constructs Step (Doc 15) ====================

function syncOrbitAndFollowPositions(combatState, dt) {
  const px = combatState.player.x;
  const py = combatState.player.y;
  const orbitGroups = new Map();
  const followList = [];

  for (const s of combatState.summons) {
    if (s.hitFlashTimer > 0) s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
    if (s.mode === SUMMON_MODES.ORBIT_SHIELD || s.mode === SUMMON_MODES.ORBIT_COLLISION) {
      const key = s.orbitGroupKey || `${s.mode}::${s.sourceSkillId}`;
      if (!orbitGroups.has(key)) orbitGroups.set(key, []);
      orbitGroups.get(key).push(s);
    } else if (s.mode === SUMMON_MODES.FOLLOW_RANGED) {
      followList.push(s);
    }
  }

  for (const group of orbitGroups.values()) {
    const m = group.length;
    if (m === 0) continue;
    const angSpeed = Number(group[0].angularSpeedRadSec) ?? 2.4;
    const nextBase = (group[0].groupBaseAngleRad || 0) + angSpeed * dt;
    for (let i = 0; i < m; i++) {
      const s = group[i];
      s.prevX = s.x;
      s.prevY = s.y;
      s.groupBaseAngleRad = nextBase;
      s.orbitAngleRad = nextBase + (Math.PI * 2 * i) / m;
      const rad = s.orbitRadiusPx || (s.mode === SUMMON_MODES.ORBIT_SHIELD ? 66 : 82);
      s.x = px + Math.cos(s.orbitAngleRad) * rad;
      s.y = py + Math.sin(s.orbitAngleRad) * rad;
      s.facingAngle = s.orbitAngleRad + Math.PI / 2;
    }
  }

  const fCount = followList.length;
  for (let i = 0; i < fCount; i++) {
    const s = followList[i];
    s.prevX = s.x;
    s.prevY = s.y;
    s.followPhaseBase = (s.followPhaseBase || 0) + 0.55 * dt;
    s.orbitAngleRad = s.followPhaseBase + (Math.PI * 2 * i) / Math.max(1, fCount);
    const rad = s.followRadiusPx || 58;
    s.x = px + Math.cos(s.orbitAngleRad) * rad;
    s.y = py + Math.sin(s.orbitAngleRad) * rad;
  }
}

function stepFriendlySummons(runState, combatState, dt, data) {
  const stats = combatState.cachedStats;
  const surviving = [];
  let countChanged = false;

  for (const s of combatState.summons) {
    let expired = false;

    if (s.mode === SUMMON_MODES.ROAMING) {
      s.prevX = s.x;
      s.prevY = s.y;
      const roamSpeed = s.moveSpeedPxSec || Math.max(180, 1.15 * stats.moveSpeed);
      const target = findNearestAliveEnemy(
        combatState,
        s.x,
        s.y,
        s.acquireRangePx || 9999,
      );

      if (target) {
        const d = Math.hypot(target.x - s.x, target.y - s.y);
        const atkRange = s.attackRangePx || 40;
        s.facingAngle = Math.atan2(target.y - s.y, target.x - s.x);
        if (d > atkRange + target.radius) {
          const step = Math.min(roamSpeed * dt, d - (atkRange + target.radius) * 0.85);
          s.x = clamp(s.x + Math.cos(s.facingAngle) * step, 12, GAME_CONFIG.ARENA_WIDTH - 12);
          s.y = clamp(s.y + Math.sin(s.facingAngle) * step, 12, GAME_CONFIG.ARENA_HEIGHT - 12);
        }
      } else {
        // Patrol back to 65px ring around player when arena is clear (Doc 15 §3.1)
        const desiredAng = ((s.spawnSeq % 8) / 8) * Math.PI * 2;
        const tx = combatState.player.x + Math.cos(desiredAng) * 65;
        const ty = combatState.player.y + Math.sin(desiredAng) * 65;
        const d = Math.hypot(tx - s.x, ty - s.y);
        if (d > 6) {
          const step = Math.min(roamSpeed * 0.8 * dt, d);
          const ang = Math.atan2(ty - s.y, tx - s.x);
          s.x = clamp(s.x + Math.cos(ang) * step, 12, GAME_CONFIG.ARENA_WIDTH - 12);
          s.y = clamp(s.y + Math.sin(ang) * step, 12, GAME_CONFIG.ARENA_HEIGHT - 12);
        }
      }

      // Dual-axis cooldown attack (reads global cdFlatReduce + cdHastePct, NOT weaponHastePct! Doc 15 §4.1)
      const cd = computeCooldown(s.attackIntervalSec || 1.0, stats.cdFlatReduce, stats.cdHastePct, 1);
      s.attackCdProgress = (s.attackCdProgress || 0) + dt / cd.tFinal;
      if (s.attackCdProgress >= 1.0 && s.damage) {
        const atkTarget = findNearestAliveEnemy(
          combatState,
          s.x,
          s.y,
          (e) => (s.attackRangePx || 40) + e.radius,
        );
        if (!atkTarget) {
          s.attackCdProgress = 1.0;
        } else {
          s.attackCdProgress = Math.min(0.999, Math.max(0, s.attackCdProgress - 1.0));
          let swings = 1 + Math.floor(cd.overflowExtraExpected);
          if (runState.rng.combat.chance(cd.overflowExtraExpected - Math.floor(cd.overflowExtraExpected))) {
            swings += 1;
          }
          for (let k = 0; k < swings; k++) {
            const curT =
              k === 0
                ? atkTarget
                : findNearestAliveEnemy(combatState, s.x, s.y, (e) => (s.attackRangePx || 40) + e.radius);
            if (!curT) break;
            if (s.aoeRadiusPx) {
              const areaTargets = selectTargetEnemies({ radiusPx: s.aoeRadiusPx, limit: 8 }, curT.x, curT.y, curT, combatState);
              for (const at of areaTargets) {
                dealDamageToEnemy(
                  runState,
                  combatState,
                  at,
                  s.damage,
                  { sourceType: 'summon', sourceId: s.sourceSkillId, isSummonEntityAttack: true, slotDmgPct: 0 },
                  data,
                );
              }
            } else {
              dealDamageToEnemy(
                runState,
                combatState,
                curT,
                s.damage,
                { sourceType: 'summon', sourceId: s.sourceSkillId, isSummonEntityAttack: true, slotDmgPct: 0 },
                data,
              );
            }
          }
        }
      }
    } else if (s.mode === SUMMON_MODES.FOLLOW_RANGED) {
      const cd = computeCooldown(s.attackIntervalSec || 1.1, stats.cdFlatReduce, stats.cdHastePct, 1);
      s.attackCdProgress = (s.attackCdProgress || 0) + dt / cd.tFinal;
      if (s.attackCdProgress >= 1.0 && s.damage) {
        const range = s.rangePx || 240;
        const target = findNearestAliveEnemy(combatState, s.x, s.y, (e) => range + e.radius);
        if (!target) {
          // Idle without spending remainingAttacks! (Doc 15 §3.2)
          s.attackCdProgress = 1.0;
        } else {
          s.attackCdProgress = Math.min(0.999, Math.max(0, s.attackCdProgress - 1.0));
          let shots = 1 + Math.floor(cd.overflowExtraExpected);
          if (runState.rng.combat.chance(cd.overflowExtraExpected - Math.floor(cd.overflowExtraExpected))) {
            shots += 1;
          }
          for (let k = 0; k < shots; k++) {
            if (typeof s.remainingAttacks === 'number' && s.remainingAttacks <= 0) {
              expired = true;
              break;
            }
            const curT = k === 0 ? target : findNearestAliveEnemy(combatState, s.x, s.y, (e) => range + e.radius);
            if (!curT) break;
            s.facingAngle = Math.atan2(curT.y - s.y, curT.x - s.x);

            // Spawn friendly construct projectile (in-flight projectiles finish even if construct expires on this shot! Doc 15 §3.2)
            const pSpd = (s.projectileSpeedPxSec || 480) * (1 + clamp(stats.projSpeedPct || 0, -0.40, 2.00));
            combatState.friendlyProjectiles.push({
              uid: `fp_${combatState.nextEntityUidNum++}`,
              sourceType: 'summon',
              sourceSkillId: s.sourceSkillId,
              damageSpec: s.damage,
              x: s.x,
              y: s.y,
              prevX: s.x,
              prevY: s.y,
              vx: Math.cos(s.facingAngle) * pSpd,
              vy: Math.sin(s.facingAngle) * pSpd,
              speed: pSpd,
              radius: 4,
              pierceLeft: 0,
              bounceLeft: 0,
              remainingRange: range + 80,
              hitSet: new Set(),
              colorTag: 'construct',
            });

            if (typeof s.remainingAttacks === 'number') {
              s.remainingAttacks -= 1;
              if (s.remainingAttacks <= 0) {
                expired = true;
                break;
              }
            }
          }
        }
      }
    } else if (s.mode === SUMMON_MODES.ORBIT_COLLISION && s.damage) {
      // Decrement per-target hit cooldowns
      if (!s.perTargetCooldownMap) s.perTargetCooldownMap = {};
      for (const [eUid, rem] of Object.entries(s.perTargetCooldownMap)) {
        const nextRem = rem - dt;
        if (nextRem <= 1e-9) delete s.perTargetCooldownMap[eUid];
        else s.perTargetCooldownMap[eUid] = nextRem;
      }

      // Swept segment (s.prevX, s.prevY) -> (s.x, s.y) vs alive enemies (Doc 15 §3.4)
      const hitRad = s.hitRadiusPx || 14;
      const hitContacts = [];
      for (const e of combatState.enemies) {
        if (e.hp <= 0 || s.perTargetCooldownMap[e.uid] > 0) continue;
        const tHit = sweptSegmentCircleEntry(s.prevX, s.prevY, s.x, s.y, e.x, e.y, hitRad + e.radius);
        if (tHit !== null) {
          hitContacts.push({ enemy: e, tHit });
        }
      }
      hitContacts.sort((a, b) => (Math.abs(a.tHit - b.tHit) > 1e-9 ? a.tHit - b.tHit : a.enemy.uidNum - b.enemy.uidNum));

      for (const contact of hitContacts) {
        if (expired) break;
        const enemy = contact.enemy;
        if (enemy.hp <= 0) continue;

        s.perTargetCooldownMap[enemy.uid] = s.perTargetHitCooldownSec ?? 0.35;
        // Final hit NEVER truncates damage even if remainingDealtDamage < hit damage (Doc 15 §3.4!)
        const dmgRes = dealDamageToEnemy(
          runState,
          combatState,
          enemy,
          s.damage,
          { sourceType: 'summon', sourceId: s.sourceSkillId, isSummonEntityAttack: true, slotDmgPct: 0 },
          data,
        );

        if (typeof s.remainingDealtDamage === 'number') {
          s.remainingDealtDamage -= dmgRes.actualDamage;
          if (s.remainingDealtDamage <= 0) {
            expired = true;
          }
        }
        if (typeof s.remainingHits === 'number') {
          s.remainingHits -= 1;
          if (s.remainingHits <= 0) {
            expired = true;
          }
        }
      }
    }

    if (expired) {
      countChanged = true;
    } else {
      surviving.push(s);
    }
  }

  if (countChanged) {
    combatState.summons = surviving;
    rebalanceOrbitAndFollowAngles(combatState.summons, combatState.player.x, combatState.player.y, false);
    combatState.statsDirty = true;
  }
}

function stepEnemyDoTsAndTimers(runState, combatState, dt, data) {
  for (const enemy of combatState.enemies) {
    if (enemy.hp <= 0) continue;

    if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
    if (enemy.spawnGraceTimer > 0) enemy.spawnGraceTimer = Math.max(0, enemy.spawnGraceTimer - dt);
    if (enemy.contactCdTimer > 0) enemy.contactCdTimer = Math.max(0, enemy.contactCdTimer - dt);
    if (enemy.thornsCdTimer > 0) enemy.thornsCdTimer = Math.max(0, enemy.thornsCdTimer - dt);
    if (enemy.hardCcWindowTimer > 0) {
      enemy.hardCcWindowTimer = Math.max(0, enemy.hardCcWindowTimer - dt);
      if (enemy.hardCcWindowTimer === 0) enemy.hardCcCountInWindow = 0;
    }
    if (enemy.unstoppableTimer > 0) enemy.unstoppableTimer = Math.max(0, enemy.unstoppableTimer - dt);
    if (enemy.frostShatterTimer > 0) {
      enemy.frostShatterTimer = Math.max(0, enemy.frostShatterTimer - dt);
      if (enemy.frostShatterTimer === 0) enemy.frostShatterVulnPct = 0;
    }

    // Out-of-combat Phase Shield regen (3.5s delay, Doc 05 §4.1 & §4.4)
    if (enemy.shieldRegenDelay > 0 && enemy.maxShield > 0 && enemy.currentShield < enemy.maxShield) {
      enemy.timeSinceLastDamaged += dt;
      if (enemy.timeSinceLastDamaged >= enemy.shieldRegenDelay) {
        enemy.currentShield = Math.min(enemy.maxShield, enemy.currentShield + enemy.maxShield * 0.5 * dt);
      }
    }

    // Duration-based non-DoT statuses
    for (const sId of ['soaked', 'shock', 'chill', 'freeze', 'vulnerable', 'weak', 'sunder']) {
      const st = enemy.statuses[sId];
      if (st && typeof st.remainingSec === 'number') {
        st.remainingSec -= dt;
        if (st.remainingSec <= 1e-9) {
          delete enemy.statuses[sId];
        }
      }
    }

    // Bleed & Burn independent 0.5s batch tickers (tick BEFORE removing if simultaneous expiry, Doc 06 §6.3)
    for (const dotId of ['bleed', 'burn']) {
      const batches = enemy.dotBatches[dotId];
      if (!batches || batches.length === 0) continue;
      const kept = [];
      for (const batch of batches) {
        if (enemy.hp <= 0) break;
        batch.tickTimer -= dt;
        batch.remainingSec -= dt;
        while (batch.tickTimer <= 1e-9 && enemy.hp > 0) {
          batch.tickTimer += 0.5;
          dealDamageToEnemy(
            runState,
            combatState,
            enemy,
            batch.tickDamage,
            {
              sourceType: batch.sourceId.startsWith('review:skill') ? 'skill' : 'passive',
              sourceId: batch.sourceId,
              skillTags: batch.skillTags,
              skillSchool: batch.skillSchool,
              slotDmgPct: batch.slotDmgPct,
              stackMultiplier: batch.stacks,
            },
            data,
          );
          if (batch.remainingSec <= 1e-9) break;
        }
        if (batch.remainingSec > 1e-9 && enemy.hp > 0) {
          kept.push(batch);
        }
      }
      enemy.dotBatches[dotId] = kept;
      syncDoTStatusSummary(enemy, dotId);
    }

    // Poison shared 1.0s ticker + 10% natural decay (min 1 stack from oldest batches, Doc 06 §6.3)
    if (enemy.hp > 0 && enemy.dotBatches.poison.length > 0) {
      enemy.poisonTickClock -= dt;
      if (enemy.poisonTickClock <= 1e-9) {
        enemy.poisonTickClock += 1.0;
        let totalStacks = 0;
        for (const b of enemy.dotBatches.poison) {
          if (enemy.hp <= 0) break;
          totalStacks += b.stacks;
          dealDamageToEnemy(
            runState,
            combatState,
            enemy,
            b.tickDamage,
            {
              sourceType: b.sourceId.startsWith('review:skill') ? 'skill' : 'passive',
              sourceId: b.sourceId,
              skillTags: b.skillTags,
              skillSchool: b.skillSchool,
              slotDmgPct: b.slotDmgPct,
              stackMultiplier: b.stacks,
            },
            data,
          );
        }
        if (enemy.hp > 0 && totalStacks > 0) {
          let toDecay = Math.max(1, Math.floor(totalStacks * 0.10));
          while (toDecay > 0 && enemy.dotBatches.poison.length > 0) {
            const oldest = enemy.dotBatches.poison[0];
            if (oldest.stacks <= toDecay) {
              toDecay -= oldest.stacks;
              enemy.dotBatches.poison.shift();
            } else {
              oldest.stacks -= toDecay;
              toDecay = 0;
            }
          }
          syncDoTStatusSummary(enemy, 'poison');
        }
      }
    }
  }

  // Clean out dead enemies from active array
  combatState.enemies = combatState.enemies.filter((e) => e.hp > 0);
  combatState.monsters = combatState.enemies;
}

// ==================== Monster AI, Telegraphs, Projectiles & Player Hit (Doc 10 & Doc 15 §3.3) ====================

function applyDamageToPlayer(runState, combatState, rawMonsterDamage, damageTrack, sourceLabel, attackerEnemy = null, data = null, isReflect = false) {
  const player = combatState.player;
  const stats = combatState.cachedStats;

  // 1. Invulnerability check (Doc 05 §4.2)
  if (player.invulnTimer > 0) {
    return { hit: false, dodged: false, damageTaken: 0 };
  }

  // Apply attacker Weak reduction (-6% per stack, up to -48%, Doc 05 §4.3)
  let incoming = Math.max(1, Number(rawMonsterDamage) || 1);
  if (attackerEnemy) {
    const weakStacks = Math.min(8, getEnemyStatusStacks(attackerEnemy, 'weak'));
    incoming *= Math.max(0.52, 1 - 0.06 * weakStacks);
  }

  // 2. Dodge roll
  if (stats.dodgePct > 0 && runState.rng.combat.chance(stats.dodgePct)) {
    player.dodgeFlashTimer = 0.25;
    emitFloatingText(combatState, player.x, player.y - 20, '闪避!', 'dodge');
    emitSound(combatState, 'player_dodge');
    dispatchPassiveEvent(
      runState,
      combatState,
      'onPlayerDodge',
      { eventTarget: attackerEnemy, anchorX: player.x, anchorY: player.y },
      data,
    );
    return { hit: false, dodged: true, damageTaken: 0 };
  }

  // 3. Player Hyperbolic Defense + Global Damage Reduction + Flat Block (floor 1 damage)
  let defMult = 1.0;
  if (damageTrack !== 'true') {
    const defVal = damageTrack === 'magic' ? stats.magicResist : stats.armor;
    defMult = defVal >= 0 ? 100 / (100 + defVal) : 2 - 100 / (100 - defVal);
  }
  const takenMult = 1 - clamp(stats.damageReductionPct || 0, -1.0, 0.75);
  const finalDmg = Math.max(1, Math.round(incoming * defMult * takenMult - Math.max(0, stats.blockFlat || 0)));

  // 4. Shield absorbs first, overflow to HP; record traceable lethal source!
  let rem = finalDmg;
  if (damageTrack !== 'true' && player.currentShield > 0) {
    const absorbed = Math.min(player.currentShield, rem);
    player.currentShield -= absorbed;
    rem -= absorbed;
    combatState.statsDirty = true;
  }
  if (rem > 0) {
    player.currentHp -= rem;
    combatState.lastDamageSource = sourceLabel || `第 ${combatState.wave} 关 · 敌方攻击`;
  }

  player.hitFlashTimer = 0.18;
  player.invulnTimer = stats.invulnDuration || 0.35;
  combatState.screenShake = { intensity: rem > 0 ? 5 : 2.5, remainingSec: 0.16 };
  emitFloatingText(combatState, player.x, player.y - 16, `-${finalDmg}`, 'normal');
  emitSound(combatState, 'player_hit', { shieldOnly: rem === 0 });

  // Thorns counter-damage (even on shield hit, never re-triggers on reflect)
  const thornsBase = (stats.thornsFlat || 0) + Math.max(0, stats.armor || 0) * (stats.thornsArmorScale || 0);
  if (!isReflect && thornsBase > 0 && attackerEnemy && attackerEnemy.hp > 0) {
    dealDamageToEnemy(
      runState,
      combatState,
      attackerEnemy,
      {
        damageTrack: 'physical',
        extraTags: ['physical', 'reflect'],
        scalings: [
          { stat: 'thornsFlat', coeff: 1 },
          { stat: 'armor', coeff: stats.thornsArmorScale || 0 },
        ],
        procCoeff: 0,
      },
      { sourceType: 'passive', sourceId: 'player:thorns', slotDmgPct: 0 },
      data,
    );
  }

  dispatchPassiveEvent(
    runState,
    combatState,
    'onPlayerHit',
    { eventTarget: attackerEnemy, anchorX: player.x, anchorY: player.y },
    data,
  );

  return { hit: true, dodged: false, damageTaken: finalDmg };
}

function canEnemyUseSkillNow(enemy, skillId, distToPlayer) {
  if (skillId === 'affix_starfall') return distToPlayer <= 300 + enemy.radius;
  if (skillId === 'affix_quake') return distToPlayer <= (enemy.rank === 'boss' ? 145 : 100) + enemy.radius;
  if (skillId === 'affix_star_cut') return distToPlayer <= 360;
  if (skillId === 'affix_dash') return distToPlayer <= 280;
  return false;
}

function startEnemyTelegraph(combatState, enemy, actionKind, skillEntry = null) {
  const px = combatState.player.x;
  const py = combatState.player.y;
  const angle = Math.atan2(py - enemy.y, px - enemy.x);
  enemy.facingAngle = angle;

  const id = `tg_${combatState.nextFxSeq++}`;
  let tg = null;

  if (actionKind === 'basic_melee') {
    const R = 3 * enemy.radius;
    tg = {
      id,
      sourceEnemyUid: enemy.uid,
      actionType: 'basic_melee',
      kind: 'sector',
      x: enemy.x,
      y: enemy.y,
      angle,
      arcDeg: 120,
      radius: R,
      durationSec: 0.6,
      elapsedSec: 0,
      progress: 0,
      locksMovement: true,
    };
  } else if (actionKind === 'basic_barrage') {
    const chillStacks = getEnemyStatusStacks(enemy, 'chill');
    const windup = 0.5 / Math.max(0.5, 1 - 0.05 * chillStacks);
    const launchX = clamp(enemy.x + enemy.vx * windup, enemy.radius, GAME_CONFIG.ARENA_WIDTH - enemy.radius);
    const launchY = clamp(enemy.y + enemy.vy * windup, enemy.radius, GAME_CONFIG.ARENA_HEIGHT - enemy.radius);
    const aimAngle = Math.atan2(py - launchY, px - launchX);
    const lanes = [-1, 0, 1].map((idx) => {
      const a = aimAngle + (idx * 20 * Math.PI) / 180;
      return {
        startX: launchX,
        startY: launchY,
        endX: launchX + Math.cos(a) * 320,
        endY: launchY + Math.sin(a) * 320,
        angle: a,
        width: 10,
      };
    });
    tg = {
      id,
      sourceEnemyUid: enemy.uid,
      actionType: 'basic_barrage',
      kind: 'barrage',
      x: launchX,
      y: launchY,
      plannedVelX: (launchX - enemy.x) / windup,
      plannedVelY: (launchY - enemy.y) / windup,
      angle: aimAngle,
      lanes,
      durationSec: windup,
      elapsedSec: 0,
      progress: 0,
      locksMovement: false,
    };
  } else if (skillEntry) {
    const sId = skillEntry.skillId;
    const K = skillEntry.isPhaseSkill ? 1 : enemy.affixScale || 1;
    if (sId === 'affix_dash') {
      const dashDist = 6.0 * enemy.radius * K;
      const endX = clamp(enemy.x + Math.cos(angle) * dashDist, enemy.radius, GAME_CONFIG.ARENA_WIDTH - enemy.radius);
      const endY = clamp(enemy.y + Math.sin(angle) * dashDist, enemy.radius, GAME_CONFIG.ARENA_HEIGHT - enemy.radius);
      tg = {
        id,
        sourceEnemyUid: enemy.uid,
        actionType: 'skill',
        skillId: sId,
        isPhaseSkill: skillEntry.isPhaseSkill,
        kind: 'charge',
        x: enemy.x,
        y: enemy.y,
        endX,
        endY,
        angle,
        width: enemy.radius * 2,
        hasCollisionDamage: true,
        durationSec: 0.7,
        elapsedSec: 0,
        progress: 0,
        locksMovement: true,
      };
    } else if (sId === 'affix_starfall') {
      tg = {
        id,
        sourceEnemyUid: enemy.uid,
        actionType: 'skill',
        skillId: sId,
        isPhaseSkill: skillEntry.isPhaseSkill,
        kind: 'circle',
        x: px,
        y: py,
        radius: 56,
        durationSec: 0.8,
        elapsedSec: 0,
        progress: 0,
        locksMovement: false,
      };
    } else if (sId === 'affix_quake') {
      tg = {
        id,
        sourceEnemyUid: enemy.uid,
        actionType: 'skill',
        skillId: sId,
        isPhaseSkill: skillEntry.isPhaseSkill,
        kind: 'circle',
        x: enemy.x,
        y: enemy.y,
        radius: 110,
        durationSec: 1.0,
        elapsedSec: 0,
        progress: 0,
        locksMovement: true,
      };
    } else if (sId === 'affix_star_cut') {
      tg = {
        id,
        sourceEnemyUid: enemy.uid,
        actionType: 'skill',
        skillId: sId,
        isPhaseSkill: skillEntry.isPhaseSkill,
        kind: 'line',
        x: enemy.x,
        y: enemy.y,
        endX: enemy.x + Math.cos(angle) * 360,
        endY: enemy.y + Math.sin(angle) * 360,
        angle,
        length: 360,
        width: 36,
        durationSec: 0.6,
        elapsedSec: 0,
        progress: 0,
        locksMovement: true,
      };
    }
  }

  if (tg) {
    enemy.activeTelegraphId = tg.id;
    combatState.telegraphs.push(tg);
  }
}

function stepEnemiesAndProjectiles(runState, combatState, dt, data) {
  const player = combatState.player;

  // 1. Update enemy movement, cooldowns & multi-skill rotation
  for (const enemy of combatState.enemies) {
    if (enemy.hp <= 0) continue;

    // Tick skill & basic cooldowns
    if (enemy.basicCooldownTimer > 0) enemy.basicCooldownTimer = Math.max(0, enemy.basicCooldownTimer - dt);
    if (enemy.globalActionGapTimer > 0) enemy.globalActionGapTimer = Math.max(0, enemy.globalActionGapTimer - dt);
    for (const sk of enemy.activeSkills) {
      if (sk.cooldownTimer > 0) sk.cooldownTimer = Math.max(0, sk.cooldownTimer - dt);
    }

    if (enemy.spawnGraceTimer > 0) {
      enemy.vx = 0;
      enemy.vy = 0;
      continue;
    }

    const isFrozen = getEnemyStatusStacks(enemy, 'freeze') > 0;
    if (isFrozen) {
      enemy.vx = 0;
      enemy.vy = 0;
      continue;
    }

    const chillStacks = getEnemyStatusStacks(enemy, 'chill');
    const effSpeed = enemy.moveSpeed * Math.max(0.25, 1 - 0.05 * chillStacks);
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.hypot(dx, dy) || 1;
    const toPlayerAngle = Math.atan2(dy, dx);

    const activeTg = enemy.activeTelegraphId
      ? combatState.telegraphs.find((t) => t.id === enemy.activeTelegraphId)
      : null;

    if (activeTg && activeTg.locksMovement) {
      enemy.vx = 0;
      enemy.vy = 0;
    } else if (activeTg && activeTg.kind === 'barrage') {
      enemy.vx = activeTg.plannedVelX || 0;
      enemy.vy = activeTg.plannedVelY || 0;
      enemy.x = clamp(enemy.x + enemy.vx * dt, enemy.radius, GAME_CONFIG.ARENA_WIDTH - enemy.radius);
      enemy.y = clamp(enemy.y + enemy.vy * dt, enemy.radius, GAME_CONFIG.ARENA_HEIGHT - enemy.radius);
    } else {
      // Base steering by rank & combatType (Doc 10 §1 & §2.3)
      let moveAngle = toPlayerAngle;
      let moveFactor = 1.0;

      if (enemy.rank === 'special') {
        // Special reward monsters flee from player and slide along walls!
        moveAngle = toPlayerAngle + Math.PI;
        if (enemy.x < 60 && Math.cos(moveAngle) < 0) moveAngle = enemy.y < 320 ? Math.PI / 2 : -Math.PI / 2;
        if (enemy.x > GAME_CONFIG.ARENA_WIDTH - 60 && Math.cos(moveAngle) > 0) moveAngle = enemy.y < 320 ? Math.PI / 2 : -Math.PI / 2;
        if (enemy.y < 60 && Math.sin(moveAngle) < 0) moveAngle = enemy.x < 480 ? 0 : Math.PI;
        if (enemy.y > GAME_CONFIG.ARENA_HEIGHT - 60 && Math.sin(moveAngle) > 0) moveAngle = enemy.x < 480 ? 0 : Math.PI;
      } else if (enemy.combatType === 'ranged') {
        if (dist > 280) {
          moveAngle = toPlayerAngle;
        } else if (dist < 150) {
          moveAngle = toPlayerAngle + Math.PI;
        } else {
          // Strafe orbit
          moveAngle = toPlayerAngle + (enemy.uidNum % 2 === 0 ? Math.PI / 2 : -Math.PI / 2);
          moveFactor = 0.75;
        }
      }

      enemy.vx = Math.cos(moveAngle) * effSpeed * moveFactor;
      enemy.vy = Math.sin(moveAngle) * effSpeed * moveFactor;
      enemy.facingAngle = toPlayerAngle;
      enemy.x = clamp(enemy.x + enemy.vx * dt, enemy.radius, GAME_CONFIG.ARENA_WIDTH - enemy.radius);
      enemy.y = clamp(enemy.y + enemy.vy * dt, enemy.radius, GAME_CONFIG.ARENA_HEIGHT - enemy.radius);
    }

    // Action selection when idle and global 0.5s gap finished (Doc 10 §3.1)
    if (!activeTg && enemy.globalActionGapTimer <= 0) {
      let chosenSkill = null;
      let chosenSkillIdx = -1;
      const nSkills = enemy.activeSkills.length;
      if (nSkills > 0) {
        for (let offset = 0; offset < nSkills; offset++) {
          const idx = (enemy.rotationCursor + offset) % nSkills;
          const sk = enemy.activeSkills[idx];
          if (sk.unlocked && sk.cooldownTimer <= 0 && canEnemyUseSkillNow(enemy, sk.skillId, dist)) {
            chosenSkill = sk;
            chosenSkillIdx = idx;
            break;
          }
        }
      }

      let basicReady = false;
      if (enemy.hasBasicAttack && enemy.basicCooldownTimer <= 0) {
        if (enemy.combatType === 'melee') {
          basicReady = dist <= 3 * enemy.radius + player.radius;
        } else {
          basicReady = dist <= 320 + player.radius;
        }
      }

      // Alternate between skill and basic attack when both are ready (first prefers skill! Doc 10 §3.1)
      let pickSkill = false;
      let pickBasic = false;
      if (chosenSkill && basicReady) {
        if (enemy.lastActionWasSkill) pickBasic = true;
        else pickSkill = true;
      } else if (chosenSkill) {
        pickSkill = true;
      } else if (basicReady) {
        pickBasic = true;
      }

      if (pickSkill && chosenSkill) {
        enemy.rotationCursor = (chosenSkillIdx + 1) % nSkills;
        enemy.lastActionWasSkill = true;
        startEnemyTelegraph(combatState, enemy, 'skill', chosenSkill);
      } else if (pickBasic) {
        enemy.lastActionWasSkill = false;
        startEnemyTelegraph(
          combatState,
          enemy,
          enemy.combatType === 'melee' ? 'basic_melee' : 'basic_barrage',
          null,
        );
      }
    }
  }

  // 2. Advance Telegraphs & Execute Due Enemy Actions (before contact collisions per Doc 10 §2.1!)
  const remainingTelegraphs = [];
  for (const tg of combatState.telegraphs) {
    const caster = combatState.enemies.find((e) => e.uid === tg.sourceEnemyUid && e.hp > 0);
    if (!caster) continue;

    tg.elapsedSec += dt;
    tg.progress = clamp(tg.elapsedSec / Math.max(0.05, tg.durationSec), 0, 1);

    if (tg.elapsedSec + 1e-9 < tg.durationSec) {
      remainingTelegraphs.push(tg);
      continue;
    }

    // Telegraph finished charging -> execute!
    caster.activeTelegraphId = null;
    caster.globalActionGapTimer = GAME_CONFIG.MONSTER_GLOBAL_SKILL_GAP_SEC;

    if (tg.actionType === 'basic_melee') {
      caster.basicCooldownTimer = caster.basicAttackCooldownSec;
      combatState.slashArcs.push({
        id: `sl_${combatState.nextFxSeq++}`,
        x: tg.x,
        y: tg.y,
        angle: tg.angle,
        arcDeg: tg.arcDeg,
        radius: tg.radius,
        ageSec: 0,
        durationSec: 0.25,
        isEnemy: true,
        track: 'physical',
      });
      if (checkCircleInClosedSector(player.x, player.y, player.radius, tg.x, tg.y, tg.radius, tg.angle, tg.arcDeg)) {
        applyDamageToPlayer(
          runState,
          combatState,
          caster.attack,
          'physical',
          `第 ${combatState.wave} 关 · ${caster.name} [近战挥砍]`,
          caster,
          data,
        );
      }
    } else if (tg.actionType === 'basic_barrage') {
      // Cancel barrage if pushed too far from forecast launch point (Doc 10 §2.3)
      if (Math.hypot(caster.x - tg.x, caster.y - tg.y) <= 64) {
        caster.basicCooldownTimer = caster.basicAttackCooldownSec;
        for (const lane of tg.lanes || []) {
          const bSpeed = 220;
          combatState.enemyProjectiles.push({
            uid: `ep_${combatState.nextEntityUidNum++}`,
            sourceEnemyUid: caster.uid,
            sourceEnemyName: caster.name,
            x: tg.x,
            y: tg.y,
            prevX: tg.x,
            prevY: tg.y,
            vx: Math.cos(lane.angle) * bSpeed,
            vy: Math.sin(lane.angle) * bSpeed,
            speed: bSpeed,
            radius: 5,
            damage: caster.attack * 0.5,
            damageTrack: 'magic',
            remainingRange: 320,
          });
        }
      }
    } else if (tg.actionType === 'skill') {
      const skObj = caster.activeSkills.find((s) => s.skillId === tg.skillId);
      const K = tg.isPhaseSkill ? 1 : caster.affixScale || 1;
      if (tg.skillId === 'affix_dash') {
        if (skObj) skObj.cooldownTimer = 5.0;
        const startX = caster.x;
        const startY = caster.y;
        caster.x = tg.endX;
        caster.y = tg.endY;
        // Swept path contact check (no extra skill damage, contact = caster.attack! Doc 10 §1 & §2.4)
        if (
          sweptSegmentCircleEntry(startX, startY, tg.endX, tg.endY, player.x, player.y, caster.radius + player.radius) !== null &&
          caster.contactCdTimer <= 0
        ) {
          caster.contactCdTimer = GAME_CONFIG.CONTACT_HIT_INTERVAL_SEC;
          applyDamageToPlayer(
            runState,
            combatState,
            caster.attack,
            'physical',
            `第 ${combatState.wave} 关 · ${caster.name} [冲锋撞击]`,
            caster,
            data,
          );
        }
      } else if (tg.skillId === 'affix_starfall') {
        if (skObj) skObj.cooldownTimer = 4.0;
        combatState.aoeRipples.push({
          id: `rip_${combatState.nextFxSeq++}`,
          x: tg.x,
          y: tg.y,
          radius: tg.radius,
          ageSec: 0,
          durationSec: 0.35,
          colorTag: 'danger',
          isEnemy: true,
        });
        if (Math.hypot(player.x - tg.x, player.y - tg.y) <= tg.radius + player.radius + 1e-9) {
          applyDamageToPlayer(
            runState,
            combatState,
            caster.attack * 1.0 * K,
            'magic',
            `第 ${combatState.wave} 关 · ${caster.name} [落星]`,
            caster,
            data,
          );
        }
      } else if (tg.skillId === 'affix_quake') {
        if (skObj) skObj.cooldownTimer = 6.0;
        combatState.aoeRipples.push({
          id: `rip_${combatState.nextFxSeq++}`,
          x: tg.x,
          y: tg.y,
          radius: tg.radius,
          ageSec: 0,
          durationSec: 0.4,
          colorTag: 'danger',
          isEnemy: true,
        });
        const hpRatioCoeff = caster.rank === 'boss' ? 0.025 : 0.50;
        if (Math.hypot(player.x - tg.x, player.y - tg.y) <= tg.radius + player.radius + 1e-9) {
          applyDamageToPlayer(
            runState,
            combatState,
            caster.maxHp * hpRatioCoeff * K,
            'physical',
            `第 ${combatState.wave} 关 · ${caster.name} [震地]`,
            caster,
            data,
          );
        }
      } else if (tg.skillId === 'affix_star_cut') {
        if (skObj) skObj.cooldownTimer = 3.0;
        if (checkCircleInLineBand(player.x, player.y, player.radius, tg.x, tg.y, tg.endX, tg.endY, (tg.width || 36) / 2)) {
          applyDamageToPlayer(
            runState,
            combatState,
            caster.attack * 0.80 * K,
            'magic',
            `第 ${combatState.wave} 关 · ${caster.name} [星轨切割]`,
            caster,
            data,
          );
        }
      }
    }
  }
  combatState.telegraphs = remainingTelegraphs;

  // 3. Advance Enemy Projectiles: Check `orbit_shield` intercept FIRST, then player body! (Doc 15 §3.3 & §4.2)
  const survivingEnemyProjs = [];
  let shieldRemoved = false;

  for (const ep of combatState.enemyProjectiles) {
    ep.prevX = ep.x;
    ep.prevY = ep.y;
    const stepLen = Math.min(ep.speed * dt, ep.remainingRange);
    const lenV = Math.hypot(ep.vx, ep.vy) || 1;
    const endX = ep.x + (ep.vx / lenV) * stepLen;
    const endY = ep.y + (ep.vy / lenV) * stepLen;

    // A. Check active `orbit_shield` constructs along swept segment
    let closestShield = null;
    let closestT = Infinity;
    for (const s of combatState.summons) {
      if (s.mode !== SUMMON_MODES.ORBIT_SHIELD) continue;
      if (typeof s.remainingAbsorbDamage === 'number' && s.remainingAbsorbDamage <= 0) continue;
      if (typeof s.remainingBlocks === 'number' && s.remainingBlocks <= 0) continue;
      const tHit = sweptSegmentCircleEntry(ep.x, ep.y, endX, endY, s.x, s.y, (s.interceptRadiusPx || 16) + ep.radius);
      if (tHit !== null) {
        if (tHit < closestT - 1e-9 || (Math.abs(tHit - closestT) <= 1e-9 && (!closestShield || s.spawnSeq < closestShield.spawnSeq))) {
          closestT = tHit;
          closestShield = s;
        }
      }
    }

    if (closestShield) {
      // Intercepted! 100% full block protection even on final durability point (zero bleed-through to player! Doc 15 §3.3)
      const caster = combatState.enemies.find((e) => e.uid === ep.sourceEnemyUid);
      const weakStacks = caster ? Math.min(8, getEnemyStatusStacks(caster, 'weak')) : 0;
      const weakAdjustedDmg = ep.damage * Math.max(0.52, 1 - 0.06 * weakStacks);

      closestShield.hitFlashTimer = 0.16;
      emitParticles(combatState, closestShield.x, closestShield.y, 'shield', 4);
      emitSound(combatState, 'orbit_shield_block');

      let broken = false;
      if (typeof closestShield.remainingAbsorbDamage === 'number') {
        closestShield.remainingAbsorbDamage -= weakAdjustedDmg;
        if (closestShield.remainingAbsorbDamage <= 0) broken = true;
      }
      if (typeof closestShield.remainingBlocks === 'number') {
        closestShield.remainingBlocks -= 1;
        if (closestShield.remainingBlocks <= 0) broken = true;
      }
      if (broken) {
        const idx = combatState.summons.indexOf(closestShield);
        if (idx >= 0) combatState.summons.splice(idx, 1);
        shieldRemoved = true;
      }
      continue; // Enemy projectile destroyed!
    }

    // B. Not intercepted -> test against player collision circle
    const tPlayer = sweptSegmentCircleEntry(ep.x, ep.y, endX, endY, player.x, player.y, player.radius + ep.radius);
    if (tPlayer !== null) {
      const caster = combatState.enemies.find((e) => e.uid === ep.sourceEnemyUid) || null;
      applyDamageToPlayer(
        runState,
        combatState,
        ep.damage,
        ep.damageTrack || 'magic',
        `第 ${combatState.wave} 关 · ${ep.sourceEnemyName || '远程敌人'} [秘法弹幕]`,
        caster,
        data,
      );
      continue;
    }

    ep.x = endX;
    ep.y = endY;
    ep.remainingRange -= stepLen;
    if (
      ep.remainingRange > 1e-6 &&
      ep.x >= 0 &&
      ep.y >= 0 &&
      ep.x <= GAME_CONFIG.ARENA_WIDTH &&
      ep.y <= GAME_CONFIG.ARENA_HEIGHT
    ) {
      survivingEnemyProjs.push(ep);
    }
  }

  combatState.enemyProjectiles = survivingEnemyProjs;
  if (shieldRemoved) {
    rebalanceOrbitAndFollowAngles(combatState.summons, player.x, player.y, false);
    combatState.statsDirty = true;
  }

  // 4. Melee Body Contact Collisions (0.5s per-enemy cooldown, skipped during Boss 0.8s spawn grace! Doc 10 §2.1 & Doc 14 §3.1)
  for (const enemy of combatState.enemies) {
    if (enemy.hp <= 0 || enemy.spawnGraceTimer > 0 || enemy.contactCdTimer > 0) continue;
    const d = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    if (d <= enemy.radius + player.radius + 1e-9) {
      enemy.contactCdTimer = GAME_CONFIG.CONTACT_HIT_INTERVAL_SEC;
      applyDamageToPlayer(
        runState,
        combatState,
        enemy.attack,
        'physical',
        `第 ${combatState.wave} 关 · ${enemy.name} [接触碰撞]`,
        enemy,
        data,
      );
    }
  }
}

// ==================== Smooth Auto-Move AI (Doc 04 §7.1.3 & Doc 18 §2.1) ====================

function computeAutoMoveVector(combatState) {
  const player = combatState.player;
  const px = player.x;
  const py = player.y;
  let vx = 0;
  let vy = 0;

  // 1. High-priority evasion from active enemy telegraphs
  for (const tg of combatState.telegraphs) {
    if (tg.kind === 'circle') {
      const dx = px - tg.x;
      const dy = py - tg.y;
      const d = Math.hypot(dx, dy) || 1;
      const safeDist = tg.radius + player.radius + 26;
      if (d < safeDist) {
        const urgency = (1 + tg.progress) * 3.6;
        vx += (dx / d) * urgency;
        vy += (dy / d) * urgency;
      }
    } else if (tg.kind === 'sector') {
      const dx = px - tg.x;
      const dy = py - tg.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < tg.radius + player.radius + 24) {
        // Dodge laterally out of sector cone
        const ang = Math.atan2(dy, dx);
        const rel = normalizeAngleSigned(ang - tg.angle);
        const sideAngle = tg.angle + (rel >= 0 ? Math.PI / 2 : -Math.PI / 2);
        vx += Math.cos(sideAngle) * 3.4 + (dx / d) * 1.4;
        vy += Math.sin(sideAngle) * 3.4 + (dy / d) * 1.4;
      }
    } else if (tg.kind === 'line' || tg.kind === 'charge') {
      const dist = pointToSegmentDistance(px, py, tg.x, tg.y, tg.endX, tg.endY);
      const halfW = (tg.width || 36) / 2 + player.radius + 24;
      if (dist < halfW) {
        const segAngle = tg.angle || Math.atan2(tg.endY - tg.y, tg.endX - tg.x);
        const rel = (px - tg.x) * -Math.sin(segAngle) + (py - tg.y) * Math.cos(segAngle);
        const perpAngle = segAngle + (rel >= 0 ? Math.PI / 2 : -Math.PI / 2);
        vx += Math.cos(perpAngle) * 3.5;
        vy += Math.sin(perpAngle) * 3.5;
      }
    }
  }

  // 2. Dodge incoming enemy projectiles perpendicularly
  for (const ep of combatState.enemyProjectiles) {
    const dx = px - ep.x;
    const dy = py - ep.y;
    const d = Math.hypot(dx, dy);
    if (d < 130 && d > 1e-4) {
      const dot = dx * ep.vx + dy * ep.vy;
      if (dot > 0) {
        const pLen = Math.hypot(ep.vx, ep.vy) || 1;
        let perpX = -ep.vy / pLen;
        let perpY = ep.vx / pLen;
        if (perpX * dx + perpY * dy < 0) {
          perpX = -perpX;
          perpY = -perpY;
        }
        const weight = ((130 - d) / 130) * 2.4;
        vx += perpX * weight;
        vy += perpY * weight;
      }
    }
  }

  // 3. Soft repulsion from nearby enemies (stronger inside close danger radius)
  let nearestEnemy = null;
  let nearestDist = Infinity;
  for (const e of combatState.enemies) {
    if (e.hp <= 0) continue;
    const dx = px - e.x;
    const dy = py - e.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < nearestDist) {
      nearestDist = d;
      nearestEnemy = e;
    }
    const personalSpace = e.radius + player.radius + (e.rank === 'boss' ? 88 : 58);
    if (d < personalSpace && e.rank !== 'special') {
      const push = ((personalSpace - d) / personalSpace) * 2.2;
      vx += (dx / d) * push;
      vy += (dy / d) * push;
    }
  }

  // 4. Attraction to nearby ground chests & coins
  for (const item of combatState.loot) {
    const dx = item.x - px;
    const dy = item.y - py;
    const d = Math.hypot(dx, dy) || 1;
    const maxPull = item.kind === 'chest' ? 420 : 230;
    if (d < maxPull) {
      const pull = (item.kind === 'chest' ? 1.3 : 0.55) * (1 - d / maxPull);
      vx += (dx / d) * pull;
      vy += (dy / d) * pull;
    }
  }

  // 5. Walk toward open/ready central portal (WITHOUT ever auto-pressing F!)
  if (
    combatState.portal.state === PORTAL_STATES.PORTAL_OPEN ||
    combatState.portal.state === PORTAL_STATES.SUMMON_READY
  ) {
    const dx = GAME_CONFIG.PORTAL_X - px;
    const dy = GAME_CONFIG.PORTAL_Y - py;
    const d = Math.hypot(dx, dy);
    if (d > 28) {
      vx += (dx / d) * 0.95;
      vy += (dy / d) * 0.95;
    }
  } else if (nearestEnemy) {
    // Maintain engagement range based on shortest deployed weapon range
    let prefRange = 175;
    const wEntries = Object.values(combatState.cachedWeaponStatsMap || {});
    if (wEntries.length > 0) {
      prefRange = Math.min(...wEntries.map((w) => w.effectiveRangePx * 0.78));
    }
    if (nearestEnemy.rank === 'special' || nearestDist > prefRange) {
      const dx = nearestEnemy.x - px;
      const dy = nearestEnemy.y - py;
      const d = Math.hypot(dx, dy) || 1;
      vx += (dx / d) * (nearestEnemy.rank === 'special' ? 1.35 : 0.75);
      vy += (dy / d) * (nearestEnemy.rank === 'special' ? 1.35 : 0.75);
    }
  }

  // 6. Soft wall boundary avoidance
  const margin = 58;
  if (px < margin) vx += ((margin - px) / margin) * 1.6;
  if (px > GAME_CONFIG.ARENA_WIDTH - margin) vx -= ((px - (GAME_CONFIG.ARENA_WIDTH - margin)) / margin) * 1.6;
  if (py < margin) vy += ((margin - py) / margin) * 1.6;
  if (py > GAME_CONFIG.ARENA_HEIGHT - margin) vy -= ((py - (GAME_CONFIG.ARENA_HEIGHT - margin)) / margin) * 1.6;

  const mag = Math.hypot(vx, vy);
  if (mag < 0.08) return { moveX: 0, moveY: 0 };
  return { moveX: vx / mag, moveY: vy / mag };
}

// ==================== Single 60Hz Deterministic Tick ====================

function stepSingleFixedTick(runState, combatState, dt, input = {}, data = null) {
  if (combatState.paused || combatState.ended) return combatState;

  // Step 0: Sample fresh edge-triggered portal interaction (held key from outside NEVER auto-triggers!)
  const rawDown = Boolean(input?.interactPressed);
  const freshInteract = Boolean(input?.interactClicked) || (rawDown && !combatState.prevInteractDown);
  combatState.prevInteractDown = rawDown;

  let freshInteractForExit = freshInteract;
  const preDistToPortal = Math.hypot(
    combatState.player.x - GAME_CONFIG.PORTAL_X,
    combatState.player.y - GAME_CONFIG.PORTAL_Y,
  );

  // If Boss wave `summon_ready` and player presses F inside 64px: consume input to summon Boss (NOT portal exit!)
  if (
    combatState.portal.state === PORTAL_STATES.SUMMON_READY &&
    preDistToPortal <= GAME_CONFIG.PORTAL_INTERACT_RADIUS &&
    freshInteract
  ) {
    freshInteractForExit = false;
    summonWaveBoss(runState, combatState, data);
  }

  // Step 1: Advance combat clock `t`, player movement, and sync orbit/follow construct positions
  combatState.waveTicks += 1;
  combatState.elapsedCombatTicks += 1;
  runState.runHeader.elapsedCombatTicks = combatState.elapsedCombatTicks;
  combatState.elapsedCombatSec = combatState.elapsedCombatTicks / GAME_CONFIG.LOGIC_HZ;
  combatState.waveStats.elapsedWaveSec += dt;

  combatState.currentDifficultyD = computeCurrentDifficultyD(combatState.difficultyId, combatState.elapsedCombatSec);
  combatState.affixScaleK = computeAffixScaleK(combatState.currentDifficultyD);
  combatState.eliteChance = computeEliteChance(combatState.difficultyId, combatState.elapsedCombatSec).eliteChance;

  // Recompute stats if dirty or dampener enemies are present
  const hasDampenerOnField = combatState.enemies.some((e) => e.hp > 0 && e.affixIds?.includes('affix_dampener'));
  if (combatState.statsDirty || hasDampenerOnField) {
    recomputeLiveCombatStats(runState, combatState, data);
  }

  const stats = combatState.cachedStats;
  const player = combatState.player;
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  if (player.dodgeFlashTimer > 0) player.dodgeFlashTimer = Math.max(0, player.dodgeFlashTimer - dt);
  if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
  if (combatState.castPitchChain.resetTimer > 0) {
    combatState.castPitchChain.resetTimer = Math.max(0, combatState.castPitchChain.resetTimer - dt);
    if (combatState.castPitchChain.resetTimer === 0) combatState.castPitchChain.count = 0;
  }

  let mx = Number(input?.moveX) || 0;
  let my = Number(input?.moveY) || 0;
  const manualMag = Math.hypot(mx, my);
  if (manualMag > 0.05) {
    mx /= manualMag;
    my /= manualMag;
    player.vx = mx * stats.moveSpeed;
    player.vy = my * stats.moveSpeed;
  } else if (combatState.autoMove) {
    const aiVec = computeAutoMoveVector(combatState);
    // Smooth velocity interpolation for jitter-free tabletop motion
    const targetVx = aiVec.moveX * stats.moveSpeed;
    const targetVy = aiVec.moveY * stats.moveSpeed;
    const blend = clamp(dt * 11, 0, 1);
    player.vx = player.vx + (targetVx - player.vx) * blend;
    player.vy = player.vy + (targetVy - player.vy) * blend;
  } else {
    player.vx = 0;
    player.vy = 0;
  }

  if (Math.hypot(player.vx, player.vy) > 4) {
    player.facingAngle = Math.atan2(player.vy, player.vx);
  }
  player.x = clamp(player.x + player.vx * dt, player.radius, GAME_CONFIG.ARENA_WIDTH - player.radius);
  player.y = clamp(player.y + player.vy * dt, player.radius, GAME_CONFIG.ARENA_HEIGHT - player.radius);

  // Zero-lag orbit center & angle update right after player movement (Doc 15 §3.3 & §4.2 Step 1)
  syncOrbitAndFollowPositions(combatState, dt);

  // Step 2: HP regen, periodic gem synergies, synchronous auto-charge, recharging queue & timed buffs
  if (stats.hpRegen !== 0) {
    if (stats.hpRegen > 0) {
      healPlayer(combatState, stats.hpRegen * dt, false);
    } else {
      // Negative hpRegen is strictly non-lethal >= 1 HP (Doc 05 §2.1)
      player.currentHp = Math.max(1, player.currentHp + stats.hpRegen * dt);
    }
  }

  // Gem periodic synergies (G08, G15, G20 — dual-axis cooldown!)
  if (combatState.gemPeriodicTimers.G18_cd > 0) {
    combatState.gemPeriodicTimers.G18_cd = Math.max(0, combatState.gemPeriodicTimers.G18_cd - dt);
  }
  const activeGems = combatState.cachedGemSynergies.activeIds;
  if (activeGems.includes('G08')) {
    const cd = computeCooldown(10, stats.cdFlatReduce, stats.cdHastePct, 1);
    combatState.gemPeriodicTimers.G08 += dt;
    if (combatState.gemPeriodicTimers.G08 >= cd.tFinal) {
      combatState.gemPeriodicTimers.G08 -= cd.tFinal;
      const healAmt = Math.min(12, Math.max(1, combatState.cachedSkillBonds.nonDerivedOwnedCount));
      healPlayer(combatState, healAmt, true);
    }
  }
  if (activeGems.includes('G15')) {
    const cd = computeCooldown(8, stats.cdFlatReduce, stats.cdHastePct, 1);
    combatState.gemPeriodicTimers.G15 += dt;
    if (combatState.gemPeriodicTimers.G15 >= cd.tFinal) {
      combatState.gemPeriodicTimers.G15 -= cd.tFinal;
      const chargingList = runState.skillQueueState.activeSlotStack.filter((s) => s.state === 'charging');
      if (chargingList.length > 0) {
        const pickedSlot = runState.rng.combat.pickOne(chargingList);
        if (pickedSlot) {
          chargeSlots(
            runState.skillQueueState,
            'direct',
            9999,
            {
              globalStats: stats,
              slotStatsMap: combatState.cachedSlotStatsMap,
              slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
              targetSlotIds: [pickedSlot.slotId],
            },
            data,
          );
        }
      }
    }
  }
  if (activeGems.includes('G20')) {
    const cd = computeCooldown(10, stats.cdFlatReduce, stats.cdHastePct, 1);
    combatState.gemPeriodicTimers.G20 += dt;
    if (combatState.gemPeriodicTimers.G20 >= cd.tFinal) {
      combatState.gemPeriodicTimers.G20 -= cd.tFinal;
      applyGrowStat(runState, combatState, 'gemSynergy:G20::attackPower', 'attackPower', 1, 20);
    }
  }

  // Synchronous auto-charge across all slots (includes 1/s trickle fallback when double-disabled!)
  let maxDampener = 0;
  for (const e of combatState.enemies) {
    if (e.hp > 0 && e.affixIds?.includes('affix_dampener')) {
      if (Math.hypot(e.x - player.x, e.y - player.y) <= 4 * e.radius + player.radius) {
        maxDampener = Math.max(maxDampener, 0.01 * e.attack * (e.affixScale || 1));
      }
    }
  }
  const autoRes = chargeSlots(
    runState.skillQueueState,
    'auto',
    dt,
    {
      globalStats: stats,
      slotStatsMap: combatState.cachedSlotStatsMap,
      slotExpansionPenalties: combatState.cachedSlotExpansionPenalties,
      dampenerSuppression: maxDampener,
    },
    data,
  );
  combatState.waveStats.autoChargeGenerated += autoRes.totalEnergyAdded;

  // Step recharging cooldown zone
  stepRechargingQueue(runState.skillQueueState, dt, data);

  // Tick timed buffs & passive trigger internal cooldowns
  const buffs = runState.combatCarryoverState?.activeTimedBuffs || [];
  if (buffs.length > 0) {
    const keptBuffs = [];
    for (const b of buffs) {
      b.remainingSec -= dt;
      if (b.remainingSec > 1e-9) {
        keptBuffs.push(b);
      } else {
        combatState.statsDirty = true;
      }
    }
    runState.combatCarryoverState.activeTimedBuffs = keptBuffs;
  }
  for (const ps of runState.combatCarryoverState?.passiveStates || []) {
    for (const tState of Object.values(ps.triggers || {})) {
      if (tState.cooldownRemainingSec > 0) {
        tState.cooldownRemainingSec = Math.max(0, tState.cooldownRemainingSec - dt);
      }
    }
  }

  // Step 3: Player Weapons, Projectiles, Synchronous Attack Charge & Bottom-First Ignition
  stepPlayerWeaponsAndProjectiles(runState, combatState, dt, data);

  // Step 4: Friendly Summons (`roaming`, `follow_ranged`, `orbit_collision`), Enemy DoTs, Respawns & Loot Pickup
  stepFriendlySummons(runState, combatState, dt, data);
  stepEnemyDoTsAndTimers(runState, combatState, dt, data);

  // Independent 0.5s Respawns per dead counted slot
  if (combatState.respawnTimers.length > 0) {
    const remainingTimers = [];
    for (let tRem of combatState.respawnTimers) {
      tRem -= dt;
      if (tRem <= 1e-9) {
        const aliveCounted = combatState.enemies.filter((e) => e.hp > 0 && e.occupiesCapSlot).length;
        if (aliveCounted < combatState.maxOnField) {
          spawnRegularMonster(runState, combatState, data);
        }
      } else {
        remainingTimers.push(tRem);
      }
    }
    combatState.respawnTimers = remainingTimers;
  }

  // Magnetic ground loot pickup (`pickupRadius`)
  const pickupRad = stats.pickupRadius || 75;
  const remainingLoot = [];
  for (const item of combatState.loot) {
    item.spawnAgeSec += dt;
    const d = Math.hypot(item.x - player.x, item.y - player.y);
    if (d <= pickupRad + (item.radius || 10)) {
      if (item.kind === 'gold') {
        runState.economyState.currentGold += item.amount;
        combatState.goldEarnedThisWave += item.amount;
        combatState.statsDirty = true;
        emitFloatingText(combatState, player.x, player.y - 22, `+${item.amount}金`, 'gold');
        emitSound(combatState, 'pickup_gold');
        updatePeakTelemetry(runState, combatState);
        if (runState.economyState.currentGold >= 300) {
          combatState.instantAchievementsUnlocked.push('hero_unlock_mammon_gold_300');
        }
      } else if (item.kind === 'chest') {
        combatState.chestsCollectedThisWave.push(item);
        combatState.chestCountThisWave = combatState.chestsCollectedThisWave.length;
        emitFloatingText(combatState, player.x, player.y - 26, '📦 战利品宝箱 +1', 'info');
        emitSound(combatState, 'pickup_chest');
      } else if (item.kind === 'heal') {
        healPlayer(combatState, item.amount || 15, true);
      }
    } else {
      remainingLoot.push(item);
    }
  }
  combatState.loot = remainingLoot;

  // Step 5: Enemy AI, Telegraphs, Enemy Projectiles (`orbit_shield` intercept FIRST!) & Contact Collisions
  stepEnemiesAndProjectiles(runState, combatState, dt, data);

  // Step 6: Construct lifetime decay & `impendingExpiry` metadata + cosmetic FX aging
  let constructExpiredByTime = false;
  const aliveConstructs = [];
  for (const s of combatState.summons) {
    if (typeof s.remainingSec === 'number') {
      s.remainingSec -= dt;
      if (s.remainingSec <= 1e-9) {
        constructExpiredByTime = true;
        continue;
      }
    }
    computeSummonExpiryMeta(s);
    aliveConstructs.push(s);
  }
  if (constructExpiredByTime) {
    combatState.summons = aliveConstructs;
    rebalanceOrbitAndFollowAngles(combatState.summons, player.x, player.y, false);
    combatState.statsDirty = true;
  }

  ageCosmeticEffects(combatState, dt);

  // Refresh portal prompt & range state
  const postDistToPortal = Math.hypot(player.x - GAME_CONFIG.PORTAL_X, player.y - GAME_CONFIG.PORTAL_Y);
  const inPortalRange = postDistToPortal <= GAME_CONFIG.PORTAL_INTERACT_RADIUS + 1e-9;
  combatState.portal.inRange = inPortalRange;
  if (combatState.portal.state === PORTAL_STATES.SUMMON_READY && inPortalRange) {
    combatState.portal.canInteract = true;
    combatState.portal.promptText = '[F] 召唤首领';
  } else if (combatState.portal.state === PORTAL_STATES.PORTAL_OPEN && inPortalRange) {
    combatState.portal.canInteract = true;
    combatState.portal.promptText = '[F] 进入传送门';
  } else {
    combatState.portal.canInteract = false;
    combatState.portal.promptText = null;
  }

  // ==================== Step 7: CRITICAL Same-Tick Portal-vs-Lethal Arbitration (Doc 14 §3.2 & Doc 16 §3.3) ====================
  const validPortalExit =
    combatState.portal.state === PORTAL_STATES.PORTAL_OPEN &&
    inPortalRange &&
    freshInteractForExit;

  if (validPortalExit) {
    // ABSOLUTE PRIORITY OVER LETHAL DAMAGE!
    // Cancel pending lethal, lock HP = max(1, currentHp), DO NOT consume S05 `revivesLeft`!
    player.currentHp = Math.max(1, Math.round(player.currentHp));
    player.invulnTimer = 999; // Departure invulnerability
    if (player.currentHp === 1) {
      combatState.enteredPortalAt1Hp = true;
      runState.runTelemetry.peaks.enteredPortalAt1Hp = true;
      combatState.instantAchievementsUnlocked.push('ach_clutch_portal');
      emitFloatingText(combatState, player.x, player.y - 28, '极限逃脱 · 锁血 1 HP!', 'crit');
    }
    combatState.exitTriggered = true;
    combatState.ended = true;
    emitSound(combatState, 'portal_enter');
    return combatState;
  }

  // Not valid portal exit -> check lethal HP <= 0
  if (player.currentHp <= 0) {
    if ((runState.characterState.revivesLeft || 0) > 0) {
      // S05 余烬不灭 (Astral Revive): 35% maxHp, 1.5s invuln, 140px non-boss knockback! (Doc 16 §3.2–3.3)
      runState.characterState.revivesLeft -= 1;
      player.revivesLeft = runState.characterState.revivesLeft;
      player.currentHp = Math.min(player.maxHp, Math.max(1, Math.round(0.35 * player.maxHp)));
      player.invulnTimer = Math.max(stats.invulnDuration || 0.35, 1.5);

      for (const e of combatState.enemies) {
        if (e.hp <= 0 || e.rank === 'boss') continue;
        const d = Math.hypot(e.x - player.x, e.y - player.y);
        if (d <= 140 + e.radius) {
          applyKnockbackToEnemy(e, e.x - player.x || 1, e.y - player.y, 120, stats);
        }
      }
      combatState.aoeRipples.push({
        id: `rip_${combatState.nextFxSeq++}`,
        x: player.x,
        y: player.y,
        radius: 140,
        ageSec: 0,
        durationSec: 0.55,
        colorTag: 'astral',
        isEnemy: false,
      });
      emitFloatingText(combatState, player.x, player.y - 26, '余烬不灭 · 苏生!', 'heal');
      emitSound(combatState, 'player_revive');
    } else {
      player.currentHp = 0;
      combatState.defeatTriggered = true;
      combatState.ended = true;
      emitSound(combatState, 'defeat');
    }
  }

  return combatState;
}

function ageCosmeticEffects(combatState, dt) {
  if (combatState.screenShake.remainingSec > 0) {
    combatState.screenShake.remainingSec = Math.max(0, combatState.screenShake.remainingSec - dt);
    if (combatState.screenShake.remainingSec === 0) combatState.screenShake.intensity = 0;
  }

  combatState.slashArcs = combatState.slashArcs.filter((a) => {
    a.ageSec += dt;
    return a.ageSec < a.durationSec;
  });
  combatState.aoeRipples = combatState.aoeRipples.filter((r) => {
    r.ageSec += dt;
    return r.ageSec < r.durationSec;
  });
  combatState.floatingTexts = combatState.floatingTexts.filter((ft) => {
    ft.ageSec += dt;
    ft.x += ft.vx * dt;
    ft.y += ft.vy * dt;
    return ft.ageSec < ft.durationSec;
  });
  combatState.particles = combatState.particles.filter((p) => {
    p.ageSec += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    return p.ageSec < p.durationSec;
  });
}

/**
 * Steps combat simulation deterministically at 60Hz (`FIXED_DT = 1/60`), scaling by `combatState.speed` (`1 | 1.5 | 2`).
 */
export function stepCombatFrame(runState, combatState, dtSec = GAME_CONFIG.FIXED_DT, input = {}, data = null) {
  if (!combatState || combatState.paused || combatState.ended) {
    return combatState;
  }

  const clampedDt = clamp(Number(dtSec) || GAME_CONFIG.FIXED_DT, 0, GAME_CONFIG.MAX_FRAME_DT);
  const speed = Number(combatState.speed) > 0 ? Number(combatState.speed) : 1;
  combatState.tickAccumulator = (combatState.tickAccumulator || 0) + clampedDt * speed;

  // Ensure exact 1/60 step when caller passes 1/60 at 1x speed (avoiding 1/60 float representation underflow)
  let stepsExecuted = 0;
  let firstSubStep = true;

  while (combatState.tickAccumulator + 1e-7 >= GAME_CONFIG.FIXED_DT && !combatState.ended && stepsExecuted < 12) {
    combatState.tickAccumulator = Math.max(0, combatState.tickAccumulator - GAME_CONFIG.FIXED_DT);
    const subInput = firstSubStep
      ? input
      : { ...input, interactClicked: false };
    firstSubStep = false;
    stepsExecuted += 1;
    stepSingleFixedTick(runState, combatState, GAME_CONFIG.FIXED_DT, subInput, data);
  }

  return combatState;
}

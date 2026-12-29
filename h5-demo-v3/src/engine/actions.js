// Shared combat primitives used by deck.js, triggers.js, combat.js, interwave.js.
// All functions take the world context `W` = { data, state, rng, rt, fire, emitFlight, pushVfx, toast }.

import {
  computeDefenseMult,
  computeXpToNextLevel,
  KILL_GROWTH_WEIGHTS,
  PORTAL_STATES,
  resolveCardSpec,
} from '../core/contracts.js';
import { computeStats } from './stats.js';

export const STATUS_DEFS = Object.freeze({
  bleed: { durationSec: 4, maxStacks: 30, dotStat: 'attackPower', dotCoeff: 0.10, track: 'physical' },
  burn: { durationSec: 4, maxStacks: 30, dotStat: 'spellPower', dotCoeff: 0.10, track: 'magic' },
  poison: { durationSec: 6, maxStacks: 40, dotStat: 'spellPower', dotCoeff: 0.07, track: 'true' },
  chill: { durationSec: 3, maxStacks: 6 },
  shock: { durationSec: 4, maxStacks: 5 },
  weak: { durationSec: 4, maxStacks: 1 },
  vulnerable: { durationSec: 4, maxStacks: 1 },
  freeze: { durationSec: 1.2, maxStacks: 1 },
});

export function nextId(W, prefix = 'e') {
  W.rt.idSeq = (W.rt.idSeq || 0) + 1;
  return `${prefix}${W.rt.idSeq}`;
}

export function dist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function getStat(W, key) {
  const s = W.state.run && W.state.run.stats;
  if (!s) return 0;
  if (key === 'currentShield') return W.state.run.shield || 0;
  if (key === 'currentHp') return W.state.run.hp || 0;
  return Number(s[key]) || 0;
}

export function livingEnemies(W) {
  const c = W.state.combat;
  return c ? c.enemies.filter((e) => !e.dead && e.hp > 0) : [];
}

export function findNearestEnemy(W, x, y, maxRange = Infinity, excludeIds = null) {
  let best = null;
  let bestD = maxRange * maxRange;
  for (const e of W.state.combat.enemies) {
    if (e.dead || e.hp <= 0) continue;
    if (excludeIds && excludeIds.has(e.id)) continue;
    const d = dist2(x, y, e.x, e.y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

export function enemiesInRadius(W, x, y, r) {
  const out = [];
  for (const e of W.state.combat.enemies) {
    if (e.dead || e.hp <= 0) continue;
    const rr = r + (e.r || 0);
    if (dist2(x, y, e.x, e.y) <= rr * rr) out.push(e);
  }
  return out;
}

// --------------------------------------------------------------------------------------------
// Stats refresh
// --------------------------------------------------------------------------------------------
export function refreshStats(W) {
  const run = W.state.run;
  if (!run) return;
  const combat = W.state.combat;
  const powers = combat && combat.active && combat.deckState ? combat.deckState.activePowers : [];
  const buffs = combat && combat.active ? (W.rt.buffs || []) : [];
  const counters = combat && combat.active && combat.deckState ? combat.deckState.counters : null;
  const prevMax = run.maxHp || 0;
  const res = computeStats({ data: W.data, run, powers, buffs, counters });
  run.stats = res.stats;
  run.statsBreakdown = res.statsBreakdown;
  W.rt.triggers = res.triggers;
  W.rt.rules = res.rules;
  const newMax = res.stats.maxHp;
  if (prevMax > 0 && newMax > prevMax) run.hp += newMax - prevMax; // gaining max HP heals by the delta
  run.maxHp = newMax;
  if (run.hp > newMax) run.hp = newMax;
  if (run.hp == null || Number.isNaN(run.hp)) run.hp = newMax;
  W.rt.statsDirty = false;
  if (combat && combat.player) {
    combat.player.maxHp = run.maxHp;
    combat.player.hp = run.hp;
    combat.player.shield = run.shield;
  }
}

// --------------------------------------------------------------------------------------------
// Player-side resource helpers
// --------------------------------------------------------------------------------------------
export function shieldCap(W) {
  return Math.round(W.state.run.maxHp * (getStat(W, 'shieldCapMult') || 2));
}

export function addShield(W, amount, { raw = false, source = '' } = {}) {
  const run = W.state.run;
  if (!run || !(amount > 0)) return 0;
  const gain = raw ? amount : amount * (1 + getStat(W, 'shieldGainPct'));
  const before = run.shield || 0;
  run.shield = Math.min(shieldCap(W), before + gain);
  const added = run.shield - before;
  if (added > 0 && W.state.combat && W.state.combat.player) {
    W.state.combat.player.shield = run.shield;
    W.pushVfx({ kind: 'shield_gain', x: W.state.combat.player.x, y: W.state.combat.player.y, amount: Math.round(added), source });
  }
  return added;
}

export function healPlayer(W, amount, source = '') {
  const run = W.state.run;
  if (!run || !(amount > 0)) return 0;
  const before = run.hp;
  run.hp = Math.min(run.maxHp, run.hp + amount);
  const healed = run.hp - before;
  if (healed > 0.5 && W.state.combat && W.state.combat.player) {
    W.state.combat.player.hp = run.hp;
    W.pushVfx({ kind: 'heal', x: W.state.combat.player.x, y: W.state.combat.player.y, amount: Math.round(healed), source });
  }
  return healed;
}

export function grantGold(W, amount, { applyBonus = true } = {}) {
  const run = W.state.run;
  if (!run || !(amount > 0)) return 0;
  const g = applyBonus ? amount * (1 + getStat(W, 'goldGainPct')) : amount;
  run.goldFrac = (run.goldFrac || 0) + g;
  const whole = Math.floor(run.goldFrac);
  run.goldFrac -= whole;
  run.gold += whole;
  run.report.goldEarned += whole;
  return whole;
}

/** Adds XP and processes level-ups. Returns number of levels gained. */
export function grantXp(W, amount, { applyBonus = true, quiet = false } = {}) {
  const run = W.state.run;
  if (!run || !(amount > 0)) return 0;
  const xp = applyBonus ? amount * (1 + getStat(W, 'xpGainPct')) : amount;
  run.xp += xp;
  let gained = 0;
  let guard = 0;
  while (run.xp >= run.xpToNext && guard < 200) {
    guard += 1;
    run.xp -= run.xpToNext;
    run.level += 1;
    run.xpToNext = computeXpToNextLevel(run.level);
    gained += 1;
    // +10 maxHp via computeLevelBonuses; refreshStats heals by the max delta (+10 current HP)
    refreshStats(W);
    if (!quiet) {
      const p = W.state.combat && W.state.combat.player;
      W.pushVfx({ kind: 'level_up', x: p ? p.x : 0, y: p ? p.y : 0, level: run.level });
      W.toast({ kind: 'level_up', title: 'LV UP!', text: `Lv.${run.level} · 最大生命 +10 · 强度 +2` });
    }
  }
  run.xp = Math.round(run.xp * 100) / 100;
  return gained;
}

// --------------------------------------------------------------------------------------------
// Enemy statuses
// --------------------------------------------------------------------------------------------
export function applyStatus(W, enemy, statusId, stacks = 1) {
  if (!enemy || enemy.dead || !statusId) return;
  const def = STATUS_DEFS[statusId] || { durationSec: 4, maxStacks: 10 };
  const st = enemy.statuses[statusId] || { stacks: 0, t: 0 };
  st.stacks = Math.min(def.maxStacks, st.stacks + Math.max(1, Math.round(stacks)));
  st.t = def.durationSec;
  enemy.statuses[statusId] = st;
}

export function statusStacks(enemy, id) {
  const s = enemy && enemy.statuses && enemy.statuses[id];
  return s ? s.stacks : 0;
}

// --------------------------------------------------------------------------------------------
// Outgoing damage pipeline
// --------------------------------------------------------------------------------------------
/**
 * @param {object} opts { amount, track:'physical'|'magic'|'true', kind:'weapon'|'skill'|'summon'|'proc'|'dot',
 *                        canCrit, source, noTriggers }
 */
export function dealDamage(W, enemy, opts) {
  if (!enemy || enemy.dead || enemy.hp <= 0) return { dmg: 0, crit: false, killed: false };
  const run = W.state.run;
  const kind = opts.kind || 'skill';
  let amount = Math.max(0, opts.amount || 0);
  let mult = 1 + getStat(W, 'allDmgPct');
  if (kind === 'weapon') mult += getStat(W, 'weaponDmgPct');
  else if (kind === 'skill') mult += getStat(W, 'skillDmgPct');
  else if (kind === 'summon') mult += getStat(W, 'summonDmgPct');
  amount *= Math.max(0.05, mult);
  if (statusStacks(enemy, 'vulnerable') > 0) amount *= 1.25;
  const shock = statusStacks(enemy, 'shock');
  if (shock > 0) amount *= 1 + Math.min(0.3, shock * 0.06);

  let crit = false;
  if (opts.canCrit !== false && kind !== 'dot') {
    const cr = getStat(W, 'critRatePct');
    const critMult = 1 + getStat(W, 'critDmgPct');
    if (cr >= 1 || W.rng.combat.chance(cr)) {
      crit = true;
      amount *= critMult;
    }
  }

  const track = opts.track || 'physical';
  if (track === 'physical') {
    amount *= computeDefenseMult((enemy.armor || 0) * (1 - getStat(W, 'armorPenPct')));
  } else if (track === 'magic') {
    amount *= computeDefenseMult((enemy.magicResist || 0) * (1 - getStat(W, 'armorPenPct')));
  }
  if (enemy.isBoss && enemy.invulnSec > 0) amount = 0;

  const dmg = Math.max(0, amount);
  enemy.hp -= dmg;
  enemy.hitFlash = 0.12;
  run.report.damageDealt += dmg;
  if (dmg > run.report.highestHit) run.report.highestHit = Math.round(dmg);
  if (W.state.settings.showDamageNumbers !== false && dmg >= 1) {
    W.pushVfx({
      kind: 'damage',
      x: enemy.x,
      y: enemy.y - (enemy.r || 12),
      enemyX: enemy.x,
      enemyY: enemy.y,
      enemyR: enemy.r || 14,
      fromX: opts.fromX,
      fromY: opts.fromY,
      amount: Math.round(dmg),
      crit,
      track,
      source: kind,
      sourceCardId: opts.sourceCardId || opts.source,
    });
  }

  if (crit && !opts.noTriggers) W.fire('onCrit', { target: enemy, damage: dmg, kind });
  let killed = false;
  if (enemy.hp <= 0) {
    killed = true;
    killEnemy(W, enemy, opts);
  }
  return { dmg, crit, killed };
}

export function killEnemy(W, enemy, opts = {}) {
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.hp = 0;
  const c = W.state.combat;
  const run = W.state.run;
  run.report.kills += 1;
  if (enemy.elite) run.report.elitesKilled += 1;
  W.pushVfx({
    kind: 'enemy_death',
    x: enemy.x,
    y: enemy.y,
    elite: !!enemy.elite,
    boss: !!enemy.isBoss,
    r: enemy.r,
    color: enemy.color,
    behavior: enemy.behavior,
    sourceCardId: opts.sourceCardId || opts.source,
  });

  if (enemy.isBoss) {
    run.report.bossesKilled += 1;
    c.bossDead = true;
    c.portal.state = PORTAL_STATES.PORTAL_OPEN;
    c.telegraphs.length = 0;
    // clear enemy bullets on boss death
    c.projectiles = c.projectiles.filter((p) => p.side !== 'enemy');
    W.pushVfx({ kind: 'portal_open', x: c.portal.x, y: c.portal.y });
    W.toast({ kind: 'boss', title: '首领陨落', text: `${enemy.name} 已被击败 · 传送门开启！` });
  } else if (!enemy.isAdd) {
    c.killsThisStage += 1;
  }

  // Implicit XP (no orbs)
  grantXp(W, enemy.xp || 0);
  // Gold coin drop
  const goldValue = enemy.gold || 0;
  if (goldValue > 0) {
    const pieces = enemy.isBoss ? 8 : enemy.elite ? 3 : 1;
    const per = goldValue / pieces;
    for (let i = 0; i < pieces; i += 1) {
      const a = W.rng.combat.range(0, Math.PI * 2);
      const sp = pieces > 1 ? W.rng.combat.range(40, 140) : 0;
      c.coins.push({ id: nextId(W, 'c'), x: enemy.x, y: enemy.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, value: per, age: 0 });
    }
  }
  const lok = getStat(W, 'lifeOnKill');
  if (lok > 0) healPlayer(W, lok, 'lifeOnKill');

  // Non-boss stage: kill goal opens the portal
  if (!enemy.isBoss && c.portal.state === PORTAL_STATES.DORMANT && c.killsThisStage >= c.killGoal) {
    if (c.stageConfig && c.stageConfig.boss) {
      c.portal.state = PORTAL_STATES.SUMMON_READY;
      W.toast({ kind: 'portal', title: '中央传送门已充能', text: '前往中央按 [F] 召唤首领' });
    } else {
      c.portal.state = PORTAL_STATES.PORTAL_OPEN;
      W.pushVfx({ kind: 'portal_open', x: c.portal.x, y: c.portal.y });
      W.toast({ kind: 'portal', title: '传送门开启', text: '前往中央按 [F] 进入下一关' });
    }
  }

  // Advance Per-Skill Kill-Threshold Infinite Stacking when killed by a card (or its summon)
  advanceCardKillGrowth(W, enemy, opts);

  // onKill fires for every kill source (DoT / procs included); recursion is bounded by eventDepth.
  if (!opts.noKillTrigger) W.fire('onKill', { target: enemy, x: enemy.x, y: enemy.y, elite: !!enemy.elite, boss: !!enemy.isBoss });
}

function formatGrowthDelta(delta, stat, op) {
  const isPct = op === 'incPct' || stat.endsWith('Pct');
  if (isPct) return `+${Math.round(delta * 100)}%`;
  return `+${Number.isInteger(delta) ? delta : +delta.toFixed(1)}`;
}

export const STAT_SHORT_LABELS = Object.freeze({
  attackPower: '攻击',
  spellPower: '法强',
  strength: '力量',
  dexterity: '敏捷',
  maxHp: '生命',
  armor: '护甲',
  magicResist: '魔抗',
  critRatePct: '暴击',
  critDmgPct: '暴伤',
  weaponHastePct: '攻速',
  attackCharge: '充能',
  autoCharge: '自充',
  shieldGainPct: '盾效',
  moveSpeed: '移速',
  skillDmgPct: '技伤',
  summonDmgPct: '构装伤',
  allDmgPct: '全伤',
  dmgReductionPct: '减伤',
});

export function formatBuffSummary(modifiers) {
  if (!Array.isArray(modifiers) || modifiers.length === 0) return '增益';
  return modifiers
    .map((m) => {
      const label = STAT_SHORT_LABELS[m.stat] || m.stat;
      const val = Number(m.value) || 0;
      const sign = val >= 0 ? '+' : '';
      const isPct = m.op === 'incPct' || String(m.stat).endsWith('Pct');
      return `${label}${sign}${isPct ? `${Math.round(val * 100)}%` : (Number.isInteger(val) ? val : +val.toFixed(1))}`;
    })
    .join(' · ');
}

export function syncActiveBuffs(W) {
  const c = W.state.combat;
  if (!c) return;
  const list = (W.rt.buffs || []).map((b) => ({
    id: b.id,
    sourceId: b.sourceId,
    name: b.name,
    remaining: Math.max(0, +b.remaining.toFixed(2)),
    duration: b.duration,
    summary: b.summary,
    modifiers: b.modifiers ? b.modifiers.slice() : [],
  }));
  c.activeBuffs = list;
  c.buffs = list;
}

/**
 * Per-Skill Kill-Threshold Infinite Stacking:
 * Only kills attributed to a deck card (`opts.sourceCardUid`) whose resolved spec defines `skillKillGrowth`
 * advance `run.cardKillGrowth[uid]`.
 */
export function advanceCardKillGrowth(W, enemy, opts = {}) {
  const run = W.state.run;
  const c = W.state.combat;
  if (!run || !c) return;
  const uid = opts && opts.sourceCardUid;
  if (!uid) return;
  const deckInst = (run.deck || []).find((card) => card && card.uid === uid);
  if (!deckInst) return;
  const cardMap = (W.data && W.data.cardMap) || {};
  const def = cardMap[deckInst.cardId];
  if (!def) return;
  const spec = resolveCardSpec(def, !!deckInst.upgraded);
  const skg = spec && spec.skillKillGrowth;
  if (!skg) return;

  if (!run.cardKillGrowth) run.cardKillGrowth = {};
  const weight = enemy.isBoss
    ? KILL_GROWTH_WEIGHTS.boss
    : enemy.elite
      ? KILL_GROWTH_WEIGHTS.elite
      : KILL_GROWTH_WEIGHTS.normal;
  const threshold = Math.max(1, Number(skg.killsPerStack) || 5);
  const entry = run.cardKillGrowth[uid] || (run.cardKillGrowth[uid] = {
    progress: 0,
    procs: 0,
    totalBonus: 0,
    selfBonusPct: 0,
    stat: skg.stat,
    op: skg.op || 'flat',
    killsPerStack: threshold,
    cardId: deckInst.cardId,
    name: spec.name,
  });
  entry.killsPerStack = threshold;
  entry.stat = skg.stat;
  entry.op = skg.op || 'flat';
  entry.cardId = deckInst.cardId;
  entry.name = spec.name;
  entry.progress += weight;

  if (entry.progress >= threshold) {
    const steps = Math.floor(entry.progress / threshold);
    entry.progress -= steps * threshold;
    const val = Number(skg.value) || 0;
    const delta = +(steps * val).toFixed(6);
    const selfDelta = +(steps * (Number(skg.selfBonusPct) || 0)).toFixed(6);
    entry.procs += steps;
    entry.totalBonus = +(entry.totalBonus + delta).toFixed(6);
    entry.selfBonusPct = +((entry.selfBonusPct || 0) + selfDelta).toFixed(6);
    refreshStats(W);
    if (skg.healOnProc && skg.stat !== 'maxHp' && delta > 0) {
      healPlayer(W, delta, deckInst.cardId);
    }
    const shortStat = STAT_SHORT_LABELS[skg.stat] || skg.stat;
    if (W.emitPulse) {
      W.emitPulse({
        sourceKind: 'card',
        sourceId: deckInst.cardId,
        cardUid: uid,
        name: spec.name,
        label: `${spec.name} 杀敌 ${formatGrowthDelta(delta, skg.stat, skg.op)}${shortStat}`,
        stat: skg.stat,
        delta,
        event: 'skillKillGrowth',
      });
    }
  }
}

/** Command all active constructs to immediately perform a bonus attack / shield pulse. */
export function commandAllSummons(W, bonusCoeff = 1.0, source = 'commandSummons') {
  const c = W.state.combat;
  if (!c || !c.active || !Array.isArray(c.constructs) || c.constructs.length === 0) return 0;
  const p = c.player;
  const mult = bonusCoeff > 0 ? bonusCoeff : 1.0;
  let acted = 0;
  const constructPoints = [];
  for (const k of c.constructs.slice()) {
    if (!c.active) break;
    const dmg = getStat(W, k.scaleStat || 'spellPower') * (k.coeff || 0.9) * mult;
    if (k.kind === 'hunter') {
      const t = findNearestEnemy(W, k.x, k.y, (k.rangePx || 260) + 260) || findNearestEnemy(W, p.x, p.y, 680);
      if (t) {
        dealDamage(W, t, { amount: dmg, track: 'physical', kind: 'summon', source: k.sourceCardId || source, sourceCardUid: k.sourceCardUid, sourceCardId: k.sourceCardId, fromX: k.x, fromY: k.y });
        W.pushVfx({ kind: 'summon_hit', x: t.x, y: t.y, fromX: k.x, fromY: k.y, summonKind: 'hunter' });
        W.fire('onSummonHit', { target: t, constructKind: 'hunter' });
        constructPoints.push({ x: k.x, y: k.y, tx: t.x, ty: t.y, kind: k.kind });
        acted += 1;
      }
    } else if (k.kind === 'turret') {
      const t = findNearestEnemy(W, k.x, k.y, (k.rangePx || 330) + 220) || findNearestEnemy(W, p.x, p.y, 680);
      if (t) {
        const a = Math.atan2(t.y - k.y, t.x - k.x);
        c.projectiles.push({
          id: nextId(W, 'p'),
          side: 'player',
          team: 'player',
          isEnemy: false,
          kind: 'summon_bolt',
          x: k.x,
          y: k.y,
          vx: Math.cos(a) * 660,
          vy: Math.sin(a) * 660,
          r: 5,
          radius: 5,
          dmg,
          track: 'magic',
          damageTrack: 'magic',
          life: 1.4,
          pierce: 0,
          bounce: 0,
          hitIds: [],
          sourceCardId: k.sourceCardId || source,
          sourceCardUid: k.sourceCardUid || null,
        });
        constructPoints.push({ x: k.x, y: k.y, tx: t.x, ty: t.y, kind: k.kind });
        acted += 1;
      }
    } else if (k.kind === 'orbit_blade') {
      const hits = enemiesInRadius(W, p.x, p.y, Math.max((k.orbitR || 84) + 55, 160));
      const targets = hits.length ? hits : (() => {
        const n = findNearestEnemy(W, k.x, k.y, 260);
        return n ? [n] : [];
      })();
      if (targets.length) {
        for (const t of targets) {
          dealDamage(W, t, { amount: dmg, track: 'physical', kind: 'summon', source: k.sourceCardId || source, sourceCardUid: k.sourceCardUid, sourceCardId: k.sourceCardId, fromX: k.x, fromY: k.y });
          W.fire('onSummonHit', { target: t, constructKind: 'orbit_blade' });
          if (!c.active) break;
        }
        constructPoints.push({ x: k.x, y: k.y, kind: k.kind });
        acted += 1;
      }
    } else if (k.kind === 'orbit_shield') {
      k.blockCount = Math.min(6, (k.blockCount || 0) + 1);
      addShield(W, 4 * mult, { source });
      constructPoints.push({ x: k.x, y: k.y, kind: k.kind });
      acted += 1;
    }
  }
  if (acted > 0) {
    W.pushVfx({ kind: 'command_summons', x: p.x, y: p.y, r: 120, color: '#2DD4BF', source, constructPoints });
    if (W.emitPulse) {
      W.emitPulse({ sourceKind: 'card', sourceId: source, name: '构装号令', label: `号令 ${acted} 个构装体追加攻击`, event: 'commandSummons' });
    }
  }
  return acted;
}

// --------------------------------------------------------------------------------------------
// Incoming damage
// --------------------------------------------------------------------------------------------
export function damagePlayer(W, rawAmount, { track = 'physical', enemy = null, source = 'enemy', ignoreInvuln = false } = {}) {
  const c = W.state.combat;
  const run = W.state.run;
  if (!c || !c.active || !(rawAmount > 0)) return 0;
  const p = c.player;
  if (!ignoreInvuln && p.invulnSec > 0) return 0;
  if (W.rng.combat.chance(getStat(W, 'dodgePct'))) {
    W.pushVfx({ kind: 'dodge', x: p.x, y: p.y });
    p.invulnSec = Math.max(p.invulnSec, 0.2);
    return 0;
  }
  let amount = rawAmount;
  if (enemy && statusStacks(enemy, 'weak') > 0) amount *= 0.75;
  if (track === 'physical') amount *= computeDefenseMult(getStat(W, 'armor'));
  else if (track === 'magic') amount *= computeDefenseMult(getStat(W, 'magicResist'));
  amount *= 1 - getStat(W, 'dmgReductionPct');
  amount = Math.max(1, amount);

  let absorbed = 0;
  if (run.shield > 0) {
    absorbed = Math.min(run.shield, amount);
    run.shield -= absorbed;
    amount -= absorbed;
  }
  run.hp -= amount;
  run.report.damageTaken += amount + absorbed;
  p.invulnSec = Math.max(p.invulnSec, 0.35);
  p.hitFlash = 0.2;
  p.hp = run.hp;
  p.shield = run.shield;
  W.pushVfx({ kind: 'player_hit', x: p.x, y: p.y, amount: Math.round(amount + absorbed), absorbed: Math.round(absorbed), source });
  if (run.hp <= 0) c.pendingDefeat = true;
  W.fire('onPlayerHit', { enemy, damage: amount + absorbed, x: p.x, y: p.y });
  return amount + absorbed;
}

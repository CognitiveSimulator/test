// Stat aggregation: BASE_PLAYER_STATS + hero baseStats + level bonuses + talents (hero + soul links)
// + stackable RoR items + active Powers + timed buffs → { stats, statsBreakdown, triggers, rules }.

import { BASE_PLAYER_STATS, computeLevelBonuses, computeHyperbolicStack } from '../core/contracts.js';

const INTEGER_STATS = new Set(['handSlotBonus', 'pierceBonus', 'bounceBonus', 'projCountBonus']);

const CLAMPS = {
  dodgePct: [0, 0.75],
  dmgReductionPct: [0, 0.8],
  critRatePct: [0, 1.0],
  energyCostPct: [-0.75, 3],
  multicastChancePct: [0, 1],
  moveSpeed: [60, 900],
  armorPenPct: [0, 0.9],
  shieldCapMult: [0.2, 20],
};

function asArray(v) {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

/** Diminishing stacking: each extra stack worth 75% of previous (geometric). */
export function diminishingTotal(value, stacks) {
  if (stacks <= 0) return 0;
  const r = 0.75;
  return value * ((1 - Math.pow(r, stacks)) / (1 - r));
}

/** Scale a modifier value by stack count according to stacking mode. */
export function stackModValue(value, stacks, stacking = 'linear', stat = '') {
  if (stacks <= 0) return 0;
  if (stacking === 'hyperbolic') {
    // Hyperbolic: x/(1+x) — only meaningful for chance/pct stats; approaches 1 (or value cap).
    const sign = value < 0 ? -1 : 1;
    return sign * computeHyperbolicStack(Math.abs(value), stacks);
  }
  if (stacking === 'diminishing') return diminishingTotal(value, stacks);
  void stat;
  return value * stacks;
}

function emptyBreakdown() {
  const bd = {};
  for (const key of Object.keys(BASE_PLAYER_STATS)) {
    bd[key] = { base: BASE_PLAYER_STATS[key], flat: [], incPct: [], final: BASE_PLAYER_STATS[key] };
  }
  return bd;
}

function addMod(bd, mod, sourceLabel, mult = 1, stackFn = null) {
  if (!mod || !mod.stat) return;
  if (!bd[mod.stat]) {
    // Unknown stat key: still track so nothing silently disappears.
    bd[mod.stat] = { base: 0, flat: [], incPct: [], final: 0 };
  }
  const raw = Number(mod.value) || 0;
  const value = stackFn ? stackFn(raw) : raw * mult;
  if (!value) return;
  const op = mod.op === 'incPct' ? 'incPct' : 'flat';
  bd[mod.stat][op].push({ source: sourceLabel, value });
}

function mergeRules(target, rules, mult = 1) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    if (Array.isArray(rules)) {
      for (const r of rules) {
        if (typeof r === 'string') target.flags[r] = true;
        else if (r && typeof r === 'object') mergeRules(target, r, mult);
      }
    }
    return;
  }
  for (const [k, v] of Object.entries(rules)) {
    if (typeof v === 'number') target[k] = (target[k] || 0) + v * mult;
    else if (typeof v === 'boolean') target[k] = target[k] || v;
    else target[k] = v;
  }
}

/**
 * @param {object} p
 * @param {object} p.data           data registry
 * @param {object} p.run            run state ({ heroId, soulLinkIds, level, items })
 * @param {Array}  [p.powers]       active powers [{ powerId, name, modifiers, triggers, rules, stacks }]
 * @param {Array}  [p.buffs]        timed buffs [{ id, name, remaining, modifiers }]
 */
export function computeStats({ data, run, powers = [], buffs = [], counters = null }) {
  const bd = emptyBreakdown();
  const triggers = [];
  const rules = { flags: {} };
  const heroMap = (data && data.heroMap) || {};
  const itemMap = (data && data.itemMap) || {};

  // 1. Hero base stats (flat deltas on top of BASE_PLAYER_STATS)
  const hero = heroMap[run.heroId];
  if (hero && hero.baseStats) {
    for (const [stat, value] of Object.entries(hero.baseStats)) {
      if (typeof value !== 'number') continue;
      addMod(bd, { stat, op: 'flat', value }, `英雄:${hero.name || hero.id}`);
    }
  }

  // 2. Implicit level bonuses
  const lv = computeLevelBonuses(run.level || 1);
  for (const [stat, value] of Object.entries(lv)) {
    if (value) addMod(bd, { stat, op: 'flat', value }, `等级 Lv.${run.level || 1}`);
  }

  // 3. Talents: main hero + soul links
  const talentSources = [];
  if (hero && hero.talent) talentSources.push({ hero, kind: 'talent' });
  for (const sid of asArray(run.soulLinkIds)) {
    const sh = heroMap[sid];
    if (sh && sh.talent && sid !== run.heroId) talentSources.push({ hero: sh, kind: 'soulLink' });
  }
  for (const { hero: h, kind } of talentSources) {
    const label = `${kind === 'talent' ? '天赋' : '魂印'}:${h.talent.name || h.name}`;
    for (const mod of asArray(h.talent.modifiers)) addMod(bd, mod, label);
    mergeRules(rules, h.talent.rules);
    asArray(h.talent.triggers).forEach((t, i) => {
      triggers.push({ ...t, source: kind, sourceId: h.id, sourceName: h.talent.name || h.name, key: `${kind}:${h.id}:${i}`, stacks: 1 });
    });
  }

  // 4. Stackable items
  for (const [itemId, rawStacks] of Object.entries(run.items || {})) {
    const def = itemMap[itemId];
    if (!def || !rawStacks) continue;
    const stacks = def.maxStacks ? Math.min(rawStacks, def.maxStacks) : rawStacks;
    const label = `${def.name || itemId}×${stacks}`;
    for (const mod of asArray(def.modifiers)) {
      const stacking = mod.stacking || def.stacking || 'linear';
      addMod(bd, mod, label, 1, (v) => stackModValue(v, stacks, stacking, mod.stat));
    }
    if (def.rules) mergeRules(rules, def.rules, stacks);
    asArray(def.triggers).forEach((t, i) => {
      triggers.push({
        ...t,
        stacking: t.stacking || (def.stacking === 'hyperbolic' ? 'hyperbolic' : 'linear'),
        source: 'item',
        sourceId: itemId,
        sourceName: def.name || itemId,
        rarity: def.rarity,
        key: `item:${itemId}:${i}`,
        stacks,
      });
    });
  }

  // 4b. Accumulated Per-Skill Kill-Threshold Infinite Stacking (`run.cardKillGrowth`)
  const cardMap = (data && data.cardMap) || {};
  for (const [uid, entry] of Object.entries(run.cardKillGrowth || {})) {
    if (!entry || !(entry.totalBonus > 0) || !entry.stat) continue;
    const cdef = entry.cardId ? cardMap[entry.cardId] : null;
    const label = `技能杀敌:${entry.name || (cdef && cdef.name) || entry.cardId || uid} (×${entry.procs || 0})`;
    addMod(bd, { stat: entry.stat, op: entry.op || 'flat', value: entry.totalBonus }, label);
  }

  // 5. Active powers
  for (const p of powers) {
    const st = p.stacks || 1;
    const label = `能力:${p.name || p.powerId}${st > 1 ? `×${st}` : ''}`;
    for (const mod of asArray(p.modifiers)) addMod(bd, mod, label, st);
    if (p.rules) mergeRules(rules, p.rules, st);
    asArray(p.triggers).forEach((t, i) => {
      triggers.push({ ...t, source: 'power', sourceId: p.powerId, sourceName: p.name || p.powerId, key: `power:${p.powerId}:${i}`, stacks: st });
    });
  }

  // 5b. Stage-scoped stat doubling bonuses (e.g. Limit Break `doubleStat`)
  if (counters) {
    if (counters.stageStrengthBonus) {
      addMod(bd, { stat: 'strength', op: 'flat', value: counters.stageStrengthBonus }, '本关突破:力量');
    }
    if (counters.stageDexterityBonus) {
      addMod(bd, { stat: 'dexterity', op: 'flat', value: counters.stageDexterityBonus }, '本关突破:敏捷');
    }
  }

  // 6. Timed buffs
  for (const b of buffs) {
    const label = `增益:${b.name || b.id}`;
    for (const mod of asArray(b.modifiers)) addMod(bd, mod, label, b.stacks || 1);
  }

  // Final assembly: (base + Σflat) × (1 + ΣincPct)
  const stats = {};
  let critOverflow = 0;
  for (const [stat, entry] of Object.entries(bd)) {
    const flatSum = entry.flat.reduce((s, e) => s + e.value, 0);
    const incSum = entry.incPct.reduce((s, e) => s + e.value, 0);
    let final = (entry.base + flatSum) * (1 + incSum);
    if (stat === 'critRatePct' && final > 1.0) {
      critOverflow = +(final - 1.0).toFixed(6);
      entry.overflow = critOverflow;
    }
    if (INTEGER_STATS.has(stat)) final = Math.floor(final + 1e-9);
    if (CLAMPS[stat]) final = Math.max(CLAMPS[stat][0], Math.min(CLAMPS[stat][1], final));
    if (stat === 'maxHp') final = Math.max(1, Math.round(final));
    entry.flatSum = flatSum;
    entry.incSum = incSum;
    entry.final = final;
    stats[stat] = final;
  }

  // Convert critRatePct > 100% overflow 1:1 into critDmgPct
  if (critOverflow > 0 && bd.critDmgPct) {
    bd.critDmgPct.flat.push({ source: '暴击溢出转化', value: critOverflow });
    bd.critDmgPct.flatSum = (bd.critDmgPct.flatSum || 0) + critOverflow;
    const newCritDmg = (bd.critDmgPct.base + bd.critDmgPct.flatSum) * (1 + (bd.critDmgPct.incSum || 0));
    bd.critDmgPct.final = newCritDmg;
    stats.critDmgPct = newCritDmg;
  }

  return { stats, statsBreakdown: bd, triggers, rules };
}

/** Lightweight preview for the lobby (level 1, no items). */
export function previewStats(data, heroId, soulLinkIds = []) {
  return computeStats({ data, run: { heroId, soulLinkIds, level: 1, items: {} } });
}

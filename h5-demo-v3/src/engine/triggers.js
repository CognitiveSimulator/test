// TriggerDef dispatch: 13 events × 11 actions, with chance / hyperbolic stacking / every / cooldown.

import { MAX_RECURSION_DEPTH, computeHyperbolicStack } from '../core/contracts.js';
import {
  nextId,
  getStat,
  findNearestEnemy,
  enemiesInRadius,
  dealDamage,
  addShield,
  healPlayer,
  grantGold,
  applyStatus,
  commandAllSummons,
} from './actions.js';
import { deriveCards } from './deck.js';

export const TRIGGER_EVENTS = Object.freeze([
  'onWeaponHit', 'onCrit', 'onKill', 'onCardCast', 'onAttackCast', 'onSkillCast', 'onPowerCast',
  'onExhaust', 'onDiscard', 'onShuffle', 'onRecover', 'onPlayerHit', 'onStageStart', 'onSummonHit',
]);

export const TRIGGER_ACTIONS = Object.freeze([
  'chainLightning', 'aoeBurst', 'shield', 'heal', 'chargeAll', 'derive', 'echoNext',
  'applyStatus', 'gold', 'bleedOnHit', 'missile', 'commandSummons',
]);

function passesFilter(trig, payload) {
  const f = trig.filter || {};
  const cardType = f.cardType || trig.cardType;
  const archetype = f.archetype || trig.archetype;
  if (cardType && payload.cardType !== cardType && !(payload.spec && payload.spec.cardType === cardType)) return false;
  if (archetype && !(payload.spec && payload.spec.archetype === archetype) && payload.archetype !== archetype) return false;
  return true;
}

function eventPos(W, payload) {
  const c = W.state.combat;
  if (payload.target && !payload.target.dead) return { x: payload.target.x, y: payload.target.y };
  if (payload.x != null && payload.y != null) return { x: payload.x, y: payload.y };
  return { x: c.player.x, y: c.player.y };
}

function liveTarget(W, payload, range = 700) {
  const c = W.state.combat;
  if (payload.target && !payload.target.dead && payload.target.hp > 0) return payload.target;
  const pos = eventPos(W, payload);
  return findNearestEnemy(W, pos.x, pos.y, range) || findNearestEnemy(W, c.player.x, c.player.y, range);
}

export function spawnMissiles(W, count, damage, { track = 'magic', fromX, fromY, kind = 'proc', source = 'missile' } = {}) {
  const c = W.state.combat;
  const n = Math.max(1, Math.min(12, Math.round(count)));
  const sx = fromX ?? c.player.x;
  const sy = fromY ?? c.player.y;
  const exclude = new Set();
  for (let i = 0; i < n; i += 1) {
    let target = findNearestEnemy(W, sx, sy, 900, exclude);
    if (!target) target = findNearestEnemy(W, sx, sy, 900);
    if (target) exclude.add(target.id);
    const ang = W.rng.combat.range(0, Math.PI * 2);
    const sp = 420;
    c.projectiles.push({
      id: nextId(W, 'p'),
      side: 'player',
      team: 'player',
      isEnemy: false,
      kind: 'missile',
      x: sx,
      y: sy,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      speed: 560,
      r: 6,
      radius: 6,
      dmg: damage,
      track,
      damageTrack: track,
      dmgKind: kind,
      life: 2.4,
      pierce: 0,
      bounce: 0,
      hitIds: [],
      homing: true,
      targetId: target ? target.id : null,
      source,
    });
  }
}

export function executeAction(W, action, payload, mag, trig) {
  if (!action) return;
  const c = W.state.combat;
  if (!c || !c.active) return;
  const scale = getStat(W, action.scaleStat || 'attackPower');
  const dmgBase = (scale * (action.coeff ?? 0.5) + (action.flat || 0)) * mag;
  const area = 1 + getStat(W, 'areaSizePct');
  const src = trig ? trig.sourceId : 'trigger';
  switch (action.type) {
    case 'chainLightning': {
      const bounces = Math.max(1, Math.round((action.bounces || 3) + (trig && trig.stacking === 'hyperbolic' ? Math.max(0, (trig.stacks || 1) - 1) : 0)));
      const radius = (action.radius || 200) * area;
      let cur = liveTarget(W, payload, 500);
      const hit = new Set();
      const pts = [];
      const points = [];
      let from = eventPos(W, payload);
      points.push({ x: from.x, y: from.y });
      for (let i = 0; i < bounces && cur; i += 1) {
        hit.add(cur.id);
        pts.push({ x1: from.x, y1: from.y, x2: cur.x, y2: cur.y });
        from = { x: cur.x, y: cur.y };
        points.push({ x: from.x, y: from.y });
        const amount = (scale * (action.coeff ?? 0.6) + (action.flat || 0)) * (trig && trig.stacking === 'hyperbolic' ? 1 + 0.2 * Math.max(0, (trig.stacks || 1) - 1) : mag);
        dealDamage(W, cur, { amount, track: 'magic', kind: 'proc', canCrit: true, noTriggers: true });
        cur = findNearestEnemy(W, from.x, from.y, radius, hit);
      }
      if (pts.length) W.pushVfx({ kind: 'chain', segments: pts, points, source: src });
      break;
    }
    case 'aoeBurst': {
      const pos = eventPos(W, payload);
      const radius = (action.radius || 120) * area;
      W.pushVfx({ kind: 'aoe_burst', x: pos.x, y: pos.y, r: radius, source: src });
      for (const e of enemiesInRadius(W, pos.x, pos.y, radius)) {
        if (action.statusId) applyStatus(W, e, action.statusId, action.stacks || 1);
        dealDamage(W, e, { amount: dmgBase, track: 'magic', kind: 'proc', noTriggers: true });
      }
      break;
    }
    case 'shield': {
      const amt = ((action.amount || 0) + (action.coeff ? getStat(W, action.scaleStat || 'spellPower') * action.coeff : 0)) * mag;
      addShield(W, amt, { source: src });
      break;
    }
    case 'heal':
      healPlayer(W, ((action.amount || 0) + (action.coeff ? scale * action.coeff : 0)) * mag, src);
      break;
    case 'chargeAll': {
      const ds = c.deckState;
      const amt = (action.amount || 0) * mag;
      if (ds) {
        for (const s of ds.handSlots) {
          if (s && s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += amt;
        }
      }
      break;
    }
    case 'derive':
      deriveCards(W, action.cardId || 'card_shiv', Math.min(5, (action.count || 1) * mag), action.destination || 'hand');
      break;
    case 'echoNext':
      if (c.deckState) c.deckState.echoQueue = Math.min(MAX_RECURSION_DEPTH, c.deckState.echoQueue + Math.max(1, Math.round((action.count || 1) * mag)));
      W.pushVfx({ kind: 'echo_ready', x: c.player.x, y: c.player.y, count: c.deckState ? c.deckState.echoQueue : 0 });
      break;
    case 'applyStatus': {
      const t = liveTarget(W, payload, 600);
      if (t) applyStatus(W, t, action.statusId || 'bleed', (action.stacks || 1) * mag);
      break;
    }
    case 'bleedOnHit': {
      const t = payload.target && !payload.target.dead ? payload.target : null;
      if (t) applyStatus(W, t, action.statusId || 'bleed', (action.stacks || 1) * mag);
      break;
    }
    case 'gold': {
      const g = grantGold(W, (action.amount || 1) * mag);
      if (g > 0) W.pushVfx({ kind: 'gold_gain', x: c.player.x, y: c.player.y, amount: g });
      break;
    }
    case 'missile': {
      const count = (action.count || 1) * mag;
      const perDmg = scale * (action.coeff ?? 0.8) + (action.flat || 0);
      spawnMissiles(W, count, perDmg, { track: action.track || 'magic', source: src });
      break;
    }
    case 'commandSummons': {
      commandAllSummons(W, (action.bonusCoeff ?? 1.0) * mag, src);
      break;
    }
    default:
      break;
  }
}

/** Fire a trigger event to every registered TriggerDef (talents, items, powers). */
export function fireEvent(W, event, payload = {}) {
  const rt = W.rt;
  const c = W.state.combat;
  if (!c || !c.active) return;
  if ((rt.eventDepth || 0) >= MAX_RECURSION_DEPTH) return;
  const list = rt.triggers || [];
  if (!list.length) return;
  rt.eventDepth = (rt.eventDepth || 0) + 1;
  try {
    const snapshot = list.slice();
    for (const trig of snapshot) {
      if (trig.event !== event) continue;
      if (!passesFilter(trig, payload)) continue;
      const key = trig.key || `${trig.source}:${trig.sourceId}`;
      const ts = rt.triggerState[key] || (rt.triggerState[key] = { counter: 0, cd: 0 });
      if (trig.cooldownSec && ts.cd > 0) continue;
      if (trig.every && trig.every > 1) {
        ts.counter += 1;
        if (ts.counter < trig.every) continue;
        ts.counter = 0;
      }
      const stacks = Math.max(1, trig.stacks || 1);
      let chance = trig.chance == null ? 1 : trig.chance;
      let mag = stacks;
      if (trig.stacking === 'hyperbolic' && trig.chance != null && trig.chance < 1) {
        chance = computeHyperbolicStack(trig.chance, stacks) * (1 + trig.chance); // 1 stack ≈ base chance
        chance = Math.min(0.95, chance);
        mag = 1;
      }
      const proc = payload.procCoeff == null ? 1 : payload.procCoeff;
      if (chance < 1 && !W.rng.combat.chance(chance * proc)) continue;
      if (trig.cooldownSec) ts.cd = trig.cooldownSec;
      ts.fired = (ts.fired || 0) + 1;
      if (W.emitPulse && trig.source) {
        const sk = trig.source === 'soulLink' ? 'talent' : trig.source;
        const nm = trig.sourceName || trig.sourceId || '联动';
        W.emitPulse({ sourceKind: sk, sourceId: trig.sourceId, name: nm, label: `${nm} 触发`, event });
      }
      executeAction(W, trig.action, payload, mag, trig);
      if (!c.active) break;
    }
  } finally {
    rt.eventDepth -= 1;
  }
}

export function tickTriggerCooldowns(W, dt) {
  for (const ts of Object.values(W.rt.triggerState)) {
    if (ts.cd > 0) ts.cd = Math.max(0, ts.cd - dt);
  }
}

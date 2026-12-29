// Slay-the-Spire style real-time 4-pile deck engine.
// drawPile → handSlots (charging) → discardPile / exhaustPile / activePowers.

import {
  BASE_HAND_SLOTS,
  MAX_HAND_SLOTS,
  AUTO_CAST_TARGET_RANGE,
  MIN_ACTIVE_CYCLE_CARDS,
  EMERGENCY_RECOVER_FLOOR,
  MAX_RECURSION_DEPTH,
  CARD_TYPES,
  computeEffectiveCardCost,
  isPureOffensiveCard,
  resolveCardSpec,
} from '../core/contracts.js';
import {
  nextId,
  dist2,
  getStat,
  findNearestEnemy,
  enemiesInRadius,
  dealDamage,
  addShield,
  healPlayer,
  grantGold,
  applyStatus,
  statusStacks,
  refreshStats,
  commandAllSummons,
  formatBuffSummary,
  syncActiveBuffs,
  STATUS_DEFS,
  clamp,
} from './actions.js';

const MAX_CASTS_PER_PROCESS = 32;
export const SHUFFLE_LOCK_SEC = 0.75;

export function createDeckState() {
  return {
    drawPile: [],
    handSlots: [],
    discardPile: [],
    exhaustPile: [],
    activePowers: [],
    shuffleCount: 0,
    echoQueue: 0,
    drawBoost: { count: 0, pct: 0 },
    castCount: 0,
    shuffleLockSec: 0,
    handSize: BASE_HAND_SLOTS,
    counters: {
      exhausts: 0,
      attacksThisCycle: 0,
      shuffles: 0,
      activeSummons: 0,
      stageStrengthBonus: 0,
      stageDexterityBonus: 0,
      recovers: 0,
    },
  };
}

function cardDef(W, cardId) {
  return (W.data.cardMap && W.data.cardMap[cardId]) || null;
}

export function getSpec(W, inst) {
  const def = cardDef(W, inst.cardId);
  if (!def) return null;
  return resolveCardSpec(def, !!inst.upgraded);
}

function cloneInst(inst) {
  const out = { uid: inst.uid, cardId: inst.cardId, upgraded: !!inst.upgraded };
  if (inst.temp) out.temp = true;
  return out;
}

export function computeHandSize(W) {
  return clamp(BASE_HAND_SLOTS + Math.floor(getStat(W, 'handSlotBonus')), 1, MAX_HAND_SLOTS);
}

export function effectiveCost(W, spec) {
  if (!spec) return 0;
  const rules = W.rt.rules || {};
  let pct = getStat(W, 'energyCostPct');
  if (spec.cardType === CARD_TYPES.SKILL) pct += rules.skillCostPct || 0;
  if (spec.cardType === CARD_TYPES.ATTACK) pct += rules.attackCostPct || 0;
  if (spec.cardType === CARD_TYPES.STATUS) return Math.max(1, spec.energyCost || 0); // status costs are not reducible
  return computeEffectiveCardCost(spec.energyCost || 0, pct);
}

function makeSlot(W, inst, energy = 0) {
  const spec = getSpec(W, inst);
  return {
    ...cloneInst(inst),
    name: spec ? spec.name : inst.cardId,
    cardType: spec ? spec.cardType : 'skill',
    archetype: spec ? spec.archetype : 'basic',
    manual: Boolean(spec && spec.manual),
    energy,
    cost: effectiveCost(W, spec),
    readyState: null,
    readySince: null,
  };
}

export function hasEnemyInTargetRange(W) {
  const c = W.state.combat;
  if (!c || !c.player || !Array.isArray(c.enemies)) return false;
  const r2 = AUTO_CAST_TARGET_RANGE * AUTO_CAST_TARGET_RANGE;
  const px = c.player.x;
  const py = c.player.y;
  for (const e of c.enemies) {
    if (!e || e.dead || e.hp <= 0) continue;
    if (dist2(px, py, e.x, e.y) <= r2) return true;
  }
  return false;
}

function flight(W, kind, inst, extra = {}) {
  const spec = inst ? getSpec(W, inst) : null;
  W.emitFlight({
    kind,
    uid: inst ? inst.uid : undefined,
    cardId: inst ? inst.cardId : undefined,
    cardName: spec ? spec.name : undefined,
    cardType: spec ? spec.cardType : undefined,
    archetype: spec ? spec.archetype : undefined,
    upgraded: inst ? !!inst.upgraded : false,
    ...extra,
  });
}

// ---------------------------------------------------------------------------------------------
// Stage start
// ---------------------------------------------------------------------------------------------
export function initDeckForStage(W) {
  const c = W.state.combat;
  const ds = createDeckState();
  c.deckState = ds;
  const rng = W.rng.deck;
  const all = (W.state.run.deck || []).map(cloneInst);
  const innate = [];
  const rest = [];
  for (const inst of all) {
    const spec = getSpec(W, inst);
    if (!spec) continue;
    if (spec.innate) innate.push(inst);
    else rest.push(inst);
  }
  rng.shuffle(rest);
  ds.drawPile = innate.concat(rest); // index 0 = top of draw pile
  ds.handSize = computeHandSize(W);
  ds.handSlots = new Array(ds.handSize).fill(null);
  for (let i = 0; i < ds.handSize; i += 1) drawIntoSlot(W, i);
}

// ---------------------------------------------------------------------------------------------
// Draw & shuffle
// ---------------------------------------------------------------------------------------------
export function shuffleDiscardIntoDraw(W) {
  const ds = W.state.combat.deckState;
  if (ds.discardPile.length === 0) return false;
  // Reshuffle takes a short moment (prevents degenerate 1-card infinite cycling with onShuffle charge)
  if (ds.shuffleLockSec > 0) return false;
  ds.shuffleLockSec = SHUFFLE_LOCK_SEC;
  const moved = ds.discardPile.splice(0, ds.discardPile.length);
  W.rng.deck.shuffle(moved);
  ds.drawPile.push(...moved);
  ds.shuffleCount += 1;
  if (ds.counters) {
    ds.counters.shuffles = ds.shuffleCount;
    ds.counters.attacksThisCycle = 0;
  }
  W.state.run.report.shuffles += 1;
  W.emitFlight({ kind: 'shuffle', count: moved.length, shuffleCount: ds.shuffleCount });
  W.fire('onShuffle', { shuffleCount: ds.shuffleCount, count: moved.length });
  return true;
}

export function drawIntoSlot(W, idx) {
  const ds = W.state.combat.deckState;
  if (idx < 0 || idx >= ds.handSlots.length || ds.handSlots[idx]) return false;
  if (ds.drawPile.length === 0) {
    if (!shuffleDiscardIntoDraw(W)) return false;
  }
  if (ds.handSlots[idx]) return false; // onShuffle trigger may have filled it via derive
  const inst = ds.drawPile.shift();
  if (!inst) return false;
  let energy = 0;
  const slot = makeSlot(W, inst, 0);
  if (ds.drawBoost.count > 0) {
    ds.drawBoost.count -= 1;
    energy = slot.cost * ds.drawBoost.pct;
    if (ds.drawBoost.count <= 0) ds.drawBoost.pct = 0;
  }
  slot.energy = energy;
  ds.handSlots[idx] = slot;
  flight(W, 'draw', inst, { slotIndex: idx, to: 'hand' });
  return true;
}

export function refillHand(W) {
  const ds = W.state.combat.deckState;
  for (let i = 0; i < ds.handSlots.length; i += 1) {
    if (!ds.handSlots[i]) drawIntoSlot(W, i);
  }
}

/** Grow/shrink hand when handSlotBonus changes; refresh slot costs. */
export function syncHandSize(W) {
  const ds = W.state.combat.deckState;
  const size = computeHandSize(W);
  if (size > ds.handSlots.length) {
    while (ds.handSlots.length < size) ds.handSlots.push(null);
    refillHand(W);
  } else if (size < ds.handSlots.length) {
    const removed = ds.handSlots.splice(size);
    for (const s of removed) if (s) ds.drawPile.unshift(cloneInst(s));
  }
  ds.handSize = size;
  for (const s of ds.handSlots) {
    if (!s) continue;
    const spec = getSpec(W, s);
    s.cost = effectiveCost(W, spec);
    s.manual = Boolean(spec && spec.manual);
    if (s.energy < s.cost) {
      s.readyState = null;
      s.readySince = null;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Charging, ready-state hold & auto-cast
// ---------------------------------------------------------------------------------------------
export function chargeHand(W, amount) {
  if (!(amount > 0)) return;
  const ds = W.state.combat && W.state.combat.deckState;
  if (!ds) return;
  for (const s of ds.handSlots) {
    if (!s) continue;
    if (s.readyState === 'manual_ready' || s.readyState === 'waiting_target') {
      s.energy = s.cost;
    } else {
      s.energy += amount;
    }
  }
  processHand(W);
}

/**
 * Evaluates hand slots:
 * - Manual (`spec.manual === true` and `!settings.autoCastManual`): clamps at full, holds with `readyState = 'manual_ready'` and monotonic `readySince`.
 * - Pure-offensive auto-cast (`isPureOffensiveCard(spec)`): if no alive enemy within `AUTO_CAST_TARGET_RANGE` (680px), clamps at full with `readyState = 'waiting_target'`.
 * - Otherwise auto-casts immediately (zero ignition budget).
 */
export function processHand(W) {
  const rt = W.rt;
  if (rt.processingHand) return; // the outer loop will pick up newly full slots
  rt.processingHand = true;
  try {
    const c = W.state.combat;
    if (!c || !c.active || !c.deckState) return;
    const autoCastManual = Boolean(W.state.settings && W.state.settings.autoCastManual);
    let casts = 0;
    for (;;) {
      const ds = c.deckState;
      const enemyNear = hasEnemyInTargetRange(W);
      let idx = -1;
      for (let i = 0; i < ds.handSlots.length; i += 1) {
        const s = ds.handSlots[i];
        if (!s) continue;
        const spec = getSpec(W, s);
        const isManual = Boolean(spec && spec.manual);
        s.manual = isManual;
        if (s.energy < s.cost) {
          s.readyState = null;
          s.readySince = null;
          continue;
        }
        if (isManual && !autoCastManual) {
          s.energy = s.cost;
          if (s.readyState !== 'manual_ready') {
            s.readyState = 'manual_ready';
            rt.readySeq = (rt.readySeq || 0) + 1;
            s.readySince = rt.readySeq;
          }
          continue;
        }
        if (isPureOffensiveCard(spec) && !enemyNear) {
          s.energy = s.cost;
          s.readyState = 'waiting_target';
          s.readySince = null;
          continue;
        }
        s.readyState = null;
        s.readySince = null;
        if (idx < 0) idx = i;
      }
      if (idx < 0) break;
      if (rt.castsThisFrame >= MAX_CASTS_PER_PROCESS || casts >= MAX_CASTS_PER_PROCESS) break;
      castSlot(W, idx);
      casts += 1;
      rt.castsThisFrame = (rt.castsThisFrame || 0) + 1;
      if (!c.active) break;
    }
  } finally {
    rt.processingHand = false;
  }
}

/**
 * Triggers a held `manual_ready` card during active, unpaused combat.
 * If `slotIndex` is omitted, casts the `manual_ready` slot with smallest `readySince` (tie-break lowest slotIndex).
 */
export function triggerManualCard(W, slotIndex) {
  const c = W.state.combat;
  if (!c || !c.active || c.paused || c.pendingPauseChoice || !c.deckState) return false;
  // Ensure readyState is synchronized before selecting
  processHand(W);
  const ds = c.deckState;
  let targetIdx = -1;
  if (typeof slotIndex === 'number') {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= ds.handSlots.length) return false;
    const s = ds.handSlots[slotIndex];
    if (!s || s.readyState !== 'manual_ready') return false;
    targetIdx = slotIndex;
  } else {
    let bestSince = Infinity;
    for (let i = 0; i < ds.handSlots.length; i += 1) {
      const s = ds.handSlots[i];
      if (!s || s.readyState !== 'manual_ready') continue;
      const since = s.readySince == null ? Infinity : s.readySince;
      if (targetIdx < 0 || since < bestSince) {
        bestSince = since;
        targetIdx = i;
      }
    }
  }
  if (targetIdx < 0) return false;
  castSlot(W, targetIdx);
  W.rt.castsThisFrame = (W.rt.castsThisFrame || 0) + 1;
  if (c.active) processHand(W);
  return true;
}

export function castSlot(W, idx) {
  const c = W.state.combat;
  const ds = c.deckState;
  const slot = ds.handSlots[idx];
  if (!slot) return;
  const inst = cloneInst(slot);
  const spec = getSpec(W, inst);
  ds.handSlots[idx] = null;
  if (!spec) return;
  const run = W.state.run;
  const rules = W.rt.rules || {};
  const isStatus = spec.cardType === CARD_TYPES.STATUS;
  const isPower = spec.cardType === CARD_TYPES.POWER;
  const exhausts =
    !isPower &&
    (spec.exhaust || isStatus || (rules.skillsExhaust && spec.cardType === CARD_TYPES.SKILL) || (rules.attacksExhaust && spec.cardType === CARD_TYPES.ATTACK));
  const destination = isPower ? 'power' : exhausts ? 'exhaust' : 'discard';
  const kind = isPower ? 'power' : exhausts ? 'exhaust' : 'cast';

  ds.castCount += 1;
  run.report.cardsCast += 1;
  flight(W, kind, inst, { slotIndex: idx, to: destination });

  // Move card to its destination pile BEFORE effects (so "other" effects never target it).
  let powerEntry = null;
  if (isPower) {
    powerEntry = { ...inst, name: spec.name, powerId: spec.id, modifiers: [], triggers: [], rules: null, stacks: 1 };
    ds.activePowers.push(powerEntry);
  } else if (exhausts) {
    pushToExhaustPile(W, inst, spec);
  } else {
    ds.discardPile.push(inst);
  }

  pushRecentCard(W, { kind, cardId: inst.cardId, name: spec.name, cardType: spec.cardType, upgraded: inst.upgraded });

  const anchorPos = { x: c.player.x, y: c.player.y };
  const echoAvailable = isStatus ? 0 : ds.echoQueue; // echoes queued BEFORE this card resolves
  if (isStatus) {
    W.pushVfx({
      kind: 'card_cast',
      cardId: inst.cardId,
      cardName: spec.name,
      cardType: spec.cardType,
      archetype: spec.archetype,
      upgraded: !!inst.upgraded,
      exhaust: true,
      x: c.player.x,
      y: c.player.y,
      fromX: c.player.x,
      fromY: c.player.y,
    });
  } else {
    executeCardEffects(W, spec, { depth: 0, powerEntry, inst, anchorPos, slotIndex: idx });
    // Multicast (stat) – one free extra execution
    if (W.rng.deck.chance(getStat(W, 'multicastChancePct'))) {
      W.pushVfx({ kind: 'multicast', x: c.player.x, y: c.player.y, cardId: inst.cardId, cardName: spec.name });
      executeCardEffects(W, spec, { depth: 1, powerEntry, inst, anchorPos, slotIndex: idx, echo: true });
    }
  }
  if (isPower) refreshStats(W);

  if (exhausts) {
    triggerOnExhaustedHook(W, inst, spec, anchorPos);
    W.fire('onExhaust', { card: inst, spec, from: 'cast' });
  }

  // Global cast triggers & cycle counters
  const payload = { card: inst, spec, cardType: spec.cardType, archetype: spec.archetype };
  if (!isStatus) {
    if (spec.cardType === CARD_TYPES.ATTACK && ds.counters) ds.counters.attacksThisCycle += 1;
    W.fire('onCardCast', payload);
    if (spec.cardType === CARD_TYPES.ATTACK) W.fire('onAttackCast', payload);
    else if (spec.cardType === CARD_TYPES.SKILL) W.fire('onSkillCast', payload);
    else if (isPower) W.fire('onPowerCast', payload);
  }

  // Echo: shadow copies without consuming energy (non-status only)
  // Each queued echo grants exactly one shadow copy of the next non-status card.
  if (echoAvailable > 0 && ds.echoQueue > 0 && W.rt.echoDepth < MAX_RECURSION_DEPTH) {
    ds.echoQueue -= 1;
    W.rt.echoDepth += 1;
    try {
      W.emitFlight({ kind: 'echo', uid: inst.uid, cardId: inst.cardId, cardName: spec.name, cardType: spec.cardType, archetype: spec.archetype, slotIndex: idx, upgraded: inst.upgraded });
      W.pushVfx({ kind: 'echo', x: c.player.x, y: c.player.y, cardId: inst.cardId });
      W.state.run.report.echoes = (W.state.run.report.echoes || 0) + 1;
      executeCardEffects(W, spec, { depth: W.rt.echoDepth, powerEntry, inst, anchorPos, slotIndex: idx, echo: true });
      if (isPower) refreshStats(W);
    } finally {
      W.rt.echoDepth -= 1;
    }
  }

  // Emergency recovery floor check + refill emptied slots
  ensureEmergencyRecover(W);
  refillHand(W);
}

function pushRecentCard(W, evt) {
  const list = W.state.run.recentCardEvents;
  list.push({ ...evt, t: Math.round((W.state.combat.time || 0) * 100) / 100 });
  if (list.length > 12) list.splice(0, list.length - 12);
}

// ---------------------------------------------------------------------------------------------
// Banish & Recover + Bidirectional Hooks + Smart Fuel Priority
// ---------------------------------------------------------------------------------------------
function pushToExhaustPile(W, inst, spec) {
  const ds = W.state.combat.deckState;
  const rec = spec && typeof spec.recoverSec === 'number' && spec.recoverSec > 0 ? spec.recoverSec : null;
  ds.exhaustPile.push({
    ...inst,
    recoverTotal: rec,
    recoverRemaining: rec,
  });
  W.state.run.report.exhausts += 1;
  if (ds.counters) ds.counters.exhausts += 1;
}

function triggerOnExhaustedHook(W, inst, spec, anchorPos) {
  if (!spec || !Array.isArray(spec.onExhausted) || spec.onExhausted.length === 0) return;
  if ((W.rt.hookDepth || 0) >= MAX_RECURSION_DEPTH) return;
  W.rt.hookDepth = (W.rt.hookDepth || 0) + 1;
  try {
    if (W.emitPulse) {
      W.emitPulse({ sourceKind: 'card', sourceId: inst.cardId, name: spec.name, label: `${spec.name} · 消耗触发`, event: 'onExhausted' });
    }
    W.pushVfx({
      kind: 'card_cast',
      cardId: inst.cardId,
      cardName: spec.name,
      cardType: spec.cardType,
      archetype: spec.archetype,
      upgraded: !!inst.upgraded,
      hookKind: 'onExhausted',
      x: anchorPos.x,
      y: anchorPos.y,
      fromX: anchorPos.x,
      fromY: anchorPos.y,
    });
    executeEffectsList(W, spec.onExhausted, spec, { depth: W.rt.hookDepth, inst, anchorPos, hookKind: 'onExhausted' });
  } finally {
    W.rt.hookDepth -= 1;
  }
}

function triggerOnDiscardedHook(W, inst, spec, anchorPos) {
  if (!spec || !Array.isArray(spec.onDiscarded) || spec.onDiscarded.length === 0) return;
  if ((W.rt.hookDepth || 0) >= MAX_RECURSION_DEPTH) return;
  W.rt.hookDepth = (W.rt.hookDepth || 0) + 1;
  try {
    if (W.emitPulse) {
      W.emitPulse({ sourceKind: 'card', sourceId: inst.cardId, name: spec.name, label: `${spec.name} · 弃牌触发`, event: 'onDiscarded' });
    }
    W.pushVfx({
      kind: 'card_cast',
      cardId: inst.cardId,
      cardName: spec.name,
      cardType: spec.cardType,
      archetype: spec.archetype,
      upgraded: !!inst.upgraded,
      hookKind: 'onDiscarded',
      x: anchorPos.x,
      y: anchorPos.y,
      fromX: anchorPos.x,
      fromY: anchorPos.y,
    });
    executeEffectsList(W, spec.onDiscarded, spec, { depth: W.rt.hookDepth, inst, anchorPos, hookKind: 'onDiscarded' });
  } finally {
    W.rt.hookDepth -= 1;
  }
}

function countActiveCycleCards(ds) {
  let n = ds.drawPile.length + ds.discardPile.length;
  for (const s of ds.handSlots) if (s) n += 1;
  return n;
}

function countRealActiveCycleCards(W) {
  const ds = W.state.combat.deckState;
  const isReal = (inst) => {
    const sp = getSpec(W, inst);
    return sp && !sp.derived && sp.cardType !== CARD_TYPES.STATUS && sp.cardType !== CARD_TYPES.POWER;
  };
  let n = 0;
  for (const c of ds.drawPile) if (isReal(c)) n += 1;
  for (const s of ds.handSlots) if (s && isReal(s)) n += 1;
  for (const c of ds.discardPile) if (isReal(c)) n += 1;
  return n;
}

export function ensureEmergencyRecover(W) {
  const c = W.state.combat;
  if (!c || !c.active || !c.deckState) return 0;
  const ds = c.deckState;
  let recovered = 0;
  while (countActiveCycleCards(ds) < EMERGENCY_RECOVER_FLOOR) {
    let bestIdx = -1;
    let bestRem = Infinity;
    for (let i = 0; i < ds.exhaustPile.length; i += 1) {
      const ex = ds.exhaustPile[i];
      if (ex && ex.recoverRemaining != null && ex.recoverRemaining < bestRem) {
        bestRem = ex.recoverRemaining;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const [card] = ds.exhaustPile.splice(bestIdx, 1);
    const clean = cloneInst(card);
    const spec = getSpec(W, clean);
    ds.drawPile.unshift(clean);
    if (ds.counters) ds.counters.recovers += 1;
    recovered += 1;
    flight(W, 'recover', clean, { from: 'exhaust', to: 'draw', emergency: true });
    if (W.emitPulse) {
      W.emitPulse({ sourceKind: 'recover', sourceId: clean.cardId, name: spec ? spec.name : clean.cardId, label: `余烬回流 · ${spec ? spec.name : clean.cardId}`, event: 'onRecover' });
    }
    W.toast({ kind: 'recover', title: '余烬回流', text: `【${spec ? spec.name : clean.cardId}】紧急回归抽牌堆` });
    W.fire('onRecover', { card: clean, spec, emergency: true });
  }
  return recovered;
}

export function tickExhaustRecovery(W, dt) {
  const c = W.state.combat;
  if (!c || !c.active || !c.deckState) return;
  const ds = c.deckState;
  const rate = 1 + Math.max(-0.5, getStat(W, 'cdHastePct'));
  const ready = [];
  for (let i = ds.exhaustPile.length - 1; i >= 0; i -= 1) {
    const ex = ds.exhaustPile[i];
    if (!ex || ex.recoverRemaining == null) continue;
    ex.recoverRemaining -= dt * rate;
    if (ex.recoverRemaining <= 0) {
      ds.exhaustPile.splice(i, 1);
      ready.push(ex);
    }
  }
  for (const card of ready) {
    const clean = cloneInst(card);
    const spec = getSpec(W, clean);
    ds.discardPile.push(clean);
    if (ds.counters) ds.counters.recovers += 1;
    flight(W, 'recover', clean, { from: 'exhaust', to: 'discard' });
    if (W.emitPulse) {
      W.emitPulse({ sourceKind: 'recover', sourceId: clean.cardId, name: spec ? spec.name : clean.cardId, label: `${spec ? spec.name : clean.cardId} 余烬回归`, event: 'onRecover' });
    }
    W.fire('onRecover', { card: clean, spec, emergency: false });
    if (!c.active) return;
  }
  ensureEmergencyRecover(W);
}

// Smart Fuel Priority:
// exhaustOther: status > has onExhausted > derived > starter (if realActive > 3) > non-manual non-power (if realActive > 3)
function pickExhaustCandidates(W, count) {
  const ds = W.state.combat.deckState;
  let realActive = countRealActiveCycleCards(W);
  const cands = [];
  ds.handSlots.forEach((s, i) => {
    if (!s) return;
    const sp = getSpec(W, s);
    if (!sp) return;
    const isStatus = sp.cardType === CARD_TYPES.STATUS;
    const hasHook = Array.isArray(sp.onExhausted) && sp.onExhausted.length > 0;
    const isDerived = Boolean(sp.derived);
    const isStarter = sp.rarity === 'starter';
    const isProtected = sp.manual || sp.cardType === CARD_TYPES.POWER;
    let tier = 99;
    let needsFloor = false;
    if (isStatus) tier = 1;
    else if (hasHook) tier = 2;
    else if (isDerived) tier = 3;
    else if (isStarter) { tier = 4; needsFloor = true; }
    else if (!isProtected) { tier = 5; needsFloor = true; }
    if (tier >= 99) return;
    const ratio = s.cost > 0 ? s.energy / s.cost : 1;
    const isReal = !isDerived && !isStatus && sp.cardType !== CARD_TYPES.POWER;
    cands.push({ s, i, tier, ratio, needsFloor, isReal });
  });
  cands.sort((a, b) => a.tier - b.tier || a.ratio - b.ratio || a.i - b.i);
  const picked = [];
  for (const cand of cands) {
    if (picked.length >= count) break;
    if (cand.needsFloor && realActive <= MIN_ACTIVE_CYCLE_CARDS) continue;
    picked.push(cand);
    if (cand.isReal) realActive -= 1;
  }
  return picked;
}

// discardOther: has onDiscarded > status > least charged non-manual (> fallback manual)
function pickDiscardCandidates(W, count) {
  const ds = W.state.combat.deckState;
  const cands = [];
  ds.handSlots.forEach((s, i) => {
    if (!s) return;
    const sp = getSpec(W, s);
    const hasHook = sp && Array.isArray(sp.onDiscarded) && sp.onDiscarded.length > 0;
    const isStatus = sp && sp.cardType === CARD_TYPES.STATUS;
    const isManual = Boolean(sp && sp.manual);
    let tier = 3;
    if (hasHook) tier = 1;
    else if (isStatus) tier = 2;
    else if (isManual) tier = 4;
    const ratio = s.cost > 0 ? s.energy / s.cost : 1;
    cands.push({ s, i, tier, ratio });
  });
  cands.sort((a, b) => a.tier - b.tier || a.ratio - b.ratio || a.i - b.i);
  return cands.slice(0, count);
}

export function exhaustFromHand(W, idx, reason = 'effect') {
  const c = W.state.combat;
  const ds = c.deckState;
  const s = ds.handSlots[idx];
  if (!s) return null;
  ds.handSlots[idx] = null;
  const inst = cloneInst(s);
  const spec = getSpec(W, inst);
  pushToExhaustPile(W, inst, spec);
  flight(W, 'exhaust', inst, { slotIndex: idx, to: 'exhaust', reason });
  triggerOnExhaustedHook(W, inst, spec, { x: c.player.x, y: c.player.y });
  W.fire('onExhaust', { card: inst, spec, from: 'hand' });
  ensureEmergencyRecover(W);
  return inst;
}

export function discardFromHand(W, idx, reason = 'effect') {
  const c = W.state.combat;
  const ds = c.deckState;
  const s = ds.handSlots[idx];
  if (!s) return null;
  ds.handSlots[idx] = null;
  const inst = cloneInst(s);
  const spec = getSpec(W, inst);
  ds.discardPile.push(inst);
  flight(W, 'discard', inst, { slotIndex: idx, to: 'discard', reason });
  triggerOnDiscardedHook(W, inst, spec, { x: c.player.x, y: c.player.y });
  W.fire('onDiscard', { card: inst, spec });
  return inst;
}

export function deriveCards(W, cardId, count, destination = 'hand', upgraded = false) {
  const c = W.state.combat;
  if (!c || !c.deckState || !cardDef(W, cardId)) return 0;
  const ds = c.deckState;
  const n = Math.max(0, Math.min(10, Math.round(count)));
  for (let k = 0; k < n; k += 1) {
    const inst = { uid: nextId(W, 'dv'), cardId, upgraded, temp: true };
    if (destination === 'hand') {
      const empty = ds.handSlots.findIndex((s) => !s);
      if (empty >= 0) {
        ds.handSlots[empty] = makeSlot(W, inst, 0);
        flight(W, 'derive', inst, { slotIndex: empty, to: 'hand' });
        continue;
      }
      ds.drawPile.unshift(inst);
      flight(W, 'derive', inst, { to: 'draw' });
    } else if (destination === 'discard') {
      ds.discardPile.push(inst);
      flight(W, 'derive', inst, { to: 'discard' });
    } else {
      ds.drawPile.unshift(inst);
      flight(W, 'derive', inst, { to: 'draw' });
    }
  }
  return n;
}

export function addStatusCardsToDiscard(W, cardId, count = 1, source = '') {
  const c = W.state.combat;
  if (!c || !c.deckState || !cardDef(W, cardId)) return 0;
  const n = Math.max(0, Math.min(5, Math.round(count)));
  for (let k = 0; k < n; k += 1) {
    const inst = { uid: nextId(W, 'st'), cardId, upgraded: false, temp: true };
    c.deckState.discardPile.push(inst);
    flight(W, 'status', inst, { to: 'discard', source });
  }
  if (n > 0) {
    const def = cardDef(W, cardId);
    W.pushVfx({ kind: 'status_inject', x: c.player.x, y: c.player.y, cardId, count: n });
    W.toast({ kind: 'status', title: '状态牌污染', text: `【${def.name}】×${n} 被塞入弃牌堆` });
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// Card effect execution (14 effect types)
// ---------------------------------------------------------------------------------------------
function resolveAnchor(W, effect, ctx) {
  const c = W.state.combat;
  const anchor = effect.anchor || (effect.radius ? 'self' : 'nearest');
  if (anchor === 'self') return { x: c.player.x, y: c.player.y, target: null };
  if (anchor === 'hitTarget') {
    const t = W.rt.lastHitTargetId ? c.enemies.find((e) => e.id === W.rt.lastHitTargetId && !e.dead) : null;
    if (t) return { x: t.x, y: t.y, target: t };
  }
  const near = findNearestEnemy(W, c.player.x, c.player.y, 900);
  if (near) return { x: near.x, y: near.y, target: near };
  return null;
  // ctx unused
}

export function getCounterValue(W, counterName) {
  const c = W.state.combat;
  const ds = c && c.deckState;
  if (!ds) return 0;
  if (counterName === 'activeSummons') return Array.isArray(c.constructs) ? c.constructs.length : 0;
  if (counterName === 'shuffles') return ds.shuffleCount || 0;
  const cnt = ds.counters || {};
  return Number(cnt[counterName]) || 0;
}

function effectDamage(W, effect, ctx) {
  const c = W.state.combat;
  const anchor = resolveAnchor(W, effect, ctx);
  if (!anchor) return;
  let hits = Math.max(1, Math.round(effect.hits || 1));
  const scale = getStat(W, effect.scaleStat || 'attackPower');
  const rules = W.rt.rules || {};
  let bonusMult = 1;
  if (ctx.spec && ctx.spec.archetype === 'shiv' && rules.shivBonusDmgPct) bonusMult += rules.shivBonusDmgPct;
  let rawBase = scale * (effect.coeff ?? 1) + (effect.flat || 0);
  // Slay-the-Spire Strength: flat base damage added to EVERY hit of `attack` cards before multipliers/crit
  if (ctx.spec && ctx.spec.cardType === CARD_TYPES.ATTACK) {
    const str = getStat(W, 'strength');
    rawBase = rawBase > 0 ? Math.max(1, rawBase + str) : Math.max(0, rawBase + str);
  }
  let baseAmount = rawBase * bonusMult;

  // Per-card kill-growth self damage multiplier (`selfBonusPct`)
  const cardUid = ctx.inst ? ctx.inst.uid : null;
  const cardId = ctx.inst ? ctx.inst.cardId : null;
  const cardGrowth = cardUid && W.state.run && W.state.run.cardKillGrowth && W.state.run.cardKillGrowth[cardUid];
  if (cardGrowth && cardGrowth.selfBonusPct > 0) {
    baseAmount *= 1 + cardGrowth.selfBonusPct;
  }

  // Dynamic counter scaling (`scaleByCounter`)
  if (effect.scaleByCounter && effect.scaleByCounter.counter) {
    const sc = effect.scaleByCounter;
    const rawVal = getCounterValue(W, sc.counter);
    let bonus = rawVal * (sc.per ?? 1);
    if (sc.cap != null) bonus = Math.min(sc.cap, bonus);
    if (sc.mode === 'extraHits') hits += Math.max(0, Math.floor(bonus));
    else if (sc.mode === 'pctDmg') baseAmount *= 1 + Math.max(0, bonus);
    else if (sc.mode === 'flatDmg') baseAmount += Math.max(0, bonus);
  }

  const radius = effect.radius ? effect.radius * (1 + getStat(W, 'areaSizePct')) : 0;
  const track = effect.damageTrack || 'physical';

  const hitTargetPts = [];
  const seenPtIds = new Set();
  let consumeBurst = false;
  let totalHitCount = 0;

  for (let h = 0; h < hits; h += 1) {
    let targets;
    if (radius) {
      targets = enemiesInRadius(W, anchor.x, anchor.y, radius);
      targets.sort((a, b) => (a.x - anchor.x) ** 2 + (a.y - anchor.y) ** 2 - ((b.x - anchor.x) ** 2 + (b.y - anchor.y) ** 2));
      if (effect.maxTargets) targets = targets.slice(0, effect.maxTargets);
    } else {
      let t = anchor.target && !anchor.target.dead ? anchor.target : findNearestEnemy(W, c.player.x, c.player.y, 900);
      targets = t ? [t] : [];
      if (effect.maxTargets && effect.maxTargets > 1) {
        const ex = new Set(targets.map((e) => e.id));
        while (targets.length < effect.maxTargets) {
          const n = findNearestEnemy(W, anchor.x, anchor.y, 400, ex);
          if (!n) break;
          ex.add(n.id);
          targets.push(n);
        }
      }
    }
    for (const t of targets) {
      if (!seenPtIds.has(t.id) && hitTargetPts.length < 14) {
        seenPtIds.add(t.id);
        hitTargetPts.push({ x: t.x, y: t.y });
      }
      totalHitCount += 1;
      let amount = baseAmount;
      if (effect.bonusIfStatus && statusStacks(t, effect.bonusIfStatus.id) > 0) {
        amount += scale * (effect.bonusIfStatus.coeff || 0);
      }
      let consumeExtra = 0;
      if (effect.consumeStatus) {
        const st = statusStacks(t, effect.consumeStatus.id);
        if (st > 0) {
          consumeExtra = st * scale * (effect.consumeStatus.coeffPerStack || 0);
          consumeBurst = true;
          delete t.statuses[effect.consumeStatus.id];
        }
      }
      if (effect.status && effect.status.id) applyStatus(W, t, effect.status.id, effect.status.stacks || 1);
      dealDamage(W, t, { amount, track, kind: 'skill', source: cardId || 'card', sourceCardUid: cardUid, sourceCardId: cardId, fromX: c.player.x, fromY: c.player.y });
      if (consumeExtra > 0 && !t.dead) {
        dealDamage(W, t, { amount: consumeExtra, track: 'true', kind: 'skill', canCrit: false, source: cardId || 'card', sourceCardUid: cardUid, sourceCardId: cardId, fromX: c.player.x, fromY: c.player.y });
      }
    }
  }

  if (!ctx._cardVfxDone) {
    ctx._cardVfxDone = true;
    W.pushVfx({
      kind: radius ? 'card_aoe' : 'card_hit',
      x: anchor.x,
      y: anchor.y,
      fromX: c.player.x,
      fromY: c.player.y,
      r: radius || 0,
      track,
      cardId: ctx.inst ? ctx.inst.cardId : undefined,
      cardName: ctx.spec ? ctx.spec.name : undefined,
      cardType: ctx.spec ? ctx.spec.cardType : undefined,
      archetype: ctx.spec ? ctx.spec.archetype : undefined,
      upgraded: ctx.inst ? !!ctx.inst.upgraded : false,
      manual: Boolean(ctx.spec && ctx.spec.manual),
      exhaust: Boolean(ctx.spec && ctx.spec.exhaust),
      echo: !!ctx.echo,
      hookKind: ctx.hookKind || null,
      castAnchor: ctx.spec ? ctx.spec.castAnchor : undefined,
      hits,
      hitCount: totalHitCount,
      targets: hitTargetPts,
      consumeBurst,
    });
  }
}

function effectSummon(W, effect, ctx) {
  const c = W.state.combat;
  const rules = W.rt.rules || {};
  const count = Math.max(1, Math.round(effect.count || 1));
  const kind = effect.summonKind || 'hunter';
  const duration = (effect.durationSec || 10) * (1 + getStat(W, 'summonDurationPct'));
  const maxCount = (effect.maxCount || 6) + (rules.extraConstructCap || 0);
  const defaults = {
    hunter: { intervalSec: 0.8, rangePx: 260, scaleStat: 'spellPower', coeff: 0.8 },
    turret: { intervalSec: 0.8, rangePx: 330, scaleStat: 'spellPower', coeff: 0.9 },
    orbit_shield: { intervalSec: 0, rangePx: 64, scaleStat: 'spellPower', coeff: 0 },
    orbit_blade: { intervalSec: 0.45, rangePx: 84, scaleStat: 'attackPower', coeff: 0.8 },
  }[kind] || { intervalSec: 0.8, rangePx: 260, scaleStat: 'spellPower', coeff: 0.8 };
  const spawnPoints = [];
  for (let k = 0; k < count; k += 1) {
    const ang = W.rng.combat.range(0, Math.PI * 2);
    const orbitR = effect.rangePx || defaults.rangePx;
    const isOrbit = kind === 'orbit_shield' || kind === 'orbit_blade';
    const cons = {
      id: nextId(W, 'k'),
      kind,
      sourceCardId: ctx.inst ? ctx.inst.cardId : null,
      sourceCardUid: ctx.inst ? ctx.inst.uid : null,
      x: c.player.x + Math.cos(ang) * (isOrbit ? orbitR : 40),
      y: c.player.y + Math.sin(ang) * (isOrbit ? orbitR : 40),
      r: kind === 'turret' ? 14 : kind === 'hunter' ? 11 : 10,
      angle: ang,
      orbitR,
      remaining: duration,
      duration,
      intervalSec: effect.intervalSec || defaults.intervalSec,
      cd: 0.2 + k * 0.1,
      rangePx: isOrbit ? orbitR : effect.rangePx || defaults.rangePx,
      scaleStat: effect.scaleStat || defaults.scaleStat,
      coeff: effect.coeff ?? defaults.coeff,
      blockCount: kind === 'orbit_shield' ? effect.blockCount || 3 : 0,
      hitCd: {},
      targetId: null,
    };
    spawnPoints.push({ x: cons.x, y: cons.y });
    c.constructs.push(cons);
    // Enforce maxCount per kind: drop oldest
    const same = c.constructs.filter((x) => x.kind === kind);
    if (same.length > maxCount) {
      const drop = same.slice(0, same.length - maxCount).map((x) => x.id);
      c.constructs = c.constructs.filter((x) => !drop.includes(x.id));
    }
  }
  // re-distribute orbit angles evenly
  for (const okind of ['orbit_shield', 'orbit_blade']) {
    const list = c.constructs.filter((x) => x.kind === okind);
    list.forEach((x, i) => {
      x.angle = (Math.PI * 2 * i) / list.length + (list[0] ? list[0].angle : 0) * 0;
    });
  }
  if (c.deckState && c.deckState.counters) c.deckState.counters.activeSummons = c.constructs.length;
  W.pushVfx({
    kind: 'summon',
    x: c.player.x,
    y: c.player.y,
    summonKind: kind,
    count,
    cardId: ctx.inst ? ctx.inst.cardId : undefined,
    cardName: ctx.spec ? ctx.spec.name : undefined,
    spawnPoints,
  });
}

function effectApplyPower(W, effect, ctx) {
  const ds = W.state.combat.deckState;
  const entry = ctx.powerEntry;
  if (entry && !ctx.echo && entry.powerId === (entry.cardId)) {
    // first application from the power card itself: fill it in
    entry.powerId = effect.powerId || entry.powerId;
    entry.name = effect.name || entry.name;
    entry.modifiers = effect.modifiers ? effect.modifiers.slice() : [];
    entry.triggers = effect.triggers ? effect.triggers.slice() : [];
    entry.rules = effect.rules || null;
    return;
  }
  const pid = effect.powerId || (ctx.inst ? ctx.inst.cardId : 'power');
  const existing = ds.activePowers.find((p) => p.powerId === pid);
  if (existing) {
    existing.stacks = (existing.stacks || 1) + 1;
  } else {
    ds.activePowers.push({
      uid: ctx.inst ? `${ctx.inst.uid}_p${ds.activePowers.length}` : nextId(W, 'pw'),
      cardId: ctx.inst ? ctx.inst.cardId : null,
      upgraded: ctx.inst ? !!ctx.inst.upgraded : false,
      name: effect.name || pid,
      powerId: pid,
      modifiers: effect.modifiers ? effect.modifiers.slice() : [],
      triggers: effect.triggers ? effect.triggers.slice() : [],
      rules: effect.rules || null,
      stacks: 1,
    });
  }
  refreshStats(W);
}

function effectMultiplyStatus(W, effect, ctx) {
  const c = W.state.combat;
  const anchor = resolveAnchor(W, effect, ctx);
  if (!anchor) return;
  const statusId = effect.statusId;
  if (!statusId) return;
  const mult = Math.max(1, Number(effect.mult) || 2);
  const radius = effect.radius ? effect.radius * (1 + getStat(W, 'areaSizePct')) : 0;
  const targets = radius
    ? enemiesInRadius(W, anchor.x, anchor.y, radius)
    : (anchor.target && !anchor.target.dead ? [anchor.target] : []);
  const def = STATUS_DEFS[statusId] || { durationSec: 4, maxStacks: 40 };
  const cap = Math.max(def.maxStacks * 3, 120);
  let affected = 0;
  const affectedPoints = [];
  for (const t of targets) {
    const st = t.statuses && t.statuses[statusId];
    if (!st || !(st.stacks > 0)) continue;
    st.stacks = Math.min(cap, Math.round(st.stacks * mult));
    st.t = Math.max(st.t, def.durationSec);
    affected += 1;
    if (affectedPoints.length < 14) affectedPoints.push({ x: t.x, y: t.y });
  }
  if (!ctx._cardVfxDone) {
    ctx._cardVfxDone = true;
    W.pushVfx({
      kind: 'status_catalyst',
      x: anchor.x,
      y: anchor.y,
      fromX: c.player.x,
      fromY: c.player.y,
      r: radius || 120,
      track: 'magic',
      statusId,
      mult,
      affected,
      targets: affectedPoints,
      cardId: ctx.inst ? ctx.inst.cardId : undefined,
      cardName: ctx.spec ? ctx.spec.name : undefined,
    });
  }
  if (affected > 0 && W.emitPulse) {
    W.emitPulse({
      sourceKind: 'card',
      sourceId: ctx.inst ? ctx.inst.cardId : 'multiplyStatus',
      name: ctx.spec ? ctx.spec.name : '状态催化',
      label: `${ctx.spec ? ctx.spec.name : '催化'} ×${mult}（${affected}目标）`,
      event: 'multiplyStatus',
    });
  }
}

export function executeCardEffects(W, spec, ctx) {
  if (!spec || ctx.depth > MAX_RECURSION_DEPTH) return;
  const c = W.state.combat;
  const effects = spec.effects || [];
  const hasDamage = effects.some((e) => e && e.type === 'damage');
  const hasCatalyst = effects.some((e) => e && e.type === 'multiplyStatus');
  if (c && c.player && !hasDamage && !hasCatalyst) {
    W.pushVfx({
      kind: 'card_cast',
      cardId: ctx.inst ? ctx.inst.cardId : spec.id,
      cardName: spec.name,
      cardType: spec.cardType,
      archetype: spec.archetype,
      upgraded: ctx.inst ? !!ctx.inst.upgraded : false,
      manual: !!spec.manual,
      exhaust: !!spec.exhaust,
      echo: !!ctx.echo,
      x: c.player.x,
      y: c.player.y,
      fromX: c.player.x,
      fromY: c.player.y,
    });
  }
  executeEffectsList(W, effects, spec, ctx);
}

export function executeEffectsList(W, effects, spec, ctx) {
  if (!effects || !effects.length || ctx.depth > MAX_RECURSION_DEPTH) return;
  const c = W.state.combat;
  const ds = c.deckState;
  const run = W.state.run;
  ctx.spec = spec;
  for (const effect of effects) {
    if (!c.active) return;
    switch (effect.type) {
      case 'damage':
        effectDamage(W, effect, ctx);
        break;
      case 'shield': {
        const rawAmt = (effect.amount || 0) + (effect.scaleStat ? getStat(W, effect.scaleStat) * (effect.coeff || 0) : 0);
        // Slay-the-Spire Dexterity: flat base shield added to every shield CardEffect before shieldGainPct
        const amt = Math.max(0, rawAmt + getStat(W, 'dexterity'));
        addShield(W, amt, { source: spec ? spec.id : 'effect' });
        break;
      }
      case 'heal': {
        const amt = (effect.amount || 0) + (effect.pctMaxHp || 0) * run.maxHp;
        healPlayer(W, amt, spec ? spec.id : 'effect');
        break;
      }
      case 'summon':
        effectSummon(W, effect, ctx);
        break;
      case 'chargeAll': {
        const amt = effect.amount || 0;
        for (const s of ds.handSlots) {
          if (!s) continue;
          if (s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += amt;
        }
        W.pushVfx({ kind: 'charge_all', x: c.player.x, y: c.player.y, amount: amt });
        break;
      }
      case 'drawBoost': {
        ds.drawBoost.count += Math.max(1, Math.round(effect.count || 1));
        ds.drawBoost.pct = Math.max(ds.drawBoost.pct, effect.freeChargePct ?? 0.25);
        // Accelerated draw: already-held cards in hand also get a small nudge
        for (const s of ds.handSlots) {
          if (!s) continue;
          if (s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += s.cost * (effect.freeChargePct ?? 0.25) * 0.25;
        }
        break;
      }
      case 'discardOther': {
        const picks = pickDiscardCandidates(W, Math.max(1, effect.count || 1));
        for (const { i } of picks) {
          const inst = discardFromHand(W, i, spec ? spec.id : 'discard');
          if (!inst) continue;
          if (effect.bonusShield) addShield(W, effect.bonusShield, { source: spec ? spec.id : 'discard' });
          if (effect.bonusChargeAll) {
            for (const s of ds.handSlots) {
              if (s && s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += effect.bonusChargeAll;
            }
          }
          if (effect.bonusDamageCoeff) {
            const r = 160 * (1 + getStat(W, 'areaSizePct'));
            const amt = getStat(W, 'attackPower') * effect.bonusDamageCoeff;
            for (const e of enemiesInRadius(W, c.player.x, c.player.y, r)) dealDamage(W, e, { amount: amt, track: 'physical', kind: 'skill' });
            W.pushVfx({ kind: 'card_aoe', x: c.player.x, y: c.player.y, r, track: 'physical', cardId: spec ? spec.id : undefined });
          }
        }
        break;
      }
      case 'exhaustOther': {
        const want = Math.max(1, effect.count || 1);
        const picks = pickExhaustCandidates(W, want);
        let done = 0;
        for (const { i } of picks) {
          if (exhaustFromHand(W, i, spec ? spec.id : 'exhaust')) {
            done += 1;
            if (effect.bonusShield) addShield(W, effect.bonusShield, { source: spec ? spec.id : 'exhaust' });
            if (effect.bonusChargeAll) {
              for (const s of ds.handSlots) {
                if (s && s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += effect.bonusChargeAll;
              }
            }
          }
        }
        // Fallback: purge status cards lurking in discard pile
        if (done < want && effect.preferStatus !== false) {
          for (let k = ds.discardPile.length - 1; k >= 0 && done < want; k -= 1) {
            const inst = ds.discardPile[k];
            const sp = getSpec(W, inst);
            if (sp && sp.cardType === CARD_TYPES.STATUS) {
              ds.discardPile.splice(k, 1);
              pushToExhaustPile(W, inst, sp);
              flight(W, 'exhaust', inst, { from: 'discard', to: 'exhaust' });
              triggerOnExhaustedHook(W, inst, sp, { x: c.player.x, y: c.player.y });
              W.fire('onExhaust', { card: inst, spec: sp, from: 'discard' });
              done += 1;
              if (effect.bonusShield) addShield(W, effect.bonusShield, { source: spec ? spec.id : 'exhaust' });
              if (effect.bonusChargeAll) {
                for (const s of ds.handSlots) {
                  if (s && s.readyState !== 'manual_ready' && s.readyState !== 'waiting_target') s.energy += effect.bonusChargeAll;
                }
              }
            }
          }
        }
        break;
      }
      case 'derive':
        deriveCards(W, effect.cardId, effect.count || 1, effect.destination || 'hand', !!effect.upgraded);
        break;
      case 'echoNext':
        ds.echoQueue = Math.min(MAX_RECURSION_DEPTH, ds.echoQueue + Math.max(1, Math.round(effect.count || 1)));
        W.pushVfx({ kind: 'echo_ready', x: c.player.x, y: c.player.y, count: ds.echoQueue });
        break;
      case 'applyPower':
        effectApplyPower(W, effect, ctx);
        break;
      case 'buff': {
        const mods = (effect.modifiers || []).slice();
        const dur = effect.durationSec || 5;
        const name = effect.name || (spec ? spec.name : '增益');
        const sourceId = effect.sourceId || effect.buffId || (spec ? `${spec.id}:${name}` : `buff:${name}`);
        const summary = effect.summary || formatBuffSummary(mods);
        if (!W.rt.buffs) W.rt.buffs = [];
        const existing = W.rt.buffs.find((b) => b.sourceId === sourceId);
        if (existing) {
          existing.name = name;
          existing.remaining = Math.max(existing.remaining, dur);
          existing.duration = Math.max(existing.duration, dur);
          existing.modifiers = mods;
          existing.summary = summary;
        } else {
          W.rt.buffs.push({
            id: nextId(W, 'b'),
            sourceId,
            sourceCardId: spec ? spec.id : null,
            name,
            remaining: dur,
            duration: dur,
            modifiers: mods,
            summary,
          });
        }
        syncActiveBuffs(W);
        refreshStats(W);
        W.pushVfx({ kind: 'buff', x: c.player.x, y: c.player.y, cardId: spec ? spec.id : undefined });
        break;
      }
      case 'doubleStat': {
        const stat = effect.stat === 'dexterity' ? 'dexterity' : 'strength';
        const cur = Math.max(0, Math.round(getStat(W, stat)));
        W.pushVfx({ kind: 'limit_break', x: c.player.x, y: c.player.y, stat, delta: cur, cardId: spec ? spec.id : undefined });
        if (cur > 0 && ds.counters) {
          if (stat === 'strength') ds.counters.stageStrengthBonus = (ds.counters.stageStrengthBonus || 0) + cur;
          else ds.counters.stageDexterityBonus = (ds.counters.stageDexterityBonus || 0) + cur;
          refreshStats(W);
          if (W.emitPulse) {
            W.emitPulse({
              sourceKind: 'card',
              sourceId: spec ? spec.id : 'doubleStat',
              name: spec ? spec.name : '突破极限',
              label: `${stat === 'strength' ? '力量' : '敏捷'}翻倍 (+${cur})`,
              event: 'doubleStat',
            });
          }
        }
        break;
      }
      case 'addStatusToDiscard':
        addStatusCardsToDiscard(W, effect.cardId, effect.count || 1, spec ? spec.id : 'status');
        break;
      case 'gold':
        grantGold(W, effect.amount || 0, { applyBonus: false });
        W.pushVfx({ kind: 'gold_gain', x: c.player.x, y: c.player.y, amount: effect.amount || 0 });
        break;
      case 'multiplyStatus':
        effectMultiplyStatus(W, effect, ctx);
        break;
      case 'commandSummons':
        commandAllSummons(W, effect.bonusCoeff ?? 1.0, spec ? spec.id : 'commandSummons');
        break;
      default:
        break;
    }
  }
}

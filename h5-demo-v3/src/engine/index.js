// createGameController — headless game controller matching ARCHITECTURE.md §3.2.

import {
  computeXpToNextLevel,
  DIFFICULTY_PRESETS,
  MIN_DECK_SIZE_FOR_REMOVE,
  ARENA_WIDTH,
  ARENA_HEIGHT,
  PORTAL_STATES,
  resolveCardSpec,
} from '../core/contracts.js';
import { createPrngStreams, hashSeed } from './prng.js';
import { computeStats, previewStats } from './stats.js';
import { refreshStats, grantGold, killEnemy, nextId } from './actions.js';
import { createDeckState, processHand, triggerManualCard as deckTriggerManualCard } from './deck.js';
import { fireEvent } from './triggers.js';
import {
  createCombatForStage,
  stepCombat,
  resolvePauseChoice as combatResolvePauseChoice,
  difficultyPreset,
  stageConfigFor,
  grantItem,
  spawnEnemy,
  newCardUid,
  MAX_VFX_PER_FRAME,
} from './combat.js';
import {
  exitStage,
  createEmptyInterwave,
  pickLootCard as iwPickLootCard,
  skipLootCard as iwSkipLootCard,
  pickLootRedItem as iwPickLootRedItem,
  campfireUpgradeCard as iwUpgrade,
  campfireRemoveCard as iwRemove,
  campfireRest as iwRest,
  resolveMysticEvent as iwResolveEvent,
} from './interwave.js';
import { createSaveManager } from './save.js';

export const SCREENS = Object.freeze(['menu', 'lobby', 'combat', 'loot', 'campfire', 'settlement']);

const DEFAULT_SETTINGS = Object.freeze({
  muted: false,
  volume: 0.7,
  speed: 1,
  autoMoveDefault: false,
  autoCastManual: false,
  showDamageNumbers: true,
  screenShake: true,
  reducedMotion: false,
});

function toMap(list) {
  const m = {};
  for (const e of list || []) if (e && e.id) m[e.id] = e;
  return m;
}

/** Normalizes a (possibly partial / late) data registry so the engine never crashes. */
export function normalizeData(data) {
  const d = data || {};
  const out = {
    heroes: d.heroes || [],
    weapons: d.weapons || [],
    cards: d.cards || [],
    items: d.items || [],
    enemies: d.enemies || [],
    affixes: d.affixes || [],
    mysticEvents: d.mysticEvents || [],
    interactables: d.interactables || {},
  };
  out.heroMap = d.heroMap || toMap(out.heroes);
  out.weaponMap = d.weaponMap || toMap(out.weapons);
  out.cardMap = d.cardMap || toMap(out.cards);
  out.itemMap = d.itemMap || toMap(out.items);
  out.enemyMap = d.enemyMap || toMap(out.enemies);
  out.affixMap = d.affixMap || toMap(out.affixes);
  out.mysticEventMap = d.mysticEventMap || toMap(out.mysticEvents);
  return out;
}

function emptyReport() {
  return {
    kills: 0,
    elitesKilled: 0,
    bossesKilled: 0,
    damageDealt: 0,
    damageTaken: 0,
    highestHit: 0,
    cardsCast: 0,
    exhausts: 0,
    shuffles: 0,
    echoes: 0,
    goldEarned: 0,
    goldSpent: 0,
    goldConverted: 0,
    chestsOpened: 0,
    itemsCollected: 0,
    cardsAcquired: 0,
    stagesCleared: 0,
    timeSec: 0,
  };
}

function inactiveCombat(settings, prev) {
  return {
    active: false,
    paused: false,
    speed: (prev && prev.speed) || settings.speed || 1,
    autoMove: prev && prev.autoMove != null ? prev.autoMove : !!settings.autoMoveDefault,
    arenaW: ARENA_WIDTH,
    arenaH: ARENA_HEIGHT,
    stage: 0,
    time: 0,
    difficultyCoeff: 1,
    player: null,
    enemies: [],
    projectiles: [],
    constructs: [],
    coins: [],
    interactables: [],
    portal: null,
    telegraphs: [],
    vfxEvents: [],
    cardFlightEvents: [],
    synergyPulses: [],
    pendingPauseChoice: null,
    killsThisStage: 0,
    killGoal: 0,
    bossSpawned: false,
    bossDead: false,
    bossId: null,
    boss: null,
    buffs: [],
    activeBuffs: [],
    prompt: null,
    result: null,
    deckState: createDeckState(),
  };
}

function deepClone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

export function createGameController({ data, storage, nowFn } = {}) {
  const now = typeof nowFn === 'function' ? nowFn : () => Date.now();
  const saves = createSaveManager(storage);
  const listeners = new Set();
  let flightSeq = 0;
  let vfxSeq = 0;
  let pulseSeq = 0;
  let toastSeq = 0;
  let seedCounter = 0;

  const state = {
    screen: 'menu',
    meta: { hasCheckpoint: false, checkpoint: null, history: [], profile: null },
    settings: { ...DEFAULT_SETTINGS },
    lobby: { heroId: null, soulLinkIds: [], difficulty: 1, maxStages: 10 },
    run: null,
    combat: inactiveCombat(DEFAULT_SETTINGS),
    interwave: null,
    settlement: null,
    toasts: [],
    activeModal: null,
  };

  const W = {
    data: normalizeData(data),
    state,
    rng: createPrngStreams(1),
    rt: { triggers: [], rules: {}, triggerState: {}, buffs: [], idSeq: 0, eventDepth: 0, echoDepth: 0, hookDepth: 0, castsThisFrame: 0, readySeq: 0, frameEndVfxId: 0, frameEndFlightId: 0, statsDirty: false },
    fire(event, payload) {
      fireEvent(W, event, payload);
    },
    emitFlight(evt) {
      const c = state.combat;
      if (!c || !c.cardFlightEvents) return;
      flightSeq += 1;
      const e = { id: flightSeq, ts: now(), ...evt };
      if (e.slotIndex != null && e.slot == null) e.slot = e.slotIndex;
      c.cardFlightEvents.push(e);
      if (c.cardFlightEvents.length > 80) c.cardFlightEvents.splice(0, c.cardFlightEvents.length - 80);
    },
    pushVfx(evt) {
      const c = state.combat;
      if (!c || !c.vfxEvents) return;
      if (c.vfxEvents.length >= MAX_VFX_PER_FRAME && evt.kind === 'damage') return;
      vfxSeq += 1;
      const out = { id: vfxSeq, ts: now(), ...evt };
      // Normalize renderer-friendly aliases (value, damageTrack, radius, arcDeg, type)
      if (out.value == null && out.amount != null) out.value = out.amount;
      if (out.damageTrack == null && out.track != null) out.damageTrack = out.track;
      if (out.radius == null && out.r != null) out.radius = out.r;
      if (out.arcDeg == null && out.arc != null) out.arcDeg = Math.round((out.arc * 180) / Math.PI);
      if (out.type == null) {
        if (out.kind === 'melee_arc') out.type = 'slash';
        else if (out.kind === 'card_aoe' || out.kind === 'aoe_burst') out.type = 'aoe';
        else if (out.kind === 'shield_gain') out.type = 'shield';
        else out.type = out.kind;
      }
      c.vfxEvents.push(out);
      if (c.vfxEvents.length > MAX_VFX_PER_FRAME * 1.5) c.vfxEvents.splice(0, c.vfxEvents.length - MAX_VFX_PER_FRAME);
    },
    emitPulse(pulse) {
      const c = state.combat;
      if (!c || !c.synergyPulses) return;
      pulseSeq += 1;
      c.synergyPulses.push({
        id: pulseSeq,
        ts: now(),
        t: Math.round((c.time || 0) * 100) / 100,
        ...pulse,
      });
      if (c.synergyPulses.length > 20) c.synergyPulses.splice(0, c.synergyPulses.length - 20);
    },
    toast(t) {
      toastSeq += 1;
      state.toasts.push({ id: toastSeq, ts: now(), ttl: 3.5, life: 3.5, ...t });
      if (state.toasts.length > 6) state.toasts.splice(0, state.toasts.length - 6);
    },
  };

  function notify(reason = 'action') {
    for (const fn of Array.from(listeners)) {
      try {
        fn(state, reason);
      } catch (err) {
        // listener errors must never break the simulation
        if (typeof console !== 'undefined') console.error('[engine] listener error', err);
      }
    }
  }

  function refreshMeta() {
    const cp = saves.loadCheckpoint();
    state.meta.hasCheckpoint = !!cp;
    state.meta.checkpoint = cp
      ? { stage: cp.run.stage, heroId: cp.run.heroId, difficulty: cp.run.difficulty, maxStages: cp.run.maxStages, phase: cp.phase, screen: cp.screen, savedAt: cp.savedAt, level: cp.run.level }
      : null;
    state.meta.history = saves.loadHistory();
    state.meta.profile = saves.loadMetaProfile();
  }

  function defaultHeroId() {
    return (W.data.heroes[0] && W.data.heroes[0].id) || null;
  }

  // -------------------------------------------------------------------------------------------
  // Checkpoints
  // -------------------------------------------------------------------------------------------
  function saveCheckpoint(phase) {
    if (!state.run) return;
    saves.saveCheckpoint({
      phase,
      screen: phase === 'stage_start' ? 'combat' : state.screen,
      savedAt: now(),
      run: deepClone({ ...state.run, statsBreakdown: undefined }),
      interwave: phase === 'stage_start' ? null : deepClone(state.interwave),
      rng: W.rng.serialize(),
      rtIdSeq: W.rt.idSeq,
    });
    refreshMeta();
  }

  function endRun(victory, reason = victory ? 'victory' : 'defeat') {
    const run = state.run;
    if (!run) return;
    run.report.timeSec = Math.round(run.elapsedCombatSec);
    run.report.stagesCleared = victory ? run.maxStages : run.report.stagesCleared;
    if (state.combat) {
      state.combat.active = false;
      state.combat.paused = false;
      state.combat.pendingPauseChoice = null;
    }
    const stats = {
      ...run.report,
      damageDealt: Math.round(run.report.damageDealt),
      damageTaken: Math.round(run.report.damageTaken),
      level: run.level,
      stage: run.stage,
      timeSec: run.report.timeSec,
      deckSize: run.deck.length,
      itemCount: Object.values(run.items).reduce((s, n) => s + n, 0),
    };
    state.settlement = {
      victory: !!victory,
      reason,
      stage: run.stage,
      maxStages: run.maxStages,
      heroId: run.heroId,
      soulLinkIds: run.soulLinkIds.slice(),
      difficulty: run.difficulty,
      seed: run.seed,
      level: run.level,
      stats,
      deck: deepClone(run.deck),
      items: { ...run.items },
      at: now(),
    };
    saves.clearCheckpoint(reason, now());
    saves.pushHistory({
      result: victory ? 'victory' : 'defeat',
      reason,
      heroId: run.heroId,
      soulLinkIds: run.soulLinkIds.slice(),
      stage: run.stage,
      maxStages: run.maxStages,
      difficulty: run.difficulty,
      level: run.level,
      kills: run.report.kills,
      timeSec: run.report.timeSec,
      at: now(),
    });
    const prof = saves.loadMetaProfile();
    prof.totalRuns = (prof.totalRuns || 0) + 1;
    if (victory) prof.wins = (prof.wins || 0) + 1;
    prof.bestStage = Math.max(prof.bestStage || 0, victory ? run.maxStages : run.stage);
    prof.totalKills = (prof.totalKills || 0) + run.report.kills;
    saves.saveMetaProfile(prof);
    state.screen = 'settlement';
    state.activeModal = null;
    refreshMeta();
  }

  function beginStage(stage) {
    const run = state.run;
    run.stage = stage;
    W.rng.reseedForStage(stage);
    run.recentCardEvents = [];
    createCombatForStage(W, stage);
    state.screen = 'combat';
    state.activeModal = null;
  }

  // -------------------------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------------------------
  const api = {
    init() {
      state.settings = saves.loadSettings(DEFAULT_SETTINGS);
      state.combat = inactiveCombat(state.settings, state.combat);
      refreshMeta();
      if (!state.lobby.heroId) state.lobby.heroId = defaultHeroId();
      notify('init');
      return state;
    },

    getState() {
      return state;
    },

    /** Deep-cloned, JSON-safe snapshot (for tests / debugging). */
    getSnapshot() {
      return deepClone(state);
    },

    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Hot-swap data registry (e.g. if data module finished loading late). */
    setData(newData) {
      W.data = normalizeData(newData);
      if (!state.lobby.heroId || !W.data.heroMap[state.lobby.heroId]) state.lobby.heroId = defaultHeroId();
      notify('data');
    },

    getData() {
      return W.data;
    },

    // ---------------- Navigation ----------------
    goToScreen(s) {
      if (!SCREENS.includes(s)) return false;
      if (s === 'combat' && !(state.combat && state.combat.active)) return false;
      if (s === 'lobby' && !state.lobby.heroId) state.lobby.heroId = defaultHeroId();
      state.screen = s;
      notify('screen');
      return true;
    },
    openModal(m) {
      state.activeModal = m;
      notify('modal');
    },
    closeModal() {
      state.activeModal = null;
      notify('modal');
    },
    updateSettings(patch = {}) {
      state.settings = { ...state.settings, ...patch };
      if (patch.speed != null && state.combat) state.combat.speed = patch.speed;
      saves.saveSettings(state.settings);
      if (
        patch.autoCastManual !== undefined &&
        state.screen === 'combat' &&
        state.combat &&
        state.combat.active &&
        !state.combat.paused &&
        !state.combat.pendingPauseChoice
      ) {
        processHand(W);
      }
      notify('settings');
      return state.settings;
    },

    // ---------------- Lobby ----------------
    setLobbyHero(heroId) {
      if (!W.data.heroMap[heroId]) return false;
      state.lobby.heroId = heroId;
      state.lobby.soulLinkIds = state.lobby.soulLinkIds.filter((id) => id !== heroId);
      notify('lobby');
      return true;
    },
    toggleLobbySoulLink(heroId) {
      if (!W.data.heroMap[heroId] || heroId === state.lobby.heroId) return false;
      const list = state.lobby.soulLinkIds;
      const i = list.indexOf(heroId);
      if (i >= 0) list.splice(i, 1);
      else {
        if (list.length >= 2) return false;
        list.push(heroId);
      }
      notify('lobby');
      return true;
    },
    setLobbyDifficulty(d) {
      const v = Math.max(1, Math.min(DIFFICULTY_PRESETS.length, Math.round(Number(d) || 1)));
      state.lobby.difficulty = v;
      notify('lobby');
      return v;
    },
    setLobbyMode(stages) {
      state.lobby.maxStages = Number(stages) === 15 ? 15 : 10;
      notify('lobby');
      return state.lobby.maxStages;
    },
    getLobbyPreview() {
      const lb = state.lobby;
      const hero = W.data.heroMap[lb.heroId || defaultHeroId()];
      if (!hero) return null;
      const weapon = W.data.weaponMap[hero.weaponId] || null;
      const res = previewStats(W.data, hero.id, lb.soulLinkIds);
      return {
        hero,
        weapon,
        talent: hero.talent,
        starterDeck: (hero.starterDeck || []).map((id) => {
          const d = W.data.cardMap[id];
          return d ? { cardId: id, name: d.name, cardType: d.cardType, archetype: d.archetype, energyCost: d.energyCost, manual: Boolean(d.manual), exhaust: Boolean(d.exhaust), innate: Boolean(d.innate), description: d.description } : { cardId: id, name: id };
        }),
        soulLinks: lb.soulLinkIds.map((id) => W.data.heroMap[id]).filter(Boolean).map((h) => ({ heroId: h.id, name: h.name, title: h.title, archetype: h.archetype, talent: h.talent })),
        difficulty: difficultyPreset(lb.difficulty),
        maxStages: lb.maxStages,
        stats: res.stats,
        statsBreakdown: res.statsBreakdown,
        triggers: res.triggers,
      };
    },
    startNewRun(opts = {}) {
      const lb = state.lobby;
      const heroId = opts.heroId || lb.heroId || defaultHeroId();
      const hero = W.data.heroMap[heroId];
      if (!hero) return false;
      seedCounter += 1;
      const seed = opts.seed != null ? opts.seed : lb.seed != null ? lb.seed : hashSeed(now(), seedCounter, Math.floor(Math.random() * 1e9));
      W.rng = createPrngStreams(seed);
      W.rt.idSeq = 0;
      const soulLinkIds = (opts.soulLinkIds || lb.soulLinkIds).filter((id) => id !== heroId && W.data.heroMap[id]).slice(0, 2);
      const run = {
        seed,
        difficulty: opts.difficulty || lb.difficulty || 1,
        maxStages: opts.maxStages || lb.maxStages || 10,
        stage: 1,
        elapsedCombatSec: 0,
        gold: 0,
        goldFrac: 0,
        level: 1,
        xp: 0,
        xpToNext: computeXpToNextLevel(1),
        hp: 0,
        maxHp: 0,
        shield: 0,
        heroId,
        soulLinkIds,
        weaponId: hero.weaponId,
        deck: [],
        items: {},
        cardKillGrowth: {},
        stats: null,
        statsBreakdown: null,
        report: emptyReport(),
        recentCardEvents: [],
        uidSeq: 0,
        seenEvents: [],
      };
      state.run = run;
      run.deck = (hero.starterDeck || []).filter((id) => W.data.cardMap[id]).map((cardId) => ({ uid: newCardUid(W), cardId, upgraded: false }));
      state.combat = inactiveCombat(state.settings, state.combat);
      refreshStats(W);
      run.hp = run.maxHp;
      state.interwave = null;
      state.settlement = null;
      state.toasts = [];
      beginStage(1);
      saveCheckpoint('stage_start');
      notify('run_start');
      return true;
    },
    continueSavedRun() {
      const cp = saves.loadCheckpoint();
      if (!cp) return false;
      state.run = deepClone(cp.run);
      state.run.report = { ...emptyReport(), ...(state.run.report || {}) };
      state.run.recentCardEvents = state.run.recentCardEvents || [];
      state.run.cardKillGrowth = state.run.cardKillGrowth || {};
      W.rng = createPrngStreams(state.run.seed, cp.rng);
      W.rt.idSeq = cp.rtIdSeq || 0;
      state.combat = inactiveCombat(state.settings, state.combat);
      state.settlement = null;
      state.toasts = [];
      const hp = state.run.hp;
      refreshStats(W);
      state.run.hp = Math.min(hp, state.run.maxHp);
      if (cp.phase === 'stage_start') {
        state.interwave = null;
        beginStage(state.run.stage);
      } else {
        state.interwave = cp.interwave || createEmptyInterwave();
        state.screen = cp.screen === 'campfire' ? 'campfire' : 'loot';
      }
      state.lobby.heroId = state.run.heroId;
      state.lobby.soulLinkIds = state.run.soulLinkIds.slice();
      state.lobby.difficulty = state.run.difficulty;
      state.lobby.maxStages = state.run.maxStages;
      notify('continue');
      return true;
    },

    // ---------------- Combat ----------------
    stepFrame(dtSec, input = {}) {
      const c = state.combat;
      if (state.screen !== 'combat' || !c || !c.active) return state;
      // Preserve any events emitted between frames (e.g. direct triggerManualCard() calls)
      // while clearing events already delivered in the previous stepFrame.
      if (!c.paused && !c.pendingPauseChoice) {
        c.vfxEvents = c.vfxEvents.filter((e) => e.id > W.rt.frameEndVfxId);
        c.cardFlightEvents = c.cardFlightEvents.filter((e) => e.id > W.rt.frameEndFlightId);
      }
      const result = stepCombat(W, dtSec, input || {});
      W.rt.frameEndVfxId = vfxSeq;
      W.rt.frameEndFlightId = flightSeq;
      // toast expiry (game time while running)
      const t = now();
      if (!c.paused) {
        const real = Math.max(0, Math.min(0.1, Number(dtSec) || 0));
        for (const ts of state.toasts) ts.life -= real;
        state.toasts = state.toasts.filter((ts) => ts.life > 0 && (t - ts.ts < 8000 || t < ts.ts));
      }
      if (result === 'cleared') {
        const r = exitStage(W);
        if (r === 'victory') endRun(true, 'victory');
        else {
          state.screen = 'loot';
          saveCheckpoint('interwave');
        }
        notify('stage_clear');
        return state;
      }
      if (result === 'defeat') {
        endRun(false, 'defeat');
        notify('defeat');
        return state;
      }
      notify('frame');
      return state;
    },
    togglePause(force) {
      const c = state.combat;
      if (!c || !c.active) return false;
      if (c.pendingPauseChoice) {
        c.paused = true;
        notify('pause');
        return true;
      }
      c.paused = typeof force === 'boolean' ? force : !c.paused;
      notify('pause');
      return c.paused;
    },
    setSpeed(mult) {
      const v = Math.max(0.25, Math.min(3, Number(mult) || 1));
      if (state.combat) state.combat.speed = v;
      state.settings.speed = v;
      saves.saveSettings(state.settings);
      notify('speed');
      return v;
    },
    toggleAutoMove(force) {
      const c = state.combat;
      const v = typeof force === 'boolean' ? force : !(c && c.autoMove);
      if (c) c.autoMove = v;
      notify('automove');
      return v;
    },
    toggleAutoCastManual(forceBool) {
      const next = typeof forceBool === 'boolean' ? forceBool : !state.settings.autoCastManual;
      state.settings.autoCastManual = next;
      saves.saveSettings(state.settings);
      if (
        state.screen === 'combat' &&
        state.combat &&
        state.combat.active &&
        !state.combat.paused &&
        !state.combat.pendingPauseChoice
      ) {
        processHand(W);
      }
      notify('settings');
      return next;
    },
    triggerManualCard(slotIndex) {
      if (state.screen !== 'combat') return false;
      const ok = deckTriggerManualCard(W, slotIndex);
      if (ok) notify('manual_cast');
      return ok;
    },
    resolvePauseChoice(optionIndexOrSkip) {
      const ok = combatResolvePauseChoice(W, optionIndexOrSkip);
      notify('pause_choice');
      return ok;
    },
    abandonRun() {
      if (!state.run) return false;
      endRun(false, 'abandon');
      notify('abandon');
      return true;
    },
    leaveToMainMenu() {
      if (state.combat) {
        state.combat.active = false;
        state.combat.paused = false;
        state.combat.pendingPauseChoice = null;
      }
      state.screen = 'menu';
      state.activeModal = null;
      refreshMeta();
      notify('menu');
      return true;
    },

    // ---------------- Loot & Campfire ----------------
    pickLootCard(entryId, cardId) {
      const ok = iwPickLootCard(W, entryId, cardId);
      if (ok) saveCheckpoint('interwave');
      notify('loot');
      return ok;
    },
    skipLootCard(entryId) {
      const ok = iwSkipLootCard(W, entryId);
      if (ok) saveCheckpoint('interwave');
      notify('loot');
      return ok;
    },
    pickLootRedItem(entryId, itemId) {
      const ok = iwPickLootRedItem(W, entryId, itemId);
      if (ok) saveCheckpoint('interwave');
      notify('loot');
      return ok;
    },
    proceedToCampfire() {
      if (!state.interwave || !state.run) return false;
      state.screen = 'campfire';
      saveCheckpoint('interwave');
      notify('campfire');
      return true;
    },
    campfireUpgradeCard(cardUid) {
      const ok = iwUpgrade(W, cardUid);
      if (ok) saveCheckpoint('interwave');
      notify('campfire');
      return ok;
    },
    campfireRemoveCard(cardUid) {
      const ok = iwRemove(W, cardUid);
      if (ok) saveCheckpoint('interwave');
      notify('campfire');
      return ok;
    },
    campfireRest() {
      const ok = iwRest(W);
      if (ok) saveCheckpoint('interwave');
      notify('campfire');
      return ok;
    },
    canRemoveCard() {
      return !!(state.run && state.run.deck.length > MIN_DECK_SIZE_FOR_REMOVE);
    },
    resolveMysticEvent(choiceId, payload) {
      const ok = iwResolveEvent(W, choiceId, payload);
      if (ok) saveCheckpoint('interwave');
      notify('event');
      return ok;
    },
    startNextStage() {
      const run = state.run;
      if (!run || !state.interwave) return false;
      if (run.stage >= run.maxStages) return false;
      beginStage(run.stage + 1);
      state.interwave = null;
      saveCheckpoint('stage_start');
      notify('stage_start');
      return true;
    },

    // ---------------- Settlement ----------------
    restartSameLineup() {
      const s = state.settlement || state.run;
      if (s) {
        state.lobby.heroId = s.heroId;
        state.lobby.soulLinkIds = (s.soulLinkIds || []).slice();
        state.lobby.difficulty = s.difficulty || state.lobby.difficulty;
        state.lobby.maxStages = s.maxStages || state.lobby.maxStages;
      }
      return api.startNewRun();
    },
    returnToLobby() {
      state.screen = 'lobby';
      state.activeModal = null;
      if (!state.lobby.heroId) state.lobby.heroId = defaultHeroId();
      refreshMeta();
      notify('lobby');
      return true;
    },
    returnToMainMenu() {
      state.screen = 'menu';
      state.activeModal = null;
      refreshMeta();
      notify('menu');
      return true;
    },

    // ---------------- Helpers for UI ----------------
    getCardSpec(cardId, upgraded = false) {
      const d = W.data.cardMap[cardId];
      return d ? resolveCardSpec(d, upgraded) : null;
    },
    getStageConfig(stage) {
      return stageConfigFor(stage || (state.run ? state.run.stage : 1), state.run ? state.run.maxStages : state.lobby.maxStages);
    },
    computeStatsFor(run) {
      return computeStats({ data: W.data, run });
    },

    // ---------------- Debug / test hooks (headless verification) ----------------
    debug: {
      world: () => W,
      addGold(n) {
        if (!state.run) return 0;
        state.run.gold += Math.max(0, Math.round(n));
        notify('debug');
        return state.run.gold;
      },
      grantItem(itemId, count = 1) {
        if (!state.run) return false;
        for (let i = 0; i < count; i += 1) grantItem(W, itemId, 'debug');
        notify('debug');
        return state.run.items[itemId] || 0;
      },
      openPortal() {
        const c = state.combat;
        if (!c || !c.active) return false;
        c.killsThisStage = Math.max(c.killsThisStage, c.killGoal);
        c.portal.state = c.bossId && !c.bossDead ? PORTAL_STATES.SUMMON_READY : PORTAL_STATES.PORTAL_OPEN;
        notify('debug');
        return c.portal.state;
      },
      killAll() {
        const c = state.combat;
        if (!c || !c.active) return 0;
        let n = 0;
        for (const e of c.enemies.slice()) if (!e.dead) { killEnemy(W, e); n += 1; }
        c.enemies = c.enemies.filter((e) => !e.dead);
        notify('debug');
        return n;
      },
      setHp(hp) {
        if (!state.run) return;
        state.run.hp = hp;
        if (state.combat && state.combat.player) state.combat.player.hp = hp;
      },
      teleportPlayer(x, y) {
        const c = state.combat;
        if (c && c.player) { c.player.x = x; c.player.y = y; }
      },
      spawnEnemy(templateId, opts) {
        if (!state.combat || !state.combat.active) return null;
        return spawnEnemy(W, templateId, opts || {});
      },
      addGoldRaw(n) {
        return grantGold(W, n, { applyBonus: false });
      },
      nextId: (p) => nextId(W, p),
    },
  };

  return api;
}

export default createGameController;

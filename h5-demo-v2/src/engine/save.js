/**
 * Four-Domain Isolated Persistence, Brotato-Style Save Timing, Tombstone + Receipt
 * Crash Idempotency, Downgrade Guard, Chain Migration, Missing-Content Refund
 * & 4-Tier Corruption Self-Healing (Doc 17)
 */

import {
  GAME_CONFIG,
  SAVE_DOMAINS,
  ITEM_CATEGORIES,
  SKILL_BOOK_BASE_PRICES,
  clamp,
  canonicalizeJson,
  crc32Hex,
} from '../core/contracts.js';
import { resolveHeroDef, resolveItemDef } from './stats.js';
import {
  validateGridPlacement,
  findFirstFreePlacement,
} from './inventory.js';
import {
  resolveSkillDef,
  isDerivedSkillDef,
  enqueueNewSkill,
  refillEmptySlots,
} from './queue.js';
import {
  STARTER_HERO_IDS,
  createDefaultMetaProfile,
  reconcileAstrolabeLedger,
  buildMetaSettlementReceipt,
  applyMetaSettlementReceipt,
} from './meta.js';

export function createDefaultClientSettings() {
  return {
    audio: {
      masterVolume: 0.8,
      sfxVolume: 0.85,
      uiVolume: 0.75,
      muted: false,
    },
    display: {
      damageTextDensity: 'compact', // 'full' | 'compact' | 'crit_boss'
      screenShake: true,
    },
    gameplay: {
      defaultSpeed: 1,
      defaultAutoMove: true,
    },
    keybindings: {
      moveUp: 'KeyW',
      moveDown: 'KeyS',
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      interactPortal: 'KeyF',
      pauseToggle: 'Space',
      toggleLootList: 'Tab',
      rotateItem: 'KeyR',
    },
  };
}

export function createDefaultRunHistory() {
  return {
    maxEntries: GAME_CONFIG.HISTORY_MAX_ENTRIES,
    entries: [],
  };
}

export function buildDefaultContentManifest(data = null) {
  if (Array.isArray(data?.contentManifest) && data.contentManifest.length > 0) {
    return data.contentManifest;
  }
  const summaryCounts = `${data?.heroes?.length || 0}:${data?.items?.length || 0}:${data?.skills?.length || 0}`;
  return [
    {
      packId: 'core',
      namespace: 'core',
      version: GAME_CONFIG.APP_VERSION,
      contentHash: crc32Hex(summaryCounts),
      gameplayAffecting: true,
    },
  ];
}

// ==================== Storage Adapters (Node Headless Memory + Browser IDB/LocalStorage) ====================

/**
 * Pure in-memory dual-slot ping-pong StorageAdapter for headless Node.js tests & verification.
 */
export function createMemoryStorageAdapter() {
  const store = new Map();
  const corrupted = [];

  function keyOf(domain, slotKey) {
    return `${domain}::${slotKey}`;
  }

  return {
    kind: 'memory',
    async readSlots(domain) {
      return {
        slot_A: store.get(keyOf(domain, 'slot_A')) ?? null,
        slot_B: store.get(keyOf(domain, 'slot_B')) ?? null,
        bak1: store.get(keyOf(domain, 'bak1')) ?? null,
        bak2: store.get(keyOf(domain, 'bak2')) ?? null,
      };
    },
    async writeSlot(domain, slotKey, rawText) {
      if (rawText === null || rawText === undefined) {
        store.delete(keyOf(domain, slotKey));
      } else {
        store.set(keyOf(domain, slotKey), String(rawText));
      }
    },
    async readRaw(domain, slotKey) {
      return store.get(keyOf(domain, slotKey)) ?? null;
    },
    async writeRaw(domain, slotKey, rawText) {
      if (rawText === null || rawText === undefined) {
        store.delete(keyOf(domain, slotKey));
      } else {
        store.set(keyOf(domain, slotKey), String(rawText));
      }
    },
    async quarantineCorrupt(domain, slotKey, rawText, reason, isoNow = new Date().toISOString()) {
      const record = {
        id: `${domain}.${slotKey}.${isoNow}.corrupt`,
        domain,
        slotKey,
        reason,
        quarantinedAtIso: isoNow,
        rawText,
      };
      corrupted.push(record);
      return record.id;
    },
    async clearAll() {
      store.clear();
    },
    inspectRaw() {
      return {
        entries: Object.fromEntries(store.entries()),
        corrupted: [...corrupted],
      };
    },
  };
}

/**
 * Browser StorageAdapter using IndexedDB (`AstralReliquaryDB`) dual-slot ping-pong
 * with automatic seamless fallback to `localStorage` dual-slot ping-pong (Doc 17 §1.2 & §7.1).
 */
export function createBrowserStorageAdapter(opts = {}) {
  const dbName = opts.dbName || 'AstralReliquaryDB';
  const lsPrefix = opts.localStoragePrefix || 'astral_reliquary_v2:';

  const hasWindow = typeof globalThis !== 'undefined';
  const idbFactory = hasWindow && globalThis.indexedDB ? globalThis.indexedDB : null;
  const localStore = (() => {
    try {
      return hasWindow && globalThis.localStorage ? globalThis.localStorage : null;
    } catch {
      return null;
    }
  })();

  if (!idbFactory && !localStore) {
    return createMemoryStorageAdapter();
  }

  let dbPromise = null;
  let idbFailed = !idbFactory;

  function openDb() {
    if (idbFailed) return Promise.resolve(null);
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve) => {
      try {
        const req = idbFactory.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const domain of SAVE_DOMAINS) {
            if (!db.objectStoreNames.contains(domain)) {
              db.createObjectStore(domain);
            }
          }
          if (!db.objectStoreNames.contains('corrupted')) {
            db.createObjectStore('corrupted');
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          idbFailed = true;
          resolve(null);
        };
      } catch {
        idbFailed = true;
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openDb();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  async function idbPut(storeName, key, val) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = val === null || val === undefined ? store.delete(key) : store.put(val, key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  function lsKey(domain, slotKey) {
    return `${lsPrefix}${domain}:${slotKey}`;
  }

  function trimOldHistoryInLocalStorage() {
    if (!localStore) return;
    for (const sk of ['slot_A', 'slot_B']) {
      try {
        const raw = localStore.getItem(lsKey('run_history', sk));
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.payload?.entries) && parsed.payload.entries.length > 10) {
          parsed.payload.entries = parsed.payload.entries.slice(0, 10);
          const canon = canonicalizeJson(parsed.payload);
          const hash = crc32Hex(canon);
          parsed.checksum = hash;
          parsed.crc32Hex = hash;
          localStore.setItem(lsKey('run_history', sk), JSON.stringify(parsed));
        }
      } catch {
        // Ignore corrupt history during quota emergency trim
      }
    }
  }

  function lsWriteSafe(domain, slotKey, rawText) {
    if (!localStore) return;
    const k = lsKey(domain, slotKey);
    if (rawText === null || rawText === undefined) {
      localStore.removeItem(k);
      return;
    }
    try {
      localStore.setItem(k, String(rawText));
    } catch (err) {
      // QuotaExceededError fallback: trim oldest run_history entries and retry once (Doc 17 §7.1)
      if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
        trimOldHistoryInLocalStorage();
        localStore.setItem(k, String(rawText));
      } else {
        throw err;
      }
    }
  }

  async function readSingleSlot(domain, slotKey) {
    const fromIdb = await idbGet(domain, slotKey);
    if (typeof fromIdb === 'string') return fromIdb;
    if (localStore) {
      return localStore.getItem(lsKey(domain, slotKey));
    }
    return null;
  }

  return {
    kind: 'browser',
    async readSlots(domain) {
      const [slot_A, slot_B, bak1, bak2] = await Promise.all([
        readSingleSlot(domain, 'slot_A'),
        readSingleSlot(domain, 'slot_B'),
        readSingleSlot(domain, 'bak1'),
        readSingleSlot(domain, 'bak2'),
      ]);
      return { slot_A, slot_B, bak1, bak2 };
    },
    async writeSlot(domain, slotKey, rawText) {
      const okIdb = await idbPut(domain, slotKey, rawText);
      if (localStore) {
        try {
          if (!okIdb || slotKey === 'slot_A' || slotKey === 'slot_B') {
            lsWriteSafe(domain, slotKey, rawText);
          }
        } catch {
          if (!okIdb) throw new Error(`Storage write failed for ${domain}:${slotKey}`);
        }
      }
    },
    async readRaw(domain, slotKey) {
      return readSingleSlot(domain, slotKey);
    },
    async writeRaw(domain, slotKey, rawText) {
      await this.writeSlot(domain, slotKey, rawText);
    },
    async quarantineCorrupt(domain, slotKey, rawText, reason, isoNow = new Date().toISOString()) {
      const qId = `${domain}.${slotKey}.${isoNow}.corrupt`;
      const payload = JSON.stringify({ qId, domain, slotKey, reason, isoNow, rawText });
      await idbPut('corrupted', qId, payload);
      if (localStore) {
        try {
          localStore.setItem(`${lsPrefix}corrupt:${domain}`, payload);
        } catch {
          // Non-fatal if localStorage full during quarantine
        }
      }
      return qId;
    },
    async clearAll() {
      const db = await openDb();
      if (db) {
        for (const sName of [...SAVE_DOMAINS, 'corrupted']) {
          if (db.objectStoreNames.contains(sName)) {
            await new Promise((resolve) => {
              const tx = db.transaction(sName, 'readwrite');
              tx.objectStore(sName).clear();
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          }
        }
      }
      if (localStore) {
        const toRemove = [];
        for (let i = 0; i < localStore.length; i++) {
          const k = localStore.key(i);
          if (k && k.startsWith(lsPrefix)) toRemove.push(k);
        }
        for (const k of toRemove) localStore.removeItem(k);
      }
    },
  };
}

// ==================== SaveEnvelope Wrapping, Parsing & Migration Chain ====================

export function wrapSaveEnvelope(saveKind, payload, seq, opts = {}) {
  const canon = canonicalizeJson(payload);
  const digest = crc32Hex(canon);
  return {
    magic: GAME_CONFIG.SAVE_MAGIC,
    saveKind,
    schemaVersion: opts.schemaVersion ?? GAME_CONFIG.SAVE_SCHEMA_VERSION,
    runCompatEpoch: opts.runCompatEpoch ?? GAME_CONFIG.RUN_COMPAT_EPOCH,
    appVersion: opts.appVersion ?? GAME_CONFIG.APP_VERSION,
    seq: Math.max(1, Math.floor(Number(seq) || 1)),
    savedAtIso: opts.savedAtIso || new Date().toISOString(),
    contentManifest: opts.contentManifest || buildDefaultContentManifest(opts.data),
    checksum: digest,
    crc32Hex: digest,
    payload,
  };
}

export function parseAndVerifyEnvelope(rawText, expectedDomain = null) {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, error: 'empty_slot' };
  }
  let env = null;
  try {
    env = JSON.parse(rawText);
  } catch (err) {
    return { ok: false, error: 'invalid_json', detail: err?.message };
  }
  if (!env || typeof env !== 'object') {
    return { ok: false, error: 'not_an_object' };
  }
  if (env.magic !== GAME_CONFIG.SAVE_MAGIC) {
    return { ok: false, error: 'bad_magic', envelope: env };
  }
  if (expectedDomain && env.saveKind !== expectedDomain) {
    return { ok: false, error: 'domain_mismatch', envelope: env };
  }
  if (typeof env.schemaVersion !== 'number' || !Number.isInteger(env.schemaVersion) || env.schemaVersion < 0) {
    return { ok: false, error: 'invalid_schema_version', envelope: env };
  }
  if (env.payload === undefined || env.payload === null || typeof env.payload !== 'object') {
    return { ok: false, error: 'missing_payload', envelope: env };
  }

  // Downgrade guard check BEFORE checksum / schema sanitization so newer saves are immediately protected!
  if (env.schemaVersion > GAME_CONFIG.SAVE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: 'downgrade_guard',
      foundSchemaVersion: env.schemaVersion,
      currentSchemaVersion: GAME_CONFIG.SAVE_SCHEMA_VERSION,
      envelope: env,
    };
  }

  const expectedHash = crc32Hex(canonicalizeJson(env.payload));
  const storedHash = String(env.checksum ?? env.crc32Hex ?? '').toLowerCase();
  if (!storedHash || storedHash !== expectedHash.toLowerCase()) {
    return {
      ok: false,
      error: 'checksum_mismatch',
      expectedHash,
      storedHash,
      envelope: env,
    };
  }

  return {
    ok: true,
    envelope: env,
  };
}

// Chain migrators (`v -> v + 1`) ready for schema evolution (Doc 17 §5.2)
const DOMAIN_MIGRATORS = {
  meta_profile: {
    0: (oldPayload) => ({
      ...createDefaultMetaProfile(),
      ...oldPayload,
      profileVersion: 1,
    }),
  },
  active_run: {
    0: (oldPayload) => ({
      ...oldPayload,
    }),
  },
  run_history: {
    0: (oldPayload) => ({
      maxEntries: GAME_CONFIG.HISTORY_MAX_ENTRIES,
      entries: Array.isArray(oldPayload?.entries) ? oldPayload.entries : [],
    }),
  },
  client_settings: {
    0: (oldPayload) => ({
      ...createDefaultClientSettings(),
      ...oldPayload,
    }),
  },
};

export function runSchemaMigrationChain(domain, envelope) {
  let curVer = envelope.schemaVersion;
  let curPayload = JSON.parse(JSON.stringify(envelope.payload));
  const migrators = DOMAIN_MIGRATORS[domain] || {};

  while (curVer < GAME_CONFIG.SAVE_SCHEMA_VERSION) {
    const fn = migrators[curVer];
    if (typeof fn === 'function') {
      curPayload = fn(curPayload);
    }
    curVer += 1;
  }

  return {
    migrated: envelope.schemaVersion < GAME_CONFIG.SAVE_SCHEMA_VERSION,
    fromVersion: envelope.schemaVersion,
    toVersion: curVer,
    payload: curPayload,
  };
}

// ==================== Semantic Invariants (I-01..I-10) & Level-2 Sanitizer (Doc 17 §7.2–7.3) ====================

export function sanitizeMetaProfile(rawProfile, data = null) {
  const base = createDefaultMetaProfile();
  const p = {
    ...base,
    ...(rawProfile || {}),
    currencies: { ...base.currencies, ...(rawProfile?.currencies || {}) },
    astrolabe: {
      activeLevels: { ...(rawProfile?.astrolabe?.activeLevels || {}) },
      disableInNextRun: Boolean(rawProfile?.astrolabe?.disableInNextRun),
    },
    unlocks: {
      ...base.unlocks,
      ...(rawProfile?.unlocks || {}),
    },
    achievements: { ...(rawProfile?.achievements || {}) },
    firstClearFlags: Array.isArray(rawProfile?.firstClearFlags) ? [...rawProfile.firstClearFlags] : [],
    codexSeen: {
      ...base.codexSeen,
      ...(rawProfile?.codexSeen || {}),
      heroes: { ...(rawProfile?.codexSeen?.heroes || {}) },
      skills: { ...(rawProfile?.codexSeen?.skills || {}) },
      items: { ...(rawProfile?.codexSeen?.items || {}) },
      gemSynergiesActivated: Array.isArray(rawProfile?.codexSeen?.gemSynergiesActivated)
        ? [...rawProfile.codexSeen.gemSynergiesActivated]
        : [],
      monstersEncountered: Array.isArray(rawProfile?.codexSeen?.monstersEncountered)
        ? [...rawProfile.codexSeen.monstersEncountered]
        : [],
      affixesEncountered: Array.isArray(rawProfile?.codexSeen?.affixesEncountered)
        ? [...rawProfile.codexSeen.affixesEncountered]
        : [],
    },
    careerStats: { ...base.careerStats, ...(rawProfile?.careerStats || {}) },
    settledRunIds: Array.isArray(rawProfile?.settledRunIds)
      ? rawProfile.settledRunIds.slice(-GAME_CONFIG.SETTLED_RUN_IDS_CAP)
      : [],
    heroPurchaseLedger: { ...(rawProfile?.heroPurchaseLedger || {}) },
    cosmeticDustSpendLedger: { ...(rawProfile?.cosmeticDustSpendLedger || {}) },
    dormantModNamespaces: { ...(rawProfile?.dormantModNamespaces || {}) },
  };

  const alerts = [];
  const aliases = data?.idAliases || {};

  // Remap aliases & preserve unknown Mod namespace heroes in dormantModNamespaces (Doc 17 §6.1 & §6.4)
  const unlockedHeroes = new Set(STARTER_HERO_IDS);
  for (const rawId of p.unlocks.unlockedHeroIds || []) {
    const mapped = aliases[rawId] || rawId;
    if (STARTER_HERO_IDS.includes(mapped) || !data || resolveHeroDef(mapped, data)) {
      unlockedHeroes.add(mapped);
    } else if (String(mapped).includes(':')) {
      const ns = String(mapped).split(':')[0];
      if (!p.dormantModNamespaces[ns]) p.dormantModNamespaces[ns] = { heroes: [], items: [] };
      if (!p.dormantModNamespaces[ns].heroes.includes(mapped)) {
        p.dormantModNamespaces[ns].heroes.push(mapped);
      }
    } else {
      unlockedHeroes.add(mapped);
    }
  }
  p.unlocks.unlockedHeroIds = Array.from(unlockedHeroes);

  // I-03 invariants
  p.unlocks.maxDifficultyUnlocked = clamp(Math.floor(Number(p.unlocks.maxDifficultyUnlocked) || 1), 1, 20);
  const sl = Math.floor(Number(p.unlocks.soulLinkSlotsUnlocked) || 0);
  p.unlocks.soulLinkSlotsUnlocked = sl === 2 ? 2 : sl === 1 ? 1 : 0;

  // I-01 & I-02: Astrolabe prerequisite check + zero-loss dust ledger reconciliation (Doc 17 §5.3)
  const ledgerRes = reconcileAstrolabeLedger(p, data);
  if (ledgerRes.wasReset) {
    alerts.push({
      type: 'astrolabe_reconciled',
      refundedDust: ledgerRes.refundedByReset,
      message: `秘仪星盘节点已随版本调谐，已为您 100% 全额退还受影响星尘（+${ledgerRes.refundedByReset} 星尘）`,
    });
  }

  return { profile: p, alerts };
}

/**
 * Applies `idAliases`, strips missing definitions with 100% gold refund & softlock prevention (Doc 17 §6.1–6.3),
 * and enforces Semantic Invariants I-04..I-10 on an `active_checkpoint` save.
 */
export function sanitizeAndRepairCheckpoint(rawCheckpoint, data = null) {
  if (!rawCheckpoint || rawCheckpoint.status !== 'active_checkpoint') {
    return { ok: false, reason: 'not_active_checkpoint' };
  }

  const cp = JSON.parse(JSON.stringify(rawCheckpoint));
  const aliases = data?.idAliases || {};
  const repairLogs = [];

  if (!cp.runHeader || !cp.lineup || !cp.inventoryState || !cp.skillQueueState || !cp.economyState) {
    return { ok: false, reason: 'missing_core_checkpoint_sections' };
  }

  // I-04: Wave & vital bounds
  const finalWave = cp.runHeader.finalWave === 10 ? 10 : 15;
  cp.runHeader.finalWave = finalWave;
  if (!(cp.runHeader.clearedWaves >= 1 && cp.runHeader.clearedWaves < finalWave)) {
    return { ok: false, reason: 'invalid_cleared_waves_invariant_I04' };
  }
  cp.runHeader.nextWave = cp.runHeader.clearedWaves + 1;
  cp.runHeader.elapsedCombatTicks = Math.max(0, Math.floor(Number(cp.runHeader.elapsedCombatTicks) || 0));
  cp.characterState.interwaveBaseHp = Math.max(1, Math.round(Number(cp.characterState.interwaveBaseHp) || 1));
  cp.economyState.currentGold = Math.max(0, Math.floor(Number(cp.economyState.currentGold) || 0));

  if (!cp.interwaveContext) {
    cp.interwaveContext = { lootList: [], merchantShop: null, mysticEvent: null };
  }
  if (!Array.isArray(cp.interwaveContext.lootList)) {
    cp.interwaveContext.lootList = [];
  }

  // 1. Primary Hero & Soul-Links alias + existence check (Doc 17 §6.3)
  cp.lineup.primaryHeroId = aliases[cp.lineup.primaryHeroId] || cp.lineup.primaryHeroId;
  if (data && !resolveHeroDef(cp.lineup.primaryHeroId, data)) {
    return { ok: false, reason: 'missing_primary_hero_force_settle', checkpoint: cp };
  }

  const validSoulLinks = [];
  for (const rawSl of cp.lineup.soulLinkHeroIds || []) {
    if (!rawSl) continue;
    const mapped = aliases[rawSl] || rawSl;
    if (!data || resolveHeroDef(mapped, data)) {
      if (mapped !== cp.lineup.primaryHeroId && !validSoulLinks.includes(mapped)) {
        validSoulLinks.push(mapped);
      }
    } else {
      repairLogs.push(`剥离缺失魂印角色 [${mapped}]`);
    }
  }
  cp.lineup.soulLinkHeroIds = validSoulLinks.slice(0, 2);

  // I-05: Backpack expansion identity
  const cols = cp.inventoryState.backpackCols || GAME_CONFIG.BACKPACK_MAX_COLS;
  const rows = cp.inventoryState.backpackRows || GAME_CONFIG.BACKPACK_MAX_ROWS;
  cp.inventoryState.backpackCols = cols;
  cp.inventoryState.backpackRows = rows;
  const seenCells = new Set();
  const cleanUnlocked = [];
  for (const cell of cp.inventoryState.unlockedCells || []) {
    const x = Array.isArray(cell) ? Math.floor(cell[0]) : Math.floor(cell?.x);
    const y = Array.isArray(cell) ? Math.floor(cell[1]) : Math.floor(cell?.y);
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < cols && y < rows) {
      const k = `${x},${y}`;
      if (!seenCells.has(k)) {
        seenCells.add(k);
        cleanUnlocked.push([x, y]);
      }
    }
  }
  if (cleanUnlocked.length === 0) {
    for (let y = 1; y <= 4; y++) {
      for (let x = 2; x <= 5; x++) cleanUnlocked.push([x, y]);
    }
  }
  cp.inventoryState.unlockedCells = cleanUnlocked;
  const initCount = Math.min(cleanUnlocked.length, Math.max(1, Number(cp.inventoryState.initialCellCount) || 16));
  cp.inventoryState.initialCellCount = initCount;
  if (!cp.inventoryState.expansion) {
    cp.inventoryState.expansion = { earned: 0, pending: 0, progress: 0, baseThreshold: 10, stepIncrement: 2 };
  }
  cp.inventoryState.expansion.pending = clamp(
    Math.floor(Number(cp.inventoryState.expansion.pending) || 0),
    0,
    cols * rows - cleanUnlocked.length,
  );
  cp.inventoryState.expansion.earned =
    cleanUnlocked.length - initCount + cp.inventoryState.expansion.pending;

  // I-06 & I-07 & Missing Item Refund (Doc 17 §6.3 & §7.3)
  const sanitizedItems = [];
  const usedSockets = new Set();
  const seenInstanceIds = new Set();
  const removedModuleSlotIds = new Set();
  const tempInv = {
    ...cp.inventoryState,
    items: sanitizedItems,
  };

  for (const rawItem of cp.inventoryState.items || []) {
    if (!rawItem || !rawItem.instanceId || seenInstanceIds.has(rawItem.instanceId)) continue;
    rawItem.defId = aliases[rawItem.defId] || rawItem.defId;
    const itemDef = data ? resolveItemDef(rawItem.defId, data) : { id: rawItem.defId, category: rawItem.category, shape: [[0, 0]] };

    if (!itemDef) {
      // Missing item definition -> 100% full gold refund!
      const refund = Math.max(Number(rawItem.paidPrice) || 0, 30);
      cp.economyState.currentGold += refund;
      if (rawItem.boundSlotId) removedModuleSlotIds.add(rawItem.boundSlotId);
      repairLogs.push(`缺失物品 [${rawItem.defId}] 已剥离并 100% 退还 ${refund} 金`);
      continue;
    }

    const cat = itemDef.category || rawItem.category;
    rawItem.category = cat;
    seenInstanceIds.add(rawItem.instanceId);

    if (rawItem.location === 'socket') {
      const sIdx = Number(rawItem.socketIndex);
      if (cat === ITEM_CATEGORIES.GEM && (sIdx === 0 || sIdx === 1 || sIdx === 2) && !usedSockets.has(sIdx)) {
        usedSockets.add(sIdx);
        rawItem.totalExp = Math.max(1, Math.floor(Number(rawItem.totalExp) || 1));
        sanitizedItems.push(rawItem);
        continue;
      }
      // Invalid socket occupant -> relocate to stash or lootList
      rawItem.location = 'stash';
      rawItem.gridX = 0;
      rawItem.gridY = 0;
      rawItem.rotation = 0;
      delete rawItem.socketIndex;
    }

    if (rawItem.location === 'backpack' || rawItem.location === 'stash') {
      const check = validateGridPlacement(tempInv, rawItem, itemDef, { allowSwap: false }, data);
      if (check.valid) {
        sanitizedItems.push(rawItem);
      } else {
        // Level-2 Sanitizer: relocate overlapping/out-of-bounds item to stash, else free_pending_item in lootList!
        const stashSpot = findFirstFreePlacement(tempInv, 'stash', itemDef, { instanceId: rawItem.instanceId }, data);
        if (stashSpot) {
          rawItem.location = 'stash';
          rawItem.gridX = stashSpot.gridX;
          rawItem.gridY = stashSpot.gridY;
          rawItem.rotation = stashSpot.rotation;
          sanitizedItems.push(rawItem);
          repairLogs.push(`冲突物品 [${itemDef.name || rawItem.defId}] 已自动移入暂存区`);
        } else {
          cp.interwaveContext.lootList.push({
            entryId: `loot_recover_${rawItem.instanceId}`,
            kind: 'opened_pending_item',
            defId: rawItem.defId,
            paidPrice: Number(rawItem.paidPrice) || 0,
            totalExp: rawItem.totalExp,
          });
          repairLogs.push(`满仓冲突物品 [${itemDef.name || rawItem.defId}] 已安全转入待领战利品列表`);
        }
      }
    }
  }
  cp.inventoryState.items = sanitizedItems;

  // Anti-no-weapon softlock guard (Doc 17 §6.3 & I-10)
  if (data) {
    const hasAnyWeapon = sanitizedItems.some((it) => {
      const d = resolveItemDef(it.defId, data);
      return (it.category || d?.category) === ITEM_CATEGORIES.WEAPON;
    });
    if (!hasAnyWeapon) {
      const heroDef = resolveHeroDef(cp.lineup.primaryHeroId, data);
      const starterWeaponEntry = (heroDef?.startingItems || []).find((si) => {
        const d = resolveItemDef(si.defId || si.id, data);
        return d?.category === ITEM_CATEGORIES.WEAPON;
      });
      const fallbackWeaponDef =
        (starterWeaponEntry && resolveItemDef(starterWeaponEntry.defId || starterWeaponEntry.id, data)) ||
        (data.items || []).find((i) => i.category === ITEM_CATEGORIES.WEAPON);
      if (fallbackWeaponDef) {
        const spot =
          findFirstFreePlacement(cp.inventoryState, 'backpack', fallbackWeaponDef, {}, data) ||
          findFirstFreePlacement(cp.inventoryState, 'stash', fallbackWeaponDef, {}, data);
        if (spot) {
          const ord = (cp.inventoryState.nextInstanceOrder || 10) + 1;
          cp.inventoryState.nextInstanceOrder = ord + 1;
          cp.inventoryState.items.push({
            instanceId: `inst_fallback_wpn_${ord}`,
            defId: fallbackWeaponDef.id,
            category: ITEM_CATEGORIES.WEAPON,
            acquiredOrder: ord,
            paidPrice: 0,
            craftLocked: false,
            location: spot.gridX !== undefined && cp.inventoryState.unlockedCells.some(([x, y]) => x === spot.gridX && y === spot.gridY) ? 'backpack' : 'stash',
            gridX: spot.gridX,
            gridY: spot.gridY,
            rotation: spot.rotation,
          });
        } else {
          cp.interwaveContext.lootList.push({
            entryId: 'loot_fallback_starter_weapon',
            kind: 'free_pending_item',
            defId: fallbackWeaponDef.id,
            paidPrice: 0,
          });
        }
        repairLogs.push(`防无武器死局保底：已补发基础武器 [${fallbackWeaponDef.name}]`);
      }
    }
  }

  // I-08 & I-09 & I-10: Skill Queue Partition & Missing Skill Refund
  const cleanOwned = [];
  const ownedMap = new Map();
  for (const sk of cp.skillQueueState.ownedSkills || []) {
    if (!sk || !sk.uid || ownedMap.has(sk.uid)) continue;
    sk.defId = aliases[sk.defId] || sk.defId;
    const sDef = data ? resolveSkillDef(sk.defId, data) : { id: sk.defId, tier: 1 };
    if (!sDef) {
      const refund = SKILL_BOOK_BASE_PRICES[3] || 70;
      cp.economyState.currentGold += refund;
      repairLogs.push(`缺失技能 [${sk.defId}] 已剥离并补偿 ${refund} 金`);
      continue;
    }
    sk.isDerived = Boolean(sk.isDerived || isDerivedSkillDef(sDef));
    ownedMap.set(sk.uid, sk);
    cleanOwned.push(sk);
  }
  cp.skillQueueState.ownedSkills = cleanOwned;

  // Return cards from stripped module slots & remove orphan module slots
  const deployedModuleIds = new Set(
    cp.inventoryState.items
      .filter((it) => it.location === 'backpack' && it.category === ITEM_CATEGORIES.SLOT_MODULE)
      .map((it) => it.instanceId),
  );

  const claimedUids = new Set();
  const cleanSlots = [];
  const returnedToHead = [];

  for (const slot of cp.skillQueueState.activeSlotStack || []) {
    if (!slot) continue;
    if (
      removedModuleSlotIds.has(slot.slotId) ||
      (slot.slotKind === 'module' && !deployedModuleIds.has(slot.sourceModuleInstanceId))
    ) {
      if (slot.currentSkillUid && ownedMap.has(slot.currentSkillUid) && !claimedUids.has(slot.currentSkillUid)) {
        returnedToHead.push(slot.currentSkillUid);
      }
      continue;
    }
    if (slot.slotKind === 'temporary' && slot.temporaryMode === 'fixed') {
      slot.fixedSkillId = aliases[slot.fixedSkillId] || slot.fixedSkillId;
      if (data && !resolveSkillDef(slot.fixedSkillId, data)) continue;
      cleanSlots.push(slot);
      continue;
    }
    if (slot.currentSkillUid) {
      if (ownedMap.has(slot.currentSkillUid) && !claimedUids.has(slot.currentSkillUid)) {
        claimedUids.add(slot.currentSkillUid);
      } else {
        slot.currentSkillUid = null;
        slot.currentEnergy = 0;
        slot.state = 'idle';
      }
    }
    cleanSlots.push(slot);
  }
  if (!cleanSlots.some((s) => s.slotKind !== 'temporary')) {
    cleanSlots.push({
      slotKind: 'base',
      slotId: 'slot_base_1',
      badgeIndex: 1,
      shrineInscription: null,
      currentSkillUid: null,
      chargeRateMult: 1,
      currentEnergy: 0,
      state: 'idle',
    });
  }
  cp.skillQueueState.activeSlotStack = cleanSlots;

  const cleanRecharging = [];
  for (const r of cp.skillQueueState.rechargingQueue || []) {
    if (r?.uid && ownedMap.has(r.uid) && !claimedUids.has(r.uid)) {
      claimedUids.add(r.uid);
      cleanRecharging.push({
        uid: r.uid,
        remainingSec: Math.max(0.05, Number(r.remainingSec) || 1),
        initialTotalSec: Math.max(0.15, Number(r.initialTotalSec) || Number(r.remainingSec) || 1),
      });
    }
  }
  cp.skillQueueState.rechargingQueue = cleanRecharging;

  const cleanWaiting = [];
  for (const uid of [...returnedToHead, ...(cp.skillQueueState.waitingQueueUids || [])]) {
    if (uid && ownedMap.has(uid) && !claimedUids.has(uid)) {
      claimedUids.add(uid);
      cleanWaiting.push(uid);
    }
  }
  // Recover any orphan ownedSkills into waitingQueue tail (I-09 exact partition!)
  for (const sk of cleanOwned) {
    if (!claimedUids.has(sk.uid)) {
      claimedUids.add(sk.uid);
      cleanWaiting.push(sk.uid);
    }
  }
  cp.skillQueueState.waitingQueueUids = cleanWaiting;

  // Anti-empty-deck softlock guard (I-10 & Doc 17 §6.3)
  const hasNonDerived = cp.skillQueueState.ownedSkills.some((s) => !s.isDerived);
  if (!hasNonDerived) {
    const basicAtkId = (data && resolveSkillDef('review:skill.c01', data)?.id) || data?.skills?.[0]?.id || 'review:skill.c01';
    enqueueNewSkill(cp.skillQueueState, basicAtkId, data);
    repairLogs.push('防空牌库死局保底：已自动补入 1 张基础通用白卡 [普通攻击]');
  }

  refillEmptySlots(cp.skillQueueState, data);

  // Clean merchant shop & free draft missing references
  if (cp.interwaveContext.merchantShop && data) {
    cp.interwaveContext.merchantShop.offers = (cp.interwaveContext.merchantShop.offers || []).filter((o) => {
      o.defId = aliases[o.defId] || o.defId;
      return Boolean(resolveItemDef(o.defId, data));
    });
  }
  if (data) {
    cp.interwaveContext.lootList = cp.interwaveContext.lootList.filter((entry) => {
      if (entry.kind === 'free_pending_item' || entry.kind === 'opened_pending_item') {
        entry.defId = aliases[entry.defId] || entry.defId;
        return Boolean(resolveItemDef(entry.defId, data));
      }
      if (entry.kind === 'free_skill_draft') {
        entry.candidateSkillIds = (entry.candidateSkillIds || [])
          .map((id) => aliases[id] || id)
          .filter((id) => Boolean(resolveSkillDef(id, data)));
        return entry.candidateSkillIds.length > 0;
      }
      return true;
    });
  }

  return {
    ok: true,
    checkpoint: cp,
    repaired: repairLogs.length > 0,
    repairLogs,
  };
}

/**
 * Level-4 Meta-Profile Cross-Rebuild from surviving `run_history` entries when all 3 meta backups are destroyed (Doc 17 §7.3).
 */
export function rebuildMetaProfileFromHistory(runHistory) {
  const rebuilt = createDefaultMetaProfile();
  const entries = Array.isArray(runHistory?.entries) ? runHistory.entries : [];
  let totalDust = 0;
  let maxDiffCleared = 0;
  let totalClears = 0;

  for (const e of entries) {
    if (!e) continue;
    totalDust += Math.max(0, Number(e.astralDustEarned) || 0);
    rebuilt.careerStats.totalRuns += 1;
    if (e.outcome === 'victory') {
      totalClears += 1;
      maxDiffCleared = Math.max(maxDiffCleared, Number(e.difficultyId) || 1);
    }
    if (e.runId && !rebuilt.settledRunIds.includes(e.runId)) {
      rebuilt.settledRunIds.push(e.runId);
    }
  }

  rebuilt.currencies.astralDust = totalDust;
  rebuilt.currencies.lifetimeAstralDust = totalDust;
  rebuilt.careerStats.totalClears = totalClears;
  rebuilt.careerStats.highestDifficultyCleared = maxDiffCleared;
  rebuilt.unlocks.maxDifficultyUnlocked = clamp(maxDiffCleared + 1, 1, 5);
  if (totalClears >= 1) rebuilt.unlocks.soulLinkSlotsUnlocked = 2;
  else if (rebuilt.careerStats.totalRuns >= 2) rebuilt.unlocks.soulLinkSlotsUnlocked = 1;

  return rebuilt;
}

// ==================== High-Level Save Manager ====================

export function createSaveManager({ storage = createMemoryStorageAdapter(), data = null, nowFn = () => Date.now() } = {}) {
  const domainSeq = {
    active_run: 0,
    meta_profile: 0,
    run_history: 0,
    client_settings: 0,
  };
  let readOnlyDowngradeLock = false;

  function isoNow() {
    return new Date(Number(nowFn()) || Date.now()).toISOString();
  }

  async function loadSingleDomainWithRecovery(domain) {
    const slots = await storage.readSlots(domain);
    const slotOrder = ['slot_A', 'slot_B', 'bak1', 'bak2'];
    const validCandidates = [];
    const corruptRecords = [];
    let downgradeDetected = null;

    for (const slotKey of slotOrder) {
      const raw = slots[slotKey];
      if (!raw) continue;
      const parsed = parseAndVerifyEnvelope(raw, domain);
      if (parsed.ok) {
        validCandidates.push({ slotKey, raw, envelope: parsed.envelope });
      } else if (parsed.error === 'downgrade_guard') {
        downgradeDetected = parsed;
      } else if (parsed.error !== 'empty_slot') {
        const qId = await storage.quarantineCorrupt(domain, slotKey, raw, parsed.error, isoNow());
        corruptRecords.push({ slotKey, error: parsed.error, quarantineId: qId });
      }
    }

    if (downgradeDetected) {
      readOnlyDowngradeLock = true;
      return {
        status: 'downgrade_blocked',
        domain,
        foundSchemaVersion: downgradeDetected.foundSchemaVersion,
        currentSchemaVersion: downgradeDetected.currentSchemaVersion,
        corruptRecords,
      };
    }

    if (validCandidates.length === 0) {
      return {
        status: corruptRecords.length > 0 ? 'all_slots_corrupt' : 'empty',
        domain,
        corruptRecords,
      };
    }

    // Pick highest monotonic `seq` healthy slot
    validCandidates.sort((a, b) => (b.envelope.seq || 0) - (a.envelope.seq || 0));
    const best = validCandidates[0];
    domainSeq[domain] = Math.max(domainSeq[domain], best.envelope.seq || 0);

    const primaryBroken =
      corruptRecords.some((c) => c.slotKey === 'slot_A' || c.slotKey === 'slot_B') &&
      validCandidates.length > 0;

    // Run chain migration if schemaVersion < CURRENT
    let migratedInfo = null;
    let workingPayload = best.envelope.payload;
    if (best.envelope.schemaVersion < GAME_CONFIG.SAVE_SCHEMA_VERSION) {
      await storage.writeSlot(domain, `pre_v${best.envelope.schemaVersion}_bak`, best.raw);
      const mig = runSchemaMigrationChain(domain, best.envelope);
      workingPayload = mig.payload;
      migratedInfo = mig;
    }

    return {
      status: 'loaded',
      domain,
      envelope: best.envelope,
      payload: workingPayload,
      recoveredFromBackup: primaryBroken || best.slotKey === 'bak1' || best.slotKey === 'bak2',
      migratedInfo,
      corruptRecords,
    };
  }

  async function writeDomainAtomic(domain, payload, opts = {}) {
    if (readOnlyDowngradeLock) {
      return { ok: false, reason: 'downgrade_read_only_lock' };
    }

    const slots = await storage.readSlots(domain);
    const parsedA = slots.slot_A ? parseAndVerifyEnvelope(slots.slot_A, domain) : { ok: false };
    const parsedB = slots.slot_B ? parseAndVerifyEnvelope(slots.slot_B, domain) : { ok: false };
    const seqA = parsedA.ok ? parsedA.envelope.seq || 0 : -1;
    const seqB = parsedB.ok ? parsedB.envelope.seq || 0 : -1;

    const nextSeq = Math.max(domainSeq[domain], seqA, seqB, 0) + 1;
    domainSeq[domain] = nextSeq;

    const envelope = wrapSaveEnvelope(domain, payload, nextSeq, {
      savedAtIso: isoNow(),
      data,
      ...opts,
    });
    const rawJson = JSON.stringify(envelope);

    // Verify serialized integrity before touching storage
    const selfCheck = parseAndVerifyEnvelope(rawJson, domain);
    if (!selfCheck.ok) {
      throw new Error(`Envelope self-verification failed for ${domain}: ${selfCheck.error}`);
    }

    // Rotate 3-gen backup ring for `meta_profile` (`bak1 -> bak2`)
    const healthyPrevRaw = seqA >= seqB && parsedA.ok ? slots.slot_A : parsedB.ok ? slots.slot_B : null;
    if (domain === 'meta_profile' && healthyPrevRaw) {
      if (slots.bak1) {
        await storage.writeSlot(domain, 'bak2', slots.bak1);
      }
      await storage.writeSlot(domain, 'bak1', healthyPrevRaw);
    } else if (domain === 'active_run' && healthyPrevRaw && !opts.overwriteAllSlots) {
      await storage.writeSlot(domain, 'bak1', healthyPrevRaw);
    }

    // Dual-slot ping-pong: write to older/invalid slot! (Or both slots on terminal Tombstone!)
    if (opts.overwriteAllSlots) {
      await storage.writeSlot(domain, 'slot_A', rawJson);
      await storage.writeSlot(domain, 'slot_B', rawJson);
      await storage.writeSlot(domain, 'bak1', rawJson);
    } else {
      const targetSlot = seqA <= seqB ? 'slot_A' : 'slot_B';
      await storage.writeSlot(domain, targetSlot, rawJson);
    }

    return { ok: true, seq: nextSeq, envelope };
  }

  /**
   * Startup loader across all 4 domains with full 4-tier corruption self-healing,
   * `runCompatEpoch` graceful force-settle, cloud rollback protection, and `pendingMetaReceipt` replay (Doc 17 §5–7).
   */
  async function loadAllOnStartup() {
    const startupAlerts = [];
    readOnlyDowngradeLock = false;

    const [settingsRes, historyRes, metaRes, runRes] = await Promise.all([
      loadSingleDomainWithRecovery('client_settings'),
      loadSingleDomainWithRecovery('run_history'),
      loadSingleDomainWithRecovery('meta_profile'),
      loadSingleDomainWithRecovery('active_run'),
    ]);

    // Check downgrade guard on any domain
    for (const res of [metaRes, runRes, historyRes, settingsRes]) {
      if (res.status === 'downgrade_blocked') {
        startupAlerts.push({
          id: `alert_downgrade_${res.domain}`,
          type: 'downgrade_guard',
          severity: 'error',
          domain: res.domain,
          message: `检测到来自更高版本客户端的存档 (v${res.foundSchemaVersion} > 当前 v${res.currentSchemaVersion})。已开启只读保护锁，请更新游戏客户端。`,
        });
      }
    }

    // 1. Client Settings (minor domain: auto-reset on total corruption)
    const settings =
      settingsRes.status === 'loaded'
        ? {
            ...createDefaultClientSettings(),
            ...settingsRes.payload,
            audio: { ...createDefaultClientSettings().audio, ...(settingsRes.payload?.audio || {}) },
            display: { ...createDefaultClientSettings().display, ...(settingsRes.payload?.display || {}) },
            gameplay: { ...createDefaultClientSettings().gameplay, ...(settingsRes.payload?.gameplay || {}) },
            keybindings: { ...createDefaultClientSettings().keybindings, ...(settingsRes.payload?.keybindings || {}) },
          }
        : createDefaultClientSettings();

    // 2. Run History (minor domain: auto-reset on total corruption)
    const runHistory =
      historyRes.status === 'loaded'
        ? {
            maxEntries: GAME_CONFIG.HISTORY_MAX_ENTRIES,
            entries: Array.isArray(historyRes.payload?.entries)
              ? historyRes.payload.entries.slice(0, GAME_CONFIG.HISTORY_MAX_ENTRIES)
              : [],
          }
        : createDefaultRunHistory();

    // 3. Meta Profile (Tier 1 backup rollback -> Tier 2 sanitizer -> Tier 4 history cross-rebuild)
    let metaProfile = null;
    if (metaRes.status === 'loaded') {
      if (metaRes.recoveredFromBackup) {
        startupAlerts.push({
          id: 'alert_meta_backup_recovered',
          type: 'backup_rollback',
          severity: 'info',
          message: '检测到上次局外存档保存未完成，已自动无损恢复至最近健康备份。',
        });
      }
      const san = sanitizeMetaProfile(metaRes.payload, data);
      metaProfile = san.profile;
      for (const a of san.alerts) {
        startupAlerts.push({ id: `alert_meta_${startupAlerts.length + 1}`, severity: 'info', ...a });
      }
      if (metaRes.migratedInfo?.migrated && !readOnlyDowngradeLock) {
        await writeDomainAtomic('meta_profile', metaProfile);
      }
    } else if (metaRes.status === 'all_slots_corrupt') {
      // Tier 4: Cross-rebuild from surviving `run_history`!
      metaProfile = rebuildMetaProfileFromHistory(runHistory);
      startupAlerts.push({
        id: 'alert_meta_tier4_rebuild',
        type: 'meta_tier4_rebuilt',
        severity: 'warning',
        rebuiltDust: metaProfile.currencies.astralDust,
        message: `检测到局外主档及备份全部损毁（原文件已隔离保存），已从历史战报交叉反推恢复保底星尘 ${metaProfile.currencies.astralDust}。`,
      });
    } else {
      metaProfile = createDefaultMetaProfile();
    }

    // 4. Active Run (Tombstone Receipt Replay + Cloud Rollback Guard + Epoch Force-Settle + Sanitizer)
    let activeCheckpoint = null;

    if (runRes.status === 'loaded') {
      const slotPayload = runRes.payload;

      if (slotPayload.status === 'terminated') {
        // Step 3 of Doc 17 §7.1: Crash-idempotent `pendingMetaReceipt` replay!
        const receipt = slotPayload.pendingMetaReceipt;
        if (receipt && receipt.runId && !metaProfile.settledRunIds.includes(receipt.runId)) {
          applyMetaSettlementReceipt(metaProfile, receipt, null, isoNow(), data);
          if (!readOnlyDowngradeLock) {
            await writeDomainAtomic('meta_profile', metaProfile);
          }
          startupAlerts.push({
            id: 'alert_receipt_replayed',
            type: 'pending_receipt_recovered',
            severity: 'info',
            dustEarned: receipt.astralDustEarned,
            message: `已自动补入账上次终局未完成写入的秘仪星尘（+${receipt.astralDustEarned} 星尘）。`,
          });
        }
        activeCheckpoint = null;
      } else if (slotPayload.status === 'active_checkpoint') {
        const runId = slotPayload.runHeader?.runId;

        // Cloud Rollback Guard (Doc 17 §7.4): if `runId` is already settled in `metaProfile.settledRunIds`, tombstone immediately!
        if (runId && metaProfile.settledRunIds.includes(runId)) {
          const tomb = {
            status: 'terminated',
            runId,
            reason: 'defeat',
            terminatedAtIso: isoNow(),
            pendingMetaReceipt: null,
          };
          if (!readOnlyDowngradeLock) {
            await writeDomainAtomic('active_run', tomb, { overwriteAllSlots: true });
          }
          activeCheckpoint = null;
        } else if ((runRes.envelope.runCompatEpoch || 1) !== GAME_CONFIG.RUN_COMPAT_EPOCH) {
          // Cross-Epoch Graceful Force-Settle (Doc 17 §5.3)
          const receipt = buildMetaSettlementReceipt(slotPayload, 'abandoned', metaProfile, data);
          applyMetaSettlementReceipt(metaProfile, receipt, slotPayload, isoNow(), data);
          const tomb = {
            status: 'terminated',
            runId: runId || 'epoch_run',
            reason: 'epoch_force_settled',
            terminatedAtIso: isoNow(),
            pendingMetaReceipt: receipt,
          };
          if (!readOnlyDowngradeLock) {
            await writeDomainAtomic('active_run', tomb, { overwriteAllSlots: true });
            await writeDomainAtomic('meta_profile', metaProfile);
          }
          startupAlerts.push({
            id: 'alert_epoch_force_settled',
            type: 'epoch_force_settled',
            severity: 'info',
            clearedWaves: slotPayload.runHeader?.clearedWaves || 0,
            dustEarned: receipt.astralDustEarned,
            message: `因底层战斗机制跨代更新，您停留在第 ${slotPayload.runHeader?.clearedWaves || 1} 关的残局已全额折算发放 +${receipt.astralDustEarned} 秘仪星尘。`,
          });
          activeCheckpoint = null;
        } else {
          // Check missing gameplay-affecting Mod packs in `contentManifest` (Doc 17 §6.2)
          const activePacks = new Set(buildDefaultContentManifest(data).map((p) => p.packId));
          const missingGameplayPacks = (runRes.envelope.contentManifest || []).filter(
            (p) => p.gameplayAffecting && !activePacks.has(p.packId),
          );
          if (missingGameplayPacks.length > 0) {
            startupAlerts.push({
              id: 'alert_missing_mod_packs',
              type: 'missing_mod_packs',
              severity: 'warning',
              missingPacks: missingGameplayPacks,
              message: `当前未完残局引用了尚未加载的扩展内容包：${missingGameplayPacks.map((p) => p.packId).join(', ')}`,
            });
          }

          const repaired = sanitizeAndRepairCheckpoint(slotPayload, data);
          if (!repaired.ok) {
            if (repaired.reason === 'missing_primary_hero_force_settle' && repaired.checkpoint) {
              const receipt = buildMetaSettlementReceipt(repaired.checkpoint, 'abandoned', metaProfile, data);
              applyMetaSettlementReceipt(metaProfile, receipt, repaired.checkpoint, isoNow(), data);
              const tomb = {
                status: 'terminated',
                runId: runId || 'missing_hero_run',
                reason: 'epoch_force_settled',
                terminatedAtIso: isoNow(),
                pendingMetaReceipt: receipt,
              };
              if (!readOnlyDowngradeLock) {
                await writeDomainAtomic('active_run', tomb, { overwriteAllSlots: true });
                await writeDomainAtomic('meta_profile', metaProfile);
              }
              startupAlerts.push({
                id: 'alert_missing_hero_settled',
                type: 'missing_primary_hero_settled',
                severity: 'warning',
                dustEarned: receipt.astralDustEarned,
                message: `残局主战角色定义已下架，已为您按进度全额结算 +${receipt.astralDustEarned} 秘仪星尘。`,
              });
            } else {
              // Tier 3: Isolate broken active_run while preserving 100% of meta_profile!
              startupAlerts.push({
                id: 'alert_run_tier3_isolated',
                type: 'run_corrupt_isolated',
                severity: 'warning',
                message: '单局残局存档结构异常已隔离清理，您的局外星盘与成就进度 100% 完好无损。',
              });
            }
            activeCheckpoint = null;
          } else {
            activeCheckpoint = repaired.checkpoint;
            if (runRes.recoveredFromBackup) {
              startupAlerts.push({
                id: 'alert_run_backup_recovered',
                type: 'backup_rollback',
                severity: 'info',
                message: '检测到上次关卡存档写入中断，已自动恢复至最近健康检查点。',
              });
            }
            if (repaired.repaired) {
              startupAlerts.push({
                id: 'alert_run_sanitized',
                type: 'semantic_sanitized',
                severity: 'info',
                logs: repaired.repairLogs,
                message: repaired.repairLogs.join('；'),
              });
            }
          }
        }
      }
    } else if (runRes.status === 'all_slots_corrupt') {
      // Tier 3: Isolate destroyed active_run without touching meta_profile!
      startupAlerts.push({
        id: 'alert_run_all_corrupt',
        type: 'run_corrupt_isolated',
        severity: 'warning',
        message: '单局残局存档损坏已隔离重置，局外养成主档 100% 完好，可随时开启新局。',
      });
    }

    return {
      metaProfile,
      activeCheckpoint,
      runHistory,
      settings,
      startupAlerts,
      readOnlyDowngradeLock,
    };
  }

  /**
   * Brotato-Style Save Point #1: Non-final wave portal exit checkpoint (`1 <= clearedWaves < finalWave`).
   */
  async function saveWaveCheckpoint(checkpointSave) {
    return writeDomainAtomic('active_run', checkpointSave);
  }

  /**
   * Brotato-Style Save Point #2: Terminal Settlement (Defeat popup frame / Final-wave portal exit / Abandon).
   * Executes the exact 2-phase Tombstone + Idempotent Meta Receipt commit (Doc 17 §7.1)!
   */
  async function commitTerminalSettlement({
    runState,
    outcome,
    reason = outcome,
    metaProfile,
    runHistory,
    lethalSource = null,
    battleReport = null,
  }) {
    const nowIso = isoNow();
    const receipt = buildMetaSettlementReceipt(runState, outcome, metaProfile, data);

    // Phase 1: Write `RunTerminatedTombstone` across BOTH ping-pong slots & bak1 of `active_run` FIRST!
    const tombstone = {
      status: 'terminated',
      runId: runState.runHeader.runId,
      reason,
      terminatedAtIso: nowIso,
      pendingMetaReceipt: receipt,
    };
    await writeDomainAtomic('active_run', tombstone, { overwriteAllSlots: true });

    // Phase 2: Idempotently apply receipt to `meta_profile` & append `run_history`
    const applyRes = applyMetaSettlementReceipt(metaProfile, receipt, runState, nowIso, data);
    await writeDomainAtomic('meta_profile', metaProfile);

    if (battleReport && runHistory) {
      runHistory.entries.unshift(battleReport);
      if (runHistory.entries.length > GAME_CONFIG.HISTORY_MAX_ENTRIES) {
        runHistory.entries.length = GAME_CONFIG.HISTORY_MAX_ENTRIES;
      }
      await writeDomainAtomic('run_history', runHistory);
    }

    return {
      ok: true,
      tombstone,
      receipt,
      newUnlocks: applyRes.newUnlocks,
    };
  }

  /**
   * Overwrites an unfinished active checkpoint when confirming a brand-new run (`replaced_by_new_run`, Doc 17 §2.2 ①).
   */
  async function clearOldRunForNewRun(oldRunId = 'old_run') {
    const tomb = {
      status: 'terminated',
      runId: oldRunId,
      reason: 'replaced_by_new_run',
      terminatedAtIso: isoNow(),
      pendingMetaReceipt: null,
    };
    return writeDomainAtomic('active_run', tomb, { overwriteAllSlots: true });
  }

  async function writeTerminalTombstone(tombstonePayload) {
    return writeDomainAtomic('active_run', tombstonePayload, { overwriteAllSlots: true });
  }

  async function saveMetaProfile(metaProfile) {
    return writeDomainAtomic('meta_profile', metaProfile);
  }

  async function saveClientSettings(settings) {
    return writeDomainAtomic('client_settings', settings);
  }

  async function saveRunHistory(runHistory) {
    return writeDomainAtomic('run_history', runHistory);
  }

  /**
   * Exports a portable `.astral.json` bundle containing all 4 save domains with integrity checksum.
   */
  function exportBundleJson({ metaProfile, activeCheckpoint, runHistory, settings }) {
    const nowIso = isoNow();
    const bundlePayload = {
      meta_profile: wrapSaveEnvelope('meta_profile', metaProfile, Math.max(1, domainSeq.meta_profile), { savedAtIso: nowIso, data }),
      active_run: activeCheckpoint
        ? wrapSaveEnvelope('active_run', activeCheckpoint, Math.max(1, domainSeq.active_run), { savedAtIso: nowIso, data })
        : null,
      run_history: wrapSaveEnvelope('run_history', runHistory, Math.max(1, domainSeq.run_history), { savedAtIso: nowIso, data }),
      client_settings: wrapSaveEnvelope('client_settings', settings, Math.max(1, domainSeq.client_settings), { savedAtIso: nowIso, data }),
    };
    const bundleEnvelope = wrapSaveEnvelope('bundle', bundlePayload, 1, { savedAtIso: nowIso, data });
    return JSON.stringify(bundleEnvelope, null, 2);
  }

  /**
   * Validates and imports a `.astral.json` bundle, overwriting the global single save cleanly.
   */
  async function importBundleJson(jsonText) {
    let parsed = null;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return { ok: false, reason: 'invalid_json', reasonText: '存档文件不是合法的 JSON 格式' };
    }

    if (!parsed || parsed.magic !== GAME_CONFIG.SAVE_MAGIC) {
      return { ok: false, reason: 'bad_magic', reasonText: '不是有效的星界秘匣存档包 (.astral.json)' };
    }
    if (parsed.schemaVersion > GAME_CONFIG.SAVE_SCHEMA_VERSION) {
      return {
        ok: false,
        reason: 'downgrade_guard',
        reasonText: '该存档来自更高版本客户端，请先更新客户端后再导入',
      };
    }

    const expectedBundleHash = crc32Hex(canonicalizeJson(parsed.payload));
    const storedBundleHash = String(parsed.checksum ?? parsed.crc32Hex ?? '').toLowerCase();
    if (storedBundleHash !== expectedBundleHash.toLowerCase()) {
      return { ok: false, reason: 'checksum_mismatch', reasonText: '存档包校验和不匹配，文件可能已损坏' };
    }

    const inner = parsed.payload || {};
    if (!inner.meta_profile?.payload) {
      return { ok: false, reason: 'missing_meta_profile', reasonText: '存档包缺少局外主档数据' };
    }

    readOnlyDowngradeLock = false;
    const sanMeta = sanitizeMetaProfile(inner.meta_profile.payload, data);
    await writeDomainAtomic('meta_profile', sanMeta.profile, { overwriteAllSlots: true });

    let restoredCheckpoint = null;
    if (inner.active_run?.payload?.status === 'active_checkpoint') {
      const rep = sanitizeAndRepairCheckpoint(inner.active_run.payload, data);
      if (rep.ok && !sanMeta.profile.settledRunIds.includes(rep.checkpoint.runHeader.runId)) {
        restoredCheckpoint = rep.checkpoint;
        await writeDomainAtomic('active_run', restoredCheckpoint, { overwriteAllSlots: true });
      } else {
        await clearOldRunForNewRun('imported_terminated');
      }
    } else {
      await clearOldRunForNewRun('imported_empty');
    }

    const importedHistory = {
      maxEntries: GAME_CONFIG.HISTORY_MAX_ENTRIES,
      entries: Array.isArray(inner.run_history?.payload?.entries)
        ? inner.run_history.payload.entries.slice(0, GAME_CONFIG.HISTORY_MAX_ENTRIES)
        : [],
    };
    await writeDomainAtomic('run_history', importedHistory, { overwriteAllSlots: true });

    const importedSettings = {
      ...createDefaultClientSettings(),
      ...(inner.client_settings?.payload || {}),
    };
    await writeDomainAtomic('client_settings', importedSettings, { overwriteAllSlots: true });

    return {
      ok: true,
      metaProfile: sanMeta.profile,
      activeCheckpoint: restoredCheckpoint,
      runHistory: importedHistory,
      settings: importedSettings,
    };
  }

  async function resetCareerCompletely(retainedSettings) {
    readOnlyDowngradeLock = false;
    await storage.clearAll();
    const freshMeta = createDefaultMetaProfile();
    const freshHistory = createDefaultRunHistory();
    const freshSettings = retainedSettings || createDefaultClientSettings();
    await writeDomainAtomic('meta_profile', freshMeta, { overwriteAllSlots: true });
    await writeDomainAtomic('run_history', freshHistory, { overwriteAllSlots: true });
    await writeDomainAtomic('client_settings', freshSettings, { overwriteAllSlots: true });
    return {
      metaProfile: freshMeta,
      activeCheckpoint: null,
      runHistory: freshHistory,
      settings: freshSettings,
    };
  }

  return {
    storage,
    loadAllOnStartup,
    saveWaveCheckpoint,
    commitTerminalSettlement,
    writeTerminalTombstone,
    clearOldRunForNewRun,
    saveMetaProfile,
    saveClientSettings,
    saveRunHistory,
    exportBundleJson,
    importBundleJson,
    resetCareerCompletely,
    isReadOnlyLocked: () => readOnlyDowngradeLock,
  };
}

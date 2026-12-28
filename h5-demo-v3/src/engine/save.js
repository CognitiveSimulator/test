// Save system: storage adapter (localStorage / injected / in-memory), single-slot per-stage checkpoint,
// run history (last 20) and settings.

const PREFIX = 'astral_v3_';
export const SAVE_VERSION = 3;
export const KEYS = Object.freeze({
  checkpoint: `${PREFIX}active_checkpoint`,
  history: `${PREFIX}run_history`,
  settings: `${PREFIX}settings`,
  meta: `${PREFIX}meta_profile`,
});

export function createMemoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
    keys: () => Array.from(map.keys()),
    _map: map,
  };
}

/** Resolve a usable storage adapter: injected → globalThis.localStorage → in-memory. Never throws. */
export function createStorageAdapter(storage) {
  let backend = null;
  if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') backend = storage;
  else if (storage instanceof Map) {
    backend = {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    };
  } else {
    try {
      const ls = typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined;
      if (ls && typeof ls.getItem === 'function') {
        const probe = `${PREFIX}__probe`;
        ls.setItem(probe, '1');
        ls.removeItem(probe);
        backend = ls;
      }
    } catch (_) {
      backend = null;
    }
  }
  if (!backend) backend = createMemoryStorage();
  const memoryFallback = createMemoryStorage();
  return {
    backend,
    readJson(key, fallback = null) {
      try {
        const raw = backend.getItem(key);
        if (raw == null) {
          const m = memoryFallback.getItem(key);
          return m == null ? fallback : JSON.parse(m);
        }
        return JSON.parse(raw);
      } catch (_) {
        return fallback;
      }
    },
    writeJson(key, value) {
      const raw = JSON.stringify(value);
      try {
        backend.setItem(key, raw);
      } catch (_) {
        memoryFallback.setItem(key, raw); // quota or private mode
      }
    },
    remove(key) {
      try { if (backend.removeItem) backend.removeItem(key); } catch (_) { /* ignore */ }
      memoryFallback.removeItem(key);
    },
  };
}

export function createSaveManager(storage) {
  const adapter = createStorageAdapter(storage);
  return {
    adapter,
    loadCheckpoint() {
      const cp = adapter.readJson(KEYS.checkpoint, null);
      if (!cp || cp.tombstone || cp.terminated || cp.version !== SAVE_VERSION || !cp.run) return null;
      return cp;
    },
    saveCheckpoint(cp) {
      adapter.writeJson(KEYS.checkpoint, { ...cp, version: SAVE_VERSION });
    },
    /** Tombstone on defeat / victory / abandon so the run cannot be continued. */
    clearCheckpoint(reason = 'terminated', at = 0) {
      adapter.writeJson(KEYS.checkpoint, { tombstone: true, terminated: true, reason, at, version: SAVE_VERSION });
    },
    loadHistory() {
      const h = adapter.readJson(KEYS.history, []);
      return Array.isArray(h) ? h : [];
    },
    pushHistory(entry) {
      const h = this.loadHistory();
      h.unshift(entry);
      const trimmed = h.slice(0, 20);
      adapter.writeJson(KEYS.history, trimmed);
      return trimmed;
    },
    loadSettings(defaults) {
      const s = adapter.readJson(KEYS.settings, null);
      return { ...defaults, ...(s && typeof s === 'object' ? s : {}) };
    },
    saveSettings(settings) {
      adapter.writeJson(KEYS.settings, settings);
    },
    loadMetaProfile() {
      return adapter.readJson(KEYS.meta, null) || { totalRuns: 0, wins: 0, bestStage: 0, totalKills: 0 };
    },
    saveMetaProfile(profile) {
      adapter.writeJson(KEYS.meta, profile);
    },
  };
}

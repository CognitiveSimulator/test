// Deterministic seeded PRNG (Mulberry32) with named substreams + serializable state.
// 100% headless: no window/document usage.

export const STREAM_NAMES = Object.freeze(['combat', 'loot', 'deck', 'interactable', 'event']);

/** FNV-1a 32-bit hash for strings / numbers → uint32 seed. */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  const str = parts.map((p) => String(p)).join('|');
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // final avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** One Mulberry32 step: returns [floatIn01, nextState]. */
export function mulberry32Step(state) {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const out = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [out, s];
}

export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed >>> 0 : hashSeed(seed)) >>> 0;
  const rng = {
    next() {
      const [v, s] = mulberry32Step(state);
      state = s;
      return v;
    },
    /** float in [min, max) */
    range(min, max) {
      return min + (max - min) * rng.next();
    },
    /** integer in [min, max] inclusive */
    int(min, max) {
      return Math.floor(min + (max - min + 1) * rng.next());
    },
    chance(p) {
      if (p <= 0) return false;
      if (p >= 1) return true;
      return rng.next() < p;
    },
    pick(arr) {
      if (!arr || arr.length === 0) return undefined;
      return arr[Math.floor(rng.next() * arr.length)];
    },
    /** Fisher-Yates in place; returns same array. */
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng.next() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    },
    /** Pick up to n distinct elements. */
    sample(arr, n) {
      const copy = arr.slice();
      rng.shuffle(copy);
      return copy.slice(0, Math.max(0, n));
    },
    /** entries: [{ value, weight }] or [[value, weight]] */
    weighted(entries) {
      const list = entries.map((e) => (Array.isArray(e) ? { value: e[0], weight: e[1] } : e));
      const total = list.reduce((s, e) => s + Math.max(0, e.weight || 0), 0);
      if (total <= 0) return list.length ? list[0].value : undefined;
      let roll = rng.next() * total;
      for (const e of list) {
        roll -= Math.max(0, e.weight || 0);
        if (roll < 0) return e.value;
      }
      return list[list.length - 1].value;
    },
    getState() {
      return state >>> 0;
    },
    setState(s) {
      state = (s >>> 0);
    },
  };
  return rng;
}

/**
 * Named substreams derived from one run seed. Each stream is independent so that
 * e.g. combat randomness never perturbs loot rolls.
 */
export function createPrngStreams(seed, savedState = null) {
  const streams = {};
  for (const name of STREAM_NAMES) {
    streams[name] = createRng(hashSeed(seed, 'stream', name));
  }
  const api = {
    seed,
    ...streams,
    get(name) {
      if (!streams[name]) streams[name] = createRng(hashSeed(seed, 'stream', name));
      return streams[name];
    },
    /** Reseed every stream deterministically for a given stage (checkpoint-stable). */
    reseedForStage(stage) {
      for (const name of Object.keys(streams)) {
        streams[name].setState(hashSeed(seed, 'stage', stage, name));
      }
    },
    serialize() {
      const out = { seed, states: {} };
      for (const name of Object.keys(streams)) out.states[name] = streams[name].getState();
      return out;
    },
    restore(data) {
      if (!data || !data.states) return;
      for (const [name, st] of Object.entries(data.states)) {
        api.get(name).setState(st);
      }
    },
  };
  if (savedState) api.restore(savedState);
  return api;
}

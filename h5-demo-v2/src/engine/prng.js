/**
 * Deterministic PRNG Architecture (Doc 17 §4)
 * - MurmurHash3_x86_128 stream seeding + sfc32 4-uint32 generator
 * - 100% pure 32-bit integer arithmetic & Math.imul (zero Math.random(), zero Math.sin/cos)
 * - 7 orthogonal persisted streams + isolated non-persisted cosmeticRng
 */

import { RNG_STREAM_IDS } from '../core/contracts.js';

const SEED_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
let fallbackSeedCounter = 0x517cc1b7;

function utf8Bytes(str) {
  const s = String(str ?? '');
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(++i);
      code = 0x10000 + (((code & 0x3ff) << 10) | (low & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

function rotl32(x, r) {
  return ((x << r) | (x >>> (32 - r))) >>> 0;
}

function fmix32(h) {
  h >>>= 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Pure integer MurmurHash3_x86_128 returning four uint32 words [h1, h2, h3, h4].
 */
export function murmurHash3_x86_128(key, seed = 0) {
  const data = utf8Bytes(key);
  const len = data.length;
  const nblocks = (len / 16) | 0;

  let h1 = seed >>> 0;
  let h2 = seed >>> 0;
  let h3 = seed >>> 0;
  let h4 = seed >>> 0;

  const c1 = 0x239b961b;
  const c2 = 0xab0e9789;
  const c3 = 0x38b34ae5;
  const c4 = 0xa1e38b93;

  for (let i = 0; i < nblocks; i++) {
    const base = i * 16;
    let k1 =
      (data[base] |
        (data[base + 1] << 8) |
        (data[base + 2] << 16) |
        (data[base + 3] << 24)) >>> 0;
    let k2 =
      (data[base + 4] |
        (data[base + 5] << 8) |
        (data[base + 6] << 16) |
        (data[base + 7] << 24)) >>> 0;
    let k3 =
      (data[base + 8] |
        (data[base + 9] << 8) |
        (data[base + 10] << 16) |
        (data[base + 11] << 24)) >>> 0;
    let k4 =
      (data[base + 12] |
        (data[base + 13] << 8) |
        (data[base + 14] << 16) |
        (data[base + 15] << 24)) >>> 0;

    k1 = Math.imul(k1, c1) >>> 0;
    k1 = rotl32(k1, 15);
    k1 = Math.imul(k1, c2) >>> 0;
    h1 ^= k1;
    h1 = rotl32(h1, 19);
    h1 = (h1 + h2) >>> 0;
    h1 = (Math.imul(h1, 5) + 0x561ccd1b) >>> 0;

    k2 = Math.imul(k2, c2) >>> 0;
    k2 = rotl32(k2, 16);
    k2 = Math.imul(k2, c3) >>> 0;
    h2 ^= k2;
    h2 = rotl32(h2, 17);
    h2 = (h2 + h3) >>> 0;
    h2 = (Math.imul(h2, 5) + 0x0bcaa747) >>> 0;

    k3 = Math.imul(k3, c3) >>> 0;
    k3 = rotl32(k3, 17);
    k3 = Math.imul(k3, c4) >>> 0;
    h3 ^= k3;
    h3 = rotl32(h3, 15);
    h3 = (h3 + h4) >>> 0;
    h3 = (Math.imul(h3, 5) + 0x96cd1c35) >>> 0;

    k4 = Math.imul(k4, c4) >>> 0;
    k4 = rotl32(k4, 18);
    k4 = Math.imul(k4, c1) >>> 0;
    h4 ^= k4;
    h4 = rotl32(h4, 13);
    h4 = (h4 + h1) >>> 0;
    h4 = (Math.imul(h4, 5) + 0x32ac3b17) >>> 0;
  }

  const tail = nblocks * 16;
  let k1 = 0;
  let k2 = 0;
  let k3 = 0;
  let k4 = 0;

  switch (len & 15) {
    case 15:
      k4 ^= data[tail + 14] << 16;
    // falls through
    case 14:
      k4 ^= data[tail + 13] << 8;
    // falls through
    case 13:
      k4 ^= data[tail + 12];
      k4 = Math.imul(k4, c4) >>> 0;
      k4 = rotl32(k4, 18);
      k4 = Math.imul(k4, c1) >>> 0;
      h4 ^= k4;
    // falls through
    case 12:
      k3 ^= data[tail + 11] << 24;
    // falls through
    case 11:
      k3 ^= data[tail + 10] << 16;
    // falls through
    case 10:
      k3 ^= data[tail + 9] << 8;
    // falls through
    case 9:
      k3 ^= data[tail + 8];
      k3 = Math.imul(k3, c3) >>> 0;
      k3 = rotl32(k3, 17);
      k3 = Math.imul(k3, c4) >>> 0;
      h3 ^= k3;
    // falls through
    case 8:
      k2 ^= data[tail + 7] << 24;
    // falls through
    case 7:
      k2 ^= data[tail + 6] << 16;
    // falls through
    case 6:
      k2 ^= data[tail + 5] << 8;
    // falls through
    case 5:
      k2 ^= data[tail + 4];
      k2 = Math.imul(k2, c2) >>> 0;
      k2 = rotl32(k2, 16);
      k2 = Math.imul(k2, c3) >>> 0;
      h2 ^= k2;
    // falls through
    case 4:
      k1 ^= data[tail + 3] << 24;
    // falls through
    case 3:
      k1 ^= data[tail + 2] << 16;
    // falls through
    case 2:
      k1 ^= data[tail + 1] << 8;
    // falls through
    case 1:
      k1 ^= data[tail];
      k1 = Math.imul(k1, c1) >>> 0;
      k1 = rotl32(k1, 15);
      k1 = Math.imul(k1, c2) >>> 0;
      h1 ^= k1;
      break;
    default:
      break;
  }

  h1 = (h1 ^ len) >>> 0;
  h2 = (h2 ^ len) >>> 0;
  h3 = (h3 ^ len) >>> 0;
  h4 = (h4 ^ len) >>> 0;

  h1 = (h1 + h2) >>> 0;
  h1 = (h1 + h3) >>> 0;
  h1 = (h1 + h4) >>> 0;
  h2 = (h2 + h1) >>> 0;
  h3 = (h3 + h1) >>> 0;
  h4 = (h4 + h1) >>> 0;

  h1 = fmix32(h1);
  h2 = fmix32(h2);
  h3 = fmix32(h3);
  h4 = fmix32(h4);

  h1 = (h1 + h2) >>> 0;
  h1 = (h1 + h3) >>> 0;
  h1 = (h1 + h4) >>> 0;
  h2 = (h2 + h1) >>> 0;
  h3 = (h3 + h1) >>> 0;
  h4 = (h4 + h1) >>> 0;

  if ((h1 | h2 | h3 | h4) === 0) {
    h4 = 1;
  }
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * Creates a deterministic sfc32 PRNG stream from either a string seed or serialized state.
 */
export function createSfc32Stream(seedOrState) {
  let a = 0;
  let b = 0;
  let c = 0;
  let d = 1;
  let calls = 0;

  function rawStep() {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    return t >>> 0;
  }

  function initFromSeed(seedText) {
    const words = murmurHash3_x86_128(String(seedText), 0x9e3779b9);
    a = words[0];
    b = words[1];
    c = words[2];
    d = words[3];
    // Warm up 12 iterations per Doc 17 §4.2
    for (let i = 0; i < 12; i++) {
      rawStep();
    }
    calls = 0;
  }

  function restore(state) {
    if (!state || typeof state !== 'object') {
      throw new Error('Invalid PRNG serialized state');
    }
    a = Number(state.a) >>> 0;
    b = Number(state.b) >>> 0;
    c = Number(state.c) >>> 0;
    d = Number(state.d) >>> 0;
    if ((a | b | c | d) === 0) {
      d = 1;
    }
    calls = Math.max(0, Math.floor(Number(state.calls) || 0));
  }

  if (seedOrState && typeof seedOrState === 'object' && 'a' in seedOrState) {
    restore(seedOrState);
  } else {
    initFromSeed(seedOrState ?? 'AST-0000-0000');
  }

  function nextUint32() {
    const val = rawStep();
    calls += 1;
    return val;
  }

  function nextFloat() {
    return nextUint32() / 4294967296;
  }

  function nextRange(min, max) {
    return min + (max - min) * nextFloat();
  }

  function nextInt(min, maxInclusive) {
    const lo = Math.ceil(min);
    const hi = Math.floor(maxInclusive);
    if (hi <= lo) return lo;
    const span = hi - lo + 1;
    return lo + Math.floor(nextFloat() * span);
  }

  function chance(probability) {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return nextFloat() < probability;
  }

  function pickOne(items) {
    if (!Array.isArray(items) || items.length === 0) return null;
    return items[nextInt(0, items.length - 1)];
  }

  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = nextInt(0, i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function shuffled(items) {
    const copy = Array.from(items || []);
    return shuffleInPlace(copy);
  }

  function sampleWithoutReplacement(items, count) {
    if (!Array.isArray(items) || items.length === 0 || count <= 0) return [];
    const copy = Array.from(items);
    const take = Math.min(copy.length, Math.floor(count));
    const result = [];
    for (let i = 0; i < take; i++) {
      const idx = nextInt(i, copy.length - 1);
      const tmp = copy[i];
      copy[i] = copy[idx];
      copy[idx] = tmp;
      result.push(copy[i]);
    }
    return result;
  }

  function pickWeighted(items, weightFn = (x) => x.weight ?? 1) {
    if (!Array.isArray(items) || items.length === 0) return null;
    let total = 0;
    const weights = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const w = Number(weightFn(items[i], i));
      const clean = Number.isFinite(w) && w > 0 ? w : 0;
      weights[i] = clean;
      total += clean;
    }
    if (total <= 0) return null;
    let roll = nextFloat() * total;
    let lastPositiveIdx = -1;
    for (let i = 0; i < items.length; i++) {
      const w = weights[i];
      if (w <= 0) continue;
      lastPositiveIdx = i;
      if (roll < w) return items[i];
      roll -= w;
    }
    return lastPositiveIdx >= 0 ? items[lastPositiveIdx] : null;
  }

  function sampleWeightedWithoutReplacement(items, count, weightFn = (x) => x.weight ?? 1) {
    if (!Array.isArray(items) || items.length === 0 || count <= 0) return [];
    const pool = Array.from(items);
    const picked = [];
    const limit = Math.min(pool.length, Math.floor(count));
    for (let k = 0; k < limit; k++) {
      const choice = pickWeighted(pool, weightFn);
      if (!choice) break;
      picked.push(choice);
      const idx = pool.indexOf(choice);
      if (idx >= 0) pool.splice(idx, 1);
    }
    return picked;
  }

  function serialize() {
    return { a: a >>> 0, b: b >>> 0, c: c >>> 0, d: d >>> 0, calls };
  }

  function clone() {
    return createSfc32Stream(serialize());
  }

  return {
    nextUint32,
    nextFloat,
    nextRange,
    nextInt,
    chance,
    pickOne,
    shuffleInPlace,
    shuffled,
    sampleWithoutReplacement,
    pickWeighted,
    sampleWeightedWithoutReplacement,
    serialize,
    restore,
    clone,
    getCalls: () => calls,
  };
}

/**
 * Generates a readable 12-char master seed code (e.g. 'AST-7K2M-9P4X') without Math.random().
 */
export function generateMasterSeedText(nowFn = () => Date.now()) {
  let w0 = 0;
  let w1 = 0;
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buf = new Uint32Array(2);
    globalThis.crypto.getRandomValues(buf);
    w0 = buf[0] >>> 0;
    w1 = buf[1] >>> 0;
  } else {
    const now = Math.floor(Number(nowFn()) || 0);
    fallbackSeedCounter = (Math.imul(fallbackSeedCounter, 1664525) + 1013904223) >>> 0;
    const hash = murmurHash3_x86_128(`${now}::${fallbackSeedCounter}`, fallbackSeedCounter);
    w0 = hash[0];
    w1 = hash[1];
  }

  const stream = createSfc32Stream(`ENTROPY::${w0}::${w1}`);
  let partA = '';
  let partB = '';
  for (let i = 0; i < 4; i++) {
    partA += SEED_ALPHABET[stream.nextUint32() & 31];
    partB += SEED_ALPHABET[stream.nextUint32() & 31];
  }
  return `AST-${partA}-${partB}`;
}

export function normalizeSeedText(customSeedText, nowFn = () => Date.now()) {
  const trimmed = typeof customSeedText === 'string' ? customSeedText.trim() : '';
  if (trimmed.length > 0) {
    return { masterSeedText: trimmed, isCustomSeededRun: true };
  }
  return { masterSeedText: generateMasterSeedText(nowFn), isCustomSeededRun: false };
}

/**
 * Creates the 7 orthogonal gameplay PRNG streams (Doc 17 §4.2–4.3).
 */
export function createRngCluster(masterSeedText = 'AST-DEFAULT-SEED') {
  let currentMasterSeed = String(masterSeedText);
  const streams = {};
  for (const streamId of RNG_STREAM_IDS) {
    streams[streamId] = createSfc32Stream(`${currentMasterSeed}::${streamId}`);
  }

  function getStream(streamId) {
    const s = streams[streamId];
    if (!s) {
      throw new Error(`Unknown RNG stream: ${streamId}`);
    }
    return s;
  }

  function serialize() {
    const out = {};
    for (const streamId of RNG_STREAM_IDS) {
      out[streamId] = streams[streamId].serialize();
    }
    return {
      masterSeedText: currentMasterSeed,
      streams: out,
    };
  }

  function restore(saved) {
    if (!saved || typeof saved !== 'object') {
      throw new Error('Invalid saved rngState');
    }
    currentMasterSeed = String(saved.masterSeedText || currentMasterSeed);
    for (const streamId of RNG_STREAM_IDS) {
      const savedStream = saved.streams?.[streamId];
      if (savedStream) {
        streams[streamId].restore(savedStream);
      } else {
        streams[streamId] = createSfc32Stream(`${currentMasterSeed}::${streamId}`);
      }
    }
  }

  return {
    get masterSeedText() {
      return currentMasterSeed;
    },
    streams,
    getStream,
    combat: streams.combat,
    draft: streams.draft,
    skillBook: streams.skillBook,
    merchant: streams.merchant,
    lootChest: streams.lootChest,
    removal: streams.removal,
    event: streams.event,
    serialize,
    restore,
  };
}

export function restoreRngCluster(savedRngState) {
  const cluster = createRngCluster(savedRngState?.masterSeedText || 'AST-RESTORE-SEED');
  if (savedRngState) {
    cluster.restore(savedRngState);
  }
  return cluster;
}

/**
 * Isolated non-persisted cosmetic PRNG for particles, floating text offsets, and audio jitter.
 * Never touches or advances gameplay RNG streams (Doc 17 §4.1).
 */
export function createCosmeticRng(seed = 'COSMETIC_FX_STREAM_V2') {
  return createSfc32Stream(seed);
}

export const cosmeticRng = createCosmeticRng();

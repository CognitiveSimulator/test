// Pure helpers + defensive adapters between engine/data shapes and UI.
import {
  resolveCardSpec,
  computeEffectiveCardCost,
  computeHyperbolicStack,
  SYNERGY_TAG_META,
} from '../core/contracts.js';
import { ctx } from './context.js';

export const TYPE_META = {
  attack: { label: '攻击', cls: 't-attack' },
  skill: { label: '技能', cls: 't-skill' },
  power: { label: '能力', cls: 't-power' },
  status: { label: '状态', cls: 't-status' },
};
export const RARITY_LABEL = { white: '白装', green: '绿装', red: '红装' };
export const CARD_RARITY_LABEL = { starter: '基础', common: '普通', uncommon: '精良', rare: '稀有', special: '特殊' };
export const ARCH_LABEL = { basic: '通用', aegis: '星盾', shiv: '飞刃', summon: '灵契', echo: '星轨', status: '干扰' };
export const KIND_LABEL = { ranged: '远程', melee: '近战' };

export const STAT_LABELS = {
  maxHp: '生命上限', attackPower: '攻击力', spellPower: '法术强度', strength: '力量', dexterity: '敏捷', armor: '护甲', magicResist: '魔抗',
  moveSpeed: '移速', pickupRadius: '拾取范围', attackCharge: '普攻充能', autoCharge: '自动充能',
  cdHastePct: '冷却急速', weaponHastePct: '武器攻速', critRatePct: '暴击率', critDmgPct: '暴击伤害',
  allDmgPct: '全伤害', skillDmgPct: '技能伤害', weaponDmgPct: '武器伤害', summonDmgPct: '召唤伤害',
  areaSizePct: '范围', shieldGainPct: '护盾获取', shieldCapMult: '护盾上限', dodgePct: '闪避',
  dmgReductionPct: '减伤', goldGainPct: '金币获取', xpGainPct: '经验获取', handSlotBonus: '手牌槽',
  energyCostPct: '卡牌耗能', multicastChancePct: '多重施放', pierceBonus: '穿透', bounceBonus: '弹射',
  projCountBonus: '弹道数', summonDurationPct: '召唤时长', lifeOnKill: '击杀回血', lifeOnHit: '命中回血',
  armorPenPct: '护甲穿透',
};

export const STAT_SHORT = {
  maxHp: '血', attackPower: '攻', spellPower: '法', strength: '力量', dexterity: '敏捷', armor: '甲', magicResist: '抗',
  moveSpeed: '速', attackCharge: '充', weaponHastePct: '攻速', critRatePct: '暴',
  skillDmgPct: '技伤', shieldGainPct: '盾', allDmgPct: '伤',
};

export function fmtStatDelta(stat, val, op) {
  if (typeof val !== 'number' || !isFinite(val)) return '';
  const isPct = op === 'incPct' || /Pct$/.test(stat);
  const short = STAT_SHORT[stat] || STAT_LABELS[stat] || stat;
  if (isPct) return `+${Math.round(val * 100)}%${short}`;
  const numStr = Math.abs(val - Math.round(val)) < 0.05 ? String(Math.round(val)) : val.toFixed(1);
  return `+${numStr}${short}`;
}

export function fmtStatVal(stat, val, op) {
  if (typeof val !== 'number' || !isFinite(val)) return '0';
  const isPct = op === 'incPct' || /Pct$/.test(stat);
  if (isPct) return `${+(val * 100).toFixed(1)}%`;
  return String(+val.toFixed(2));
}

export function tagMeta(tag) {
  return SYNERGY_TAG_META?.[tag] || { label: tag, color: '#94A3B8', icon: '✦' };
}

export function computeCardDynamicPreview(spec, counters) {
  if (!spec || !counters) return null;
  const effs = Array.isArray(spec.effects) ? spec.effects : [];
  for (const eff of effs) {
    const sc = eff && eff.scaleByCounter;
    if (!sc || !sc.counter) continue;
    const raw = Number(counters[sc.counter] || 0);
    const per = Number(sc.per || 0);
    const cap = sc.cap != null ? Number(sc.cap) : Infinity;
    const bonus = Math.min(cap, raw * per);
    if (sc.mode === 'extraHits') {
      const baseHits = Number(eff.hits || 1);
      const total = Math.floor(baseHits + bonus);
      return `⚡ 当前 ${total} 段`;
    }
    if (sc.mode === 'pctDmg') {
      return `⚡ 当前 +${Math.round(bonus * 100)}%`;
    }
    if (sc.mode === 'flatDmg') {
      return `⚡ 当前 +${Math.round(bonus)} 伤`;
    }
  }
  return null;
}

export function computeSynergyMatches(tags, run) {
  if (!Array.isArray(tags) || !tags.length || !run) return [];
  const tagSet = new Set(tags);
  const names = [];
  const seen = new Set();
  for (const inst of run.deck || []) {
    const def = cardDef(typeof inst === 'string' ? inst : (inst.cardId ?? inst.id));
    if (!def || seen.has(def.name)) continue;
    if (Array.isArray(def.tags) && def.tags.some((t) => tagSet.has(t))) {
      seen.add(def.name);
      names.push(def.name);
      if (names.length >= 4) return names;
    }
  }
  for (const [id, n] of Object.entries(run.items || {})) {
    if (!(n > 0)) continue;
    const def = itemDef(id);
    if (!def || seen.has(def.name)) continue;
    if (Array.isArray(def.tags) && def.tags.some((t) => tagSet.has(t))) {
      seen.add(def.name);
      names.push(def.name);
      if (names.length >= 4) return names;
    }
  }
  return names;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtNum(n, d = 0) {
  if (typeof n !== 'number' || !isFinite(n)) return '0';
  return d ? n.toFixed(d) : String(Math.round(n));
}
export function fmtDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return String(ts);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function arrLen(x) {
  if (Array.isArray(x)) return x.length;
  if (typeof x === 'number') return x;
  if (x && typeof x.length === 'number') return x.length;
  return 0;
}

// ---------- data accessors ----------
export const cardDef = (id) => ctx.data?.cardMap?.[id] || null;
export const itemDef = (id) => ctx.data?.itemMap?.[id] || null;
export const heroDef = (id) => ctx.data?.heroMap?.[id] || null;
export const weaponDef = (id) => ctx.data?.weaponMap?.[id] || null;

// ---------- icons ----------
let iconFn = null;
export function setIconProvider(fn) { iconFn = fn; }
export function icon(kind, id, opts = {}) {
  let svg = '';
  const extra = {};
  if (kind === 'item') { const d = itemDef(id); if (d) extra.rarity = d.rarity; }
  else if (kind === 'card') { const d = cardDef(id); if (d) { extra.cardType = d.cardType; extra.archetype = d.archetype; } }
  try { if (iconFn) svg = iconFn(kind, id, { ...extra, ...opts }) || ''; } catch (_) { svg = ''; }
  if (!svg) svg = fallbackIcon(kind, id);
  const size = opts.size ? ` style="--s:${opts.size}px"` : '';
  return `<span class="ico ico-${esc(kind)}"${size}>${svg}</span>`;
}
function hashHue(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 360;
}
function fallbackIcon(kind, id) {
  const name = String(id || '?');
  const hue = hashHue(name);
  const def = kind === 'item' ? itemDef(id) : kind === 'card' ? cardDef(id) : kind === 'hero' ? heroDef(id) : null;
  const ch = esc(((def && def.name) || name).trim().slice(0, 1).toUpperCase());
  return `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><linearGradient id="fg${hashHue(name)}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360} 60% 32%)"/></linearGradient></defs><circle cx="24" cy="24" r="21" fill="url(#fg${hashHue(name)})" stroke="rgba(246,217,139,.8)" stroke-width="2"/><text x="24" y="31" text-anchor="middle" font-size="22" font-weight="700" fill="#fff" font-family="sans-serif">${ch}</text></svg>`;
}

// ---------- card adapters ----------
export function normCard(raw, extra = {}) {
  if (raw == null) return null;
  if (typeof raw === 'string') raw = { cardId: raw };
  const c = raw.card && typeof raw.card === 'object' ? { ...raw.card, ...raw } : raw;
  const map = ctx.data?.cardMap || {};
  let cardId = c.cardId ?? c.defId ?? c.cardDefId;
  if (cardId == null) cardId = c.id;
  if (cardId == null) return null;
  let uid = c.uid ?? c.instanceId ?? null;
  if (uid == null && c.id != null && c.id !== cardId) uid = c.id;
  const upgraded = !!(c.upgraded ?? c.isUpgraded ?? c.plus ?? (c.upgradeLevel > 0));
  let def = map[cardId];
  if (!def) {
    def = { id: cardId, name: String(cardId), cardType: 'skill', archetype: 'basic', rarity: 'common', energyCost: 0, description: '', effects: [] };
  }
  const spec = resolveCardSpec(def, upgraded);
  return { uid, cardId, upgraded, def, spec, raw: c, ...extra };
}

export function normSlot(raw, energyCostPct = 0) {
  if (!raw) return null;
  const n = normCard(raw);
  if (!n) return null;
  const r = raw;
  let cost = r.effectiveCost ?? r.cost ?? r.maxEnergy ?? r.energyCost;
  if (typeof cost !== 'number') cost = computeEffectiveCardCost(n.spec.energyCost, energyCostPct);
  let energy = r.currentEnergy ?? r.energy ?? r.charge ?? r.curr;
  if (typeof energy !== 'number') energy = typeof r.progress === 'number' ? r.progress * cost : 0;
  n.cost = cost;
  n.energy = clamp(energy, 0, Math.max(cost, energy));
  n.ratio = cost > 0 ? clamp(energy / cost, 0, 1) : 1;
  n.readyState = r.readyState ?? null;
  n.readySince = r.readySince ?? null;
  n.manual = Boolean(r.manual ?? n.spec.manual);
  return n;
}

export function cardKeywords(spec) {
  const kws = [];
  if (spec.manual) kws.push('蓄势');
  if (spec.innate) kws.push('固有');
  if (spec.exhaust) kws.push('消耗');
  return kws;
}

// ---------- item math ----------
export function cardKillGrowthText(spec, uid, run, compact = false) {
  const skg = spec && spec.skillKillGrowth;
  if (!skg) return null;
  const kps = skg.killsPerStack ?? 5;
  const entry = (uid != null && run?.cardKillGrowth?.[uid]) || null;
  const prog = entry ? (entry.progress || 0) : 0;
  const tot = entry ? (entry.totalBonus || 0) : 0;
  const selfPct = entry ? (entry.selfBonusPct || 0) : 0;
  const statLabel = STAT_SHORT[skg.stat] || STAT_LABELS[skg.stat] || skg.stat || '';
  const perStr = fmtStatVal(skg.stat, skg.value || 0, skg.op);
  const totStr = fmtStatVal(skg.stat, tot, skg.op);
  const extraSelf = selfPct > 0 ? ` / 本牌+${Math.round(selfPct * 100)}%` : '';
  if (compact) {
    return `⚔ ${prog}/${kps}杀 · +${totStr}${statLabel}${selfPct > 0 ? `(+${Math.round(selfPct * 100)}%)` : ''}`;
  }
  if (entry) {
    return `⚔ 杀敌成长 ${prog}/${kps} 杀 · 累计 +${totStr}${statLabel}${extraSelf}`;
  }
  const baseSelf = skg.selfBonusPct ? `、本牌+${Math.round(skg.selfBonusPct * 100)}%` : '';
  return `⚔ 杀敌成长：本技每 ${kps} 杀永久 +${perStr}${statLabel}${baseSelf}`;
}

export function formatBuffSummary(b) {
  if (!b) return '';
  if (b.summary) return b.summary;
  const mods = Array.isArray(b.modifiers) ? b.modifiers : [];
  const parts = mods.map((m) => {
    const stat = m.stat ?? m.key;
    const val = m.value ?? m.amount;
    if (!stat || typeof val !== 'number') return '';
    const label = STAT_LABELS[stat] || stat;
    const isPct = m.op === 'incPct' || /Pct$/.test(stat);
    const sign = val >= 0 ? '+' : '';
    return isPct ? `${label}${sign}${Math.round(val * 100)}%` : `${label}${sign}${+val.toFixed(1)}`;
  }).filter(Boolean);
  return parts.join(' · ');
}

export function itemMathLines(def, stacks) {
  const lines = [];
  if (!def) return lines;
  const mods = Array.isArray(def.modifiers) ? def.modifiers : [];
  for (const m of mods) {
    const stat = m.stat ?? m.key ?? m.statKey;
    const per = m.value ?? m.perStack ?? m.amount;
    if (!stat || typeof per !== 'number') continue;
    const label = STAT_LABELS[stat] || stat;
    const pctStat = /Pct$/.test(stat);
    const asPct = m.op === 'incPct' || pctStat;
    const total = per * stacks;
    const sign = total >= 0 ? '+' : '';
    if (asPct) lines.push(`${label} ${sign}${+(total * 100).toFixed(1)}%（${+(per * 100).toFixed(1)}% × ${stacks}）`);
    else lines.push(`${label} ${sign}${+total.toFixed(2)}（${+per.toFixed(2)} × ${stacks}）`);
  }
  for (const t of Array.isArray(def.triggers) ? def.triggers : []) {
    if (typeof t.chance === 'number') {
      const eff = (t.stacking || def.stacking) === 'hyperbolic' ? computeHyperbolicStack(t.chance, stacks) : Math.min(1, t.chance * stacks);
      lines.push(`触发概率 ${(eff * 100).toFixed(1)}%（${(t.chance * 100).toFixed(0)}% × ${stacks}${(t.stacking || def.stacking) === 'hyperbolic' ? '，双曲线叠加' : ''}）`);
    }
  }
  return lines;
}
export function sortedItems(items) {
  const order = { red: 0, green: 1, white: 2 };
  return Object.entries(items || {})
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ id, n, def: itemDef(id) }))
    .sort((a, b) => (order[a.def?.rarity] ?? 3) - (order[b.def?.rarity] ?? 3) || b.n - a.n || String(a.id).localeCompare(String(b.id)));
}

export function groupCounts(list) {
  const m = new Map();
  for (const x of list) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()];
}

export function isTruthy(...vals) {
  for (const v of vals) if (v) return true;
  return false;
}

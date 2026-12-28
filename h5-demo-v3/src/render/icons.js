// Procedural SVG Icon Library — Astral Brass & Velvet Grimoire
// Zero external images. Returns crisp inline SVG strings for Heroes, Weapons,
// Cards, Archetypes, RoR Stackable Items, Map Interactables, Statuses, and UI badges.

import { DESIGN_TOKENS } from '../theme/design_tokens.js';

const C = DESIGN_TOKENS.colors;

function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'astral');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function escapeAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function wrapSvg(body, opts = {}) {
  const size = opts.size != null ? opts.size : 32;
  const cls = opts.className ? ` class="${escapeAttr(opts.className)}"` : '';
  const aria = opts.title
    ? ` role="img" aria-label="${escapeAttr(opts.title)}"`
    : ' aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${escapeAttr(size)}" height="${escapeAttr(size)}" fill="none"${cls}${aria}>${body}</svg>`;
}

// ---------------------------------------------------------------------------
// 1. HEROES
// ---------------------------------------------------------------------------
function renderHeroIcon(id, opts) {
  const key = String(id || '').toLowerCase();
  const primary = opts.color || (
    key.includes('vick') ? '#34D399' :
    key.includes('baal') ? '#F59E0B' :
    '#38BDF8'
  );
  const brass = opts.accent || C.brassBright;

  if (key.includes('astra')) {
    // 星轨守望者·艾拉 — Astrolabe crest + starlight shield visor
    return wrapSvg(`
      <circle cx="32" cy="32" r="28" fill="#121829" stroke="${brass}" stroke-width="2.4"/>
      <circle cx="32" cy="32" r="22" stroke="${primary}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.65"/>
      <path d="M32 10 L48 18 V33 C48 44 40.5 51.5 32 55 C23.5 51.5 16 44 16 33 V18 Z" fill="#192442" stroke="${brass}" stroke-width="2.2"/>
      <path d="M32 15 L43 21 V32.5 C43 40.5 37.5 46.5 32 49.5 C26.5 46.5 21 40.5 21 32.5 V21 Z" fill="${primary}" fill-opacity="0.22"/>
      <path d="M32 19 L35 28 L44 31 L35 34 L32 43 L29 34 L20 31 L29 28 Z" fill="${primary}" stroke="${brass}" stroke-width="1.2"/>
      <circle cx="32" cy="31" r="3.2" fill="#F5EFE4"/>
      <path d="M13 21 A22 22 0 0 1 51 21" stroke="${brass}" stroke-width="1.4" opacity="0.7"/>
      <circle cx="32" cy="8" r="2.2" fill="${brass}"/>
    `, opts);
  }

  if (key.includes('vick')) {
    // 影刃炼金师·维克 — Hooded shadow mask + crossed emerald alchemical daggers
    return wrapSvg(`
      <circle cx="32" cy="32" r="28" fill="#111926" stroke="${brass}" stroke-width="2.4"/>
      <path d="M16 48 L46 14 L50 18 L22 50 Z" fill="${primary}" fill-opacity="0.28" stroke="${primary}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M48 48 L18 14 L14 18 L42 50 Z" fill="${primary}" fill-opacity="0.28" stroke="${primary}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M32 13 C43 13 49 23 47 36 C45 45 39 51 32 53 C25 51 19 45 17 36 C15 23 21 13 32 13 Z" fill="#13222E" stroke="${brass}" stroke-width="2"/>
      <path d="M21 29 L29 32 L23 35 Z" fill="${primary}"/>
      <path d="M43 29 L35 32 L41 35 Z" fill="${primary}"/>
      <path d="M26 42 L32 45 L38 42" stroke="${brass}" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="32" cy="21" r="2.5" fill="${primary}" stroke="${brass}" stroke-width="1.2"/>
    `, opts);
  }

  if (key.includes('baal')) {
    // 构装战匠·巴尔 — Brass forge helm + glowing construct core & gear halo
    return wrapSvg(`
      <circle cx="32" cy="32" r="28" fill="#191624" stroke="${brass}" stroke-width="2.4"/>
      <circle cx="32" cy="32" r="22" stroke="${primary}" stroke-width="2" stroke-dasharray="6 4" opacity="0.7"/>
      <polygon points="32,11 49,21 49,43 32,53 15,43 15,21" fill="#231F31" stroke="${brass}" stroke-width="2.2"/>
      <path d="M21 27 H43 L39 36 H25 Z" fill="${primary}" fill-opacity="0.3" stroke="${primary}" stroke-width="1.8"/>
      <rect x="26" y="29" width="12" height="4" rx="2" fill="#FFF7E6"/>
      <path d="M24 41 H40 M28 45 H36" stroke="${brass}" stroke-width="2" stroke-linecap="round"/>
      <polygon points="32,14 36,21 28,21" fill="${primary}"/>
    `, opts);
  }

  // Fallback hero emblem
  const h = hashString(key);
  const col = opts.color || [C.playerCore, C.summonMint, C.xpViolet, C.brassBright][h % 4];
  return wrapSvg(`
    <circle cx="32" cy="32" r="27" fill="#121829" stroke="${brass}" stroke-width="2.2"/>
    <polygon points="32,12 48,32 32,52 16,32" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2"/>
    <circle cx="32" cy="32" r="7" fill="${col}" stroke="${brass}" stroke-width="1.6"/>
  `, opts);
}

// ---------------------------------------------------------------------------
// 2. WEAPONS
// ---------------------------------------------------------------------------
function renderWeaponIcon(id, opts) {
  const key = String(id || '').toLowerCase();
  const brass = opts.accent || C.brassBright;

  if (key.includes('bow')) {
    const col = opts.color || '#38BDF8';
    return wrapSvg(`
      <path d="M18 12 C42 16 46 48 18 52" stroke="${brass}" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M18 12 L18 52" stroke="#E2E8F0" stroke-width="1.3" stroke-dasharray="2 2" opacity="0.8"/>
      <path d="M12 32 H52" stroke="${col}" stroke-width="2.8" stroke-linecap="round"/>
      <polygon points="55,32 44,25 46,32 44,39" fill="${col}" stroke="#F5EFE4" stroke-width="1"/>
      <path d="M14 28 L20 32 L14 36" stroke="${brass}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="34" cy="32" r="3" fill="${brass}"/>
    `, opts);
  }

  if (key.includes('dagger') || key.includes('twin') || key.includes('shiv')) {
    const col = opts.color || '#34D399';
    return wrapSvg(`
      <path d="M14 48 L44 12 L50 16 L22 50 Z" fill="${col}" fill-opacity="0.32" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M50 48 L20 12 L14 16 L42 50 Z" fill="${col}" fill-opacity="0.22" stroke="${brass}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M15 43 L23 51 M49 43 L41 51" stroke="${brass}" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="32" cy="30" r="3.2" fill="#F5EFE4" stroke="${col}" stroke-width="1.5"/>
    `, opts);
  }

  if (key.includes('titan') || key.includes('blade') || key.includes('sword')) {
    const col = opts.color || '#F59E0B';
    return wrapSvg(`
      <path d="M48 10 L54 10 L52 22 L28 46 L18 36 L42 12 Z" fill="${col}" fill-opacity="0.28" stroke="${brass}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M48 16 L24 40" stroke="#FFF7E6" stroke-width="2" stroke-linecap="round"/>
      <path d="M15 31 L33 49" stroke="${brass}" stroke-width="4" stroke-linecap="round"/>
      <path d="M22 42 L12 52" stroke="${col}" stroke-width="4.2" stroke-linecap="round"/>
      <circle cx="11" cy="53" r="3.2" fill="${brass}"/>
    `, opts);
  }

  const col = opts.color || C.brassBright;
  return wrapSvg(`
    <path d="M14 50 L50 14" stroke="${col}" stroke-width="4" stroke-linecap="round"/>
    <polygon points="52,12 40,15 49,24" fill="${col}"/>
    <path d="M18 36 L28 46" stroke="${brass}" stroke-width="3" stroke-linecap="round"/>
  `, opts);
}

// ---------------------------------------------------------------------------
// 3. CARD ARCHETYPES & TYPES
// ---------------------------------------------------------------------------
function renderArchetypeIcon(id, opts) {
  const key = String(id || 'basic').toLowerCase();
  const tok = DESIGN_TOKENS.archetypes[key] || DESIGN_TOKENS.archetypes.basic;
  const col = opts.color || tok.color;
  const brass = opts.accent || C.brassBright;

  switch (key) {
    case 'aegis':
      return wrapSvg(`
        <path d="M32 8 L52 16 V32 C52 45 43 53 32 57 C21 53 12 45 12 32 V16 Z" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M32 15 L45 20.5 V31.5 C45 40 39 46.5 32 49.5 C25 46.5 19 40 19 31.5 V20.5 Z" stroke="${brass}" stroke-width="1.4" opacity="0.8"/>
        <path d="M32 20 L35 29 L44 32 L35 35 L32 44 L29 35 L20 32 L29 29 Z" fill="${col}"/>
      `, opts);
    case 'shiv':
      return wrapSvg(`
        <path d="M32 8 L39 36 L32 44 L25 36 Z" fill="${col}" fill-opacity="0.35" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M13 18 L27 38 L22 45 L10 30 Z" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M51 18 L54 30 L42 45 L37 38 Z" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="32" cy="49" r="4" fill="${brass}"/>
      `, opts);
    case 'summon':
      return wrapSvg(`
        <polygon points="32,8 52,20 52,44 32,56 12,44 12,20" fill="${col}" fill-opacity="0.16" stroke="${col}" stroke-width="2.4"/>
        <polygon points="32,16 46,42 18,42" stroke="${brass}" stroke-width="1.8" fill="none"/>
        <polygon points="32,48 46,22 18,22" stroke="${col}" stroke-width="1.6" fill="none" opacity="0.85"/>
        <circle cx="32" cy="32" r="6" fill="${col}" stroke="#F5EFE4" stroke-width="1.5"/>
      `, opts);
    case 'echo':
      return wrapSvg(`
        <ellipse cx="32" cy="32" rx="24" ry="12" transform="rotate(-30 32 32)" stroke="${col}" stroke-width="2.4" fill="none"/>
        <ellipse cx="32" cy="32" rx="24" ry="12" transform="rotate(30 32 32)" stroke="${brass}" stroke-width="2" fill="none" opacity="0.85"/>
        <circle cx="32" cy="32" r="7" fill="${col}" fill-opacity="0.35" stroke="${col}" stroke-width="2"/>
        <circle cx="50" cy="22" r="3.2" fill="${brass}"/>
        <circle cx="14" cy="42" r="3.2" fill="${col}"/>
      `, opts);
    case 'status':
      return wrapSvg(`
        <polygon points="32,9 54,32 32,55 10,32" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2.6"/>
        <path d="M35 16 L26 32 L36 33 L28 48" stroke="#FFF1F2" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      `, opts);
    default: // basic
      return wrapSvg(`
        <circle cx="32" cy="32" r="22" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="2.2"/>
        <path d="M32 12 L36 28 L52 32 L36 36 L32 52 L28 36 L12 32 L28 28 Z" fill="${col}" fill-opacity="0.35" stroke="${col}" stroke-width="1.8"/>
        <circle cx="32" cy="32" r="3.5" fill="${brass}"/>
      `, opts);
  }
}

function renderCardTypeIcon(id, opts) {
  const key = String(id || 'attack').toLowerCase();
  const tok = DESIGN_TOKENS.cardTypes[key] || DESIGN_TOKENS.cardTypes.attack;
  const col = opts.color || tok.color;
  const brass = opts.accent || C.brassBright;

  switch (key) {
    case 'attack':
      return wrapSvg(`
        <path d="M14 48 C22 28 36 16 52 12 C44 26 34 38 18 52 Z" fill="${col}" fill-opacity="0.3" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M16 48 L48 16" stroke="#FFF7ED" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M14 38 L26 50" stroke="${brass}" stroke-width="3" stroke-linecap="round"/>
      `, opts);
    case 'skill':
      return wrapSvg(`
        <polygon points="32,10 52,32 32,54 12,32" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="2.4"/>
        <circle cx="32" cy="32" r="10" stroke="${brass}" stroke-width="2" fill="${col}" fill-opacity="0.3"/>
        <circle cx="32" cy="32" r="3.5" fill="#F5EFE4"/>
      `, opts);
    case 'power':
      return wrapSvg(`
        <path d="M12 44 L17 20 L27 31 L32 14 L37 31 L47 20 L52 44 Z" fill="${col}" fill-opacity="0.3" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="14" y="46" width="36" height="6" rx="2" fill="${brass}"/>
        <circle cx="32" cy="12" r="2.6" fill="#FFFBEB"/>
      `, opts);
    case 'status':
      return wrapSvg(`
        <path d="M32 10 L53 48 H11 Z" fill="${col}" fill-opacity="0.24" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M32 23 V36" stroke="#FFF1F2" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="32" cy="42.5" r="2.3" fill="#FFF1F2"/>
      `, opts);
    default:
      return renderArchetypeIcon(key, opts);
  }
}

// ---------------------------------------------------------------------------
// 4. ROR STACKABLE ITEMS (Keyword + Deterministic Hash Distinct Glyphs)
// ---------------------------------------------------------------------------
const KNOWN_ITEM_RARITY = Object.freeze({
  item_crit_lens: 'white',
  item_swift_feather: 'white',
  item_charge_battery: 'white',
  item_whetstone: 'white',
  item_stardust_orb: 'white',
  item_serrated_dagger: 'white',
  item_steel_plate: 'white',
  item_vitality_vial: 'white',
  item_gold_magnet: 'white',
  item_clockwork_spring: 'white',
  item_shield_capacitor: 'white',
  item_ash_pendant: 'white',
  item_cycle_hourglass: 'white',
  item_greed_coin: 'white',
  item_ukulele_arc: 'green',
  item_wisp_detonator: 'green',
  item_leech_scythe: 'green',
  item_ricochet_prism: 'green',
  item_incinerator_core: 'green',
  item_discard_cube: 'green',
  item_focus_capacitor: 'green',
  item_hunter_horn: 'green',
  item_void_amplifier: 'green',
  item_cosmic_bell: 'red',
  item_starbreaker_nuke: 'red',
  item_immortal_chalice: 'red',
  item_zero_singularity: 'red',
  item_apocalypse_barrage: 'red',
});

function getRarityPalette(rarity, fallbackKey = '') {
  const r = String(rarity || KNOWN_ITEM_RARITY[fallbackKey] || '').toLowerCase();
  if (r === 'red' || r === 'legendary') return { main: '#FB7185', border: '#F43F5E', glow: '#FDA4AF', bg: '#2A121C' };
  if (r === 'green' || r === 'uncommon') return { main: '#34D399', border: '#10B981', glow: '#6EE7B7', bg: '#102620' };
  if (r === 'white' || r === 'common') return { main: '#E2E8F0', border: '#94A3B8', glow: '#F8FAFC', bg: '#182032' };
  if (r === 'rare') return { main: '#FBBF24', border: '#D97706', glow: '#FDE68A', bg: '#271E12' };
  const h = hashString(fallbackKey);
  return [
    { main: '#E2E8F0', border: '#94A3B8', glow: '#F8FAFC', bg: '#182032' },
    { main: '#34D399', border: '#10B981', glow: '#6EE7B7', bg: '#102620' },
    { main: '#FB7185', border: '#F43F5E', glow: '#FDA4AF', bg: '#2A121C' },
  ][h % 3];
}

function renderItemMotif(key, pal, h) {
  // Specific rich motifs by semantic keyword
  if (key.includes('lens') || key.includes('crit') || key.includes('eye') || key.includes('scope')) {
    return `
      <circle cx="32" cy="32" r="14" stroke="${pal.main}" stroke-width="2.6" fill="${pal.main}" fill-opacity="0.18"/>
      <circle cx="32" cy="32" r="5" fill="${pal.glow}"/>
      <path d="M32 12 V20 M32 44 V52 M12 32 H20 M44 32 H52" stroke="${C.brassBright}" stroke-width="2.2" stroke-linecap="round"/>
    `;
  }
  if (key.includes('feather') || key.includes('wing') || key.includes('speed') || key.includes('boot') || key.includes('swift')) {
    return `
      <path d="M16 48 C18 28 30 16 49 14 C46 31 36 43 16 48 Z" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M15 49 L46 17" stroke="${C.brassBright}" stroke-width="2" stroke-linecap="round"/>
      <path d="M26 30 L34 32 M32 24 L39 26" stroke="${pal.glow}" stroke-width="1.6" stroke-linecap="round"/>
    `;
  }
  if (key.includes('focus_capacitor') || key.includes('focus')) {
    return `
      <rect x="14" y="21" width="10" height="24" rx="3" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2"/>
      <rect x="27" y="15" width="10" height="30" rx="3" fill="${pal.main}" fill-opacity="0.38" stroke="${pal.glow}" stroke-width="2.2"/>
      <rect x="40" y="21" width="10" height="24" rx="3" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2"/>
      <path d="M14 49 H50" stroke="${C.brassBright}" stroke-width="2.4" stroke-linecap="round"/>
    `;
  }
  if (key.includes('shield_capacitor')) {
    return `
      <path d="M32 12 L48 18 V32 C48 43 41 49 32 52 C23 49 16 43 16 32 V18 Z" fill="#38BDF8" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M34 20 L27 31 H33 L30 43 L38 30 H32 Z" fill="${C.brassBright}"/>
    `;
  }
  if (key.includes('battery') || key.includes('cell') || key.includes('capacitor') || key.includes('charge')) {
    return `
      <rect x="21" y="17" width="22" height="32" rx="4" fill="${pal.main}" fill-opacity="0.2" stroke="${pal.main}" stroke-width="2.4"/>
      <rect x="27" y="12" width="10" height="5" rx="1.5" fill="${C.brassBright}"/>
      <path d="M34 22 L26 33 H33 L30 44 L39 31 H32 Z" fill="${pal.glow}"/>
    `;
  }
  if (key.includes('whetstone') || key.includes('stone') || key.includes('sharp') || key.includes('grind')) {
    return `
      <polygon points="15,41 37,16 50,24 28,49" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2.3" stroke-linejoin="round"/>
      <path d="M22 42 L42 21" stroke="${C.brassBright}" stroke-width="2"/>
      <path d="M44 37 L49 34 M42 43 L48 43" stroke="${pal.glow}" stroke-width="2" stroke-linecap="round"/>
    `;
  }
  if (key.includes('orb') || key.includes('stardust') || key.includes('sphere') || key.includes('void') || key.includes('singularity')) {
    return `
      <circle cx="32" cy="32" r="14" fill="${pal.main}" fill-opacity="0.24" stroke="${pal.main}" stroke-width="2.4"/>
      <ellipse cx="32" cy="32" rx="21" ry="7" transform="rotate(-24 32 32)" stroke="${C.brassBright}" stroke-width="1.8" fill="none"/>
      <circle cx="28" cy="27" r="3.5" fill="${pal.glow}"/>
    `;
  }
  if (key.includes('dagger') || key.includes('bleed') || key.includes('serrated') || key.includes('blade') || key.includes('knife')) {
    return `
      <path d="M17 47 L42 15 L48 19 L25 49 Z" fill="${pal.main}" fill-opacity="0.3" stroke="${pal.main}" stroke-width="2.2"/>
      <path d="M16 40 L26 49" stroke="${C.brassBright}" stroke-width="3" stroke-linecap="round"/>
      <path d="M44 34 C44 34 49 41 49 44 A5 5 0 0 1 39 44 C39 41 44 34 44 34 Z" fill="#F43F5E"/>
    `;
  }
  if (key.includes('plate') || key.includes('armor') || key.includes('steel') || key.includes('shield') || key.includes('aegis')) {
    return `
      <path d="M32 12 L49 19 V33 C49 44 41 50 32 53 C23 50 15 44 15 33 V19 Z" fill="${pal.main}" fill-opacity="0.24" stroke="${pal.main}" stroke-width="2.4"/>
      <path d="M32 19 V46 M21 29 H43" stroke="${C.brassBright}" stroke-width="2"/>
    `;
  }
  if (key.includes('vial') || key.includes('potion') || key.includes('flask') || key.includes('vital') || key.includes('hp') || key.includes('heart')) {
    return `
      <rect x="27" y="12" width="10" height="6" rx="1.5" fill="${C.brassBright}"/>
      <path d="M28 18 V24 L17 42 C15 46 18 50 22 50 H42 C46 50 49 46 47 42 L36 24 V18 Z" fill="${pal.main}" fill-opacity="0.25" stroke="${pal.main}" stroke-width="2.3" stroke-linejoin="round"/>
      <path d="M21 39 H43 L45 44 C45 46 43 47 41 47 H23 C21 47 19 46 19 44 Z" fill="${pal.glow}" fill-opacity="0.7"/>
    `;
  }
  if (key.includes('magnet') || key.includes('pull')) {
    return `
      <path d="M20 18 V35 A12 12 0 0 0 44 35 V18" stroke="${pal.main}" stroke-width="6.5" stroke-linecap="butt"/>
      <rect x="16.5" y="14" width="7" height="7" fill="${C.brassBright}"/>
      <rect x="40.5" y="14" width="7" height="7" fill="${C.brassBright}"/>
      <path d="M32 14 V22 M28 18 H36" stroke="${pal.glow}" stroke-width="1.8" stroke-linecap="round"/>
    `;
  }
  if (key.includes('clock') || key.includes('watch') || key.includes('spring') || key.includes('haste') || key.includes('gear')) {
    return `
      <circle cx="32" cy="34" r="15" fill="${pal.main}" fill-opacity="0.2" stroke="${pal.main}" stroke-width="2.4"/>
      <rect x="28" y="13" width="8" height="5" rx="1.5" fill="${C.brassBright}"/>
      <path d="M32 34 V24 M32 34 L40 38" stroke="${C.brassBright}" stroke-width="2.6" stroke-linecap="round"/>
    `;
  }
  if (key.includes('hourglass') || key.includes('sand') || key.includes('shuffle') || key.includes('cycle')) {
    return `
      <path d="M20 14 H44 M20 50 H44" stroke="${C.brassBright}" stroke-width="3" stroke-linecap="round"/>
      <path d="M22 15 L32 32 L42 15 Z M22 49 L32 32 L42 49 Z" fill="${pal.main}" fill-opacity="0.25" stroke="${pal.main}" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="27,46 37,46 32,37" fill="${pal.glow}"/>
    `;
  }
  if (key.includes('coin') || key.includes('greed') || key.includes('gold')) {
    return `
      <circle cx="32" cy="32" r="16" fill="#FBBF24" fill-opacity="0.26" stroke="#FBBF24" stroke-width="2.6"/>
      <circle cx="32" cy="32" r="11" stroke="${C.brassBright}" stroke-width="1.4" stroke-dasharray="3 2"/>
      <polygon points="32,23 36,32 32,41 28,32" fill="#FFF7E6"/>
    `;
  }
  if (key.includes('pendant') || key.includes('ash') || key.includes('amulet') || key.includes('exhaust')) {
    return `
      <path d="M22 14 C25 22 39 22 42 14" stroke="${C.brassBright}" stroke-width="2" fill="none"/>
      <polygon points="32,20 44,34 32,50 20,34" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2.3"/>
      <circle cx="32" cy="34" r="4.5" fill="${pal.glow}"/>
    `;
  }
  if (key.includes('ukulele') || key.includes('lightning') || key.includes('arc') || key.includes('spark') || key.includes('thunder')) {
    return `
      <path d="M36 11 L20 33 H32 L26 53 L46 28 H34 Z" fill="${pal.main}" fill-opacity="0.34" stroke="${pal.glow}" stroke-width="2.2" stroke-linejoin="round"/>
    `;
  }
  if (key.includes('incinerator') || key.includes('furnace')) {
    return `
      <rect x="17" y="16" width="30" height="34" rx="5" fill="${pal.main}" fill-opacity="0.2" stroke="${C.brassBright}" stroke-width="2.2"/>
      <path d="M23 44 V32 C23 26 27 23 32 23 C37 23 41 26 41 32 V44 Z" fill="#FB923C" fill-opacity="0.45" stroke="${pal.main}" stroke-width="2"/>
      <path d="M32 27 C35 31 36 35 34 40 H30 C28 35 29 31 32 27 Z" fill="#FEF3C7"/>
      <path d="M20 20 H44" stroke="${pal.glow}" stroke-width="2" stroke-linecap="round"/>
    `;
  }
  if (key.includes('wisp') || key.includes('flame') || key.includes('fire') || key.includes('burn')) {
    return `
      <path d="M32 12 C42 22 47 30 45 40 C43 47 38 51 32 51 C26 51 21 47 19 40 C17 31 23 23 27 19 C27 24 30 25 32 12 Z" fill="${pal.main}" fill-opacity="0.32" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M32 28 C37 33 38 39 36 44 C34 46 30 46 28 44 C26 39 27 34 32 28 Z" fill="${C.brassBright}"/>
    `;
  }
  if (key.includes('scythe') || key.includes('reap') || key.includes('harvest')) {
    return `
      <path d="M20 50 L44 16" stroke="${C.brassBright}" stroke-width="3" stroke-linecap="round"/>
      <path d="M44 16 C31 12 18 17 14 27 C24 23 34 24 41 28 Z" fill="${pal.main}" fill-opacity="0.34" stroke="${pal.main}" stroke-width="2.2" stroke-linejoin="round"/>
    `;
  }
  if (key.includes('prism') || key.includes('bounce') || key.includes('crystal')) {
    return `
      <polygon points="32,12 50,46 14,46" fill="${pal.main}" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M12 30 L27 30 M37 30 L52 24 M37 30 L52 36" stroke="${pal.glow}" stroke-width="2" stroke-linecap="round"/>
    `;
  }
  if (key.includes('cube') || key.includes('dice') || key.includes('discard') || key.includes('box')) {
    return `
      <polygon points="32,13 48,22 48,42 32,51 16,42 16,22" fill="${pal.main}" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M16 22 L32 31 L48 22 M32 31 V51" stroke="${C.brassBright}" stroke-width="2"/>
    `;
  }
  if (key.includes('horn') || key.includes('hunt')) {
    return `
      <path d="M16 42 C24 42 34 36 46 18 L51 24 C40 43 27 50 16 46 Z" fill="${pal.main}" fill-opacity="0.3" stroke="${pal.main}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M29 36 L34 41 M38 27 L43 32" stroke="${C.brassBright}" stroke-width="2"/>
    `;
  }
  if (key.includes('bell') || key.includes('echo') || key.includes('chime')) {
    return `
      <path d="M32 14 C23 14 19 22 19 34 L15 43 H49 L45 34 C45 22 41 14 32 14 Z" fill="${pal.main}" fill-opacity="0.28" stroke="${pal.main}" stroke-width="2.3" stroke-linejoin="round"/>
      <circle cx="32" cy="48" r="4" fill="${C.brassBright}"/>
      <path d="M12 24 A22 22 0 0 1 16 17 M52 24 A22 22 0 0 0 48 17" stroke="${pal.glow}" stroke-width="1.8" stroke-linecap="round"/>
    `;
  }
  if (key.includes('chalice') || key.includes('grail') || key.includes('cup')) {
    return `
      <path d="M19 15 H45 L41 31 C39 36 36 38 32 38 C28 38 25 36 23 31 Z" fill="${pal.main}" fill-opacity="0.3" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M32 38 V48 M22 49 H42" stroke="${C.brassBright}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="32" cy="24" r="3.5" fill="${pal.glow}"/>
    `;
  }
  if (key.includes('starbreaker') || key.includes('nuke') || key.includes('nova')) {
    return `
      <circle cx="32" cy="32" r="10" fill="${pal.main}" fill-opacity="0.45" stroke="${pal.glow}" stroke-width="2.2"/>
      <path d="M32 10 L35 22 L46 15 L39 26 L53 32 L39 38 L46 49 L35 42 L32 54 L29 42 L18 49 L25 38 L11 32 L25 26 L18 15 L29 22 Z" fill="${pal.main}" fill-opacity="0.28" stroke="${C.brassBright}" stroke-width="1.6" stroke-linejoin="round"/>
      <circle cx="32" cy="32" r="4.5" fill="#FFF1F2"/>
    `;
  }
  if (key.includes('missile') || key.includes('barrage') || key.includes('rocket')) {
    return `
      <path d="M47 15 C38 16 28 22 20 33 L29 42 C40 34 46 24 47 15 Z" fill="${pal.main}" fill-opacity="0.32" stroke="${pal.main}" stroke-width="2.3"/>
      <path d="M20 33 L13 36 L19 42 Z M29 42 L26 49 L20 43 Z" fill="${C.brassBright}"/>
      <circle cx="36" cy="26" r="3" fill="${pal.glow}"/>
    `;
  }

  // Deterministic procedural astral artifact composer so EVERY unique ID looks distinct!
  const shapeIdx = h % 5;
  const innerIdx = (h >>> 3) % 5;
  const ringBits = (h >>> 6) % 3;

  const outerShapes = [
    `<polygon points="32,12 50,32 32,52 14,32" fill="${pal.main}" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.3"/>`,
    `<polygon points="32,11 49,21 49,43 32,53 15,43 15,21" fill="${pal.main}" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.3"/>`,
    `<circle cx="32" cy="32" r="18" fill="${pal.main}" fill-opacity="0.2" stroke="${pal.main}" stroke-width="2.3"/>`,
    `<rect x="17" y="17" width="30" height="30" rx="6" transform="rotate(15 32 32)" fill="${pal.main}" fill-opacity="0.2" stroke="${pal.main}" stroke-width="2.3"/>`,
    `<path d="M32 11 L48 22 L42 49 H22 L16 22 Z" fill="${pal.main}" fill-opacity="0.22" stroke="${pal.main}" stroke-width="2.3"/>`,
  ];

  const innerMotifs = [
    `<path d="M32 19 L35 29 L45 32 L35 35 L32 45 L29 35 L19 32 L29 29 Z" fill="${pal.glow}"/>`,
    `<circle cx="32" cy="32" r="7" fill="${C.brassBright}" fill-opacity="0.85"/><circle cx="32" cy="32" r="3" fill="${pal.bg}"/>`,
    `<polygon points="32,20 43,40 21,40" fill="${pal.glow}" fill-opacity="0.85"/>`,
    `<path d="M23 23 L41 41 M41 23 L23 41" stroke="${C.brassBright}" stroke-width="2.8" stroke-linecap="round"/>`,
    `<rect x="25" y="25" width="14" height="14" rx="2" transform="rotate(45 32 32)" fill="${pal.glow}"/>`,
  ];

  const ornaments = [
    `<circle cx="32" cy="11" r="2.2" fill="${C.brassBright}"/><circle cx="32" cy="53" r="2.2" fill="${C.brassBright}"/>`,
    `<ellipse cx="32" cy="32" rx="22" ry="8" transform="rotate(${(h % 2 ? 32 : -32)} 32 32)" stroke="${C.brassBright}" stroke-width="1.4" opacity="0.85"/>`,
    `<circle cx="15" cy="18" r="2" fill="${pal.glow}"/><circle cx="49" cy="46" r="2" fill="${pal.glow}"/>`,
  ];

  return `${outerShapes[shapeIdx]}${ornaments[ringBits]}${innerMotifs[innerIdx]}`;
}

function renderItemIcon(id, opts) {
  const key = String(id || 'item').toLowerCase();
  const h = hashString(key);
  const pal = getRarityPalette(opts.rarity, key);
  const motif = renderItemMotif(key, pal, h);

  return wrapSvg(`
    <rect x="4" y="4" width="56" height="56" rx="12" fill="${pal.bg}" stroke="${pal.border}" stroke-width="2.4"/>
    <rect x="7.5" y="7.5" width="49" height="49" rx="9" stroke="${C.brass}" stroke-width="0.9" opacity="0.45"/>
    ${motif}
  `, opts);
}

// ---------------------------------------------------------------------------
// 5. MAP INTERACTABLES
// ---------------------------------------------------------------------------
function renderInteractableIcon(id, opts) {
  const key = String(id || 'chest_white').toLowerCase();
  const brass = C.brassBright;

  if (key.includes('chest_green')) {
    return wrapSvg(`
      <rect x="8" y="23" width="48" height="29" rx="5" fill="#102922" stroke="#34D399" stroke-width="2.6"/>
      <path d="M8 25 C8 15 17 11 32 11 C47 11 56 15 56 25 Z" fill="#163C31" stroke="#34D399" stroke-width="2.6"/>
      <path d="M8 29 H56 M20 13 V52 M44 13 V52" stroke="${brass}" stroke-width="2.2"/>
      <polygon points="32,22 37,29 32,36 27,29" fill="#34D399" stroke="#ECFDF5" stroke-width="1.3"/>
    `, opts);
  }

  if (key.includes('chest')) {
    return wrapSvg(`
      <rect x="11" y="25" width="42" height="26" rx="4" fill="#1A2236" stroke="#E2E8F0" stroke-width="2.5"/>
      <path d="M11 26 C11 17 19 14 32 14 C45 14 53 17 53 26 Z" fill="#25304B" stroke="#E2E8F0" stroke-width="2.5"/>
      <path d="M11 30 H53" stroke="${brass}" stroke-width="2.2"/>
      <rect x="28" y="26" width="8" height="10" rx="2" fill="${brass}"/>
      <circle cx="32" cy="31" r="1.8" fill="#0C101D"/>
    `, opts);
  }

  if (key.includes('multishop')) {
    return wrapSvg(`
      <rect x="7" y="16" width="50" height="32" rx="6" fill="#102238" stroke="#38BDF8" stroke-width="2.4"/>
      <rect x="12" y="22" width="11" height="18" rx="2" fill="#38BDF8" fill-opacity="0.28" stroke="#7DD3FC" stroke-width="1.4"/>
      <rect x="26.5" y="22" width="11" height="18" rx="2" fill="#34D399" fill-opacity="0.28" stroke="#6EE7B7" stroke-width="1.4"/>
      <rect x="41" y="22" width="11" height="18" rx="2" fill="#FBBF24" fill-opacity="0.28" stroke="#FDE68A" stroke-width="1.4"/>
      <path d="M22 48 H42 M32 48 V54 M22 54 H42" stroke="${brass}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M24 16 L20 10 M40 16 L44 10" stroke="#38BDF8" stroke-width="2" stroke-linecap="round"/>
    `, opts);
  }

  if (key.includes('chance')) {
    return wrapSvg(`
      <path d="M16 52 H48 L43 44 H21 Z" fill="#291E12" stroke="${brass}" stroke-width="2.2"/>
      <rect x="26" y="28" width="12" height="16" fill="#221912" stroke="#FBBF24" stroke-width="2"/>
      <polygon points="32,9 43,19 32,29 21,19" fill="#FBBF24" fill-opacity="0.35" stroke="#FDE68A" stroke-width="2.2"/>
      <circle cx="32" cy="19" r="3" fill="#FFFBEB"/>
    `, opts);
  }

  if (key.includes('card')) {
    return wrapSvg(`
      <rect x="13" y="16" width="18" height="26" rx="3" transform="rotate(-14 22 29)" fill="#231636" stroke="#C084FC" stroke-width="2"/>
      <rect x="33" y="16" width="18" height="26" rx="3" transform="rotate(14 42 29)" fill="#231636" stroke="#C084FC" stroke-width="2"/>
      <rect x="23" y="12" width="18" height="27" rx="3" fill="#2E1A47" stroke="#E9D5FF" stroke-width="2.2"/>
      <path d="M32 19 L34.5 24.5 L40 27 L34.5 29.5 L32 35 L29.5 29.5 L24 27 L29.5 24.5 Z" fill="#F6D98B"/>
      <path d="M18 52 H46 L42 45 H22 Z" fill="#1F172D" stroke="${brass}" stroke-width="2"/>
    `, opts);
  }

  return renderItemIcon(key, opts);
}

// ---------------------------------------------------------------------------
// 6. UI BADGES & STATUS ICONS
// ---------------------------------------------------------------------------
function renderUiBadgeIcon(id, opts) {
  const key = String(id || '').toLowerCase();
  const brass = opts.accent || C.brassBright;

  switch (key) {
    case 'campfire':
    case 'rest':
      return wrapSvg(`
        <path d="M14 50 L50 42 M14 42 L50 50" stroke="${brass}" stroke-width="4" stroke-linecap="round"/>
        <path d="M32 10 C42 20 46 28 43 37 C41 42 37 45 32 45 C27 45 23 42 21 37 C18 29 23 22 27 18 C27 23 30 24 32 10 Z" fill="#FB923C" fill-opacity="0.38" stroke="#FB923C" stroke-width="2.2"/>
        <path d="M32 23 C36 28 38 33 36 38 C34.5 40.5 29.5 40.5 28 38 C26 33 28 28 32 23 Z" fill="#FDE68A"/>
      `, opts);

    case 'anvil':
    case 'upgrade':
    case 'forge':
      return wrapSvg(`
        <path d="M12 28 H50 L44 37 H39 L43 49 H21 L25 37 H18 Z" fill="#2A344D" stroke="${brass}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M22 22 L38 14 L42 20 L26 28 Z" fill="#F59E0B" stroke="#FDE68A" stroke-width="1.8"/>
        <path d="M47 16 L52 12 M49 22 L54 22" stroke="#FDE68A" stroke-width="2" stroke-linecap="round"/>
      `, opts);

    case 'skull':
    case 'boss':
      return wrapSvg(`
        <path d="M32 11 C45 11 52 19 52 31 C52 38 48 43 43 45 V52 H21 V45 C16 43 12 38 12 31 C12 19 19 11 32 11 Z" fill="#2C1623" stroke="#FB7185" stroke-width="2.4"/>
        <circle cx="24" cy="31" r="4.5" fill="#FF3B30"/>
        <circle cx="40" cy="31" r="4.5" fill="#FF3B30"/>
        <polygon points="32,35 35,41 29,41" fill="#FB7185"/>
        <path d="M26 47 V52 M32 47 V52 M38 47 V52" stroke="#FB7185" stroke-width="2"/>
      `, opts);

    case 'gold':
    case 'coin':
      return wrapSvg(`
        <circle cx="32" cy="32" r="22" fill="#FBBF24" fill-opacity="0.25" stroke="#FBBF24" stroke-width="3"/>
        <circle cx="32" cy="32" r="15" stroke="#FDE68A" stroke-width="1.6" stroke-dasharray="3 2"/>
        <polygon points="32,19 38,32 32,45 26,32" fill="#FDE68A"/>
      `, opts);

    case 'heart':
    case 'hp':
      return wrapSvg(`
        <path d="M32 53 C32 53 11 40 11 24 C11 16.5 16.8 11.5 23.5 11.5 C27.6 11.5 30.6 13.7 32 16.8 C33.4 13.7 36.4 11.5 40.5 11.5 C47.2 11.5 53 16.5 53 24 C53 40 32 53 32 53 Z" fill="#F43F5E" fill-opacity="0.34" stroke="#FB7185" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M20 22 C20 18.5 23 16.5 26 17" stroke="#FFE4E6" stroke-width="2.2" stroke-linecap="round"/>
      `, opts);

    case 'shield':
      return wrapSvg(`
        <path d="M32 9 L51 16.5 V31.5 C51 44 42.5 51.5 32 55.5 C21.5 51.5 13 44 13 31.5 V16.5 Z" fill="#38BDF8" fill-opacity="0.28" stroke="#38BDF8" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M32 16 V47 M21 28 H43" stroke="#BAE6FD" stroke-width="2" opacity="0.8"/>
      `, opts);

    case 'portal':
    case 'teleporter':
      return wrapSvg(`
        <circle cx="32" cy="32" r="23" stroke="${brass}" stroke-width="2.2" stroke-dasharray="5 3"/>
        <circle cx="32" cy="32" r="16" fill="#22D3EE" fill-opacity="0.2" stroke="#22D3EE" stroke-width="2.6"/>
        <path d="M32 19 A13 13 0 0 1 44 35 M32 45 A13 13 0 0 1 20 29" stroke="#A5F3FC" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="4.5" fill="#ECFEFF"/>
      `, opts);

    case 'draw':
    case 'deck':
      return wrapSvg(`
        <rect x="19" y="10" width="28" height="36" rx="4" fill="#19223A" stroke="#64748B" stroke-width="2"/>
        <rect x="14" y="16" width="28" height="36" rx="4" fill="#121829" stroke="${brass}" stroke-width="2.3"/>
        <path d="M28 26 L31 32 L37 34 L31 36 L28 42 L25 36 L19 34 L25 32 Z" fill="#38BDF8"/>
      `, opts);

    case 'discard':
      return wrapSvg(`
        <rect x="17" y="14" width="28" height="36" rx="4" fill="#19223A" stroke="#94A3B8" stroke-width="2.2"/>
        <path d="M24 27 A9 9 0 1 1 23 36" stroke="${brass}" stroke-width="2.4" stroke-linecap="round"/>
        <polygon points="21,23 29,26 23,31" fill="${brass}"/>
      `, opts);

    case 'exhaust':
      return wrapSvg(`
        <rect x="18" y="15" width="28" height="36" rx="4" fill="#231420" stroke="#F87171" stroke-width="2" stroke-dasharray="4 3"/>
        <path d="M32 20 C38 27 40 33 38 39 C36 43 28 43 26 39 C24 33 26 27 32 20 Z" fill="#FB923C" stroke="#FDE68A" stroke-width="1.5"/>
      `, opts);

    case 'remove':
    case 'trash':
      return wrapSvg(`
        <circle cx="32" cy="32" r="22" fill="#2A121C" stroke="#F43F5E" stroke-width="2.4"/>
        <path d="M22 22 L42 42 M42 22 L22 42" stroke="#FDA4AF" stroke-width="3.4" stroke-linecap="round"/>
      `, opts);

    case 'event':
    case 'mystery':
      return wrapSvg(`
        <circle cx="32" cy="32" r="23" fill="#201533" stroke="#A78BFA" stroke-width="2.4"/>
        <path d="M25 25 C25 19.5 39 19.5 39 26 C39 30.5 32 31.5 32 37" stroke="#F6D98B" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="32" cy="44" r="2.6" fill="#F6D98B"/>
      `, opts);

    case 'bleed':
      return wrapSvg(`<path d="M32 10 C32 10 48 29 48 39 A16 16 0 0 1 16 39 C16 29 32 10 32 10 Z" fill="#E11D48" stroke="#FDA4AF" stroke-width="2.2"/>`, opts);
    case 'burn':
      return wrapSvg(`<path d="M32 10 C43 21 48 30 45 41 C43 48 38 52 32 52 C26 52 21 48 19 41 C16 31 23 22 27 17 C27 23 30 24 32 10 Z" fill="#F97316" stroke="#FDE68A" stroke-width="2.2"/>`, opts);
    case 'chill':
    case 'freeze':
      return wrapSvg(`<path d="M32 10 V54 M10 32 H54 M17 17 L47 47 M47 17 L17 47" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="32" r="6" fill="#E0F2FE"/>`, opts);
    case 'poison':
      return wrapSvg(`<path d="M32 12 C32 12 47 29 47 39 A15 15 0 0 1 17 39 C17 29 32 12 32 12 Z" fill="#22C55E" stroke="#BBF7D0" stroke-width="2.2"/><circle cx="28" cy="40" r="3" fill="#052E16"/>`, opts);
    case 'shock':
      return wrapSvg(`<path d="M36 10 L18 34 H31 L26 54 L46 28 H33 Z" fill="#FACC15" stroke="#FEF9C3" stroke-width="2"/>`, opts);
    case 'vulnerable':
      return wrapSvg(`<path d="M32 11 L49 18 V32 C49 43 41 50 32 53 C23 50 15 43 15 32 V18 Z" fill="#C084FC" fill-opacity="0.3" stroke="#E879F9" stroke-width="2.4"/><path d="M35 16 L28 31 L36 33 L29 47" stroke="#FFF" stroke-width="2.4" stroke-linecap="round"/>`, opts);
    case 'weak':
      return wrapSvg(`<path d="M32 14 V48 M20 36 L32 48 L44 36" stroke="#94A3B8" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`, opts);

    default: {
      const col = opts.color || brass;
      return wrapSvg(`
        <circle cx="32" cy="32" r="20" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="2.2"/>
        <path d="M32 18 L35 29 L46 32 L35 35 L32 46 L29 35 L18 32 L29 29 Z" fill="${col}"/>
      `, opts);
    }
  }
}

// ---------------------------------------------------------------------------
// PUBLIC ENTRYPOINT
// ---------------------------------------------------------------------------
export function getSvgIcon(kind, id = '', opts = {}) {
  const k = String(kind || '').toLowerCase();
  const safeOpts = opts && typeof opts === 'object' ? opts : {};

  if (k === 'hero' || k === 'heroes') return renderHeroIcon(id, safeOpts);
  if (k === 'weapon' || k === 'weapons') return renderWeaponIcon(id, safeOpts);
  if (k === 'archetype' || k === 'card_archetype' || k === 'archetypes') return renderArchetypeIcon(id, safeOpts);
  if (k === 'cardtype' || k === 'card_type' || k === 'cardtypes') return renderCardTypeIcon(id, safeOpts);
  if (k === 'card' || k === 'cards') {
    const cid = String(id || '').toLowerCase();
    if (cid === 'attack' || cid === 'skill' || cid === 'power' || cid === 'status') {
      return renderCardTypeIcon(cid, safeOpts);
    }
    if (cid === 'basic' || cid === 'aegis' || cid === 'shiv' || cid === 'summon' || cid === 'echo') {
      return renderArchetypeIcon(cid, safeOpts);
    }
    if (cid.includes('burn') || cid.includes('rot') || cid.includes('status')) return renderCardTypeIcon('status', safeOpts);
    if (cid.includes('shiv') || cid.includes('dagger') || cid.includes('blade') || cid.includes('poison')) return renderArchetypeIcon('shiv', safeOpts);
    if (cid.includes('shield') || cid.includes('aegis') || cid.includes('defend') || cid.includes('wall')) return renderArchetypeIcon('aegis', safeOpts);
    if (cid.includes('summon') || cid.includes('turret') || cid.includes('hunter') || cid.includes('orbit')) return renderArchetypeIcon('summon', safeOpts);
    if (cid.includes('echo') || cid.includes('shuffle') || cid.includes('void') || cid.includes('draw')) return renderArchetypeIcon('echo', safeOpts);
    return renderCardTypeIcon(safeOpts.cardType || 'attack', safeOpts);
  }
  if (k === 'item' || k === 'items') return renderItemIcon(id, safeOpts);
  if (k === 'rarity' || k === 'rarities') return renderItemIcon(`rarity_${id}`, { ...safeOpts, rarity: id });
  if (k === 'interactable' || k === 'interactables') return renderInteractableIcon(id, safeOpts);
  if (k === 'ui' || k === 'badge' || k === 'badges' || k === 'status' || k === 'statuses') {
    return renderUiBadgeIcon(id, safeOpts);
  }

  // Fallback smart detection
  return renderUiBadgeIcon(id || k, safeOpts);
}

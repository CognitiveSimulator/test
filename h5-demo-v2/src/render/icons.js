/**
 * Procedural Sunlit Risograph & Tactile Paper-Craft SVG Icon Library
 * 100% procedural inline SVG, zero external assets, browser + Node safe.
 * Avoids global SVG <defs> IDs so dozens of icons coexist cleanly in one DOM.
 */

import { DESIGN_TOKENS } from '../theme/design_tokens.js';

const P = DESIGN_TOKENS.palette;
const INK = P.inkPrimary;
const PAPER = P.paperCard;

function escAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function normalizeId(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(astral|review):[a-z]+\./, '')
    .replace(/^(item|hero|gem|skill|relic|mod|weapon|acc|consumable)[_.-]/, (m, prefix) => {
      if (prefix === 'hero' || prefix === 'mod') return m;
      return '';
    });
}

function wrapSvg(inner, opts = {}) {
  const size = Number(opts.size) > 0 ? Number(opts.size) : 48;
  const cls = opts.className ? ` class="${escAttr(opts.className)}"` : '';
  const aria = opts.title
    ? ` role="img" aria-label="${escAttr(opts.title)}"`
    : ' aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"${cls}${aria} fill="none">${inner}</svg>`;
}

/**
 * Slight risograph misregistration offset shadow helper
 */
function risoOffset(shapeSvg, dx = 2.4, dy = 2.4, opacity = 0.26) {
  return `<g transform="translate(${dx} ${dy})" opacity="${opacity}">${shapeSvg}</g>`;
}

// ============================================================================
// 1. HERO WOODBLOCK PORTRAIT EMBLEMS
// ============================================================================

function renderHeroIcon(id, opts = {}) {
  const key = String(id ?? '')
    .trim()
    .toLowerCase()
    .replace(/^astral:hero\./, '')
    .replace(/^hero_/, '');

  const frame = (bg, accent, emblem) => `
    ${risoOffset(`<rect x="6" y="6" width="52" height="52" rx="10" fill="${accent}"/>`, 2.5, 2.5, 0.32)}
    <rect x="6" y="6" width="52" height="52" rx="10" fill="${bg}" stroke="${INK}" stroke-width="2.6"/>
    <rect x="10.5" y="10.5" width="43" height="43" rx="6.5" fill="none" stroke="${accent}" stroke-width="1.2" stroke-dasharray="3 2.5" opacity="0.65"/>
    <circle cx="13" cy="13" r="1.4" fill="${INK}"/>
    <circle cx="51" cy="13" r="1.4" fill="${INK}"/>
    <circle cx="13" cy="51" r="1.4" fill="${INK}"/>
    <circle cx="51" cy="51" r="1.4" fill="${INK}"/>
    ${emblem}
  `;

  switch (key) {
    case 'astra': // 艾拉 - Cobalt Star-Compass Weaver
      return frame('#EFF6FF', P.heroCobalt, `
        ${risoOffset('<polygon points="32,12 37,25 50,27 39,35 42,48 32,41 22,48 25,35 14,27 27,25" fill="#60A5FA"/>', 2, 2, 0.45)}
        <path d="M18 49 C20 35, 24 27, 32 23 C40 27, 44 35, 46 49 Z" fill="${P.heroCobalt}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
        <circle cx="32" cy="27" r="7.5" fill="${PAPER}" stroke="${INK}" stroke-width="2.3"/>
        <path d="M32 13 L34.2 19.5 L40.5 21 L34.2 22.8 L32 28.5 L29.8 22.8 L23.5 21 L29.8 19.5 Z" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M25 41 L32 36 L39 41" stroke="${PAPER}" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="45" r="2.2" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.4"/>
      `);

    case 'vick': // 维克 - Clockwork Mechanist
      return frame('#FFF7ED', P.warningPersimmon, `
        <circle cx="32" cy="30" r="15" fill="#FED7AA" stroke="${INK}" stroke-width="2.2" stroke-dasharray="5 3"/>
        <path d="M18 49 C19 38, 25 34, 32 34 C39 34, 45 38, 46 49 Z" fill="#C2410C" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
        <rect x="20" y="21" width="24" height="12" rx="6" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.2"/>
        <circle cx="26.5" cy="27" r="4" fill="#0284C7" stroke="${INK}" stroke-width="1.8"/>
        <circle cx="37.5" cy="27" r="4" fill="#0284C7" stroke="${INK}" stroke-width="1.8"/>
        <circle cx="26.5" cy="27" r="1.3" fill="${PAPER}"/>
        <circle cx="37.5" cy="27" r="1.3" fill="${PAPER}"/>
        <path d="M29 42 L35 42 M32 39 L32 45" stroke="${PAPER}" stroke-width="2.2" stroke-linecap="round"/>
      `);

    case 'baal': // 巴尔 - Crimson Vanguard Bastion
      return frame('#FEF2F2', P.dangerVermilion, `
        ${risoOffset('<polygon points="32,12 48,22 44,48 32,53 20,48 16,22" fill="#E63946"/>', 2.2, 2.2, 0.35)}
        <polygon points="32,13 46,22 43,45 32,50 21,45 18,22" fill="${P.bossCrimson}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M23 27 L32 22 L41 27 L38 35 L32 38 L26 35 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2.1" stroke-linejoin="round"/>
        <path d="M26 28 L38 28" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M32 13 L32 22 M27 42 L32 46 L37 42" stroke="${P.goldSoft}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      `);

    case 'valen': // 瓦伦 - Aegis Frost Warden
      return frame('#E0F2FE', P.shieldCerulean, `
        <path d="M32 13 L47 19 V33 C47 42 40 48 32 51 C24 48 17 42 17 33 V19 Z" fill="${P.shieldCerulean}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M32 18 L42 22 V32 C42 38 37 43 32 45 C27 43 22 38 22 32 V22 Z" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
        <path d="M32 22 V40 M24 31 H40 M27 26 L37 36 M37 26 L27 36" stroke="${P.shieldCerulean}" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="31" r="3" fill="${P.heroCobaltLight}" stroke="${INK}" stroke-width="1.5"/>
      `);

    case 'lyn': // 琳 - Windstrider Archer
      return frame('#ECFDF5', P.validGreen, `
        <path d="M20 47 C18 28, 28 16, 45 16" stroke="${P.portalBrass}" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M20 47 L45 16" stroke="${INK}" stroke-width="1.6" stroke-dasharray="3 2"/>
        <path d="M21 20 L45 44" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <polygon points="46,45 43,36 36,43" fill="${P.validGreen}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M18 23 L24 17 M21 26 L27 20" stroke="${P.constructMint}" stroke-width="2.4" stroke-linecap="round"/>
      `);

    case 'cang': // 苍 - Ink Chronomancer
      return frame('#EEF2FF', P.dustIndigo, `
        <polygon points="20,16 44,16 32,32" fill="${P.dustIndigo}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <polygon points="20,48 44,48 32,32" fill="${PAPER}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <polygon points="26,44 38,44 32,36" fill="${P.dustIndigo}"/>
        <line x1="17" y1="16" x2="47" y2="16" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>
        <line x1="17" y1="48" x2="47" y2="48" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="2.5" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.4"/>
      `);

    case 'mammon': // 玛门 - Gilded Merchant
      return frame('#FEFCE8', P.goldStamp, `
        <line x1="32" y1="15" x2="32" y2="47" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="18" y1="23" x2="46" y2="23" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M18 23 L14 35 H24 Z" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M46 23 L40 35 H50 Z" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.9" stroke-linejoin="round"/>
        <circle cx="32" cy="23" r="4" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="2"/>
        <rect x="23" y="45" width="18" height="4" rx="2" fill="${P.goldStamp}" stroke="${INK}" stroke-width="1.8"/>
      `);

    case 'heka': // 赫卡 - Botanical Summoner
      return frame('#F0FDFA', P.constructTeal, `
        <path d="M16 34 L26 22 L32 32 L38 22 L48 34 L38 40 L32 48 L26 40 Z" fill="${P.constructMint}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <polygon points="32,14 40,29 32,42 24,29" fill="${PAPER}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="32" cy="27" r="3.5" fill="${P.constructTeal}" stroke="${INK}" stroke-width="1.8"/>
        <path d="M27 27 Q32 22 37 27" stroke="${INK}" stroke-width="1.5"/>
      `);

    case 'sera': // 塞拉 - Porcelain Ascetic
      return frame('#FAF5FF', P.sealPlum, `
        <polygon points="32,13 47,32 32,51 17,32" fill="${PAPER}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <polygon points="32,20 41,32 32,44 23,32" fill="${P.sealPlum}" opacity="0.22"/>
        <path d="M32 13 L29 25 L35 31 L30 41 L32 51" stroke="${P.dangerVermilion}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="32" cy="31" r="4" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.8"/>
      `);

    default: {
      const h = hashStr(key || id);
      const colors = [P.heroCobalt, P.constructTeal, P.eliteAmber, P.sealPlum, P.bossCrimson];
      const accent = colors[h % colors.length];
      return frame(PAPER, accent, `
        <circle cx="32" cy="26" r="10" fill="${accent}" opacity="0.22" stroke="${INK}" stroke-width="2.2"/>
        <path d="M18 49 C20 38, 25 35, 32 35 C39 35, 44 38, 46 49 Z" fill="${accent}" stroke="${INK}" stroke-width="2.2"/>
        <polygon points="32,19 36,26 32,33 28,26" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
      `);
    }
  }
}

// ============================================================================
// 2. GEM ICONS (ALL 9 + Lv 1-5 PIP / CROWN INDICATOR)
// ============================================================================

function renderGemIcon(rawId, opts = {}) {
  const key = normalizeId(rawId).replace(/^gem_/, '');
  const gemInfo = DESIGN_TOKENS.gems[key] || { name: '晶石', color: P.heroCobalt, light: '#DBEAFE' };
  const color = opts.color || gemInfo.color;
  const light = gemInfo.light;
  const level = Math.max(0, Math.min(5, Math.floor(Number(opts.level) || 0)));

  let shape = '';
  switch (key) {
    case 'reality': // Octagonal ruby cut
      shape = `
        ${risoOffset(`<polygon points="22,12 42,12 52,22 52,42 42,52 22,52 12,42 12,22" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="22,12 42,12 52,22 52,42 42,52 22,52 12,42 12,22" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="25,19 39,19 45,25 45,39 39,45 25,45 19,39 19,25" fill="${light}" stroke="${INK}" stroke-width="1.8"/>
        <line x1="22" y1="12" x2="25" y2="19" stroke="${INK}" stroke-width="1.5"/>
        <line x1="42" y1="12" x2="39" y2="19" stroke="${INK}" stroke-width="1.5"/>
        <line x1="52" y1="42" x2="45" y2="39" stroke="${INK}" stroke-width="1.5"/>
        <line x1="12" y1="42" x2="19" y2="39" stroke="${INK}" stroke-width="1.5"/>
      `;
      break;
    case 'vitality': // Pear / botanical emerald drop
      shape = `
        ${risoOffset(`<path d="M32 10 C43 23 50 32 50 40 C50 49 42 54 32 54 C22 54 14 49 14 40 C14 32 21 23 32 10 Z" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <path d="M32 10 C43 23 50 32 50 40 C50 49 42 54 32 54 C22 54 14 49 14 40 C14 32 21 23 32 10 Z" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M32 18 C39 27 43 33 43 39 C43 45 38 48 32 48 C26 48 21 45 21 39 C21 33 25 27 32 18 Z" fill="${light}" stroke="${INK}" stroke-width="1.7"/>
        <path d="M32 24 V44 M32 34 L38 30 M32 38 L26 34" stroke="${color}" stroke-width="2" stroke-linecap="round"/>
      `;
      break;
    case 'steadfast': // Hexagonal shield ironstone
      shape = `
        ${risoOffset(`<polygon points="32,10 51,19 48,43 32,54 16,43 13,19" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="32,10 51,19 48,43 32,54 16,43 13,19" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,18 43,24 41,39 32,46 23,39 21,24" fill="${light}" stroke="${INK}" stroke-width="1.8"/>
        <line x1="32" y1="10" x2="32" y2="54" stroke="${INK}" stroke-width="1.4" opacity="0.5"/>
      `;
      break;
    case 'time': // Hourglass twin-kite sapphire
      shape = `
        ${risoOffset(`<polygon points="16,12 48,12 36,32 48,52 16,52 28,32" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="16,12 48,12 36,32 48,52 16,52 28,32" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="23,17 41,17 32,29" fill="${light}" stroke="${INK}" stroke-width="1.6"/>
        <polygon points="23,47 41,47 32,35" fill="${light}" stroke="${INK}" stroke-width="1.6"/>
        <circle cx="32" cy="32" r="2.6" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/>
      `;
      break;
    case 'space': // 4-point star amethyst
      shape = `
        ${risoOffset(`<polygon points="32,9 40,24 55,32 40,40 32,55 24,40 9,32 24,24" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="32,9 40,24 55,32 40,40 32,55 24,40 9,32 24,24" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,19 37,27 45,32 37,37 32,45 27,37 19,32 27,27" fill="${light}" stroke="${INK}" stroke-width="1.7"/>
        <circle cx="32" cy="32" r="3" fill="${color}" stroke="${INK}" stroke-width="1.4"/>
      `;
      break;
    case 'energy': // Sharp marquise sun-citrine
      shape = `
        ${risoOffset(`<polygon points="32,8 50,32 32,56 14,32" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="32,8 50,32 32,56 14,32" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,18 42,32 32,46 22,32" fill="${light}" stroke="${INK}" stroke-width="1.7"/>
        <path d="M34 22 L28 32 H34 L30 42" stroke="${color}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      break;
    case 'soul': // Lotus-faceted jadeite
      shape = `
        ${risoOffset(`<polygon points="32,10 46,20 50,38 32,54 14,38 18,20" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <polygon points="32,10 46,20 50,38 32,54 14,38 18,20" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="32" cy="31" r="10" fill="${light}" stroke="${INK}" stroke-width="1.8"/>
        <circle cx="32" cy="31" r="4" fill="${color}" stroke="${INK}" stroke-width="1.6"/>
        <path d="M32 10 V21 M14 38 L23 34 M50 38 L41 34" stroke="${INK}" stroke-width="1.5"/>
      `;
      break;
    case 'greed': // Cushion sovereign topaz
      shape = `
        ${risoOffset(`<rect x="13" y="13" width="38" height="38" rx="9" fill="${color}"/>`, 2.5, 2.5, 0.3)}
        <rect x="13" y="13" width="38" height="38" rx="9" fill="${color}" stroke="${INK}" stroke-width="2.5"/>
        <rect x="20" y="20" width="24" height="24" rx="5" fill="${light}" stroke="${INK}" stroke-width="1.8"/>
        <polygon points="32,24 38,32 32,40 26,32" fill="${color}" stroke="${INK}" stroke-width="1.6"/>
      `;
      break;
    case 'annihilation': // Inverted trillion obsidian-purple
    default:
      shape = `
        ${risoOffset(`<polygon points="11,18 32,11 53,18 45,42 32,55 19,42" fill="${color}"/>`, 2.5, 2.5, 0.32)}
        <polygon points="11,18 32,11 53,18 45,42 32,55 19,42" fill="${color}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="20,23 44,23 32,45" fill="${light}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M27 28 L37 36 M37 28 L27 36" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
      `;
      break;
  }

  let levelBadge = '';
  if (level >= 5) {
    // Radiant brass 3-point crown at top
    levelBadge = `
      <polygon points="21,12 24,4 30,9 32,3 34,9 40,4 43,12" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="32" cy="58" r="3" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.5"/>
      <circle cx="24" cy="58" r="2.2" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.3"/>
      <circle cx="40" cy="58" r="2.2" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.3"/>
    `;
  } else if (level >= 1) {
    const spacing = 8;
    const startX = 32 - ((level - 1) * spacing) / 2;
    const pips = [];
    for (let i = 0; i < level; i++) {
      const cx = startX + i * spacing;
      pips.push(`<circle cx="${cx}" cy="58" r="2.6" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.5"/>`);
    }
    levelBadge = pips.join('');
  }

  // Facet specular highlight dot
  const gleam = `<circle cx="25" cy="24" r="2" fill="${PAPER}" opacity="0.9"/>`;
  return shape + gleam + levelBadge;
}

// ============================================================================
// 3. ITEM ICONS (WEAPONS, SLOT MODULES, ACCESSORIES, RELICS, CONSUMABLES)
// ============================================================================

function renderSlotModule(accent, bg, roman, motif) {
  return `
    ${risoOffset(`<rect x="9" y="13" width="46" height="38" rx="6" fill="${accent}"/>`, 2.6, 2.6, 0.3)}
    <rect x="9" y="13" width="46" height="38" rx="6" fill="${bg}" stroke="${INK}" stroke-width="2.5"/>
    <rect x="14" y="18" width="36" height="20" rx="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
    <circle cx="14" cy="45" r="2.2" fill="${INK}"/>
    <circle cx="50" cy="45" r="2.2" fill="${INK}"/>
    <rect x="21" y="42" width="22" height="6" rx="2" fill="${accent}" stroke="${INK}" stroke-width="1.6"/>
    ${motif}
    <text x="48" y="25" text-anchor="end" font-family="Georgia,serif" font-weight="700" font-size="11" fill="${accent}">${roman}</text>
  `;
}

function renderItemIcon(rawId, opts = {}) {
  const idStr = String(rawId ?? '').trim().toLowerCase();
  const key = normalizeId(rawId);
  const cat = String(opts.category ?? '').toLowerCase();

  if (cat === 'gem' || idStr.includes('gem_') || idStr.includes('gem.') || DESIGN_TOKENS.gems[key]) {
    return renderGemIcon(key, opts);
  }

  // --- WEAPONS ---
  if (key.includes('pierce_bow') || key === 'bow' || idStr.includes('穿云弓')) {
    return `
      ${risoOffset('<path d="M18 50 C14 26 26 14 48 16" stroke="#1D4ED8" stroke-width="4" stroke-linecap="round"/>', 2.4, 2.4, 0.35)}
      <path d="M18 50 C14 26 26 14 48 16" stroke="${P.portalBrass}" stroke-width="4.2" stroke-linecap="round"/>
      <path d="M18 50 C14 26 26 14 48 16" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="18" y1="50" x2="48" y2="16" stroke="${INK}" stroke-width="1.7" stroke-dasharray="3 2"/>
      <line x1="14" y1="50" x2="50" y2="14" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
      <polygon points="53,11 42,14 49,21" fill="${P.heroCobalt}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M12 44 L18 50 M16 40 L22 46" stroke="${P.heroCobaltLight}" stroke-width="2.6" stroke-linecap="round"/>
    `;
  }

  if (key.includes('bounce_wand') || key.includes('wand') || idStr.includes('弹射杖')) {
    return `
      ${risoOffset('<line x1="14" y1="52" x2="43" y2="23" stroke="#0284C7" stroke-width="5" stroke-linecap="round"/>', 2.4, 2.4, 0.32)}
      <line x1="14" y1="52" x2="42" y2="24" stroke="${P.portalBrass}" stroke-width="4.6" stroke-linecap="round"/>
      <line x1="14" y1="52" x2="42" y2="24" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
      <polygon points="46,10 54,18 46,26 38,18" fill="${P.shieldCerulean}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
      <polygon points="46,14 50,18 46,22 42,18" fill="${PAPER}"/>
      <path d="M16 26 L26 16 L24 26 L34 16" stroke="${P.specialSaffron}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  }

  if (key.includes('great_sword') || key.includes('greatsword') || key === 'sword' || idStr.includes('巨剑')) {
    return `
      ${risoOffset('<polygon points="48,10 54,16 26,44 20,38" fill="#E63946"/>', 2.6, 2.6, 0.32)}
      <polygon points="50,10 54,14 49,23 27,45 19,37 41,15" fill="${PAPER}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
      <line x1="25" y1="39" x2="47" y2="17" stroke="${P.dangerVermilion}" stroke-width="2" stroke-linecap="round"/>
      <path d="M16 32 L32 48" stroke="${P.portalBrass}" stroke-width="5.2" stroke-linecap="round"/>
      <path d="M16 32 L32 48" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
      <line x1="21" y1="43" x2="12" y2="52" stroke="${INK}" stroke-width="4.2" stroke-linecap="round"/>
      <circle cx="11" cy="53" r="3.2" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.8"/>
    `;
  }

  if (key.includes('twin_dagger') || key.includes('dagger') || idStr.includes('短刃')) {
    return `
      ${risoOffset('<polygon points="14,14 38,34 32,40" fill="#1D4ED8"/>', 2.2, 2.2, 0.3)}
      <polygon points="14,13 24,18 39,36 34,41 18,24" fill="${PAPER}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
      <line x1="33" y1="42" x2="45" y2="30" stroke="${P.heroCobalt}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="39" y1="38" x2="48" y2="47" stroke="${INK}" stroke-width="3.8" stroke-linecap="round"/>
      <polygon points="50,13 40,18 25,36 30,41 46,24" fill="#EFF6FF" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
      <line x1="31" y1="42" x2="19" y2="30" stroke="${P.dangerVermilion}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="25" y1="38" x2="16" y2="47" stroke="${INK}" stroke-width="3.8" stroke-linecap="round"/>
    `;
  }

  if (key.includes('calibrated_crossbow') || key.includes('cal_crossbow') || idStr.includes('校准弩')) {
    return `
      ${risoOffset('<path d="M14 26 Q32 10 50 26" stroke="#B45309" stroke-width="4"/>', 2, 2, 0.35)}
      <path d="M13 26 Q32 11 51 26" stroke="${P.portalBrass}" stroke-width="4" stroke-linecap="round"/>
      <line x1="14" y1="26" x2="50" y2="26" stroke="${INK}" stroke-width="1.7"/>
      <rect x="29" y="16" width="6" height="36" rx="2" fill="${P.paperRecessed}" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="32" cy="25" r="9" fill="none" stroke="${P.heroCobalt}" stroke-width="2"/>
      <line x1="32" y1="13" x2="32" y2="37" stroke="${P.heroCobalt}" stroke-width="1.5"/>
      <line x1="20" y1="25" x2="44" y2="25" stroke="${P.heroCobalt}" stroke-width="1.5"/>
      <polygon points="32,8 37,16 27,16" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    `;
  }

  if (key.includes('splitlight') || key.includes('light_crossbow') || key.includes('rift_crossbow') || key.includes('prism_crossbow') || idStr.includes('裂光弩')) {
    return `
      <path d="M12 28 Q32 12 52 28" stroke="${P.heroCobalt}" stroke-width="4" stroke-linecap="round"/>
      <line x1="13" y1="28" x2="51" y2="28" stroke="${INK}" stroke-width="1.6"/>
      <rect x="29" y="20" width="6" height="32" rx="2" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.2"/>
      <polygon points="32,12 40,22 32,30 24,22" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <line x1="32" y1="12" x2="22" y2="6" stroke="${P.dangerVermilion}" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="32" y1="12" x2="32" y2="5" stroke="${P.heroCobalt}" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="32" y1="12" x2="42" y2="6" stroke="${P.constructTeal}" stroke-width="2.2" stroke-linecap="round"/>
    `;
  }

  if (key.includes('scatter_crossbow') || key.includes('crossbow') || key.includes('short_crossbow') || idStr.includes('弩')) {
    const isScatter = key.includes('scatter') || idStr.includes('散射');
    return `
      ${risoOffset('<path d="M12 27 Q32 11 52 27" stroke="#D97706" stroke-width="4.2"/>', 2.2, 2.2, 0.35)}
      <path d="M12 27 Q32 11 52 27" stroke="${P.portalBrass}" stroke-width="4.2" stroke-linecap="round"/>
      <line x1="13" y1="27" x2="51" y2="27" stroke="${INK}" stroke-width="1.8"/>
      <rect x="29" y="18" width="6" height="34" rx="2" fill="${P.paperRecessed}" stroke="${INK}" stroke-width="2.3"/>
      <polygon points="32,9 37,18 27,18" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
      ${isScatter ? `
        <line x1="25" y1="21" x2="18" y2="11" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="39" y1="21" x2="46" y2="11" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
      ` : ''}
    `;
  }

  // --- SLOT MODULES ---
  if (key.includes('mod_gale') || idStr.includes('疾风')) {
    return renderSlotModule('#0369A1', '#E0F2FE', 'Ⅰ', `
      <path d="M19 25 Q26 21 33 25 T42 24" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M19 32 Q25 29 31 32 T40 31" stroke="#0D9488" stroke-width="2.2" stroke-linecap="round"/>
    `);
  }
  if (key.includes('mod_chain') || idStr.includes('连锁')) {
    return renderSlotModule('#1D4ED8', '#EFF6FF', 'Ⅱ', `
      <rect x="19" y="23" width="11" height="9" rx="4" stroke="#1D4ED8" stroke-width="2.2"/>
      <rect x="27" y="25" width="11" height="9" rx="4" stroke="${INK}" stroke-width="2.2"/>
    `);
  }
  if (key.includes('mod_overload') || idStr.includes('过载') || idStr.includes('重炮')) {
    return renderSlotModule('#C2410C', '#FFF7ED', 'Ⅲ', `
      <polygon points="29,20 22,29 29,29 26,36 37,26 30,26" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
    `);
  }
  if (key.includes('mod_blood') || idStr.includes('血契')) {
    return renderSlotModule('#BE123C', '#FFE4E6', 'Ⅳ', `
      <path d="M29 20 C33 25 35 28 35 31 C35 34 32 36 29 36 C26 36 23 34 23 31 C23 28 25 25 29 20 Z" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.7"/>
    `);
  }
  if (key.includes('mod_stasis') || idStr.includes('静滞')) {
    return renderSlotModule('#7E22CE', '#F3E8FF', 'Ⅴ', `
      <polygon points="22,21 36,21 29,28 36,35 22,35 29,28" fill="#A855F7" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    `);
  }
  if (cat === 'slotmodule' || key.startsWith('mod_')) {
    const romans = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ'];
    const idx = Number(opts.slotIndex) || (hashStr(key) % 6);
    const badge = DESIGN_TOKENS.slotBadges[idx % 6];
    return renderSlotModule(badge.color, badge.bg, opts.roman || romans[idx % 6], `
      <circle cx="28" cy="28" r="6" fill="${badge.bg}" stroke="${badge.color}" stroke-width="2"/>
      <circle cx="28" cy="28" r="2" fill="${INK}"/>
    `);
  }

  // --- CONSUMABLES ---
  if (key.includes('removal_scroll') || key.includes('oblivion') || key.includes('scroll') || idStr.includes('遗忘卷轴')) {
    return `
      ${risoOffset('<path d="M15 14 H45 V44 L39 50 L32 45 L24 51 L15 44 Z" fill="#1D4ED8"/>', 2.5, 2.5, 0.3)}
      <path d="M15 14 H47 V43 L40 49 L33 44 L24 50 L15 43 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <rect x="13" y="11" width="36" height="6" rx="3" fill="${P.paperRecessed}" stroke="${INK}" stroke-width="2"/>
      <line x1="22" y1="24" x2="40" y2="24" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
      <line x1="22" y1="31" x2="36" y2="31" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
      <path d="M24 22 L38 36 M38 22 L24 36" stroke="${P.dangerVermilion}" stroke-width="2.5" stroke-linecap="round"/>
    `;
  }
  if (key.includes('removal_tome') || key.includes('true_name') || key.includes('tome') || idStr.includes('真名') || idStr.includes('秘典')) {
    return `
      ${risoOffset('<rect x="14" y="10" width="36" height="44" rx="4" fill="#7E22CE"/>', 2.6, 2.6, 0.35)}
      <rect x="14" y="10" width="36" height="44" rx="4" fill="${P.sealPlum}" stroke="${INK}" stroke-width="2.5"/>
      <line x1="21" y1="10" x2="21" y2="54" stroke="${INK}" stroke-width="2.2"/>
      <rect x="26" y="18" width="18" height="24" rx="2" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
      <path d="M30 25 L40 35 M40 25 L30 35" stroke="${P.dangerVermilion}" stroke-width="2.4" stroke-linecap="round"/>
      <rect x="47" y="27" width="6" height="10" rx="2" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.8"/>
    `;
  }

  // --- ACCESSORIES ---
  if (key.includes('clockwork') || idStr.includes('发条')) {
    return `
      ${risoOffset('<circle cx="32" cy="32" r="19" fill="#D97706"/>', 2.4, 2.4, 0.3)}
      <circle cx="32" cy="32" r="18" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.5" stroke-dasharray="6 3"/>
      <circle cx="32" cy="32" r="12" fill="${PAPER}" stroke="${INK}" stroke-width="2.2"/>
      <path d="M32 32 C32 27 38 27 38 32 C38 39 26 39 26 31 C26 24 36 22 41 28" stroke="${P.portalBrass}" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="32" cy="32" r="2.5" fill="${INK}"/>
    `;
  }
  if (key.includes('chalice') || idStr.includes('秘仪杯') || idStr.includes('吸血')) {
    return `
      ${risoOffset('<path d="M18 14 H46 L42 32 C40 37 36 39 32 39 C28 39 24 37 22 32 Z" fill="#E63946"/>', 2.4, 2.4, 0.3)}
      <path d="M18 14 H46 L42 32 C40 37 36 39 32 39 C28 39 24 37 22 32 Z" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M21 21 H43 L41 30 C39 34 36 36 32 36 C28 36 25 34 23 30 Z" fill="${P.dangerVermilion}"/>
      <line x1="32" y1="39" x2="32" y2="51" stroke="${INK}" stroke-width="3.2"/>
      <rect x="21" y="49" width="22" height="5" rx="2.5" fill="${P.portalBrass}" stroke="${INK}" stroke-width="2"/>
    `;
  }
  if (key.includes('refract') || key.includes('star_prism') || key.includes('prism') || idStr.includes('棱镜') || idStr.includes('符文棱')) {
    return `
      ${risoOffset('<polygon points="32,11 52,49 12,49" fill="#0284C7"/>', 2.6, 2.6, 0.3)}
      <line x1="7" y1="36" x2="25" y2="32" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="39" y1="30" x2="57" y2="22" stroke="${P.dangerVermilion}" stroke-width="2.3" stroke-linecap="round"/>
      <line x1="40" y1="33" x2="58" y2="33" stroke="${P.specialSaffron}" stroke-width="2.3" stroke-linecap="round"/>
      <line x1="39" y1="36" x2="57" y2="44" stroke="${P.heroCobalt}" stroke-width="2.3" stroke-linecap="round"/>
      <polygon points="32,12 49,48 15,48" fill="${PAPER}" fill-opacity="0.88" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="32,20 42,43 22,43" fill="#E0F2FE" stroke="${P.shieldCerulean}" stroke-width="1.5"/>
    `;
  }
  if (key.includes('blank_talisman') || key.includes('whitespace') || key.includes('talisman') || idStr.includes('留白')) {
    return `
      ${risoOffset('<rect x="17" y="10" width="30" height="44" rx="3" fill="#E63946"/>', 2.4, 2.4, 0.25)}
      <rect x="17" y="10" width="30" height="44" rx="3" fill="${PAPER}" stroke="${INK}" stroke-width="2.5"/>
      <rect x="23" y="17" width="18" height="26" rx="2" fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="3 2.5"/>
      <rect x="27" y="45" width="10" height="5" rx="1" fill="${P.dangerVermilion}"/>
      <circle cx="32" cy="14" r="1.6" fill="${INK}"/>
    `;
  }
  if (key.includes('pulse') || idStr.includes('脉冲')) {
    return `
      ${risoOffset('<rect x="11" y="14" width="42" height="36" rx="6" fill="#0D9488"/>', 2.5, 2.5, 0.3)}
      <rect x="11" y="14" width="42" height="36" rx="6" fill="#CCFBF1" stroke="${INK}" stroke-width="2.5"/>
      <rect x="16" y="20" width="32" height="24" rx="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
      <polyline points="18,32 24,32 28,23 33,40 37,28 41,32 46,32" stroke="${P.constructTeal}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  }
  if (key.includes('whetstone') || key.includes('grind') || key.includes('hone') || idStr.includes('磨晶')) {
    return `
      ${risoOffset('<polygon points="10,41 36,15 54,23 28,49" fill="#64748B"/>', 2.5, 2.5, 0.32)}
      <polygon points="10,41 36,15 54,23 28,49" fill="#E2E8F0" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="10,41 28,49 28,54 10,46" fill="#94A3B8" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M44 12 L46 17 L51 19 L46 21 L44 26 L42 21 L37 19 L42 17 Z" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.3"/>
    `;
  }
  if (key.includes('ruler') || key.includes('caliper') || idStr.includes('校准尺')) {
    return `
      ${risoOffset('<polygon points="13,12 52,51 13,51" fill="#D97706"/>', 2.4, 2.4, 0.3)}
      <polygon points="13,12 52,51 13,51" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="21,28 36,43 21,43" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
      <path d="M13 22 H18 M13 30 H18 M13 38 H18 M24 51 V46 M32 51 V46 M40 51 V46" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    `;
  }
  if (key.includes('burin') || key.includes('graver') || key.includes('carv') || key.includes('knife') || idStr.includes('刻刀')) {
    return `
      ${risoOffset('<line x1="14" y1="50" x2="50" y2="14" stroke="#B45309" stroke-width="6" stroke-linecap="round"/>', 2.4, 2.4, 0.32)}
      <path d="M12 52 L28 36 L34 42 L18 54 Z" fill="${P.portalBrass}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <polygon points="29,35 45,19 52,12 49,23 35,37" fill="${PAPER}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="49" cy="14" r="2" fill="${P.dangerVermilion}"/>
    `;
  }
  if (key.includes('watch') || key.includes('pocket') || idStr.includes('怀表')) {
    return `
      ${risoOffset('<circle cx="32" cy="35" r="18" fill="#CA8A04"/>', 2.5, 2.5, 0.32)}
      <circle cx="32" cy="13" r="4" fill="none" stroke="${INK}" stroke-width="2.2"/>
      <rect x="29" y="15" width="6" height="4" fill="${P.portalBrass}" stroke="${INK}" stroke-width="1.6"/>
      <circle cx="32" cy="36" r="18" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.5"/>
      <circle cx="32" cy="36" r="13" fill="${PAPER}" stroke="${INK}" stroke-width="1.7"/>
      <polyline points="32,27 32,36 39,39" stroke="${INK}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="32" cy="36" r="2" fill="${P.dangerVermilion}"/>
    `;
  }

  // --- RELICS ---
  if (cat === 'relic' || idStr.includes('relic') || key.includes('metronome') || key.includes('furnace') || key.includes('vial')) {
    const h = hashStr(key || idStr);
    const waxColors = [P.bossCrimson, P.dustIndigo, P.portalEmerald, P.portalBrass, P.sealPlum];
    const wax = waxColors[h % waxColors.length];
    let innerSigil = `<polygon points="32,20 36,28 45,29 38,35 40,44 32,39 24,44 26,35 19,29 28,28" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.7" stroke-linejoin="round"/>`;
    if (key.includes('vial') || key.includes('flask') || idStr.includes('瓶')) {
      innerSigil = `<path d="M29 20 H35 V26 L42 40 C43 42 41 44 39 44 H25 C23 44 21 42 22 40 L29 26 Z" fill="${P.constructMint}" stroke="${INK}" stroke-width="2"/>`;
    } else if (key.includes('furnace') || key.includes('forge') || idStr.includes('熔炉')) {
      innerSigil = `<path d="M23 42 V28 C23 22 41 22 41 28 V42 Z" fill="${P.warningPersimmon}" stroke="${INK}" stroke-width="2"/><circle cx="32" cy="34" r="4" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.6"/>`;
    } else if (key.includes('metronome') || idStr.includes('节拍')) {
      innerSigil = `<polygon points="32,19 42,43 22,43" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2"/><line x1="32" y1="41" x2="39" y2="23" stroke="${P.dangerVermilion}" stroke-width="2.4" stroke-linecap="round"/>`;
    }
    return `
      ${risoOffset(`<circle cx="32" cy="32" r="22" fill="${wax}"/>`, 2.6, 2.6, 0.32)}
      <circle cx="32" cy="32" r="22" fill="${wax}" stroke="${INK}" stroke-width="2.5"/>
      <circle cx="32" cy="32" r="17" fill="${PAPER}" stroke="${P.goldStamp}" stroke-width="2.2" stroke-dasharray="4 2"/>
      ${innerSigil}
    `;
  }

  // Fallback tactile curio / gear
  const h = hashStr(key || idStr);
  const fills = [P.heroCobaltLight, P.goldSoft, '#CCFBF1', '#FFE4E6', '#E9D5FF'];
  const fill = fills[h % fills.length];
  return `
    ${risoOffset(`<rect x="13" y="13" width="38" height="38" rx="9" fill="${fill}"/>`, 2.5, 2.5, 0.45)}
    <rect x="13" y="13" width="38" height="38" rx="9" fill="${fill}" stroke="${INK}" stroke-width="2.5"/>
    <polygon points="32,20 44,32 32,44 20,32" fill="${PAPER}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="32" cy="32" r="3.5" fill="${INK}"/>
  `;
}

// ============================================================================
// 4. SKILL STAMP ICONS (SCHOOL + TIER + DETERMINISTIC SIGIL)
// ============================================================================

function renderSkillIcon(rawId, opts = {}) {
  const schoolKey = String(opts.school || '').toLowerCase();
  const inferredSchool = schoolKey
    || (String(rawId).includes('.a') ? 'aegis' : String(rawId).includes('.b') ? 'summon' : 'arcane');
  const school = DESIGN_TOKENS.schools[inferredSchool] || DESIGN_TOKENS.schools.arcane;

  const tierNum = Math.max(1, Math.min(5, Math.floor(Number(opts.tier) || 1)));
  const tier = DESIGN_TOKENS.tiers[tierNum] || DESIGN_TOKENS.tiers[1];

  const h = hashStr(rawId);
  const sigilVariant = h % 8;

  // School backdrop motif
  let backdrop = '';
  if (inferredSchool === 'aegis') {
    backdrop = `<path d="M32 13 L47 19 V33 C47 42 40 48 32 51 C24 48 17 42 17 33 V19 Z" fill="${school.bg}" stroke="${school.ink}" stroke-width="2"/>`;
  } else if (inferredSchool === 'summon') {
    backdrop = `
      <circle cx="32" cy="32" r="19" fill="${school.bg}" stroke="${school.ink}" stroke-width="1.8" stroke-dasharray="4 2.5"/>
      <polygon points="32,14 48,32 32,50 16,32" fill="${PAPER}" fill-opacity="0.7" stroke="${school.accent}" stroke-width="1.6"/>
    `;
  } else {
    backdrop = `
      <circle cx="32" cy="32" r="18" fill="${school.bg}" stroke="${school.ink}" stroke-width="1.8"/>
      <circle cx="32" cy="32" r="12" fill="none" stroke="${school.accent}" stroke-width="1.4" stroke-dasharray="3 2"/>
    `;
  }

  // Deterministic inner geometric sigil
  let sigil = '';
  const sc = tier.ink;
  switch (sigilVariant) {
    case 0: // 4-point star burst
      sigil = `<path d="M32 18 L35 29 L46 32 L35 35 L32 46 L29 35 L18 32 L29 29 Z" fill="${sc}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`;
      break;
    case 1: // Concentric eclipse rings
      sigil = `<circle cx="32" cy="32" r="9" fill="${tier.badge}" stroke="${INK}" stroke-width="2"/><path d="M35 23 A9 9 0 0 0 35 41 A7 7 0 0 1 35 23 Z" fill="${sc}"/>`;
      break;
    case 2: // Triple chevrons
      sigil = `<path d="M23 39 L32 30 L41 39 M23 31 L32 22 L41 31" stroke="${sc}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 3: // Crossed compass needles
      sigil = `<line x1="21" y1="21" x2="43" y2="43" stroke="${sc}" stroke-width="3" stroke-linecap="round"/><line x1="43" y1="21" x2="21" y2="43" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/><circle cx="32" cy="32" r="4" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>`;
      break;
    case 4: // Hexagonal seal
      sigil = `<polygon points="32,20 42,26 42,38 32,44 22,38 22,26" fill="${tier.badge}" stroke="${INK}" stroke-width="2"/><circle cx="32" cy="32" r="3.5" fill="${sc}"/>`;
      break;
    case 5: // Orbiting twin moons
      sigil = `<ellipse cx="32" cy="32" rx="13" ry="6" transform="rotate(-25 32 32)" stroke="${sc}" stroke-width="2.2"/><circle cx="24" cy="28" r="3" fill="${sc}" stroke="${INK}" stroke-width="1.4"/><circle cx="40" cy="36" r="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/>`;
      break;
    case 6: // Origami twin blades
      sigil = `<polygon points="32,18 39,32 32,46 25,32" fill="${sc}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><line x1="20" y1="32" x2="44" y2="32" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;
      break;
    default: // Radiant trident / rune
      sigil = `<path d="M32 19 V45 M24 25 C24 31 40 31 40 25" stroke="${sc}" stroke-width="2.8" stroke-linecap="round"/><circle cx="32" cy="21" r="3" fill="${tier.badge}" stroke="${INK}" stroke-width="1.5"/>`;
      break;
  }

  // Subtle tier pips along bottom rim
  const pips = [];
  const pipGap = 6.5;
  const pipStart = 32 - ((tierNum - 1) * pipGap) / 2;
  for (let i = 0; i < tierNum; i++) {
    pips.push(`<circle cx="${pipStart + i * pipGap}" cy="55" r="2.1" fill="${tier.ink}" stroke="${INK}" stroke-width="1"/>`);
  }

  return `
    ${risoOffset(`<rect x="7" y="7" width="50" height="50" rx="8" fill="${tier.ink}"/>`, 2.4, 2.4, 0.28)}
    <rect x="7" y="7" width="50" height="50" rx="8" fill="${tier.bg}" stroke="${INK}" stroke-width="2.4"/>
    ${backdrop}
    ${sigil}
    ${pips.join('')}
  `;
}

// ============================================================================
// 5. SPECIAL MONSTER OVERHEAD ICONS
// ============================================================================

function renderSpecialIcon(rawId) {
  const key = String(rawId ?? '').trim().toLowerCase();
  const badge = (fill, content) => `
    ${risoOffset('<polygon points="32,6 58,32 32,58 6,32" fill="#D97706"/>', 2.4, 2.4, 0.35)}
    <polygon points="32,6 58,32 32,58 6,32" fill="${fill}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    ${content}
  `;

  if (key.includes('stat')) {
    return badge(P.specialPaper, `
      <path d="M21 37 L32 25 L43 37" stroke="${P.dangerVermilion}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M23 45 L32 35 L41 45" stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="32,14 36,20 32,25 28,20" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.5"/>
    `);
  }
  if (key.includes('book')) {
    return badge('#EFF6FF', `
      <path d="M18 24 Q25 20 32 25 Q39 20 46 24 V42 Q39 38 32 42 Q25 38 18 42 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
      <line x1="32" y1="25" x2="32" y2="42" stroke="${INK}" stroke-width="2"/>
      <path d="M37 22 V35 L40 32 L43 35 V22 Z" fill="${P.heroCobalt}" stroke="${INK}" stroke-width="1.3"/>
    `);
  }
  if (key.includes('relic')) {
    return badge('#FAF5FF', `
      <rect x="19" y="25" width="26" height="19" rx="3" fill="${P.sealPlum}" stroke="${INK}" stroke-width="2.3"/>
      <path d="M19 31 H45" stroke="${P.goldSoft}" stroke-width="3"/>
      <polygon points="24,25 27,18 32,23 37,18 40,25" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="32" cy="35" r="3.2" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.6"/>
    `);
  }
  // itemChest default
  return badge(P.specialPaper, `
    <rect x="18" y="24" width="28" height="20" rx="3" fill="${P.portalBrass}" stroke="${INK}" stroke-width="2.3"/>
    <path d="M18 31 H46" stroke="${INK}" stroke-width="2.2"/>
    <rect x="28" y="27" width="8" height="9" rx="1.5" fill="${P.goldSoft}" stroke="${INK}" stroke-width="1.8"/>
    <circle cx="32" cy="31.5" r="1.4" fill="${INK}"/>
  `);
}

// ============================================================================
// 6. UI STAMPS
// ============================================================================

function renderUiIcon(rawId, opts = {}) {
  const key = String(rawId ?? '').trim().toLowerCase();
  const c = opts.color || INK;

  switch (key) {
    case 'portal':
      return `
        <circle cx="32" cy="32" r="22" fill="#CCFBF1" stroke="${P.portalEmerald}" stroke-width="2.6" stroke-dasharray="6 3"/>
        <polygon points="32,12 37,27 52,32 37,37 32,52 27,37 12,32 27,27" fill="${P.portalEmeraldBright}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="6" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>
      `;
    case 'lock':
      return `
        <path d="M22 28 V21 C22 15 26 11 32 11 C38 11 42 15 42 21 V28" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
        <rect x="16" y="28" width="32" height="24" rx="5" fill="${P.saleGoldBg}" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="32" cy="38" r="3.2" fill="${INK}"/>
        <line x1="32" y1="41" x2="32" y2="46" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>
      `;
    case 'unlock':
      return `
        <path d="M22 28 V21 C22 15 26 11 32 11 C37 11 40 14 41 18" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
        <rect x="16" y="28" width="32" height="24" rx="5" fill="#DCFCE7" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="32" cy="39" r="3" fill="${P.validGreen}"/>
      `;
    case 'star':
      return `
        ${risoOffset('<polygon points="32,9 39,23 55,25 43,36 46,52 32,44 18,52 21,36 9,25 25,23" fill="#D97706"/>', 2.2, 2.2, 0.3)}
        <polygon points="32,9 39,23 55,25 43,36 46,52 32,44 18,52 21,36 9,25 25,23" fill="${opts.color || P.specialSaffron}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      `;
    case 'diamond':
      return `
        ${risoOffset('<polygon points="32,9 53,32 32,55 11,32" fill="#1D4ED8"/>', 2.2, 2.2, 0.28)}
        <polygon points="32,9 53,32 32,55 11,32" fill="${opts.color || P.heroCobaltLight}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      `;
    case 'triangle':
      return `
        ${risoOffset('<polygon points="32,11 54,50 10,50" fill="#0D9488"/>', 2.2, 2.2, 0.28)}
        <polygon points="32,11 54,50 10,50" fill="${opts.color || P.constructMint}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      `;
    case 'coin':
      return `
        ${risoOffset('<circle cx="32" cy="32" r="21" fill="#B45309"/>', 2.4, 2.4, 0.35)}
        <circle cx="32" cy="32" r="21" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="2.6"/>
        <circle cx="32" cy="32" r="14.5" fill="${P.goldSoft}" stroke="${P.portalBrass}" stroke-width="1.8" stroke-dasharray="4 2"/>
        <polygon points="32,22 38,32 32,42 26,32" fill="${P.goldStamp}" stroke="${INK}" stroke-width="1.6"/>
      `;
    case 'chest':
      return renderSpecialIcon('itemchest');
    case 'shield':
      return `
        ${risoOffset('<path d="M32 9 L50 16 V32 C50 44 41 51 32 55 C23 51 14 44 14 32 V16 Z" fill="#0284C7"/>', 2.4, 2.4, 0.3)}
        <path d="M32 9 L50 16 V32 C50 44 41 51 32 55 C23 51 14 44 14 32 V16 Z" fill="${P.shieldCerulean}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M32 16 L43 21 V32 C43 39 38 44 32 47 C26 44 21 39 21 32 V21 Z" fill="#E0F2FE" stroke="${INK}" stroke-width="1.7"/>
      `;
    case 'sword':
      return renderItemIcon('great_sword', opts);
    case 'dust':
      return `
        ${risoOffset('<polygon points="32,10 41,25 56,32 41,39 32,54 23,39 8,32 23,25" fill="#4338CA"/>', 2.3, 2.3, 0.32)}
        <polygon points="32,10 41,25 56,32 41,39 32,54 23,39 8,32 23,25" fill="${P.dustIndigo}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="5" fill="${PAPER}" stroke="${INK}" stroke-width="1.8"/>
        <circle cx="17" cy="17" r="2.5" fill="${P.heroCobaltLight}" stroke="${INK}" stroke-width="1.3"/>
        <circle cx="48" cy="48" r="2.2" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="1.3"/>
      `;
    case 'seal':
      return `
        ${risoOffset('<circle cx="32" cy="30" r="19" fill="#7E22CE"/>', 2.4, 2.4, 0.3)}
        <polygon points="24,44 20,57 32,51 44,57 40,44" fill="${P.sealPlum}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="32" cy="30" r="18" fill="#F3E8FF" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="32" cy="30" r="11" fill="${P.sealPlum}" stroke="${INK}" stroke-width="1.8"/>
        <polygon points="32,23 36,30 32,37 28,30" fill="${PAPER}"/>
      `;
    case 'skull':
      return `
        ${risoOffset('<path d="M16 30 C16 18 23 11 32 11 C41 11 48 18 48 30 C48 37 44 41 42 44 V51 H22 V44 C20 41 16 37 16 30 Z" fill="#E63946"/>', 2.4, 2.4, 0.3)}
        <path d="M16 30 C16 18 23 11 32 11 C41 11 48 18 48 30 C48 37 44 41 42 44 V51 H22 V44 C20 41 16 37 16 30 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="25" cy="30" r="4.2" fill="${INK}"/>
        <circle cx="39" cy="30" r="4.2" fill="${INK}"/>
        <polygon points="32,35 35,41 29,41" fill="${INK}"/>
        <line x1="27" y1="45" x2="27" y2="51" stroke="${INK}" stroke-width="2"/>
        <line x1="32" y1="45" x2="32" y2="51" stroke="${INK}" stroke-width="2"/>
        <line x1="37" y1="45" x2="37" y2="51" stroke="${INK}" stroke-width="2"/>
      `;
    case 'spark':
      return `
        <path d="M32 8 L37 27 L56 32 L37 37 L32 56 L27 37 L8 32 L27 27 Z" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="2.3" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="4" fill="${PAPER}"/>
      `;
    case 'recycle':
      return `
        <path d="M22 20 L32 11 L42 20" stroke="${P.validGreen}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M48 34 L45 48 L31 45" stroke="${P.validGreen}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 34 L19 48 L33 45" stroke="${INK}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="14" stroke="${INK}" stroke-width="2.4" stroke-dasharray="14 8"/>
      `;
    case 'book':
      return `
        ${risoOffset('<rect x="12" y="12" width="40" height="40" rx="4" fill="#1D4ED8"/>', 2.4, 2.4, 0.28)}
        <path d="M12 16 Q22 12 32 18 Q42 12 52 16 V48 Q42 44 32 49 Q22 44 12 48 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="32" y1="18" x2="32" y2="49" stroke="${INK}" stroke-width="2.2"/>
        <line x1="17" y1="25" x2="27" y2="25" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="17" y1="32" x2="27" y2="32" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="37" y1="25" x2="47" y2="25" stroke="${P.heroCobalt}" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="37" y1="32" x2="47" y2="32" stroke="${P.heroCobalt}" stroke-width="1.8" stroke-linecap="round"/>
      `;
    case 'heart':
      return `
        <path d="M32 52 C18 42 11 33 11 24 C11 16 17 12 23 12 C27 12 30 14 32 18 C34 14 37 12 41 12 C47 12 53 16 53 24 C53 33 46 42 32 52 Z" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
      `;
    case 'rotate':
      return `
        <path d="M46 28 A15 15 0 1 0 42 43" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
        <polygon points="48,16 50,30 37,26" fill="${c}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
    case 'undo':
      return `
        <path d="M22 24 H39 C46 24 50 29 50 36 C50 43 45 47 38 47 H25" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
        <polyline points="28,16 19,24 28,32" stroke="${c}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'redo':
      return `
        <path d="M42 24 H25 C18 24 14 29 14 36 C14 43 19 47 26 47 H39" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
        <polyline points="36,16 45,24 36,32" stroke="${c}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'pause':
      return `
        <rect x="18" y="14" width="10" height="36" rx="3" fill="${c}" stroke="${INK}" stroke-width="2"/>
        <rect x="36" y="14" width="10" height="36" rx="3" fill="${c}" stroke="${INK}" stroke-width="2"/>
      `;
    case 'play':
      return `<polygon points="20,14 50,32 20,50" fill="${P.validGreen}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`;
    case 'mute':
      return `
        <polygon points="14,25 24,25 35,16 35,48 24,39 14,39" fill="${P.paperRecessed}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M42 25 L54 39 M54 25 L42 39" stroke="${P.dangerVermilion}" stroke-width="3" stroke-linecap="round"/>
      `;
    case 'volume':
      return `
        <polygon points="14,25 24,25 35,16 35,48 24,39 14,39" fill="${P.goldSoft}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M42 25 C46 29 46 35 42 39 M48 19 C54 26 54 38 48 45" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
      `;
    case 'compass':
      return `
        <circle cx="32" cy="32" r="21" fill="${PAPER}" stroke="${INK}" stroke-width="2.5"/>
        <polygon points="32,14 37,32 32,50 27,32" fill="${P.dangerVermilion}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="32,32 37,32 32,50 27,32" fill="${P.heroCobalt}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="3" fill="${PAPER}" stroke="${INK}" stroke-width="1.6"/>
      `;
    case 'trophy':
      return `
        <path d="M20 14 H44 V27 C44 35 39 40 32 40 C25 40 20 35 20 27 Z" fill="${P.specialSaffron}" stroke="${INK}" stroke-width="2.4"/>
        <path d="M20 18 H12 C12 26 15 30 20 30 M44 18 H52 C52 26 49 30 44 30" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="32" y1="40" x2="32" y2="49" stroke="${INK}" stroke-width="3"/>
        <rect x="21" y="48" width="22" height="6" rx="2" fill="${P.portalBrass}" stroke="${INK}" stroke-width="2"/>
      `;
    case 'warning':
      return `
        <polygon points="32,10 56,52 8,52" fill="${P.saleGoldBg}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="32" y1="24" x2="32" y2="38" stroke="${P.dangerVermilion}" stroke-width="3.6" stroke-linecap="round"/>
        <circle cx="32" cy="45" r="2.5" fill="${P.dangerVermilion}"/>
      `;
    case 'check':
      return `<polyline points="15,34 27,46 50,19" stroke="${P.validGreen}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'close':
      return `<path d="M18 18 L46 46 M46 18 L18 46" stroke="${c}" stroke-width="4" stroke-linecap="round"/>`;
    default:
      return `
        <circle cx="32" cy="32" r="18" fill="${P.paperRecessed}" stroke="${INK}" stroke-width="2.4"/>
        <circle cx="32" cy="32" r="6" fill="${c}"/>
      `;
  }
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Generate a crisp Sunlit Risograph inline SVG string (viewBox="0 0 64 64").
 * @param {'hero'|'item'|'gem'|'skill'|'special'|'ui'} kind
 * @param {string} id
 * @param {{ size?: number, className?: string, level?: number, tier?: number, school?: string, category?: string, color?: string, title?: string, roman?: string, slotIndex?: number }} [opts]
 * @returns {string}
 */
export function getSvgIcon(kind, id, opts = {}) {
  const k = String(kind ?? 'ui').trim().toLowerCase();
  let inner = '';
  switch (k) {
    case 'hero':
      inner = renderHeroIcon(id, opts);
      break;
    case 'gem':
      inner = renderGemIcon(id, opts);
      break;
    case 'item':
      inner = renderItemIcon(id, opts);
      break;
    case 'skill':
      inner = renderSkillIcon(id, opts);
      break;
    case 'special':
      inner = renderSpecialIcon(id, opts);
      break;
    case 'ui':
    default:
      inner = renderUiIcon(id, opts);
      break;
  }
  return wrapSvg(inner, opts);
}

/**
 * Render a compact Risograph drafting-grid SVG thumbnail for Lobby, Codex, or Run History.
 * Supports:
 *  - 2D matrix: cells[y][x] (boolean | number | { unlocked, occupied, color, category })
 *  - Descriptor object: { cols, rows, unlockedCells, occupiedCells, items }
 *  - Flat list of cell records: [{ x, y, unlocked, occupied, color, category }]
 */
export function renderMiniGridSvg(cells, opts = {}) {
  const cellSize = Number(opts.cellSize) > 0 ? Number(opts.cellSize) : 12;
  const gap = Number(opts.gap) >= 0 ? Number(opts.gap) : 2;
  const pad = Number(opts.pad) >= 0 ? Number(opts.pad) : 4;

  let cols = Number(opts.cols) || 8;
  let rows = Number(opts.rows) || 6;
  const map = new Map();

  const categoryColor = (cat) => {
    switch (String(cat ?? '').toLowerCase()) {
      case 'weapon': return P.dangerVermilion;
      case 'slotmodule': return P.heroCobalt;
      case 'accessory': return P.constructTeal;
      case 'relic': return P.sealPlum;
      case 'gem': return P.specialSaffron;
      case 'consumable': return P.warningPersimmon;
      default: return P.heroCobaltLight;
    }
  };

  if (Array.isArray(cells) && cells.length > 0 && Array.isArray(cells[0])) {
    rows = cells.length;
    cols = cells[0].length;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const v = cells[y][x];
        if (v && typeof v === 'object') {
          map.set(`${x},${y}`, {
            unlocked: v.unlocked !== false,
            occupied: Boolean(v.occupied || v.itemId || v.color || v.category),
            color: v.color || (v.category ? categoryColor(v.category) : null),
          });
        } else {
          map.set(`${x},${y}`, {
            unlocked: Boolean(v),
            occupied: v === 2 || v === 'occupied',
            color: null,
          });
        }
      }
    }
  } else if (Array.isArray(cells)) {
    for (const entry of cells) {
      if (!entry) continue;
      if (Array.isArray(entry)) {
        const [x, y] = entry;
        cols = Math.max(cols, x + 1);
        rows = Math.max(rows, y + 1);
        map.set(`${x},${y}`, { unlocked: true, occupied: false, color: null });
      } else if (typeof entry === 'object' && Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
        cols = Math.max(cols, entry.x + 1);
        rows = Math.max(rows, entry.y + 1);
        map.set(`${entry.x},${entry.y}`, {
          unlocked: entry.unlocked !== false,
          occupied: Boolean(entry.occupied || entry.itemId || entry.color || entry.category),
          color: entry.color || (entry.category ? categoryColor(entry.category) : null),
        });
      }
    }
  } else if (cells && typeof cells === 'object') {
    cols = Number(cells.cols) || cols;
    rows = Number(cells.rows) || rows;
    const unlockedList = cells.unlockedCells || cells.unlocked || [];
    for (const pt of unlockedList) {
      const x = Array.isArray(pt) ? pt[0] : pt.x;
      const y = Array.isArray(pt) ? pt[1] : pt.y;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        map.set(`${x},${y}`, { unlocked: true, occupied: false, color: null });
      }
    }
    const occupiedList = cells.occupiedCells || cells.items || [];
    for (const pt of occupiedList) {
      const x = Array.isArray(pt) ? pt[0] : pt.x;
      const y = Array.isArray(pt) ? pt[1] : pt.y;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        map.set(`${x},${y}`, {
          unlocked: true,
          occupied: true,
          color: pt.color || categoryColor(pt.category),
        });
      }
    }
  }

  const width = pad * 2 + cols * cellSize + Math.max(0, cols - 1) * gap;
  const height = pad * 2 + rows * cellSize + Math.max(0, rows - 1) * gap;
  const rects = [
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="4" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/>`,
  ];

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const rx = pad + x * (cellSize + gap);
      const ry = pad + y * (cellSize + gap);
      const cell = map.get(`${x},${y}`);
      let fill = '#DDD2BC';
      let stroke = '#C5B89E';
      let sw = 0.8;
      if (cell?.occupied) {
        fill = cell.color || P.heroCobalt;
        stroke = INK;
        sw = 1.1;
      } else if (cell?.unlocked) {
        fill = '#EFE6D5';
        stroke = INK;
        sw = 0.9;
      }
      rects.push(
        `<rect x="${rx}" y="${ry}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
      );
    }
  }

  const cls = opts.className ? ` class="${escAttr(opts.className)}"` : '';
  const outW = opts.width || width;
  const outH = opts.height || height;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${outW}" height="${outH}"${cls} aria-hidden="true">${rects.join('')}</svg>`;
}

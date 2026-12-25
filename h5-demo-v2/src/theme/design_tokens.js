/**
 * Original Visual Direction: Sunlit Risograph & Tactile Paper-Craft Diorama
 * Completely independent from dark-astral docs and old prototypes.
 */

export const THEME_INFO = Object.freeze({
  id: 'sunlit_risograph_v1',
  name: '日光孔版画 · 纸艺工坊',
  subtitle: 'Sunlit Risograph & Paper-Craft Diorama',
});

export const DESIGN_TOKENS = Object.freeze({
  palette: Object.freeze({
    // Paper & Drafting Surfaces
    paperBg: '#F5EFE2',
    paperCard: '#FAF6EE',
    paperRecessed: '#EAE0CC',
    paperGridLine: '#DFD4BC',
    paperGridMajor: '#CFC1A5',
    deskEdge: '#D8CBB0',

    // Sumi Ink & Typography
    inkPrimary: '#1E242B',
    inkSecondary: '#4B5563',
    inkMuted: '#78716C',
    inkInverse: '#FAF6EE',
    risoShadow: 'rgba(30, 36, 43, 0.18)',
    risoHardShadow: '#1E242B',

    // Gameplay Semantic Inks (High-Contrast Separation)
    heroCobalt: '#1D4ED8',
    heroCobaltLight: '#60A5FA',
    heroCore: '#FFFFFF',
    shieldCerulean: '#0284C7',
    shieldFill: 'rgba(2, 132, 199, 0.22)',

    dangerVermilion: '#E63946',
    dangerFill: 'rgba(230, 57, 70, 0.16)',
    dangerFillCharging: 'rgba(230, 57, 70, 0.36)',
    warningPersimmon: '#F46036',
    warningFill: 'rgba(244, 96, 54, 0.22)',

    enemyInk: '#2B2D42',
    enemyAccent: '#C81E3A',
    eliteAmber: '#D97706',
    bossCrimson: '#9F1239',
    specialSaffron: '#F59E0B',
    specialPaper: '#FEF3C7',

    constructTeal: '#0D9488',
    constructMint: '#10B981',
    constructRing: 'rgba(13, 148, 136, 0.22)',
    constructTether: 'rgba(13, 148, 136, 0.45)',

    portalBrass: '#B45309',
    portalEmerald: '#0F766E',
    portalEmeraldBright: '#14B8A6',
    portalDormant: '#A89F8F',

    goldStamp: '#CA8A04',
    goldSoft: '#FEF08A',
    saleGoldBg: '#FDE68A',
    saleGoldBorder: '#D97706',
    lockAmberBorder: '#B45309',
    dustIndigo: '#4338CA',
    sealPlum: '#7E22CE',

    validGreen: '#15803D',
    validGreenBg: 'rgba(21, 128, 61, 0.18)',
    swapAmber: '#D97706',
    swapAmberBg: 'rgba(217, 119, 6, 0.18)',
    invalidRed: '#DC2626',
    invalidRedBg: 'rgba(220, 38, 38, 0.18)',
  }),

  tiers: Object.freeze({
    1: Object.freeze({ ink: '#475569', bg: '#F1F5F9', badge: '#CBD5E1', label: '白' }),
    2: Object.freeze({ ink: '#15803D', bg: '#ECFDF5', badge: '#BBF7D0', label: '绿' }),
    3: Object.freeze({ ink: '#1D4ED8', bg: '#EFF6FF', badge: '#BFDBFE', label: '蓝' }),
    4: Object.freeze({ ink: '#7E22CE', bg: '#FAF5FF', badge: '#E9D5FF', label: '紫' }),
    5: Object.freeze({ ink: '#C2410C', bg: '#FFF7ED', badge: '#FED7AA', label: '橙' }),
  }),

  schools: Object.freeze({
    arcane: Object.freeze({ name: '通用', ink: '#475569', bg: '#F1F5F9', accent: '#64748B' }),
    aegis: Object.freeze({ name: '星盾', ink: '#0369A1', bg: '#E0F2FE', accent: '#0284C7' }),
    summon: Object.freeze({ name: '灵契', ink: '#0F766E', bg: '#CCFBF1', accent: '#10B981' }),
  }),

  gems: Object.freeze({
    reality: Object.freeze({ name: '现实', color: '#BE123C', light: '#FFE4E6' }),
    vitality: Object.freeze({ name: '活力', color: '#15803D', light: '#DCFCE7' }),
    steadfast: Object.freeze({ name: '无坚', color: '#475569', light: '#E2E8F0' }),
    time: Object.freeze({ name: '时间', color: '#0369A1', light: '#E0F2FE' }),
    space: Object.freeze({ name: '空间', color: '#6D28D9', light: '#EDE9FE' }),
    energy: Object.freeze({ name: '能量', color: '#D97706', light: '#FEF3C7' }),
    soul: Object.freeze({ name: '灵魂', color: '#0F766E', light: '#CCFBF1' }),
    greed: Object.freeze({ name: '贪婪', color: '#CA8A04', light: '#FEF9C3' }),
    annihilation: Object.freeze({ name: '湮灭', color: '#9333EA', light: '#F3E8FF' }),
  }),

  slotBadges: Object.freeze([
    { roman: 'Ⅰ', color: '#C2410C', bg: '#FFEDD5' },
    { roman: 'Ⅱ', color: '#0369A1', bg: '#E0F2FE' },
    { roman: 'Ⅲ', color: '#7E22CE', bg: '#F3E8FF' },
    { roman: 'Ⅳ', color: '#15803D', bg: '#DCFCE7' },
    { roman: 'Ⅴ', color: '#BE123C', bg: '#FFE4E6' },
    { roman: 'Ⅵ', color: '#B45309', bg: '#FEF3C7' },
  ]),

  starMarks: Object.freeze({
    active: '#D97706',
    empty: '#94A3B8',
    invalid: '#CBD5E1',
    duplicate: '#F59E0B',
    craftBlue: '#2563EB',
    craftGold: '#CA8A04',
  }),

  // Canvas 6-Tier Z-Order Constants (Doc 18 §2.2)
  zOrder: Object.freeze({
    L6_GROUND_FX_LOOT_NUMBERS: 10,
    L5_FRIENDLY_CONSTRUCTS: 20,
    L4_ENEMIES: 30,
    L3_PLAYER_AND_ORBIT_SHIELD: 40,
    L2_ENEMY_TELEGRAPH_AND_BULLETS: 50,
    L1_PORTAL_PROMPT_AND_HITBOX: 60,
  }),

  // Pure Cosmetic Palette Overrides (Zero Gameplay Impact — Doc 16 §5.3)
  cosmeticThemes: Object.freeze({
    gridTheme: Object.freeze({
      default: { boardBg: '#FAF6EE', cellBg: '#EFE6D5', lockedBg: '#DDD2BC', accent: '#1E242B' },
      bronze_blueprint: { boardBg: '#F4EDE1', cellBg: '#E7DAC2', lockedBg: '#CDBB9D', accent: '#78350F' },
      mint_drafting: { boardBg: '#F0F7F4', cellBg: '#DCEEE7', lockedBg: '#C2DBD1', accent: '#115E59' },
    }),
    heroSkin: Object.freeze({
      default: { primary: '#1D4ED8', secondary: '#60A5FA', trim: '#1E242B' },
      vermilion_stamp: { primary: '#C2410C', secondary: '#FB923C', trim: '#1E242B' },
      jade_enamel: { primary: '#0F766E', secondary: '#34D399', trim: '#1E242B' },
    }),
    slotFrame: Object.freeze({
      default: { borderStyle: 'solid', glow: '#D97706' },
      abyss_gold_foil: { borderStyle: 'double', glow: '#B45309' },
      primal_silver: { borderStyle: 'solid', glow: '#475569' },
    }),
    portalVfx: Object.freeze({
      default: { ringA: '#0F766E', ringB: '#B45309', petalCount: 8 },
      twin_spiral: { ringA: '#1D4ED8', ringB: '#0D9488', petalCount: 12 },
    }),
  }),
});

// 《代号：星界秘匣》核心配置数据表（含 3 名代行者、3 流派 19 技能、武器/槽位/饰品/晶石与羁绊）
(function (root) {
  'use strict';

  const SCHOOLS = {
    void: { id: 'void', name: '星轨', subtitle: '充能 / 套娃', color: '#a78bfa', glow: 'rgba(167,139,250,0.45)', icon: '✦' },
    venom: { id: 'venom', name: '蚀毒', subtitle: '中毒 / 引爆', color: '#4ade80', glow: 'rgba(74,222,128,0.45)', icon: '☣' },
    summon: { id: 'summon', name: '灵契', subtitle: '构装 / 军团', color: '#38bdf8', glow: 'rgba(56,189,248,0.45)', icon: '❖' },
  };

  const SLOT_PALETTE = [
    { badge: 'Ⅰ', name: '基础星槽', color: '#e2c275', bg: 'rgba(226,194,117,0.14)' },
    { badge: 'Ⅱ', name: '疾风槽', color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
    { badge: 'Ⅲ', name: '重炮槽', color: '#fb7185', bg: 'rgba(251,113,133,0.14)' },
    { badge: 'Ⅳ', name: '蓄能槽', color: '#c084fc', bg: 'rgba(192,132,252,0.14)' },
    { badge: 'Ⅴ', name: '血契槽', color: '#f97316', bg: 'rgba(249,115,22,0.14)' },
    { badge: 'Ⅵ', name: '秘仪槽', color: '#4ade80', bg: 'rgba(74,222,128,0.14)' },
  ];

  // 3 名特色代行者（决定初始背包解锁形状、初始装备、初始技能与土豆兄弟式正负面初始属性）
  const HEROES = [
    {
      id: 'hero_astra',
      name: '星轨编织者 · 艾拉',
      title: '高频套娃 / 均衡构筑',
      icon: '✦',
      color: '#a78bfa',
      desc: '掌控星界牌轨的秘仪学者，擅长以疾风导能槽与精密发条驱动高频技能循环。',
      traits: [
        { stat: 'cdHastePct', op: 'flat', value: 0.15, text: '初始冷却速度 +15%' },
        { stat: 'autoCharge', op: 'flat', value: 0.6, text: '每秒自动充能 +0.6' },
        { stat: 'maxHp', op: 'flat', value: -15, text: '最大生命 -15' },
      ],
      // 4x4 中央方阵 (16格)
      gridMask: [
        [0, 1, 1, 1, 1, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 0, 0, 0, 0, 0],
      ],
      starterItems: [
        { defId: 'wpn_pierce_bow', x: 1, y: 0, rot: 0 },
        { defId: 'acc_clockwork', x: 2, y: 1, rot: 0 },
        { defId: 'slot_swift', x: 3, y: 0, rot: 0 },
        { defId: 'gem_time', x: 2, y: 0, rot: 0 },
      ],
      starterSkills: ['star_bolts', 'orbit_surge', 'venom_arrow', 'warp_pulse'],
    },
    {
      id: 'hero_vick',
      name: '蚀毒炼金师 · 维克',
      title: '远程弹射 / 毒蚀引爆',
      icon: '☣',
      color: '#4ade80',
      desc: '以穿透弹射武器作为产电引擎，在怪群中疯狂叠毒并引爆剧毒连锁。',
      traits: [
        { stat: 'attackCharge', op: 'flat', value: 1, text: '初始攻击充能 +1' },
        { stat: 'skillPower', op: 'incPct', value: 0.18, text: '技能强度 +18%' },
        { stat: 'attackPower', op: 'incPct', value: -0.15, text: '武器基础伤害 -15%' },
      ],
      // 宽幅 6x3 炼金长台 (18格，侧重横排星标联动)
      gridMask: [
        [0, 0, 0, 0, 0, 0],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1, 1],
        [0, 0, 0, 0, 0, 0],
      ],
      starterItems: [
        { defId: 'wpn_bounce_wand', x: 1, y: 1, rot: 0 },
        { defId: 'acc_prism_focus', x: 2, y: 1, rot: 0 },
        { defId: 'slot_battery', x: 3, y: 1, rot: 0 },
        { defId: 'gem_void', x: 2, y: 2, rot: 0 },
      ],
      starterSkills: ['venom_arrow', 'rot_mire', 'plague_orb', 'wraith_coil'],
    },
    {
      id: 'hero_baal',
      name: '构装战匠 · 巴尔',
      title: '重刃横扫 / 军团召唤',
      icon: '❖',
      color: '#38bdf8',
      desc: '身披重甲的近战工匠，一刀横扫怪潮瞬间蓄满重炮槽，召唤构装军团清场。',
      traits: [
        { stat: 'maxHp', op: 'flat', value: 35, text: '最大生命 +35' },
        { stat: 'summonDmgPct', op: 'flat', value: 0.25, text: '召唤物伤害 +25%' },
        { stat: 'moveSpeed', op: 'incPct', value: -0.08, text: '移动速度 -8%' },
      ],
      // 十字堡垒 (16格，利于 1x3 巨剑与 2x1 重炮槽)
      gridMask: [
        [0, 0, 1, 1, 0, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 1, 1, 1, 1, 0],
        [0, 0, 1, 1, 0, 0],
      ],
      starterItems: [
        { defId: 'wpn_cleave_blade', x: 1, y: 1, rot: 0 },
        { defId: 'slot_cannon', x: 2, y: 1, rot: 0 },
        { defId: 'acc_blood_chalice', x: 2, y: 2, rot: 0 },
        { defId: 'gem_vital', x: 3, y: 2, rot: 0 },
      ],
      starterSkills: ['star_turret', 'aegis_golem', 'construct_volley', 'star_bolts'],
    },
  ];

  // 18 张三流派核心技能 + 1 张衍生卡（每张带专属图标，供左下角极简槽位显示）
  const SKILLS = {
    // === 星轨（充能 / 套娃流） ===
    star_bolts: {
      id: 'star_bolts', name: '星屑飞弹', icon: '🌠', school: 'void', tier: 1, kind: 'normal',
      energyCost: 16, castAnchor: 'projectile', imitable: true,
      desc: '发射 2 枚追踪星弹，每枚造成 135% 技强伤害。',
      params: { count: 2, dmgMult: 1.35 },
    },
    orbit_surge: {
      id: 'orbit_surge', name: '星轨加速', icon: '⚡', school: 'void', tier: 1, kind: 'normal',
      energyCost: 14, castAnchor: 'self', imitable: false,
      desc: '为其他所有活跃槽位同步注入 10 点能量，并获得 4 秒 +25% 冷却速度。',
      params: { bonusCharge: 10, hasteBuff: 0.25, buffDur: 4.0 },
    },
    arcane_echo: {
      id: 'arcane_echo', name: '秘仪回响', icon: '🌀', school: 'void', tier: 2, kind: 'normal',
      energyCost: 22, castAnchor: 'self', imitable: false,
      desc: '原地套娃复制并释放 1 个已拥有的【可模仿】技能（不占队列、不耗能）。',
      params: { echoCount: 1 },
    },
    warp_pulse: {
      id: 'warp_pulse', name: '折跃脉冲', icon: '💫', school: 'void', tier: 2, kind: 'normal',
      energyCost: 20, castAnchor: 'hitTarget', imitable: true,
      desc: '在命中点释放星能冲击波，造成 175% 技强范围伤害并施加 1 层【易伤】。',
      params: { radius: 98, dmgMult: 1.75, vulnStacks: 1 },
    },
    chrono_rift: {
      id: 'chrono_rift', name: '时序裂隙', icon: '🌌', school: 'void', tier: 3, kind: 'charge',
      energyCost: 30, rechargeSeconds: 6.0, castAnchor: 'hitTarget', imitable: true,
      desc: '[充能 6s] 在命中点撕开裂隙爆发 2 次 160% 范围伤害，且 55% 概率触发套娃回响！',
      params: { radius: 118, pulses: 2, dmgMult: 1.6, extraEchoChance: 0.55 },
    },
    astral_resonance: {
      id: 'astral_resonance', name: '星穹共鸣', icon: '🌟', school: 'void', tier: 3, kind: 'charge',
      energyCost: 34, rechargeSeconds: 7.5, castAnchor: 'self', imitable: false,
      desc: '[充能 7.5s] 使其他所有活跃槽位立即满能，并向队尾塞入 1 张衍生卡【星核碎片】。',
      params: { deriveSkillId: 'star_shard' },
    },
    star_shard: {
      id: 'star_shard', name: '星核碎片', icon: '✨', school: 'void', tier: 1, kind: 'derived',
      energyCost: 8, castAnchor: 'projectile', imitable: true,
      desc: '[衍生·用完销毁] 极低耗能，射出 3 枚贯穿星刺，每枚造成 125% 技强伤害。',
      params: { count: 3, dmgMult: 1.25, pierce: 2 },
    },

    // === 蚀毒（毒蚀 / 引爆流） ===
    venom_arrow: {
      id: 'venom_arrow', name: '蚀骨毒箭', icon: '🧪', school: 'venom', tier: 1, kind: 'normal',
      energyCost: 15, castAnchor: 'projectile', imitable: true,
      desc: '射出穿透毒箭，造成 100% 技强伤害，施加 4 层【中毒】与 1 层【浸毒】。',
      params: { dmgMult: 1.0, poison: 4, soaked: 1, pierce: 3 },
    },
    rot_mire: {
      id: 'rot_mire', name: '腐化泥沼', icon: '🦠', school: 'venom', tier: 1, kind: 'normal',
      energyCost: 20, castAnchor: 'hitTarget', imitable: true,
      desc: '在命中点扩散毒雾，造成 110% 范围伤害并施加 5 层【中毒】与 1 层【易伤】。',
      params: { radius: 108, dmgMult: 1.1, poison: 5, vulnStacks: 1 },
    },
    plague_orb: {
      id: 'plague_orb', name: '毒液之球', icon: '🟢', school: 'venom', tier: 2, kind: 'normal',
      energyCost: 28, castAnchor: 'hitTarget', imitable: true,
      desc: '对范围敌人施加 10 层【中毒】；若目标处于【浸毒】状态，施加层数翻 3 倍！',
      params: { radius: 118, poison: 10, soakedMult: 3 },
    },
    wraith_coil: {
      id: 'wraith_coil', name: '恶灵缠绕', icon: '🐍', school: 'venom', tier: 2, kind: 'normal',
      energyCost: 16, castAnchor: 'projectile', imitable: true,
      desc: '发射追踪毒咒造成 120% 伤害并施加 2 层【浸毒】；每次击杀永久提升本卡伤害 +15%。',
      params: { dmgMult: 1.2, soaked: 2, killGrowth: 0.15 },
    },
    catalyst_burst: {
      id: 'catalyst_burst', name: '催化剧毒', icon: '⚗️', school: 'venom', tier: 3, kind: 'charge',
      energyCost: 26, rechargeSeconds: 6.0, castAnchor: 'hitTarget', imitable: false,
      desc: '[充能 6s] 将命中点大范围内敌人身上的【中毒】层数直接乘以 ×1.8！',
      params: { radius: 150, poisonMult: 1.8 },
    },
    venom_detonate: {
      id: 'venom_detonate', name: '毒液爆炸', icon: '💥', school: 'venom', tier: 3, kind: 'charge',
      energyCost: 32, rechargeSeconds: 5.5, castAnchor: 'hitTarget', imitable: true,
      desc: '[充能 5.5s] 引爆命中区域敌人全部【中毒】，造成 200% 基础 + 每层中毒 42% 技强爆发！',
      params: { radius: 138, dmgMult: 2.0, perPoisonMult: 0.42 },
    },

    // === 灵契（构装召唤流） ===
    star_turret: {
      id: 'star_turret', name: '星灵浮游炮', icon: '🛸', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 22, castAnchor: 'self', imitable: true,
      desc: '召唤 1 台环绕浮游炮（持续 14s，吃双维冷却加速），自动发射 95% 技强光弹。',
      params: { summonType: 'turret', count: 1, duration: 14, baseCd: 1.15, dmgMult: 0.95 },
    },
    aegis_golem: {
      id: 'aegis_golem', name: '剑盾魔偶', icon: '🛡️', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 24, castAnchor: 'self', imitable: true,
      desc: '召唤 1 名近战构装卫士巡航拦截敌人（持续 16s），横扫造成 130% 范围伤害并击退。',
      params: { summonType: 'guard', count: 1, duration: 16, baseCd: 1.35, dmgMult: 1.3 },
    },
    construct_volley: {
      id: 'construct_volley', name: '灵能齐射', icon: '🎯', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 18, castAnchor: 'self', imitable: true,
      desc: '所有召唤物立即额外开火一次，场上每有 1 个召唤物本次齐射伤害 +22%！',
      params: { perSummonBonus: 0.22, fallbackDmgMult: 1.1 },
    },
    overclock_link: {
      id: 'overclock_link', name: '构装超频', icon: '⚙️', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 16, castAnchor: 'self', imitable: false,
      desc: '所有召唤物持续时间 +4s，并在 5 秒内获得 +65% 攻击速度；若无召唤物则召 1 台浮游炮。',
      params: { extendDur: 4.0, hasteBuff: 0.65, buffDur: 5.0 },
    },
    star_hive: {
      id: 'star_hive', name: '星界蜂巢', icon: '🐝', school: 'summon', tier: 3, kind: 'charge',
      energyCost: 30, rechargeSeconds: 6.5, castAnchor: 'self', imitable: true,
      desc: '[充能 6.5s] 放出 3 只追踪自爆星蜂，撞击敌人引发 165% 技强范围爆炸！',
      params: { summonType: 'drone', count: 3, duration: 7, dmgMult: 1.65, radius: 74 },
    },
    legion_horn: {
      id: 'legion_horn', name: '军团号角', icon: '📯', school: 'summon', tier: 3, kind: 'charge',
      energyCost: 34, rechargeSeconds: 8.0, castAnchor: 'self', imitable: false,
      desc: '[充能 8s] 场上每有 1 个召唤物降下 1 道 185% 星界天罚（最少 2 道），本波召唤物伤害 +25%。',
      params: { minBeams: 2, dmgMult: 1.85, waveSummonBuff: 0.25 },
    },
  };

  const DRAFTABLE_SKILL_IDS = Object.values(SKILLS)
    .filter((s) => s.kind !== 'derived')
    .map((s) => s.id);

  // 背包物品定义（武器 / 技能槽模块 / 饰品 / 副晶石）
  const ITEMS = {
    wpn_pierce_bow: {
      id: 'wpn_pierce_bow', name: '星辉穿云弓', category: 'weapon', weaponType: 'ranged',
      price: 28, color: '#60a5fa', icon: '🏹',
      shape: [[0, 0], [0, 1]], stars: [],
      weapon: { baseCd: 1.35, baseDmg: 14, range: 365, speed: 530, pierce: 2, bounce: 0, multishot: 1, knockback: 18 },
      mods: [],
      desc: '远程穿透弓：每箭穿透 2 个敌人，每次命中全槽充能，是稳定的远距蓄电池。',
    },
    wpn_bounce_wand: {
      id: 'wpn_bounce_wand', name: '棱镜弹射杖', category: 'weapon', weaponType: 'ranged',
      price: 34, color: '#a78bfa', icon: '🪄',
      shape: [[0, 0], [0, 1]], stars: [],
      weapon: { baseCd: 1.25, baseDmg: 12, range: 325, speed: 470, pierce: 0, bounce: 3, multishot: 1, knockback: 10 },
      mods: [{ stat: 'skillPower', op: 'incPct', value: 0.10, text: '+10% 技能强度' }],
      desc: '远程弹射杖：法球在敌群间弹射 3 次，单发最高触发 4 次全槽攻击充能。',
    },
    wpn_cleave_blade: {
      id: 'wpn_cleave_blade', name: '裂空巨剑', category: 'weapon', weaponType: 'melee',
      price: 36, color: '#f87171', icon: '⚔️',
      shape: [[0, 0], [0, 1], [0, 2]], stars: [],
      weapon: { baseCd: 1.80, baseDmg: 26, range: 128, arcDeg: 140, knockback: 98, multiStrike: 1 },
      mods: [{ stat: 'moveSpeed', op: 'incPct', value: -0.06, text: '-6% 移动速度' }],
      desc: '近战宽幅大剑：一刀横扫扇形怪群强力击退，扫中多少怪就给全槽灌多少次充能！',
    },
    wpn_twin_daggers: {
      id: 'wpn_twin_daggers', name: '双星短刃', category: 'weapon', weaponType: 'melee',
      price: 30, color: '#fbbf24', icon: '🗡️',
      shape: [[0, 0]], stars: [],
      weapon: { baseCd: 0.68, baseDmg: 9, range: 90, arcDeg: 90, knockback: 26, multiStrike: 1 },
      mods: [{ stat: 'attackPower', op: 'incPct', value: -0.08, text: '-8% 武器伤害' }],
      desc: '超高速近战点火器：仅占 1×1，极短攻击间隔疯狂消耗就绪槽位倾泻技能！',
    },
    wpn_scatter_xbow: {
      id: 'wpn_scatter_xbow', name: '散射星弩', category: 'weapon', weaponType: 'ranged',
      price: 44, color: '#34d399', icon: '🎯',
      shape: [[0, 0], [1, 0], [0, 1], [1, 1]], stars: [],
      weapon: { baseCd: 1.60, baseDmg: 13, range: 320, speed: 510, pierce: 1, bounce: 0, multishot: 3, knockback: 22 },
      mods: [{ stat: 'moveSpeed', op: 'incPct', value: -0.10, text: '-10% 移动速度' }],
      desc: '2×2 重型齐射弩：一次齐射 3 支穿透弩箭，产电爆炸但略微拖慢移速。',
    },

    slot_swift: {
      id: 'slot_swift', name: '疾风导能槽', category: 'slotModule',
      price: 38, color: '#38bdf8', icon: '💠',
      shape: [[0, 0], [0, 1]], stars: [],
      slotConfig: {
        label: '疾风槽',
        color: '#38bdf8',
        enchantMods: [
          { stat: 'slotEnergyCostPct', op: 'flat', value: -0.35, text: '该槽技能能耗 -35%' },
          { stat: 'slotDmgPct', op: 'flat', value: -0.30, text: '该槽技能伤害 -30%' },
        ],
      },
      mods: [{ stat: 'slotEnergyCostPctGlobal', op: 'flat', value: 0.08, text: '全局技能能耗 +8%' }],
      desc: '+1 独立附魔槽：能耗 -35% 但伤害 -30%，极适合高频触发辅助/叠毒/召唤！',
    },
    slot_cannon: {
      id: 'slot_cannon', name: '过载重炮槽', category: 'slotModule',
      price: 42, color: '#fb7185', icon: '🔥',
      shape: [[0, 0], [1, 0]], stars: [],
      slotConfig: {
        label: '重炮槽',
        color: '#fb7185',
        enchantMods: [
          { stat: 'slotDmgPct', op: 'flat', value: 0.65, text: '该槽技能伤害 +65%' },
          { stat: 'disableAutoCharge', op: 'flag', value: 1, text: '该槽无法享受自动充能' },
        ],
      },
      mods: [{ stat: 'slotEnergyCostPctGlobal', op: 'flat', value: 0.08, text: '全局技能能耗 +8%' }],
      desc: '+1 独立附魔槽：伤害 +65%，但禁用自动充能，必须靠武器攻击充能硬灌爆发！',
    },
    slot_battery: {
      id: 'slot_battery', name: '连锁蓄能槽', category: 'slotModule',
      price: 40, color: '#c084fc', icon: '⚡',
      shape: [[0, 0], [0, 1]], stars: [],
      slotConfig: {
        label: '蓄能槽',
        color: '#c084fc',
        enchantMods: [
          { stat: 'slotOnCastChargeOthers', op: 'flat', value: 6, text: '释放时为其他槽 +6 充能' },
          { stat: 'slotEnergyCostPct', op: 'flat', value: 0.25, text: '该槽技能能耗 +25%' },
        ],
      },
      mods: [{ stat: 'slotEnergyCostPctGlobal', op: 'flat', value: 0.08, text: '全局技能能耗 +8%' }],
      desc: '+1 独立附魔槽：释放后给其余全槽泵入 +6 能量，代价是自身能耗 +25%。',
    },
    slot_blood: {
      id: 'slot_blood', name: '血契回响槽', category: 'slotModule',
      price: 46, color: '#f97316', icon: '🩸',
      shape: [[0, 0], [1, 0]], stars: [],
      slotConfig: {
        label: '血契槽',
        color: '#f97316',
        enchantMods: [
          { stat: 'slotMulticastPct', op: 'flat', value: 0.50, text: '该槽 50% 概率套娃二连发' },
          { stat: 'slotSelfHpCostPct', op: 'flat', value: 0.03, text: '每次释放扣 3% 当前血量(非致死)' },
        ],
      },
      mods: [{ stat: 'slotEnergyCostPctGlobal', op: 'flat', value: 0.10, text: '全局技能能耗 +10%' }],
      desc: '+1 独立附魔槽：50% 概率触发套娃二连发，代价为释放时扣除 3% 当前生命（保底 1 HP）。',
    },

    acc_clockwork: {
      id: 'acc_clockwork', name: '精密发条', category: 'accessory',
      price: 26, color: '#fbbf24', icon: '⚙️',
      shape: [[0, 0]], stars: [[0, -1], [0, 1], [-1, 0], [1, 0]],
      starMods: [{ stat: 'cdFlatReduce', op: 'flat', value: 0.28, text: '★邻格冷却固定 -0.28s' }],
      mods: [{ stat: 'cdFlatReduce', op: 'flat', value: 0.05, text: '全局冷却固定 -0.05s' }],
      desc: '四周 ★ 星标大幅降低邻格武器/周期饰品的固定触发时间（先减固定再算加速）！',
    },
    acc_hourglass: {
      id: 'acc_hourglass', name: '时之沙漏', category: 'accessory',
      price: 30, color: '#67e8f9', icon: '⏳',
      shape: [[0, 0], [0, 1]], stars: [[-1, 0], [1, 0], [-1, 1], [1, 1]],
      starMods: [{ stat: 'cdHastePct', op: 'flat', value: 0.45, text: '★左右邻格冷却速度 +45%' }],
      mods: [
        { stat: 'cdHastePct', op: 'flat', value: 0.15, text: '全局冷却速度 +15%' },
        { stat: 'attackPower', op: 'incPct', value: -0.10, text: '武器伤害 -10%' },
      ],
      desc: '强力百分比冷却加速器，作用于左右 ★ 武器以及全局充能技能与召唤物。',
    },
    acc_pulse_core: {
      id: 'acc_pulse_core', name: '脉冲充能核', category: 'accessory',
      price: 28, color: '#818cf8', icon: '🔋',
      shape: [[0, 0]], stars: [],
      periodic: { baseCd: 1.5, type: 'autoChargePulse', amount: 4 },
      mods: [
        { stat: 'autoCharge', op: 'flat', value: 2.0, text: '每秒自动充能 +2' },
        { stat: 'attackCharge', op: 'flat', value: -1, text: '攻击充能 -1' },
      ],
      desc: '每 1.5s（吃冷却加速）向全槽脉冲 +4 能量，走自动充能流的发动机。',
    },
    acc_charge_lens: {
      id: 'acc_charge_lens', name: '过载聚能镜', category: 'accessory',
      price: 30, color: '#f472b6', icon: '🔍',
      shape: [[0, 0]], stars: [[0, -1], [0, 1]],
      starMods: [{ stat: 'slotDmgPct', op: 'flat', value: 0.25, text: '★上下槽位技能伤害 +25%' }],
      mods: [
        { stat: 'attackCharge', op: 'flat', value: 2, text: '攻击充能 +2' },
        { stat: 'autoChargePct', op: 'incPct', value: -0.35, text: '自动充能 -35%' },
      ],
      desc: '极致平 A 产电配件：+2 攻击充能，牺牲 35% 自动充能，同时强化上下星标槽位。',
    },
    acc_prism_focus: {
      id: 'acc_prism_focus', name: '穿刺符文棱', category: 'accessory',
      price: 32, color: '#34d399', icon: '💎',
      shape: [[0, 0]], stars: [[1, 0], [-1, 0]],
      starMods: [
        { stat: 'pierce', op: 'flat', value: 2, text: '★左右武器穿透 +2' },
        { stat: 'bounce', op: 'flat', value: 1, text: '★左右武器弹射 +1' },
      ],
      mods: [{ stat: 'attackPower', op: 'incPct', value: -0.18, text: '武器基础伤害 -18%' }],
      desc: '放弃武器直伤，把左右 ★ 远程武器改造成恐怖的多段命中产电机器！',
    },
    acc_arcane_amp: {
      id: 'acc_arcane_amp', name: '星界增幅晶', category: 'accessory',
      price: 30, color: '#c084fc', icon: '🔮',
      shape: [[0, 0]], stars: [[0, -1], [0, 1], [-1, 0], [1, 0]],
      starMods: [
        { stat: 'slotDmgPct', op: 'flat', value: 0.35, text: '★邻格槽位伤害 +35%' },
        { stat: 'slotMulticastPct', op: 'flat', value: 0.15, text: '★邻格槽位 +15% 套娃概率' },
      ],
      mods: [
        { stat: 'skillPower', op: 'incPct', value: 0.20, text: '全局技能强度 +20%' },
        { stat: 'slotEnergyCostPctGlobal', op: 'flat', value: 0.12, text: '全局技能能耗 +12%' },
      ],
      desc: '围绕技能槽模块摆放的核心增伤饰品，同时提供局部套娃概率。',
    },
    acc_blood_chalice: {
      id: 'acc_blood_chalice', name: '吸血秘仪杯', category: 'accessory',
      price: 26, color: '#fb7185', icon: '🏆',
      shape: [[0, 0]], stars: [],
      mods: [
        { stat: 'lifeOnKill', op: 'flat', value: 2, text: '击杀回复 2 HP' },
        { stat: 'maxHp', op: 'flat', value: 25, text: '最大生命 +25' },
        { stat: 'moveSpeed', op: 'incPct', value: -0.08, text: '移动速度 -8%' },
      ],
      desc: '血契回响槽与近战流的绝配续航遗物。',
    },
    acc_greed_scale: {
      id: 'acc_greed_scale', name: '贪婪天平', category: 'accessory',
      price: 28, color: '#facc15', icon: '⚖️',
      shape: [[0, 0], [1, 0]], stars: [],
      mods: [
        { stat: 'skipGoldPct', op: 'flat', value: 0.50, text: '跳过选卡金钱 +50%' },
        { stat: 'goldGainPct', op: 'flat', value: 0.25, text: '击杀金币 +25%' },
        { stat: 'shopRerollCostPct', op: 'flat', value: 0.30, text: '商店刷新费 +30%' },
      ],
      desc: '精简牌库流经济核心：鼓励跳过冗余技能换钱，代价是刷新商店更贵。',
    },

    gem_time: {
      id: 'gem_time', name: '时间晶石', category: 'subGem', gemType: 'time',
      price: 16, color: '#38bdf8', icon: '🔹', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'cdHastePct', op: 'flat', value: 0.10, text: '冷却速度 +10%' }],
      desc: '1×1 填缝副晶石：加速所有冷却，可参与激活多组全局晶石羁绊。',
    },
    gem_void: {
      id: 'gem_void', name: '湮灭晶石', category: 'subGem', gemType: 'void',
      price: 16, color: '#a78bfa', icon: '🟣', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'skillPower', op: 'incPct', value: 0.14, text: '技能强度 +14%' }],
      desc: '1×1 填缝副晶石：提升技能强度，可参与激活全局晶石羁绊。',
    },
    gem_vital: {
      id: 'gem_vital', name: '活力晶石', category: 'subGem', gemType: 'vital',
      price: 16, color: '#4ade80', icon: '🟢', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'maxHp', op: 'flat', value: 24, text: '最大生命 +24' }],
      desc: '1×1 填缝副晶石：提升生存与召唤韧性，可参与激活全局晶石羁绊。',
    },
    gem_greed: {
      id: 'gem_greed', name: '贪婪晶石', category: 'subGem', gemType: 'greed',
      price: 16, color: '#facc15', icon: '🟡', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'goldGainPct', op: 'flat', value: 0.15, text: '金币收益 +15%' }],
      desc: '1×1 填缝副晶石：提升经济滚雪球，可参与激活全局晶石羁绊。',
    },
    gem_soul: {
      id: 'gem_soul', name: '灵魂晶石', category: 'subGem', gemType: 'soul',
      price: 16, color: '#f472b6', icon: '🔴', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'killSkillPower', op: 'flat', value: 0.35, text: '每击杀 +0.35 技能强度' }],
      desc: '1×1 填缝副晶石：幸存者怪潮击杀成长核心，越打越强。',
    },
    gem_reality: {
      id: 'gem_reality', name: '现实晶石', category: 'subGem', gemType: 'reality',
      price: 16, color: '#f97316', icon: '🟠', shape: [[0, 0]], stars: [],
      mods: [{ stat: 'penetrationPct', op: 'flat', value: 0.08, text: '全能增伤穿透 +8%' }],
      desc: '1×1 填缝副晶石：独立穿透乘区，与其他晶石组合触发高阶质变。',
    },
  };

  const SYNERGIES = [
    { id: 'syn_chrono_nova', name: '时序坍缩', req: { time: 1, void: 1 }, desc: '每释放 4 次技能，引爆 160% 技强星轨震荡。' },
    { id: 'syn_endless_flow', name: '生生不息', req: { time: 1, vital: 1 }, desc: '每秒自动充能 +2.5，每次释放技能回复 1 HP。' },
    { id: 'syn_world_annihilate', name: '世界湮灭', req: { reality: 1, void: 1 }, desc: '每 1% 全能穿透额外提供 +3% 技能强度。' },
    { id: 'syn_soul_reaper', name: '噬魂贪狼', req: { soul: 1, greed: 1 }, desc: '攻击充能 +1，击杀额外掉落 +1 金币。' },
    { id: 'syn_time_twister', name: '时间扭曲者', req: { time: 2, void: 2 }, desc: '冷却速度 +25%，全局获得 +20% 套娃回响概率！' },
    { id: 'syn_legion_vigor', name: '永生军团', req: { vital: 2, soul: 2 }, desc: '最大生命 +60，召唤物伤害与持续时间 +40%。' },
  ];

  const WAVES = [
    { wave: 1, duration: 28, spawnRate: 0.68, maxEnemies: 48, hpMult: 1.0, dmgMult: 1.0, speedMult: 1.0, types: ['slime'], title: '星界初醒' },
    { wave: 2, duration: 30, spawnRate: 0.56, maxEnemies: 56, hpMult: 1.35, dmgMult: 1.1, speedMult: 1.05, types: ['slime', 'runner'], title: '疾影裂隙' },
    { wave: 3, duration: 34, spawnRate: 0.48, maxEnemies: 68, hpMult: 1.8, dmgMult: 1.2, speedMult: 1.08, types: ['slime', 'runner', 'brute'], title: '重甲逼近' },
    { wave: 4, duration: 36, spawnRate: 0.42, maxEnemies: 84, hpMult: 2.3, dmgMult: 1.35, speedMult: 1.12, types: ['slime', 'runner', 'brute'], title: '星潮涌动' },
    { wave: 5, duration: 40, spawnRate: 0.41, maxEnemies: 90, hpMult: 3.0, dmgMult: 1.5, speedMult: 1.15, types: ['slime', 'runner', 'brute'], elite: true, title: '精英：虚空吞噬者' },
    { wave: 6, duration: 40, spawnRate: 0.36, maxEnemies: 104, hpMult: 3.8, dmgMult: 1.65, speedMult: 1.18, types: ['runner', 'brute', 'wisp'], title: '秘仪狂潮' },
    { wave: 7, duration: 42, spawnRate: 0.32, maxEnemies: 116, hpMult: 4.8, dmgMult: 1.8, speedMult: 1.22, types: ['slime', 'runner', 'brute', 'wisp'], title: '坍缩边界' },
    { wave: 8, duration: 44, spawnRate: 0.28, maxEnemies: 128, hpMult: 6.0, dmgMult: 1.95, speedMult: 1.24, types: ['runner', 'brute', 'wisp'], elite: true, title: '双生裂隙' },
    { wave: 9, duration: 44, spawnRate: 0.25, maxEnemies: 140, hpMult: 7.5, dmgMult: 2.15, speedMult: 1.28, types: ['runner', 'brute', 'wisp'], title: '终末前夕' },
    { wave: 10, duration: 52, spawnRate: 0.29, maxEnemies: 130, hpMult: 9.5, dmgMult: 2.35, speedMult: 1.28, types: ['runner', 'brute', 'wisp'], boss: true, title: 'BOSS：星穹裁决者' },
  ];

  const ENEMY_TYPES = {
    slime: { name: '星尘蚀灵', radius: 13, hp: 52, speed: 76, dmg: 10, gold: 2, color: '#94a3b8' },
    runner: { name: '虚空迅影', radius: 10, hp: 36, speed: 124, dmg: 9, gold: 2, color: '#f472b6' },
    brute: { name: '秘铜巨傀', radius: 19, hp: 130, speed: 52, dmg: 19, gold: 4, color: '#fb923c' },
    wisp: { name: '噬能星魂', radius: 12, hp: 75, speed: 96, dmg: 14, gold: 3, color: '#c084fc' },
    elite: { name: '虚空吞噬者', radius: 28, hp: 880, speed: 70, dmg: 26, gold: 25, color: '#f43f5e', isElite: true },
    boss: { name: '星穹裁决者', radius: 38, hp: 3400, speed: 76, dmg: 36, gold: 80, color: '#eab308', isBoss: true },
  };

  function rotateCoords(coords, rotation) {
    const steps = ((rotation / 90) % 4 + 4) % 4;
    let pts = coords.map(([x, y]) => [x, y]);
    for (let s = 0; s < steps; s++) {
      pts = pts.map(([x, y]) => [-y, x]);
    }
    return pts;
  }

  function getRotatedShapeAndStars(itemDef, rotation) {
    const rotShape = rotateCoords(itemDef.shape, rotation);
    const rotStars = rotateCoords(itemDef.stars || [], rotation);
    let minX = Infinity;
    let minY = Infinity;
    for (const [x, y] of rotShape) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
    }
    return {
      shape: rotShape.map(([x, y]) => [x - minX, y - minY]),
      stars: rotStars.map(([x, y]) => [x - minX, y - minY]),
    };
  }

  const GAME_DATA = {
    SCHOOLS,
    SLOT_PALETTE,
    HEROES,
    SKILLS,
    DRAFTABLE_SKILL_IDS,
    ITEMS,
    SYNERGIES,
    WAVES,
    ENEMY_TYPES,
    GRID_COLS: 6,
    GRID_ROWS: 5,
    MAX_SLOTS: 6,
    MAX_RECURSION_DEPTH: 5,
    HARD_CD_FLOOR: 0.15,
    getRotatedShapeAndStars,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GAME_DATA;
  } else {
    root.GAME_DATA = GAME_DATA;
  }
})(typeof window !== 'undefined' ? window : globalThis);

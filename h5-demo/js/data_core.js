// 《代号：星界秘匣》核心配置数据表 (对齐 04, 05, 07, 08, 09, 10, 12, 13, 14, 16 规范)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  // ==================== 1. 基础属性默认值与硬边界 (Doc 05 §2) ====================
  const BASE_CHARACTER_STATS = {
    // 2.1 生存与防御
    maxHp: 120,
    hpRegen: 0,
    lifeOnHit: 0,
    lifeOnKill: 0,
    lifeOnCast: 0,
    lifestealPct: 0,
    initShield: 0,
    shieldGainPct: 0,
    shieldCapMult: 2.0,
    armor: 0,
    magicResist: 0,
    blockFlat: 0,
    dodgePct: 0,
    damageReductionPct: 0,
    thornsFlat: 0,
    thornsArmorScale: 0,
    invulnDuration: 0.35,
    // 2.2 基础输出、穿透与暴击
    attackPower: 20,
    spellPower: 20,
    critRatePct: 0.05,
    critDmgPct: 0.5,
    overCritToDmgRatio: 0,
    physPenFlat: 0,
    physPenPct: 0,
    magicPenFlat: 0,
    magicPenPct: 0,
    allPenPct: 0,
    // 2.3 分层增伤 L1~L7
    allDmgPct: 0,
    physDmgPct: 0,
    magicDmgPct: 0,
    trueDmgPct: 0,
    fireDmgPct: 0,
    frostDmgPct: 0,
    lightningDmgPct: 0,
    venomDmgPct: 0,
    voidDmgPct: 0,
    astralDmgPct: 0,
    directDmgPct: 0,
    dotDmgPct: 0,
    bleedDmgPct: 0,
    burnDmgPct: 0,
    poisonDmgPct: 0,
    reflectDmgPct: 0,
    weaponDmgPct: 0,
    skillDmgPct: 0,
    summonDmgPct: 0,
    meleeDmgPct: 0,
    projDmgPct: 0,
    aoeDmgPct: 0,
    mobDmgPct: 0,
    eliteBossDmgPct: 0,
    vsShieldedDmgPct: 0,
    vsDebuffedDmgPct: 0,
    executeDmgPct: 0,
    // 2.4 双维冷却、武器空间与机动
    cdFlatReduce: 0,
    cdHastePct: 0,
    weaponHastePct: 0,
    skillRechargeHastePct: 0,
    attackRangePct: 0,
    areaSizePct: 0,
    projCountBonus: 0,
    pierceBonus: 0,
    bounceBonus: 0,
    projSpeedPct: 0,
    knockbackForcePct: 0,
    moveSpeed: 210,
    pickupRadius: 75,
    // 2.5 同步充能与队列
    attackCharge: 3.0,
    autoCharge: 1.2,
    autoChargePct: 0,
    triggerBudgetBonus: 0,
    slotEnergyCostPct: 0,
    multicastChancePct: 0,
    statusDurationPct: 0,
    statusPotencyPct: 0,
    // 2.6 召唤与构装体
    maxSummonCapBonus: 0,
    summonDurationPct: 0,
    summonInheritMultPct: 0,
    summonToughnessPct: 0,
    // 2.7 经济、书架与删牌
    goldGainPct: 0,
    interestRatePct: 0,
    interestCap: 25,
    skipDraftGoldFlat: 15,
    skipDraftGoldPct: 0,
    luck: 0,
    shopRerollCostPct: 0,
    freeRerollsPerWave: 0,
    shopItemPricePct: 0,
    shopSellRatio: 0.6,
    merchantSaleCellChancePct: 0,
    skillBookPricePct: 0,
    skillBookDoubleRollPct: 0,
    removalPriceFlatReduce: 0,
    removalPriceTotalPct: 0,
    removalInflationAdd: 0,
    removalInflationMultPct: 0,
    removalSpawnWeightPct: 0,
    removalExactShareBonus: 0,
    removalCandidateBonus: 0,
    removalFreeKeepChancePct: 0,
    specialSpawnRateBonus: 0,
    chestThreeChoice: 0,
    loneDeckMoreDmgPct: 0,
  };

  // ==================== 2. 难度梯队配置 (Doc 10 §6.4 & Doc 16 §4.3) ====================
  const DIFFICULTIES = [
    { d: 1, name: '星尘初探', hpMult: 1.0, atkMult: 1.0, bookQuotas: [1, 1, 1, 1, 1], interwaveHealPct: 0.25, dustMult: 1.0 },
    { d: 2, name: '裂隙涌动', hpMult: 1.1, atkMult: 1.05, bookQuotas: [1, 1, 1, 1, 1], interwaveHealPct: 0.25, dustMult: 1.2 },
    { d: 3, name: '秘仪过载', hpMult: 1.2, atkMult: 1.1, bookQuotas: [2, 1, 1, 1, 1], interwaveHealPct: 0.25, dustMult: 1.4 },
    { d: 4, name: '深渊凝视', hpMult: 1.35, atkMult: 1.18, bookQuotas: [2, 2, 1, 1, 1], interwaveHealPct: 0.2, dustMult: 1.6 },
    { d: 5, name: '星界灾变', hpMult: 1.55, atkMult: 1.28, bookQuotas: [2, 2, 2, 1, 1], interwaveHealPct: 0.15, dustMult: 1.8 },
  ];

  // ==================== 3. 15关波次试算表 (Doc 10 §5.2 & Doc 14 §1.2) ====================
  const WAVES = [
    { wave: 1, cap: 12, killTarget: 30, hpMult: 1.0, atkMult: 1.0, boss: null, unlockAffixes: ['affix_stout', 'affix_light_armor', 'affix_fleet'] },
    { wave: 2, cap: 14, killTarget: 36, hpMult: 1.2, atkMult: 1.02, boss: null, unlockAffixes: ['affix_might'] },
    { wave: 3, cap: 16, killTarget: 42, hpMult: 1.4, atkMult: 1.05, boss: null, unlockAffixes: ['affix_armored'] },
    { wave: 4, cap: 18, killTarget: 48, hpMult: 1.7, atkMult: 1.08, boss: null, unlockAffixes: ['affix_dash'] },
    { wave: 5, cap: 20, killTarget: 55, hpMult: 2.0, atkMult: 1.1, boss: null, unlockAffixes: ['affix_colossus', 'affix_quake'] },
    { wave: 6, cap: 22, killTarget: 62, hpMult: 2.4, atkMult: 1.12, boss: null, unlockAffixes: ['affix_phase_shield'] },
    { wave: 7, cap: 24, killTarget: 70, hpMult: 2.9, atkMult: 1.15, boss: null, unlockAffixes: ['affix_starfall'] },
    { wave: 8, cap: 26, killTarget: 78, hpMult: 3.5, atkMult: 1.18, boss: null, unlockAffixes: ['affix_arcane_veil', 'affix_splitter'] },
    { wave: 9, cap: 28, killTarget: 86, hpMult: 4.2, atkMult: 1.2, boss: null, unlockAffixes: ['affix_haste'] },
    { wave: 10, cap: 28, killTarget: 95, hpMult: 5.0, atkMult: 1.22, boss: 'melee', bossName: '裂隙铁卫统领', unlockAffixes: ['affix_star_cut'] },
    { wave: 11, cap: 30, killTarget: 105, hpMult: 6.0, atkMult: 1.25, boss: null, unlockAffixes: ['affix_dampener'] },
    { wave: 12, cap: 32, killTarget: 115, hpMult: 7.2, atkMult: 1.28, boss: null, unlockAffixes: ['affix_thorns'] },
    { wave: 13, cap: 34, killTarget: 125, hpMult: 8.6, atkMult: 1.3, boss: null, unlockAffixes: [] },
    { wave: 14, cap: 36, killTarget: 135, hpMult: 10.3, atkMult: 1.32, boss: null, unlockAffixes: [] },
    { wave: 15, cap: 36, killTarget: 145, hpMult: 12.3, atkMult: 1.35, boss: 'ranged', bossName: '星界终焉仲裁官', unlockAffixes: [] },
  ];

  // 秘境事件关卡映射 (Doc 14 §1.2)
  const EVENT_WAVES = {
    10: { 3: 'altar', 7: 'random' },
    15: { 3: 'altar', 6: 'scroll_or_gem', 10: 'random', 13: 'random' },
  };

  // ==================== 4. 怪物 16 种示例词条 (Doc 05 §4.4 & Doc 10) ====================
  const MONSTER_AFFIXES = {
    affix_stout: { id: 'affix_stout', name: '健壮', type: 'stat', desc: '最大生命 +15%×K' },
    affix_light_armor: { id: 'affix_light_armor', name: '轻甲', type: 'stat', desc: '护甲 +50%×A₀×K' },
    affix_fleet: { id: 'affix_fleet', name: '轻足', type: 'stat', desc: '移速 +10%×K' },
    affix_might: { id: 'affix_might', name: '强攻', type: 'stat', desc: '攻击 +50%×K' },
    affix_armored: { id: 'affix_armored', name: '重甲铁壁', type: 'stat', desc: '护甲 +200%×A₀×K，生命 +25%×K，击退抗性提升' },
    affix_arcane_veil: { id: 'affix_arcane_veil', name: '秘法帷幕', type: 'stat', desc: '魔抗 +200%×A₀×K，生命 +25%×K' },
    affix_phase_shield: { id: 'affix_phase_shield', name: '相位护盾', type: 'passive', desc: '获得 200%×H×K 护盾，脱战 3.5s 回盾' },
    affix_haste: { id: 'affix_haste', name: '疾风狂猎', type: 'stat', desc: '移速 +35%×K，普攻冷却加速' },
    affix_colossus: { id: 'affix_colossus', name: '巨像霸体', type: 'stat', desc: '生命 +80%×K，体型 +30%×K，韧性与击退抗性大幅提高' },
    affix_dash: { id: 'affix_dash', name: '冲锋', type: 'skill', range: 260, windup: 0.7, cd: 5.0, desc: '蓄力 0.7s 沿预告宽带冲刺' },
    affix_starfall: { id: 'affix_starfall', name: '落星', type: 'skill', range: 300, windup: 0.8, cd: 4.0, desc: '蓄力 0.8s 在角色脚下坠落星辉法伤' },
    affix_quake: { id: 'affix_quake', name: '震地', type: 'skill', range: 110, windup: 1.0, cd: 6.0, desc: '蓄力 1.0s 对周围 110px 造成重击' },
    affix_star_cut: { id: 'affix_star_cut', name: '星轨切割', type: 'skill', range: 360, windup: 0.6, cd: 3.0, desc: '蓄力 0.6s 释放 360×36px 直线切割' },
    affix_splitter: { id: 'affix_splitter', name: '裂殖母体', type: 'passive', desc: '死亡时分裂至多 2 只零权重子体' },
    affix_thorns: { id: 'affix_thorns', name: '荆棘反甲', type: 'passive', eliteBossOnly: true, desc: '近距受直伤时反弹法伤 (0.4s CD)' },
    affix_dampener: { id: 'affix_dampener', name: '静滞力场', type: 'passive', desc: '4×R 范围内压制角色自动充能' },
  };

  // ==================== 5. 6 名代行者与双魂印天赋 (Doc 09 & Doc 16 §4.2) ====================
  // 背包上限统一 8×6 (cols=8, rows=6)
  function maskFromRect(x0, y0, w, h, cols = 8, rows = 6) {
    const m = Array.from({ length: rows }, () => Array(cols).fill(0));
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        if (y >= 0 && y < rows && x >= 0 && x < cols) m[y][x] = 1;
      }
    }
    return m;
  }

  function crossMask() {
    // 居中十字堡垒 16 格 (8×6 网格中)
    const m = Array.from({ length: 6 }, () => Array(8).fill(0));
    const coords = [
      [3, 0], [4, 0],
      [2, 1], [3, 1], [4, 1], [5, 1],
      [2, 2], [3, 2], [4, 2], [5, 2],
      [2, 3], [3, 3], [4, 3], [5, 3],
      [3, 4], [4, 4],
    ];
    coords.forEach(([x, y]) => (m[y][x] = 1));
    return m;
  }

  const HEROES = [
    {
      id: 'hero_astra',
      name: '星轨编织者 · 艾拉',
      shortName: '艾拉',
      icon: '✦',
      color: '#a78bfa',
      role: '远程 / 冷却与自动充能',
      freeUnlock: true,
      dustCost: 0,
      unlockDesc: '初始默认开放',
      gridMask: maskFromRect(2, 1, 4, 4), // 4×4 = 16格
      starterItems: [
        { defId: 'wpn_pierce_bow', x: 2, y: 1, rot: 0 },
        { defId: 'acc_clockwork', x: 3, y: 2, rot: 0 },
        { defId: 'slot_swift', x: 4, y: 1, rot: 0 },
        { defId: 'gem_time', x: 3, y: 1, rot: 0 },
      ],
      talent: {
        name: '星轨校准',
        posText: '全局冷却加速 +15%，每秒自动充能 +0.6',
        negText: '最大生命 -15',
        modifiers: [
          { stat: 'cdHastePct', op: 'flat', value: 0.15 },
          { stat: 'autoCharge', op: 'flat', value: 0.6 },
          { stat: 'maxHp', op: 'flat', value: -15 },
        ],
        conversions: [],
        cardReplaces: [],
      },
    },
    {
      id: 'hero_vick',
      name: '蚀毒炼金师 · 维克',
      shortName: '维克',
      icon: '☣',
      color: '#4ade80',
      role: '弹射 / 攻击充能与技伤',
      freeUnlock: true,
      dustCost: 0,
      unlockDesc: '初始默认开放',
      gridMask: maskFromRect(1, 1, 6, 3), // 6×3 = 18格
      starterItems: [
        { defId: 'wpn_bounce_wand', x: 2, y: 1, rot: 0 },
        { defId: 'acc_prism', x: 3, y: 1, rot: 0 },
        { defId: 'slot_battery', x: 4, y: 1, rot: 0 },
        { defId: 'gem_annihilate', x: 3, y: 2, rot: 0 },
      ],
      talent: {
        name: '秘仪萃取',
        posText: '每次命中攻击充能 +1，技能伤害 +18%',
        negText: '武器伤害 -15%',
        modifiers: [
          { stat: 'attackCharge', op: 'flat', value: 1 },
          { stat: 'skillDmgPct', op: 'flat', value: 0.18 },
          { stat: 'weaponDmgPct', op: 'flat', value: -0.15 },
        ],
        conversions: [],
        cardReplaces: [],
      },
    },
    {
      id: 'hero_baal',
      name: '构装战匠 · 巴尔',
      shortName: '巴尔',
      icon: '❖',
      color: '#38bdf8',
      role: '近战 / 高血与构装召唤',
      freeUnlock: true,
      dustCost: 0,
      unlockDesc: '初始默认开放',
      gridMask: crossMask(), // 十字堡垒 16格
      starterItems: [
        { defId: 'wpn_cleave_blade', x: 2, y: 1, rot: 0 },
        { defId: 'slot_cannon', x: 3, y: 1, rot: 0 },
        { defId: 'acc_blood_chalice', x: 3, y: 2, rot: 0 },
        { defId: 'gem_vital', x: 4, y: 2, rot: 0 },
      ],
      talent: {
        name: '锻炉血脉',
        posText: '最大生命 +35，召唤物伤害 +25%',
        negText: '移动速度 -8%',
        modifiers: [
          { stat: 'maxHp', op: 'flat', value: 35 },
          { stat: 'summonDmgPct', op: 'flat', value: 0.25 },
          { stat: 'moveSpeed', op: 'incPct', value: -0.08 },
        ],
        conversions: [],
        cardReplaces: [],
      },
    },
    {
      id: 'hero_valen',
      name: '辉光圣骑 · 瓦伦',
      shortName: '瓦伦',
      icon: '🛡',
      color: '#fbbf24',
      role: '星盾铁王八 / 护甲转物强',
      freeUnlock: false,
      dustCost: 150,
      unlockDesc: '单局当前护盾曾达到 ≥ 120 点（或 150 星尘解锁）',
      gridMask: maskFromRect(2, 1, 4, 4),
      starterItems: [
        { defId: 'wpn_twin_dagger', x: 2, y: 1, rot: 0 },
        { defId: 'slot_stasis', x: 3, y: 1, rot: 0 },
        { defId: 'acc_blank_charm', x: 4, y: 2, rot: 0 },
        { defId: 'gem_steadfast', x: 2, y: 2, rot: 0 },
      ],
      talent: {
        name: '铁壁誓约',
        posText: '护甲 +15，每 5 点护甲 +2 物理强度；第 2 张普通防御改「星砂甲」',
        negText: '移动速度 -10%',
        modifiers: [
          { stat: 'armor', op: 'flat', value: 15 },
          { stat: 'moveSpeed', op: 'incPct', value: -0.1 },
        ],
        conversions: [
          { id: 'valen_armor_atk', phase: 2, source: 'armor', perSource: 5, target: 'attackPower', targetOp: 'flat', ratio: 2 },
        ],
        cardReplaces: [{ slotPos: 3, skillId: 'a03' }], // 第4张牌（0-indexed=3, 原第2张普通防御）
      },
    },
    {
      id: 'hero_lyn',
      name: '巡林猎主 · 琳',
      shortName: '琳',
      icon: '🐺',
      color: '#34d399',
      role: '灵契铺场 / 召唤增幅',
      freeUnlock: false,
      dustCost: 150,
      unlockDesc: '单局同时在场召唤物达 ≥ 8 个（或 150 星尘解锁）',
      gridMask: maskFromRect(1, 1, 6, 3),
      starterItems: [
        { defId: 'wpn_pierce_bow', x: 2, y: 1, rot: 0 },
        { defId: 'slot_swift', x: 3, y: 1, rot: 0 },
        { defId: 'acc_pulse_box', x: 4, y: 1, rot: 0 },
        { defId: 'gem_soul', x: 5, y: 1, rot: 0 },
      ],
      talent: {
        name: '荒野呼唤',
        posText: '召唤持续 +20%，第 5 张起始牌改「灰月双猎」',
        negText: '最大生命 -10，护甲 -8',
        modifiers: [
          { stat: 'summonDurationPct', op: 'flat', value: 0.2 },
          { stat: 'maxHp', op: 'flat', value: -10 },
          { stat: 'armor', op: 'flat', value: -8 },
        ],
        conversions: [],
        cardReplaces: [{ slotPos: 4, skillId: 'b01' }],
      },
    },
    {
      id: 'hero_cang',
      name: '玄铁剑圣 · 苍',
      shortName: '苍',
      icon: '⚔',
      color: '#f87171',
      role: '重击破防 / 锁加速转物伤',
      freeUnlock: false,
      dustCost: 200,
      unlockDesc: '使用近战武器通关 1 局（或 200 星尘解锁）',
      gridMask: crossMask(),
      starterItems: [
        { defId: 'wpn_cleave_blade', x: 2, y: 1, rot: 0 },
        { defId: 'slot_cannon', x: 3, y: 1, rot: 0 },
        { defId: 'acc_clockwork', x: 4, y: 2, rot: 0 },
        { defId: 'gem_reality', x: 3, y: 3, rot: 0 },
      ],
      talent: {
        name: '重剑无锋',
        posText: '每 +1% 全局冷却加速转化为 +2.5% 物理增伤，暴击伤害 +30%',
        negText: '全局冷却加速锁定为 0%',
        modifiers: [{ stat: 'critDmgPct', op: 'flat', value: 0.3 }],
        conversions: [
          {
            id: 'cang_lock_haste',
            phase: 2,
            source: 'cdHastePct',
            perSource: 0.01,
            target: 'physDmgPct',
            targetOp: 'flat',
            ratio: 0.025,
            lockSourceTo: 0,
          },
        ],
        cardReplaces: [],
      },
    },
  ];

  // ==================== 6. 槽位配色与秘境铭刻 (Doc 04 §5.1 & 14 §6.2) ====================
  const SLOT_PALETTE = [
    { badge: 'Ⅰ', color: '#ffd77e', bg: 'rgba(255,215,126,0.14)' },
    { badge: 'Ⅱ', color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
    { badge: 'Ⅲ', color: '#fb7185', bg: 'rgba(251,113,133,0.14)' },
    { badge: 'Ⅳ', color: '#c084fc', bg: 'rgba(192,132,252,0.14)' },
    { badge: 'Ⅴ', color: '#f97316', bg: 'rgba(249,115,22,0.14)' },
    { badge: 'Ⅵ', color: '#4ade80', bg: 'rgba(74,222,128,0.14)' },
  ];

  const REALM_INSCRIPTIONS = [
    {
      id: 'ins_swift',
      name: '疾风导能',
      pos: '该槽能耗 -35%',
      neg: '该槽技能伤害 -30%',
      slotMods: { slotEnergyCostPct: -0.35, slotDmgPct: -0.3 },
    },
    {
      id: 'ins_cannon',
      name: '过载重炮',
      pos: '该槽技能伤害 +65%',
      neg: '该槽禁用自动充能',
      slotMods: { slotDmgPct: 0.65, disableAutoCharge: true },
    },
    {
      id: 'ins_battery',
      name: '连锁蓄能',
      pos: '释放时为其余槽各 +4 能量',
      neg: '该槽能耗 +25%',
      slotMods: { onCastChargeOthers: 4, slotEnergyCostPct: 0.25 },
    },
    {
      id: 'ins_blood',
      name: '血契回响',
      pos: '释放时 +50% 多重施法概率',
      neg: '每次释放扣除 3% 当前生命（保底 1 HP）',
      slotMods: { multicastChancePct: 0.5, slotSelfHpCostPct: 0.03 },
    },
    {
      id: 'ins_stasis',
      name: '静滞星匣',
      pos: '充能型技能回队冷却 ×0.60',
      neg: '该槽禁用攻击充能',
      slotMods: { stasisRechargeMult: 0.6, disableAttackCharge: true },
    },
  ];

  // ==================== 7. 九种宝石与 23 组宝石羁绊 (Doc 12) ====================
  const GEM_LEVEL_THRESHOLDS = [1, 3, 9, 27, 81]; // Lv1..Lv5

  function getGemLevelInfo(totalExp) {
    const exp = Math.max(1, Math.floor(totalExp || 1));
    let level = 1;
    for (let i = 0; i < GEM_LEVEL_THRESHOLDS.length; i++) {
      if (exp >= GEM_LEVEL_THRESHOLDS[i]) level = i + 1;
    }
    const base = GEM_LEVEL_THRESHOLDS[level - 1];
    const isMax = level >= 5;
    const needed = isMax ? 0 : 2 * base;
    const curProgress = isMax ? 0 : exp - base;
    return { level, totalExp: exp, curProgress, needed, isMax };
  }

  const GEMS = {
    gem_reality: { id: 'gem_reality', gemKey: 'reality', name: '现实晶石', short: '现实', icon: '🔷', color: '#60a5fa', stat: 'allPenPct', op: 'flat', perLv: 0.03, fmt: (v) => `全能穿透 +${Math.round(v * 100)}%` },
    gem_vital: { id: 'gem_vital', gemKey: 'vital', name: '活力晶石', short: '活力', icon: '💚', color: '#4ade80', stat: 'maxHp', op: 'incPct', perLv: 0.06, fmt: (v) => `最大生命 +${Math.round(v * 100)}%` },
    gem_steadfast: { id: 'gem_steadfast', gemKey: 'steadfast', name: '无坚晶石', short: '无坚', icon: '🛡️', color: '#94a3b8', stat: 'armor', op: 'flat', perLv: 6, fmt: (v) => `护甲 +${v}` },
    gem_time: { id: 'gem_time', gemKey: 'time', name: '时间晶石', short: '时间', icon: '⏳', color: '#38bdf8', stat: 'cdHastePct', op: 'flat', perLv: 0.04, fmt: (v) => `冷却加速 +${Math.round(v * 100)}%` },
    gem_space: { id: 'gem_space', gemKey: 'space', name: '空间晶石', short: '空间', icon: '🌀', color: '#818cf8', stat: 'dodgePct', op: 'flat', perLv: 0.03, fmt: (v) => `闪避率 +${Math.round(v * 100)}%` },
    gem_energy: { id: 'gem_energy', gemKey: 'energy', name: '能量晶石', short: '能量', icon: '⚡', color: '#facc15', stat: 'autoCharge', op: 'flat', perLv: 0.3, fmt: (v) => `自动充能 +${v.toFixed(1)}/s` },
    gem_soul: { id: 'gem_soul', gemKey: 'soul', name: '灵魂晶石', short: '灵魂', icon: '🔮', color: '#c084fc', stat: 'attackPower', op: 'flat', perLv: 2, fmt: (v) => `物理强度 +${v}` },
    gem_greed: { id: 'gem_greed', gemKey: 'greed', name: '贪婪晶石', short: '贪婪', icon: '🪙', color: '#f59e0b', stat: 'goldGainPct', op: 'flat', perLv: 0.06, fmt: (v) => `金币加成 +${Math.round(v * 100)}%` },
    gem_annihilate: { id: 'gem_annihilate', gemKey: 'annihilate', name: '湮灭晶石', short: '湮灭', icon: '🔥', color: '#fb7185', stat: 'magicDmgPct', op: 'flat', perLv: 0.05, fmt: (v) => `法术伤害 +${Math.round(v * 100)}%` },
  };

  // 全部 23 组宝石羁绊 (Doc 12 §4)
  const GEM_BONDS = [
    { id: 'G01', name: '时间淘金者', m2: true, req: { space: 1, greed: 1 }, desc: '掉金加成 +12%；本局首次激活另得 15 金' },
    { id: 'G02', name: '坚定步伐', m2: true, req: { vital: 1, steadfast: 1 }, desc: '最大生命 +20，护甲 +6' },
    { id: 'G03', name: '欲望渴求', m2: true, req: { soul: 1, energy: 1 }, desc: '击杀权重每满 50，所有充能中技能栏 +6 能量' },
    { id: 'G04', name: '灵魂爬食者', m2: false, req: { soul: 1, reality: 1 }, desc: '击杀权重每满 25，本局物理强度 +1（上限 +10）' },
    { id: 'G05', name: '万象归甲', m2: false, req: { steadfast: 1, annihilate: 1 }, desc: '额外护甲 = 三槽所有宝石等级之和 × 2' },
    { id: 'G06', name: '贪心小鬼', m2: false, req: { greed: 1, energy: 1 }, desc: '每持有 50 金，掉金加成 +5%（上限 +20%）' },
    { id: 'G07', name: '真实倾泻', m2: true, req: { reality: 1, energy: 1 }, desc: '全能穿透 +12%' },
    { id: 'G08', name: '生生不息', m2: true, req: { vital: 3, time: 2 }, desc: '每 10s 按持有技能张数回复生命（每张 +1，单次上限 12）' },
    { id: 'G09', name: '羊灵声息', m2: false, req: { space: 3, vital: 2 }, desc: '全局伤害减免 +12%' },
    { id: 'G10', name: '贪婪时间', m2: false, req: { greed: 3, time: 2 }, desc: '每第 6 次点火得 1~3 金（每波上限 5 次）' },
    { id: 'G11', name: '活力充沛', m2: false, req: { vital: 3, energy: 2 }, desc: '每 20 点最大生命，武器伤害 +2%（上限 +20%）' },
    { id: 'G12', name: '真实魂魄', m2: false, req: { soul: 3, reality: 2 }, desc: '本局首次激活时开启 1 个指定蓝卡临时栏（可用 3 次）' },
    { id: 'G13', name: '世界湮灭', m2: true, req: { reality: 3, annihilate: 2 }, desc: '槽内现实晶石每级提供法术伤害 +6%（上限 +30%）' },
    { id: 'G14', name: '攻守自如', m2: false, req: { steadfast: 5, energy: 3 }, desc: '每 5 点护甲提供物理强度 +2（上限 +20）' },
    { id: 'G15', name: '时间扭曲者', m2: false, req: { time: 5, space: 3 }, desc: '每 8s 随机将 1 个充能中技能栏直接补满' },
    { id: 'G16', name: '虚无创造官', m2: false, req: { space: 5, annihilate: 3 }, desc: '虚空伤害 +30%' },
    { id: 'G17', name: '窃贼大师', m2: false, req: { greed: 5, vital: 3 }, desc: '每 2 次激活波末结算产出 1 颗随机 1 级宝石至战利品列表' },
    { id: 'G18', name: '永世长存', m2: false, req: { steadfast: 5, time: 3 }, desc: '受击时 20% 概率为全槽 +5 能量（2s CD）' },
    { id: 'G19', name: '无上仲裁官', m2: false, req: { annihilate: 5, energy: 3 }, desc: '武器命中 8%×proc 爆发 96px 180%A 物理范围伤' },
    { id: 'G20', name: '永生', m2: false, req: { vital: 6, soul: 4 }, desc: '每 10s 本局物理强度 +1（上限 +20）' },
    { id: 'G21', name: '饕餮魔王', m2: false, req: { greed: 6, steadfast: 4 }, desc: '每波开战召唤饕餮构装体 30s（每 1.5s 造成 160%A）' },
    { id: 'G22', name: '冥王', m2: false, req: { soul: 6, energy: 4 }, desc: '击杀权重每满 50，物法强度 +50% 持续 8s' },
    { id: 'G23', name: '异度之旅', m2: false, req: { energy: 4, space: 3, annihilate: 3 }, desc: '每波前 5 只普通怪额外掉落 3 金' },
  ];

  // ==================== 8. 六类背包物品定义表 (Doc 04, 07, 08) ====================
  const ITEMS = {
    // --- 武器 (Doc 08 §2.1) ---
    wpn_pierce_bow: {
      id: 'wpn_pierce_bow', name: '星辉穿云弓', icon: '🏹', category: 'weapon', rarity: 'common',
      color: '#60a5fa', tags: ['ranged'], shape: [[0, 0], [0, 1]], basePrice: 28, shopWeight: 14,
      desc: '远程穿透弓，直线上穿透 2 名敌人高效产电。',
      modifiers: [], groups: [],
      weapon: {
        kind: 'ranged', intervalSec: 1.35, rangePx: 365, knockbackPx: 3,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 0.7 }], extraTags: ['physical', 'direct', 'weapon', 'projectile'], procCoeff: 1.0 },
        projectileCount: 1, speedPxSec: 530, radiusPx: 5, spreadDeg: 12.6, pierce: 2, bounce: 0, bounceRangePx: 260,
      },
    },
    wpn_bounce_wand: {
      id: 'wpn_bounce_wand', name: '棱镜弹射杖', icon: '🪄', category: 'weapon', rarity: 'common',
      color: '#c084fc', tags: ['ranged'], shape: [[0, 0], [0, 1]], basePrice: 34, shopWeight: 14,
      desc: '法术弹射杖，最多弹射 3 次串起分散怪群；技能伤害 +10%。',
      modifiers: [{ stat: 'skillDmgPct', op: 'flat', value: 0.1 }], groups: [],
      weapon: {
        kind: 'ranged', intervalSec: 1.25, rangePx: 325, knockbackPx: 2,
        damage: { damageTrack: 'magic', scalings: [{ stat: 'spellPower', coeff: 0.6 }], extraTags: ['magic', 'direct', 'weapon', 'projectile'], procCoeff: 0.5 },
        projectileCount: 1, speedPxSec: 470, radiusPx: 5, spreadDeg: 12.6, pierce: 0, bounce: 3, bounceRangePx: 260,
      },
    },
    wpn_cleave_blade: {
      id: 'wpn_cleave_blade', name: '裂空巨剑', icon: '🗡️', category: 'weapon', rarity: 'common',
      color: '#f97316', tags: ['melee'], shape: [[0, 0], [0, 1], [0, 2]], basePrice: 36, shopWeight: 12,
      desc: '140°宽幅近战横扫，贴身群怪瞬间满充；移速 -6%。',
      modifiers: [{ stat: 'moveSpeed', op: 'incPct', value: -0.06 }], groups: [],
      weapon: {
        kind: 'melee', intervalSec: 1.8, rangePx: 128, knockbackPx: 16, arcDeg: 140, strikeCount: 1,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 1.3 }], extraTags: ['physical', 'direct', 'weapon', 'melee', 'aoe'], procCoeff: 1.0 },
      },
    },
    wpn_twin_dagger: {
      id: 'wpn_twin_dagger', name: '双星短刃', icon: '🔪', category: 'weapon', rarity: 'common',
      color: '#38bdf8', tags: ['melee'], shape: [[0, 0]], basePrice: 30, shopWeight: 14,
      desc: '极速 0.68s 贴身短刃，高速倾泻满能槽；武器伤害 -8%。',
      modifiers: [{ stat: 'weaponDmgPct', op: 'flat', value: -0.08 }], groups: [],
      weapon: {
        kind: 'melee', intervalSec: 0.68, rangePx: 90, knockbackPx: 4, arcDeg: 90, strikeCount: 1,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 0.45 }], extraTags: ['physical', 'direct', 'weapon', 'melee', 'aoe'], procCoeff: 0.5 },
      },
    },
    wpn_scatter_xbow: {
      id: 'wpn_scatter_xbow', name: '散射星弩', icon: '🎯', category: 'weapon', rarity: 'rare',
      color: '#fbbf24', tags: ['ranged'], shape: [[0, 0], [1, 0], [0, 1], [1, 1]], basePrice: 44, shopWeight: 8,
      desc: '齐射 3 箭且各穿透 1 次，满屏产电核心；移速 -10%。',
      modifiers: [{ stat: 'moveSpeed', op: 'incPct', value: -0.1 }], groups: [],
      weapon: {
        kind: 'ranged', intervalSec: 1.6, rangePx: 320, knockbackPx: 4,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 0.65 }], extraTags: ['physical', 'direct', 'weapon', 'projectile'], procCoeff: 0.5 },
        projectileCount: 3, speedPxSec: 510, radiusPx: 5, spreadDeg: 12.6, pierce: 1, bounce: 0, bounceRangePx: 260,
      },
    },
    // 合成专属产物武器 (Doc 07 §4.2)
    wpn_radiant_bow: {
      id: 'wpn_radiant_bow', name: '裂光星弓', icon: '🌟', category: 'weapon', rarity: 'mythic', craftOnly: true,
      color: '#fde047', tags: ['ranged'], shape: [[0, 0], [0, 1]], basePrice: 62, shopWeight: 0,
      desc: '【合成产物】双箭齐射、穿透 3、高弹速，并附带暴击率 +12%。',
      modifiers: [{ stat: 'critRatePct', op: 'flat', value: 0.12 }], groups: [],
      weapon: {
        kind: 'ranged', intervalSec: 1.15, rangePx: 390, knockbackPx: 5,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 0.85 }], extraTags: ['physical', 'astral', 'direct', 'weapon', 'projectile'], procCoeff: 1.0 },
        projectileCount: 2, speedPxSec: 580, radiusPx: 5, spreadDeg: 10, pierce: 3, bounce: 0, bounceRangePx: 260,
      },
    },
    wpn_star_glaive: {
      id: 'wpn_star_glaive', name: '星刃流光', icon: '⚡', category: 'weapon', rarity: 'mythic', craftOnly: true,
      color: '#67e8f9', tags: ['melee'], shape: [[0, 0], [0, 1]], basePrice: 60, shopWeight: 0,
      desc: '【合成产物】极速 0.56s 挥砍 120°，攻击充能 +1。',
      modifiers: [{ stat: 'attackCharge', op: 'flat', value: 1 }], groups: [],
      weapon: {
        kind: 'melee', intervalSec: 0.56, rangePx: 118, knockbackPx: 8, arcDeg: 120, strikeCount: 1,
        damage: { damageTrack: 'physical', scalings: [{ stat: 'attackPower', coeff: 0.85 }], extraTags: ['physical', 'astral', 'direct', 'weapon', 'melee', 'aoe'], procCoeff: 0.75 },
      },
    },

    // --- 技能槽模块 (Doc 04 §3.3 & §5.1) ---
    slot_swift: {
      id: 'slot_swift', name: '疾风导能槽', icon: '💨', category: 'slotModule', rarity: 'common',
      color: '#38bdf8', tags: ['slot'], shape: [[0, 0], [0, 1]], basePrice: 36, shopWeight: 10,
      desc: '+1 常驻槽。本槽能耗 -35%，本槽技能伤害 -30%。',
      modifiers: [], groups: [],
      slotMods: { slotEnergyCostPct: -0.35, slotDmgPct: -0.3 },
    },
    slot_cannon: {
      id: 'slot_cannon', name: '过载重炮槽', icon: '💥', category: 'slotModule', rarity: 'common',
      color: '#fb7185', tags: ['slot'], shape: [[0, 0], [1, 0]], basePrice: 40, shopWeight: 10,
      desc: '+1 常驻槽。本槽技能伤害 +65%，但本槽禁用自动充能。',
      modifiers: [], groups: [],
      slotMods: { slotDmgPct: 0.65, disableAutoCharge: true },
    },
    slot_battery: {
      id: 'slot_battery', name: '连锁蓄能槽', icon: '🔋', category: 'slotModule', rarity: 'common',
      color: '#c084fc', tags: ['slot'], shape: [[0, 0], [0, 1]], basePrice: 38, shopWeight: 10,
      desc: '+1 常驻槽。释放时为其余活跃槽各 +4 能量；本槽能耗 +25%。',
      modifiers: [], groups: [],
      slotMods: { onCastChargeOthers: 4, slotEnergyCostPct: 0.25 },
    },
    slot_blood: {
      id: 'slot_blood', name: '血契回响槽', icon: '🩸', category: 'slotModule', rarity: 'rare',
      color: '#ef4444', tags: ['slot'], shape: [[0, 0], [1, 0], [0, 1]], basePrice: 48, shopWeight: 6,
      desc: '+1 常驻槽。本槽 +50% 多重施法概率，每次释放自损 3% 当前生命（保底 1 HP）。',
      modifiers: [], groups: [],
      slotMods: { multicastChancePct: 0.5, slotSelfHpCostPct: 0.03 },
    },
    slot_stasis: {
      id: 'slot_stasis', name: '静滞星匣槽', icon: '❄️', category: 'slotModule', rarity: 'rare',
      color: '#67e8f9', tags: ['slot'], shape: [[0, 0], [0, 1]], basePrice: 42, shopWeight: 7,
      desc: '+1 常驻槽。本槽充能型技能回队冷却 ×0.60，但本槽禁用攻击充能。',
      modifiers: [], groups: [],
      slotMods: { stasisRechargeMult: 0.6, disableAttackCharge: true },
    },

    // --- 功能饰品与星标 (Doc 07 §3 & §6.2) ---
    acc_clockwork: {
      id: 'acc_clockwork', name: '精密发条', icon: '⚙️', category: 'accessory', rarity: 'common',
      color: '#facc15', tags: ['mechanic'], shape: [[0, 0]], basePrice: 22, shopWeight: 14,
      desc: '★ 指向左右两格武器或槽位：固定减秒 +0.18s，冷却加速 +15%。',
      modifiers: [],
      groups: [
        {
          id: 'clock_haste', mark: '★', offsets: [[-1, 0], [1, 0]],
          filter: { categories: ['weapon', 'slotModule'] }, countBy: 'instance', applyTo: 'target',
          modifiers: [
            { stat: 'cdFlatReduce', op: 'flat', value: 0.18 },
            { stat: 'weaponHastePct', op: 'flat', value: 0.15 },
          ],
        },
      ],
    },
    acc_prism: {
      id: 'acc_prism', name: '折光棱镜', icon: '💎', category: 'accessory', rarity: 'common',
      color: '#a78bfa', tags: ['optic'], shape: [[0, 0]], basePrice: 24, shopWeight: 13,
      desc: '★ 上/右上远程武器：穿透 +1。◆ 右侧技能槽模块：本槽技能伤害 +25%。',
      modifiers: [],
      groups: [
        {
          id: 'prism_pierce', mark: '★', offsets: [[0, -1], [1, -1]],
          filter: { categories: ['weapon'], allTags: ['ranged'] }, countBy: 'instance', applyTo: 'weapon',
          modifiers: [{ stat: 'pierceBonus', op: 'flat', value: 1 }],
        },
        {
          id: 'prism_slot', mark: '◆', offsets: [[1, 0]],
          filter: { categories: ['slotModule'] }, countBy: 'instance', applyTo: 'slot',
          modifiers: [{ stat: 'slotDmgPct', op: 'flat', value: 0.25 }],
        },
      ],
    },
    acc_blood_chalice: {
      id: 'acc_blood_chalice', name: '吸血秘仪杯', icon: '🏆', category: 'accessory', rarity: 'common',
      color: '#fb7185', tags: ['vital'], shape: [[0, 0]], basePrice: 24, shopWeight: 12,
      desc: '最大生命 +15，击杀回血 +1；★ 左侧武器：物理强度 +5。',
      modifiers: [
        { stat: 'maxHp', op: 'flat', value: 15 },
        { stat: 'lifeOnKill', op: 'flat', value: 1 },
      ],
      groups: [
        {
          id: 'chalice_atk', mark: '★', offsets: [[-1, 0]],
          filter: { categories: ['weapon'] }, countBy: 'instance', applyTo: 'weapon',
          modifiers: [{ stat: 'attackPower', op: 'flat', value: 5 }],
        },
      ],
    },
    acc_blank_charm: {
      id: 'acc_blank_charm', name: '留白护符', icon: '🎐', category: 'accessory', rarity: 'common',
      color: '#93c5fd', tags: ['charm'], shape: [[0, 0]], basePrice: 20, shopWeight: 12,
      desc: '每个空置的 ★ 格（上下左右）提供 +3 护甲与 +2 魔抗（最多计 4 格）。',
      modifiers: [],
      groups: [
        {
          id: 'blank_armor', mark: '★', offsets: [[0, -1], [0, 1], [-1, 0], [1, 0]],
          filter: { emptyCell: true }, countBy: 'emptyCell', maxCount: 4, applyTo: 'global',
          modifiers: [
            { stat: 'armor', op: 'flat', value: 3 },
            { stat: 'magicResist', op: 'flat', value: 2 },
          ],
        },
      ],
    },
    acc_pulse_box: {
      id: 'acc_pulse_box', name: '星能脉冲匣', icon: '📡', category: 'accessory', rarity: 'rare',
      color: '#34d399', tags: ['optic'], shape: [[0, 0]], basePrice: 28, shopWeight: 9,
      desc: '★ 左侧武器每出手 3 次，为 ◆ 右侧每个技能槽充 3 点能量。',
      modifiers: [],
      pulseTrigger: { every: 3, chargeAmount: 3 },
      groups: [
        { id: 'pulse_src', mark: '★', offsets: [[-1, 0]], filter: { categories: ['weapon'] }, countBy: 'instance', applyTo: 'listenWeapon', modifiers: [] },
        { id: 'pulse_dst', mark: '◆', offsets: [[1, 0]], filter: { categories: ['slotModule'] }, countBy: 'instance', applyTo: 'pulseSlot', modifiers: [] },
      ],
    },
    acc_whetstone: {
      id: 'acc_whetstone', name: '星纹磨晶片', icon: '🪨', category: 'accessory', rarity: 'common',
      color: '#cbd5e1', tags: ['catalyst'], shape: [[0, 0]], basePrice: 18, shopWeight: 13,
      desc: '★ 上下武器：暴击率 +8%。可与星辉穿云弓共边合成【裂光星弓】！',
      modifiers: [],
      groups: [
        {
          id: 'whet_crit', mark: '★', offsets: [[0, -1], [0, 1]],
          filter: { categories: ['weapon'] }, countBy: 'instance', applyTo: 'weapon',
          modifiers: [{ stat: 'critRatePct', op: 'flat', value: 0.08 }],
        },
      ],
    },
    acc_clover: {
      id: 'acc_clover', name: '星运四叶匣', icon: '🍀', category: 'accessory', rarity: 'common',
      color: '#4ade80', tags: ['luck'], shape: [[0, 0]], basePrice: 22, shopWeight: 11,
      desc: '幸运 +8，特惠星格概率 +10%，跳过选卡赏金 +5 金。',
      modifiers: [
        { stat: 'luck', op: 'flat', value: 8 },
        { stat: 'merchantSaleCellChancePct', op: 'flat', value: 0.1 },
        { stat: 'skipDraftGoldFlat', op: 'flat', value: 5 },
      ],
      groups: [],
    },
    acc_carving_knife: {
      id: 'acc_carving_knife', name: '秘仪刻刀', icon: '🗡', category: 'accessory', rarity: 'rare',
      color: '#f472b6', tags: ['economy'], shape: [[0, 0]], basePrice: 26, shopWeight: 8,
      desc: '删牌道具价格 -12 金、单次涨价幅度 -15%；★ 右侧槽位：多重施法 +15%。',
      modifiers: [
        { stat: 'removalPriceFlatReduce', op: 'flat', value: 12 },
        { stat: 'removalInflationAdd', op: 'flat', value: -0.15 },
      ],
      groups: [
        {
          id: 'knife_echo', mark: '★', offsets: [[1, 0]],
          filter: { categories: ['slotModule'] }, countBy: 'instance', applyTo: 'slot',
          modifiers: [{ stat: 'multicastChancePct', op: 'flat', value: 0.15 }],
        },
      ],
    },
    acc_orbit_mirror: {
      id: 'acc_orbit_mirror', name: '星环护盾发生器', icon: '🧿', category: 'accessory', rarity: 'rare',
      color: '#38bdf8', tags: ['construct'], shape: [[0, 0], [1, 0]], basePrice: 34, shopWeight: 8,
      desc: '每波开战生成 2 枚环绕护盾拦截敌弹（每枚挡 3 弹或 45 伤，20s）；护盾获取 +15%。',
      modifiers: [{ stat: 'shieldGainPct', op: 'flat', value: 0.15 }],
      waveStartOrbitShield: { count: 2, maxBlockCount: 3, maxAbsorbDamage: 45, durationSec: 20, orbitRadiusPx: 66 },
      groups: [],
    },
    acc_saw_core: {
      id: 'acc_saw_core', name: '旋刃核心轮', icon: '⚙️', category: 'accessory', rarity: 'rare',
      color: '#fb923c', tags: ['construct'], shape: [[0, 0], [0, 1]], basePrice: 34, shopWeight: 8,
      desc: '每波开战生成 2 枚环绕旋刃切割敌人（每枚 18 次碰撞 / 22s，造成 65% 物强）；物理强度 +3。',
      modifiers: [{ stat: 'attackPower', op: 'flat', value: 3 }],
      waveStartOrbitCollision: { count: 2, maxHitCount: 18, maxDealtDamage: 450, durationSec: 22, orbitRadiusPx: 74, coeff: 0.65 },
      groups: [],
    },

    // --- 遗物 (背包或暂存区均生效! Doc 07 §2.1 & Doc 13) ---
    rel_gold_vault: {
      id: 'rel_gold_vault', name: '星界财库印', icon: '👑', category: 'relic', rarity: 'rare',
      color: '#fbbf24', tags: ['relic'], shape: [[0, 0]], basePrice: 46, shopWeight: 4,
      desc: '【遗物·两区生效】波末金币利息 +10%（上限 25 金）；每持有 20 金 +1 护甲。',
      modifiers: [{ stat: 'interestRatePct', op: 'flat', value: 0.1 }],
      conversions: [{ id: 'rel_gold_armor', phase: 1, source: 'currentGold', perSource: 20, target: 'armor', targetOp: 'flat', ratio: 1 }],
      groups: [],
    },
    rel_twin_spark: {
      id: 'rel_twin_spark', name: '双星点火核心', icon: '⚡', category: 'relic', rarity: 'mythic',
      color: '#fde047', tags: ['relic'], shape: [[0, 0], [1, 0]], basePrice: 68, shopWeight: 2,
      desc: '【神话遗物·两区生效】每把武器单次攻击点火配额 +1（可同击引爆 2 槽）！',
      modifiers: [{ stat: 'triggerBudgetBonus', op: 'flat', value: 1 }],
      groups: [],
    },
    rel_choice_compass: {
      id: 'rel_choice_compass', name: '秘宝罗盘', icon: '🧭', category: 'relic', rarity: 'rare',
      color: '#38bdf8', tags: ['relic'], shape: [[0, 0]], basePrice: 44, shopWeight: 4,
      desc: '【遗物·两区生效】付费开启道具箱/遗物箱改为【随机三选一】！幸运 +5，特殊怪出现率 +50%。',
      modifiers: [
        { stat: 'chestThreeChoice', op: 'flat', value: 1 },
        { stat: 'luck', op: 'flat', value: 5 },
        { stat: 'specialSpawnRateBonus', op: 'flat', value: 0.5 },
      ],
      groups: [],
    },
    rel_lone_star: {
      id: 'rel_lone_star', name: '孤星刻刀', icon: '✴️', category: 'relic', rarity: 'rare',
      color: '#e879f9', tags: ['relic'], shape: [[0, 0]], basePrice: 48, shopWeight: 4,
      desc: '【遗物·两区生效】持有技能每少于 6 张 1 张，全技能 +18% 独立增伤；删牌总价 -20%。',
      modifiers: [
        { stat: 'loneDeckMoreDmgPct', op: 'flat', value: 0.18 },
        { stat: 'removalPriceTotalPct', op: 'flat', value: -0.2 },
      ],
      groups: [],
    },
    rel_aegis_heart: {
      id: 'rel_aegis_heart', name: '永恒壁垒核', icon: '💠', category: 'relic', rarity: 'rare',
      color: '#60a5fa', tags: ['relic'], shape: [[0, 0]], basePrice: 46, shopWeight: 4,
      desc: '【遗物·两区生效】每波起始护盾 +24，护盾获取 +25%，护盾反伤 +6。',
      modifiers: [
        { stat: 'initShield', op: 'flat', value: 24 },
        { stat: 'shieldGainPct', op: 'flat', value: 0.25 },
        { stat: 'thornsFlat', op: 'flat', value: 6 },
      ],
      groups: [],
    },
    rel_hive_matrix: {
      id: 'rel_hive_matrix', name: '蜂巢构装母核', icon: '🐝', category: 'relic', rarity: 'rare',
      color: '#34d399', tags: ['relic'], shape: [[0, 0]], basePrice: 48, shopWeight: 4,
      desc: '【遗物·两区生效】召唤继承 +25%，召唤持续 +20%，构装体上限 +1。',
      modifiers: [
        { stat: 'summonInheritMultPct', op: 'flat', value: 0.25 },
        { stat: 'summonDurationPct', op: 'flat', value: 0.2 },
        { stat: 'maxSummonCapBonus', op: 'flat', value: 1 },
      ],
      groups: [],
    },
    rel_temp_conduit: {
      id: 'rel_temp_conduit', name: '瞬闪星轨盒', icon: '📦', category: 'relic', rarity: 'rare',
      color: '#c084fc', tags: ['relic'], shape: [[0, 0]], basePrice: 45, shopWeight: 4,
      desc: '【遗物·两区生效】每波开战额外开启 1 个可用 2 次的临时技能栏；每秒自动充能 +0.4。',
      modifiers: [{ stat: 'autoCharge', op: 'flat', value: 0.4 }],
      waveStartTempSlot: { count: 1, uses: 2 },
      groups: [],
    },

    // --- 双阶一次性删牌消耗品 (Doc 04 §4.4) ---
    con_scroll_forget: {
      id: 'con_scroll_forget', name: '残缺遗忘卷轴', icon: '📜', category: 'consumable', rarity: 'rare',
      color: '#60a5fa', tags: ['removal'], shape: [[0, 0]], basePrice: 45, shopWeight: 0, // 单独控制低权重
      removalKind: 'random3',
      desc: '【一次性删牌】波间点击使用：从非衍生持有牌中抽 3 张三选一永久删除（候选锁定防刷）。',
      modifiers: [], groups: [],
    },
    con_tome_strip: {
      id: 'con_tome_strip', name: '真名剥离秘典', icon: '📕', category: 'consumable', rarity: 'mythic',
      color: '#c084fc', tags: ['removal'], shape: [[0, 0]], basePrice: 85, shopWeight: 0,
      removalKind: 'exact',
      desc: '【一次性精准删牌】波间点击使用：从全部非衍生持有牌中精准自选 1 张永久移除！',
      modifiers: [], groups: [],
    },
  };

  // 将九种宝石注册进 ITEMS 表
  Object.values(GEMS).forEach((g) => {
    ITEMS[g.id] = {
      id: g.id,
      name: g.name,
      icon: g.icon,
      category: 'gem',
      rarity: 'common',
      color: g.color,
      tags: ['gem', g.gemKey],
      gemKey: g.gemKey,
      shape: [[0, 0]],
      basePrice: 18,
      shopWeight: 9,
      desc: `【宝石·1×1】仅镶嵌至右侧 3 槽生效，同款可吞噬升至 5 级。每级 ${g.fmt(g.perLv)}。`,
      modifiers: [],
      groups: [],
    };
  });

  // ==================== 9. 装备战后合成配方 (Doc 07 §4.2) ====================
  const CRAFT_RECIPES = [
    {
      id: 'craft_radiant_bow',
      name: '裂光星弓',
      baseDefId: 'wpn_pierce_bow',
      materials: [{ defId: 'acc_whetstone', catalyst: false }],
      outputDefId: 'wpn_radiant_bow',
      priority: 10,
      desc: '星辉穿云弓 + 星纹磨晶片（消耗）→ 裂光星弓',
    },
    {
      id: 'craft_star_glaive',
      name: '星刃流光',
      baseDefId: 'wpn_twin_dagger',
      materials: [{ defId: 'acc_prism', catalyst: true }],
      outputDefId: 'wpn_star_glaive',
      priority: 9,
      desc: '双星短刃 + 折光棱镜（催化保留）→ 星刃流光',
    },
  ];

  // ==================== 10. 五阶盲盒技能书基准价 (Doc 04 §4.3) ====================
  const SKILL_BOOKS = [
    { tier: 1, name: '白阶秘典盲盒', color: '#e2e8f0', basePrice: 20, label: '白' },
    { tier: 2, name: '绿阶秘典盲盒', color: '#4ade80', basePrice: 40, label: '绿' },
    { tier: 3, name: '蓝阶秘典盲盒', color: '#60a5fa', basePrice: 70, label: '蓝' },
    { tier: 4, name: '紫阶秘典盲盒', color: '#c084fc', basePrice: 115, label: '紫' },
    { tier: 5, name: '橙阶秘典盲盒', color: '#fb923c', basePrice: 175, label: '橙' },
  ];

  // ==================== 11. 秘仪星盘四象 20 节点 (Doc 16 §3.2) ====================
  const ASTRAL_NODES = [
    // 命源星轨 (survival)
    { id: 'S01', track: 'survival', trackName: '命源', ring: 1, name: '坚韧躯壳', maxLv: 5, costs: [20, 35, 55, 80, 110], desc: '每级最大生命 +6', stat: 'maxHp', op: 'flat', perLv: 6 },
    { id: 'S02', track: 'survival', trackName: '命源', ring: 2, name: '星纹护具', maxLv: 3, costs: [40, 70, 110], desc: '每级护甲 +3、魔抗 +3', multiStats: [{ stat: 'armor', op: 'flat', perLv: 3 }, { stat: 'magicResist', op: 'flat', perLv: 3 }] },
    { id: 'S03', track: 'survival', trackName: '命源', ring: 2, name: '晨星护障', maxLv: 3, costs: [40, 70, 110], desc: '每级每波起始护盾 +6', stat: 'initShield', op: 'flat', perLv: 6 },
    { id: 'S04', track: 'survival', trackName: '命源', ring: 3, name: '秘境休整', maxLv: 3, costs: [50, 85, 130], desc: '每级波间基础回血 +3%', ruleKey: 'interwaveHealBonusPct', perLv: 0.03 },
    { id: 'S05', track: 'survival', trackName: '命源', ring: 4, name: '余烬不灭', maxLv: 1, costs: [260], desc: '每局限 1 次战中免死苏生（回 35% 血、1.5s 无敌并震退非首领怪）', ruleKey: 'extraLives', perLv: 1 },

    // 锋芒星轨 (offense)
    { id: 'C01', track: 'offense', trackName: '锋芒', ring: 1, name: '武库淬炼', maxLv: 5, costs: [20, 35, 55, 80, 110], desc: '每级物强 +1、法强 +1', multiStats: [{ stat: 'attackPower', op: 'flat', perLv: 1 }, { stat: 'spellPower', op: 'flat', perLv: 1 }] },
    { id: 'C02', track: 'offense', trackName: '锋芒', ring: 2, name: '迅捷步法', maxLv: 3, costs: [35, 60, 95], desc: '每级移速 +3%', stat: 'moveSpeed', op: 'incPct', perLv: 0.03 },
    { id: 'C03', track: 'offense', trackName: '锋芒', ring: 2, name: '洞察弱点', maxLv: 3, costs: [45, 75, 115], desc: '每级暴击率 +2%', stat: 'critRatePct', op: 'flat', perLv: 0.02 },
    { id: 'C04', track: 'offense', trackName: '锋芒', ring: 3, name: '破障锋芒', maxLv: 3, costs: [50, 85, 130], desc: '每级全能穿透 +2%', stat: 'allPenPct', op: 'flat', perLv: 0.02 },
    { id: 'C05', track: 'offense', trackName: '锋芒', ring: 3, name: '秘仪强效', maxLv: 4, costs: [50, 80, 115, 155], desc: '每级全局伤害 +3%', stat: 'allDmgPct', op: 'flat', perLv: 0.03 },

    // 回路星轨 (circuit)
    { id: 'A01', track: 'circuit', trackName: '回路', ring: 1, name: '引力信标', maxLv: 3, costs: [20, 40, 60], desc: '每级拾取半径 +15px', stat: 'pickupRadius', op: 'flat', perLv: 15 },
    { id: 'A02', track: 'circuit', trackName: '回路', ring: 2, name: '以太渗流', maxLv: 3, costs: [45, 80, 125], desc: '每级自动充能 +0.15/s', stat: 'autoCharge', op: 'flat', perLv: 0.15 },
    { id: 'A03', track: 'circuit', trackName: '回路', ring: 3, name: '精密律动', maxLv: 3, costs: [55, 90, 135], desc: '每级全局冷却加速 +3%', stat: 'cdHastePct', op: 'flat', perLv: 0.03 },
    { id: 'A04', track: 'circuit', trackName: '回路', ring: 4, name: '导能调谐', maxLv: 1, costs: [240], desc: '每次武器命中攻击充能 +0.5', stat: 'attackCharge', op: 'flat', perLv: 0.5 },

    // 行商星轨 (economy)
    { id: 'E01', track: 'economy', trackName: '行商', ring: 1, name: '旅者钱袋', maxLv: 4, costs: [20, 35, 55, 80], desc: '每级开局起始金币 +10', ruleKey: 'startingGoldBonus', perLv: 10 },
    { id: 'E02', track: 'economy', trackName: '行商', ring: 2, name: '储物夹层', maxLv: 2, costs: [80, 160], desc: '每级固定格暂存区 +1 列（4×2 → 6×2）', ruleKey: 'stashBonusCols', perLv: 1 },
    { id: 'E03', track: 'economy', trackName: '行商', ring: 2, name: '行商交情', maxLv: 2, costs: [90, 180], desc: '每级每波免费货箱刷新 +1 次', stat: 'freeRerollsPerWave', op: 'flat', perLv: 1 },
    { id: 'E04', track: 'economy', trackName: '行商', ring: 3, name: '悬赏折现', maxLv: 3, costs: [45, 75, 110], desc: '每级跳过免费选卡赏金 +3 金', stat: 'skipDraftGoldFlat', op: 'flat', perLv: 3 },
    { id: 'E05', track: 'economy', trackName: '行商', ring: 3, name: '幸运星眷', maxLv: 3, costs: [45, 75, 110], desc: '每级幸运 +2、特惠星格率 +3%', multiStats: [{ stat: 'luck', op: 'flat', perLv: 2 }, { stat: 'merchantSaleCellChancePct', op: 'flat', perLv: 0.03 }] },
    { id: 'E06', track: 'economy', trackName: '行商', ring: 4, name: '秘典拓印', maxLv: 1, costs: [215], desc: '每局过关免费技能三选一共享 2 次候选重随', ruleKey: 'draftRerollsPerRun', perLv: 2 },
  ];

  // ==================== 12. 成就与纯外观秘藏馆 (Doc 16 §5) ====================
  const ACHIEVEMENTS = [
    { id: 'ach_first_portal', cat: '征途', name: '初越星门', desc: '首次互动进入中央传送门完成第 1 关', pts: 5, bonusDust: 30 },
    { id: 'ach_clear_d1', cat: '征途', name: '秘匣生还者', desc: '完成任意模式难度 1 通关', pts: 10, bonusDust: 50 },
    { id: 'ach_clear_d3', cat: '征途', name: '星界破局者', desc: '完成难度 3 或更高难度通关', pts: 20, bonusDust: 80 },
    { id: 'ach_clutch_portal', cat: '征途', name: '死神慢了一步', desc: '以 1 HP 状态互动进入中央传送门成功过关（含同帧锁血）', pts: 15, bonusDust: 50 },
    { id: 'ach_shield_120', cat: '征途', name: '光壁铁心', desc: '单局角色当前护盾达到 ≥ 120 点（免费解锁瓦伦）', pts: 10, unlockHero: 'hero_valen' },
    { id: 'ach_summon_8', cat: '流派', name: '荒野号角', desc: '单局同时在场召唤物与构装体达到 ≥ 8 个（免费解锁琳）', pts: 10, unlockHero: 'hero_lyn' },
    { id: 'ach_melee_win', cat: '征途', name: '近战试炼', desc: '携带近战武器完成 1 次通关（免费解锁苍）', pts: 15, unlockHero: 'hero_cang' },
    { id: 'ach_six_slots', cat: '构筑', name: '六轨齐鸣', desc: '部署满 6 个常驻充能槽并过关', pts: 10, bonusDust: 40 },
    { id: 'ach_temp_slots_3', cat: '构筑', name: '超载并轨', desc: '战中同时存在 ≥ 3 个临时技能栏', pts: 10 },
    { id: 'ach_aegis_t4', cat: '流派', name: '日冕降临', desc: '单局激活星盾四重羁绊「日冕」', pts: 15, bonusDust: 40 },
    { id: 'ach_summon_t4', cat: '流派', name: '万灵合围', desc: '单局激活灵契四重羁绊「合围」', pts: 15, bonusDust: 40 },
    { id: 'ach_dual_school_t4', cat: '流派', name: '双星交辉', desc: '同局同时激活星盾与灵契四重羁绊', pts: 25, unlockCosmetic: 'portal_twin' },
    { id: 'ach_gem_lv5', cat: '宝石', name: '完美结晶', desc: '融合出 1 颗 5 级满级宝石（总经验 ≥ 81）', pts: 20, bonusDust: 60 },
    { id: 'ach_gem_bond', cat: '宝石', name: '秘匣共鸣', desc: '在侧面三槽成功激活任意 1 组宝石羁绊', pts: 10 },
    { id: 'ach_full_backpack', cat: '构筑', name: '寸土必争', desc: '单局通过击杀扩格将背包扩满至 48 格', pts: 15, unlockCosmetic: 'board_bronze' },
    { id: 'ach_minimalist_deck', cat: '挑战', name: '孤高极简', desc: '通关时持有技能总数 ≤ 3 张', pts: 20 },
    { id: 'ach_purist_d3', cat: '挑战', name: '纯粹秘仪师', desc: '勾选「停用星盘加成」完成难度 3+ 通关', pts: 30, unlockCosmetic: 'slot_silver' },
  ];

  const COSMETICS = [
    { id: 'skin_default', slot: 'skin', name: '默认星界微光', ptsCost: 0, accent: '#ffd77e', desc: '纯视觉外观 · 零数值' },
    { id: 'skin_nebula', slot: 'skin', name: '紫晶星云光环', ptsCost: 20, accent: '#c084fc', desc: '角色棋子与拖尾变为星云紫晶光晕' },
    { id: 'skin_solar', slot: 'skin', name: '烈阳日冕徽章', ptsCost: 35, accent: '#fb923c', desc: '角色棋子与拖尾变为炽金日冕光辉' },
    { id: 'slot_default', slot: 'slot', name: '默认秘银边框', ptsCost: 0, cls: '', desc: '纯视觉外观 · 零数值' },
    { id: 'slot_abyss', slot: 'slot', name: '深渊暗金流光', ptsCost: 25, cls: 'theme-slot-abyss', desc: '充能槽边框切换深渊暗金流光' },
    { id: 'slot_silver', slot: 'slot', name: '原初白银圣纹', ptsCost: 40, cls: 'theme-slot-silver', desc: '充能槽边框切换白银秘仪流光' },
    { id: 'board_default', slot: 'board', name: '默认星图棋盘', ptsCost: 0, cls: '', desc: '纯视觉外观 · 零数值' },
    { id: 'board_bronze', slot: 'board', name: '符文青铜棋盘', ptsCost: 25, cls: 'theme-board-bronze', desc: '背包棋盘切换暖铜古纹质感' },
    { id: 'portal_default', slot: 'portal', name: '默认星界法阵', ptsCost: 0, color: '#38bdf8', desc: '纯视觉外观 · 零数值' },
    { id: 'portal_twin', slot: 'portal', name: '双生星璇法阵', ptsCost: 35, color: '#e879f9', desc: '中央传送门呈现双生星璇流光特效' },
  ];

  ASTRAL.DATA = {
    BASE_CHARACTER_STATS,
    DIFFICULTIES,
    WAVES,
    EVENT_WAVES,
    MONSTER_AFFIXES,
    HEROES,
    SLOT_PALETTE,
    REALM_INSCRIPTIONS,
    GEM_LEVEL_THRESHOLDS,
    getGemLevelInfo,
    GEMS,
    GEM_BONDS,
    ITEMS,
    CRAFT_RECIPES,
    SKILL_BOOKS,
    ASTRAL_NODES,
    ACHIEVEMENTS,
    COSMETICS,
  };
})(window);

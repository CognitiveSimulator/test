// 《代号：星界秘匣》首批 57 张技能全集 + 星盾/灵契四重羁绊 (严格对齐 11, 11A, 11B 规范)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  const TIER_META = {
    1: { tier: 1, name: '白', color: '#e2e8f0', border: '#94a3b8' },
    2: { tier: 2, name: '绿', color: '#4ade80', border: '#22c55e' },
    3: { tier: 3, name: '蓝', color: '#60a5fa', border: '#3b82f6' },
    4: { tier: 4, name: '紫', color: '#c084fc', border: '#a855f7' },
    5: { tier: 5, name: '橙', color: '#fb923c', border: '#f97316' },
  };

  const SCHOOLS = {
    arcane: { id: 'arcane', name: '通用', icon: '✦', color: '#cbd5e1', hasBond: false },
    aegis: {
      id: 'aegis',
      name: '星盾',
      icon: '🛡️',
      color: '#fbbf24',
      hasBond: true,
      bonds: [
        { level: 1, name: '引光', desc: '每次星盾原卡点火，额外获得 4 点基础护盾' },
        { level: 2, name: '重光', desc: '护盾获取效率 +25%' },
        { level: 3, name: '折光', desc: '每 10 点当前护盾提供 +3% 星辉伤害（上限 +30%）' },
        { level: 4, name: '日冕', desc: '每第 3 次星盾原卡点火，120px 内至多 12 敌造成 150%S + 60%B 星辉法伤' },
      ],
    },
    summon: {
      id: 'summon',
      name: '灵契',
      icon: '🐺',
      color: '#34d399',
      hasBond: true,
      bonds: [
        { level: 1, name: '引伴', desc: '每第 2 次灵契原卡点火，召 1 只巡猎萤（6s，每 1.2s 打 45%A）' },
        { level: 2, name: '久驻', desc: '召唤物持续时间 +25%，有上限构装体上限 +1' },
        { level: 3, name: '同猎', desc: '每只在场构装体提供 +4% 武器攻速（上限 +24%）' },
        { level: 4, name: '合围', desc: '召唤攻击累计 4 点命中进度，96px 挂 1 层易伤并造成 240%A 范围物伤（1s CD）' },
      ],
    },
  };

  // 全 57 张技能定义 (C01-C02, A01-A27, B01-B28)
  const SKILLS = {
    // ==================== 通用白卡 (2张) ====================
    c01: {
      id: 'c01', code: 'C01', name: '普通攻击', icon: '⚔️', school: 'arcane', tier: 1, kind: 'normal',
      energyCost: 9, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 48px 最近 1 敌造成 120% 物理强度物理直伤。',
    },
    c02: {
      id: 'c02', code: 'C02', name: '普通防御', icon: '🛡️', school: 'arcane', tier: 1, kind: 'normal',
      energyCost: 12, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身获得 8 点基础护盾。',
    },

    // ==================== 星盾流派 A01-A27 (27张，含衍生 A09) ====================
    // 白色 6 张
    a01: {
      id: 'a01', code: 'A01', name: '折光印', icon: '✨', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 10, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 60/4 造成 90%S 星辉法伤；若当前护盾 B ≥ 8 追加 50%S。',
    },
    a02: {
      id: 'a02', code: 'A02', name: '回光泉', icon: '💧', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 15, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '回复 10 点生命，并获得 4s 每秒自动充能 +0.8。',
    },
    a03: {
      id: 'a03', code: 'A03', name: '星砂甲', icon: '💠', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 12, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身获得 12 点基础护盾。',
    },
    a04: {
      id: 'a04', code: 'A04', name: '烬心灯', icon: '🏮', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 16, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '召 1 盏火灵灯（跟随 8s，1.25s/次 240px 30%S 火伤）；落点 72/5 挂 1 层灼烧。',
    },
    a05: {
      id: 'a05', code: 'A05', name: '分辉', icon: '🌟', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 12, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '为其余充能槽各补 4 能量（B ≥ 20 再补 2）；自身获 4 基础护盾。',
    },
    a06: {
      id: 'a06', code: 'A06', name: '镜面震爆', icon: '💥', school: 'aegis', tier: 1, kind: 'normal',
      energyCost: 15, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 76/6 造成 125%S + 16%B 星辉法伤。',
    },

    // 绿色 7 张 + 1 衍生
    a07: {
      id: 'a07', code: 'A07', name: '双映镜', icon: '🪞', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 16, rechargeSec: 0, anchor: 'self', imitable: false, selfSlotBuff: true,
      desc: '强化本栏（临时栏施放则随机选 1 常驻栏）：多重施法 +100%，持续 6s。',
    },
    a08: {
      id: 'a08', code: 'A08', name: '裂晶匣', icon: '📦', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 18, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '向等待队尾塞入 2 张 6 耗绿色衍生牌【游星碎晶 A09】。',
    },
    a09: {
      id: 'a09', code: 'A09', name: '游星碎晶', icon: '🔸', school: 'aegis', tier: 2, kind: 'derived',
      energyCost: 6, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '【衍生牌·用后销毁】落点 75/6 造成 170%S 星辉法伤。',
    },
    a10: {
      id: 'a10', code: 'A10', name: '凝霜灯', icon: '❄️', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 18, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '召 1 盏冰灵灯（跟随 8s，1.2s/次 240px 40%S 冰伤）；落点 80/6 挂 3 层冰缓。',
    },
    a11: {
      id: 'a11', code: 'A11', name: '银辉浴', icon: '🛁', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 21, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '回复 18 点生命，获得 6s 护甲 +20。',
    },
    a12: {
      id: 'a12', code: 'A12', name: '引路星', icon: '🧭', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 10, rechargeSec: 0, anchor: 'self', imitable: false, selfSlotBuff: true,
      desc: '强化本栏（临时栏施放则随机选 1 常驻栏）：能耗 -45%，持续 5s。',
    },
    a13: {
      id: 'a13', code: 'A13', name: '三叠陨火', icon: '☄️', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 20, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 70/6 连续结算 3 段火焰直伤，每段 65%S。',
    },
    a14: {
      id: 'a14', code: 'A14', name: '四色棱镜', icon: '🌈', school: 'aegis', tier: 2, kind: 'normal',
      energyCost: 22, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身 130/8 造成 125%S；并依次引爆灼烧(+50%S/层)、叠4冰缓、感电追80%S雷伤、虚弱加1易伤。',
    },

    // 蓝色 4 张
    a15: {
      id: 'a15', code: 'A15', name: '列阵共振', icon: '🔷', school: 'aegis', tier: 3, kind: 'charge',
      energyCost: 24, rechargeSec: 8, anchor: 'self', imitable: false,
      desc: '开 1 个一次性临时栏；等待队列每有 1 张基础能耗 24 的牌再开 1 栏（至多 3 栏）。',
    },
    a16: {
      id: 'a16', code: 'A16', name: '鸣电灯', icon: '⚡', school: 'aegis', tier: 3, kind: 'normal',
      energyCost: 24, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '召 1 盏雷灵灯（跟随 10s，1s/次 260px 45%S 雷伤）；落点 92/8 挂 2 层感电。',
    },
    a17: {
      id: 'a17', code: 'A17', name: '双层星壁', icon: '🔰', school: 'aegis', tier: 3, kind: 'normal',
      energyCost: 22, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '若施放时 B ≥ 40 先获 8 点基础护盾；随后无条件获 18 点基础护盾。',
    },
    a18: {
      id: 'a18', code: 'A18', name: '天衡裁光', icon: '⚖️', school: 'aegis', tier: 3, kind: 'normal',
      energyCost: 30, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 110/12 造成 230%S + 32%B 高额星辉法伤（不消耗护盾）。',
    },

    // 紫色 5 张
    a19: {
      id: 'a19', code: 'A19', name: '刻纹鳞甲', icon: '🐉', school: 'aegis', tier: 4, kind: 'normal',
      energyCost: 28, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '获 25 点基础护盾，并使本局护盾获取效率永久 +3%（上限 +24%）。',
    },
    a20: {
      id: 'a20', code: 'A20', name: '长明刻印', icon: '🔆', school: 'aegis', tier: 4, kind: 'normal',
      energyCost: 28, rechargeSec: 0, anchor: 'hitTarget', imitable: false,
      desc: '落点 105/10 造成 260%S，并使本局星辉增伤永久 +2.5%（上限 +25%）。',
    },
    a21: {
      id: 'a21', code: 'A21', name: '汐声灯', icon: '🌊', school: 'aegis', tier: 4, kind: 'normal',
      energyCost: 24, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '召 1 盏潮灵灯（跟随 10s，1s/次 260px 45%S 星辉伤）；落点 104/10 挂 2 虚弱；自身获 8 盾。',
    },
    a22: {
      id: 'a22', code: 'A22', name: '轻盈天幕', icon: '🌌', school: 'aegis', tier: 4, kind: 'charge',
      energyCost: 24, rechargeSec: 30, anchor: 'self', imitable: false,
      desc: '全局技能能耗 -50%，持续 8s。',
    },
    a23: {
      id: 'a23', code: 'A23', name: '守望者誓言', icon: '🕯️', school: 'aegis', tier: 4, kind: 'charge',
      energyCost: 18, rechargeSec: 80, anchor: 'self', imitable: false,
      desc: '每次施放使本局法术强度永久 +4（上限 +20）。',
    },

    // 橙色 4 张
    a24: {
      id: 'a24', code: 'A24', name: '五芒同辉', icon: '⭐', school: 'aegis', tier: 5, kind: 'charge',
      energyCost: 40, rechargeSec: 8, anchor: 'self', imitable: false,
      desc: '从等待队列依序调入至多 5 张白色非衍生牌至一次性临时栏，本次充能速率 ×2.5！',
    },
    a25: {
      id: 'a25', code: 'A25', name: '万色灯会', icon: '🎆', school: 'aegis', tier: 5, kind: 'charge',
      energyCost: 36, rechargeSec: 30, anchor: 'hitTarget', imitable: false,
      desc: '同一落点依次免费施放 A04 烬心灯、A10 凝霜灯、A16 鸣电灯、A21 汐声灯的影子！',
    },
    a26: {
      id: 'a26', code: 'A26', name: '远星指引', icon: '🔭', school: 'aegis', tier: 5, kind: 'charge',
      energyCost: 25, rechargeSec: 10, anchor: 'self', imitable: false,
      desc: '本局每次武器命中的攻击充能永久 +0.5（上限 +2.0）。',
    },
    a27: {
      id: 'a27', code: 'A27', name: '不落穹顶', icon: '🏛️', school: 'aegis', tier: 5, kind: 'charge',
      energyCost: 36, rechargeSec: 20, anchor: 'self', imitable: false,
      desc: '回复 50 生命，获 40 基础护盾，并获 4s 全局伤害减免 +45%。',
    },

    // ==================== 灵契流派 B01-B28 (28张) ====================
    // 白色 8 张
    b01: {
      id: 'b01', code: 'B01', name: '灰月双猎', icon: '🐺', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 18, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 60/5 造成 55%A；召出 2 台自主游走猎犬（8s，每 1s 打 22%A）。',
    },
    b02: {
      id: 'b02', code: 'B02', name: '翡翠针巢', icon: '🐝', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 21, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 70/5 挂 2 层中毒；召 3 台跟随针蜂（6s 或 5 击，1.25s 打 15%S 毒法伤）。',
    },
    b03: {
      id: 'b03', code: 'B03', name: '裂隙扑袭', icon: '🐾', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 14, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '目标受 55%A 单体扑击，再于落点 75/6 造成 120%A 并挂 2 层流血。',
    },
    b04: {
      id: 'b04', code: 'B04', name: '星痕短爪', icon: '🪝', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 8, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '低耗 8 费！落点 52/3 造成 80%A 并挂 1 层流血。',
    },
    b05: {
      id: 'b05', code: 'B05', name: '霜翅针阵', icon: '🦟', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 17, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 88/8 造成 90%A，挂 4 层冰缓与 2 层流血。',
    },
    b06: {
      id: 'b06', code: 'B06', name: '沿途拾金', icon: '🪙', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 14, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '7s 内掉金加成 +20%，磁吸拾取半径 +35px。',
    },
    b07: {
      id: 'b07', code: 'B07', name: '回谷威吓', icon: '📢', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 15, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身 96/10 造成 115%A 并挂 2 层虚弱。',
    },
    b08: {
      id: 'b08', code: 'B08', name: '四牙轮斩', icon: '🦷', school: 'summon', tier: 1, kind: 'normal',
      energyCost: 22, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身 72/6 连续攻击 4 段，每段 65%A。',
    },

    // 绿色 9 张
    b09: {
      id: 'b09', code: 'B09', name: '群心疾驰', icon: '💨', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 14, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '5s 武器攻速 +15%，在场构装体 N ≥ 2、N ≥ 4 各再 +10%（最高 +35%）。',
    },
    b10: {
      id: 'b10', code: 'B10', name: '磁甲巨灵', icon: '🤖', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 24, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '召 1 台游走甲兽（12s，每 1.3s 150px 打 65%A）；本局护甲永久 +1（上限 +6）。',
    },
    b11: {
      id: 'b11', code: 'B11', name: '苔息复苏', icon: '🌿', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 13, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '若已损血 ≥ 75% 先回 8 点；随后无条件回复 12 点生命。',
    },
    b12: {
      id: 'b12', code: 'B12', name: '断齿夹击', icon: '🗜️', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 24, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 92/10 造成 200%A；已有 ≥4 流血补 1 层，已有 ≥2 流血再补 1 层。',
    },
    b13: {
      id: 'b13', code: 'B13', name: '共狩三连', icon: '🔱', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 19, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身 84/8 造成 120%A；N ≥ 1、N ≥ 3 各追加 1 段相同攻击。',
    },
    b14: {
      id: 'b14', code: 'B14', name: '猎场回收', icon: '💰', school: 'summon', tier: 2, kind: 'charge',
      energyCost: 18, rechargeSec: 10, anchor: 'self', imitable: false,
      desc: '获得 1 金；若 N ≥ 2 为其余充能槽各补 3 能量。',
    },
    b15: {
      id: 'b15', code: 'B15', name: '朱印点杀', icon: '🎯', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 16, rechargeSec: 0, anchor: 'hitTarget', imitable: true,
      desc: '落点 78/8 造成 170%A；对流血目标额外追加 65%A（不消层数）。',
    },
    b16: {
      id: 'b16', code: 'B16', name: '猎廊突进', icon: '🏃', school: 'summon', tier: 2, kind: 'charge',
      energyCost: 22, rechargeSec: 20, anchor: 'self', imitable: false,
      desc: '自身 98/8 造成 120%A；随后 7s 武器攻速 +30%、射程 +20%。',
    },
    b17: {
      id: 'b17', code: 'B17', name: '百工校猎', icon: '📐', school: 'summon', tier: 2, kind: 'normal',
      energyCost: 17, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '本局 A +0.5（上限 +4）；N ≥ 1 另获 S +0.5（+4）；N ≥ 3 再获 A +0.25（+2）。',
    },

    // 蓝色 4 张
    b18: {
      id: 'b18', code: 'B18', name: '岩背战歌', icon: '🐻', school: 'summon', tier: 3, kind: 'normal',
      energyCost: 22, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '5s 全局伤害 +20%；若 N ≥ 3 立即获得 6 点基础护盾。',
    },
    b19: {
      id: 'b19', code: 'B19', name: '同脉超频', icon: '⏱️', school: 'summon', tier: 3, kind: 'charge',
      energyCost: 20, rechargeSec: 15, anchor: 'self', imitable: false,
      desc: '5s 全局冷却加速 +50%（武器与构装体同步加速）。',
    },
    b20: {
      id: 'b20', code: 'B20', name: '春芽芯炉', icon: '🌱', school: 'summon', tier: 3, kind: 'charge',
      energyCost: 19, rechargeSec: 30, anchor: 'self', imitable: false,
      desc: '本局每秒自动充能永久 +0.2（上限 +1.2）。',
    },
    b21: {
      id: 'b21', code: 'B21', name: '绯月猎眼', icon: '👁️', school: 'summon', tier: 3, kind: 'normal',
      energyCost: 18, rechargeSec: 0, anchor: 'self', imitable: false,
      desc: '6s 暴击率 +20%；若 N ≥ 2 暴击伤害再 +15%。',
    },

    // 紫色 3 张
    b22: {
      id: 'b22', code: 'B22', name: '曜鬃领主', icon: '🦁', school: 'summon', tier: 4, kind: 'normal',
      energyCost: 30, rechargeSec: 0, anchor: 'hitTarget', imitable: false,
      desc: '按 N ≥ 5 / N ≥ 2 与基础共召 1~3 台游走领主（10s，0.9s 打 36%A），并复制 B03、B04 各 1 次。',
    },
    b23: {
      id: 'b23', code: 'B23', name: '赤脊猎王', icon: '🔥', school: 'summon', tier: 4, kind: 'charge',
      energyCost: 28, rechargeSec: 20, anchor: 'self', imitable: false,
      desc: '自身 124/12 造成 180%A；8s 武器攻速 +55%、射程 +28%、物理强度 +35%。',
    },
    b24: {
      id: 'b24', code: 'B24', name: '沉星撼地', icon: '🌋', school: 'summon', tier: 4, kind: 'normal',
      energyCost: 34, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身 132/14 造成 260%A；流血 ≥ 4 层冻结；引爆全部流血每层 75%A！',
    },

    // 橙色 4 张
    b25: {
      id: 'b25', code: 'B25', name: '群兽回声', icon: '📯', school: 'summon', tier: 5, kind: 'charge',
      energyCost: 30, rechargeSec: 20, anchor: 'hitTarget', imitable: false,
      desc: '落点连续免费复制施放 B03 → B04 → B03 → B04 四连叠血爆发！',
    },
    b26: {
      id: 'b26', code: 'B26', name: '天钺三卫', icon: '🦖', school: 'summon', tier: 5, kind: 'charge',
      energyCost: 48, rechargeSec: 40, anchor: 'self', imitable: false,
      desc: '召出 3 台游走重装兽（22s，每 1.5s 230px 打 95%A）。',
    },
    b27: {
      id: 'b27', code: 'B27', name: '霜蹄破阵', icon: '🐎', school: 'summon', tier: 5, kind: 'charge',
      energyCost: 38, rechargeSec: 20, anchor: 'hitTarget', imitable: false,
      desc: '落点 126/14 造成 400%A 并施加冻结；5s 全局冷却 +20%、全局伤害 +25%。',
    },
    b28: {
      id: 'b28', code: 'B28', name: '星陨裂地', icon: '🌠', school: 'summon', tier: 5, kind: 'normal',
      energyCost: 42, rechargeSec: 0, anchor: 'self', imitable: true,
      desc: '自身依次引爆 65/6、105/12、145/18 三重同心圆（各 220%A），外圈挂 6 层冰缓。',
    },
  };

  // 可抽取技能池（排除衍生牌 A09）
  const DRAFTABLE_SKILL_IDS = Object.values(SKILLS)
    .filter((s) => s.kind !== 'derived')
    .map((s) => s.id);

  ASTRAL.SKILLS_DATA = {
    TIER_META,
    SCHOOLS,
    SKILLS,
    DRAFTABLE_SKILL_IDS,
  };
})(window);

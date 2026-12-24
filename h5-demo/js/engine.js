// 《代号：星界秘匣》完整 60Hz 战斗与波间整备核心引擎 (对齐 04–18 全套文档)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  const ARENA_W = 920;
  const ARENA_H = 580;
  const PORTAL_X = ARENA_W / 2;
  const PORTAL_Y = ARENA_H / 2;
  const PORTAL_RADIUS = 64;
  const PLAYER_RADIUS = 16;

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // 线段 AB 到点 P 的最短距离及最近点参数 t
  function segPointDist(ax, ay, bx, by, px, py) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return { d: Math.hypot(px - ax, py - ay), t: 0, cx: ax, cy: ay };
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    return { d: Math.hypot(px - cx, py - cy), t, cx, cy };
  }

  // 线段 AB 与圆 (cx,cy,r) 首次相交参数 t∈[0,1]，无交点返回 null (Doc 08 §5.1)
  function segCircleFirstHit(ax, ay, bx, by, cx, cy, r) {
    const fx = ax - cx;
    const fy = ay - cy;
    if (fx * fx + fy * fy <= r * r) return { t: 0, hx: ax, hy: ay };
    const dx = bx - ax;
    const dy = by - ay;
    const a = dx * dx + dy * dy;
    if (a < 1e-6) return null;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * a);
    if (t1 >= 0 && t1 <= 1) return { t: t1, hx: ax + dx * t1, hy: ay + dy * t1 };
    return null;
  }

  // 闭合扇区与圆相交判定 (Doc 08 §4)
  function circleIntersectsSector(px, py, radius, dirAngle, halfArcRad, ex, ey, er) {
    const dx = ex - px;
    const dy = ey - py;
    const d = Math.hypot(dx, dy);
    if (d <= er) return true;
    if (d > radius + er) return false;
    if (halfArcRad >= Math.PI - 0.001) return true;
    const ang = Math.atan2(dy, dx);
    let diff = Math.abs(ang - dirAngle);
    while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
    if (diff <= halfArcRad) return true;
    // 两条有限半径边线段
    const a1 = dirAngle - halfArcRad;
    const a2 = dirAngle + halfArcRad;
    const d1 = segPointDist(px, py, px + Math.cos(a1) * radius, py + Math.sin(a1) * radius, ex, ey).d;
    const d2 = segPointDist(px, py, px + Math.cos(a2) * radius, py + Math.sin(a2) * radius, ex, ey).d;
    return Math.min(d1, d2) <= er;
  }

  class GameEngine {
    constructor() {
      this.ARENA_W = ARENA_W;
      this.ARENA_H = ARENA_H;
      this.PORTAL_X = PORTAL_X;
      this.PORTAL_Y = PORTAL_Y;
      this.PORTAL_RADIUS = PORTAL_RADIUS;
      this.PLAYER_RADIUS = PLAYER_RADIUS;

      this.phase = 'idle'; // 'idle' | 'combat' | 'interwave' | 'final_loot' | 'settled'
      this.paused = false;
      this.speedMult = 1;
      this.autopilot = true;
      this.onEvent = null; // 回调供 UI 弹通知/切场景
      this.resetEmptyState();
    }

    resetEmptyState() {
      this.runId = '';
      this.rng = null;
      this.mode = 10;
      this.difficulty = 1;
      this.heroId = 'hero_astra';
      this.soulIds = [];
      this.isSandbox = false;
      this.metaSnapshot = null;

      this.wave = 1;
      this.clearedWaves = 0;
      this.combatTimeSec = 0;
      this.gold = 30;
      this.hp = 120;
      this.shield = 0;
      this.interwaveBaseHp = 120;
      this.revivesLeft = 0;
      this.draftRerollsLeft = 0;
      this.lastInterwaveHeal = 0;

      // 背包、暂存、三槽宝石
      this.bpMask = [];
      this.bpInitialUnlocked = 16;
      this.bpItems = [];
      this.stashCols = 4;
      this.stashRows = 2;
      this.stashItems = [];
      this.gemSockets = [null, null, null];
      this.nextInstSeq = 1;
      this.nextUid = 1;

      // 击杀扩格 (Doc 07 §1)
      this.expandEarned = 0;
      this.expandPending = 0;
      this.expandProgress = 0;

      // 技能队列与充能槽
      this.ownedSkills = []; // { uid, skillId }
      this.permSlots = []; // { slotId, badgeIdx, moduleInstId, inscriptionId, cardUid, energy, buffs:[] }
      this.tempSlots = []; // { slotId, fillMode, fixedSkillId, cardUid, energy, usesLeft, chargeRateMult }
      this.waitingQueue = []; // [uid]
      this.rechargingZone = []; // { uid, remaining, total }
      this.interwaveSlotSnapshot = null; // 记录整备前各槽状态

      // 经济计数
      this.removalBoughtCount = 0;
      this.removedSkillCount = 0;
      this.skipDraftCount = 0;
      this.bookBought = [0, 0, 0, 0, 0];
      this.bookBonusQuotas = [0, 0, 0, 0, 0];
      this.bookBaseQuotas = [1, 1, 1, 1, 1];
      this.freeRerollsLeft = 0;
      this.shopRerollCountWave = 0;
      this.merchantOffers = [];
      this.merchantSaleCells = [];
      this.lootList = [];
      this.secretEvent = null;

      // 永久成长、Buff、羁绊运行态
      this.growthLedger = {};
      this.growthCaps = {};
      this.activeBuffs = [];
      this.bondState = {
        aegisCastCount: 0,
        summonCastCount: 0,
        summonHitProg: 0,
        encircleCd: 0,
        gemFirstTriggered: {},
        g03KillWeight: 0,
        g04KillWeight: 0,
        g04Count: 0,
        g08Timer: 0,
        g10CastCount: 0,
        g10WaveCount: 0,
        g15Timer: 0,
        g17WaveCount: 0,
        g18Cd: 0,
        g20Timer: 0,
        g20Count: 0,
        g22KillWeight: 0,
        g23WaveKills: 0,
      };

      // 战中实体
      this.player = { x: PORTAL_X, y: PORTAL_Y, vx: 0, vy: 0, faceAngle: 0, invuln: 0, hitFlash: 0 };
      this.input = { up: false, down: false, left: false, right: false, joyX: 0, joyY: 0, interactFresh: false };
      this.enemies = [];
      this.playerProjs = [];
      this.enemyProjs = [];
      this.summons = [];
      this.drops = [];
      this.vfx = [];
      this.floatTexts = [];
      this.weaponStates = {}; // instId -> { cdProg, pulseCount }
      this.pulseCounters = {}; // accInstId -> count

      // 本关进度与传送门
      this.waveKills = 0;
      this.totalValidKills = 0;
      this.eliteKills = 0;
      this.bossKills = 0;
      this.specialKills = 0;
      this.specialProgress = 0;
      this.specialSpawnedWave = 0;
      this.respawnTimers = [];
      this.waveChestsCollected = [];
      this.portalState = 'dormant'; // 'dormant' | 'summon_ready' | 'boss_active' | 'portal_open'
      this.bossSpawnBuffer = 0;
      this.pendingBossEntity = null;
      this.deathCause = '';
      this.peakShield = 0;
      this.peakSummons = 0;
      this.clutchPortalTriggered = false;

      // 统计遥测 (Doc 18 §5.2)
      this.telemetry = this.createEmptyTelemetry();
      this.waveTelemetry = this.createEmptyTelemetry();

      // 撤销栈
      this.undoStack = [];
      this.redoStack = [];

      // 缓存派生面板
      this.derived = null;
      this.stats = Object.assign({}, ASTRAL.DATA.BASE_CHARACTER_STATS);
      this.shakeTime = 0;
      this.shakeMag = 0;
    }

    createEmptyTelemetry() {
      return {
        combatSec: 0,
        dmgBySource: {}, // key -> { name, kind, dmg }
        weaponStats: {}, // instId -> { name, attacks, chargeGen, triggers }
        autoChargeGen: 0,
        chainChargeGen: 0,
        skillCasts: {}, // skillId -> { name, casts, echoes }
      };
    }

    emit(type, data) {
      if (this.onEvent) this.onEvent(type, data);
    }

    allocInstId(prefix) {
      return `${prefix || 'it'}_${this.nextInstSeq++}`;
    }

    allocUid(prefix) {
      return `${prefix || 'u'}_${this.nextUid++}`;
    }

    // ==================== 开局初始化 (Doc 09 §4 & 14 §2) ====================
    startNewRun(opts) {
      this.resetEmptyState();
      const { DATA, GRID, SaveManager, RngHub } = ASTRAL;
      this.runId = 'run_' + Date.now() + '_' + Math.floor(Math.random() * 9999);
      this.rng = new RngHub(opts.seed || null);
      this.mode = opts.mode === 15 ? 15 : 10;
      this.difficulty = clamp(opts.difficulty || 1, 1, 5);
      this.heroId = opts.heroId || 'hero_astra';
      this.soulIds = (opts.soulIds || []).filter(Boolean).slice(0, 2);
      this.isSandbox = !!opts.isSandbox;

      const meta = SaveManager.meta;
      this.metaSnapshot = GRID.extractMetaSnapshot(meta);
      const diffCfg = DATA.DIFFICULTIES[this.difficulty - 1];
      this.bookBaseQuotas = diffCfg.bookQuotas.slice();
      this.stashCols = 4 + (this.metaSnapshot.rules.stashBonusCols || 0);
      this.revivesLeft = this.metaSnapshot.rules.extraLives || 0;
      this.draftRerollsLeft = this.metaSnapshot.rules.draftRerollsPerRun || 0;
      this.gold = (this.isSandbox ? 180 : 30) + (this.metaSnapshot.rules.startingGoldBonus || 0);

      // 主代行者背包形状与初始物品
      const hero = DATA.HEROES.find((h) => h.id === this.heroId) || DATA.HEROES[0];
      this.bpMask = hero.gridMask.map((row) => row.slice());
      this.bpInitialUnlocked = GRID.countMaskCells(this.bpMask).unlocked;

      for (const si of hero.starterItems) {
        const def = DATA.ITEMS[si.defId];
        if (!def) continue;
        const inst = {
          instanceId: this.allocInstId('it'),
          defId: si.defId,
          x: si.x,
          y: si.y,
          rot: si.rot || 0,
          paidPrice: 0,
          acquiredOrder: this.nextInstSeq,
          craftLocked: false,
          totalExp: def.category === 'gem' ? 1 : undefined,
        };
        this.bpItems.push(inst);
        if (meta && meta.codex) meta.codex.pickedItems[si.defId] = true;
      }

      // 起始 5 张卡（通用3攻2防 + 天赋改牌）
      const preview = GRID.computeStarterDeckPreview(this.heroId, this.soulIds);
      for (const sid of preview.finalDeck) {
        const uid = this.allocUid('card');
        this.ownedSkills.push({ uid, skillId: sid });
        this.waitingQueue.push(uid);
      }

      // 初始化常驻槽：基础槽Ⅰ + 背包自带槽位模块
      this.permSlots = [
        { slotId: 'slot_base_0', badgeIdx: 0, moduleInstId: null, inscriptionId: null, cardUid: null, energy: 0, buffs: [] },
      ];
      let badgeNext = 1;
      for (const inst of this.bpItems) {
        if (DATA.ITEMS[inst.defId].category === 'slotModule') {
          this.permSlots.push({
            slotId: 'slot_mod_' + inst.instanceId,
            badgeIdx: badgeNext++,
            moduleInstId: inst.instanceId,
            inscriptionId: null,
            cardUid: null,
            energy: 0,
            buffs: [],
          });
        }
      }

      // 从下往上补牌（栈索引大为下方，默认让索引0为上，最后为下；初始化按队列先后装入）
      this.fillEmptySlotsFromQueue();

      // 沙盒体验模式额外赠送起步资源
      if (this.isSandbox) {
        this.wave = 5;
        this.clearedWaves = 4;
        this.expandPending = 6;
        ['a01', 'a06', 'a15', 'b01', 'b09', 'b22'].forEach((sid) => this.addSkillToDeck(sid));
      }

      this.recalcStats();
      this.hp = this.stats.maxHp;
      this.interwaveBaseHp = this.hp;

      const s = SaveManager.settings;
      this.speedMult = s.defaultSpeed || 1;
      this.autopilot = s.defaultAutopilot !== false;

      this.startWaveCombat();
    }

    // ==================== 统计重算 ====================
    recalcStats() {
      const GRID = ASTRAL.GRID;
      const res = GRID.computeFullStats({
        heroId: this.heroId,
        soulIds: this.soulIds,
        metaSnapshot: this.metaSnapshot,
        bpItems: this.bpItems,
        stashItems: this.stashItems,
        bpMask: this.bpMask,
        gemSockets: this.gemSockets,
        ownedSkills: this.ownedSkills,
        growthLedger: this.growthLedger,
        activeBuffs: this.activeBuffs,
        runtime: {
          currentGold: this.gold,
          currentShield: this.shield,
          activeSummonCount: this.summons.length,
        },
        mode: this.mode,
      });
      this.derived = res;
      this.stats = res.stats;

      // 宝石羁绊首次激活一次性触发 (G01 +15金, G12 蓝卡3次临时栏)
      const activeIds = new Set(res.gemsRes.activeBonds.map((b) => b.id));
      for (const b of res.gemsRes.activeBonds) {
        if (ASTRAL.SaveManager.meta && ASTRAL.SaveManager.meta.codex) {
          ASTRAL.SaveManager.meta.codex.activatedGemBonds[b.id] = true;
        }
        this.tryUnlockAchievement('ach_gem_bond');
      }
      if (activeIds.has('G01') && !this.bondState.gemFirstTriggered.G01) {
        this.bondState.gemFirstTriggered.G01 = true;
        this.gold += 15;
        this.emit('toast', '💎 触发【时间淘金者】首次激活 +15 金！');
      }
      if (activeIds.has('G12') && !this.bondState.gemFirstTriggered.G12) {
        this.bondState.gemFirstTriggered.G12 = true;
        const bluePool = ASTRAL.SKILLS_DATA.DRAFTABLE_SKILL_IDS.filter((id) => ASTRAL.SKILLS_DATA.SKILLS[id].tier === 3);
        const pick = this.rng ? this.rng.get('misc').pick(bluePool) : bluePool[0];
        if (pick) {
          this.createTempSlot({ fillMode: 'fixed', fixedSkillId: pick, uses: 3, chargeRateMult: 1 });
          this.emit('toast', `💎 【真实魂魄】开启 3 次临时栏：${ASTRAL.SKILLS_DATA.SKILLS[pick].name}`);
        }
      }

      // 流派四重羁绊成就检测
      const sb = res.schoolBonds.levels;
      if (sb.aegis >= 4) this.tryUnlockAchievement('ach_aegis_t4');
      if (sb.summon >= 4) this.tryUnlockAchievement('ach_summon_t4');
      if (sb.aegis >= 4 && sb.summon >= 4) this.tryUnlockAchievement('ach_dual_school_t4');

      return res;
    }

    tryUnlockAchievement(achId) {
      if (this.isSandbox) return;
      const ach = ASTRAL.SaveManager.unlockAchievement(achId);
      if (ach) {
        this.emit('achievement', ach);
      }
    }

    // ==================== 槽位属性汇总与充能队列 ====================
    getPermSlotMods(slot) {
      const { ITEMS, REALM_INSCRIPTIONS } = ASTRAL.DATA;
      const m = {
        slotDmgPct: 0,
        slotEnergyCostPct: 0,
        multicastChancePct: 0,
        onCastChargeOthers: 0,
        slotSelfHpCostPct: 0,
        disableAutoCharge: false,
        disableAttackCharge: false,
        stasisRechargeMult: 1.0,
        cdFlatReduce: 0,
        sources: [],
      };
      // 1. 模块固有词条
      if (slot.moduleInstId) {
        const inst = this.bpItems.find((x) => x.instanceId === slot.moduleInstId);
        const def = inst && ITEMS[inst.defId];
        if (def && def.slotMods) {
          this.mergeSlotModObj(m, def.slotMods, def.name);
        }
        // 2. ★ 星标传导词条
        const starMods = this.derived && this.derived.stars.slotModsByModuleInst[slot.moduleInstId];
        if (starMods) {
          for (const sm of starMods) {
            if (typeof m[sm.stat] === 'number') m[sm.stat] += sm.value;
            m.sources.push(`★${sm.sourceName}`);
          }
        }
      }
      // 3. 秘境铭刻词条
      if (slot.inscriptionId) {
        const ins = REALM_INSCRIPTIONS.find((x) => x.id === slot.inscriptionId);
        if (ins && ins.slotMods) {
          this.mergeSlotModObj(m, ins.slotMods, `铭刻·${ins.name}`);
        }
      }
      // 4. 本槽限时增益 (A07双映镜 / A12引路星)
      for (const b of slot.buffs || []) {
        if (b.remaining <= 0) continue;
        this.mergeSlotModObj(m, b.mods, b.name);
      }
      return m;
    }

    mergeSlotModObj(target, src, label) {
      if (src.slotDmgPct) target.slotDmgPct += src.slotDmgPct;
      if (src.slotEnergyCostPct) target.slotEnergyCostPct += src.slotEnergyCostPct;
      if (src.multicastChancePct) target.multicastChancePct += src.multicastChancePct;
      if (src.onCastChargeOthers) target.onCastChargeOthers += src.onCastChargeOthers;
      if (src.slotSelfHpCostPct) target.slotSelfHpCostPct += src.slotSelfHpCostPct;
      if (src.disableAutoCharge) target.disableAutoCharge = true;
      if (src.disableAttackCharge) target.disableAttackCharge = true;
      if (src.stasisRechargeMult && src.stasisRechargeMult < target.stasisRechargeMult) {
        target.stasisRechargeMult = src.stasisRechargeMult;
      }
      if (label && !target.sources.includes(label)) target.sources.push(label);
    }

    getSkillByUid(uid) {
      return this.ownedSkills.find((c) => c.uid === uid) || null;
    }

    getSlotCardDef(slot, isTemp) {
      if (isTemp && slot.fillMode === 'fixed') {
        return ASTRAL.SKILLS_DATA.SKILLS[slot.fixedSkillId] || null;
      }
      if (!slot.cardUid) return null;
      const c = this.getSkillByUid(slot.cardUid);
      return c ? ASTRAL.SKILLS_DATA.SKILLS[c.skillId] : null;
    }

    getEffectiveEnergyCost(slot, isTemp) {
      const def = this.getSlotCardDef(slot, isTemp);
      if (!def) return 10;
      const base = def.energyCost;
      let pct = this.stats.slotEnergyCostPct || 0;
      if (!isTemp) {
        const sm = this.getPermSlotMods(slot);
        pct += sm.slotEnergyCostPct;
      }
      return Math.max(3, Math.round(base * Math.max(0.25, 1 + pct)));
    }

    getAllVisualSlots() {
      // 视觉栈：自上而下排布，常驻槽与临时栏混排；索引越大越靠下（Bottom-First）
      // 临时栏置于顶部或按创建序，为清晰与遵循04§3.2.1，统一维护 visualOrder 或直接用 [tempSlots..., permSlots...] 并在释放时将常驻槽置顶
      const list = [];
      for (const ts of this.tempSlots) list.push({ slot: ts, isTemp: true });
      for (const ps of this.permSlots) list.push({ slot: ps, isTemp: false });
      return list;
    }

    fillSlot(slot, isTemp) {
      if (isTemp) {
        if (slot.fillMode === 'fixed') return;
        if (slot.cardUid) return;
        if (slot.fillMode === 'white') {
          const idx = this.waitingQueue.findIndex((uid) => {
            const c = this.getSkillByUid(uid);
            const d = c && ASTRAL.SKILLS_DATA.SKILLS[c.skillId];
            return d && d.tier === 1 && d.kind !== 'derived';
          });
          if (idx >= 0) {
            slot.cardUid = this.waitingQueue.splice(idx, 1)[0];
            slot.energy = 0;
          }
          return;
        }
        if (this.waitingQueue.length > 0) {
          slot.cardUid = this.waitingQueue.shift();
          slot.energy = 0;
        }
        return;
      }
      if (slot.cardUid) return;
      if (this.waitingQueue.length > 0) {
        slot.cardUid = this.waitingQueue.shift();
        slot.energy = 0;
      }
    }

    fillEmptySlotsFromQueue() {
      // 从下往上补牌 (Doc 04 §3.2)
      for (let i = this.permSlots.length - 1; i >= 0; i--) {
        if (!this.permSlots[i].cardUid) this.fillSlot(this.permSlots[i], false);
      }
      for (let i = this.tempSlots.length - 1; i >= 0; i--) {
        if (this.tempSlots[i].fillMode !== 'fixed' && !this.tempSlots[i].cardUid) {
          this.fillSlot(this.tempSlots[i], true);
        }
      }
    }

    createTempSlot({ fillMode = 'queue', fixedSkillId = null, uses = 1, chargeRateMult = 1, preloadedUid = null }) {
      const ts = {
        slotId: 'tmp_' + this.nextUid++,
        fillMode,
        fixedSkillId,
        cardUid: preloadedUid || null,
        energy: 0,
        usesLeft: uses,
        chargeRateMult: chargeRateMult || 1,
      };
      if (!preloadedUid && fillMode !== 'fixed') {
        this.fillSlot(ts, true);
      }
      this.tempSlots.unshift(ts);
      if (this.tempSlots.length >= 3) this.tryUnlockAchievement('ach_temp_slots_3');
      return ts;
    }

    addSkillToDeck(skillId, isDerived = false) {
      const uid = this.allocUid(isDerived ? 'drv' : 'card');
      this.ownedSkills.push({ uid, skillId });
      this.waitingQueue.push(uid);
      this.fillEmptySlotsFromQueue();
      this.recalcStats();
      return uid;
    }

    removeSkillByUid(uid) {
      const idx = this.ownedSkills.findIndex((c) => c.uid === uid);
      if (idx < 0) return false;
      this.ownedSkills.splice(idx, 1);
      const qIdx = this.waitingQueue.indexOf(uid);
      if (qIdx >= 0) this.waitingQueue.splice(qIdx, 1);
      const rIdx = this.rechargingZone.findIndex((r) => r.uid === uid);
      if (rIdx >= 0) this.rechargingZone.splice(rIdx, 1);
      for (const ps of this.permSlots) {
        if (ps.cardUid === uid) {
          ps.cardUid = null;
          ps.energy = 0;
        }
      }
      for (const ts of this.tempSlots) {
        if (ts.cardUid === uid) {
          ts.cardUid = null;
          ts.energy = 0;
        }
      }
      this.fillEmptySlotsFromQueue();
      this.recalcStats();
      return true;
    }

    // 向活跃充能槽注入能量 (isAuto: 自动充能, isAttack: 攻击充能, isDirect: 主动回充如分辉/脉冲匣)
    chargeAllSlots(amount, kind, excludeSlotId) {
      if (amount <= 0) return 0;
      let totalAdded = 0;
      const all = this.getAllVisualSlots();
      for (const { slot, isTemp } of all) {
        if (excludeSlotId && slot.slotId === excludeSlotId) continue;
        const def = this.getSlotCardDef(slot, isTemp);
        if (!def) continue;
        const cap = this.getEffectiveEnergyCost(slot, isTemp);
        if (slot.energy >= cap) continue;

        let mult = isTemp && (kind === 'attack' || kind === 'auto') ? slot.chargeRateMult || 1 : 1;
        if (!isTemp) {
          const sm = this.getPermSlotMods(slot);
          if (kind === 'auto' && sm.disableAutoCharge) continue;
          if (kind === 'attack' && sm.disableAttackCharge) continue;
        }
        const before = slot.energy;
        slot.energy = Math.min(cap, slot.energy + amount * mult);
        totalAdded += slot.energy - before;
      }
      return totalAdded;
    }

    // ==================== 关卡开始 ====================
    startWaveCombat() {
      const { DATA } = ASTRAL;
      this.phase = 'combat';
      this.paused = false;
      this.waveKills = 0;
      this.specialProgress = 0;
      this.specialSpawnedWave = 0;
      this.respawnTimers = [];
      this.waveChestsCollected = [];
      this.enemies = [];
      this.playerProjs = [];
      this.enemyProjs = [];
      this.drops = [];
      this.vfx = [];
      this.floatTexts = [];
      this.portalState = 'dormant';
      this.bossSpawnBuffer = 0;
      this.pendingBossEntity = null;
      this.waveTelemetry = this.createEmptyTelemetry();
      this.bondState.g10WaveCount = 0;
      this.bondState.g23WaveKills = 0;

      // 清理环绕碰撞对旧怪物的临时冷却，保留跨波构装体剩余预算 (Doc 15 §4.3)
      for (const s of this.summons) {
        s.targetCds = {};
        if (s.archetype === 'roaming') {
          s.x = PORTAL_X + (Math.random() - 0.5) * 60;
          s.y = PORTAL_Y + (Math.random() - 0.5) * 60;
        }
      }

      this.player.x = PORTAL_X;
      this.player.y = PORTAL_Y;
      this.player.invuln = 0.6;
      this.player.hitFlash = 0;

      this.recalcStats();
      this.hp = clamp(this.interwaveBaseHp, 1, this.stats.maxHp);
      this.shield = Math.min(this.stats.maxHp * this.stats.shieldCapMult, Math.max(0, Math.round(this.stats.initShield)));

      // 波初构装体 / 临时栏装备与遗物触发
      const allActiveItems = this.bpItems.concat(this.stashItems.filter((x) => DATA.ITEMS[x.defId].category === 'relic'));
      for (const inst of allActiveItems) {
        const def = DATA.ITEMS[inst.defId];
        if (!def) continue;
        if (def.waveStartOrbitShield && this.bpItems.includes(inst)) {
          const cfg = def.waveStartOrbitShield;
          for (let i = 0; i < cfg.count; i++) {
            this.spawnConstruct({
              archetype: 'orbit_shield',
              sourceId: inst.defId,
              name: '星环护盾',
              icon: '🛡️',
              color: '#38bdf8',
              durationSec: cfg.durationSec,
              maxBlockCount: cfg.maxBlockCount,
              maxAbsorbDamage: cfg.maxAbsorbDamage,
              orbitRadiusPx: cfg.orbitRadiusPx,
              angularSpeed: 2.4,
              interceptRadiusPx: 14,
              maxCount: cfg.count,
            });
          }
        }
        if (def.waveStartOrbitCollision && this.bpItems.includes(inst)) {
          const cfg = def.waveStartOrbitCollision;
          for (let i = 0; i < cfg.count; i++) {
            this.spawnConstruct({
              archetype: 'orbit_collision',
              sourceId: inst.defId,
              name: '星界旋刃',
              icon: '⚙️',
              color: '#fb923c',
              durationSec: cfg.durationSec,
              maxHitCount: cfg.maxHitCount,
              maxDealtDamage: cfg.maxDealtDamage,
              orbitRadiusPx: cfg.orbitRadiusPx,
              angularSpeed: -2.8,
              hitRadiusPx: 15,
              perTargetHitCd: 0.35,
              damageSpec: { track: 'physical', stat: 'attackPower', coeff: cfg.coeff, tags: ['physical', 'direct', 'summon', 'melee'], procCoeff: 0.2 },
              maxCount: cfg.count,
            });
          }
        }
        if (def.waveStartTempSlot) {
          for (let i = 0; i < def.waveStartTempSlot.count; i++) {
            this.createTempSlot({ fillMode: 'queue', uses: def.waveStartTempSlot.uses, chargeRateMult: 1 });
          }
        }
      }

      // G21 饕餮魔王波初召唤
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G21')) {
        this.spawnConstruct({
          archetype: 'roaming',
          sourceId: 'gem_bond_G21',
          name: '饕餮构装体',
          icon: '👹',
          color: '#f59e0b',
          durationSec: 30,
          attackIntervalSec: 1.5,
          rangePx: 240,
          damageSpec: { track: 'physical', stat: 'attackPower', coeff: 1.6, tags: ['physical', 'direct', 'summon'], procCoeff: 0.25 },
        });
      }

      // 新武器从就绪开始，老武器保留进度 (Doc 08 §3.1)
      for (const inst of this.bpItems) {
        if (DATA.ITEMS[inst.defId].category === 'weapon' && !this.weaponStates[inst.instanceId]) {
          this.weaponStates[inst.instanceId] = { cdProg: 1.0 };
        }
      }

      // 首批刷怪（预留 2 格给分裂，至少刷 cap - 2 只）
      const wCfg = DATA.WAVES[this.wave - 1];
      const initialSpawn = Math.max(6, wCfg.cap - 2);
      for (let i = 0; i < initialSpawn; i++) {
        this.spawnRegularMonster();
      }

      this.recalcStats();
      this.emit('waveStart', { wave: this.wave, isBoss: !!wCfg.boss });
    }

    // ==================== 主战斗 60Hz 逻辑步 ====================
    step(rawDt) {
      if (this.phase !== 'combat' || this.paused) return;
      const dt = Math.min(0.05, rawDt) * this.speedMult;
      if (dt <= 0) return;

      this.combatTimeSec += dt;
      this.telemetry.combatSec += dt;
      this.waveTelemetry.combatSec += dt;
      if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - rawDt);

      // 1. 更新 Buff、冷却与被动周期
      this.updateTimersAndPassives(dt);

      // 2. 采样输入：处理 Boss 关召唤（仅在 summon_ready 时消费）
      let portalInteractUnused = false;
      const inPortal = dist(this.player.x, this.player.y, PORTAL_X, PORTAL_Y) <= PORTAL_RADIUS;
      if (this.input.interactFresh) {
        this.input.interactFresh = false;
        if (this.portalState === 'summon_ready' && inPortal) {
          this.triggerSummonBoss();
        } else if (this.portalState === 'portal_open' && inPortal) {
          portalInteractUnused = true;
        }
      }

      // 3. 玩家移动
      this.updatePlayerMovement(dt);

      // 4. 补怪计时与 Boss 降临缓冲
      this.updateSpawning(dt);

      // 5. 自动充能心跳（含双禁保底 1/s 渗流与静滞力场压制）
      this.updateAutoCharge(dt);

      // 6. 武器攻击、弹道推进、命中充能与 Bottom-First 点火
      this.updateWeapons(dt);
      this.updatePlayerProjectiles(dt);

      // 7. 友方四类召唤物与构装体更新
      this.updateConstructs(dt);

      // 8. 怪物异常状态 DoT
      this.updateMonsterStatuses(dt);

      // 9. 清理死亡怪物并检查传送门开启（普通关击杀达标 / Boss死亡）
      this.processDeadEnemies();
      // 若本步刚开启传送门且同帧输入了有效交互
      const inPortalNow = dist(this.player.x, this.player.y, PORTAL_X, PORTAL_Y) <= PORTAL_RADIUS;
      if (!portalInteractUnused && this.portalState === 'portal_open' && inPortalNow && this._sameFrameInteract) {
        portalInteractUnused = true;
      }
      this._sameFrameInteract = false;

      // 10. 怪物移动、蓄力预警与敌方弹幕（含环绕护盾优先拦截）
      let pendingLethal = false;
      this.updateEnemiesAndAttacks(dt);
      this.updateEnemyProjectiles(dt);
      if (this.hp <= 0) pendingLethal = true;

      // 11. 拾取掉落物（金币/宝箱）
      this.updateDrops(dt);

      // 12. 视觉 VFX 衰减
      this.updateVfx(dt);

      // 13. 终态裁定：同帧有效进门绝对优先于死亡，锁血 1 HP 且不消耗 S05！(Doc 14 §3.2)
      if (this.portalState === 'portal_open' && inPortalNow && portalInteractUnused) {
        if (pendingLethal || this.hp <= 1) {
          this.hp = Math.max(1, this.hp);
          this.clutchPortalTriggered = true;
          this.tryUnlockAchievement('ach_clutch_portal');
          this.emit('toast', '⚡ 极限逃脱 · 同帧进门锁血 1 HP！');
        }
        this.completeWavePortalExit();
        return;
      }

      if (this.hp <= 0) {
        // 检查星盘 S05 余烬不灭苏生 (Doc 16 §3.3)
        if (this.revivesLeft > 0) {
          this.revivesLeft -= 1;
          this.hp = Math.min(this.stats.maxHp, Math.max(1, Math.round(this.stats.maxHp * 0.35)));
          this.player.invuln = Math.max(this.stats.invulnDuration, 1.5);
          // 震退 140px 内非 Boss 敌人
          for (const e of this.enemies) {
            if (e.rank === 'boss') continue;
            const d = dist(this.player.x, this.player.y, e.x, e.y);
            if (d <= 140 && d > 0.1) {
              const push = 95 * (1 - e.knockbackResistPct);
              e.x = clamp(e.x + ((e.x - this.player.x) / d) * push, 24, ARENA_W - 24);
              e.y = clamp(e.y + ((e.y - this.player.y) / d) * push, 24, ARENA_H - 24);
            }
          }
          this.addVfx({ type: 'ring', x: this.player.x, y: this.player.y, r: 140, color: '#fbbf24', life: 0.45, maxLife: 0.45 });
          this.emit('toast', '🔥 余烬不灭触发！恢复 35% 生命并获得 1.5s 无敌');
          ASTRAL.Audio.portalOpen();
          return;
        }
        // 阵亡：弹出失败界面同一帧立碑保存 (Doc 17 §2.2)
        this.finishRun('defeat');
      }
    }

    // 供 UI 按钮点击或按键 F 触发交互
    requestPortalInteract() {
      if (this.phase !== 'combat' || this.paused) return false;
      const inPortal = dist(this.player.x, this.player.y, PORTAL_X, PORTAL_Y) <= PORTAL_RADIUS;
      if (!inPortal) return false;
      if (this.portalState === 'summon_ready' || this.portalState === 'portal_open') {
        this.input.interactFresh = true;
        this._sameFrameInteract = true;
        return true;
      }
      return false;
    }

    updateTimersAndPassives(dt) {
      if (this.player.invuln > 0) this.player.invuln = Math.max(0, this.player.invuln - dt);
      if (this.player.hitFlash > 0) this.player.hitFlash = Math.max(0, this.player.hitFlash - dt);
      if (this.bondState.encircleCd > 0) this.bondState.encircleCd = Math.max(0, this.bondState.encircleCd - dt);
      if (this.bondState.g18Cd > 0) this.bondState.g18Cd = Math.max(0, this.bondState.g18Cd - dt);

      // 限时 Buff 倒计时
      let dirty = false;
      for (let i = this.activeBuffs.length - 1; i >= 0; i--) {
        this.activeBuffs[i].remaining -= dt;
        if (this.activeBuffs[i].remaining <= 0) {
          this.activeBuffs.splice(i, 1);
          dirty = true;
        }
      }
      for (const ps of this.permSlots) {
        if (!ps.buffs || !ps.buffs.length) continue;
        for (let i = ps.buffs.length - 1; i >= 0; i--) {
          ps.buffs[i].remaining -= dt;
          if (ps.buffs[i].remaining <= 0) ps.buffs.splice(i, 1);
        }
      }

      // 生命回复 (非致死底线)
      if (this.stats.hpRegen !== 0) {
        if (this.stats.hpRegen > 0) {
          this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.hpRegen * dt);
        } else {
          this.hp = Math.max(1, this.hp + this.stats.hpRegen * dt);
        }
      }

      // 充能型技能回队冷却区 (Doc 04 §3.2)
      for (let i = this.rechargingZone.length - 1; i >= 0; i--) {
        this.rechargingZone[i].remaining -= dt;
        if (this.rechargingZone[i].remaining <= 0) {
          const item = this.rechargingZone.splice(i, 1)[0];
          this.waitingQueue.push(item.uid);
          this.fillEmptySlotsFromQueue();
        }
      }

      // 宝石周期羁绊 (G08, G15, G20)
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G08')) {
        const cd = ASTRAL.GRID.calcDualCooldown(10, this.stats.cdFlatReduce, this.stats.cdHastePct).tFinal;
        this.bondState.g08Timer += dt;
        if (this.bondState.g08Timer >= cd) {
          this.bondState.g08Timer -= cd;
          const cnt = this.ownedSkills.filter((c) => ASTRAL.SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived').length;
          const healAmt = Math.min(12, cnt);
          this.healPlayer(healAmt);
        }
      }
      if (activeGemIds.has('G15')) {
        const cd = ASTRAL.GRID.calcDualCooldown(8, this.stats.cdFlatReduce, this.stats.cdHastePct).tFinal;
        this.bondState.g15Timer += dt;
        if (this.bondState.g15Timer >= cd) {
          this.bondState.g15Timer -= cd;
          const cands = this.getAllVisualSlots().filter(({ slot, isTemp }) => {
            const d = this.getSlotCardDef(slot, isTemp);
            return d && slot.energy < this.getEffectiveEnergyCost(slot, isTemp);
          });
          if (cands.length) {
            const pick = this.rng.get('combat').pick(cands);
            pick.slot.energy = this.getEffectiveEnergyCost(pick.slot, pick.isTemp);
          }
        }
      }
      if (activeGemIds.has('G20')) {
        const cd = ASTRAL.GRID.calcDualCooldown(10, this.stats.cdFlatReduce, this.stats.cdHastePct).tFinal;
        this.bondState.g20Timer += dt;
        if (this.bondState.g20Timer >= cd && this.bondState.g20Count < 20) {
          this.bondState.g20Timer -= cd;
          this.bondState.g20Count++;
          this.addPermanentGrowth('attackPower', 1, 'gem_G20', 20);
          dirty = true;
        }
      }

      if (dirty) this.recalcStats();
    }

    updateAutoCharge(dt) {
      // 检查静滞力场压制 (Doc 05 §4.4)
      let damp = 0;
      for (const e of this.enemies) {
        if (!e.affixIds.includes('affix_dampener')) continue;
        if (dist(this.player.x, this.player.y, e.x, e.y) <= e.radius * 4) {
          damp = Math.max(damp, e.attack * 0.01 * e.affixScale);
        }
      }
      const effAuto = Math.max(0, this.stats.autoCharge - damp);
      const added = this.chargeAllSlots(effAuto * dt, 'auto');
      this.telemetry.autoChargeGen += added;
      this.waveTelemetry.autoChargeGen += added;

      // 单槽双禁防死锁 1/s 渗流保底 (Doc 04 §5.3)
      for (const ps of this.permSlots) {
        if (!ps.cardUid) continue;
        const sm = this.getPermSlotMods(ps);
        const autoBlocked = sm.disableAutoCharge || effAuto <= 0;
        const atkBlocked = sm.disableAttackCharge || this.stats.attackCharge <= 0;
        if (autoBlocked && atkBlocked) {
          const cap = this.getEffectiveEnergyCost(ps, false);
          if (ps.energy < cap) {
            ps.energy = Math.min(cap, ps.energy + 1.0 * dt);
          }
        }
      }
    }

    // ==================== 玩家移动与智能走位 ====================
    updatePlayerMovement(dt) {
      let mx = 0;
      let my = 0;
      if (this.input.left) mx -= 1;
      if (this.input.right) mx += 1;
      if (this.input.up) my -= 1;
      if (this.input.down) my += 1;
      if (Math.abs(this.input.joyX) > 0.05 || Math.abs(this.input.joyY) > 0.05) {
        mx = this.input.joyX;
        my = this.input.joyY;
      }

      const manual = Math.hypot(mx, my) > 0.05;
      if (!manual && this.autopilot) {
        const ai = this.computeAutopilotVector();
        mx = ai.x;
        my = ai.y;
      }

      const len = Math.hypot(mx, my);
      if (len > 0.01) {
        mx /= len;
        my /= len;
        this.player.vx = mx * this.stats.moveSpeed;
        this.player.vy = my * this.stats.moveSpeed;
        this.player.faceAngle = Math.atan2(my, mx);
      } else {
        this.player.vx = 0;
        this.player.vy = 0;
      }

      this.player.x = clamp(this.player.x + this.player.vx * dt, 24, ARENA_W - 24);
      this.player.y = clamp(this.player.y + this.player.vy * dt, 24, ARENA_H - 24);
    }

    computeAutopilotVector() {
      let vx = 0;
      let vy = 0;
      const px = this.player.x;
      const py = this.player.y;

      // 1. 躲避敌方弹幕
      for (const b of this.enemyProjs) {
        const dx = px - b.x;
        const dy = py - b.y;
        const d = Math.hypot(dx, dy);
        if (d < 120 && d > 0.1) {
          const w = (120 - d) / 120;
          vx += (dx / d) * w * 2.8;
          vy += (dy / d) * w * 2.8;
        }
      }

      // 2. 躲避蓄力预警区 & 保持安全距
      let nearestE = null;
      let nearestD = 1e9;
      for (const e of this.enemies) {
        const dx = px - e.x;
        const dy = py - e.y;
        const d = Math.hypot(dx, dy);
        if (d < nearestD) {
          nearestD = d;
          nearestE = e;
        }
        const safeR = e.radius + (e.combatType === 'melee' ? 92 : 68);
        if (d < safeR && d > 0.1) {
          const w = (safeR - d) / safeR;
          vx += (dx / d) * w * 2.6;
          vy += (dy / d) * w * 2.6;
        }
        if (e.telegraph && e.telegraph.kind === 'circle') {
          const td = dist(px, py, e.telegraph.x, e.telegraph.y);
          if (td < e.telegraph.r + 24 && td > 0.1) {
            vx += ((px - e.telegraph.x) / td) * 3.5;
            vy += ((py - e.telegraph.y) / td) * 3.5;
          }
        }
      }

      // 3. 若有近战武器则适度贴近，否则保持风筝距离
      const hasMelee = this.bpItems.some((it) => {
        const d = ASTRAL.DATA.ITEMS[it.defId];
        return d && d.weapon && d.weapon.kind === 'melee';
      });
      if (nearestE) {
        const ideal = hasMelee ? 92 : 210;
        if (nearestD > ideal + 25) {
          vx += ((nearestE.x - px) / nearestD) * 0.9;
          vy += ((nearestE.y - py) / nearestD) * 0.9;
        }
      }

      // 4. 顺路捡附近金币/宝箱
      for (const dr of this.drops) {
        const d = dist(px, py, dr.x, dr.y);
        if (d < 190 && d > 1) {
          const w = dr.kind === 'chest' ? 1.5 : 0.7;
          vx += ((dr.x - px) / d) * w;
          vy += ((dr.y - py) / d) * w;
        }
      }

      // 5. 场地边界温和回心
      if (px < 95) vx += 1.2;
      if (px > ARENA_W - 95) vx -= 1.2;
      if (py < 85) vy += 1.2;
      if (py > ARENA_H - 85) vy -= 1.2;

      return { x: vx, y: vy };
    }

    // ==================== 武器冷却与出手 (Doc 08) ====================
    getWeaponComputedStats(inst) {
      const def = ASTRAL.DATA.ITEMS[inst.defId];
      const w = def.weapon;
      const localMods = (this.derived && this.derived.stars.weaponModsByInst[inst.instanceId]) || [];
      let flatCd = this.stats.cdFlatReduce || 0;
      let haste = (this.stats.cdHastePct || 0) + (this.stats.weaponHastePct || 0);
      let rangePct = this.stats.attackRangePct || 0;
      let pierceB = this.stats.pierceBonus || 0;
      let bounceB = this.stats.bounceBonus || 0;
      let projB = this.stats.projCountBonus || 0;
      let extraAtk = 0;
      let extraCrit = 0;

      for (const m of localMods) {
        if (m.stat === 'cdFlatReduce') flatCd += m.value;
        else if (m.stat === 'weaponHastePct' || m.stat === 'cdHastePct') haste += m.value;
        else if (m.stat === 'attackRangePct') rangePct += m.value;
        else if (m.stat === 'pierceBonus') pierceB += m.value;
        else if (m.stat === 'bounceBonus') bounceB += m.value;
        else if (m.stat === 'projCountBonus') projB += m.value;
        else if (m.stat === 'attackPower') extraAtk += m.value;
        else if (m.stat === 'critRatePct') extraCrit += m.value;
      }

      const cdInfo = ASTRAL.GRID.calcDualCooldown(w.intervalSec, flatCd, haste);
      const effRange = Math.max(42, 0.5 * w.rangePx, w.rangePx * (1 + rangePct));
      return {
        def,
        w,
        cdInfo,
        effRange,
        pierce: Math.max(0, (w.pierce || 0) + pierceB),
        bounce: Math.max(0, (w.bounce || 0) + bounceB),
        projCount: Math.max(1, (w.projectileCount || 1) + projB),
        extraAtk,
        extraCrit,
      };
    }

    updateWeapons(dt) {
      const weapons = this.bpItems
        .filter((it) => ASTRAL.DATA.ITEMS[it.defId] && ASTRAL.DATA.ITEMS[it.defId].category === 'weapon')
        .sort((a, b) => (a.acquiredOrder || 0) - (b.acquiredOrder || 0));

      for (const inst of weapons) {
        if (!this.weaponStates[inst.instanceId]) this.weaponStates[inst.instanceId] = { cdProg: 1.0 };
        const st = this.weaponStates[inst.instanceId];
        const ws = this.getWeaponComputedStats(inst);
        st.cdProg = Math.min(2, st.cdProg + dt / ws.cdInfo.tFinal);

        if (st.cdProg >= 1) {
          const target = this.findNearestEnemyInRange(this.player.x, this.player.y, ws.effRange, ws.w.kind === 'ranged' ? ws.w.radiusPx || 5 : 0);
          if (!target) {
            st.cdProg = 1; // 无目标就绪等待，不攒多轮 (Doc 08 §3.1)
            continue;
          }
          st.cdProg -= 1;

          // 溢出攻速额外出手次数
          let shots = 1;
          if (ws.cdInfo.extraExpected > 0) {
            shots += Math.floor(ws.cdInfo.extraExpected);
            if (this.rng.get('combat').next() < ws.cdInfo.extraExpected % 1) shots += 1;
          }

          for (let s = 0; s < shots; s++) {
            const tgt = s === 0 ? target : this.findNearestEnemyInRange(this.player.x, this.player.y, ws.effRange, ws.w.kind === 'ranged' ? ws.w.radiusPx || 5 : 0);
            if (!tgt) break;
            this.fireWeaponAttack(inst, ws, tgt);
          }
        }
      }
    }

    findNearestEnemyInRange(ox, oy, range, extraR) {
      let best = null;
      let bestD = Infinity;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = dist(ox, oy, e.x, e.y);
        if (d <= range + e.radius + (extraR || 0)) {
          if (d < bestD - 0.001 || (Math.abs(d - bestD) <= 0.001 && (!best || e.uid < best.uid))) {
            bestD = d;
            best = e;
          }
        }
      }
      return best;
    }

    fireWeaponAttack(inst, ws, target) {
      const attackCtx = {
        attackId: this.nextUid++,
        weaponInstId: inst.instanceId,
        weaponName: ws.def.name,
        triggerBudget: Math.max(1, 1 + Math.round(this.stats.triggerBudgetBonus || 0)),
      };

      // 记录武器统计
      this.recordWeaponAttack(inst.instanceId, ws.def.name);

      // 星标监听：脉冲匣计数 (Doc 07 §3.3：出手即登记，先于命中！)
      const bindings = this.derived && this.derived.stars.pulseBindings;
      if (bindings) {
        for (const [accId, b] of Object.entries(bindings)) {
          if (b.weaponIds.includes(inst.instanceId)) {
            this.pulseCounters[accId] = (this.pulseCounters[accId] || 0) + 1;
            const accInst = this.bpItems.find((x) => x.instanceId === accId);
            const accDef = accInst && ASTRAL.DATA.ITEMS[accInst.defId];
            if (accDef && accDef.pulseTrigger && this.pulseCounters[accId] >= accDef.pulseTrigger.every) {
              this.pulseCounters[accId] -= accDef.pulseTrigger.every;
              for (const modId of b.slotModuleIds) {
                const ps = this.permSlots.find((s) => s.moduleInstId === modId);
                if (ps && ps.cardUid) {
                  const cap = this.getEffectiveEnergyCost(ps, false);
                  ps.energy = Math.min(cap, ps.energy + accDef.pulseTrigger.chargeAmount);
                }
              }
            }
          }
        }
      }

      const dir = Math.atan2(target.y - this.player.y, target.x - this.player.x);
      if (ws.w.kind === 'melee') {
        const areaMult = 1 + clamp(this.stats.areaSizePct || 0, -0.5, 2.0);
        const totalArcDeg = Math.min(360, (ws.w.arcDeg || 110) * areaMult);
        const halfRad = ((totalArcDeg * Math.PI) / 180) / 2;

        this.addVfx({
          type: 'slash',
          x: this.player.x,
          y: this.player.y,
          r: ws.effRange,
          angle: dir,
          halfArc: halfRad,
          color: ws.def.color,
          life: 0.2,
          maxLife: 0.2,
        });

        // 固定相交名单，按距离、UID 排序
        const hits = this.enemies
          .filter((e) => !e.dead && circleIntersectsSector(this.player.x, this.player.y, ws.effRange, dir, halfRad, e.x, e.y, e.radius))
          .sort((a, b) => {
            const da = dist(this.player.x, this.player.y, a.x, a.y);
            const db = dist(this.player.x, this.player.y, b.x, b.y);
            return da !== db ? da - db : a.uid - b.uid;
          });

        for (const e of hits) {
          if (e.dead) continue;
          this.resolveWeaponHit(attackCtx, ws, e, e.x, e.y, dir);
        }
      } else {
        const n = ws.projCount;
        const spreadRad = ((ws.w.spreadDeg || 12.6) * Math.PI) / 180;
        const speed = (ws.w.speedPxSec || 500) * (1 + clamp(this.stats.projSpeedPct || 0, -0.4, 2.0));
        for (let i = 0; i < n; i++) {
          const ang = dir + (i - (n - 1) / 2) * spreadRad;
          this.playerProjs.push({
            id: this.nextUid++,
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            speed,
            remainDist: ws.effRange,
            radius: ws.w.radiusPx || 5,
            pierce: ws.pierce,
            bounce: ws.bounce,
            bounceRange: ws.w.bounceRangePx || 260,
            hitSet: new Set(),
            color: ws.def.color,
            attackCtx,
            ws,
          });
        }
      }
    }

    updatePlayerProjectiles(dt) {
      for (let i = this.playerProjs.length - 1; i >= 0; i--) {
        const p = this.playerProjs[i];
        let stepRem = Math.min(p.remainDist, p.speed * dt);
        let alive = true;
        let guard = 0;

        while (alive && stepRem > 0.01 && guard < 8) {
          guard++;
          const dirX = p.vx / p.speed;
          const dirY = p.vy / p.speed;
          const nx = p.x + dirX * stepRem;
          const ny = p.y + dirY * stepRem;

          // 找沿线段最先接触的未命中敌人
          let bestE = null;
          let bestHit = null;
          for (const e of this.enemies) {
            if (e.dead || p.hitSet.has(e.uid)) continue;
            const hit = segCircleFirstHit(p.x, p.y, nx, ny, e.x, e.y, e.radius + p.radius);
            if (hit) {
              if (!bestHit || hit.t < bestHit.t - 1e-4 || (Math.abs(hit.t - bestHit.t) <= 1e-4 && e.uid < bestE.uid)) {
                bestHit = hit;
                bestE = e;
              }
            }
          }

          if (!bestHit) {
            p.x = nx;
            p.y = ny;
            p.remainDist -= stepRem;
            stepRem = 0;
            if (p.remainDist <= 0.1 || p.x < 0 || p.x > ARENA_W || p.y < 0 || p.y > ARENA_H) {
              alive = false;
            }
          } else {
            const moved = bestHit.t * stepRem;
            p.x = bestHit.hx;
            p.y = bestHit.hy;
            p.remainDist -= moved;
            stepRem -= moved;
            p.hitSet.add(bestE.uid);

            const hitAngle = Math.atan2(p.vy, p.vx);
            this.resolveWeaponHit(p.attackCtx, p.ws, bestE, p.x, p.y, hitAngle);

            // 先穿透，后弹射 (Doc 08 §5.2)
            if (p.pierce > 0) {
              p.pierce -= 1;
            } else if (p.bounce > 0) {
              let nextTgt = null;
              let nextD = Infinity;
              for (const cand of this.enemies) {
                if (cand.dead || p.hitSet.has(cand.uid)) continue;
                const cd = dist(p.x, p.y, cand.x, cand.y);
                if (cd <= p.bounceRange && (cd < nextD || (cd === nextD && cand.uid < nextTgt.uid))) {
                  nextD = cd;
                  nextTgt = cand;
                }
              }
              if (nextTgt) {
                p.bounce -= 1;
                const na = Math.atan2(nextTgt.y - p.y, nextTgt.x - p.x);
                p.vx = Math.cos(na) * p.speed;
                p.vy = Math.sin(na) * p.speed;
                p.remainDist = p.bounceRange;
              } else {
                alive = false;
              }
            } else {
              alive = false;
            }
          }
        }
        if (!alive) this.playerProjs.splice(i, 1);
      }
    }

    // 武器命中严格三步：① 武器伤 → ② 全槽同步攻击充能 → ③ 若 triggerBudget > 0 点火最下方满能槽 (Doc 04 §3.1)
    resolveWeaponHit(attackCtx, ws, enemy, hitX, hitY, dir) {
      const dmgSpec = ws.w.damage;
      let baseRaw = 0;
      for (const sc of dmgSpec.scalings) {
        const val = (this.stats[sc.stat] || 0) + (sc.stat === 'attackPower' ? ws.extraAtk : 0);
        baseRaw += val * sc.coeff;
      }

      const dmg = ASTRAL.GRID.calcDamage({
        stats: this.stats,
        baseRaw,
        damageTrack: dmgSpec.damageTrack,
        tags: dmgSpec.extraTags,
        target: enemy,
        canCrit: true,
        rng: this.rng.get('combat'),
        extraCritRate: ws.extraCrit,
      });

      this.applyDamageToEnemy(enemy, dmg.amount, {
        isCrit: dmg.isCrit,
        damageTrack: dmg.damageTrack,
        sourceKey: 'wpn:' + attackCtx.weaponInstId,
        sourceName: attackCtx.weaponName,
        sourceKind: 'weapon',
        procCoeff: dmgSpec.procCoeff,
        isDirect: true,
        knockbackPx: ws.w.knockbackPx || 0,
        kbAngle: dir,
      });

      // 命中回血
      if (this.stats.lifeOnHit > 0) {
        this.healPlayer(this.stats.lifeOnHit * (dmgSpec.procCoeff || 1));
      }

      // 宝石羁绊 G19 无上仲裁官 (8% * procCoeff)
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G19') && this.rng.get('combat').next() < 0.08 * (dmgSpec.procCoeff || 1)) {
        this.dealAoEDamage(hitX, hitY, 96, 8, this.stats.attackPower * 1.8, 'physical', ['physical', 'direct', 'aoe'], {
          sourceKey: 'bond:G19',
          sourceName: '无上仲裁官',
          sourceKind: 'bond',
          canCrit: false,
          procCoeff: 0,
        });
      }

      // ② 全槽同步注入攻击充能
      const added = this.chargeAllSlots(this.stats.attackCharge, 'attack');
      this.recordWeaponCharge(attackCtx.weaponInstId, added);

      // ③ 检查点火配额并释放最下方满能槽 (Bottom-First!)
      if (attackCtx.triggerBudget > 0) {
        const fired = this.tryFireBottomReadySlot(hitX, hitY, enemy, attackCtx);
        if (fired) {
          attackCtx.triggerBudget -= 1;
          this.recordWeaponTrigger(attackCtx.weaponInstId);
        }
      }
    }

    // ==================== Bottom-First 槽位点火与 57 技能执行 ====================
    tryFireBottomReadySlot(hitX, hitY, hitEnemy, attackCtx) {
      const all = this.getAllVisualSlots();
      let chosen = null;
      // 自下而上找第一个满能槽（数组末尾为视觉最下方！）
      for (let i = all.length - 1; i >= 0; i--) {
        const entry = all[i];
        const def = this.getSlotCardDef(entry.slot, entry.isTemp);
        if (!def) continue;
        const cap = this.getEffectiveEnergyCost(entry.slot, entry.isTemp);
        if (entry.slot.energy >= cap - 1e-4) {
          chosen = entry;
          break;
        }
      }
      if (!chosen) return false;

      const { slot, isTemp } = chosen;
      const def = this.getSlotCardDef(slot, isTemp);
      const cardUid = slot.cardUid;
      const sm = isTemp ? null : this.getPermSlotMods(slot);

      // 计算本槽独立增伤（含孤星刻刀极简增伤）
      const nonDerivedCount = this.ownedSkills.filter((c) => ASTRAL.SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived').length;
      const moreList = [];
      if (this.stats.loneDeckMoreDmgPct > 0 && nonDerivedCount < 6) {
        moreList.push(this.stats.loneDeckMoreDmgPct * (6 - nonDerivedCount));
      }

      // 血契槽自损（非致死保底 1 HP）
      if (sm && sm.slotSelfHpCostPct > 0) {
        const cost = Math.max(1, Math.round(this.hp * sm.slotSelfHpCostPct));
        this.hp = Math.max(1, this.hp - cost);
      }
      if (this.stats.lifeOnCast > 0) this.healPlayer(this.stats.lifeOnCast);

      // 记录施法统计与图鉴
      this.recordSkillCast(def.id, def.name, false);
      if (ASTRAL.SaveManager.meta && ASTRAL.SaveManager.meta.codex) {
        ASTRAL.SaveManager.meta.codex.skillCasts[def.id] = (ASTRAL.SaveManager.meta.codex.skillCasts[def.id] || 0) + 1;
      }

      ASTRAL.Audio.cast(false);

      // 触发流派原卡施法羁绊 (先引光，再本体与日冕)
      const sb = this.derived.schoolBonds.levels;
      if (def.school === 'aegis' && sb.aegis >= 1) {
        this.grantShield(4);
      }

      // 执行技能本体
      this.executeSkillEffect(def, {
        hitX,
        hitY,
        hitEnemy,
        slot,
        isTemp,
        slotDmgPct: sm ? sm.slotDmgPct : 0,
        moreList,
        isShadow: false,
      });

      // 星盾四重 日冕 (每第 3 次星盾原卡点火)
      if (def.school === 'aegis') {
        this.bondState.aegisCastCount += 1;
        if (sb.aegis >= 4 && this.bondState.aegisCastCount % 3 === 0) {
          const base = this.stats.spellPower * 1.5 + this.shield * 0.6;
          this.dealAoEDamage(hitX, hitY, 120, 12, base, 'magic', ['magic', 'astral', 'direct', 'aoe'], {
            sourceKey: 'bond:corona',
            sourceName: '星盾Ⅳ·日冕',
            sourceKind: 'bond',
            canCrit: false,
            procCoeff: 0,
            color: '#fde047',
          });
        }
      }

      // 灵契一重 引伴 (每第 2 次灵契原卡点火)
      if (def.school === 'summon') {
        this.bondState.summonCastCount += 1;
        if (sb.summon >= 1 && this.bondState.summonCastCount % 2 === 0) {
          this.spawnConstruct({
            archetype: 'follow_ranged',
            sourceId: 'bond_scout',
            name: '巡猎萤',
            icon: '✨',
            color: '#4ade80',
            durationSec: 6,
            attackIntervalSec: 1.2,
            rangePx: 260,
            damageSpec: { track: 'physical', stat: 'attackPower', coeff: 0.45, tags: ['physical', 'direct', 'summon', 'projectile'], procCoeff: 0.25 },
          });
        }
      }

      // 宝石羁绊 G10 贪婪时间 (每第 6 次点火得 1~3 金，每波上限 5 次)
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G10')) {
        this.bondState.g10CastCount += 1;
        if (this.bondState.g10CastCount % 6 === 0 && this.bondState.g10WaveCount < 5) {
          this.bondState.g10WaveCount += 1;
          const gain = Math.min(3, 1 + Math.floor(nonDerivedCount / 5));
          this.gold += gain;
        }
      }

      // 连锁蓄能槽回充其余槽位
      if (sm && sm.onCastChargeOthers > 0) {
        const added = this.chargeAllSlots(sm.onCastChargeOthers, 'direct', slot.slotId);
        this.telemetry.chainChargeGen += added;
        this.waveTelemetry.chainChargeGen += added;
      }

      // 多重施法套娃回响 (仅可模仿牌，上限 5 层，不耗能、不滚槽)
      if (def.imitable) {
        const mc = (this.stats.multicastChancePct || 0) + (sm ? sm.multicastChancePct : 0);
        if (mc > 0) {
          let echoes = Math.floor(mc);
          if (this.rng.get('combat').next() < mc % 1) echoes += 1;
          echoes = Math.min(5, echoes);
          for (let e = 0; e < echoes; e++) {
            this.recordSkillCast(def.id, def.name, true);
            ASTRAL.Audio.cast(true);
            this.executeSkillEffect(def, {
              hitX,
              hitY,
              hitEnemy,
              slot,
              isTemp,
              slotDmgPct: sm ? sm.slotDmgPct : 0,
              moreList,
              isShadow: true,
            });
          }
        }
      }

      // 释放后槽位滚动与卡牌去向 (Doc 04 §3.2)
      const stasisMult = sm ? sm.stasisRechargeMult : 1.0;
      slot.energy = 0;

      if (isTemp) {
        slot.usesLeft -= 1;
        if (slot.fillMode !== 'fixed' && cardUid) {
          slot.cardUid = null;
          this.returnCardAfterCast(cardUid, def, 1.0);
        }
        const tIdx = this.tempSlots.indexOf(slot);
        if (slot.usesLeft <= 0) {
          if (tIdx >= 0) this.tempSlots.splice(tIdx, 1);
        } else {
          if (tIdx >= 0) {
            this.tempSlots.splice(tIdx, 1);
            this.tempSlots.unshift(slot);
          }
          this.fillSlot(slot, true);
        }
      } else {
        slot.cardUid = null;
        if (cardUid) this.returnCardAfterCast(cardUid, def, stasisMult);
        // 携带槽号与附魔滑回栈顶 (index 0)
        const pIdx = this.permSlots.indexOf(slot);
        if (pIdx >= 0) {
          this.permSlots.splice(pIdx, 1);
          this.permSlots.unshift(slot);
        }
        this.fillEmptySlotsFromQueue();
      }

      this.emit('slotFired', { slotId: slot.slotId, skillName: def.name, isTemp });
      return true;
    }

    returnCardAfterCast(cardUid, def, stasisMult) {
      if (def.kind === 'derived') {
        const idx = this.ownedSkills.findIndex((c) => c.uid === cardUid);
        if (idx >= 0) this.ownedSkills.splice(idx, 1);
      } else if (def.kind === 'charge' && def.rechargeSec > 0) {
        const haste = (this.stats.cdHastePct || 0) + (this.stats.skillRechargeHastePct || 0);
        const cd = ASTRAL.GRID.calcDualCooldown(def.rechargeSec, this.stats.cdFlatReduce, haste, stasisMult).tFinal;
        this.rechargingZone.push({ uid: cardUid, remaining: cd, total: cd });
      } else {
        this.waitingQueue.push(cardUid);
      }
    }

    // ==================== 全 57 张技能精确效果分发 ====================
    executeSkillEffect(def, ctx) {
      const S = this.stats.spellPower;
      const A = this.stats.attackPower;
      const B = this.shield;
      const N = this.summons.length;
      const px = this.player.x;
      const py = this.player.y;
      const hx = ctx.hitX;
      const hy = ctx.hitY;
      const areaMult = 1 + clamp(this.stats.areaSizePct || 0, -0.5, 2.0);
      const baseOpt = {
        sourceKey: 'sk:' + def.id,
        sourceName: def.name,
        sourceKind: 'skill',
        slotDmgPct: ctx.isShadow ? 0 : ctx.slotDmgPct,
        moreList: ctx.moreList,
        canCrit: true,
        procCoeff: 0.5,
      };

      const id = def.id;

      // --- 通用白卡 ---
      if (id === 'c01') {
        this.dealAoEDamage(hx, hy, 48 * areaMult, 1, A * 1.2, 'physical', ['skill', 'physical', 'direct'], Object.assign({}, baseOpt, { procCoeff: 1, color: '#e2e8f0' }));
        return;
      }
      if (id === 'c02') {
        this.grantShield(8);
        return;
      }

      // --- 星盾 A01-A27 ---
      if (id === 'a01') {
        const hits = this.dealAoEDamage(hx, hy, 60 * areaMult, 4, S * 0.9, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#fde047' }));
        if (B >= 8) {
          for (const e of hits) {
            if (!e.dead) {
              const d2 = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: S * 0.5, damageTrack: 'magic', tags: ['skill', 'magic', 'astral', 'direct', 'aoe'], target: e, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
              this.applyDamageToEnemy(e, d2.amount, Object.assign({}, baseOpt, { isCrit: d2.isCrit, damageTrack: 'magic', procCoeff: 0.25, isDirect: true }));
            }
          }
        }
        return;
      }
      if (id === 'a02') {
        this.healPlayer(10);
        this.addBuff('a02_auto', '回光泉', 4, [{ stat: 'autoCharge', op: 'flat', value: 0.8 }]);
        return;
      }
      if (id === 'a03') {
        this.grantShield(12);
        return;
      }
      if (id === 'a04') {
        this.spawnConstruct({
          archetype: 'follow_ranged', sourceId: 'a04', name: '烬心灯', icon: '🏮', color: '#f97316',
          durationSec: 8, attackIntervalSec: 1.25, rangePx: 240,
          damageSpec: { track: 'magic', stat: 'spellPower', coeff: 0.3, tags: ['skill', 'magic', 'fire', 'direct', 'summon'], procCoeff: 0.25 },
        });
        this.applyStatusAoE(hx, hy, 72 * areaMult, 5, 'burn', 1);
        return;
      }
      if (id === 'a05') {
        const amt = B >= 20 ? 6 : 4;
        const added = this.chargeAllSlots(amt, 'direct', ctx.slot.slotId);
        this.telemetry.chainChargeGen += added;
        this.waveTelemetry.chainChargeGen += added;
        this.grantShield(4);
        return;
      }
      if (id === 'a06') {
        this.dealAoEDamage(hx, hy, 76 * areaMult, 6, S * 1.25 + B * 0.16, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#fbbf24' }));
        return;
      }
      if (id === 'a07') {
        // 本槽增益：临时栏施放则随机强化 1 个常驻栏！(Doc 04 §3.2.1)
        const targetSlot = ctx.isTemp ? this.rng.get('combat').pick(this.permSlots) : ctx.slot;
        if (targetSlot) {
          this.addSlotBuff(targetSlot, 'a07_echo', '双映镜', 6, { multicastChancePct: 1.0 });
          if (ctx.isTemp) this.emit('tempBuffRedirect', { targetSlotId: targetSlot.slotId, buffName: '双映镜' });
        }
        return;
      }
      if (id === 'a08') {
        this.addSkillToDeck('a09', true);
        this.addSkillToDeck('a09', true);
        return;
      }
      if (id === 'a09') {
        this.dealAoEDamage(hx, hy, 75 * areaMult, 6, S * 1.7, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#facc15' }));
        return;
      }
      if (id === 'a10') {
        this.spawnConstruct({
          archetype: 'follow_ranged', sourceId: 'a10', name: '凝霜灯', icon: '❄️', color: '#38bdf8',
          durationSec: 8, attackIntervalSec: 1.2, rangePx: 240,
          damageSpec: { track: 'magic', stat: 'spellPower', coeff: 0.4, tags: ['skill', 'magic', 'frost', 'direct', 'summon'], procCoeff: 0.25 },
        });
        this.applyStatusAoE(hx, hy, 80 * areaMult, 6, 'chill', 3);
        return;
      }
      if (id === 'a11') {
        this.healPlayer(18);
        this.addBuff('a11_armor', '银辉浴', 6, [{ stat: 'armor', op: 'flat', value: 20 }]);
        return;
      }
      if (id === 'a12') {
        const targetSlot = ctx.isTemp ? this.rng.get('combat').pick(this.permSlots) : ctx.slot;
        if (targetSlot) {
          this.addSlotBuff(targetSlot, 'a12_cost', '引路星', 5, { slotEnergyCostPct: -0.45 });
          if (ctx.isTemp) this.emit('tempBuffRedirect', { targetSlotId: targetSlot.slotId, buffName: '引路星' });
        }
        return;
      }
      if (id === 'a13') {
        for (let k = 0; k < 3; k++) {
          this.dealAoEDamage(hx, hy, 70 * areaMult, 6, S * 0.65, 'magic', ['skill', 'magic', 'fire', 'direct', 'aoe'], Object.assign({}, baseOpt, { procCoeff: 0.2, color: '#fb7185' }));
        }
        return;
      }
      if (id === 'a14') {
        const targets = this.dealAoEDamage(px, py, 130 * areaMult, 8, S * 1.25, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#e879f9' }));
        for (const e of targets) {
          if (e.dead) continue;
          if (e.statuses.burn && e.statuses.burn.stacks > 0) {
            const st = e.statuses.burn.stacks;
            delete e.statuses.burn;
            const d = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: S * 0.5 * st, damageTrack: 'magic', tags: ['skill', 'magic', 'fire', 'direct', 'aoe'], target: e, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
            this.applyDamageToEnemy(e, d.amount, Object.assign({}, baseOpt, { isCrit: d.isCrit, damageTrack: 'magic', procCoeff: 0.25, isDirect: true }));
          }
          if (!e.dead && e.statuses.chill && e.statuses.chill.stacks > 0) this.applyStatus(e, 'chill', 4);
          if (!e.dead && e.statuses.shock && e.statuses.shock.stacks > 0) {
            const d = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: S * 0.8, damageTrack: 'magic', tags: ['skill', 'magic', 'lightning', 'direct', 'aoe'], target: e, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
            this.applyDamageToEnemy(e, d.amount, Object.assign({}, baseOpt, { isCrit: d.isCrit, damageTrack: 'magic', procCoeff: 0.25, isDirect: true }));
          }
          if (!e.dead && e.statuses.weak && e.statuses.weak.stacks > 0) this.applyStatus(e, 'vulnerable', 1);
        }
        return;
      }
      if (id === 'a15') {
        // 列阵共振：开 1~3 个一次性临时栏
        let sameCost = 0;
        for (const uid of this.waitingQueue) {
          const c = this.getSkillByUid(uid);
          if (c && ASTRAL.SKILLS_DATA.SKILLS[c.skillId].energyCost === 24) sameCost++;
        }
        const openCount = Math.min(3, 1 + sameCost);
        for (let i = 0; i < openCount; i++) {
          this.createTempSlot({ fillMode: 'queue', uses: 1, chargeRateMult: 1 });
        }
        return;
      }
      if (id === 'a16') {
        this.spawnConstruct({
          archetype: 'follow_ranged', sourceId: 'a16', name: '鸣电灯', icon: '⚡', color: '#facc15',
          durationSec: 10, attackIntervalSec: 1.0, rangePx: 260,
          damageSpec: { track: 'magic', stat: 'spellPower', coeff: 0.45, tags: ['skill', 'magic', 'lightning', 'direct', 'summon'], procCoeff: 0.25 },
        });
        this.applyStatusAoE(hx, hy, 92 * areaMult, 8, 'shock', 2);
        return;
      }
      if (id === 'a17') {
        if (B >= 40) this.grantShield(8);
        this.grantShield(18);
        return;
      }
      if (id === 'a18') {
        this.dealAoEDamage(hx, hy, 110 * areaMult, 12, S * 2.3 + B * 0.32, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#fef08a' }));
        return;
      }
      if (id === 'a19') {
        this.grantShield(25);
        this.addPermanentGrowth('shieldGainPct', 0.03, 'sk_a19', 0.24);
        return;
      }
      if (id === 'a20') {
        this.dealAoEDamage(hx, hy, 105 * areaMult, 10, S * 2.6, 'magic', ['skill', 'magic', 'astral', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#fde047' }));
        this.addPermanentGrowth('astralDmgPct', 0.025, 'sk_a20', 0.25);
        return;
      }
      if (id === 'a21') {
        this.spawnConstruct({
          archetype: 'follow_ranged', sourceId: 'a21', name: '汐声灯', icon: '🌊', color: '#67e8f9',
          durationSec: 10, attackIntervalSec: 1.0, rangePx: 260,
          damageSpec: { track: 'magic', stat: 'spellPower', coeff: 0.45, tags: ['skill', 'magic', 'astral', 'direct', 'summon'], procCoeff: 0.25 },
        });
        this.applyStatusAoE(hx, hy, 104 * areaMult, 10, 'weak', 2);
        this.grantShield(8);
        return;
      }
      if (id === 'a22') {
        this.addBuff('a22_cost', '轻盈天幕', 8, [{ stat: 'slotEnergyCostPct', op: 'flat', value: -0.5 }]);
        return;
      }
      if (id === 'a23') {
        this.addPermanentGrowth('spellPower', 4, 'sk_a23', 20);
        return;
      }
      if (id === 'a24') {
        // 五芒同辉：调入至多 5 张白色非衍生牌，×2.5 充能速率
        const whiteUids = [];
        for (let i = 0; i < this.waitingQueue.length && whiteUids.length < 5; i++) {
          const uid = this.waitingQueue[i];
          const c = this.getSkillByUid(uid);
          const d = c && ASTRAL.SKILLS_DATA.SKILLS[c.skillId];
          if (d && d.tier === 1 && d.kind !== 'derived') whiteUids.push(uid);
        }
        for (const uid of whiteUids) {
          const qi = this.waitingQueue.indexOf(uid);
          if (qi >= 0) this.waitingQueue.splice(qi, 1);
          this.createTempSlot({ fillMode: 'white', uses: 1, chargeRateMult: 2.5, preloadedUid: uid });
        }
        return;
      }
      if (id === 'a25') {
        ['a04', 'a10', 'a16', 'a21'].forEach((lid) => {
          this.executeSkillEffect(ASTRAL.SKILLS_DATA.SKILLS[lid], Object.assign({}, ctx, { isShadow: true, slotDmgPct: 0 }));
        });
        return;
      }
      if (id === 'a26') {
        this.addPermanentGrowth('attackCharge', 0.5, 'sk_a26', 2.0);
        return;
      }
      if (id === 'a27') {
        this.healPlayer(50);
        this.grantShield(40);
        this.addBuff('a27_dr', '不落穹顶', 4, [{ stat: 'damageReductionPct', op: 'flat', value: 0.45 }]);
        return;
      }

      // --- 灵契 B01-B28 ---
      if (id === 'b01') {
        this.dealAoEDamage(hx, hy, 60 * areaMult, 5, A * 0.55, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#34d399' }));
        for (let i = 0; i < 2; i++) {
          this.spawnConstruct({
            archetype: 'roaming', sourceId: 'b01', name: '灰月猎犬', icon: '🐺', color: '#4ade80',
            x: hx, y: hy, durationSec: 8, attackIntervalSec: 1.0, rangePx: 140,
            damageSpec: { track: 'physical', stat: 'attackPower', coeff: 0.22, tags: ['skill', 'physical', 'direct', 'summon'], procCoeff: 0.2 },
          });
        }
        return;
      }
      if (id === 'b02') {
        this.applyStatusAoE(hx, hy, 70 * areaMult, 5, 'poison', 2);
        for (let i = 0; i < 3; i++) {
          this.spawnConstruct({
            archetype: 'follow_ranged', sourceId: 'b02', name: '翡翠针蜂', icon: '🐝', color: '#22c55e',
            durationSec: 6, maxAttackCount: 5, attackIntervalSec: 1.25, rangePx: 210,
            damageSpec: { track: 'magic', stat: 'spellPower', coeff: 0.15, tags: ['skill', 'magic', 'venom', 'direct', 'summon'], procCoeff: 0.2 },
          });
        }
        return;
      }
      if (id === 'b03') {
        if (ctx.hitEnemy && !ctx.hitEnemy.dead) {
          const d1 = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: A * 0.55, damageTrack: 'physical', tags: ['skill', 'physical', 'direct'], target: ctx.hitEnemy, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
          this.applyDamageToEnemy(ctx.hitEnemy, d1.amount, Object.assign({}, baseOpt, { isCrit: d1.isCrit, damageTrack: 'physical', isDirect: true }));
        }
        const hits = this.dealAoEDamage(hx, hy, 75 * areaMult, 6, A * 1.2, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#fb7185' }));
        hits.forEach((e) => this.applyStatus(e, 'bleed', 2));
        return;
      }
      if (id === 'b04') {
        const hits = this.dealAoEDamage(hx, hy, 52 * areaMult, 3, A * 0.8, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#f87171' }));
        hits.forEach((e) => this.applyStatus(e, 'bleed', 1));
        return;
      }
      if (id === 'b05') {
        const hits = this.dealAoEDamage(hx, hy, 88 * areaMult, 8, A * 0.9, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#67e8f9' }));
        hits.forEach((e) => {
          this.applyStatus(e, 'chill', 4);
          this.applyStatus(e, 'bleed', 2);
        });
        return;
      }
      if (id === 'b06') {
        this.addBuff('b06_gold', '沿途拾金', 7, [
          { stat: 'goldGainPct', op: 'flat', value: 0.2 },
          { stat: 'pickupRadius', op: 'flat', value: 35 },
        ]);
        return;
      }
      if (id === 'b07') {
        const hits = this.dealAoEDamage(px, py, 96 * areaMult, 10, A * 1.15, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#f97316' }));
        hits.forEach((e) => this.applyStatus(e, 'weak', 2));
        return;
      }
      if (id === 'b08') {
        for (let k = 0; k < 4; k++) {
          this.dealAoEDamage(px, py, 72 * areaMult, 6, A * 0.65, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { procCoeff: 0.25, color: '#fb7185' }));
        }
        return;
      }
      if (id === 'b09') {
        let bonus = 0.15 + (N >= 2 ? 0.1 : 0) + (N >= 4 ? 0.1 : 0);
        this.addBuff('b09_haste', '群心疾驰', 5, [{ stat: 'weaponHastePct', op: 'flat', value: bonus }]);
        return;
      }
      if (id === 'b10') {
        this.spawnConstruct({
          archetype: 'roaming', sourceId: 'b10', name: '磁甲巨灵', icon: '🤖', color: '#38bdf8',
          x: px, y: py, durationSec: 12, attackIntervalSec: 1.3, rangePx: 150,
          damageSpec: { track: 'physical', stat: 'attackPower', coeff: 0.65, tags: ['skill', 'physical', 'direct', 'summon'], procCoeff: 0.2 },
        });
        this.addPermanentGrowth('armor', 1, 'sk_b10', 6);
        return;
      }
      if (id === 'b11') {
        if ((this.stats.maxHp - this.hp) / Math.max(1, this.stats.maxHp) >= 0.75) this.healPlayer(8);
        this.healPlayer(12);
        return;
      }
      if (id === 'b12') {
        const hits = this.dealAoEDamage(hx, hy, 92 * areaMult, 10, A * 2.0, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#f87171' }));
        for (const e of hits) {
          if (e.dead || !e.statuses.bleed) continue;
          const st = e.statuses.bleed.stacks;
          if (st >= 4) this.applyStatus(e, 'bleed', 1);
          if (st >= 2) this.applyStatus(e, 'bleed', 1);
        }
        return;
      }
      if (id === 'b13') {
        const segs = 1 + (N >= 1 ? 1 : 0) + (N >= 3 ? 1 : 0);
        for (let k = 0; k < segs; k++) {
          this.dealAoEDamage(px, py, 84 * areaMult, 8, A * 1.2, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { procCoeff: 0.33, color: '#34d399' }));
        }
        return;
      }
      if (id === 'b14') {
        this.gold += 1;
        if (N >= 2) {
          const added = this.chargeAllSlots(3, 'direct', ctx.slot.slotId);
          this.telemetry.chainChargeGen += added;
          this.waveTelemetry.chainChargeGen += added;
        }
        return;
      }
      if (id === 'b15') {
        const hits = this.dealAoEDamage(hx, hy, 78 * areaMult, 8, A * 1.7, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#ef4444' }));
        for (const e of hits) {
          if (!e.dead && e.statuses.bleed && e.statuses.bleed.stacks > 0) {
            const d = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: A * 0.65, damageTrack: 'physical', tags: ['skill', 'physical', 'direct', 'aoe'], target: e, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
            this.applyDamageToEnemy(e, d.amount, Object.assign({}, baseOpt, { isCrit: d.isCrit, damageTrack: 'physical', isDirect: true }));
          }
        }
        return;
      }
      if (id === 'b16') {
        this.dealAoEDamage(px, py, 98 * areaMult, 8, A * 1.2, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#4ade80' }));
        this.addBuff('b16_rush', '猎廊突进', 7, [
          { stat: 'weaponHastePct', op: 'flat', value: 0.3 },
          { stat: 'attackRangePct', op: 'flat', value: 0.2 },
        ]);
        return;
      }
      if (id === 'b17') {
        this.addPermanentGrowth('attackPower', 0.5, 'sk_b17_a1', 4);
        if (N >= 1) this.addPermanentGrowth('spellPower', 0.5, 'sk_b17_s', 4);
        if (N >= 3) this.addPermanentGrowth('attackPower', 0.25, 'sk_b17_a2', 2);
        return;
      }
      if (id === 'b18') {
        this.addBuff('b18_song', '岩背战歌', 5, [{ stat: 'allDmgPct', op: 'flat', value: 0.2 }]);
        if (N >= 3) this.grantShield(6);
        return;
      }
      if (id === 'b19') {
        this.addBuff('b19_cd', '同脉超频', 5, [{ stat: 'cdHastePct', op: 'flat', value: 0.5 }]);
        return;
      }
      if (id === 'b20') {
        this.addPermanentGrowth('autoCharge', 0.2, 'sk_b20', 1.2);
        return;
      }
      if (id === 'b21') {
        const mods = [{ stat: 'critRatePct', op: 'flat', value: 0.2 }];
        if (N >= 2) mods.push({ stat: 'critDmgPct', op: 'flat', value: 0.15 });
        this.addBuff('b21_eye', '绯月猎眼', 6, mods);
        return;
      }
      if (id === 'b22') {
        const cnt = 1 + (N >= 2 ? 1 : 0) + (N >= 5 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          this.spawnConstruct({
            archetype: 'roaming', sourceId: 'b22', name: '曜鬃领主', icon: '🦁', color: '#fbbf24',
            x: hx, y: hy, durationSec: 10, attackIntervalSec: 0.9, rangePx: 180,
            damageSpec: { track: 'physical', stat: 'attackPower', coeff: 0.36, tags: ['skill', 'physical', 'direct', 'summon'], procCoeff: 0.2 },
          });
        }
        this.executeSkillEffect(ASTRAL.SKILLS_DATA.SKILLS.b03, Object.assign({}, ctx, { isShadow: true, slotDmgPct: 0 }));
        this.executeSkillEffect(ASTRAL.SKILLS_DATA.SKILLS.b04, Object.assign({}, ctx, { isShadow: true, slotDmgPct: 0 }));
        return;
      }
      if (id === 'b23') {
        this.dealAoEDamage(px, py, 124 * areaMult, 12, A * 1.8, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#f97316' }));
        this.addBuff('b23_king', '赤脊猎王', 8, [
          { stat: 'weaponHastePct', op: 'flat', value: 0.55 },
          { stat: 'attackRangePct', op: 'flat', value: 0.28 },
          { stat: 'attackPower', op: 'incPct', value: 0.35 },
        ]);
        return;
      }
      if (id === 'b24') {
        const hits = this.dealAoEDamage(px, py, 132 * areaMult, 14, A * 2.6, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#ef4444' }));
        for (const e of hits) {
          if (e.dead) continue;
          const bStacks = e.statuses.bleed ? e.statuses.bleed.stacks : 0;
          if (bStacks >= 4) this.applyStatus(e, 'freeze', 1);
          if (bStacks > 0) {
            delete e.statuses.bleed;
            const d = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: A * 0.75 * bStacks, damageTrack: 'physical', tags: ['skill', 'physical', 'direct', 'aoe'], target: e, slotDmgPct: baseOpt.slotDmgPct, moreList: baseOpt.moreList, rng: this.rng.get('combat') });
            this.applyDamageToEnemy(e, d.amount, Object.assign({}, baseOpt, { isCrit: d.isCrit, damageTrack: 'physical', isDirect: true }));
          }
        }
        return;
      }
      if (id === 'b25') {
        ['b03', 'b04', 'b03', 'b04'].forEach((sid) => {
          this.executeSkillEffect(ASTRAL.SKILLS_DATA.SKILLS[sid], Object.assign({}, ctx, { isShadow: true, slotDmgPct: 0 }));
        });
        return;
      }
      if (id === 'b26') {
        for (let i = 0; i < 3; i++) {
          this.spawnConstruct({
            archetype: 'roaming', sourceId: 'b26', name: '天钺重装兽', icon: '🦖', color: '#f97316',
            x: px, y: py, durationSec: 22, attackIntervalSec: 1.5, rangePx: 230,
            damageSpec: { track: 'physical', stat: 'attackPower', coeff: 0.95, tags: ['skill', 'physical', 'direct', 'summon'], procCoeff: 0.2 },
          });
        }
        return;
      }
      if (id === 'b27') {
        const hits = this.dealAoEDamage(hx, hy, 126 * areaMult, 14, A * 4.0, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { color: '#60a5fa' }));
        hits.forEach((e) => this.applyStatus(e, 'freeze', 1));
        this.addBuff('b27_stamp', '霜蹄破阵', 5, [
          { stat: 'cdHastePct', op: 'flat', value: 0.2 },
          { stat: 'allDmgPct', op: 'flat', value: 0.25 },
        ]);
        return;
      }
      if (id === 'b28') {
        [
          { r: 65, lim: 6 },
          { r: 105, lim: 12 },
          { r: 145, lim: 18 },
        ].forEach((ring) => {
          const hits = this.dealAoEDamage(px, py, ring.r * areaMult, ring.lim, A * 2.2, 'physical', ['skill', 'physical', 'direct', 'aoe'], Object.assign({}, baseOpt, { procCoeff: 0.33, color: '#fb923c' }));
          if (ring.r === 145) hits.forEach((e) => this.applyStatus(e, 'chill', 6));
        });
      }
    }

    // ==================== 四类召唤物与构装体 (Doc 15) ====================
    spawnConstruct(cfg) {
      // 检查是否定义了单技能上限 (未定义则无限召唤!)
      if (typeof cfg.maxCount === 'number' && cfg.maxCount > 0) {
        const kEff = Math.max(1, Math.round(cfg.maxCount + (this.stats.maxSummonCapBonus || 0)));
        const group = this.summons.filter((s) => s.sourceId === cfg.sourceId);
        while (group.length >= kEff) {
          const oldest = group.shift();
          const idx = this.summons.indexOf(oldest);
          if (idx >= 0) this.summons.splice(idx, 1);
        }
      }
      // 极端性能安全阀 256 (Doc 15 §2.3)
      if (this.summons.length >= 256) this.summons.shift();

      const durMult = Math.max(0.3, 1 + (this.stats.summonDurationPct || 0));
      const toughMult = Math.max(0.3, 1 + (this.stats.summonToughnessPct || 0));
      const totalDur = cfg.durationSec ? cfg.durationSec * durMult : null;
      const totalAbsorb = cfg.maxAbsorbDamage ? cfg.maxAbsorbDamage * toughMult : null;

      const ang = (this.summons.length * 1.618) % (Math.PI * 2);
      const sx = cfg.x != null ? cfg.x + Math.cos(ang) * 24 : this.player.x + Math.cos(ang) * 32;
      const sy = cfg.y != null ? cfg.y + Math.sin(ang) * 24 : this.player.y + Math.sin(ang) * 32;

      const entity = {
        uid: this.nextUid++,
        archetype: cfg.archetype,
        sourceId: cfg.sourceId,
        name: cfg.name,
        icon: cfg.icon || '❖',
        color: cfg.color || '#38bdf8',
        x: clamp(sx, 20, ARENA_W - 20),
        y: clamp(sy, 20, ARENA_H - 20),
        prevX: sx,
        prevY: sy,
        remainingSec: totalDur,
        maxSec: totalDur,
        remainingAttacks: cfg.maxAttackCount != null ? cfg.maxAttackCount : null,
        maxAttacks: cfg.maxAttackCount != null ? cfg.maxAttackCount : null,
        remainingBlocks: cfg.maxBlockCount != null ? cfg.maxBlockCount : null,
        maxBlocks: cfg.maxBlockCount != null ? cfg.maxBlockCount : null,
        remainingAbsorb: totalAbsorb,
        maxAbsorb: totalAbsorb,
        remainingHits: cfg.maxHitCount != null ? cfg.maxHitCount : null,
        maxHits: cfg.maxHitCount != null ? cfg.maxHitCount : null,
        remainingDealt: cfg.maxDealtDamage != null ? cfg.maxDealtDamage : null,
        maxDealt: cfg.maxDealtDamage != null ? cfg.maxDealtDamage : null,
        attackIntervalSec: cfg.attackIntervalSec || 1.2,
        cdProg: 1.0,
        rangePx: cfg.rangePx || 160,
        orbitRadiusPx: cfg.orbitRadiusPx || 64,
        angularSpeed: cfg.angularSpeed || 2.4,
        orbitPhase: ang,
        interceptRadiusPx: cfg.interceptRadiusPx || 14,
        hitRadiusPx: cfg.hitRadiusPx || 14,
        perTargetHitCd: cfg.perTargetHitCd || 0.35,
        targetCds: {},
        damageSpec: cfg.damageSpec || null,
      };
      this.summons.push(entity);

      if (this.summons.length > this.peakSummons) {
        this.peakSummons = this.summons.length;
        if (this.peakSummons >= 8) this.tryUnlockAchievement('ach_summon_8');
      }
      return entity;
    }

    updateConstructs(dt) {
      // 均分环绕轨道相位 (Doc 15 §3.3 & §3.4)
      const orbitGroups = {};
      for (const s of this.summons) {
        if (s.archetype === 'orbit_shield' || s.archetype === 'orbit_collision' || s.archetype === 'follow_ranged') {
          const gKey = s.archetype + ':' + s.orbitRadiusPx;
          orbitGroups[gKey] = orbitGroups[gKey] || [];
          orbitGroups[gKey].push(s);
        }
      }

      for (const list of Object.values(orbitGroups)) {
        const base = (this.combatTimeSec * list[0].angularSpeed) % (Math.PI * 2);
        const step = (Math.PI * 2) / Math.max(1, list.length);
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          s.prevX = s.x;
          s.prevY = s.y;
          const r = s.archetype === 'follow_ranged' ? 56 : s.orbitRadiusPx;
          const a = base + i * step;
          s.x = this.player.x + Math.cos(a) * r;
          s.y = this.player.y + Math.sin(a) * r;
        }
      }

      for (let i = this.summons.length - 1; i >= 0; i--) {
        const s = this.summons[i];
        let expired = false;

        if (s.remainingSec != null) {
          s.remainingSec -= dt;
          if (s.remainingSec <= 0) expired = true;
        }

        if (!expired && s.archetype === 'roaming') {
          const target = this.findNearestEnemyInRange(s.x, s.y, 1600, 0);
          if (target) {
            const d = dist(s.x, s.y, target.x, target.y);
            const atkDist = Math.min(s.rangePx, 44);
            if (d > atkDist + target.radius) {
              const spd = Math.max(180, this.stats.moveSpeed * 1.15);
              s.x = clamp(s.x + ((target.x - s.x) / d) * spd * dt, 16, ARENA_W - 16);
              s.y = clamp(s.y + ((target.y - s.y) / d) * spd * dt, 16, ARENA_H - 16);
            }
          } else {
            // 空场回拢玩家周围
            const dp = dist(s.x, s.y, this.player.x, this.player.y);
            if (dp > 65) {
              s.x += ((this.player.x - s.x) / dp) * 180 * dt;
              s.y += ((this.player.y - s.y) / dp) * 180 * dt;
            }
          }
          // 周期攻击
          const cd = ASTRAL.GRID.calcDualCooldown(s.attackIntervalSec, this.stats.cdFlatReduce, this.stats.cdHastePct).tFinal;
          s.cdProg = Math.min(1, s.cdProg + dt / cd);
          if (s.cdProg >= 1) {
            const tgt = this.findNearestEnemyInRange(s.x, s.y, s.rangePx, 0);
            if (tgt) {
              s.cdProg = 0;
              this.fireConstructAttack(s, tgt);
            }
          }
        } else if (!expired && s.archetype === 'follow_ranged') {
          const cd = ASTRAL.GRID.calcDualCooldown(s.attackIntervalSec, this.stats.cdFlatReduce, this.stats.cdHastePct).tFinal;
          s.cdProg = Math.min(1, s.cdProg + dt / cd);
          if (s.cdProg >= 1) {
            const tgt = this.findNearestEnemyInRange(s.x, s.y, s.rangePx, 0);
            if (tgt) {
              s.cdProg = 0;
              this.fireConstructAttack(s, tgt);
              if (s.remainingAttacks != null) {
                s.remainingAttacks -= 1;
                if (s.remainingAttacks <= 0) expired = true;
              }
            }
          }
        } else if (!expired && s.archetype === 'orbit_collision') {
          for (const k of Object.keys(s.targetCds)) {
            s.targetCds[k] -= dt;
            if (s.targetCds[k] <= 0) delete s.targetCds[k];
          }
          const cands = this.enemies
            .filter((e) => !e.dead && !s.targetCds[e.uid])
            .sort((a, b) => a.uid - b.uid);
          for (const e of cands) {
            const hit = segCircleFirstHit(s.prevX, s.prevY, s.x, s.y, e.x, e.y, e.radius + s.hitRadiusPx);
            if (!hit) continue;
            s.targetCds[e.uid] = s.perTargetHitCd;
            const dealt = this.fireConstructAttack(s, e);
            if (s.remainingHits != null) {
              s.remainingHits -= 1;
              if (s.remainingHits <= 0) { expired = true; break; }
            }
            if (s.remainingDealt != null) {
              s.remainingDealt -= dealt;
              if (s.remainingDealt <= 0) { expired = true; break; }
            }
          }
        }

        if (expired) {
          this.summons.splice(i, 1);
        }
      }
    }

    fireConstructAttack(s, target) {
      const ds = s.damageSpec;
      if (!ds) return 0;
      const baseRaw = (this.stats[ds.stat] || 20) * ds.coeff;
      const dmg = ASTRAL.GRID.calcDamage({
        stats: this.stats,
        baseRaw,
        damageTrack: ds.track,
        tags: ds.tags,
        target,
        slotDmgPct: 0, // 构装体不继承槽伤 (Doc 15 §1.2)
        canCrit: true,
        rng: this.rng.get('combat'),
        isSummon: true,
      });

      this.addVfx({ type: 'beam', x1: s.x, y1: s.y, x2: target.x, y2: target.y, color: s.color, life: 0.14, maxLife: 0.14 });
      const effectiveDealt = this.applyDamageToEnemy(target, dmg.amount, {
        isCrit: dmg.isCrit,
        damageTrack: ds.track,
        sourceKey: 'sum:' + s.sourceId,
        sourceName: s.name,
        sourceKind: 'summon',
        procCoeff: ds.procCoeff || 0.25,
        isDirect: true,
      });

      // 灵契四重 合围进度 (Doc 11 §5)
      if (effectiveDealt > 0 && this.derived.schoolBonds.levels.summon >= 4) {
        this.bondState.summonHitProg += ds.procCoeff || 0.25;
        if (this.bondState.summonHitProg >= 4) {
          this.bondState.summonHitProg -= 4;
          if (this.bondState.encircleCd <= 0) {
            this.bondState.encircleCd = 1.0;
            this.applyStatusAoE(target.x, target.y, 96, 8, 'vulnerable', 1);
            this.dealAoEDamage(target.x, target.y, 96, 8, this.stats.attackPower * 2.4, 'physical', ['physical', 'direct', 'aoe'], {
              sourceKey: 'bond:encircle',
              sourceName: '灵契Ⅳ·合围',
              sourceKind: 'bond',
              canCrit: false,
              procCoeff: 0,
              color: '#4ade80',
            });
          }
        }
      }
      return effectiveDealt;
    }

    // ==================== 怪物生成、词条、预警与 AI (Doc 10 & 05 §4) ====================
    getDifficultyMetrics() {
      const tMin = this.combatTimeSec / 60;
      const d = this.difficulty;
      const D = d + tMin / 5;
      const s = tMin + 5 * (d - 1);
      const x = s / (s + 15);
      const eliteChance = 0.01 + 0.06 * x;
      const affixK = 1 + 0.35 * (D - 1);
      return { tMin, D, x, eliteChance, affixK };
    }

    getUnlockedAffixPool() {
      const pool = [];
      for (let w = 0; w < this.wave; w++) {
        for (const a of ASTRAL.DATA.WAVES[w].unlockAffixes || []) {
          if (!pool.includes(a)) pool.push(a);
        }
      }
      return pool;
    }

    rollAffixes(rank, combatType, isSplit) {
      const rng = this.rng.get('affix');
      const { x } = this.getDifficultyMetrics();
      let base1, max1, base2, max2, base3, max3;
      if (rank === 'normal') {
        base1 = 0.06; max1 = 0.3; base2 = 0.01; max2 = 0.09; base3 = 0.002; max3 = 0.018;
      } else if (rank === 'boss') {
        base1 = 0.7; max1 = 0.98; base2 = 0.35; max2 = 0.75; base3 = 0.1; max3 = 0.4;
      } else {
        base1 = 0.3; max1 = 0.7; base2 = 0.08; max2 = 0.32; base3 = 0.02; max3 = 0.1;
      }
      const p1 = base1 + (max1 - base1) * x;
      const p2 = base2 + (max2 - base2) * x;
      const p3 = base3 + (max3 - base3) * x;
      const u = rng.next();
      let count = 0;
      if (u < p3) count = 3;
      else if (u < p2) count = 2;
      else if (u < p1) count = 1;

      const allPool = this.getUnlockedAffixPool().filter((aid) => {
        const def = ASTRAL.DATA.MONSTER_AFFIXES[aid];
        if (!def) return false;
        if (def.eliteBossOnly && rank !== 'elite' && rank !== 'boss') return false;
        if (isSplit && aid === 'affix_splitter') return false;
        if ((rank === 'normal' || rank === 'special') && combatType === 'melee' && def.type === 'skill' && aid !== 'affix_dash') return false;
        return true;
      });

      const chosen = [];
      const avail = allPool.slice();
      for (let i = 0; i < count && avail.length > 0; i++) {
        const pick = rng.pick(avail);
        chosen.push(pick);
        avail.splice(avail.indexOf(pick), 1);
      }
      return chosen;
    }

    spawnRegularMonster() {
      const rng = this.rng.get('combat');
      const { eliteChance } = this.getDifficultyMetrics();
      const isElite = rng.next() < eliteChance;
      const isRanged = rng.next() < (this.wave >= 2 ? 0.3 : 0.18);
      this.spawnMonster({
        rank: isElite ? 'elite' : 'normal',
        combatType: isRanged ? 'ranged' : 'melee',
      });
    }

    spawnSpecialMonster() {
      const rng = this.rng.get('combat');
      const types = ['stat', 'book', 'itemChest', 'relicChest'];
      const rewardType = rng.pick(types);
      const isRanged = rng.next() < 0.4;
      const m = this.spawnMonster({
        rank: 'special',
        combatType: isRanged ? 'ranged' : 'melee',
        rewardType,
      });
      const names = { stat: '秘仪属性怪', book: '残卷技能书怪', itemChest: '行商宝箱怪', relicChest: '星界遗物怪' };
      this.emit('toast', `✨ 金色【${names[rewardType]}】出现！击败获取专属奖励！`);
      return m;
    }

    spawnMonster(opts) {
      const rng = this.rng.get('combat');
      const { DATA } = ASTRAL;
      const wCfg = DATA.WAVES[this.wave - 1];
      const diffCfg = DATA.DIFFICULTIES[this.difficulty - 1];
      const { tMin, affixK } = this.getDifficultyMetrics();

      const rank = opts.rank || 'normal';
      const combatType = opts.combatType || 'melee';
      const isSplit = !!opts.isSplit;

      // 场地边缘生成
      let sx, sy;
      if (opts.x != null) {
        sx = opts.x;
        sy = opts.y;
      } else {
        const edge = rng.int(0, 3);
        if (edge === 0) { sx = rng.range(30, ARENA_W - 30); sy = 20; }
        else if (edge === 1) { sx = ARENA_W - 20; sy = rng.range(30, ARENA_H - 30); }
        else if (edge === 2) { sx = rng.range(30, ARENA_W - 30); sy = ARENA_H - 20; }
        else { sx = 20; sy = rng.range(30, ARENA_H - 30); }
      }

      // 模板基准值 (Doc 05 §4.1)
      let baseHp = combatType === 'ranged' ? 46 : 62;
      let baseAtk = combatType === 'ranged' ? 9 : 11;
      let radius = combatType === 'ranged' ? 14 : 15;
      let speed = combatType === 'ranged' ? 78 : 88;
      let kbRes = 0.1;
      let tenacity = 0;
      let immuneHardCC = false;
      let goldDrop = rng.int(2, 4);
      let killWeight = 1;

      if (rank === 'elite') {
        baseHp = 340;
        baseAtk = 22;
        radius = 27;
        speed = 86;
        kbRes = 0.65;
        tenacity = 0.4;
        goldDrop = rng.int(25, 40);
        killWeight = 5;
      } else if (rank === 'boss') {
        baseHp = 1450;
        baseAtk = 34;
        radius = 40;
        speed = 76;
        kbRes = 0.96;
        tenacity = 0.8;
        immuneHardCC = true;
        goldDrop = rng.int(80, 120);
        killWeight = 15;
      } else if (rank === 'special') {
        baseHp = 220;
        baseAtk = 14;
        radius = 20;
        speed = 112;
        kbRes = 0.3;
        goldDrop = rng.int(3, 5);
        killWeight = 0;
      }

      const hpTime = 1 + 0.04 * tMin;
      const atkTime = 1 + 0.02 * tMin;
      let H0 = opts.overrideHp0 != null ? opts.overrideHp0 : baseHp * wCfg.hpMult * diffCfg.hpMult * hpTime;
      let A0 = baseAtk * wCfg.atkMult * diffCfg.atkMult * atkTime;

      const affixIds = this.rollAffixes(rank, combatType, isSplit);
      const K = affixK;

      // 结算属性词条 (Doc 05 §4.4)
      let hpAdd = 0;
      let atkAdd = 0;
      let armor = rank === 'elite' ? 20 : rank === 'boss' ? 35 : 0;
      let mr = rank === 'elite' ? 20 : rank === 'boss' ? 35 : 0;
      let spdAdd = 0;
      let radAdd = 0;
      let kbRedSum = 0;
      let tenRedSum = 0;
      let basicCdMult = 1;

      for (const aid of affixIds) {
        if (ASTRAL.SaveManager.meta && ASTRAL.SaveManager.meta.codex) {
          ASTRAL.SaveManager.meta.codex.seenAffixes[aid] = true;
        }
        if (aid === 'affix_stout') hpAdd += H0 * 0.15 * K;
        if (aid === 'affix_light_armor') armor += A0 * 0.5 * K;
        if (aid === 'affix_fleet') spdAdd += speed * 0.1 * K;
        if (aid === 'affix_might') atkAdd += A0 * 0.5 * K;
        if (aid === 'affix_armored') { armor += A0 * 2.0 * K; hpAdd += H0 * 0.25 * K; kbRedSum += 0.4; }
        if (aid === 'affix_arcane_veil') { mr += A0 * 2.0 * K; hpAdd += H0 * 0.25 * K; }
        if (aid === 'affix_haste') { spdAdd += speed * 0.35 * K; basicCdMult = 1 / (1 + 0.3 * K); }
        if (aid === 'affix_colossus') { hpAdd += H0 * 0.8 * K; radAdd += radius * 0.3 * K; tenRedSum += 0.5; kbRedSum += 0.6; }
      }

      const maxHp = Math.max(10, Math.round(H0 + hpAdd));
      const attack = Math.max(2, +(A0 + atkAdd).toFixed(1));
      const finalRadius = Math.min(64, radius + radAdd);
      const finalSpeed = speed + spdAdd;
      const finalKbRes = Math.min(1, kbRes + (1 - kbRes) * Math.min(1, kbRedSum * K));
      const finalTen = Math.min(0.95, tenacity + (1 - tenacity) * Math.min(1, tenRedSum * K));
      let maxShield = 0;
      if (affixIds.includes('affix_phase_shield')) maxShield = Math.round(maxHp * 2.0 * K);

      // 主动技能轮转列表（Boss 阶段招式在前，随机词条技能在后）
      const activeSkills = [];
      if (rank === 'boss') {
        const phaseSkills = combatType === 'melee'
          ? ['affix_quake', 'affix_dash', 'affix_star_cut']
          : ['affix_starfall', 'affix_quake', 'affix_star_cut'];
        phaseSkills.forEach((sid, idx) => {
          activeSkills.push({ id: sid, cd: 0, unlocked: idx === 0, phaseIdx: idx });
        });
      }
      for (const aid of affixIds) {
        const def = DATA.MONSTER_AFFIXES[aid];
        if (def && def.type === 'skill' && !activeSkills.some((x) => x.id === aid)) {
          activeSkills.push({ id: aid, cd: 0, unlocked: true });
        }
      }

      const enemy = {
        uid: this.nextUid++,
        rank,
        combatType,
        isSplit,
        rewardType: opts.rewardType || null,
        name: opts.name || (rank === 'boss' ? wCfg.bossName : rank === 'elite' ? '秘境精英' : rank === 'special' ? '特殊奖励怪' : combatType === 'ranged' ? '星蚀射手' : '星蚀行者'),
        x: sx,
        y: sy,
        radius: finalRadius,
        hp: maxHp,
        maxHp,
        shield: maxShield,
        maxShield,
        shieldDelay: 0,
        armor: Math.round(armor),
        magicResist: Math.round(mr),
        attack,
        moveSpeed: finalSpeed,
        knockbackResistPct: finalKbRes,
        ccTenacityPct: finalTen,
        immuneHardCC,
        goldDrop: isSplit ? 0 : goldDrop,
        killCreditWeight: isSplit ? 0 : killWeight,
        affixIds,
        affixScale: K,
        basicCdMult,
        activeSkills,
        skillCursor: 0,
        lastUsedSkill: false,
        basicCd: 0.8,
        globalActionCd: 0.4,
        contactCd: 0,
        thornsCd: 0,
        telegraph: null, // { kind, windup, elapsed, ... }
        statuses: {},
        ccHistory: [],
        ccImmuneTimer: 0,
        damageTakenPct: 0,
        hitFlash: 0,
        dead: false,
        getDebuffKindCount() {
          return Object.keys(this.statuses).length;
        },
      };

      this.enemies.push(enemy);
      return enemy;
    }

    // 首领关中央主动召唤 Boss (Doc 14 §3.1)
    triggerSummonBoss() {
      const wCfg = ASTRAL.DATA.WAVES[this.wave - 1];
      if (!wCfg || !wCfg.boss) return;
      this.portalState = 'boss_active';
      this.bossSpawnBuffer = 0.8; // 0.8s 降临预警缓冲防贴脸秒伤
      ASTRAL.Audio.bossSpawn();
      this.emit('toast', `⚠️ 首领【${wCfg.bossName}】正在中央传送门降临！`);
    }

    updateSpawning(dt) {
      // Boss 降临缓冲倒计时
      if (this.bossSpawnBuffer > 0) {
        this.bossSpawnBuffer -= dt;
        if (this.bossSpawnBuffer <= 0) {
          this.bossSpawnBuffer = 0;
          const wCfg = ASTRAL.DATA.WAVES[this.wave - 1];
          this.spawnMonster({
            rank: 'boss',
            combatType: wCfg.boss,
            name: wCfg.bossName,
            x: PORTAL_X,
            y: PORTAL_Y,
          });
        }
      }

      // 常规怪独立 0.5s 补位计时 (Doc 10 §5.1)
      const wCfg = ASTRAL.DATA.WAVES[this.wave - 1];
      for (let i = this.respawnTimers.length - 1; i >= 0; i--) {
        this.respawnTimers[i] -= dt;
        if (this.respawnTimers[i] <= 0) {
          this.respawnTimers.splice(i, 1);
          const regularCount = this.enemies.filter((e) => !e.dead && e.rank !== 'special').length;
          if (regularCount < wCfg.cap) {
            this.spawnRegularMonster();
          }
        }
      }
    }

    updateEnemiesAndAttacks(dt) {
      const px = this.player.x;
      const py = this.player.y;

      for (const e of this.enemies) {
        if (e.dead) continue;
        if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
        if (e.contactCd > 0) e.contactCd = Math.max(0, e.contactCd - dt);
        if (e.thornsCd > 0) e.thornsCd = Math.max(0, e.thornsCd - dt);
        if (e.basicCd > 0) e.basicCd = Math.max(0, e.basicCd - dt);
        if (e.globalActionCd > 0) e.globalActionCd = Math.max(0, e.globalActionCd - dt);
        if (e.ccImmuneTimer > 0) e.ccImmuneTimer = Math.max(0, e.ccImmuneTimer - dt);
        for (const sk of e.activeSkills) {
          if (sk.cd > 0) sk.cd = Math.max(0, sk.cd - dt);
        }

        // Boss 60% / 30% 阶段解锁 (Doc 10 §5.3)
        if (e.rank === 'boss') {
          const ratio = e.hp / Math.max(1, e.maxHp);
          if (ratio <= 0.6 && e.activeSkills[1]) e.activeSkills[1].unlocked = true;
          if (ratio <= 0.3 && e.activeSkills[2]) e.activeSkills[2].unlocked = true;
        }

        // 相位护盾脱战 3.5s 回盾
        if (e.maxShield > 0 && e.shield < e.maxShield) {
          e.shieldDelay += dt;
          if (e.shieldDelay >= 3.5) {
            e.shield = Math.min(e.maxShield, e.shield + e.maxShield * 0.25 * dt);
          }
        }

        // 硬控冻结
        const isFrozen = !!(e.statuses.freeze && e.statuses.freeze.remaining > 0);
        if (isFrozen) {
          e.telegraph = null;
          continue;
        }

        const chillStacks = e.statuses.chill ? e.statuses.chill.stacks : 0;
        const speedMult = Math.max(0.25, 1 - chillStacks * 0.05);
        const curSpeed = e.moveSpeed * speedMult;

        // 正在蓄力/执行技能预警
        if (e.telegraph) {
          const tg = e.telegraph;
          tg.elapsed += dt;

          // 远程弹幕蓄力期间保持向预计发射点移动
          if (tg.kind === 'barrage') {
            const left = Math.max(0.01, tg.windup - tg.elapsed);
            e.x = clamp(e.x + ((tg.launchX - e.x) / left) * Math.min(left, dt), 20, ARENA_W - 20);
            e.y = clamp(e.y + ((tg.launchY - e.y) / left) * Math.min(left, dt), 20, ARENA_H - 20);
          }

          if (tg.elapsed >= tg.windup) {
            this.resolveEnemyTelegraph(e, tg);
            e.telegraph = null;
            e.globalActionCd = 0.5;
          }
        } else {
          // 正常移动 AI
          const dx = px - e.x;
          const dy = py - e.y;
          const d = Math.hypot(dx, dy) || 0.001;

          if (e.rank === 'special') {
            // 特殊怪逃离玩家，靠边沿边跑
            let fx = -dx / d;
            let fy = -dy / d;
            if (e.x < 60) fx += 1.2;
            if (e.x > ARENA_W - 60) fx -= 1.2;
            if (e.y < 60) fy += 1.2;
            if (e.y > ARENA_H - 60) fy -= 1.2;
            const fl = Math.hypot(fx, fy) || 1;
            e.x = clamp(e.x + (fx / fl) * curSpeed * dt, 22, ARENA_W - 22);
            e.y = clamp(e.y + (fy / fl) * curSpeed * dt, 22, ARENA_H - 22);
          } else if (e.combatType === 'ranged') {
            if (d > 290) {
              e.x += (dx / d) * curSpeed * dt;
              e.y += (dy / d) * curSpeed * dt;
            } else if (d < 150) {
              e.x -= (dx / d) * curSpeed * 0.7 * dt;
              e.y -= (dy / d) * curSpeed * 0.7 * dt;
            } else {
              // 侧移绕行
              const sign = e.uid % 2 === 0 ? 1 : -1;
              e.x += (-dy / d) * sign * curSpeed * 0.65 * dt;
              e.y += (dx / d) * sign * curSpeed * 0.65 * dt;
            }
            e.x = clamp(e.x, 22, ARENA_W - 22);
            e.y = clamp(e.y, 22, ARENA_H - 22);
          } else {
            e.x = clamp(e.x + (dx / d) * curSpeed * dt, 22, ARENA_W - 22);
            e.y = clamp(e.y + (dy / d) * curSpeed * dt, 22, ARENA_H - 22);
          }

          // 选招逻辑 (Doc 10 §3.1: 技能轮转与普攻交替)
          if (e.globalActionCd <= 0) {
            this.tryStartEnemyAction(e, d);
          }
        }

        // 接触碰撞伤害 (持续贴身 0.5s 冷却)
        const cd = dist(e.x, e.y, px, py);
        if (cd <= e.radius + PLAYER_RADIUS && e.contactCd <= 0) {
          e.contactCd = 0.5;
          this.applyDamageToPlayer(e.attack, 'physical', e, `${e.name} [碰撞]`);
        }
      }
    }

    tryStartEnemyAction(e, distToPlayer) {
      const px = this.player.x;
      const py = this.player.y;
      const ang = Math.atan2(py - e.y, px - e.x);

      // 找第一个可用主动技能
      let availSkill = null;
      let availIdx = -1;
      for (let i = 0; i < e.activeSkills.length; i++) {
        const idx = (e.skillCursor + i) % e.activeSkills.length;
        const sk = e.activeSkills[idx];
        const def = ASTRAL.DATA.MONSTER_AFFIXES[sk.id];
        if (sk.unlocked && sk.cd <= 0 && def && distToPlayer <= def.range + PLAYER_RADIUS) {
          availSkill = sk;
          availIdx = idx;
          break;
        }
      }

      // 普攻是否可用
      let basicReady = false;
      const meleeSwingR = e.radius * 3;
      if (e.basicCd <= 0) {
        if (e.combatType === 'ranged' && distToPlayer <= 320 + PLAYER_RADIUS) basicReady = true;
        if (e.combatType === 'melee' && (e.rank === 'elite' || e.rank === 'boss') && distToPlayer <= meleeSwingR + PLAYER_RADIUS) basicReady = true;
      }

      let useSkill = false;
      if (availSkill && basicReady) useSkill = !e.lastUsedSkill;
      else if (availSkill) useSkill = true;
      else if (basicReady) useSkill = false;
      else return;

      if (useSkill) {
        e.lastUsedSkill = true;
        e.skillCursor = (availIdx + 1) % e.activeSkills.length;
        const def = ASTRAL.DATA.MONSTER_AFFIXES[availSkill.id];
        availSkill.cd = def.cd;
        if (availSkill.id === 'affix_starfall') {
          e.telegraph = { kind: 'circle', skillId: availSkill.id, x: px, y: py, r: 56, windup: def.windup, elapsed: 0, track: 'magic' };
        } else if (availSkill.id === 'affix_quake') {
          e.telegraph = { kind: 'circle', skillId: availSkill.id, x: e.x, y: e.y, r: 110, windup: def.windup, elapsed: 0, track: 'physical' };
        } else if (availSkill.id === 'affix_star_cut') {
          e.telegraph = { kind: 'beam', skillId: availSkill.id, x: e.x, y: e.y, angle: ang, length: 360, width: 36, windup: def.windup, elapsed: 0, track: 'magic' };
        } else if (availSkill.id === 'affix_dash') {
          const dashDist = e.radius * 6 * e.affixScale;
          const tx = clamp(e.x + Math.cos(ang) * dashDist, 24, ARENA_W - 24);
          const ty = clamp(e.y + Math.sin(ang) * dashDist, 24, ARENA_H - 24);
          e.telegraph = { kind: 'dash', skillId: availSkill.id, sx: e.x, sy: e.y, tx, ty, width: e.radius * 2, windup: def.windup, elapsed: 0 };
        }
      } else {
        e.lastUsedSkill = false;
        if (e.combatType === 'melee') {
          e.basicCd = 2.0 * e.basicCdMult;
          e.telegraph = { kind: 'sector', x: e.x, y: e.y, r: meleeSwingR, angle: ang, halfArc: (60 * Math.PI) / 180, windup: 0.6, elapsed: 0, track: 'physical' };
        } else {
          e.basicCd = 2.5 * e.basicCdMult;
          const launchX = clamp(e.x + (Math.random() - 0.5) * 28, 26, ARENA_W - 26);
          const launchY = clamp(e.y + (Math.random() - 0.5) * 28, 26, ARENA_H - 26);
          const aim = Math.atan2(py - launchY, px - launchX);
          const count = e.rank === 'boss' ? 5 : e.rank === 'elite' ? 3 : 1;
          e.telegraph = { kind: 'barrage', launchX, launchY, angle: aim, count, spreadRad: (20 * Math.PI) / 180, windup: 0.5, elapsed: 0 };
        }
      }
    }

    resolveEnemyTelegraph(e, tg) {
      const px = this.player.x;
      const py = this.player.y;
      if (tg.kind === 'sector') {
        if (circleIntersectsSector(tg.x, tg.y, tg.r, tg.angle, tg.halfArc, px, py, PLAYER_RADIUS)) {
          this.applyDamageToPlayer(e.attack, 'physical', e, `${e.name} [扇形挥砍]`);
        }
      } else if (tg.kind === 'circle') {
        if (dist(tg.x, tg.y, px, py) <= tg.r + PLAYER_RADIUS) {
          const dmg = tg.skillId === 'affix_quake' ? Math.max(e.attack * 1.1, e.maxHp * 0.08) : e.attack * 1.0 * e.affixScale;
          this.applyDamageToPlayer(dmg, tg.track, e, `${e.name} [${ASTRAL.DATA.MONSTER_AFFIXES[tg.skillId].name}]`);
        }
        this.addVfx({ type: 'ring', x: tg.x, y: tg.y, r: tg.r, color: '#fb7185', life: 0.25, maxLife: 0.25 });
      } else if (tg.kind === 'beam') {
        const ex = tg.x + Math.cos(tg.angle) * tg.length;
        const ey = tg.y + Math.sin(tg.angle) * tg.length;
        const sd = segPointDist(tg.x, tg.y, ex, ey, px, py).d;
        if (sd <= tg.width / 2 + PLAYER_RADIUS) {
          this.applyDamageToPlayer(e.attack * 0.8 * e.affixScale, 'magic', e, `${e.name} [星轨切割]`);
        }
      } else if (tg.kind === 'dash') {
        const sd = segPointDist(tg.sx, tg.sy, tg.tx, tg.ty, px, py).d;
        e.x = tg.tx;
        e.y = tg.ty;
        if (sd <= e.radius + PLAYER_RADIUS) {
          this.applyDamageToPlayer(e.attack, 'physical', e, `${e.name} [冲锋]`);
        }
      } else if (tg.kind === 'barrage') {
        const spd = 220;
        for (let i = 0; i < tg.count; i++) {
          const a = tg.angle + (i - (tg.count - 1) / 2) * tg.spreadRad;
          this.enemyProjs.push({
            x: tg.launchX,
            y: tg.launchY,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            remainDist: 360,
            radius: 5,
            dmg: e.attack * 0.55,
            track: 'magic',
            sourceEnemy: e,
            sourceLabel: `${e.name} [秘法弹幕]`,
          });
        }
      }
    }

    updateEnemyProjectiles(dt) {
      const orbitShields = this.summons.filter((s) => s.archetype === 'orbit_shield');

      for (let i = this.enemyProjs.length - 1; i >= 0; i--) {
        const b = this.enemyProjs[i];
        const nx = b.x + b.vx * dt;
        const ny = b.y + b.vy * dt;
        const stepLen = Math.hypot(nx - b.x, ny - b.y);

        // ① 优先检查环绕护盾拦截 (Doc 15 §3.3：末次完整挡弹保护!)
        let blockedBy = null;
        let bestT = Infinity;
        for (const sh of orbitShields) {
          if (sh._destroyed) continue;
          const hit = segCircleFirstHit(b.x, b.y, nx, ny, sh.x, sh.y, sh.interceptRadiusPx + b.radius);
          if (hit && hit.t < bestT) {
            bestT = hit.t;
            blockedBy = sh;
          }
        }
        if (blockedBy) {
          this.enemyProjs.splice(i, 1);
          ASTRAL.Audio.shieldBlock();
          this.addVfx({ type: 'ring', x: blockedBy.x, y: blockedBy.y, r: 22, color: '#38bdf8', life: 0.2, maxLife: 0.2 });
          const weakStacks = b.sourceEnemy && b.sourceEnemy.statuses.weak ? b.sourceEnemy.statuses.weak.stacks : 0;
          const projDmg = b.dmg * Math.max(0.52, 1 - weakStacks * 0.06);
          if (blockedBy.remainingAbsorb != null) blockedBy.remainingAbsorb -= projDmg;
          if (blockedBy.remainingBlocks != null) blockedBy.remainingBlocks -= 1;
          if ((blockedBy.remainingAbsorb != null && blockedBy.remainingAbsorb <= 0) || (blockedBy.remainingBlocks != null && blockedBy.remainingBlocks <= 0)) {
            blockedBy._destroyed = true;
            const sIdx = this.summons.indexOf(blockedBy);
            if (sIdx >= 0) this.summons.splice(sIdx, 1);
          }
          continue;
        }

        // ② 检测玩家本体受击
        const pHit = segCircleFirstHit(b.x, b.y, nx, ny, this.player.x, this.player.y, PLAYER_RADIUS + b.radius);
        if (pHit) {
          this.enemyProjs.splice(i, 1);
          this.applyDamageToPlayer(b.dmg, b.track, b.sourceEnemy, b.sourceLabel);
          continue;
        }

        b.x = nx;
        b.y = ny;
        b.remainDist -= stepLen;
        if (b.remainDist <= 0 || b.x < 0 || b.x > ARENA_W || b.y < 0 || b.y > ARENA_H) {
          this.enemyProjs.splice(i, 1);
        }
      }
    }

    // ==================== 伤害与异常状态结算 ====================
    applyDamageToEnemy(enemy, rawAmount, opt) {
      if (!enemy || enemy.dead) return 0;
      const amt = Math.max(1, Math.round(rawAmount));
      let rem = amt;
      let effective = 0;

      // 感电附加雷电跳伤
      if (opt.isDirect && enemy.statuses.shock && enemy.statuses.shock.stacks > 0 && opt.sourceKind !== 'shock') {
        const extra = Math.max(1, Math.round(this.stats.spellPower * 0.12 * enemy.statuses.shock.stacks));
        rem += extra;
      }

      if (opt.damageTrack !== 'true' && enemy.shield > 0) {
        const absorb = Math.min(enemy.shield, rem);
        enemy.shield -= absorb;
        rem -= absorb;
        effective += absorb;
      }
      if (rem > 0) {
        const hpLoss = Math.min(enemy.hp, rem);
        enemy.hp -= hpLoss;
        effective += hpLoss;
      }

      enemy.hitFlash = 0.1;
      enemy.shieldDelay = 0;

      // 击退
      if (opt.knockbackPx > 0) {
        const kb = opt.knockbackPx * Math.max(0, 1 + (this.stats.knockbackForcePct || 0)) * (1 - enemy.knockbackResistPct);
        if (kb > 0.5) {
          enemy.x = clamp(enemy.x + Math.cos(opt.kbAngle || 0) * kb, 20, ARENA_W - 20);
          enemy.y = clamp(enemy.y + Math.sin(opt.kbAngle || 0) * kb, 20, ARENA_H - 20);
        }
      }

      // 怪物荆棘反甲
      if (opt.isDirect && enemy.affixIds.includes('affix_thorns') && enemy.thornsCd <= 0 && opt.sourceKind !== 'reflect') {
        if (dist(this.player.x, this.player.y, enemy.x, enemy.y) <= 150) {
          enemy.thornsCd = 0.4;
          this.applyDamageToPlayer(enemy.attack * 0.1 * enemy.affixScale, 'magic', enemy, `${enemy.name} [荆棘反甲]`, true);
        }
      }

      // 生命偷取
      if (this.stats.lifestealPct > 0 && effective > 0) {
        this.healPlayer(effective * this.stats.lifestealPct);
      }

      // 统计有效伤害
      this.recordDamage(opt.sourceKey || 'misc', opt.sourceName || '其他', opt.sourceKind || 'other', effective);
      if (opt.isDirect) ASTRAL.Audio.hit(opt.isCrit);

      // 跳字密度控制 (Doc 18 §4.3)
      const density = ASTRAL.SaveManager.settings.dmgNumberDensity || 'full';
      const show = density === 'full' || (density === 'critOnly' ? opt.isCrit || enemy.rank === 'boss' : opt.isDirect || opt.isCrit);
      if (show && this.floatTexts.length < 90) {
        this.floatTexts.push({
          x: enemy.x + ASTRAL.cosmeticRng.range(-12, 12),
          y: enemy.y - enemy.radius - 4,
          text: opt.isCrit ? `${effective}!` : `${effective}`,
          color: opt.isCrit ? '#fde047' : opt.damageTrack === 'magic' ? '#c084fc' : '#ffffff',
          big: !!opt.isCrit,
          life: 0.65,
          maxLife: 0.65,
        });
      }

      if (enemy.hp <= 0) enemy.dead = true;
      return effective;
    }

    dealAoEDamage(cx, cy, radius, limit, baseRaw, track, tags, opt) {
      this.addVfx({ type: 'ring', x: cx, y: cy, r: radius, color: opt.color || '#a78bfa', life: 0.24, maxLife: 0.24 });
      const hits = this.enemies
        .filter((e) => !e.dead && dist(cx, cy, e.x, e.y) <= radius + e.radius)
        .sort((a, b) => {
          const da = dist(cx, cy, a.x, a.y);
          const db = dist(cx, cy, b.x, b.y);
          return da !== db ? da - db : a.uid - b.uid;
        })
        .slice(0, limit || 12);

      for (const e of hits) {
        const d = ASTRAL.GRID.calcDamage({
          stats: this.stats,
          baseRaw,
          damageTrack: track,
          tags,
          target: e,
          slotDmgPct: opt.slotDmgPct || 0,
          moreList: opt.moreList || [],
          canCrit: opt.canCrit !== false,
          rng: this.rng.get('combat'),
        });
        this.applyDamageToEnemy(e, d.amount, Object.assign({}, opt, { isCrit: d.isCrit, damageTrack: track, isDirect: true }));
      }
      return hits;
    }

    applyStatusAoE(cx, cy, radius, limit, statusId, stacks) {
      const hits = this.enemies
        .filter((e) => !e.dead && dist(cx, cy, e.x, e.y) <= radius + e.radius)
        .sort((a, b) => dist(cx, cy, a.x, a.y) - dist(cx, cy, b.x, b.y))
        .slice(0, limit || 10);
      hits.forEach((e) => this.applyStatus(e, statusId, stacks));
    }

    applyStatus(enemy, statusId, rawStacks) {
      if (!enemy || enemy.dead) return;
      const durMult = 1 + clamp(this.stats.statusDurationPct || 0, -0.5, 2.0);
      const potMult = Math.max(0.25, 1 + (this.stats.statusPotencyPct || 0));
      let stacks = rawStacks;
      if (statusId === 'bleed' || statusId === 'burn' || statusId === 'poison') {
        const scaled = rawStacks * potMult;
        stacks = Math.floor(scaled) + (this.rng.get('combat').next() < scaled % 1 ? 1 : 0);
        if (stacks <= 0) return;
      }

      if (statusId === 'freeze') {
        // Boss 硬控免疫转化霜爆 + 20% 易伤 (Doc 05 §4.3)
        if (enemy.immuneHardCC || enemy.ccImmuneTimer > 0) {
          const frostBurst = ASTRAL.GRID.calcDamage({
            stats: this.stats,
            baseRaw: this.stats.spellPower * 1.8,
            damageTrack: 'magic',
            tags: ['magic', 'frost', 'direct'],
            target: enemy,
            canCrit: false,
          });
          this.applyDamageToEnemy(enemy, frostBurst.amount, { damageTrack: 'magic', sourceKey: 'st:frost', sourceName: '碎冰霜爆', sourceKind: 'status', isDirect: true });
          this.applyStatus(enemy, 'vulnerable', 2);
          return;
        }
        // 精英连续硬控递减 (6s窗口 0.6^n，满3次1.5s霸体)
        const now = this.combatTimeSec;
        enemy.ccHistory = enemy.ccHistory.filter((t) => now - t <= 6);
        const dr = Math.pow(0.6, enemy.ccHistory.length);
        enemy.ccHistory.push(now);
        if (enemy.ccHistory.length >= 3) enemy.ccImmuneTimer = 1.5;
        const dur = Math.max(0.25, 1.5 * (1 - enemy.ccTenacityPct) * dr);
        enemy.statuses.freeze = { stacks: 1, remaining: dur };
        enemy.telegraph = null;
        return;
      }

      const caps = { soaked: 3, shock: 10, chill: 10, vulnerable: 10, weak: 8, sunder: 15 };
      const baseDurs = { bleed: 3, burn: 2, poison: 6, soaked: 6, shock: 5, chill: 4, vulnerable: 5, weak: 5, sunder: 6 };
      const dur = (baseDurs[statusId] || 4) * durMult;

      if (!enemy.statuses[statusId]) {
        enemy.statuses[statusId] = { stacks: 0, remaining: dur, tickTimer: 0 };
      }
      const st = enemy.statuses[statusId];
      st.stacks = Math.min(caps[statusId] || 999, st.stacks + stacks);
      st.remaining = Math.max(st.remaining, dur);

      if (statusId === 'chill' && st.stacks >= 10) {
        delete enemy.statuses.chill;
        this.applyStatus(enemy, 'freeze', 1);
      }
    }

    updateMonsterStatuses(dt) {
      for (const e of this.enemies) {
        if (e.dead) continue;
        for (const [sid, st] of Object.entries(e.statuses)) {
          st.remaining -= dt;
          if (sid === 'bleed' || sid === 'burn') {
            st.tickTimer = (st.tickTimer || 0) + dt;
            if (st.tickTimer >= 0.5) {
              st.tickTimer -= 0.5;
              const isBleed = sid === 'bleed';
              const base = isBleed
                ? this.stats.attackPower * 0.06 * st.stacks * (!e.telegraph ? 1.25 : 1.0)
                : this.stats.spellPower * 0.1 * st.stacks;
              const d = ASTRAL.GRID.calcDamage({
                stats: this.stats,
                baseRaw: base,
                damageTrack: isBleed ? 'physical' : 'magic',
                tags: isBleed ? ['physical', 'bleed', 'dot'] : ['magic', 'fire', 'burn', 'dot'],
                target: e,
                canCrit: false,
              });
              this.applyDamageToEnemy(e, d.amount, { damageTrack: d.damageTrack, sourceKey: 'dot:' + sid, sourceName: isBleed ? '流血' : '灼烧', sourceKind: 'dot', isDirect: false });
            }
          } else if (sid === 'poison') {
            st.tickTimer = (st.tickTimer || 0) + dt;
            if (st.tickTimer >= 1.0) {
              st.tickTimer -= 1.0;
              const base = this.stats.spellPower * 0.12 * st.stacks;
              const d = ASTRAL.GRID.calcDamage({
                stats: this.stats,
                baseRaw: base,
                damageTrack: 'magic',
                tags: ['magic', 'venom', 'poison', 'dot'],
                target: e,
                canCrit: false,
              });
              this.applyDamageToEnemy(e, d.amount, { damageTrack: 'magic', sourceKey: 'dot:poison', sourceName: '中毒', sourceKind: 'dot', isDirect: false });
              st.stacks = Math.max(0, st.stacks - Math.max(1, Math.floor(st.stacks * 0.1)));
              if (st.stacks <= 0) st.remaining = 0;
            }
          }
          if (st.remaining <= 0) delete e.statuses[sid];
        }
      }
    }

    applyDamageToPlayer(rawDmg, track, attacker, sourceLabel, isReflect) {
      if (this.player.invuln > 0) return;

      // 虚弱修正
      const weak = attacker && attacker.statuses && attacker.statuses.weak ? attacker.statuses.weak.stacks : 0;
      let dmg = rawDmg * Math.max(0.52, 1 - weak * 0.06);

      // 闪避
      if (this.rng.get('combat').next() < this.stats.dodgePct) {
        this.floatTexts.push({ x: this.player.x, y: this.player.y - 24, text: '闪避!', color: '#38bdf8', life: 0.7, maxLife: 0.7 });
        return;
      }

      // 双防 + 减伤 + 固定格挡 (Doc 05 §4.2)
      const def = track === 'magic' ? this.stats.magicResist : this.stats.armor;
      dmg *= ASTRAL.GRID.hyperbolicDefMult(def);
      dmg *= 1 - (this.stats.damageReductionPct || 0);
      dmg -= this.stats.blockFlat || 0;
      const finalDmg = Math.max(1, Math.round(dmg));

      let rem = finalDmg;
      if (this.shield > 0) {
        const abs = Math.min(this.shield, rem);
        this.shield -= abs;
        rem -= abs;
      }
      if (rem > 0) {
        this.hp -= rem;
        this.deathCause = `第 ${this.wave} 关 · ${sourceLabel || '怪物攻击'}`;
      }

      this.player.invuln = this.stats.invulnDuration;
      this.player.hitFlash = 0.2;
      if (ASTRAL.SaveManager.settings.screenShake) {
        this.shakeTime = 0.14;
        this.shakeMag = 5;
      }
      ASTRAL.Audio.hurt();

      // 荆棘反伤
      if (!isReflect && attacker && !attacker.dead) {
        const thorns = (this.stats.thornsFlat || 0) + Math.max(0, this.stats.armor) * (this.stats.thornsArmorScale || 0);
        if (thorns > 0) {
          const td = ASTRAL.GRID.calcDamage({ stats: this.stats, baseRaw: thorns, damageTrack: 'physical', tags: ['physical', 'reflect'], target: attacker, canCrit: false });
          this.applyDamageToEnemy(attacker, td.amount, { damageTrack: 'physical', sourceKey: 'bond:thorns', sourceName: '荆棘反伤', sourceKind: 'reflect', isDirect: false });
        }
      }

      // G18 永世长存：受击 20% 全槽 +5 能量 (2s CD)
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G18') && this.bondState.g18Cd <= 0 && this.rng.get('combat').next() < 0.2) {
        this.bondState.g18Cd = 2.0;
        this.chargeAllSlots(5, 'direct');
      }
    }

    grantShield(baseAmount) {
      const mult = Math.max(0, 1 + (this.stats.shieldGainPct || 0));
      const gain = Math.round(baseAmount * mult);
      if (gain <= 0) return;
      const cap = Math.round(this.stats.maxHp * (this.stats.shieldCapMult || 2.0));
      this.shield = Math.min(cap, this.shield + gain);
      if (this.shield > this.peakShield) {
        this.peakShield = this.shield;
        if (this.peakShield >= 120) this.tryUnlockAchievement('ach_shield_120');
      }
    }

    healPlayer(amount) {
      if (amount <= 0) return;
      this.hp = Math.min(this.stats.maxHp, this.hp + amount);
    }

    addBuff(id, name, duration, modifiers) {
      const ex = this.activeBuffs.find((b) => b.id === id);
      if (ex) {
        ex.remaining = Math.max(ex.remaining, duration);
        ex.modifiers = modifiers;
      } else {
        this.activeBuffs.push({ id, name, remaining: duration, maxDur: duration, modifiers });
      }
      this.recalcStats();
    }

    addSlotBuff(slot, id, name, duration, mods) {
      slot.buffs = slot.buffs || [];
      const ex = slot.buffs.find((b) => b.id === id);
      if (ex) ex.remaining = duration;
      else slot.buffs.push({ id, name, remaining: duration, mods });
    }

    addPermanentGrowth(stat, delta, capKey, maxCap) {
      const cur = this.growthCaps[capKey] || 0;
      if (typeof maxCap === 'number' && cur >= maxCap) return 0;
      const eff = typeof maxCap === 'number' ? Math.min(delta, maxCap - cur) : delta;
      if (eff <= 0) return 0;
      this.growthCaps[capKey] = cur + eff;
      this.growthLedger[stat] = (this.growthLedger[stat] || 0) + eff;
      this.recalcStats();
      return eff;
    }

    // ==================== 死亡处理、击杀扩格、特殊怪、开门 ====================
    processDeadEnemies() {
      const { DATA, GRID } = ASTRAL;
      const wCfg = DATA.WAVES[this.wave - 1];
      let expandGainedThisTick = 0;

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (!e.dead) continue;
        this.enemies.splice(i, 1);

        // 裂殖母体分裂至多 2 只零权重子体
        if (e.affixIds.includes('affix_splitter') && !e.isSplit) {
          const regularNow = this.enemies.filter((x) => !x.dead && x.rank !== 'special').length;
          const room = Math.min(2, Math.max(0, wCfg.cap - regularNow));
          for (let s = 0; s < room; s++) {
            this.spawnMonster({
              rank: 'normal',
              combatType: e.combatType,
              isSplit: true,
              overrideHp0: e.maxHp * 0.3 * e.affixScale,
              x: clamp(e.x + (s === 0 ? -18 : 18), 24, ARENA_W - 24),
              y: e.y,
            });
          }
        }

        // 掉落金币
        if (e.goldDrop > 0) {
          let gVal = Math.max(1, Math.round(e.goldDrop * Math.max(0, 1 + (this.stats.goldGainPct || 0))));
          // G23 异度之旅：前 5 只普通怪额外 +3 金
          const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
          if (activeGemIds.has('G23') && e.rank === 'normal' && e.killCreditWeight > 0 && this.bondState.g23WaveKills < 5) {
            this.bondState.g23WaveKills += 1;
            gVal += 3;
          }
          this.drops.push({ id: this.nextUid++, kind: 'gold', x: e.x, y: e.y, amount: gVal });
        }

        // 特殊怪专属奖励 (Doc 13 §3)
        if (e.rank === 'special') {
          this.specialKills += 1;
          this.grantSpecialMonsterReward(e);
          continue; // 特殊怪不计有效只数、不预订补位
        }

        // 常规怪死亡预订 0.5s 补位（溢出名额自然回落）
        const regAndPending = this.enemies.filter((x) => !x.dead && x.rank !== 'special').length + this.respawnTimers.length;
        if (regAndPending < wCfg.cap) {
          this.respawnTimers.push(0.5);
        }

        // 分裂子体不计有效击杀
        if (e.isSplit) continue;

        // 有效击杀结算
        this.waveKills += 1;
        this.totalValidKills += 1;
        if (e.rank === 'elite') this.eliteKills += 1;
        if (e.rank === 'boss') {
          this.bossKills += 1;
          // 15关版第 10 关中期 Boss 固定掉落 1 个遗物宝箱 (Doc 14 §1.1)
          if (this.mode === 15 && this.wave === 10) {
            this.drops.push({ id: this.nextUid++, kind: 'chest', chestType: 'relic', tier: 'high', x: e.x, y: e.y });
          }
          if (this.portalState === 'boss_active') {
            this.portalState = 'portal_open';
            ASTRAL.Audio.portalOpen();
            this.emit('toast', '✦ 首领已讨伐！中央传送门已开启，靠近按 [F] 进入下一关');
          }
        }

        // 击杀回血与击杀权重类宝石羁绊
        const kw = e.killCreditWeight || 1;
        if (this.stats.lifeOnKill > 0) this.healPlayer(this.stats.lifeOnKill * kw);
        const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
        if (activeGemIds.has('G03')) {
          this.bondState.g03KillWeight += kw;
          while (this.bondState.g03KillWeight >= 50) {
            this.bondState.g03KillWeight -= 50;
            this.chargeAllSlots(6, 'direct');
          }
        }
        if (activeGemIds.has('G04') && this.bondState.g04Count < 10) {
          this.bondState.g04KillWeight += kw;
          while (this.bondState.g04KillWeight >= 25 && this.bondState.g04Count < 10) {
            this.bondState.g04KillWeight -= 25;
            this.bondState.g04Count += 1;
            this.addPermanentGrowth('attackPower', 1, 'gem_G04', 10);
          }
        }
        if (activeGemIds.has('G22')) {
          this.bondState.g22KillWeight += kw;
          while (this.bondState.g22KillWeight >= 50) {
            this.bondState.g22KillWeight -= 50;
            this.addBuff('gem_G22', '冥王降临', 8, [
              { stat: 'attackPower', op: 'incPct', value: 0.5 },
              { stat: 'spellPower', op: 'incPct', value: 0.5 },
            ]);
          }
        }

        // 击杀扩格 (Doc 07 §1.2: 10 + 2*earned)
        const lockedLeft = GRID.countMaskCells(this.bpMask).locked;
        if (this.expandPending < lockedLeft) {
          this.expandProgress += 1;
          while (this.expandPending < lockedLeft && this.expandProgress >= 10 + 2 * this.expandEarned) {
            this.expandProgress -= 10 + 2 * this.expandEarned;
            this.expandEarned += 1;
            this.expandPending += 1;
            expandGainedThisTick += 1;
          }
          if (this.expandPending >= lockedLeft) this.expandProgress = 0;
        }

        // 特殊怪判定 (Doc 13 §2: 每关 0/10 起算，每出现 1 只门槛 +1，基础概率 1/500)
        this.specialProgress += 1;
        let threshold = 10 + this.specialSpawnedWave;
        while (this.specialProgress >= threshold) {
          this.specialProgress -= threshold;
          const p = clamp((1 + (this.stats.specialSpawnRateBonus || 0)) / 500, 0, 1);
          if (this.rng.get('combat').next() < p) {
            this.specialSpawnedWave += 1;
            this.spawnSpecialMonster();
          }
          threshold = 10 + this.specialSpawnedWave;
        }

        // 关卡目标达标判定
        if (this.portalState === 'dormant' && this.waveKills >= wCfg.killTarget) {
          if (wCfg.boss) {
            this.portalState = 'summon_ready';
            ASTRAL.Audio.portalOpen();
            this.emit('toast', `✦ 击杀达标！前往中央传送门按 [F] 召唤首领【${wCfg.bossName}】`);
          } else {
            this.portalState = 'portal_open';
            ASTRAL.Audio.portalOpen();
            this.emit('toast', '✦ 传送门已开启！靠近中央按 [F] 进入波间整备（也可留场刷金）');
          }
        }
      }

      if (expandGainedThisTick > 0) {
        this.emit('toast', `🎒 击杀扩容：获得可扩充格数 +${expandGainedThisTick}（波间选格）`);
      }
    }

    grantSpecialMonsterReward(e) {
      const rng = this.rng.get('combat');
      if (e.rewardType === 'stat') {
        const pool = [
          { stat: 'attackPower', val: 2, label: '物理强度 +2' },
          { stat: 'spellPower', val: 2, label: '法术强度 +2' },
          { stat: 'maxHp', val: 12, label: '最大生命 +12' },
          { stat: 'cdHastePct', val: 0.05, label: '冷却加速 +5%' },
          { stat: 'armor', val: 5, label: '护甲 +5' },
        ];
        const pick = rng.pick(pool);
        this.growthLedger[pick.stat] = (this.growthLedger[pick.stat] || 0) + pick.val;
        this.recalcStats();
        this.emit('toast', `✨ 属性怪奖励：永久 ${pick.label}`);
      } else if (e.rewardType === 'book') {
        const tIdx = rng.int(0, Math.min(4, Math.floor(this.wave / 2) + 1));
        this.bookBonusQuotas[tIdx] += 1;
        this.emit('toast', `📘 技能书怪奖励：${ASTRAL.DATA.SKILL_BOOKS[tIdx].label}阶技能书可购上限 +1`);
      } else if (e.rewardType === 'itemChest') {
        this.drops.push({ id: this.nextUid++, kind: 'chest', chestType: 'item', tier: this.wave >= 6 ? 'high' : 'low', x: e.x, y: e.y });
      } else if (e.rewardType === 'relicChest') {
        this.drops.push({ id: this.nextUid++, kind: 'chest', chestType: 'relic', tier: 'high', x: e.x, y: e.y });
      }
    }

    updateDrops(dt) {
      const px = this.player.x;
      const py = this.player.y;
      const pickR = this.stats.pickupRadius || 75;
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const dr = this.drops[i];
        const d = dist(px, py, dr.x, dr.y);
        if (d < pickR) {
          const pull = 360 * dt;
          if (d <= 22) {
            this.drops.splice(i, 1);
            if (dr.kind === 'gold') {
              this.gold += dr.amount;
              ASTRAL.Audio.coin();
            } else if (dr.kind === 'chest') {
              this.waveChestsCollected.push({ chestType: dr.chestType, tier: dr.tier, wave: this.wave });
              ASTRAL.Audio.buy();
              this.emit('toast', `📦 拾取 ${dr.chestType === 'relic' ? '遗物宝箱' : '道具宝箱'}（过关后于战利品列表开启）`);
            }
          } else {
            dr.x += ((px - dr.x) / d) * pull;
            dr.y += ((py - dr.y) / d) * pull;
          }
        }
      }
    }

    updateVfx(dt) {
      for (let i = this.vfx.length - 1; i >= 0; i--) {
        this.vfx[i].life -= dt;
        if (this.vfx[i].life <= 0) this.vfx.splice(i, 1);
      }
      for (let i = this.floatTexts.length - 1; i >= 0; i--) {
        this.floatTexts[i].life -= dt;
        this.floatTexts[i].y -= 28 * dt;
        if (this.floatTexts[i].life <= 0) this.floatTexts.splice(i, 1);
      }
    }

    addVfx(v) {
      if (this.vfx.length < 70) this.vfx.push(v);
    }

    // ==================== 进门收尾六步与波间整备初始化 (Doc 14 §4) ====================
    completeWavePortalExit() {
      const { DATA, GRID } = ASTRAL;
      // 1. 锁血保底与停表
      this.hp = Math.max(1, Math.round(this.hp));
      this.respawnTimers = [];

      // 2. 全场已掉落物自动吸取
      for (const dr of this.drops) {
        if (dr.kind === 'gold') this.gold += dr.amount;
        else if (dr.kind === 'chest') {
          this.waveChestsCollected.push({ chestType: dr.chestType, tier: dr.tier, wave: this.wave });
        }
      }
      this.drops = [];

      // 3. 无收益清场
      this.enemies = [];
      this.playerProjs = [];
      this.enemyProjs = [];
      this.vfx = [];

      // 4. 波末利息结算
      if (this.stats.interestRatePct > 0) {
        const interest = Math.min(this.stats.interestCap || 25, Math.floor(this.gold * this.stats.interestRatePct));
        if (interest > 0) {
          this.gold += interest;
          this.emit('toast', `💰 波末利息入账 +${interest} 金`);
        }
      }

      // 5. 派发 onWaveEnd (如 G17 窃贼大师每 2 次产出随机 1 级宝石)
      const waveEndFreeItems = [];
      const activeGemIds = new Set(this.derived.gemsRes.activeBonds.map((b) => b.id));
      if (activeGemIds.has('G17')) {
        this.bondState.g17WaveCount += 1;
        if (this.bondState.g17WaveCount % 2 === 0) {
          const gemIds = Object.keys(DATA.GEMS);
          const pick = this.rng.get('chest').pick(gemIds);
          waveEndFreeItems.push({ defId: pick, paidPrice: 0, label: 'G17 窃贼大师产出' });
        }
      }

      // 6. 清零护盾与计数更新
      this.shield = 0;
      this.clearedWaves = this.wave;
      if (this.wave === 1) this.tryUnlockAchievement('ach_first_portal');
      if (this.permSlots.length >= 6) this.tryUnlockAchievement('ach_six_slots');

      const isFinalWave = this.wave >= this.mode;
      const tMin = this.combatTimeSec / 60;

      // 组装宝箱列表项
      const chestLootRows = this.waveChestsCollected.map((c) => {
        const basePrice = c.tier === 'high' ? 40 : 20;
        const cost = Math.ceil(basePrice * (1 + 0.05 * tMin));
        return {
          rowId: this.allocUid('loot'),
          kind: 'chest',
          chestType: c.chestType,
          tier: c.tier,
          cost,
          opened: false,
          choices: null, // 若三选一开启，缓存3件候选
          claimedItem: null, // 开启后转为待放入网格物品 { defId, paidPrice, totalExp }
        };
      });
      const freeLootRows = waveEndFreeItems.map((fi) => ({
        rowId: this.allocUid('loot'),
        kind: 'freeItem',
        claimedItem: { defId: fi.defId, paidPrice: 0, totalExp: DATA.ITEMS[fi.defId].category === 'gem' ? 1 : undefined },
        label: fi.label,
      }));

      // 末关直结 (Doc 14 §7.1 & Doc 17 §2.2)
      if (isFinalWave) {
        this.lootList = chestLootRows.concat(freeLootRows);
        this.finishRun('victory', this.lootList.length > 0);
        return;
      }

      // 非末关：波间基础生命回复
      const diffCfg = DATA.DIFFICULTIES[this.difficulty - 1];
      const healPct = diffCfg.interwaveHealPct + (this.metaSnapshot.rules.interwaveHealBonusPct || 0);
      const healAmt = Math.max(1, Math.round(this.stats.maxHp * healPct));
      const beforeHp = this.hp;
      this.hp = Math.min(this.stats.maxHp, this.hp + healAmt);
      this.lastInterwaveHeal = Math.max(0, Math.round(this.hp - beforeHp));
      this.interwaveBaseHp = Math.round(this.hp);

      // 战后普通装备合成 (Doc 07 §4.2)
      const craftResults = this.applyPostWaveCrafts();
      if (craftResults.length) {
        this.emit('toast', `🔨 战后合成完成：${craftResults.join('、')}`);
      }

      this.recalcStats();

      // 生成本波战利品列表（免费技能三选一 + 宝箱 + 波末免费物品）
      const draftRow = {
        rowId: this.allocUid('loot'),
        kind: 'skillDraft',
        choices: this.rollSkillDraftChoices(),
        skipGold: Math.round((this.stats.skipDraftGoldFlat || 15) * Math.max(0, 1 + (this.stats.skipDraftGoldPct || 0))),
      };
      this.lootList = [draftRow].concat(chestLootRows, freeLootRows);

      // 生成商人货箱（保留锁定坐标）
      this.freeRerollsLeft = Math.max(0, Math.round(this.stats.freeRerollsPerWave || 0));
      this.shopRerollCountWave = 0;
      const ownedRelics = this.getOwnedRelicDefIds();
      const crate = GRID.generateMerchantCrate(this.rng.get('shop'), this.merchantOffers, this.stats, this.wave, ownedRelics);
      this.merchantOffers = crate.offers;
      this.merchantSaleCells = crate.saleCells;

      // 秘境事件节点生成 (Doc 14 §6)
      this.secretEvent = this.generateSecretEventIfScheduled(this.wave);

      // 记录波间开始时的常驻槽快照，用于模块装卸不破坏原槽序 (Doc 07 §5.2)
      this.interwaveSlotSnapshot = this.permSlots.map((s) => ({
        slotId: s.slotId,
        badgeIdx: s.badgeIdx,
        moduleInstId: s.moduleInstId,
        inscriptionId: s.inscriptionId,
        cardUid: s.cardUid,
        energy: s.energy,
      }));
      this.undoStack = [];
      this.redoStack = [];

      this.phase = 'interwave';

      // 【关键保存时点 ①：非末关关卡结束唯一一次保存检查点】(Doc 17 §2.2)
      if (!this.isSandbox) {
        ASTRAL.SaveManager.saveCheckpoint(this.serializeCheckpoint());
      }

      this.emit('enterInterwave', { wave: this.wave, hasEvent: !!this.secretEvent });
    }

    applyPostWaveCrafts() {
      const { DATA, GRID } = ASTRAL;
      const { ready } = GRID.findCraftPreviews(this.bpItems);
      const craftedNames = [];
      for (const item of ready) {
        const outDef = DATA.ITEMS[item.recipe.outputDefId];
        if (!outDef) continue;
        // 试算移除基底与非催化材料后能否放回原位或暂存区
        const removedIds = new Set([item.base.instanceId]);
        if (!item.catalyst) removedIds.add(item.mat.instanceId);
        const remainingBp = this.bpItems.filter((x) => !removedIds.has(x.instanceId));
        const paidSum = (item.base.paidPrice || 0) + (item.catalyst ? 0 : item.mat.paidPrice || 0);

        const fitOrig = GRID.checkPlacement(outDef, item.base.x, item.base.y, item.base.rot, GRID.BP_COLS, GRID.BP_ROWS, this.bpMask, remainingBp, null);
        let targetLoc = null;
        if (fitOrig.ok) targetLoc = { zone: 'bp', x: item.base.x, y: item.base.y, rot: item.base.rot };
        else {
          const fitStash = GRID.findFirstFit(outDef, this.stashCols, this.stashRows, null, this.stashItems);
          if (fitStash) targetLoc = { zone: 'stash', x: fitStash.x, y: fitStash.y, rot: fitStash.rot };
        }
        if (!targetLoc) continue;

        this.bpItems = remainingBp;
        const newInst = {
          instanceId: this.allocInstId('cr'),
          defId: outDef.id,
          x: targetLoc.x,
          y: targetLoc.y,
          rot: targetLoc.rot,
          paidPrice: paidSum,
          acquiredOrder: this.nextInstSeq,
          craftLocked: false,
        };
        if (targetLoc.zone === 'bp') this.bpItems.push(newInst);
        else this.stashItems.push(newInst);
        craftedNames.push(outDef.name);
      }
      return craftedNames;
    }

    rollSkillDraftChoices(avoidIds) {
      const rng = this.rng.get('draft');
      const { SKILLS, DRAFTABLE_SKILL_IDS } = ASTRAL.SKILLS_DATA;

      // 品阶权重随波次上升
      const tierWeights =
        this.wave <= 2 ? [62, 30, 8, 0, 0] :
        this.wave <= 5 ? [36, 36, 20, 7, 1] :
        this.wave <= 9 ? [20, 30, 28, 16, 6] :
        [12, 22, 28, 24, 14];

      // 流派软亲和：统计主导流派
      const counts = { aegis: 0, summon: 0 };
      for (const c of this.ownedSkills) {
        const s = SKILLS[c.skillId].school;
        if (counts[s] != null) counts[s]++;
      }
      const dominant = counts.aegis > counts.summon ? 'aegis' : counts.summon > counts.aegis ? 'summon' : null;

      const picked = [];
      const avoid = new Set(avoidIds || []);
      let guard = 0;
      while (picked.length < 3 && guard < 60) {
        guard++;
        const tier = rng.weightedPick([1, 2, 3, 4, 5], (t) => tierWeights[t - 1]);
        let pool = DRAFTABLE_SKILL_IDS.filter((id) => SKILLS[id].tier === tier && !picked.includes(id) && !avoid.has(id));
        if (!pool.length) pool = DRAFTABLE_SKILL_IDS.filter((id) => !picked.includes(id));
        const chosen = rng.weightedPick(pool, (id) => {
          const sc = SKILLS[id].school;
          if (dominant && sc === dominant) return 2.2;
          return 1.0;
        });
        if (chosen) picked.push(chosen);
      }
      return picked;
    }

    generateSecretEventIfScheduled(clearedWave) {
      const sched = ASTRAL.DATA.EVENT_WAVES[this.mode] || {};
      const kindSpec = sched[clearedWave];
      if (!kindSpec) return null;
      const rng = this.rng.get('event');
      let type = kindSpec;
      if (kindSpec === 'scroll_or_gem') type = rng.pick(['scroll', 'gem']);
      if (kindSpec === 'random') type = rng.pick(['altar', 'scroll', 'gem']);

      if (type === 'altar') {
        const opts = rng.shuffle(ASTRAL.DATA.REALM_INSCRIPTIONS).slice(0, 3).map((x) => x.id);
        return { type: 'altar', resolved: false, inscriptionIds: opts };
      }
      if (type === 'scroll') {
        const pool = ASTRAL.SKILLS_DATA.DRAFTABLE_SKILL_IDS;
        const SKILLS = ASTRAL.SKILLS_DATA.SKILLS;
        const bluePurp = pool.filter((id) => SKILLS[id].tier === 3 || SKILLS[id].tier === 4);
        const highPool = pool.filter((id) => SKILLS[id].tier >= (clearedWave >= 7 ? 4 : 3));
        return {
          type: 'scroll',
          resolved: false,
          resonanceSkillId: rng.pick(bluePurp),
          bloodChoices: rng.shuffle(highPool).slice(0, 3),
          bloodPaid: false,
        };
      }
      const gemIds = Object.keys(ASTRAL.DATA.GEMS);
      return { type: 'gem', resolved: false, giftGemId: rng.pick(gemIds) };
    }

    getOwnedRelicDefIds() {
      const set = new Set();
      for (const it of this.bpItems.concat(this.stashItems)) {
        if (ASTRAL.DATA.ITEMS[it.defId] && ASTRAL.DATA.ITEMS[it.defId].category === 'relic') set.add(it.defId);
      }
      return set;
    }

    // ==================== 波间整备操作 API ====================
    pushUndoSnapshot() {
      this.undoStack.push(JSON.stringify({ bpItems: this.bpItems, stashItems: this.stashItems }));
      if (this.undoStack.length > 30) this.undoStack.shift();
      this.redoStack = [];
    }

    clearUndoHistory() {
      this.undoStack = [];
      this.redoStack = [];
    }

    undoLayout() {
      if (this.phase !== 'interwave' || !this.undoStack.length) return false;
      this.redoStack.push(JSON.stringify({ bpItems: this.bpItems, stashItems: this.stashItems }));
      const prev = JSON.parse(this.undoStack.pop());
      this.bpItems = prev.bpItems;
      this.stashItems = prev.stashItems;
      this.syncInterwaveSlots();
      this.recalcStats();
      return true;
    }

    redoLayout() {
      if (this.phase !== 'interwave' || !this.redoStack.length) return false;
      this.undoStack.push(JSON.stringify({ bpItems: this.bpItems, stashItems: this.stashItems }));
      const next = JSON.parse(this.redoStack.pop());
      this.bpItems = next.bpItems;
      this.stashItems = next.stashItems;
      this.syncInterwaveSlots();
      this.recalcStats();
      return true;
    }

    // 波间调整模块时实时同步常驻槽预览（保留原槽与原牌，不改队列顺序）
    syncInterwaveSlots() {
      const ITEMS = ASTRAL.DATA.ITEMS;
      const deployedMods = this.bpItems.filter((it) => ITEMS[it.defId] && ITEMS[it.defId].category === 'slotModule');
      const deployedIds = new Set(deployedMods.map((m) => m.instanceId));

      // 移除不在背包里的模块槽（暂存或售出）
      this.permSlots = this.permSlots.filter((s) => !s.moduleInstId || deployedIds.has(s.moduleInstId));

      // 补入新部署的模块槽
      for (const mod of deployedMods) {
        if (!this.permSlots.some((s) => s.moduleInstId === mod.instanceId)) {
          const snap = (this.interwaveSlotSnapshot || []).find((x) => x.moduleInstId === mod.instanceId);
          const usedBadges = new Set(this.permSlots.map((s) => s.badgeIdx));
          let bi = snap ? snap.badgeIdx : 0;
          while (usedBadges.has(bi) && bi < 6) bi++;
          this.permSlots.unshift({
            slotId: snap ? snap.slotId : 'slot_mod_' + mod.instanceId,
            badgeIdx: bi,
            moduleInstId: mod.instanceId,
            inscriptionId: snap ? snap.inscriptionId : null,
            cardUid: snap && this.getSkillByUid(snap.cardUid) ? snap.cardUid : null,
            energy: snap ? snap.energy : 0,
            buffs: [],
          });
        }
      }
    }

    expandCell(x, y) {
      if (this.phase !== 'interwave' || this.expandPending <= 0) return false;
      if (!ASTRAL.GRID.isExpandableCell(this.bpMask, x, y)) return false;
      this.bpMask[y][x] = 1;
      this.expandPending -= 1;
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.expand();
      if (ASTRAL.GRID.countMaskCells(this.bpMask).locked === 0) {
        this.tryUnlockAchievement('ach_full_backpack');
      }
      return true;
    }

    // 宝石镶嵌到空槽或同款吞噬 (Doc 07 §4.4-4.5 & Doc 12)
    inlayOrFuseGemToSocket(inst, fromZone, socketIdx) {
      if (this.phase !== 'interwave' && this.phase !== 'final_loot') return { ok: false, reason: '当前阶段不可镶嵌' };
      const def = ASTRAL.DATA.ITEMS[inst.defId];
      if (!def || def.category !== 'gem') return { ok: false, reason: '仅宝石可镶嵌至侧面槽' };
      const existing = this.gemSockets[socketIdx];

      if (!existing) {
        // 移出原区并镶入空槽
        this.removeItemInstance(inst.instanceId, fromZone);
        this.gemSockets[socketIdx] = {
          instanceId: inst.instanceId,
          defId: inst.defId,
          totalExp: inst.totalExp || 1,
          paidPrice: inst.paidPrice || 0,
        };
        this.clearUndoHistory();
        this.recalcStats();
        ASTRAL.Audio.buy();
        return { ok: true, action: 'inlay' };
      }

      if (existing.defId !== inst.defId) {
        return { ok: false, reason: '不可覆盖异种已镶嵌宝石（需晶匣解离台摘除）' };
      }
      const curInfo = ASTRAL.DATA.getGemLevelInfo(existing.totalExp);
      if (curInfo.isMax) {
        return { ok: false, reason: '该槽宝石已达 5 级满级上限' };
      }
      this.removeItemInstance(inst.instanceId, fromZone);
      existing.totalExp = (existing.totalExp || 1) + (inst.totalExp || 1);
      const nextInfo = ASTRAL.DATA.getGemLevelInfo(existing.totalExp);
      if (nextInfo.level >= 5) this.tryUnlockAchievement('ach_gem_lv5');
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.expand();
      return { ok: true, action: 'fuse', newLevel: nextInfo.level };
    }

    // 网格内两颗同款宝石融合
    fuseGridGems(targetInst, matInst, matZone) {
      if (targetInst.instanceId === matInst.instanceId) return { ok: false, reason: '同一实例' };
      if (targetInst.defId !== matInst.defId) return { ok: false, reason: '仅同款宝石可融合' };
      const curInfo = ASTRAL.DATA.getGemLevelInfo(targetInst.totalExp);
      if (curInfo.isMax) return { ok: false, reason: '目标宝石已达 5 级满级' };
      this.removeItemInstance(matInst.instanceId, matZone);
      targetInst.totalExp = (targetInst.totalExp || 1) + (matInst.totalExp || 1);
      const nextInfo = ASTRAL.DATA.getGemLevelInfo(targetInst.totalExp);
      if (nextInfo.level >= 5) this.tryUnlockAchievement('ach_gem_lv5');
      this.clearUndoHistory();
      ASTRAL.Audio.expand();
      return { ok: true, newLevel: nextInfo.level };
    }

    removeItemInstance(instanceId, zone) {
      const arr = zone === 'stash' ? this.stashItems : this.bpItems;
      const idx = arr.findIndex((x) => x.instanceId === instanceId);
      if (idx >= 0) return arr.splice(idx, 1)[0];
      return null;
    }

    // 购买货箱商品并落位
    buyMerchantOffer(offerId, targetZone, x, y, rot) {
      if (this.phase !== 'interwave') return { ok: false, reason: '非波间不可购买' };
      const oIdx = this.merchantOffers.findIndex((o) => o.offerId === offerId);
      if (oIdx < 0) return { ok: false, reason: '商品不存在' };
      const offer = this.merchantOffers[oIdx];
      const def = ASTRAL.DATA.ITEMS[offer.defId];
      const onSale = ASTRAL.GRID.isOfferOnSale(offer, this.merchantSaleCells);
      const price = ASTRAL.GRID.calcShopItemPrice(offer.defId, this.stats, this.removalBoughtCount, onSale);
      if (this.gold < price) return { ok: false, reason: `金币不足（差 ${price - this.gold} 金）` };

      // 槽位上限检查（放入背包时）
      if (targetZone === 'bp' && def.category === 'slotModule' && this.permSlots.length >= 6) {
        return { ok: false, reason: '常驻槽上限为 6，请先放入暂存区' };
      }

      const arr = targetZone === 'stash' ? this.stashItems : this.bpItems;
      const cols = targetZone === 'stash' ? this.stashCols : ASTRAL.GRID.BP_COLS;
      const rows = targetZone === 'stash' ? this.stashRows : ASTRAL.GRID.BP_ROWS;
      const mask = targetZone === 'stash' ? null : this.bpMask;
      const chk = ASTRAL.GRID.checkPlacement(def, x, y, rot, cols, rows, mask, arr, null);
      if (!chk.ok) return { ok: false, reason: chk.reason };

      this.gold -= price;
      this.merchantOffers.splice(oIdx, 1);

      // 删牌道具购买瞬间涨价计数 +1！(Doc 04 §4.4)
      if (def.category === 'consumable' && def.removalKind) {
        this.removalBoughtCount += 1;
      }

      const inst = {
        instanceId: this.allocInstId('buy'),
        defId: offer.defId,
        x,
        y,
        rot,
        paidPrice: price,
        acquiredOrder: this.nextInstSeq,
        craftLocked: false,
        totalExp: def.category === 'gem' ? 1 : undefined,
      };
      arr.push(inst);
      if (ASTRAL.SaveManager.meta && ASTRAL.SaveManager.meta.codex) {
        ASTRAL.SaveManager.meta.codex.pickedItems[def.id] = true;
      }

      this.syncInterwaveSlots();
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.buy();
      return { ok: true, inst, price };
    }

    // 出售自有物品至商人回收区 (按 paidPrice * shopSellRatio)
    sellItem(instanceId, zone) {
      if (this.phase !== 'interwave') return { ok: false, reason: '非波间不可出售' };
      const inst = this.removeItemInstance(instanceId, zone);
      if (!inst) return { ok: false, reason: '未找到物品' };
      const refund = Math.floor((inst.paidPrice || 0) * (this.stats.shopSellRatio || 0.6));
      this.gold += refund;
      this.syncInterwaveSlots();
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.coin();
      return { ok: true, refund };
    }

    getRerollCost() {
      if (this.freeRerollsLeft > 0) return 0;
      const base = 8 + this.shopRerollCountWave * 3;
      return Math.max(1, Math.round(base * Math.max(0.2, 1 + (this.stats.shopRerollCostPct || 0))));
    }

    rerollMerchantCrate() {
      if (this.phase !== 'interwave') return { ok: false, reason: '非波间' };
      const cost = this.getRerollCost();
      if (this.gold < cost) return { ok: false, reason: `金币不足（差 ${cost - this.gold} 金）` };
      if (this.freeRerollsLeft > 0) this.freeRerollsLeft -= 1;
      else {
        this.gold -= cost;
        this.shopRerollCountWave += 1;
      }
      const crate = ASTRAL.GRID.generateMerchantCrate(this.rng.get('shop'), this.merchantOffers, this.stats, this.wave, this.getOwnedRelicDefIds());
      this.merchantOffers = crate.offers;
      this.merchantSaleCells = crate.saleCells;
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return { ok: true };
    }

    toggleOfferLock(offerId) {
      const o = this.merchantOffers.find((x) => x.offerId === offerId);
      if (!o) return;
      o.locked = !o.locked;
    }

    // 五阶盲盒技能书购买 (Doc 04 §4.3)
    getSkillBookInfo(tierIdx) {
      const cfg = ASTRAL.DATA.SKILL_BOOKS[tierIdx];
      const price = Math.max(5, Math.round(cfg.basePrice * Math.max(0.2, 1 + (this.stats.skillBookPricePct || 0))));
      const cap = (this.bookBaseQuotas[tierIdx] || 1) + (this.bookBonusQuotas[tierIdx] || 0);
      const remain = Math.max(0, cap - (this.bookBought[tierIdx] || 0));
      return { cfg, price, cap, remain };
    }

    buySkillBook(tierIdx) {
      if (this.phase !== 'interwave') return { ok: false, reason: '非波间' };
      const info = this.getSkillBookInfo(tierIdx);
      if (info.remain <= 0) return { ok: false, reason: '已售罄' };
      if (this.gold < info.price) return { ok: false, reason: `金币不足（差 ${info.price - this.gold} 金）` };

      this.gold -= info.price;
      this.bookBought[tierIdx] += 1;
      const tier = tierIdx + 1;
      const rng = this.rng.get('draft');
      const pool = ASTRAL.SKILLS_DATA.DRAFTABLE_SKILL_IDS.filter((id) => ASTRAL.SKILLS_DATA.SKILLS[id].tier === tier);
      const gained = [];
      const rolls = 1 + (rng.next() < (this.stats.skillBookDoubleRollPct || 0) ? 1 : 0);
      for (let i = 0; i < rolls; i++) {
        const sid = rng.pick(pool);
        if (sid) {
          this.addSkillToDeck(sid);
          gained.push(ASTRAL.SKILLS_DATA.SKILLS[sid].name);
        }
      }
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return { ok: true, gained };
    }

    // ==================== 过关战利品列表操作 (Doc 13 §4 & 14 §4.2) ====================
    pickLootDraftSkill(rowId, skillId) {
      const idx = this.lootList.findIndex((r) => r.rowId === rowId);
      if (idx < 0) return false;
      this.addSkillToDeck(skillId);
      this.lootList.splice(idx, 1);
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return true;
    }

    skipLootDraft(rowId) {
      const idx = this.lootList.findIndex((r) => r.rowId === rowId);
      if (idx < 0) return false;
      const row = this.lootList[idx];
      this.gold += row.skipGold;
      this.skipDraftCount += 1;
      this.lootList.splice(idx, 1);
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.coin();
      return true;
    }

    rerollLootDraft(rowId) {
      const row = this.lootList.find((r) => r.rowId === rowId && r.kind === 'skillDraft');
      if (!row || this.draftRerollsLeft <= 0) return false;
      this.draftRerollsLeft -= 1;
      row.choices = this.rollSkillDraftChoices(row.choices);
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return true;
    }

    openLootChest(rowId) {
      const row = this.lootList.find((r) => r.rowId === rowId && r.kind === 'chest');
      if (!row || row.opened) return { ok: false, reason: '已开启' };
      if (this.gold < row.cost) return { ok: false, reason: `金币不足（差 ${row.cost - this.gold} 金）` };

      const ITEMS = ASTRAL.DATA.ITEMS;
      const ownedRelics = this.getOwnedRelicDefIds();
      const pool = Object.values(ITEMS).filter((it) => {
        if (it.craftOnly || it.category === 'consumable') return false;
        if (row.chestType === 'relic') return it.category === 'relic' && !ownedRelics.has(it.id);
        return it.category !== 'relic';
      });
      if (!pool.length) return { ok: false, reason: '候选池已空（未扣款）' };

      this.gold -= row.cost;
      row.opened = true;
      const rng = this.rng.get('chest');
      const luck = this.stats.luck || 0;
      const pickWeighted = (cands) =>
        rng.weightedPick(cands, (it) => {
          let w = it.shopWeight || 5;
          if (it.rarity === 'rare') w *= 1 + luck * 0.05 + (row.tier === 'high' ? 0.5 : 0);
          if (it.rarity === 'mythic') w *= 1 + luck * 0.08 + (row.tier === 'high' ? 0.9 : 0);
          return w;
        });

      const isThree = (this.stats.chestThreeChoice || 0) >= 1;
      if (isThree) {
        const cands = [];
        const rem = pool.slice();
        for (let k = 0; k < 3 && rem.length > 0; k++) {
          const p = pickWeighted(rem);
          cands.push(p.id);
          rem.splice(rem.indexOf(p), 1);
        }
        row.choices = cands;
      } else {
        const p = pickWeighted(pool);
        row.claimedItem = {
          defId: p.id,
          paidPrice: row.cost,
          totalExp: p.category === 'gem' ? 1 : undefined,
        };
      }
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return { ok: true, row };
    }

    chooseLootChestItem(rowId, defId) {
      const row = this.lootList.find((r) => r.rowId === rowId && r.kind === 'chest' && r.opened && r.choices);
      if (!row || !row.choices.includes(defId)) return false;
      const def = ASTRAL.DATA.ITEMS[defId];
      row.choices = null;
      row.claimedItem = {
        defId,
        paidPrice: row.cost,
        totalExp: def.category === 'gem' ? 1 : undefined,
      };
      return true;
    }

    placeLootItem(rowId, targetZone, x, y, rot) {
      const idx = this.lootList.findIndex((r) => r.rowId === rowId && r.claimedItem);
      if (idx < 0) return { ok: false, reason: '无效待领物品' };
      const ci = this.lootList[idx].claimedItem;
      const def = ASTRAL.DATA.ITEMS[ci.defId];

      if (targetZone === 'bp' && def.category === 'slotModule' && this.permSlots.length >= 6) {
        return { ok: false, reason: '常驻槽上限为 6，请先放入暂存区' };
      }
      const arr = targetZone === 'stash' ? this.stashItems : this.bpItems;
      const cols = targetZone === 'stash' ? this.stashCols : ASTRAL.GRID.BP_COLS;
      const rows = targetZone === 'stash' ? this.stashRows : ASTRAL.GRID.BP_ROWS;
      const mask = targetZone === 'stash' ? null : this.bpMask;
      const chk = ASTRAL.GRID.checkPlacement(def, x, y, rot, cols, rows, mask, arr, null);
      if (!chk.ok) return { ok: false, reason: chk.reason };

      arr.push({
        instanceId: this.allocInstId('loot'),
        defId: ci.defId,
        x,
        y,
        rot,
        paidPrice: ci.paidPrice || 0,
        acquiredOrder: this.nextInstSeq,
        craftLocked: false,
        totalExp: ci.totalExp,
      });
      this.lootList.splice(idx, 1);
      if (ASTRAL.SaveManager.meta && ASTRAL.SaveManager.meta.codex) {
        ASTRAL.SaveManager.meta.codex.pickedItems[def.id] = true;
      }
      this.syncInterwaveSlots();
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.buy();
      return { ok: true };
    }

    // ==================== 删牌道具与秘境事件 (Doc 04 §4.4 & 14 §6) ====================
    getRemovalCandidates(inst) {
      const nonDerived = this.ownedSkills.filter((c) => ASTRAL.SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived');
      if (nonDerived.length <= 1) return { ok: false, reason: '至少保留 1 张可循环技能' };
      const def = ASTRAL.DATA.ITEMS[inst.defId];
      if (def.removalKind === 'exact') {
        return { ok: true, mode: 'exact', candidates: nonDerived };
      }
      // 随机 3 选 1：首次点开锁定缓存 UIDs 防 SL (Doc 04 §4.4)
      const want = clamp(3 + Math.round(this.stats.removalCandidateBonus || 0), 1, 6);
      const validCached = (inst.cachedRemovalUids || []).filter((uid) => nonDerived.some((c) => c.uid === uid));
      if (validCached.length > 0) {
        return { ok: true, mode: 'random', candidates: validCached.map((uid) => this.getSkillByUid(uid)) };
      }
      const picked = this.rng.get('misc').shuffle(nonDerived).slice(0, Math.min(want, nonDerived.length));
      inst.cachedRemovalUids = picked.map((c) => c.uid);
      return { ok: true, mode: 'random', candidates: picked };
    }

    confirmUseRemovalItem(instId, zone, skillUid) {
      const arr = zone === 'stash' ? this.stashItems : this.bpItems;
      const inst = arr.find((x) => x.instanceId === instId);
      if (!inst) return { ok: false, reason: '道具不存在' };
      const ok = this.removeSkillByUid(skillUid);
      if (!ok) return { ok: false, reason: '技能移除失败' };

      this.removedSkillCount += 1;
      const keep = this.rng.get('misc').next() < (this.stats.removalFreeKeepChancePct || 0);
      if (!keep) {
        this.removeItemInstance(instId, zone);
      } else {
        inst.cachedRemovalUids = null;
        this.emit('toast', '✨ 余烬触发：删牌道具未销毁！');
      }
      this.clearUndoHistory();
      ASTRAL.Audio.expand();
      return { ok: true, kept: keep };
    }

    // 秘境事件提交
    resolveRealmAltar(inscriptionId, targetSlotId) {
      if (!this.secretEvent || this.secretEvent.type !== 'altar' || this.secretEvent.resolved) return false;
      const ps = this.permSlots.find((s) => s.slotId === targetSlotId);
      if (!ps) return false;
      ps.inscriptionId = inscriptionId;
      this.secretEvent.resolved = true;
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.portalOpen();
      return true;
    }

    resolveRealmScrollResonance() {
      if (!this.secretEvent || this.secretEvent.type !== 'scroll' || this.secretEvent.resolved) return false;
      this.addSkillToDeck(this.secretEvent.resonanceSkillId);
      this.secretEvent.resolved = true;
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return true;
    }

    payRealmScrollBlood() {
      if (!this.secretEvent || this.secretEvent.type !== 'scroll' || this.secretEvent.resolved || this.secretEvent.bloodPaid) return false;
      const cost = Math.round(this.interwaveBaseHp * 0.25);
      this.interwaveBaseHp = Math.max(1, this.interwaveBaseHp - cost);
      this.hp = Math.min(this.interwaveBaseHp, this.stats.maxHp);
      this.secretEvent.bloodPaid = true;
      this.clearUndoHistory();
      ASTRAL.Audio.hurt();
      return true;
    }

    pickRealmScrollBlood(skillId) {
      if (!this.secretEvent || this.secretEvent.type !== 'scroll' || this.secretEvent.resolved || !this.secretEvent.bloodPaid) return false;
      this.addSkillToDeck(skillId);
      this.secretEvent.resolved = true;
      ASTRAL.Audio.buy();
      return true;
    }

    resolveRealmScrollTrade(oldUid) {
      if (!this.secretEvent || this.secretEvent.type !== 'scroll' || this.secretEvent.resolved) return null;
      const card = this.getSkillByUid(oldUid);
      if (!card) return null;
      const oldDef = ASTRAL.SKILLS_DATA.SKILLS[card.skillId];
      const nextTier = Math.min(5, oldDef.tier + 1);
      const pool = ASTRAL.SKILLS_DATA.DRAFTABLE_SKILL_IDS.filter((id) => ASTRAL.SKILLS_DATA.SKILLS[id].tier === nextTier);
      const newId = this.rng.get('event').pick(pool);
      this.removeSkillByUid(oldUid);
      this.removedSkillCount += 1;
      this.addSkillToDeck(newId);
      this.secretEvent.resolved = true;
      this.clearUndoHistory();
      ASTRAL.Audio.expand();
      return ASTRAL.SKILLS_DATA.SKILLS[newId];
    }

    resolveRealmGemExtract(socketIdx) {
      if (!this.secretEvent || this.secretEvent.type !== 'gem' || this.secretEvent.resolved) return { ok: false, reason: '事件无效' };
      const g = this.gemSockets[socketIdx];
      if (!g) return { ok: false, reason: '该槽位为空' };
      const def = ASTRAL.DATA.ITEMS[g.defId];
      // 寻找背包或暂存区合法空格 (防满仓吞石锁! Doc 14 §6.2)
      let fit = ASTRAL.GRID.findFirstFit(def, ASTRAL.GRID.BP_COLS, ASTRAL.GRID.BP_ROWS, this.bpMask, this.bpItems);
      let zone = 'bp';
      if (!fit) {
        fit = ASTRAL.GRID.findFirstFit(def, this.stashCols, this.stashRows, null, this.stashItems);
        zone = 'stash';
      }
      if (!fit) {
        return { ok: false, reason: '背包与暂存区已满，请先整理或扩格腾出 1 格空位！' };
      }
      this.gemSockets[socketIdx] = null;
      const inst = {
        instanceId: g.instanceId,
        defId: g.defId,
        x: fit.x,
        y: fit.y,
        rot: 0,
        paidPrice: g.paidPrice || 0,
        acquiredOrder: this.nextInstSeq,
        totalExp: g.totalExp || 1,
      };
      if (zone === 'bp') this.bpItems.push(inst);
      else this.stashItems.push(inst);
      this.secretEvent.resolved = true;
      this.clearUndoHistory();
      this.recalcStats();
      ASTRAL.Audio.expand();
      return { ok: true, zone };
    }

    resolveRealmGemGift() {
      if (!this.secretEvent || this.secretEvent.type !== 'gem' || this.secretEvent.resolved) return false;
      const defId = this.secretEvent.giftGemId;
      const def = ASTRAL.DATA.ITEMS[defId];
      let fit = ASTRAL.GRID.findFirstFit(def, ASTRAL.GRID.BP_COLS, ASTRAL.GRID.BP_ROWS, this.bpMask, this.bpItems);
      let zone = 'bp';
      if (!fit) {
        fit = ASTRAL.GRID.findFirstFit(def, this.stashCols, this.stashRows, null, this.stashItems);
        zone = 'stash';
      }
      if (fit) {
        const inst = { instanceId: this.allocInstId('gift'), defId, x: fit.x, y: fit.y, rot: 0, paidPrice: 0, acquiredOrder: this.nextInstSeq, totalExp: 1 };
        if (zone === 'bp') this.bpItems.push(inst);
        else this.stashItems.push(inst);
      } else {
        this.lootList.push({ rowId: this.allocUid('loot'), kind: 'freeItem', claimedItem: { defId, paidPrice: 0, totalExp: 1 }, label: '晶匣馈赠' });
      }
      this.secretEvent.resolved = true;
      this.clearUndoHistory();
      ASTRAL.Audio.buy();
      return true;
    }

    // ==================== 开战双重校验 (Doc 18 §3.4) ====================
    validateStartNextWave() {
      const errors = [];
      if (this.permSlots.length < 1 || this.permSlots.length > 6) {
        errors.push(`常驻充能槽总数须在 1～6 之间（当前 ${this.permSlots.length}）`);
      }
      const hasWeapon = this.bpItems.some((it) => ASTRAL.DATA.ITEMS[it.defId] && ASTRAL.DATA.ITEMS[it.defId].category === 'weapon');
      if (!hasWeapon) {
        errors.push('背包已解锁格内必须至少部署 1 把可攻击武器（暂存区不计）');
      }
      const hasSkill = this.ownedSkills.some((c) => ASTRAL.SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived');
      if (!hasSkill) {
        errors.push('必须至少持有 1 张非衍生可循环技能');
      }
      const paidUnclaimed = this.lootList.filter((r) => r.kind === 'chest' && r.opened && r.claimedItem).length;
      const otherLoot = this.lootList.length - paidUnclaimed;
      return { ok: errors.length === 0, errors, paidUnclaimed, otherLoot, totalLoot: this.lootList.length };
    }

    commitAndStartNextWave() {
      // 固化槽栈退补牌 (Doc 07 §5.2)
      const currentModIds = new Set(this.permSlots.map((s) => s.moduleInstId).filter(Boolean));
      const returnedUids = [];
      for (let i = (this.interwaveSlotSnapshot || []).length - 1; i >= 0; i--) {
        const snap = this.interwaveSlotSnapshot[i];
        if (snap.moduleInstId && !currentModIds.has(snap.moduleInstId) && snap.cardUid) {
          if (this.getSkillByUid(snap.cardUid) && !this.waitingQueue.includes(snap.cardUid)) {
            returnedUids.push(snap.cardUid);
          }
        }
      }
      if (returnedUids.length) {
        this.waitingQueue = returnedUids.concat(this.waitingQueue);
      }
      this.fillEmptySlotsFromQueue();
      // 能量按最终能耗封顶
      for (const ps of this.permSlots) {
        if (ps.cardUid) ps.energy = Math.min(ps.energy, this.getEffectiveEnergyCost(ps, false));
      }

      this.lootList = [];
      this.secretEvent = null;
      this.wave += 1;
      this.startWaveCombat();
    }

    // ==================== 终局结算与墓碑落盘 (Doc 14 §7, 16 §2, 17 §2.2) ====================
    finishRun(outcome, showFinalLootFirst) {
      const { SaveManager, calcStardustBreakdown } = ASTRAL;
      this.paused = true;

      const dust = calcStardustBreakdown(
        {
          outcome,
          mode: this.mode,
          difficulty: this.difficulty,
          heroId: this.heroId,
          clearedWaves: this.clearedWaves,
          bossKills: this.bossKills,
          eliteKills: this.eliteKills,
          specialKills: this.specialKills,
          validKills: this.totalValidKills,
          isSandbox: this.isSandbox,
        },
        SaveManager.meta
      );

      // 终局快照成就核验
      if (outcome === 'victory') {
        this.tryUnlockAchievement('ach_clear_d1');
        if (this.difficulty >= 3) {
          this.tryUnlockAchievement('ach_clear_d3');
          if (this.metaSnapshot && this.metaSnapshot.disabled) {
            this.tryUnlockAchievement('ach_purist_d3');
          }
        }
        const hasMelee = this.bpItems.some((it) => {
          const d = ASTRAL.DATA.ITEMS[it.defId];
          return d && d.weapon && d.weapon.kind === 'melee';
        });
        if (hasMelee) this.tryUnlockAchievement('ach_melee_win');
        const nonDerived = this.ownedSkills.filter((c) => ASTRAL.SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived').length;
        if (nonDerived <= 3) this.tryUnlockAchievement('ach_minimalist_deck');
      }

      const report = {
        runId: this.runId,
        outcome,
        mode: this.mode,
        difficulty: this.difficulty,
        heroId: this.heroId,
        souls: this.soulIds.slice(),
        clearedWaves: this.clearedWaves,
        wave: this.wave,
        combatTimeSec: this.combatTimeSec,
        validKills: this.totalValidKills,
        eliteKills: this.eliteKills,
        bossKills: this.bossKills,
        specialKills: this.specialKills,
        gold: this.gold,
        seed: this.rng ? this.rng.masterSeedText : '',
        deathCause: outcome === 'defeat' ? this.deathCause : outcome === 'abandoned' ? '主动放弃结算' : '',
        isSandbox: this.isSandbox,
        whiteboard: !!(this.metaSnapshot && this.metaSnapshot.disabled),
        blockedAntiFarm: dust.blocked,
        dust,
        finalSkills: this.ownedSkills.map((c) => c.skillId),
        finalGems: this.gemSockets.filter(Boolean).map((g) => ({ defId: g.defId, totalExp: g.totalExp })),
        finalRelics: this.bpItems.concat(this.stashItems).filter((x) => ASTRAL.DATA.ITEMS[x.defId].category === 'relic').map((x) => x.defId),
      };

      // 【关键保存时点 ②：当帧立碑落盘，幂等结算星尘】(Doc 17 §2.2)
      report.newUnlocks = SaveManager.commitRunTermination(report);
      this.lastSettlementReport = report;

      if (showFinalLootFirst && this.lootList.length > 0) {
        this.phase = 'final_loot';
        this.emit('enterFinalLoot', report);
      } else {
        this.phase = 'settled';
        this.emit('settled', report);
      }
    }

    // ==================== 统计记录辅助 ====================
    recordDamage(key, name, kind, dmg) {
      if (dmg <= 0) return;
      for (const t of [this.telemetry, this.waveTelemetry]) {
        if (!t.dmgBySource[key]) t.dmgBySource[key] = { name, kind, dmg: 0 };
        t.dmgBySource[key].dmg += dmg;
      }
    }

    recordWeaponAttack(instId, name) {
      for (const t of [this.telemetry, this.waveTelemetry]) {
        if (!t.weaponStats[instId]) t.weaponStats[instId] = { name, attacks: 0, chargeGen: 0, triggers: 0 };
        t.weaponStats[instId].attacks += 1;
      }
    }

    recordWeaponCharge(instId, amt) {
      if (amt <= 0) return;
      for (const t of [this.telemetry, this.waveTelemetry]) {
        if (t.weaponStats[instId]) t.weaponStats[instId].chargeGen += amt;
      }
    }

    recordWeaponTrigger(instId) {
      for (const t of [this.telemetry, this.waveTelemetry]) {
        if (t.weaponStats[instId]) t.weaponStats[instId].triggers += 1;
      }
    }

    recordSkillCast(skillId, name, isEcho) {
      for (const t of [this.telemetry, this.waveTelemetry]) {
        if (!t.skillCasts[skillId]) t.skillCasts[skillId] = { name, casts: 0, echoes: 0 };
        if (isEcho) t.skillCasts[skillId].echoes += 1;
        else t.skillCasts[skillId].casts += 1;
      }
    }

    // ==================== 检查点序列化与反序列化 (Doc 17 §3) ====================
    serializeCheckpoint() {
      return {
        runId: this.runId,
        rng: this.rng.serialize(),
        mode: this.mode,
        difficulty: this.difficulty,
        heroId: this.heroId,
        soulIds: this.soulIds,
        metaSnapshot: this.metaSnapshot,
        wave: this.wave,
        clearedWaves: this.clearedWaves,
        combatTimeSec: this.combatTimeSec,
        gold: this.gold,
        hp: this.hp,
        interwaveBaseHp: this.interwaveBaseHp,
        lastInterwaveHeal: this.lastInterwaveHeal,
        revivesLeft: this.revivesLeft,
        draftRerollsLeft: this.draftRerollsLeft,
        bpMask: this.bpMask,
        bpInitialUnlocked: this.bpInitialUnlocked,
        bpItems: this.bpItems,
        stashCols: this.stashCols,
        stashRows: this.stashRows,
        stashItems: this.stashItems,
        gemSockets: this.gemSockets,
        nextInstSeq: this.nextInstSeq,
        nextUid: this.nextUid,
        expandEarned: this.expandEarned,
        expandPending: this.expandPending,
        expandProgress: this.expandProgress,
        ownedSkills: this.ownedSkills,
        permSlots: this.permSlots,
        tempSlots: this.tempSlots,
        waitingQueue: this.waitingQueue,
        rechargingZone: this.rechargingZone,
        interwaveSlotSnapshot: this.interwaveSlotSnapshot,
        removalBoughtCount: this.removalBoughtCount,
        removedSkillCount: this.removedSkillCount,
        skipDraftCount: this.skipDraftCount,
        bookBought: this.bookBought,
        bookBonusQuotas: this.bookBonusQuotas,
        bookBaseQuotas: this.bookBaseQuotas,
        freeRerollsLeft: this.freeRerollsLeft,
        shopRerollCountWave: this.shopRerollCountWave,
        merchantOffers: this.merchantOffers,
        merchantSaleCells: this.merchantSaleCells,
        lootList: this.lootList,
        secretEvent: this.secretEvent,
        growthLedger: this.growthLedger,
        growthCaps: this.growthCaps,
        activeBuffs: this.activeBuffs,
        bondState: this.bondState,
        summons: this.summons,
        totalValidKills: this.totalValidKills,
        eliteKills: this.eliteKills,
        bossKills: this.bossKills,
        specialKills: this.specialKills,
        telemetry: this.telemetry,
      };
    }

    loadFromCheckpoint(cp) {
      this.resetEmptyState();
      const clone = JSON.parse(JSON.stringify(cp));
      this.runId = clone.runId;
      this.rng = ASTRAL.RngHub.deserialize(clone.rng);
      this.mode = clone.mode;
      this.difficulty = clone.difficulty;
      this.heroId = clone.heroId;
      this.soulIds = clone.soulIds || [];
      this.metaSnapshot = clone.metaSnapshot;
      this.wave = clone.wave;
      this.clearedWaves = clone.clearedWaves;
      this.combatTimeSec = clone.combatTimeSec || 0;
      this.gold = clone.gold || 0;
      this.hp = clone.hp || 100;
      this.interwaveBaseHp = clone.interwaveBaseHp || this.hp;
      this.lastInterwaveHeal = clone.lastInterwaveHeal || 0;
      this.revivesLeft = clone.revivesLeft || 0;
      this.draftRerollsLeft = clone.draftRerollsLeft || 0;
      this.bpMask = clone.bpMask;
      this.bpInitialUnlocked = clone.bpInitialUnlocked || 16;
      this.bpItems = clone.bpItems || [];
      this.stashCols = clone.stashCols || 4;
      this.stashRows = clone.stashRows || 2;
      this.stashItems = clone.stashItems || [];
      this.gemSockets = clone.gemSockets || [null, null, null];
      this.nextInstSeq = clone.nextInstSeq || 100;
      this.nextUid = clone.nextUid || 100;
      this.expandEarned = clone.expandEarned || 0;
      this.expandPending = clone.expandPending || 0;
      this.expandProgress = clone.expandProgress || 0;
      this.ownedSkills = clone.ownedSkills || [];
      this.permSlots = clone.permSlots || [];
      this.tempSlots = clone.tempSlots || [];
      this.waitingQueue = clone.waitingQueue || [];
      this.rechargingZone = clone.rechargingZone || [];
      this.interwaveSlotSnapshot = clone.interwaveSlotSnapshot || [];
      this.removalBoughtCount = clone.removalBoughtCount || 0;
      this.removedSkillCount = clone.removedSkillCount || 0;
      this.skipDraftCount = clone.skipDraftCount || 0;
      this.bookBought = clone.bookBought || [0, 0, 0, 0, 0];
      this.bookBonusQuotas = clone.bookBonusQuotas || [0, 0, 0, 0, 0];
      this.bookBaseQuotas = clone.bookBaseQuotas || [1, 1, 1, 1, 1];
      this.freeRerollsLeft = clone.freeRerollsLeft || 0;
      this.shopRerollCountWave = clone.shopRerollCountWave || 0;
      this.merchantOffers = clone.merchantOffers || [];
      this.merchantSaleCells = clone.merchantSaleCells || [];
      this.lootList = clone.lootList || [];
      this.secretEvent = clone.secretEvent || null;
      this.growthLedger = clone.growthLedger || {};
      this.growthCaps = clone.growthCaps || {};
      this.activeBuffs = clone.activeBuffs || [];
      this.bondState = Object.assign(this.bondState, clone.bondState || {});
      this.summons = clone.summons || [];
      this.totalValidKills = clone.totalValidKills || 0;
      this.eliteKills = clone.eliteKills || 0;
      this.bossKills = clone.bossKills || 0;
      this.specialKills = clone.specialKills || 0;
      this.telemetry = clone.telemetry || this.createEmptyTelemetry();

      this.phase = 'interwave';
      this.recalcStats();
      this.emit('enterInterwave', { wave: this.wave, hasEvent: !!this.secretEvent, resumed: true });
    }
  }

  ASTRAL.GameEngine = GameEngine;
})(window);

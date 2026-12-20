// 《代号：星界秘匣》Headless 纯逻辑战斗与背包内核（零 DOM/Canvas 依赖，可在 Node.js 直接运行）
(function (root) {
  'use strict';

  const DATA = typeof module !== 'undefined' && module.exports
    ? require('./data.js')
    : root.GAME_DATA;

  const ARENA_W = 860;
  const ARENA_H = 560;

  // 统一双维冷却加速公式（支持负向冷却速度的分段防崩盘公式 + 溢出转多发概率）
  function calcCooldownBreakdown(baseCd, flatReduce, hastePct) {
    const floorBase = Math.max(0.3, baseCd * 0.3);
    const effBase = Math.max(floorBase, baseCd - flatReduce);
    const speedMult = hastePct >= 0 ? (1 + hastePct) : (1 / (1 - hastePct));
    const rawCd = effBase / speedMult;
    const finalCd = Math.max(DATA.HARD_CD_FLOOR, rawCd);
    const extraTriggerExp = rawCd < DATA.HARD_CD_FLOOR ? (DATA.HARD_CD_FLOOR / rawCd - 1) : 0;
    return {
      baseCd,
      flatReduce,
      hastePct,
      effBase,
      speedMult,
      rawCd,
      finalCd,
      extraTriggerExp,
    };
  }

  class GameEngine {
    constructor() {
      this.arenaW = ARENA_W;
      this.arenaH = ARENA_H;
      this.uidCounter = 1;
      this.attackIdCounter = 1;
      this.events = []; // 渲染与音频消费的事件队列
      this.resetRun(false);
    }

    nextUid(prefix) {
      return `${prefix}_${this.uidCounter++}`;
    }

    emit(type, payload) {
      if (this.events.length < 400) {
        this.events.push({ type, ...payload });
      }
    }

    drainEvents() {
      const out = this.events;
      this.events = [];
      return out;
    }

    resetRun(isSandbox = false, heroId = 'hero_astra') {
      this.isSandbox = isSandbox;
      this.hero = DATA.HEROES.find((h) => h.id === heroId) || DATA.HEROES[0];
      this.phase = 'combat'; // 'combat' | 'interwave' | 'victory' | 'gameover'
      this.waveIndex = 0;
      this.waveTimer = 0;
      this.spawnTimer = 0;
      this.autoPilot = true;
      this.paused = false;
      this.speedMult = 1;
      this.timeElapsed = 0;

      // 经济与删卡门槛
      this.gold = isSandbox ? 999 : 30;
      this.kills = 0;
      this.totalCasts = 0;
      this.removalCount = 0;
      this.shopRerollCount = 0;
      this.pendingGridExpands = 0;

      // 玩家实体
      this.player = {
        x: ARENA_W / 2,
        y: ARENA_H / 2,
        vx: 0,
        vy: 0,
        radius: 16,
        hp: 120,
        maxHp: 120,
        invulnTimer: 0,
        hitFlash: 0,
        facingX: 1,
        facingY: 0,
      };

      // 临时战斗 Buff（如星轨加速 / 构装超频 / 军团号角）
      this.tempBuffs = {
        hasteBonus: 0,
        hasteTimer: 0,
        summonHasteBonus: 0,
        summonHasteTimer: 0,
        waveSummonDmgBonus: 0,
      };

      // 6x5 背包网格解锁掩码（沙盒全解锁，正常局按代行者初始异形解锁）
      this.unlockedGrid = [];
      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        const row = [];
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          row.push(isSandbox ? true : Boolean(this.hero.gridMask[y][x]));
        }
        this.unlockedGrid.push(row);
      }

      // 背包物品与存储暂存区
      this.backpackItems = [];
      this.stashItems = [];
      this.activeSynergies = [];
      this.gemCounts = {};
      this.itemRuntime = new Map();

      // 独立技能队列系统（玩家不可手动改序）
      this.waitingQueue = [];
      this.rechargingSkills = [];
      this.chargeSlots = [
        {
          slotId: 'base_slot_0',
          badge: DATA.SLOT_PALETTE[0].badge,
          label: DATA.SLOT_PALETTE[0].name,
          color: DATA.SLOT_PALETTE[0].color,
          sourceModuleInstanceId: null,
          enchantMods: [],
          flags: { disableAutoCharge: false },
          computed: { energyCostMult: 1, dmgMult: 1, multicastPct: 0, onCastChargeOthers: 0, selfHpCostPct: 0 },
          currentSkill: null,
          currentEnergy: 0,
          state: 'idle',
          lastCycleAt: 0,
        },
      ];

      // 战场实体
      this.enemies = [];
      this.projectiles = [];
      this.summons = [];
      this.pickups = [];
      this.effects = [];
      this.particles = [];
      this.floatTexts = [];
      this.attackContexts = new Map();
      this.eliteSpawnedThisWave = false;
      this.bossSpawnedThisWave = false;

      // 波间状态
      this.skillDraftOffer = null;
      this.shopOffers = [];
      this.shopRemovalOffer = null;

      // 遥测与 DPS 统计
      this.telemetry = {
        totalDamage: 0,
        weaponDamage: 0,
        skillDamage: 0,
        poisonDamage: 0,
        summonDamage: 0,
        totalWeaponHits: 0,
        totalAttackChargeGen: 0,
        totalAutoChargeGen: 0,
        multicastCount: 0,
        bySkill: {},
        byWeapon: {},
      };

      // 初始构筑
      if (isSandbox) {
        this._setupSandboxBuild();
      } else {
        this._setupStarterBuild();
      }

      this.recalculateBuild();
      this.player.hp = this.stats.maxHp;
      this._fillIdleSlotsFromQueue();
      this._startWave(isSandbox ? 5 : 0);
    }

    _setupStarterBuild() {
      for (const s of this.hero.starterItems) {
        this.placeItemOnGrid(this.createItemInstance(s.defId), s.x, s.y, s.rot || 0);
      }
      for (const skId of this.hero.starterSkills) {
        this.addSkillToQueue(skId);
      }
    }

    _setupSandboxBuild() {
      // 满配 6x5 沙盒套娃构建：近战巨剑产电 + 穿云弓 + 双星短刃高速点火 + 4 个不同附魔槽 + 沙漏/发条/晶石羁绊
      this.placeItemOnGrid(this.createItemInstance('wpn_cleave_blade'), 0, 0, 0);
      this.placeItemOnGrid(this.createItemInstance('acc_clockwork'), 1, 1, 0);
      this.placeItemOnGrid(this.createItemInstance('wpn_pierce_bow'), 2, 0, 0);
      this.placeItemOnGrid(this.createItemInstance('acc_prism_focus'), 3, 0, 0);
      this.placeItemOnGrid(this.createItemInstance('wpn_bounce_wand'), 4, 0, 0);
      this.placeItemOnGrid(this.createItemInstance('wpn_twin_daggers'), 1, 0, 0);

      this.placeItemOnGrid(this.createItemInstance('acc_hourglass'), 1, 2, 0);
      this.placeItemOnGrid(this.createItemInstance('slot_swift'), 2, 2, 0);
      this.placeItemOnGrid(this.createItemInstance('acc_arcane_amp'), 3, 2, 0);
      this.placeItemOnGrid(this.createItemInstance('slot_battery'), 4, 2, 0);
      this.placeItemOnGrid(this.createItemInstance('slot_cannon'), 0, 4, 0);
      this.placeItemOnGrid(this.createItemInstance('slot_blood'), 2, 4, 0);

      this.placeItemOnGrid(this.createItemInstance('acc_charge_lens'), 3, 1, 0);
      this.placeItemOnGrid(this.createItemInstance('acc_blood_chalice'), 0, 3, 0);
      this.placeItemOnGrid(this.createItemInstance('acc_pulse_core'), 5, 2, 0);

      // 填满副晶石激活多组羁绊（时间×2 + 湮灭×2 + 现实×1 + 活力×1）
      this.placeItemOnGrid(this.createItemInstance('gem_time'), 5, 0, 0);
      this.placeItemOnGrid(this.createItemInstance('gem_time'), 5, 1, 0);
      this.placeItemOnGrid(this.createItemInstance('gem_void'), 5, 3, 0);
      this.placeItemOnGrid(this.createItemInstance('gem_void'), 5, 4, 0);
      this.placeItemOnGrid(this.createItemInstance('gem_reality'), 4, 4, 0);
      this.placeItemOnGrid(this.createItemInstance('gem_vital'), 3, 3, 0);

      // 8 张高联动技能（覆盖三流派 + 充能型大招 + 套娃）
      [
        'venom_arrow', 'orbit_surge', 'star_turret', 'plague_orb',
        'arcane_echo', 'venom_detonate', 'chrono_rift', 'legion_horn',
      ].forEach((id) => this.addSkillToQueue(id));
    }

    createItemInstance(defId) {
      return {
        instanceId: this.nextUid('item'),
        defId,
        gridX: -1,
        gridY: -1,
        rotation: 0,
      };
    }

    // === 背包网格操作 ===
    canPlaceItem(defId, gridX, gridY, rotation, ignoreInstanceId = null) {
      const def = DATA.ITEMS[defId];
      if (!def) return false;
      const { shape } = DATA.getRotatedShapeAndStars(def, rotation);

      const occupied = new Set();
      for (const it of this.backpackItems) {
        if (it.instanceId === ignoreInstanceId) continue;
        const idef = DATA.ITEMS[it.defId];
        const rot = DATA.getRotatedShapeAndStars(idef, it.rotation);
        for (const [dx, dy] of rot.shape) {
          occupied.add(`${it.gridX + dx},${it.gridY + dy}`);
        }
      }

      for (const [dx, dy] of shape) {
        const cx = gridX + dx;
        const cy = gridY + dy;
        if (cx < 0 || cx >= DATA.GRID_COLS || cy < 0 || cy >= DATA.GRID_ROWS) return false;
        if (!this.unlockedGrid[cy][cx]) return false;
        if (occupied.has(`${cx},${cy}`)) return false;
      }

      // 槽位数量上限校验
      if (def.category === 'slotModule') {
        const alreadyInGrid = this.backpackItems.some((i) => i.instanceId === ignoreInstanceId);
        const currentSlots = 1 + this.backpackItems.filter((i) => DATA.ITEMS[i.defId].category === 'slotModule').length;
        if (!alreadyInGrid && currentSlots >= DATA.MAX_SLOTS) return false;
      }
      return true;
    }

    placeItemOnGrid(itemInst, gridX, gridY, rotation) {
      if (!this.canPlaceItem(itemInst.defId, gridX, gridY, rotation, itemInst.instanceId)) {
        return false;
      }
      // 如果原本在暂存区则移除
      this.stashItems = this.stashItems.filter((i) => i.instanceId !== itemInst.instanceId);
      const existing = this.backpackItems.find((i) => i.instanceId === itemInst.instanceId);
      if (existing) {
        existing.gridX = gridX;
        existing.gridY = gridY;
        existing.rotation = rotation;
      } else {
        itemInst.gridX = gridX;
        itemInst.gridY = gridY;
        itemInst.rotation = rotation;
        this.backpackItems.push(itemInst);
      }
      this.recalculateBuild();
      return true;
    }

    moveItemToStash(instanceId) {
      const idx = this.backpackItems.findIndex((i) => i.instanceId === instanceId);
      if (idx === -1) return false;
      const [item] = this.backpackItems.splice(idx, 1);
      item.gridX = -1;
      item.gridY = -1;
      this.stashItems.push(item);
      this.recalculateBuild();
      return true;
    }

    sellItem(instanceId) {
      // 战斗场景严禁出售/删除物品，仅波间商店场景允许
      if (this.phase !== 'interwave') return false;
      let item = null;
      let idx = this.backpackItems.findIndex((i) => i.instanceId === instanceId);
      if (idx !== -1) {
        [item] = this.backpackItems.splice(idx, 1);
      } else {
        idx = this.stashItems.findIndex((i) => i.instanceId === instanceId);
        if (idx !== -1) [item] = this.stashItems.splice(idx, 1);
      }
      if (!item) return false;
      const def = DATA.ITEMS[item.defId];
      const refund = Math.max(5, Math.floor(def.price * 0.6));
      this.gold += refund;
      this.recalculateBuild();
      return true;
    }

    canExpandCell(x, y) {
      if (this.pendingGridExpands <= 0) return false;
      if (x < 0 || x >= DATA.GRID_COLS || y < 0 || y >= DATA.GRID_ROWS) return false;
      if (this.unlockedGrid[y][x]) return false;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      return dirs.some(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        return nx >= 0 && nx < DATA.GRID_COLS && ny >= 0 && ny < DATA.GRID_ROWS && this.unlockedGrid[ny][nx];
      });
    }

    expandGridCell(x, y) {
      if (!this.canExpandCell(x, y)) return false;
      this.unlockedGrid[y][x] = true;
      this.pendingGridExpands--;
      return true;
    }

    // === 属性、星标邻格与槽位同步重算 ===
    recalculateBuild() {
      const cellToItem = new Map();
      const itemStarsMap = new Map(); // instanceId -> [[x,y]...]

      for (const it of this.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        const { shape, stars } = DATA.getRotatedShapeAndStars(def, it.rotation);
        for (const [dx, dy] of shape) {
          cellToItem.set(`${it.gridX + dx},${it.gridY + dy}`, it);
        }
        itemStarsMap.set(it.instanceId, stars.map(([dx, dy]) => [it.gridX + dx, it.gridY + dy]));
      }

      // 计算星标邻格加成（同一来源对同一目标仅生效一次，防止多格重复叠加）
      const starBuffsByTarget = new Map(); // targetInstanceId -> [{ sourceName, mod }]
      for (const src of this.backpackItems) {
        const srcDef = DATA.ITEMS[src.defId];
        if (!srcDef.starMods || srcDef.starMods.length === 0) continue;
        const starCoords = itemStarsMap.get(src.instanceId) || [];
        const touchedTargets = new Set();
        for (const [sx, sy] of starCoords) {
          const target = cellToItem.get(`${sx},${sy}`);
          if (target && target.instanceId !== src.instanceId) {
            touchedTargets.add(target.instanceId);
          }
        }
        for (const tid of touchedTargets) {
          if (!starBuffsByTarget.has(tid)) starBuffsByTarget.set(tid, []);
          for (const mod of srcDef.starMods) {
            starBuffsByTarget.get(tid).push({ sourceName: srcDef.name, mod });
          }
        }
      }

      // 统计副晶石与羁绊
      const gemCounts = {};
      for (const it of this.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        if (def.category === 'subGem' && def.gemType) {
          gemCounts[def.gemType] = (gemCounts[def.gemType] || 0) + 1;
        }
      }
      this.gemCounts = gemCounts;
      this.activeSynergies = DATA.SYNERGIES.filter((syn) =>
        Object.entries(syn.req).every(([k, v]) => (gemCounts[k] || 0) >= v)
      );
      const hasSyn = (id) => this.activeSynergies.some((s) => s.id === id);

      // 汇总全局属性
      let maxHp = 120;
      let moveSpeedPct = 0;
      let attackPowerPct = 0;
      let skillPowerFlat = 18;
      let skillPowerPct = 0;
      let attackCharge = 3; // 每次命中基础攻击充能
      let autoCharge = 1.2; // 基础每秒同步自动充能
      let autoChargePct = 0;
      let cdFlatReduce = 0;
      let cdHastePct = this.tempBuffs.hasteTimer > 0 ? this.tempBuffs.hasteBonus : 0;
      let penetrationPct = 0;
      let lifeOnKill = 0;
      let killSkillPower = 0;
      let skipGoldPct = 0;
      let goldGainPct = 0;
      let shopRerollCostPct = 0;
      let slotEnergyCostPctGlobal = 0;
      let globalMulticastPct = 0;
      let summonDmgPct = this.tempBuffs.waveSummonDmgBonus;
      let summonDurPct = 0;

      const applyMod = (mod) => {
        switch (mod.stat) {
          case 'maxHp': maxHp += mod.value; break;
          case 'moveSpeed': moveSpeedPct += mod.value; break;
          case 'attackPower': attackPowerPct += mod.value; break;
          case 'skillPower': skillPowerPct += mod.value; break;
          case 'attackCharge': attackCharge += mod.value; break;
          case 'autoCharge': autoCharge += mod.value; break;
          case 'autoChargePct': autoChargePct += mod.value; break;
          case 'cdFlatReduce': cdFlatReduce += mod.value; break;
          case 'cdHastePct': cdHastePct += mod.value; break;
          case 'penetrationPct': penetrationPct += mod.value; break;
          case 'lifeOnKill': lifeOnKill += mod.value; break;
          case 'killSkillPower': killSkillPower += mod.value; break;
          case 'skipGoldPct': skipGoldPct += mod.value; break;
          case 'goldGainPct': goldGainPct += mod.value; break;
          case 'shopRerollCostPct': shopRerollCostPct += mod.value; break;
          case 'slotEnergyCostPctGlobal': slotEnergyCostPctGlobal += mod.value; break;
          case 'summonDmgPct': summonDmgPct += mod.value; break;
          default: break;
        }
      };

      // 代行者自身正负面特质
      if (this.hero && this.hero.traits) {
        for (const mod of this.hero.traits) applyMod(mod);
      }

      for (const it of this.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        for (const mod of (def.mods || [])) applyMod(mod);
      }

      // 羁绊全局加成
      if (hasSyn('syn_endless_flow')) autoCharge += 2.5;
      if (hasSyn('syn_soul_reaper')) { attackCharge += 1; goldGainPct += 0.15; }
      if (hasSyn('syn_time_twister')) { cdHastePct += 0.25; globalMulticastPct += 0.20; }
      if (hasSyn('syn_legion_vigor')) { maxHp += 60; summonDmgPct += 0.40; summonDurPct += 0.40; }
      if (hasSyn('syn_world_annihilate')) {
        // 每 1% 穿透提供 +3% 技能强度
        skillPowerPct += penetrationPct * 3.0;
      }

      // 灵魂晶石击杀成长
      skillPowerFlat += this.kills * killSkillPower;

      // 应用自动充能百分比（同样允许负值但不低于 0）
      const effAutoCharge = Math.max(0, autoCharge * Math.max(0, 1 + autoChargePct));
      let effAttackCharge = Math.max(0, attackCharge);

      // 【防死局底线 #1】：攻击充能与自动充能严禁双端同时归零！
      let deadlockGuardActive = false;
      if (effAttackCharge <= 0 && effAutoCharge <= 0) {
        effAttackCharge = 1;
        deadlockGuardActive = true;
      }

      // 基础生存硬下限
      const finalMaxHp = Math.max(10, Math.round(maxHp));
      const finalMoveSpeed = Math.max(95, Math.round(190 * Math.max(0.5, 1 + moveSpeedPct)));
      const finalAttackPowerMult = Math.max(0.25, 1 + attackPowerPct);
      const finalSkillPower = Math.max(5, skillPowerFlat * Math.max(0.3, 1 + skillPowerPct));
      const finalPenetrationMult = 1 + Math.max(0, penetrationPct);

      this.stats = {
        maxHp: finalMaxHp,
        moveSpeed: finalMoveSpeed,
        attackPowerMult: finalAttackPowerMult,
        skillPower: finalSkillPower,
        attackCharge: effAttackCharge,
        autoCharge: effAutoCharge,
        cdFlatReduce,
        cdHastePct,
        penetrationPct,
        penetrationMult: finalPenetrationMult,
        lifeOnKill,
        skipGoldPct,
        goldGainPct,
        shopRerollCostPct,
        slotEnergyCostPctGlobal,
        globalMulticastPct,
        summonDmgMult: Math.max(0.3, 1 + summonDmgPct),
        summonDurMult: Math.max(0.4, 1 + summonDurPct),
        deadlockGuardActive,
      };

      // 更新玩家血量上限（等比防溢出）
      this.player.maxHp = finalMaxHp;
      if (this.player.hp > finalMaxHp) this.player.hp = finalMaxHp;

      // 同步每个物品的运行时星标与双维冷却明细
      const validIds = new Set();
      for (const it of this.backpackItems) {
        validIds.add(it.instanceId);
        const def = DATA.ITEMS[it.defId];
        const prev = this.itemRuntime.get(it.instanceId) || { cdTimer: 0.25 };
        const starList = starBuffsByTarget.get(it.instanceId) || [];

        let localFlat = cdFlatReduce;
        let localHaste = cdHastePct;
        let localPierce = (def.weapon && def.weapon.pierce) || 0;
        let localBounce = (def.weapon && def.weapon.bounce) || 0;
        let localDmgBonus = 0;

        for (const { mod } of starList) {
          if (mod.stat === 'cdFlatReduce') localFlat += mod.value;
          if (mod.stat === 'cdHastePct') localHaste += mod.value;
          if (mod.stat === 'pierce') localPierce += mod.value;
          if (mod.stat === 'bounce') localBounce += mod.value;
          if (mod.stat === 'slotDmgPct') localDmgBonus += mod.value;
        }

        let cdInfo = null;
        if (def.weapon) {
          cdInfo = calcCooldownBreakdown(def.weapon.baseCd, localFlat, localHaste);
        } else if (def.periodic) {
          cdInfo = calcCooldownBreakdown(def.periodic.baseCd, localFlat, localHaste);
        }

        this.itemRuntime.set(it.instanceId, {
          cdTimer: prev.cdTimer,
          starList,
          cdInfo,
          pierce: localPierce,
          bounce: localBounce,
          localDmgMult: Math.max(0.25, 1 + localDmgBonus),
        });
      }
      for (const key of this.itemRuntime.keys()) {
        if (!validIds.has(key)) this.itemRuntime.delete(key);
      }

      // 同步独立充能槽实体（保留现有槽位循环顺序与能量，绑定新旧技能槽模块与星标附魔）
      const activeModuleIds = new Set(
        this.backpackItems
          .filter((i) => DATA.ITEMS[i.defId].category === 'slotModule')
          .map((i) => i.instanceId)
      );

      // 移除已从背包卸下的模块对应槽位（其中的技能安全退回队列头部）
      const keptSlots = [];
      for (const slot of this.chargeSlots) {
        if (!slot.sourceModuleInstanceId || activeModuleIds.has(slot.sourceModuleInstanceId)) {
          keptSlots.push(slot);
        } else if (slot.currentSkill) {
          this.waitingQueue.unshift(slot.currentSkill);
        }
      }
      this.chargeSlots = keptSlots;

      // 为新放入背包的技能槽模块创建独立槽位实体（放于顶部）
      for (const it of this.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        if (def.category !== 'slotModule') continue;
        if (!this.chargeSlots.some((s) => s.sourceModuleInstanceId === it.instanceId)) {
          const palette = DATA.SLOT_PALETTE[this.chargeSlots.length % DATA.SLOT_PALETTE.length];
          this.chargeSlots.unshift({
            slotId: this.nextUid('slot'),
            badge: palette.badge,
            label: def.slotConfig.label,
            color: def.slotConfig.color,
            sourceModuleInstanceId: it.instanceId,
            enchantMods: [],
            flags: { disableAutoCharge: false },
            computed: {},
            currentSkill: null,
            currentEnergy: 0,
            state: 'idle',
            lastCycleAt: 0,
          });
        }
      }

      // 刷新每个独立槽位的附魔属性（自带模块附魔 + 周围 ★ 星标传导）
      for (const slot of this.chargeSlots) {
        const enchantMods = [];
        if (slot.sourceModuleInstanceId) {
          const modItem = this.backpackItems.find((i) => i.instanceId === slot.sourceModuleInstanceId);
          if (modItem) {
            const def = DATA.ITEMS[modItem.defId];
            enchantMods.push(...def.slotConfig.enchantMods.map((m) => ({ source: def.name, mod: m })));
            const starList = starBuffsByTarget.get(modItem.instanceId) || [];
            for (const s of starList) {
              if (['slotDmgPct', 'slotEnergyCostPct', 'slotMulticastPct', 'slotOnCastChargeOthers', 'slotSelfHpCostPct'].includes(s.mod.stat)) {
                enchantMods.push({ source: `★${s.sourceName}`, mod: s.mod });
              }
            }
          }
        }
        slot.enchantMods = enchantMods;

        let energyCostPct = slotEnergyCostPctGlobal;
        let dmgPct = 0;
        let multicastPct = globalMulticastPct;
        let onCastChargeOthers = 0;
        let selfHpCostPct = 0;
        let disableAutoCharge = false;

        for (const { mod } of enchantMods) {
          if (mod.stat === 'slotEnergyCostPct') energyCostPct += mod.value;
          if (mod.stat === 'slotDmgPct') dmgPct += mod.value;
          if (mod.stat === 'slotMulticastPct') multicastPct += mod.value;
          if (mod.stat === 'slotOnCastChargeOthers') onCastChargeOthers += mod.value;
          if (mod.stat === 'slotSelfHpCostPct') selfHpCostPct += mod.value;
          if (mod.stat === 'disableAutoCharge') disableAutoCharge = true;
        }

        slot.flags = { disableAutoCharge };
        slot.computed = {
          energyCostMult: Math.max(0.35, 1 + energyCostPct),
          dmgMult: Math.max(0.3, 1 + dmgPct),
          multicastPct: Math.max(0, multicastPct),
          onCastChargeOthers,
          selfHpCostPct: Math.max(0, selfHpCostPct),
        };

        // 如果当前槽位已装技能且能量因降耗达标，立刻标记就绪
        if (slot.currentSkill && slot.state === 'charging') {
          const req = this.getSlotEnergyCost(slot);
          if (slot.currentEnergy >= req) {
            slot.currentEnergy = req;
            slot.state = 'ready';
          }
        }
      }

      this._fillIdleSlotsFromQueue();
    }

    getSlotEnergyCost(slot) {
      if (!slot.currentSkill) return 1;
      const def = DATA.SKILLS[slot.currentSkill.defId];
      return Math.max(4, Math.round(def.energyCost * (slot.computed.energyCostMult || 1)));
    }

    // === 独立技能队列管理（禁止手动排序） ===
    addSkillToQueue(defId) {
      const def = DATA.SKILLS[defId];
      if (!def) return null;
      const skillInst = {
        uid: this.nextUid('sk'),
        defId,
        bonusMult: 0, // 独立个体成长（如恶灵缠绕击杀加成）
      };
      this.waitingQueue.push(skillInst);
      this._fillIdleSlotsFromQueue();
      return skillInst;
    }

    getAllOwnedSkills() {
      const list = [];
      for (const s of this.chargeSlots) {
        if (s.currentSkill && DATA.SKILLS[s.currentSkill.defId].kind !== 'derived') {
          list.push({ skill: s.currentSkill, location: `活跃槽 ${s.badge}` });
        }
      }
      for (const s of this.waitingQueue) {
        if (DATA.SKILLS[s.defId].kind !== 'derived') {
          list.push({ skill: s, location: '等待队列' });
        }
      }
      for (const r of this.rechargingSkills) {
        if (DATA.SKILLS[r.skillInst.defId].kind !== 'derived') {
          list.push({ skill: r.skillInst, location: '时间充能区' });
        }
      }
      return list;
    }

    removeSkillByUid(uid) {
      // 最少保留 1 张技能防空转
      if (this.getAllOwnedSkills().length <= 1) return false;
      for (const slot of this.chargeSlots) {
        if (slot.currentSkill && slot.currentSkill.uid === uid) {
          slot.currentSkill = null;
          slot.currentEnergy = 0;
          slot.state = 'idle';
          this._fillIdleSlotsFromQueue();
          return true;
        }
      }
      let idx = this.waitingQueue.findIndex((s) => s.uid === uid);
      if (idx !== -1) {
        this.waitingQueue.splice(idx, 1);
        return true;
      }
      idx = this.rechargingSkills.findIndex((r) => r.skillInst.uid === uid);
      if (idx !== -1) {
        this.rechargingSkills.splice(idx, 1);
        return true;
      }
      return false;
    }

    // 按最下方空槽优先从等待队列头部补位
    _fillIdleSlotsFromQueue() {
      for (let i = this.chargeSlots.length - 1; i >= 0; i--) {
        const slot = this.chargeSlots[i];
        if (slot.state === 'idle' && this.waitingQueue.length > 0) {
          slot.currentSkill = this.waitingQueue.shift();
          slot.currentEnergy = 0;
          slot.state = 'charging';
        }
      }
    }

    // === 同步充能接口 ===
    _addSyncAttackChargeToAllSlots() {
      let totalAdded = 0;
      for (const slot of this.chargeSlots) {
        if (slot.state !== 'charging' || !slot.currentSkill) continue;
        // 若该槽禁用自动充能且角色攻击充能被负词条降到 0，给予保底 1 点防死锁
        const amt = (slot.flags.disableAutoCharge && this.stats.attackCharge <= 0)
          ? 1
          : this.stats.attackCharge;
        if (amt <= 0) continue;
        const req = this.getSlotEnergyCost(slot);
        slot.currentEnergy = Math.min(req, slot.currentEnergy + amt);
        totalAdded += amt;
        if (slot.currentEnergy >= req) {
          slot.state = 'ready';
        }
      }
      this.telemetry.totalAttackChargeGen += totalAdded;
    }

    _addSyncAutoChargeToAllSlots(amount) {
      if (amount <= 0) return;
      let totalAdded = 0;
      for (const slot of this.chargeSlots) {
        if (slot.state !== 'charging' || !slot.currentSkill) continue;
        if (slot.flags.disableAutoCharge) continue; // 重炮槽禁用自动充能
        const req = this.getSlotEnergyCost(slot);
        slot.currentEnergy = Math.min(req, slot.currentEnergy + amount);
        totalAdded += amount;
        if (slot.currentEnergy >= req) {
          slot.state = 'ready';
        }
      }
      this.telemetry.totalAutoChargeGen += totalAdded;
    }

    _addBonusChargeToOtherSlots(excludeSlotId, amount) {
      for (const slot of this.chargeSlots) {
        if (slot.slotId === excludeSlotId) continue;
        if (slot.state !== 'charging' || !slot.currentSkill) continue;
        const req = this.getSlotEnergyCost(slot);
        slot.currentEnergy = Math.min(req, slot.currentEnergy + amount);
        if (slot.currentEnergy >= req) {
          slot.state = 'ready';
        }
      }
    }

    // === 波次流程 ===
    _startWave(idx) {
      this.waveIndex = idx;
      const cfg = DATA.WAVES[Math.min(idx, DATA.WAVES.length - 1)];
      this.phase = 'combat';
      this.waveTimer = cfg.duration;
      this.spawnTimer = 0.4;
      this.enemies = [];
      this.projectiles = [];
      this.pickups = [];
      this.effects = [];
      this.attackContexts.clear();
      this.eliteSpawnedThisWave = false;
      this.bossSpawnedThisWave = false;
      this.tempBuffs.waveSummonDmgBonus = 0;
      this.player.x = ARENA_W / 2;
      this.player.y = ARENA_H / 2;
      // 波初回复 25% 血量
      this.player.hp = Math.min(this.stats.maxHp, this.player.hp + Math.round(this.stats.maxHp * 0.25));
      this.recalculateBuild();
      this.emit('wave_start', { wave: cfg.wave, title: cfg.title });
    }

    _enterInterwave() {
      // 自动吸干全场掉落金币
      for (const p of this.pickups) {
        this.gold += p.value;
      }
      this.pickups = [];
      this.enemies = [];
      this.projectiles = [];
      this.summons = [];

      if (this.waveIndex >= DATA.WAVES.length - 1) {
        this.phase = 'victory';
        this.emit('victory', {});
        return;
      }

      this.phase = 'interwave';
      this.pendingGridExpands += this.isSandbox ? 0 : 2;
      this.shopRerollCount = 0;
      this._rollSkillDraftOffer();
      this._rollShop(true);
      this.emit('interwave_start', { wave: this.waveIndex + 1 });
    }

    startNextWave() {
      if (this.phase !== 'interwave') return;
      this._startWave(this.waveIndex + 1);
    }

    _rollSkillDraftOffer() {
      const pool = [...DATA.DRAFTABLE_SKILL_IDS];
      const choices = [];
      while (choices.length < 3 && pool.length > 0) {
        const idx = Math.floor(Math.random() * pool.length);
        choices.push(pool.splice(idx, 1)[0]);
      }
      const baseSkip = 15 + (this.waveIndex + 1) * 4;
      const skipGold = Math.round(baseSkip * (1 + (this.stats.skipGoldPct || 0)));
      this.skillDraftOffer = { choices, skipGold, resolved: false };
    }

    chooseDraftSkill(skillId) {
      if (!this.skillDraftOffer || this.skillDraftOffer.resolved) return false;
      if (!this.skillDraftOffer.choices.includes(skillId)) return false;
      this.addSkillToQueue(skillId);
      this.skillDraftOffer.resolved = true;
      this.emit('skill_acquired', { skillId });
      return true;
    }

    skipDraftSkillForGold() {
      if (!this.skillDraftOffer || this.skillDraftOffer.resolved) return false;
      this.gold += this.skillDraftOffer.skipGold;
      this.skillDraftOffer.resolved = true;
      this.emit('skill_skipped', { gold: this.skillDraftOffer.skipGold });
      return true;
    }

    getShopRerollCost() {
      const base = 8 + this.shopRerollCount * 5;
      return Math.max(4, Math.round(base * (1 + (this.stats.shopRerollCostPct || 0))));
    }

    rerollShop() {
      if (this.phase !== 'interwave') return false;
      const cost = this.getShopRerollCost();
      if (this.gold < cost) return false;
      this.gold -= cost;
      this.shopRerollCount++;
      this._rollShop(false);
      return true;
    }

    toggleShopLock(offerId) {
      if (this.phase !== 'interwave') return false;
      const offer = this.shopOffers.find((o) => o.offerId === offerId && !o.bought);
      if (!offer) return false;
      offer.locked = !offer.locked;
      return true;
    }

    _rollShop(isInitial) {
      const itemIds = Object.keys(DATA.ITEMS);
      const lockedCarry = isInitial
        ? (this.shopOffers || []).filter((o) => o.locked && !o.bought)
        : (this.shopOffers || []).filter((o) => o.locked && !o.bought);

      const offers = [...lockedCarry];
      while (offers.length < 4) {
        const id = itemIds[Math.floor(Math.random() * itemIds.length)];
        offers.push({ offerId: this.nextUid('offer'), kind: 'item', defId: id, price: DATA.ITEMS[id].price, bought: false, locked: false });
      }
      if (!offers.some((o) => o.kind === 'skill')) {
        const skId = DATA.DRAFTABLE_SKILL_IDS[Math.floor(Math.random() * DATA.DRAFTABLE_SKILL_IDS.length)];
        const skTier = DATA.SKILLS[skId].tier;
        offers.push({ offerId: this.nextUid('offer'), kind: 'skill', defId: skId, price: 22 + skTier * 10, bought: false, locked: false });
      }
      this.shopOffers = offers;

      // 高门槛随机删卡：48% 概率刷出（首次波间 55% 方便体验，仍遵循随机性与高门槛）
      const owned = this.getAllOwnedSkills();
      const chance = isInitial ? 0.55 : 0.42;
      if (owned.length > 1 && Math.random() < chance) {
        const basePrice = Math.round(55 * Math.pow(1.65, this.removalCount));
        const isExact = Math.random() < 0.35;
        if (isExact) {
          this.shopRemovalOffer = {
            mode: 'exactHp',
            title: '血契精准剥离',
            desc: '花费高额金币并永久扣除 10% 最大生命（本波扣血），精准移除任意 1 张技能。',
            price: Math.round(basePrice * 1.35),
            hpPctCost: 0.10,
            used: false,
          };
        } else {
          // 随机抽 3 张作为候选项，只能从中 3 选 1 删除
          const shuffled = [...owned].sort(() => Math.random() - 0.5);
          const candidates = shuffled.slice(0, Math.min(3, shuffled.length)).map((x) => x.skill.uid);
          this.shopRemovalOffer = {
            mode: 'random3',
            title: '虚空随机剥离（3 选 1）',
            desc: '阶梯高价：仅能从随机抽出的 3 张技能中择一彻底遗忘。',
            price: basePrice,
            hpPctCost: 0,
            candidates,
            used: false,
          };
        }
      } else {
        this.shopRemovalOffer = null;
      }
    }

    buyShopOffer(offerId) {
      if (this.phase !== 'interwave') return false;
      const offer = this.shopOffers.find((o) => o.offerId === offerId && !o.bought);
      if (!offer || this.gold < offer.price) return false;
      this.gold -= offer.price;
      offer.bought = true;
      offer.locked = false;
      if (offer.kind === 'item') {
        const inst = this.createItemInstance(offer.defId);
        // 尝试自动摆入空位，否则放入暂存区
        let placed = false;
        outer: for (let y = 0; y < DATA.GRID_ROWS; y++) {
          for (let x = 0; x < DATA.GRID_COLS; x++) {
            if (this.placeItemOnGrid(inst, x, y, 0)) {
              placed = true;
              break outer;
            }
          }
        }
        if (!placed) this.stashItems.push(inst);
      } else if (offer.kind === 'skill') {
        this.addSkillToQueue(offer.defId);
      }
      return true;
    }

    executeShopRemoval(skillUid) {
      if (this.phase !== 'interwave') return false;
      const rem = this.shopRemovalOffer;
      if (!rem || rem.used) return false;
      if (this.gold < rem.price) return false;
      if (rem.mode === 'random3' && !rem.candidates.includes(skillUid)) return false;
      if (!this.removeSkillByUid(skillUid)) return false;

      this.gold -= rem.price;
      if (rem.hpPctCost > 0) {
        const loss = Math.max(1, Math.round(this.player.hp * rem.hpPctCost));
        this.player.hp = Math.max(1, this.player.hp - loss);
      }
      this.removalCount++;
      rem.used = true;
      this.emit('skill_removed', { skillUid });
      return true;
    }

    // === 沙盒快捷接口 ===
    sandboxGrantItem(defId) {
      const inst = this.createItemInstance(defId);
      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          if (this.placeItemOnGrid(inst, x, y, 0)) return true;
        }
      }
      this.stashItems.push(inst);
      return true;
    }

    // === 主逻辑步进（固定步长 dt） ===
    step(dt, inputVec = { x: 0, y: 0 }) {
      if (this.paused || this.phase !== 'combat') return;

      const effDt = dt * this.speedMult;
      this.timeElapsed += effDt;

      // 临时 Buff 衰减
      let needRecalc = false;
      if (this.tempBuffs.hasteTimer > 0) {
        this.tempBuffs.hasteTimer -= effDt;
        if (this.tempBuffs.hasteTimer <= 0) {
          this.tempBuffs.hasteBonus = 0;
          needRecalc = true;
        }
      }
      if (this.tempBuffs.summonHasteTimer > 0) {
        this.tempBuffs.summonHasteTimer -= effDt;
        if (this.tempBuffs.summonHasteTimer <= 0) {
          this.tempBuffs.summonHasteBonus = 0;
        }
      }
      if (needRecalc) this.recalculateBuild();

      // 1. 玩家移动（手动优先；无输入且开启智能走位时自动风筝 + 拾金）
      this._updatePlayerMovement(effDt, inputVec);

      // 2. 全局同步自动充能 + 充能型技能倒计时区
      this._addSyncAutoChargeToAllSlots(this.stats.autoCharge * effDt);
      this._updateRechargingZone(effDt);

      // 3. 背包武器与周期饰品触发
      this._updateBackpackTimers(effDt);

      // 4. 刷怪与波次倒计时
      this._updateSpawningAndWave(effDt);

      // 5. 弹道、召唤物、敌人 AI、DoT 与拾取
      this._updateProjectiles(effDt);
      this._updateSummons(effDt);
      this._updateEnemies(effDt);
      this._updatePickups(effDt);
      this._updateEffectsAndTexts(effDt);
    }

    _updatePlayerMovement(dt, inputVec) {
      let mx = inputVec.x || 0;
      let my = inputVec.y || 0;
      const hasManual = Math.abs(mx) > 0.05 || Math.abs(my) > 0.05;

      if (!hasManual && this.autoPilot) {
        // 智能走位：躲避近身怪群 + 轻度吸附附近金币 + 保持在竞技场舒适区
        let steerX = 0;
        let steerY = 0;
        for (const e of this.enemies) {
          const dx = this.player.x - e.x;
          const dy = this.player.y - e.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < 155) {
            const weight = Math.pow((155 - d) / 155, 2) * (e.isBoss ? 3.0 : 1.5);
            steerX += (dx / d) * weight;
            steerY += (dy / d) * weight;
          }
        }
        // 吸引最近金币
        let bestPickup = null;
        let bestDist = 220;
        for (const p of this.pickups) {
          const d = Math.hypot(p.x - this.player.x, p.y - this.player.y);
          if (d < bestDist) {
            bestDist = d;
            bestPickup = p;
          }
        }
        if (bestPickup) {
          const dx = bestPickup.x - this.player.x;
          const dy = bestPickup.y - this.player.y;
          const d = Math.hypot(dx, dy) || 1;
          steerX += (dx / d) * 0.65;
          steerY += (dy / d) * 0.65;
        }
        // 居中回拉防贴墙卡死
        const cx = ARENA_W / 2 - this.player.x;
        const cy = ARENA_H / 2 - this.player.y;
        steerX += (cx / ARENA_W) * 0.75;
        steerY += (cy / ARENA_H) * 0.75;

        const len = Math.hypot(steerX, steerY);
        if (len > 0.15) {
          mx = steerX / len;
          my = steerY / len;
        }
      } else if (hasManual) {
        const len = Math.hypot(mx, my) || 1;
        mx /= len;
        my /= len;
      }

      this.player.vx = mx * this.stats.moveSpeed;
      this.player.vy = my * this.stats.moveSpeed;
      this.player.x = Math.max(24, Math.min(ARENA_W - 24, this.player.x + this.player.vx * dt));
      this.player.y = Math.max(24, Math.min(ARENA_H - 24, this.player.y + this.player.vy * dt));
      if (Math.abs(mx) > 0.05 || Math.abs(my) > 0.05) {
        this.player.facingX = mx;
        this.player.facingY = my;
      }
      if (this.player.invulnTimer > 0) this.player.invulnTimer -= dt;
      if (this.player.hitFlash > 0) this.player.hitFlash -= dt;
    }

    _updateRechargingZone(dt) {
      let returnedAny = false;
      for (let i = this.rechargingSkills.length - 1; i >= 0; i--) {
        const rec = this.rechargingSkills[i];
        // 充能型技能回队倒计时动态享受全局冷却速度
        const speedMult = this.stats.cdHastePct >= 0
          ? (1 + this.stats.cdHastePct)
          : (1 / (1 - this.stats.cdHastePct));
        rec.remaining -= dt * speedMult;
        if (rec.remaining <= 0) {
          this.rechargingSkills.splice(i, 1);
          this.waitingQueue.push(rec.skillInst);
          returnedAny = true;
        }
      }
      if (returnedAny) {
        this._fillIdleSlotsFromQueue();
      }
    }

    _updateBackpackTimers(dt) {
      for (const it of this.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        const rt = this.itemRuntime.get(it.instanceId);
        if (!rt || !rt.cdInfo) continue;

        rt.cdTimer -= dt;
        if (rt.cdTimer <= 0) {
          // 溢出加速转额外触发次数
          let triggers = 1 + Math.floor(rt.cdInfo.extraTriggerExp);
          const frac = rt.cdInfo.extraTriggerExp - Math.floor(rt.cdInfo.extraTriggerExp);
          if (frac > 0 && Math.random() < frac) triggers += 1;

          if (def.category === 'weapon') {
            if (this.enemies.length > 0) {
              rt.cdTimer = rt.cdInfo.finalCd;
              for (let t = 0; t < triggers; t++) {
                this._fireWeapon(it, def, rt);
              }
              this.emit('item_triggered', { instanceId: it.instanceId, color: def.color, kind: 'weapon' });
            } else {
              rt.cdTimer = 0.08;
            }
          } else if (def.periodic && def.periodic.type === 'autoChargePulse') {
            rt.cdTimer = rt.cdInfo.finalCd;
            for (let t = 0; t < triggers; t++) {
              this._addSyncAutoChargeToAllSlots(def.periodic.amount);
            }
            this.effects.push({
              kind: 'ring', x: this.player.x, y: this.player.y,
              radius: 42, color: '#818cf8', life: 0.25, maxLife: 0.25,
            });
            this.emit('item_triggered', { instanceId: it.instanceId, color: def.color, kind: 'periodic' });
          }
        }
      }
    }

    _findNearestEnemy(x, y, maxRange = Infinity, excludeSet = null) {
      let best = null;
      let bestD = maxRange;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (excludeSet && excludeSet.has(e.id)) continue;
        const d = Math.hypot(e.x - x, e.y - y);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      return best;
    }

    _fireWeapon(itemInst, def, rt) {
      const w = def.weapon;
      const target = this._findNearestEnemy(this.player.x, this.player.y, w.range + 60);
      if (!target) return;

      const attackId = this.attackIdCounter++;
      // 【核心规则】：每把武器每次攻击仅拥有 triggerBudget = 1
      const attackCtx = {
        attackId,
        weaponDefId: def.id,
        triggerBudget: 1,
      };
      this.attackContexts.set(attackId, attackCtx);

      if (!this.telemetry.byWeapon[def.id]) {
        this.telemetry.byWeapon[def.id] = { attacks: 0, hits: 0, damage: 0, triggers: 0 };
      }
      this.telemetry.byWeapon[def.id].attacks++;

      const dmg = w.baseDmg * this.stats.attackPowerMult * rt.localDmgMult;
      const baseAngle = Math.atan2(target.y - this.player.y, target.x - this.player.x);

      if (def.weaponType === 'melee') {
        const halfArc = ((w.arcDeg || 100) * Math.PI / 180) / 2;
        this.effects.push({
          kind: 'slash',
          x: this.player.x,
          y: this.player.y,
          angle: baseAngle,
          arc: (w.arcDeg || 100) * Math.PI / 180,
          radius: w.range,
          color: def.color,
          life: 0.18,
          maxLife: 0.18,
        });
        this.emit('sfx', { kind: 'melee' });

        // 扫描扇形范围内所有敌人：每命中 1 个怪就全槽充能 1 次，但最多只消耗 1 点 triggerBudget！
        for (const e of [...this.enemies]) {
          if (e.hp <= 0) continue;
          const dx = e.x - this.player.x;
          const dy = e.y - this.player.y;
          const dist = Math.hypot(dx, dy);
          if (dist > w.range + e.radius) continue;
          let diff = Math.atan2(dy, dx) - baseAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) <= halfArc + 0.25) {
            this._onWeaponHitEnemy(attackCtx, e, dmg, w.knockback || 30, this.player.x, this.player.y);
          }
        }
        this.attackContexts.delete(attackId);
      } else {
        // 远程武器：发射 1 或多枚弹道，共享同一个 attackCtx（保证本次齐射最多触发 1 个技能）
        const shots = w.multishot || 1;
        const spread = shots > 1 ? 0.22 : 0;
        this.emit('sfx', { kind: 'ranged' });

        for (let i = 0; i < shots; i++) {
          const offset = shots > 1 ? (i - (shots - 1) / 2) * spread : 0;
          const ang = baseAngle + offset;
          this.projectiles.push({
            id: this.nextUid('proj'),
            kind: 'weapon',
            attackId,
            x: this.player.x,
            y: this.player.y,
            vx: Math.cos(ang) * w.speed,
            vy: Math.sin(ang) * w.speed,
            radius: 5,
            color: def.color,
            dmg,
            pierceLeft: rt.pierce,
            bounceLeft: rt.bounce,
            knockback: w.knockback || 12,
            hitSet: new Set(),
            life: (w.range + 120) / w.speed,
          });
        }
      }
    }

    // 【核心边界判定顺序】：① 伤敌 → ② 全槽同步攻击充能 → ③ 检查 triggerBudget > 0 触发最下方就绪槽
    _onWeaponHitEnemy(attackCtx, enemy, dmg, knockback, srcX, srcY) {
      const dealt = this._dealDamage(enemy, dmg, 'weapon');
      this.telemetry.weaponDamage += dealt;
      this.telemetry.totalWeaponHits++;
      if (this.telemetry.byWeapon[attackCtx.weaponDefId]) {
        this.telemetry.byWeapon[attackCtx.weaponDefId].hits++;
        this.telemetry.byWeapon[attackCtx.weaponDefId].damage += dealt;
      }

      // 击退
      if (knockback > 0 && !enemy.isBoss) {
        const dx = enemy.x - srcX;
        const dy = enemy.y - srcY;
        const d = Math.hypot(dx, dy) || 1;
        enemy.x = Math.max(16, Math.min(ARENA_W - 16, enemy.x + (dx / d) * knockback * 0.16));
        enemy.y = Math.max(16, Math.min(ARENA_H - 16, enemy.y + (dy / d) * knockback * 0.16));
      }

      // ② 全槽同步注入攻击充能
      this._addSyncAttackChargeToAllSlots();

      // ③ 单次攻击最多触发 1 个满能技能（多槽就绪时优先最下方槽位）
      if (attackCtx.triggerBudget > 0) {
        let chosenIdx = -1;
        for (let i = this.chargeSlots.length - 1; i >= 0; i--) {
          if (this.chargeSlots[i].state === 'ready' && this.chargeSlots[i].currentSkill) {
            chosenIdx = i;
            break;
          }
        }
        if (chosenIdx !== -1) {
          attackCtx.triggerBudget--;
          if (this.telemetry.byWeapon[attackCtx.weaponDefId]) {
            this.telemetry.byWeapon[attackCtx.weaponDefId].triggers++;
          }
          this._triggerSlotAt(chosenIdx, enemy);
        }
      }
    }

    // 触发独立槽位：释放技能 → 套娃回响 → 附魔联动 → 槽位容器带附魔跳回顶部并加载队头技能
    _triggerSlotAt(slotIndex, hitEnemy) {
      const slot = this.chargeSlots[slotIndex];
      const skillInst = slot.currentSkill;
      if (!skillInst) return;
      const skillDef = DATA.SKILLS[skillInst.defId];

      // 血契槽自伤负面词条（严格非致死，最低保留 1 HP）
      if (slot.computed.selfHpCostPct > 0) {
        const hpCost = Math.max(1, Math.floor(this.player.hp * slot.computed.selfHpCostPct));
        this.player.hp = Math.max(1, this.player.hp - hpCost);
        this._spawnFloatText(this.player.x, this.player.y - 20, `-${hpCost}`, '#fb7185', 11);
      }

      // 释放本体技能
      this._executeSkillEffect(skillInst, slot.computed.dmgMult, hitEnemy, 0, false);

      // 槽位附魔：连锁蓄能槽为其他槽额外充能
      if (slot.computed.onCastChargeOthers > 0) {
        this._addBonusChargeToOtherSlots(slot.slotId, slot.computed.onCastChargeOthers);
      }

      // 槽位 / 全局套娃二连发判定（原地影子副本，不改变队列）
      if (skillDef.imitable && slot.computed.multicastPct > 0) {
        let chance = slot.computed.multicastPct;
        let depth = 1;
        while (chance > 0 && depth <= DATA.MAX_RECURSION_DEPTH) {
          if (Math.random() < Math.min(1, chance)) {
            this.telemetry.multicastCount++;
            this._executeSkillEffect(skillInst, slot.computed.dmgMult, hitEnemy, depth, true);
            chance -= 1;
            depth++;
          } else {
            break;
          }
        }
      }

      // 羁绊触发：生生不息 / 时序坍缩
      this.totalCasts++;
      if (this.activeSynergies.some((s) => s.id === 'syn_endless_flow')) {
        this.player.hp = Math.min(this.stats.maxHp, this.player.hp + 1);
      }
      if (this.activeSynergies.some((s) => s.id === 'syn_chrono_nova') && this.totalCasts % 4 === 0) {
        const tx = hitEnemy ? hitEnemy.x : this.player.x;
        const ty = hitEnemy ? hitEnemy.y : this.player.y;
        this._aoeDamage(tx, ty, 120, this.stats.skillPower * 1.6, '#c084fc', 'skill');
      }

      // 技能去向路由（普通回队尾 / 充能进倒计时区 / 衍生销毁）
      if (skillDef.kind === 'normal') {
        this.waitingQueue.push(skillInst);
      } else if (skillDef.kind === 'charge') {
        const cdInfo = calcCooldownBreakdown(skillDef.rechargeSeconds || 6, this.stats.cdFlatReduce, 0);
        // 注：rechargingZone 每帧按 cdHastePct 实时加速，这里仅先扣除固定减秒
        this.rechargingSkills.push({
          skillInst,
          remaining: cdInfo.effBase,
          total: cdInfo.effBase,
        });
      }

      // 触发关联背包技能槽模块的闪光特效
      if (slot.sourceModuleInstanceId) {
        this.emit('item_triggered', {
          instanceId: slot.sourceModuleInstanceId,
          color: slot.color,
          kind: 'slot',
        });
      }

      const firedIndex = slotIndex;
      const firedSkillIcon = skillDef.icon;
      const firedSkillName = skillDef.name;
      const firedSchoolColor = DATA.SCHOOLS[skillDef.school].color;

      // 【核心队列滚动规则】：该独立槽位容器带附魔整体移至界面最上方（index 0），其余槽位顺次下移！
      this.chargeSlots.splice(slotIndex, 1);
      slot.currentSkill = null;
      slot.currentEnergy = 0;
      slot.state = 'idle';
      slot.lastCycleAt = this.timeElapsed;
      this.chargeSlots.unshift(slot);

      // 立即尝试从等待队列头部加载下一个技能（若队列为空则维持 idle）
      if (this.waitingQueue.length > 0) {
        slot.currentSkill = this.waitingQueue.shift();
        slot.currentEnergy = 0;
        slot.state = 'charging';
      }

      this.emit('slot_cycled', {
        slotId: slot.slotId,
        firedIndex,
        badge: slot.badge,
        slotColor: slot.color,
        skillIcon: firedSkillIcon,
        skillName: firedSkillName,
        school: skillDef.school,
        schoolColor: firedSchoolColor,
      });
    }

    _executeSkillEffect(skillInst, slotDmgMult, hitEnemy, depth, isEcho) {
      if (depth > DATA.MAX_RECURSION_DEPTH) return;
      const def = DATA.SKILLS[skillInst.defId];
      if (!def) return;
      const p = def.params;
      const schoolColor = DATA.SCHOOLS[def.school].color;
      const power = this.stats.skillPower * slotDmgMult * (1 + (skillInst.bonusMult || 0));

      if (!this.telemetry.bySkill[def.id]) {
        this.telemetry.bySkill[def.id] = { casts: 0, echoes: 0, damage: 0 };
      }
      if (isEcho) this.telemetry.bySkill[def.id].echoes++;
      else this.telemetry.bySkill[def.id].casts++;

      this.emit('sfx', { kind: 'skill', school: def.school, depth });
      if (isEcho) {
        this._spawnFloatText(this.player.x, this.player.y - 34 - depth * 12, `✦回响×${depth}`, '#e879f9', 12);
      }

      // 确定目标锚点
      const anchorEnemy = (hitEnemy && hitEnemy.hp > 0)
        ? hitEnemy
        : this._findNearestEnemy(this.player.x, this.player.y);
      const ax = anchorEnemy ? anchorEnemy.x : this.player.x + this.player.facingX * 110;
      const ay = anchorEnemy ? anchorEnemy.y : this.player.y + this.player.facingY * 110;

      const recordSkillDmg = (amt) => {
        this.telemetry.skillDamage += amt;
        this.telemetry.bySkill[def.id].damage += amt;
      };

      switch (def.id) {
        // === 星轨 ===
        case 'star_bolts': {
          for (let i = 0; i < p.count; i++) {
            const tgt = this.enemies[Math.floor(Math.random() * this.enemies.length)] || anchorEnemy;
            const ang = tgt
              ? Math.atan2(tgt.y - this.player.y, tgt.x - this.player.x) + (i - 0.5) * 0.25
              : Math.random() * Math.PI * 2;
            this.projectiles.push({
              id: this.nextUid('sp'), kind: 'skill', skillId: def.id, homing: true,
              x: this.player.x, y: this.player.y, vx: Math.cos(ang) * 430, vy: Math.sin(ang) * 430,
              radius: 6, color: schoolColor, dmg: power * p.dmgMult, pierceLeft: 0, hitSet: new Set(), life: 1.4,
            });
          }
          break;
        }
        case 'orbit_surge': {
          this._addBonusChargeToOtherSlots(null, p.bonusCharge);
          this.tempBuffs.hasteBonus = Math.max(this.tempBuffs.hasteBonus, p.hasteBuff);
          this.tempBuffs.hasteTimer = Math.max(this.tempBuffs.hasteTimer, p.buffDur);
          this.recalculateBuild();
          this.effects.push({ kind: 'ring', x: this.player.x, y: this.player.y, radius: 68, color: schoolColor, life: 0.35, maxLife: 0.35 });
          break;
        }
        case 'arcane_echo': {
          const candidates = this.getAllOwnedSkills()
            .map((x) => x.skill)
            .filter((s) => DATA.SKILLS[s.defId].imitable);
          if (candidates.length > 0) {
            const pick = candidates[Math.floor(Math.random() * candidates.length)];
            this.telemetry.multicastCount++;
            this._executeSkillEffect(pick, slotDmgMult, anchorEnemy, depth + 1, true);
          }
          break;
        }
        case 'warp_pulse': {
          const dealt = this._aoeDamage(ax, ay, p.radius, power * p.dmgMult, schoolColor, 'skill', (e) => {
            e.vulnerable = Math.min(8, e.vulnerable + p.vulnStacks);
          });
          recordSkillDmg(dealt);
          break;
        }
        case 'chrono_rift': {
          let total = 0;
          for (let k = 0; k < p.pulses; k++) {
            total += this._aoeDamage(ax + (k - 0.5) * 18, ay, p.radius, power * p.dmgMult, '#c084fc', 'skill');
          }
          recordSkillDmg(total);
          if (Math.random() < p.extraEchoChance && depth < DATA.MAX_RECURSION_DEPTH) {
            const candidates = this.getAllOwnedSkills().map((x) => x.skill).filter((s) => DATA.SKILLS[s.defId].imitable);
            if (candidates.length > 0) {
              this.telemetry.multicastCount++;
              this._executeSkillEffect(candidates[Math.floor(Math.random() * candidates.length)], slotDmgMult, anchorEnemy, depth + 1, true);
            }
          }
          break;
        }
        case 'astral_resonance': {
          for (const s of this.chargeSlots) {
            if (s.state === 'charging' && s.currentSkill) {
              s.currentEnergy = this.getSlotEnergyCost(s);
              s.state = 'ready';
            }
          }
          this.addSkillToQueue(p.deriveSkillId);
          this.effects.push({ kind: 'ring', x: this.player.x, y: this.player.y, radius: 110, color: '#e879f9', life: 0.45, maxLife: 0.45 });
          break;
        }
        case 'star_shard': {
          const baseAng = Math.atan2(ay - this.player.y, ax - this.player.x);
          for (let i = 0; i < p.count; i++) {
            const ang = baseAng + (i - 1) * 0.18;
            this.projectiles.push({
              id: this.nextUid('sp'), kind: 'skill', skillId: def.id,
              x: this.player.x, y: this.player.y, vx: Math.cos(ang) * 560, vy: Math.sin(ang) * 560,
              radius: 5, color: '#f0abfc', dmg: power * p.dmgMult, pierceLeft: p.pierce, hitSet: new Set(), life: 1.0,
            });
          }
          break;
        }

        // === 蚀毒 ===
        case 'venom_arrow': {
          const ang = Math.atan2(ay - this.player.y, ax - this.player.x);
          this.projectiles.push({
            id: this.nextUid('sp'), kind: 'skill', skillId: def.id,
            x: this.player.x, y: this.player.y, vx: Math.cos(ang) * 520, vy: Math.sin(ang) * 520,
            radius: 6, color: '#4ade80', dmg: power * p.dmgMult, pierceLeft: p.pierce, hitSet: new Set(), life: 1.1,
            onHit: (e) => {
              e.poison += p.poison;
              e.soakedTimer = Math.max(e.soakedTimer, 6.0);
            },
          });
          break;
        }
        case 'rot_mire': {
          const dealt = this._aoeDamage(ax, ay, p.radius, power * p.dmgMult, '#22c55e', 'skill', (e) => {
            e.poison += p.poison;
            e.vulnerable = Math.min(8, e.vulnerable + p.vulnStacks);
          });
          recordSkillDmg(dealt);
          break;
        }
        case 'plague_orb': {
          this.effects.push({ kind: 'ring', x: ax, y: ay, radius: p.radius, color: '#4ade80', life: 0.35, maxLife: 0.35 });
          for (const e of this.enemies) {
            if (Math.hypot(e.x - ax, e.y - ay) <= p.radius + e.radius) {
              const stacks = e.soakedTimer > 0 ? p.poison * p.soakedMult : p.poison;
              e.poison += stacks;
              this._spawnFloatText(e.x, e.y - 16, `+${stacks}毒`, '#4ade80', 11);
            }
          }
          break;
        }
        case 'wraith_coil': {
          const ang = Math.atan2(ay - this.player.y, ax - this.player.x);
          this.projectiles.push({
            id: this.nextUid('sp'), kind: 'skill', skillId: def.id, homing: true,
            x: this.player.x, y: this.player.y, vx: Math.cos(ang) * 440, vy: Math.sin(ang) * 440,
            radius: 7, color: '#86efac', dmg: power * p.dmgMult, pierceLeft: 0, hitSet: new Set(), life: 1.4,
            onHit: (e, killed) => {
              e.soakedTimer = Math.max(e.soakedTimer, 6.5);
              if (killed) skillInst.bonusMult = (skillInst.bonusMult || 0) + p.killGrowth;
            },
          });
          break;
        }
        case 'catalyst_burst': {
          this.effects.push({ kind: 'ring', x: ax, y: ay, radius: p.radius, color: '#10b981', life: 0.4, maxLife: 0.4 });
          for (const e of this.enemies) {
            if (e.poison > 0 && Math.hypot(e.x - ax, e.y - ay) <= p.radius + e.radius) {
              const before = e.poison;
              e.poison = Math.ceil(e.poison * p.poisonMult);
              this._spawnFloatText(e.x, e.y - 18, `毒×${p.poisonMult}(+${e.poison - before})`, '#34d399', 12);
            }
          }
          break;
        }
        case 'venom_detonate': {
          this.effects.push({ kind: 'ring', x: ax, y: ay, radius: p.radius, color: '#a3e635', life: 0.42, maxLife: 0.42 });
          let total = 0;
          for (const e of [...this.enemies]) {
            if (e.hp <= 0) continue;
            if (Math.hypot(e.x - ax, e.y - ay) <= p.radius + e.radius) {
              const stacks = e.poison;
              e.poison = 0;
              const burstDmg = power * (p.dmgMult + stacks * p.perPoisonMult);
              total += this._dealDamage(e, burstDmg, stacks > 0 ? 'poisonBurst' : 'skill');
            }
          }
          recordSkillDmg(total);
          break;
        }

        // === 灵契 ===
        case 'star_turret':
        case 'aegis_golem': {
          const maxSummons = 14;
          if (this.summons.length >= maxSummons) this.summons.shift();
          this.summons.push({
            id: this.nextUid('sum'),
            type: p.summonType,
            skillId: def.id,
            x: this.player.x + (Math.random() - 0.5) * 44,
            y: this.player.y + (Math.random() - 0.5) * 44,
            angle: Math.random() * Math.PI * 2,
            life: p.duration * this.stats.summonDurMult,
            maxLife: p.duration * this.stats.summonDurMult,
            baseCd: p.baseCd,
            cdTimer: 0.25,
            dmgMult: p.dmgMult * slotDmgMult,
          });
          this.effects.push({ kind: 'ring', x: this.player.x, y: this.player.y, radius: 52, color: '#38bdf8', life: 0.28, maxLife: 0.28 });
          break;
        }
        case 'construct_volley': {
          const count = this.summons.length;
          if (count === 0) {
            const dealt = this._aoeDamage(ax, ay, 85, power * p.fallbackDmgMult, '#38bdf8', 'skill');
            recordSkillDmg(dealt);
          } else {
            const bonus = 1 + count * p.perSummonBonus;
            for (const s of this.summons) {
              this._summonAttack(s, bonus, def.id);
            }
          }
          break;
        }
        case 'overclock_link': {
          if (this.summons.length === 0) {
            this._executeSkillEffect({ uid: 'tmp', defId: 'star_turret', bonusMult: 0 }, slotDmgMult, hitEnemy, depth + 1, false);
          } else {
            for (const s of this.summons) {
              s.life = Math.min(s.maxLife + 6, s.life + p.extendDur);
            }
            this.tempBuffs.summonHasteBonus = Math.max(this.tempBuffs.summonHasteBonus, p.hasteBuff);
            this.tempBuffs.summonHasteTimer = Math.max(this.tempBuffs.summonHasteTimer, p.buffDur);
          }
          this.effects.push({ kind: 'ring', x: this.player.x, y: this.player.y, radius: 95, color: '#7dd3fc', life: 0.35, maxLife: 0.35 });
          break;
        }
        case 'star_hive': {
          for (let i = 0; i < p.count; i++) {
            this.summons.push({
              id: this.nextUid('sum'),
              type: 'drone',
              skillId: def.id,
              x: this.player.x + Math.cos((i * Math.PI * 2) / p.count) * 28,
              y: this.player.y + Math.sin((i * Math.PI * 2) / p.count) * 28,
              life: p.duration,
              maxLife: p.duration,
              dmgMult: p.dmgMult * slotDmgMult,
              radius: p.radius,
            });
          }
          break;
        }
        case 'legion_horn': {
          const beams = Math.max(p.minBeams, this.summons.length);
          let total = 0;
          for (let i = 0; i < beams; i++) {
            const tgt = this.enemies[Math.floor(Math.random() * this.enemies.length)];
            if (!tgt) break;
            this.effects.push({ kind: 'beam', x: tgt.x, y: tgt.y, color: '#38bdf8', life: 0.32, maxLife: 0.32 });
            total += this._aoeDamage(tgt.x, tgt.y, 75, power * p.dmgMult, '#38bdf8', 'skill');
          }
          recordSkillDmg(total);
          this.tempBuffs.waveSummonDmgBonus += p.waveSummonBuff;
          this.recalculateBuild();
          break;
        }
        default: break;
      }
    }

    _aoeDamage(x, y, radius, dmg, color, dmgType, onHit = null) {
      this.effects.push({ kind: 'ring', x, y, radius, color, life: 0.3, maxLife: 0.3 });
      let total = 0;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
          total += this._dealDamage(e, dmg, dmgType);
          if (onHit) onHit(e);
        }
      }
      return total;
    }

    _dealDamage(enemy, rawDmg, kind) {
      if (enemy.hp <= 0) return 0;
      const vulnMult = 1 + enemy.vulnerable * 0.2;
      const finalDmg = Math.max(1, Math.round(rawDmg * this.stats.penetrationMult * vulnMult));
      enemy.hp -= finalDmg;
      enemy.hitFlash = 0.12;
      this.telemetry.totalDamage += finalDmg;

      const colorMap = {
        weapon: '#f8fafc',
        skill: '#c4b5fd',
        poison: '#4ade80',
        poisonBurst: '#bef264',
        summon: '#7dd3fc',
      };
      const col = colorMap[kind] || '#fff';
      const size = kind === 'poisonBurst' ? 16 : (finalDmg >= 80 ? 14 : 11);
      this._spawnFloatText(enemy.x + (Math.random() - 0.5) * 16, enemy.y - enemy.radius, `${finalDmg}`, col, size);
      this._spawnParticles(enemy.x, enemy.y, col, kind === 'poisonBurst' ? 8 : 3, 90);

      if (enemy.hp <= 0) {
        this._onEnemyKilled(enemy);
      }
      return finalDmg;
    }

    _spawnParticles(x, y, color, count, speed) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length > 160) this.particles.shift();
        const ang = Math.random() * Math.PI * 2;
        const spd = speed * (0.4 + Math.random() * 0.8);
        this.particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 2 + Math.random() * 2.2,
          color,
          life: 0.25 + Math.random() * 0.22,
          maxLife: 0.45,
        });
      }
    }

    _onEnemyKilled(enemy) {
      this.kills++;
      this._spawnParticles(enemy.x, enemy.y, enemy.color, enemy.isBoss ? 22 : (enemy.isElite ? 14 : 7), 150);
      if (this.stats.lifeOnKill > 0) {
        this.player.hp = Math.min(this.stats.maxHp, this.player.hp + this.stats.lifeOnKill);
      }
      // 灵魂晶石成长
      if (this.gemCounts.soul > 0) {
        this.recalculateBuild();
      }
      const bonusGold = this.activeSynergies.some((s) => s.id === 'syn_soul_reaper') ? 1 : 0;
      const val = Math.max(1, Math.round((enemy.gold + bonusGold) * (1 + (this.stats.goldGainPct || 0))));
      this.pickups.push({
        id: this.nextUid('gold'),
        x: enemy.x,
        y: enemy.y,
        value: val,
      });
    }

    _spawnFloatText(x, y, text, color, size = 12) {
      if (this.floatTexts.length > 85) this.floatTexts.shift();
      this.floatTexts.push({ x, y, vy: -42, text, color, size, life: 0.65, maxLife: 0.65 });
    }

    // === 刷怪与波次 ===
    _updateSpawningAndWave(dt) {
      const cfg = DATA.WAVES[Math.min(this.waveIndex, DATA.WAVES.length - 1)];
      this.waveTimer -= dt;

      if (cfg.elite && !this.eliteSpawnedThisWave && this.waveTimer < cfg.duration * 0.72) {
        this.eliteSpawnedThisWave = true;
        this._spawnEnemy('elite', cfg);
      }
      if (cfg.boss && !this.bossSpawnedThisWave && this.waveTimer < cfg.duration * 0.85) {
        this.bossSpawnedThisWave = true;
        this._spawnEnemy('boss', cfg);
      }

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.length < cfg.maxEnemies) {
        this.spawnTimer = cfg.spawnRate;
        const count = this.waveIndex >= 4 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const typeKey = cfg.types[Math.floor(Math.random() * cfg.types.length)];
          this._spawnEnemy(typeKey, cfg);
        }
      }

      if (this.waveTimer <= 0) {
        this._enterInterwave();
      }
    }

    _spawnEnemy(typeKey, cfg) {
      const base = DATA.ENEMY_TYPES[typeKey];
      const side = Math.floor(Math.random() * 4);
      let x = 0;
      let y = 0;
      if (side === 0) { x = Math.random() * ARENA_W; y = -20; }
      else if (side === 1) { x = ARENA_W + 20; y = Math.random() * ARENA_H; }
      else if (side === 2) { x = Math.random() * ARENA_W; y = ARENA_H + 20; }
      else { x = -20; y = Math.random() * ARENA_H; }

      const maxHp = Math.round(base.hp * cfg.hpMult);
      this.enemies.push({
        id: this.nextUid('en'),
        typeKey,
        name: base.name,
        x, y,
        radius: base.radius,
        hp: maxHp,
        maxHp,
        speed: base.speed * cfg.speedMult,
        dmg: Math.round(base.dmg * cfg.dmgMult),
        gold: base.gold,
        color: base.color,
        isElite: !!base.isElite,
        isBoss: !!base.isBoss,
        poison: 0,
        poisonTick: 0.5,
        soakedTimer: 0,
        vulnerable: 0,
        hitFlash: 0,
      });
    }

    _updateProjectiles(dt) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.life -= dt;
        if (pr.life <= 0) {
          this.projectiles.splice(i, 1);
          continue;
        }

        if (pr.homing) {
          const tgt = this._findNearestEnemy(pr.x, pr.y, 350, pr.hitSet);
          if (tgt) {
            const sp = Math.hypot(pr.vx, pr.vy) || 400;
            const ang = Math.atan2(tgt.y - pr.y, tgt.x - pr.x);
            pr.vx = pr.vx * 0.85 + Math.cos(ang) * sp * 0.15;
            pr.vy = pr.vy * 0.85 + Math.sin(ang) * sp * 0.15;
          }
        }

        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;

        // 碰撞检测
        let destroyed = false;
        for (const e of [...this.enemies]) {
          if (e.hp <= 0 || pr.hitSet.has(e.id)) continue;
          if (Math.hypot(e.x - pr.x, e.y - pr.y) <= e.radius + pr.radius) {
            pr.hitSet.add(e.id);
            const wasAlive = e.hp > 0;
            if (pr.kind === 'weapon') {
              const ctx = this.attackContexts.get(pr.attackId) || { weaponDefId: 'unknown', triggerBudget: 0 };
              this._onWeaponHitEnemy(ctx, e, pr.dmg, pr.knockback, pr.x, pr.y);
            } else {
              const dealt = this._dealDamage(e, pr.dmg, pr.kind === 'summon' ? 'summon' : 'skill');
              if (pr.kind === 'summon') {
                this.telemetry.summonDamage += dealt;
              } else {
                this.telemetry.skillDamage += dealt;
                if (pr.skillId && this.telemetry.bySkill[pr.skillId]) {
                  this.telemetry.bySkill[pr.skillId].damage += dealt;
                }
              }
              if (pr.onHit) pr.onHit(e, wasAlive && e.hp <= 0);
            }

            if (pr.pierceLeft > 0) {
              pr.pierceLeft--;
            } else if (pr.bounceLeft > 0) {
              pr.bounceLeft--;
              const nextTgt = this._findNearestEnemy(pr.x, pr.y, 260, pr.hitSet);
              if (nextTgt) {
                const sp = Math.hypot(pr.vx, pr.vy) || 450;
                const ang = Math.atan2(nextTgt.y - pr.y, nextTgt.x - pr.x);
                pr.vx = Math.cos(ang) * sp;
                pr.vy = Math.sin(ang) * sp;
              } else {
                destroyed = true;
              }
            } else {
              destroyed = true;
            }
            if (destroyed) break;
          }
        }
        if (destroyed) this.projectiles.splice(i, 1);
      }

      // 清理不再有弹道引用的 attackContext
      if (this.attackContexts.size > 40) {
        const activeIds = new Set(this.projectiles.filter((p) => p.attackId).map((p) => p.attackId));
        for (const id of this.attackContexts.keys()) {
          if (!activeIds.has(id)) this.attackContexts.delete(id);
        }
      }
    }

    _updateSummons(dt) {
      const hasteTotal = this.stats.cdHastePct + (this.tempBuffs.summonHasteTimer > 0 ? this.tempBuffs.summonHasteBonus : 0);
      for (let i = this.summons.length - 1; i >= 0; i--) {
        const s = this.summons[i];
        s.life -= dt;
        if (s.life <= 0) {
          this.summons.splice(i, 1);
          continue;
        }

        if (s.type === 'drone') {
          const tgt = this._findNearestEnemy(s.x, s.y);
          if (tgt) {
            const ang = Math.atan2(tgt.y - s.y, tgt.x - s.x);
            s.x += Math.cos(ang) * 260 * dt;
            s.y += Math.sin(ang) * 260 * dt;
            if (Math.hypot(tgt.x - s.x, tgt.y - s.y) <= tgt.radius + 14) {
              const dmg = this.stats.skillPower * s.dmgMult * this.stats.summonDmgMult;
              const dealt = this._aoeDamage(s.x, s.y, s.radius || 70, dmg, '#38bdf8', 'summon');
              this.telemetry.summonDamage += dealt;
              if (this.telemetry.bySkill[s.skillId]) this.telemetry.bySkill[s.skillId].damage += dealt;
              this.summons.splice(i, 1);
            }
          }
          continue;
        }

        if (s.type === 'turret') {
          s.angle += dt * 1.65;
          const targetX = this.player.x + Math.cos(s.angle) * 58;
          const targetY = this.player.y + Math.sin(s.angle) * 58;
          s.x += (targetX - s.x) * Math.min(1, dt * 8);
          s.y += (targetY - s.y) * Math.min(1, dt * 8);
        } else if (s.type === 'guard') {
          const tgt = this._findNearestEnemy(this.player.x, this.player.y, 260);
          const gx = tgt ? tgt.x : this.player.x + Math.cos(s.angle) * 68;
          const gy = tgt ? tgt.y : this.player.y + Math.sin(s.angle) * 68;
          s.angle += dt * 1.1;
          const d = Math.hypot(gx - s.x, gy - s.y) || 1;
          if (d > 28) {
            s.x += ((gx - s.x) / d) * 165 * dt;
            s.y += ((gy - s.y) / d) * 165 * dt;
          }
        }

        const cdInfo = calcCooldownBreakdown(s.baseCd, this.stats.cdFlatReduce, hasteTotal);
        s.cdTimer -= dt;
        if (s.cdTimer <= 0 && this.enemies.length > 0) {
          s.cdTimer = cdInfo.finalCd;
          this._summonAttack(s, 1.0, s.skillId);
        }
      }
    }

    _summonAttack(s, bonusMult, sourceSkillId) {
      const dmg = this.stats.skillPower * s.dmgMult * this.stats.summonDmgMult * bonusMult;
      if (s.type === 'turret') {
        const tgt = this._findNearestEnemy(s.x, s.y, 360);
        if (!tgt) return;
        const ang = Math.atan2(tgt.y - s.y, tgt.x - s.x);
        this.projectiles.push({
          id: this.nextUid('sump'), kind: 'summon', skillId: sourceSkillId,
          x: s.x, y: s.y, vx: Math.cos(ang) * 480, vy: Math.sin(ang) * 480,
          radius: 4, color: '#7dd3fc', dmg, pierceLeft: 0, hitSet: new Set(), life: 1.0,
        });
      } else if (s.type === 'guard') {
        const dealt = this._aoeDamage(s.x, s.y, 64, dmg, '#38bdf8', 'summon');
        this.telemetry.summonDamage += dealt;
        if (sourceSkillId && this.telemetry.bySkill[sourceSkillId]) {
          this.telemetry.bySkill[sourceSkillId].damage += dealt;
        }
      }
    }

    _updateEnemies(dt) {
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.hp <= 0) {
          this.enemies.splice(i, 1);
          continue;
        }
        if (e.hitFlash > 0) e.hitFlash -= dt;
        if (e.soakedTimer > 0) e.soakedTimer -= dt;

        // 中毒 DoT（每 0.5s 结算一次）
        if (e.poison > 0) {
          e.poisonTick -= dt;
          if (e.poisonTick <= 0) {
            e.poisonTick = 0.5;
            const dot = e.poison * Math.max(1.2, this.stats.skillPower * 0.14);
            const dealt = this._dealDamage(e, dot, 'poison');
            this.telemetry.poisonDamage += dealt;
            if (e.hp <= 0) {
              this.enemies.splice(i, 1);
              continue;
            }
          }
        }

        // 追击玩家
        const dx = this.player.x - e.x;
        const dy = this.player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        e.x += (dx / d) * e.speed * dt;
        e.y += (dy / d) * e.speed * dt;

        // 接触伤害
        if (d < this.player.radius + e.radius && this.player.invulnTimer <= 0) {
          this.player.hp -= e.dmg;
          this.player.invulnTimer = 0.45;
          this.player.hitFlash = 0.2;
          this._spawnFloatText(this.player.x, this.player.y - 22, `-${e.dmg}`, '#ef4444', 14);
          this.emit('sfx', { kind: 'hit' });
          if (this.player.hp <= 0) {
            if (this.isSandbox) {
              this.player.hp = this.stats.maxHp; // 沙盒模式自动满血不中断测试
            } else {
              this.player.hp = 0;
              this.phase = 'gameover';
              this.emit('gameover', {});
              return;
            }
          }
        }
      }
    }

    _updatePickups(dt) {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const p = this.pickups[i];
        const dx = this.player.x - p.x;
        const dy = this.player.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 105) {
          p.x += (dx / d) * 320 * dt;
          p.y += (dy / d) * 320 * dt;
        }
        if (d < this.player.radius + 10) {
          this.gold += p.value;
          this.pickups.splice(i, 1);
        }
      }
    }

    _updateEffectsAndTexts(dt) {
      for (let i = this.effects.length - 1; i >= 0; i--) {
        this.effects[i].life -= dt;
        if (this.effects[i].life <= 0) this.effects.splice(i, 1);
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.92;
        pt.vy *= 0.92;
        pt.life -= dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.floatTexts.length - 1; i >= 0; i--) {
        const f = this.floatTexts[i];
        f.y += f.vy * dt;
        f.life -= dt;
        if (f.life <= 0) this.floatTexts.splice(i, 1);
      }
    }
  }

  const EXPORT = { GameEngine, calcCooldownBreakdown };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = EXPORT;
  } else {
    root.GAME_ENGINE = EXPORT;
  }
})(typeof window !== 'undefined' ? window : globalThis);

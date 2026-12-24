// 《代号：星界秘匣》7路确定性随机数 + 四域单存档管理 (对齐 16 & 17 规范)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  // ==================== 确定性 PRNG (Mulberry32) ====================
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  class SeededRNG {
    constructor(seed) {
      this.state = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
      if (this.state === 0) this.state = 0x6d2b79f5;
    }
    next() {
      let t = (this.state += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    }
    range(min, max) {
      return min + this.next() * (max - min);
    }
    pick(arr) {
      if (!arr || !arr.length) return null;
      return arr[Math.floor(this.next() * arr.length)];
    }
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        const tmp = a[i];
        a[i] = a[j];
        a[j] = tmp;
      }
      return a;
    }
    weightedPick(items, weightFn) {
      let total = 0;
      const weights = items.map((it) => {
        const w = Math.max(0, weightFn(it));
        total += w;
        return w;
      });
      if (total <= 0) return items[0] || null;
      let r = this.next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    }
  }

  const RNG_STREAMS = ['combat', 'shop', 'draft', 'chest', 'event', 'affix', 'misc'];

  class RngHub {
    constructor(masterSeedText) {
      this.masterSeedText = masterSeedText || generateSeedCode();
      this.streams = {};
      RNG_STREAMS.forEach((name) => {
        this.streams[name] = new SeededRNG(hashSeed(this.masterSeedText + ':' + name));
      });
    }
    get(name) {
      return this.streams[name] || this.streams.misc;
    }
    serialize() {
      const states = {};
      RNG_STREAMS.forEach((n) => (states[n] = this.streams[n].state));
      return { masterSeedText: this.masterSeedText, states };
    }
    static deserialize(obj) {
      const hub = new RngHub(obj && obj.masterSeedText);
      if (obj && obj.states) {
        RNG_STREAMS.forEach((n) => {
          if (typeof obj.states[n] === 'number') {
            hub.streams[n].state = obj.states[n] >>> 0;
          }
        });
      }
      return hub;
    }
  }

  function generateSeedCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = 'AST-';
    for (let i = 0; i < 6; i++) {
      s += chars[Math.floor(Math.random() * chars.length)];
    }
    return s;
  }

  // 非入档视觉表现随机源 (17 §4.1 / 18 §7.2)
  const cosmeticRng = {
    next: () => Math.random(),
    range: (a, b) => a + Math.random() * (b - a),
  };

  // ==================== 四域物理隔离单存档 (Doc 17) ====================
  const SAVE_SCHEMA_VERSION = 1;
  const RUN_COMPAT_EPOCH = 1;
  const KEYS = {
    active_run: 'astral_reliquary_v1_active_run',
    meta_profile: 'astral_reliquary_v1_meta_profile',
    run_history: 'astral_reliquary_v1_run_history',
    client_settings: 'astral_reliquary_v1_client_settings',
  };

  function checksum(str) {
    return hashSeed('ASTRAL_CHK:' + str).toString(16);
  }

  function wrapEnvelope(domain, payload, seq) {
    const body = JSON.stringify(payload);
    return {
      magic: 'ASTRAL_RELIQUARY_SAVE',
      schemaVersion: SAVE_SCHEMA_VERSION,
      runCompatEpoch: RUN_COMPAT_EPOCH,
      domain,
      seq: seq || Date.now(),
      savedAt: new Date().toISOString(),
      checksum: checksum(body),
      payload,
    };
  }

  function readDomainRaw(domain) {
    try {
      const raw = root.localStorage.getItem(KEYS[domain]);
      if (!raw) return null;
      const env = JSON.parse(raw);
      if (!env || env.magic !== 'ASTRAL_RELIQUARY_SAVE') return null;
      if (env.schemaVersion > SAVE_SCHEMA_VERSION) {
        return { _error: 'NEWER_VERSION', env };
      }
      const expected = checksum(JSON.stringify(env.payload));
      if (env.checksum !== expected) {
        // 尝试读取备份键
        const bakRaw = root.localStorage.getItem(KEYS[domain] + '_bak');
        if (bakRaw) {
          const bak = JSON.parse(bakRaw);
          if (bak && bak.checksum === checksum(JSON.stringify(bak.payload))) {
            return { _recovered: true, payload: bak.payload, env: bak };
          }
        }
        return { _error: 'CORRUPTED' };
      }
      return { payload: env.payload, env };
    } catch (e) {
      return null;
    }
  }

  function writeDomain(domain, payload) {
    try {
      const prev = root.localStorage.getItem(KEYS[domain]);
      if (prev) {
        root.localStorage.setItem(KEYS[domain] + '_bak', prev);
      }
      const env = wrapEnvelope(domain, payload, Date.now());
      root.localStorage.setItem(KEYS[domain], JSON.stringify(env));
      return true;
    } catch (e) {
      return false;
    }
  }

  function createDefaultSettings() {
    return {
      masterVolume: 0.7,
      muted: false,
      dmgNumberDensity: 'full', // full | compact | critOnly
      screenShake: true,
      defaultSpeed: 1,
      defaultAutopilot: true,
      devUnlockAll: false, // 16 §4.1 开发调试开关：一键解锁全魂印/全难度/全角色
      keys: {
        interact: 'KeyF',
        pause: 'Space',
        lootToggle: 'Tab',
        rotate: 'KeyR',
      },
    };
  }

  function createDefaultMeta() {
    return {
      astralDust: 0,
      totalDustEarned: 0,
      totalAchievementPts: 0,
      spendableAchievementPts: 0,
      astralNodes: {}, // nodeId -> level
      disableAstralDisk: false, // 纯白板开关
      unlockedHeroes: ['hero_astra', 'hero_vick', 'hero_baal'],
      soulSlotsUnlocked: 0, // 0, 1, 2
      maxDifficultyUnlocked: 1, // 1..5
      completedRunsCount: 0,
      totalBossKills: 0,
      totalSpecialKills: 0,
      totalKills: 0,
      clearedModes: {}, // '10_d1': true, '15_d1': true
      clearedHeroes15: {}, // heroId: true
      achievements: {}, // achId: { unlockedAt }
      ownedCosmetics: ['skin_default', 'slot_default', 'board_default', 'portal_default'],
      equippedCosmetics: {
        skin: 'skin_default',
        slot: 'slot_default',
        board: 'board_default',
        portal: 'portal_default',
      },
      codex: {
        seenItems: {},
        pickedItems: {},
        activatedGemBonds: {},
        skillCasts: {},
        seenAffixes: {},
        unlockedRelics: {},
      },
      settledRunIds: [], // 幂等防重账本
      lastPrep: {
        heroId: 'hero_astra',
        soul1: null,
        soul2: null,
        mode: 10, // 10 (M2) or 15 (标准)
        difficulty: 1,
      },
    };
  }

  const SaveManager = {
    meta: null,
    settings: null,
    history: [],
    activeRun: null, // { status: 'checkpoint' | 'terminated', ... }
    bootNotice: null,

    init() {
      const sRes = readDomainRaw('client_settings');
      this.settings = Object.assign(createDefaultSettings(), (sRes && sRes.payload) || {});
      if (!this.settings.keys) this.settings.keys = createDefaultSettings().keys;

      const mRes = readDomainRaw('meta_profile');
      if (mRes && mRes._error === 'NEWER_VERSION') {
        this.bootNotice = '检测到来自更高版本客户端的存档，请先更新游戏以免覆盖数据。';
        this.meta = createDefaultMeta();
      } else {
        this.meta = Object.assign(createDefaultMeta(), (mRes && mRes.payload) || {});
        if (mRes && mRes._recovered) {
          this.bootNotice = '检测到上次保存未完成，已自动恢复至最近健康备份。';
        }
      }

      const hRes = readDomainRaw('run_history');
      this.history = Array.isArray(hRes && hRes.payload) ? hRes.payload : [];

      const rRes = readDomainRaw('active_run');
      if (rRes && rRes.payload) {
        if (rRes.env && rRes.env.runCompatEpoch !== RUN_COMPAT_EPOCH && rRes.payload.status === 'checkpoint') {
          this.bootNotice = '检测到旧版本残局，已安全归档。';
          this.activeRun = null;
        } else {
          this.activeRun = rRes.payload;
        }
      } else {
        this.activeRun = null;
      }
    },

    hasResumableRun() {
      return !!(this.activeRun && this.activeRun.status === 'checkpoint');
    },

    saveSettings() {
      writeDomain('client_settings', this.settings);
    },

    saveMeta() {
      writeDomain('meta_profile', this.meta);
    },

    saveCheckpoint(checkpointData) {
      this.activeRun = Object.assign({ status: 'checkpoint' }, JSON.parse(JSON.stringify(checkpointData)));
      writeDomain('active_run', this.activeRun);
    },

    clearActiveRunForNewGame() {
      this.activeRun = {
        status: 'terminated',
        reason: 'replaced_by_new_game',
        terminatedAt: new Date().toISOString(),
      };
      writeDomain('active_run', this.activeRun);
    },

    // 终局立碑保存（阵亡/放弃/末关通关当帧立刻落盘，幂等结算星尘）
    commitRunTermination(report) {
      const alreadySettled = this.meta.settledRunIds.includes(report.runId);
      const tombstone = {
        status: 'terminated',
        runId: report.runId,
        outcome: report.outcome, // 'victory' | 'defeat' | 'abandoned'
        clearedWaves: report.clearedWaves,
        terminatedAt: new Date().toISOString(),
      };
      this.activeRun = tombstone;
      writeDomain('active_run', tombstone);

      const newUnlocks = [];
      if (!alreadySettled) {
        this.meta.settledRunIds.push(report.runId);
        if (this.meta.settledRunIds.length > 200) {
          this.meta.settledRunIds = this.meta.settledRunIds.slice(-200);
        }

        if (!report.isSandbox && !report.blockedAntiFarm) {
          this.meta.astralDust += report.dust.total;
          this.meta.totalDustEarned += report.dust.total;
          this.meta.completedRunsCount += 1;
          this.meta.totalBossKills += report.bossKills || 0;
          this.meta.totalSpecialKills += report.specialKills || 0;
          this.meta.totalKills += report.validKills || 0;

          // 魂印位渐进解锁 (16 §4.1)
          if (this.meta.soulSlotsUnlocked < 1 && (report.clearedWaves >= 5 || this.meta.completedRunsCount >= 2)) {
            this.meta.soulSlotsUnlocked = 1;
            newUnlocks.push('第一魂印链接位已解锁');
          }
          if (this.meta.soulSlotsUnlocked < 2 && (report.outcome === 'victory' || this.meta.totalBossKills >= 2)) {
            this.meta.soulSlotsUnlocked = 2;
            newUnlocks.push('第二魂印链接位已解锁');
          }

          // 通关解锁
          if (report.outcome === 'victory') {
            const modeKey = `${report.mode}_d${report.difficulty}`;
            this.meta.clearedModes[modeKey] = true;
            if (report.mode === 15) {
              this.meta.clearedHeroes15[report.heroId] = true;
            }
            if (report.difficulty >= this.meta.maxDifficultyUnlocked && this.meta.maxDifficultyUnlocked < 5) {
              this.meta.maxDifficultyUnlocked = report.difficulty + 1;
              newUnlocks.push(`难度 ${this.meta.maxDifficultyUnlocked} 已解锁`);
            }
          }
        }

        this.saveMeta();

        // 追加历史战报 (上限 50 局)
        const historyEntry = {
          runId: report.runId,
          endedAt: new Date().toISOString(),
          outcome: report.outcome,
          mode: report.mode,
          difficulty: report.difficulty,
          heroId: report.heroId,
          souls: report.souls,
          clearedWaves: report.clearedWaves,
          combatTimeSec: report.combatTimeSec,
          validKills: report.validKills,
          dustTotal: report.dust.total,
          seed: report.seed,
          deathCause: report.deathCause || null,
          skills: report.finalSkills || [],
          gems: report.finalGems || [],
          relics: report.finalRelics || [],
          whiteboard: !!report.whiteboard,
        };
        this.history.unshift(historyEntry);
        if (this.history.length > 50) this.history = this.history.slice(0, 50);
        writeDomain('run_history', this.history);
      }
      return newUnlocks;
    },

    unlockAchievement(achId) {
      if (this.meta.achievements[achId]) return null;
      const ach = ASTRAL.DATA && ASTRAL.DATA.ACHIEVEMENTS.find((a) => a.id === achId);
      if (!ach) return null;
      this.meta.achievements[achId] = { unlockedAt: new Date().toISOString() };
      this.meta.totalAchievementPts += ach.pts;
      this.meta.spendableAchievementPts += ach.pts;
      if (ach.bonusDust) {
        this.meta.astralDust += ach.bonusDust;
        this.meta.totalDustEarned += ach.bonusDust;
      }
      if (ach.unlockHero && !this.meta.unlockedHeroes.includes(ach.unlockHero)) {
        this.meta.unlockedHeroes.push(ach.unlockHero);
      }
      if (ach.unlockCosmetic && !this.meta.ownedCosmetics.includes(ach.unlockCosmetic)) {
        this.meta.ownedCosmetics.push(ach.unlockCosmetic);
      }
      this.saveMeta();
      return ach;
    },

    exportBundle() {
      return JSON.stringify(
        {
          magic: 'ASTRAL_RELIQUARY_BUNDLE',
          exportedAt: new Date().toISOString(),
          schemaVersion: SAVE_SCHEMA_VERSION,
          meta_profile: this.meta,
          active_run: this.activeRun,
          run_history: this.history,
          client_settings: this.settings,
        },
        null,
        2
      );
    },

    importBundle(jsonText) {
      const obj = JSON.parse(jsonText);
      if (!obj || obj.magic !== 'ASTRAL_RELIQUARY_BUNDLE') {
        throw new Error('无效的星界秘匣存档文件');
      }
      if (obj.meta_profile) {
        this.meta = Object.assign(createDefaultMeta(), obj.meta_profile);
        this.saveMeta();
      }
      if (obj.active_run) {
        this.activeRun = obj.active_run;
        writeDomain('active_run', this.activeRun);
      } else {
        this.activeRun = null;
        root.localStorage.removeItem(KEYS.active_run);
      }
      if (Array.isArray(obj.run_history)) {
        this.history = obj.run_history.slice(0, 50);
        writeDomain('run_history', this.history);
      }
      if (obj.client_settings) {
        this.settings = Object.assign(createDefaultSettings(), obj.client_settings);
        this.saveSettings();
      }
    },

    resetEntireCareer() {
      this.meta = createDefaultMeta();
      this.activeRun = null;
      this.history = [];
      writeDomain('meta_profile', this.meta);
      root.localStorage.removeItem(KEYS.active_run);
      root.localStorage.removeItem(KEYS.active_run + '_bak');
      writeDomain('run_history', []);
    },
  };

  // ==================== 单局星尘五项结算公式 (Doc 16 §2) ====================
  function calcStardustBreakdown(params, meta) {
    const {
      outcome,
      mode,
      difficulty,
      heroId,
      clearedWaves,
      bossKills,
      eliteKills,
      specialKills,
      validKills,
      isSandbox,
    } = params;

    if (isSandbox) {
      return {
        blocked: true,
        reason: '沙盒/调试局不结算局外星尘',
        wavePts: 0,
        bossPts: 0,
        eliteSpecialPts: 0,
        mobPts: 0,
        clearPts: 0,
        diffMult: 1,
        firstBonus: 0,
        total: 0,
      };
    }

    // 开局秒退防刷锁 (16 §2.2)
    if (clearedWaves === 0 && validKills < 15) {
      return {
        blocked: true,
        reason: '未通过第 1 关且有效击杀不足 15（防刷低保锁 · 0 星尘）',
        wavePts: 0,
        bossPts: 0,
        eliteSpecialPts: 0,
        mobPts: 0,
        clearPts: 0,
        diffMult: 1 + 0.2 * (difficulty - 1),
        firstBonus: 0,
        total: 0,
      };
    }

    let wavePts = 0;
    for (let w = 1; w <= clearedWaves; w++) {
      if (w <= 5) wavePts += 6;
      else if (w <= 10) wavePts += 10;
      else wavePts += 14;
    }

    const bossPts = (bossKills || 0) * 20;
    const eliteSpecialPts = Math.min(40, ((eliteKills || 0) + (specialKills || 0)) * 2);
    const mobPts = Math.min(30, Math.floor((validKills || 0) / 40));
    const clearPts = outcome === 'victory' ? (mode === 15 ? 45 : 25) : 0;
    const diffMult = +(1 + 0.2 * (difficulty - 1)).toFixed(2);

    let firstBonus = 0;
    if (outcome === 'victory' && meta) {
      const modeKey = `${mode}_d${difficulty}`;
      if (!meta.clearedModes[modeKey]) {
        firstBonus += mode === 15 ? 80 + 20 * difficulty : 60;
      }
      if (mode === 15 && !meta.clearedHeroes15[heroId]) {
        firstBonus += 80;
      }
    }

    const raw = wavePts + bossPts + eliteSpecialPts + mobPts + clearPts;
    const total = Math.round(raw * diffMult) + firstBonus;

    return {
      blocked: false,
      reason: '',
      wavePts,
      bossPts,
      eliteSpecialPts,
      mobPts,
      clearPts,
      raw,
      diffMult,
      firstBonus,
      total,
    };
  }

  ASTRAL.SeededRNG = SeededRNG;
  ASTRAL.RngHub = RngHub;
  ASTRAL.generateSeedCode = generateSeedCode;
  ASTRAL.cosmeticRng = cosmeticRng;
  ASTRAL.SaveManager = SaveManager;
  ASTRAL.calcStardustBreakdown = calcStardustBreakdown;
})(window);

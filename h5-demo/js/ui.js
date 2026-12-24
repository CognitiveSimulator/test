// 《代号：星界秘匣》完整多场景 UI 交互控制器 (对齐 Doc 18 全部验收用例)
(function (root) {
  'use strict';

  const ASTRAL = root.ASTRAL;
  const { DATA, SKILLS_DATA, GRID, SaveManager, GameEngine, ArenaRenderer, Audio } = ASTRAL;

  const $ = (id) => document.getElementById(id);

  // ==================== 全局状态 ====================
  SaveManager.init();
  const engine = new GameEngine();
  const canvas = $('arena-canvas');
  const renderer = new ArenaRenderer(canvas);

  let currentScene = 'menu';
  let codexReturnScene = 'menu';
  let prepState = Object.assign({ heroId: 'hero_astra', soul1: null, soul2: null, mode: 10, difficulty: 1 }, SaveManager.meta.lastPrep || {});
  let vaultTab = 'ach';
  let codexTab = 'skills';
  let iwTab = 'crate';
  let expandMode = false;
  let lootVisible = false;
  let hoverSlotLinkId = null;

  // 持物状态机（支持拖拽或点选拿起、旋转、单件交换与 Esc 整串回滚）
  let held = null;
  // held: { source: 'bp'|'stash'|'shop'|'loot', defId, rot, inst?, offerId?, rowId?, origStateSnapshot? }

  const modalStack = [];

  // iPad 也可接鼠标，按本次输入切换。部分浏览器的 click 不带 pointerType。
  let touchInput = window.matchMedia('(pointer: coarse)').matches;
  window.addEventListener('pointerdown', (e) => {
    touchInput = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (touchInput) {
      hideTooltip();
      $('cursor-ghost').hidden = true;
    }
  }, true);

  // ==================== 工具与提示 ====================
  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function showToast(text, isAch) {
    const rack = $('toast-rack');
    const el = document.createElement('div');
    el.className = 'toast-item' + (isAch ? ' ach' : '');
    el.textContent = text;
    rack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity .3s';
      setTimeout(() => el.remove(), 320);
    }, 3200);
  }

  function showTooltip(html, clientX, clientY) {
    const tt = $('tooltip');
    tt.innerHTML = html;
    tt.hidden = false;
    const w = tt.offsetWidth || 300;
    const h = tt.offsetHeight || 140;
    let x = clientX + 14;
    if (x + w > window.innerWidth - 8) x = clientX - w - 14;
    let y = clientY + 14;
    if (y + h > window.innerHeight - 8) y = window.innerHeight - h - 8;
    tt.style.left = Math.max(8, x) + 'px';
    tt.style.top = Math.max(8, y) + 'px';
  }

  function hideTooltip() {
    $('tooltip').hidden = true;
  }

  function openModal(title, bodyHtml, buttons, onMount, opts) {
    hideTooltip();
    if (currentScene === 'combat') {
      engine.paused = true;
      clearMovement();
    }
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    const box = $('modal-backdrop').querySelector('.modal-box');
    if (box) box.classList.toggle('compact', !!(opts && opts.compact));
    const foot = $('modal-foot');
    foot.innerHTML = '';
    (buttons || []).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.text;
      btn.onclick = () => {
        if (b.onClick) b.onClick();
        if (!b.keepOpen) closeModal();
      };
      foot.appendChild(btn);
    });
    $('modal-backdrop').hidden = false;
    $('modal-body').scrollTop = 0;
    modalStack.push({ scene: currentScene, returnToPause: !!(opts && opts.returnToPause) });
    if (onMount) onMount($('modal-body'));
  }

  function closeModal() {
    $('modal-backdrop').hidden = true;
    const box = $('modal-backdrop').querySelector('.modal-box');
    if (box) box.classList.remove('compact');
    const modal = modalStack.pop();
    if (!modal || currentScene !== modal.scene || modalStack.length) return;
    if (modal.returnToPause) openPauseMenu(currentScene === 'combat');
    else if (currentScene === 'combat') engine.paused = false;
  }

  // ==================== 属性展示公共格式化器 (参考 beibao.html 逐行清晰展示) ====================
  const STAT_DISPLAY_META = {
    maxHp: { name: '最大生命', fmt: (v) => `${Math.round(v)}` },
    hpRegen: { name: '生命回复', fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} / 秒` },
    lifeOnHit: { name: '命中回血', fmt: (v) => `+${v.toFixed(1)}` },
    lifeOnKill: { name: '击杀回血', fmt: (v) => `+${v.toFixed(1)}` },
    lifeOnCast: { name: '施法回血', fmt: (v) => `+${v.toFixed(1)}` },
    lifestealPct: { name: '生命偷取', fmt: (v) => `${Math.round(v * 100)}%` },
    initShield: { name: '波次起始护盾', fmt: (v) => `+${Math.round(v)}` },
    shieldGainPct: { name: '护盾获取加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    armor: { name: '护甲', fmt: (v) => `${Math.round(v)}` },
    magicResist: { name: '魔抗', fmt: (v) => `${Math.round(v)}` },
    blockFlat: { name: '固定格挡', fmt: (v) => `${Math.round(v)}` },
    dodgePct: { name: '闪避率', fmt: (v) => `${Math.round(v * 100)}%` },
    damageReductionPct: { name: '全局减伤', fmt: (v) => `${Math.round(v * 100)}%` },
    thornsFlat: { name: '固定荆棘反伤', fmt: (v) => `${Math.round(v)}` },
    thornsArmorScale: { name: '护甲荆棘转化', fmt: (v) => `${Math.round(v * 100)}%` },
    invulnDuration: { name: '受击无敌时长', fmt: (v) => `${v.toFixed(2)} 秒` },
    attackPower: { name: '物理强度', fmt: (v) => `${Number(v.toFixed(1))}` },
    spellPower: { name: '法术强度', fmt: (v) => `${Number(v.toFixed(1))}` },
    critRatePct: { name: '暴击率', fmt: (v) => `${Math.round(v * 100)}%` },
    critDmgPct: { name: '暴击伤害倍率', fmt: (v) => `${Math.round((1 + v) * 100)}%` },
    physPenFlat: { name: '固定物理穿透', fmt: (v) => `${Math.round(v)}` },
    physPenPct: { name: '百分比物理穿透', fmt: (v) => `${Math.round(v * 100)}%` },
    magicPenFlat: { name: '固定法术穿透', fmt: (v) => `${Math.round(v)}` },
    magicPenPct: { name: '百分比法术穿透', fmt: (v) => `${Math.round(v * 100)}%` },
    allPenPct: { name: '全能穿透', fmt: (v) => `${Math.round(v * 100)}%` },
    allDmgPct: { name: '全局伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    physDmgPct: { name: '物理伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    magicDmgPct: { name: '法术伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    trueDmgPct: { name: '真实伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    fireDmgPct: { name: '火焰伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    frostDmgPct: { name: '寒冰伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    lightningDmgPct: { name: '雷电伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    venomDmgPct: { name: '剧毒伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    voidDmgPct: { name: '虚空伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    astralDmgPct: { name: '星辉伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    directDmgPct: { name: '直接伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    dotDmgPct: { name: '持续伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    bleedDmgPct: { name: '流血伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    burnDmgPct: { name: '灼烧伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    poisonDmgPct: { name: '中毒伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    reflectDmgPct: { name: '反伤伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    weaponDmgPct: { name: '武器伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    skillDmgPct: { name: '技能伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    summonDmgPct: { name: '召唤伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    meleeDmgPct: { name: '近战伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    projDmgPct: { name: '弹道伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    aoeDmgPct: { name: '范围伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    mobDmgPct: { name: '普通怪伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    eliteBossDmgPct: { name: '精英与首领增伤', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    vsShieldedDmgPct: { name: '破盾伤害加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    vsDebuffedDmgPct: { name: '对异常目标增伤', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    executeDmgPct: { name: '低血斩杀增伤', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    cdFlatReduce: { name: '固定冷却减免', fmt: (v) => `${v.toFixed(2)} 秒` },
    cdHastePct: { name: '全局冷却加速', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    weaponHastePct: { name: '武器攻速加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    skillRechargeHastePct: { name: '技能回队加速', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    attackRangePct: { name: '攻击射程加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    areaSizePct: { name: '范围尺寸加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    projCountBonus: { name: '额外弹道数', fmt: (v) => `+${Math.round(v)}` },
    pierceBonus: { name: '额外穿透数', fmt: (v) => `+${Math.round(v)}` },
    bounceBonus: { name: '额外弹射数', fmt: (v) => `+${Math.round(v)}` },
    projSpeedPct: { name: '弹道速度加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    knockbackForcePct: { name: '击退力度加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    moveSpeed: { name: '移动速度', fmt: (v) => `${Math.round(v)} px/s` },
    pickupRadius: { name: '拾取半径', fmt: (v) => `${Math.round(v)} px` },
    attackCharge: { name: '攻击充能', fmt: (v) => `+${v.toFixed(1)} / 命中` },
    autoCharge: { name: '自动充能', fmt: (v) => `+${v.toFixed(2)} / 秒` },
    triggerBudgetBonus: { name: '单次额外点火配额', fmt: (v) => `+${Math.round(v)}` },
    slotEnergyCostPct: { name: '槽位能耗修正', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    multicastChancePct: { name: '多重施法概率', fmt: (v) => `${Math.round(v * 100)}%` },
    statusDurationPct: { name: '异常持续加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    statusPotencyPct: { name: '异常效果加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    maxSummonCapBonus: { name: '召唤物上限加成', fmt: (v) => `+${Math.round(v)}` },
    summonDurationPct: { name: '召唤持续加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    summonInheritMultPct: { name: '召唤继承加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    summonToughnessPct: { name: '召唤坚韧加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    goldGainPct: { name: '金币获取加成', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    interestRatePct: { name: '波间利息比例', fmt: (v) => `${Math.round(v * 100)}%` },
    skipDraftGoldFlat: { name: '跳过选卡赏金', fmt: (v) => `${Math.round(v)} 金` },
    luck: { name: '幸运', fmt: (v) => `${Math.round(v)}` },
    freeRerollsPerWave: { name: '每波免费刷新', fmt: (v) => `${Math.round(v)} 次` },
    shopItemPricePct: { name: '商店物价修正', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
    shopSellRatio: { name: '商店回收比例', fmt: (v) => `${Math.round(v * 100)}%` },
    merchantSaleCellChancePct: { name: '特惠星格概率加成', fmt: (v) => `+${Math.round(v * 100)}%` },
    skillBookPricePct: { name: '书架价格修正', fmt: (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` },
  };

  function formatModDelta(stat, op, val) {
    const isPct = op !== 'flat' || /Pct$|Ratio$|Scale$/.test(stat);
    const sign = val >= 0 ? '+' : '';
    if (isPct) return `${sign}${Math.round(val * 100)}%`;
    return `${sign}${Number(val.toFixed(2))}`;
  }

  function buildBreakdownTooltip(breakdown, statKey) {
    const list = breakdown && breakdown[statKey];
    if (!list || !list.length) return '';
    return '来源：' + list.map((b) => `${b.source} ${formatModDelta(statKey, b.op, b.val)}`).join(' · ');
  }

  function renderAttrRow(label, valueText, opts) {
    const o = opts || {};
    const valCls = o.valCls ? ` ${o.valCls}` : '';
    const subHtml = o.sub ? `<span class="attr-sub">${o.sub}</span>` : '';
    const titleAttr = o.title ? ` title="${String(o.title).replace(/"/g, '&quot;')}"` : '';
    return `<div class="attr-row"${titleAttr}><span class="attr-label">${label}${subHtml}</span><b class="attr-val${valCls}">${valueText}</b></div>`;
  }

  function renderAttrSection(title, rowsHtml, badgeText) {
    if (!rowsHtml || !rowsHtml.length) return '';
    const badge = badgeText ? `<span style="font-size:11px;color:var(--mute);font-weight:600;">${badgeText}</span>` : '';
    return `<div class="attr-sec-title"><span>${title}</span>${badge}</div><div class="attr-list">${rowsHtml.join('')}</div>`;
  }

  function formatCompactNum(v) {
    const n = Math.round(v || 0);
    return n >= 10000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
  }

  $('btn-modal-close').onclick = closeModal;

  // 触屏在原行下展开来源，保留当前页和滚动位置。
  $('app').addEventListener('click', (event) => {
    const row = event.target.closest('.attr-row[title], .meter-row[title]');
    if (row && touchInput) row.classList.toggle('show-source');
  });

  function applyCosmeticClasses() {
    const eq = (SaveManager.meta && SaveManager.meta.equippedCosmetics) || {};
    const app = $('app');
    app.classList.remove('theme-slot-abyss', 'theme-slot-silver', 'theme-board-bronze');
    const slotCos = DATA.COSMETICS.find((c) => c.id === eq.slot);
    const boardCos = DATA.COSMETICS.find((c) => c.id === eq.board);
    if (slotCos && slotCos.cls) app.classList.add(slotCos.cls);
    if (boardCos && boardCos.cls) app.classList.add(boardCos.cls);
  }

  function showScene(name) {
    if (currentScene === 'combat') clearMovement();
    cancelHeldItem();
    hideTooltip();
    currentScene = name;
    document.querySelectorAll('.scene').forEach((el) => el.classList.toggle('active', el.id === 'scene-' + name));
    applyCosmeticClasses();

    if (name === 'menu') renderMenu();
    else if (name === 'disk') renderAstralDisk();
    else if (name === 'vault') renderVault();
    else if (name === 'codex') renderCodex();
    else if (name === 'prep') renderPrepHall();
    else if (name === 'combat') renderCombatAll();
    else if (name === 'interwave') renderInterwaveAll();
    else if (name === 'result') renderResult();
  }

  // ==================== 引擎事件订阅 ====================
  engine.onEvent = (type, data) => {
    if (type === 'toast') showToast(data, false);
    else if (type === 'achievement') showToast(`🏆 达成成就【${data.name}】+${data.pts} 秘匣印记！`, true);
    else if (type === 'waveStart') {
      lootVisible = false;
      $('loot-overlay').hidden = true;
      showScene('combat');
    } else if (type === 'enterInterwave') {
      expandMode = false;
      iwTab = 'crate';
      lootVisible = engine.lootList.length > 0;
      showScene('interwave');
      renderLootOverlay();
      if (data.resumed) showToast(`已恢复至第 ${engine.wave} 关结束时的检查点`);
    } else if (type === 'enterFinalLoot') {
      expandMode = false;
      lootVisible = true;
      showScene('interwave');
      renderLootOverlay();
    } else if (type === 'settled') {
      lootVisible = false;
      $('loot-overlay').hidden = true;
      showScene('result');
    }
  };

  // ==================== 1. 主菜单 ====================
  function renderMenu() {
    const meta = SaveManager.meta;
    if (SaveManager.bootNotice) {
      $('menu-boot-notice').textContent = SaveManager.bootNotice;
      $('menu-boot-notice').hidden = false;
    } else {
      $('menu-boot-notice').hidden = true;
    }

    $('menu-meta-bar').innerHTML = `
      <span class="meta-pill">✨ 秘仪星尘：<b>${meta.astralDust}</b></span>
      <span class="meta-pill">🏅 秘匣印记：<b>${meta.spendableAchievementPts}</b> / 累计 ${meta.totalAchievementPts}</span>
      <span class="meta-pill">👤 已解锁代行者：<b>${meta.unlockedHeroes.length}/${DATA.HEROES.length}</b></span>
      <span class="meta-pill">⚔️ 最高难度：<b>难度 ${meta.maxDifficultyUnlocked}</b></span>
    `;

    const btnCont = $('btn-menu-continue');
    if (SaveManager.hasResumableRun()) {
      const cp = SaveManager.activeRun;
      const h = DATA.HEROES.find((x) => x.id === cp.heroId);
      btnCont.disabled = false;
      btnCont.textContent = `▶ 继续游戏 · 第 ${cp.clearedWaves} 关已过（${h ? h.shortName : ''} / 难${cp.difficulty} / ${cp.mode}关）`;
    } else {
      btnCont.disabled = true;
      btnCont.textContent = '▶ 继续游戏（第 1 关后自动保存）';
    }
  }

  $('btn-menu-continue').onclick = () => {
    if (!SaveManager.hasResumableRun()) return;
    engine.loadFromCheckpoint(SaveManager.activeRun);
  };
  $('btn-menu-new').onclick = () => showScene('prep');
  $('btn-menu-sandbox').onclick = () => {
    engine.startNewRun({ heroId: prepState.heroId, soulIds: [], mode: 10, difficulty: 1, isSandbox: true });
  };
  $('btn-open-disk').onclick = () => showScene('disk');
  $('btn-open-vault').onclick = () => showScene('vault');
  $('btn-open-codex').onclick = () => { codexReturnScene = 'menu'; showScene('codex'); };
  $('btn-open-settings').onclick = () => openSettingsModal(true);

  // ==================== 2. 秘仪星盘 (20节点 + 级联退级 + 白板开关) ====================
  function getTrackPoints(track) {
    const nodes = SaveManager.meta.astralNodes;
    return DATA.ASTRAL_NODES.filter((n) => n.track === track).reduce((s, n) => s + (nodes[n.id] || 0), 0);
  }

  function isNodeUnlocked(node) {
    const nodes = SaveManager.meta.astralNodes;
    if (node.ring === 1) return true;
    const r1 = DATA.ASTRAL_NODES.find((n) => n.track === node.track && n.ring === 1);
    const total = getTrackPoints(node.track);
    if (node.ring === 2) return (nodes[r1.id] || 0) >= 1;
    if (node.ring === 3) return total >= 4;
    if (node.ring === 4) return total >= 8;
    return false;
  }

  function renderAstralDisk() {
    const meta = SaveManager.meta;
    $('disk-dust-badge').textContent = `✨ 秘仪星尘：${meta.astralDust}`;
    $('chk-disk-whiteboard').checked = !!meta.disableAstralDisk;
    $('disk-checkpoint-banner').hidden = !SaveManager.hasResumableRun();

    const tracks = [
      { key: 'survival', name: '🛡 命源星轨（生存与苏生）' },
      { key: 'offense', name: '⚔️ 锋芒星轨（双强与暴击）' },
      { key: 'circuit', name: '⚡ 星轨回路（充能与冷却）' },
      { key: 'economy', name: '💰 行商秘匣（经济与暂存）' },
    ];

    const wrap = $('disk-tracks');
    wrap.innerHTML = '';
    tracks.forEach((tr) => {
      const card = document.createElement('div');
      card.className = 'track-card';
      const pts = getTrackPoints(tr.key);
      card.innerHTML = `<div class="track-head"><strong style="color:var(--gold);">${tr.name}</strong><span class="mini-chip">已投入 ${pts} 级</span></div>`;
      const list = document.createElement('div');
      list.className = 'node-list';

      DATA.ASTRAL_NODES.filter((n) => n.track === tr.key).forEach((n) => {
        const lv = meta.astralNodes[n.id] || 0;
        const unlocked = isNodeUnlocked(n);
        const maxed = lv >= n.maxLv;
        const nextCost = maxed ? 0 : n.costs[lv];

        const row = document.createElement('div');
        row.className = 'node-row' + (!unlocked ? ' locked' : '') + (maxed ? ' maxed' : '');
        row.innerHTML = `
          <div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="node-ring">${n.ring}环</span>
              <strong>${n.name}</strong>
              <span class="mini-chip">${lv} / ${n.maxLv}</span>
            </div>
            <div style="font-size:11.5px;color:var(--mute);margin-top:2px;">${n.desc}</div>
          </div>
          <div style="text-align:right;font-size:12px;">
            ${maxed ? '<span style="color:#4ade80;">已满级</span>' : unlocked ? `<span style="color:var(--gold);">✨ ${nextCost}</span>` : '<span style="color:#64748b;">未达前置</span>'}
          </div>
        `;
        row.onclick = () => {
          if (!unlocked || maxed) return;
          if (meta.astralDust < nextCost) { showToast(`星尘不足（差 ${nextCost - meta.astralDust}）`); Audio.error(); return; }
          meta.astralDust -= nextCost;
          meta.astralNodes[n.id] = lv + 1;
          SaveManager.saveMeta();
          Audio.buy();
          renderAstralDisk();
        };
        const refundLevel = () => {
          if (lv <= 0) return;
          // 检验退 1 级是否破坏高环门槛
          const testNodes = Object.assign({}, meta.astralNodes, { [n.id]: lv - 1 });
          const affected = DATA.ASTRAL_NODES.filter((o) => {
            if (o.track !== n.track || o.ring <= n.ring) return false;
            if (!(testNodes[o.id] > 0)) return false;
            const r1 = DATA.ASTRAL_NODES.find((x) => x.track === n.track && x.ring === 1);
            const sumLower = DATA.ASTRAL_NODES.filter((x) => x.track === n.track && x.ring < o.ring).reduce((s, x) => s + (testNodes[x.id] || 0), 0);
            if (o.ring === 2 && (testNodes[r1.id] || 0) < 1) return true;
            if (o.ring === 3 && sumLower < 4) return true;
            if (o.ring === 4 && sumLower < 8) return true;
            return false;
          });

          if (!affected.length) {
            meta.astralNodes[n.id] = lv - 1;
            meta.astralDust += n.costs[lv - 1];
            SaveManager.saveMeta();
            Audio.coin();
            renderAstralDisk();
          } else {
            let refund = n.costs[lv - 1];
            affected.forEach((a) => {
              for (let k = 0; k < (meta.astralNodes[a.id] || 0); k++) refund += a.costs[k];
            });
            openModal(
              '高环节点联动退级确认',
              `<p>回调 <b>${n.name}</b> 将使以下高环节点不再满足门槛：<b>${affected.map((a) => a.name).join('、')}</b>。</p><p>是否一并退级并全额退还 <b style="color:var(--gold);">${refund} 星尘</b>？</p>`,
              [
                { text: '取消' },
                {
                  text: `确认退级 (+${refund} 星尘)`,
                  cls: 'btn-gold',
                  onClick: () => {
                    meta.astralNodes[n.id] = lv - 1;
                    affected.forEach((a) => (meta.astralNodes[a.id] = 0));
                    meta.astralDust += refund;
                    SaveManager.saveMeta();
                    Audio.coin();
                    renderAstralDisk();
                  },
                },
              ]
            );
          }
        };
        row.oncontextmenu = (e) => {
          e.preventDefault();
          if (!touchInput) refundLevel();
        };
        if (lv > 0) {
          const refundBtn = document.createElement('button');
          refundBtn.className = 'btn btn-sm node-refund touch-hint';
          refundBtn.textContent = '退级';
          refundBtn.onclick = (e) => {
            e.stopPropagation();
            refundLevel();
          };
          row.appendChild(refundBtn);
        }
        list.appendChild(row);
      });
      card.appendChild(list);
      wrap.appendChild(card);
    });
  }

  $('btn-disk-back').onclick = () => showScene('menu');
  $('chk-disk-whiteboard').onchange = (e) => {
    SaveManager.meta.disableAstralDisk = e.target.checked;
    SaveManager.saveMeta();
  };
  $('btn-disk-reset').onclick = () => {
    const meta = SaveManager.meta;
    let refund = 0;
    for (const n of DATA.ASTRAL_NODES) {
      const lv = meta.astralNodes[n.id] || 0;
      for (let i = 0; i < lv; i++) refund += n.costs[i];
      meta.astralNodes[n.id] = 0;
    }
    if (refund <= 0) { showToast('当前没有可退还的星盘节点'); return; }
    meta.astralDust += refund;
    SaveManager.saveMeta();
    Audio.coin();
    showToast(`已重置全部星盘，100% 退还 ${refund} 星尘`);
    renderAstralDisk();
  };

  // ==================== 3. 成就与秘藏馆 ====================
  function renderVault() {
    const meta = SaveManager.meta;
    $('vault-currency-bar').innerHTML = `
      <span class="meta-pill">🏅 累计总印记：<b>${meta.totalAchievementPts}</b></span>
      <span class="meta-pill">💎 可用印记余额：<b>${meta.spendableAchievementPts}</b></span>
    `;
    document.querySelectorAll('[data-vault-tab]').forEach((b) => b.classList.toggle('active', b.dataset.vaultTab === vaultTab));
    const body = $('vault-content');
    if (vaultTab === 'ach') {
      body.innerHTML = DATA.ACHIEVEMENTS.map((a) => {
        const done = !!meta.achievements[a.id];
        return `
          <div class="book-row" style="border-color:${done ? '#4ade80' : '#354364'};background:${done ? 'rgba(34,197,94,.08)' : '#151e33'};">
            <div>
              <div><span class="mini-chip">${a.cat}</span> <strong>${a.name}</strong> ${done ? '<span style="color:#4ade80;">✓ 已达成</span>' : ''}</div>
              <div style="font-size:12px;color:var(--mute);margin-top:2px;">${a.desc}</div>
            </div>
            <div style="text-align:right;font-size:12px;">
              <div style="color:var(--gold);">+${a.pts} 印记</div>
              ${a.bonusDust ? `<div style="color:#c084fc;">+${a.bonusDust} 星尘</div>` : ''}
            </div>
          </div>
        `;
      }).join('');
    } else {
      body.innerHTML = `<div class="banner-warn">纯视觉外观 · 严守零数值底线：不改变碰撞体积、攻速或任何战斗属性。</div>` +
        DATA.COSMETICS.map((c) => {
          const owned = meta.ownedCosmetics.includes(c.id);
          const equipped = meta.equippedCosmetics[c.slot] === c.id;
          return `
            <div class="book-row">
              <div>
                <strong>${c.name}</strong> <span class="mini-chip">${c.slot}</span>
                <div style="font-size:12px;color:var(--mute);">${c.desc}</div>
              </div>
              <div>
                ${equipped
                  ? '<span class="btn btn-sm btn-active">✓ 已穿戴</span>'
                  : owned
                  ? `<button class="btn btn-sm btn-gold" data-equip-cos="${c.id}">穿戴</button>`
                  : `<button class="btn btn-sm btn-purple" data-buy-cos="${c.id}">兑换 (${c.ptsCost} 印记)</button>`}
              </div>
            </div>
          `;
        }).join('');
      body.querySelectorAll('[data-equip-cos]').forEach((btn) => {
        btn.onclick = () => {
          const c = DATA.COSMETICS.find((x) => x.id === btn.dataset.equipCos);
          meta.equippedCosmetics[c.slot] = c.id;
          SaveManager.saveMeta();
          applyCosmeticClasses();
          renderVault();
        };
      });
      body.querySelectorAll('[data-buy-cos]').forEach((btn) => {
        btn.onclick = () => {
          const c = DATA.COSMETICS.find((x) => x.id === btn.dataset.buyCos);
          if (meta.spendableAchievementPts < c.ptsCost) { showToast('可用印记不足'); Audio.error(); return; }
          meta.spendableAchievementPts -= c.ptsCost;
          meta.ownedCosmetics.push(c.id);
          meta.equippedCosmetics[c.slot] = c.id;
          SaveManager.saveMeta();
          applyCosmeticClasses();
          Audio.buy();
          renderVault();
        };
      });
    }
  }

  $('btn-vault-back').onclick = () => showScene('menu');
  document.querySelectorAll('[data-vault-tab]').forEach((b) => {
    b.onclick = () => { vaultTab = b.dataset.vaultTab; renderVault(); };
  });

  // ==================== 4. 星界图鉴与历史战报 ====================
  function renderCodex() {
    document.querySelectorAll('[data-codex-tab]').forEach((b) => b.classList.toggle('active', b.dataset.codexTab === codexTab));
    const body = $('codex-content');
    const meta = SaveManager.meta;

    if (codexTab === 'skills') {
      const list = Object.values(SKILLS_DATA.SKILLS);
      body.innerHTML = `<div class="codex-grid">` +
        list.map((s) => {
          const tm = SKILLS_DATA.TIER_META[s.tier];
          const sc = SKILLS_DATA.SCHOOLS[s.school];
          const casts = (meta.codex.skillCasts && meta.codex.skillCasts[s.id]) || 0;
          return `
            <div class="skill-choice-card" style="--tier-c:${tm.border};cursor:default;">
              <div style="display:flex;justify-content:space-between;">
                <span>${s.icon} <strong>${s.code} ${s.name}</strong></span>
                <span class="mini-chip" style="color:${sc.color};">${sc.name}·${tm.name}</span>
              </div>
              <div style="font-size:11px;color:#93c5fd;">能耗 ${s.energyCost} · ${s.kind === 'charge' ? `充能冷却 ${s.rechargeSec}s` : s.kind === 'derived' ? '衍生销毁' : '普通回队'} · 生涯点火 ${casts}</div>
              <div style="font-size:11.5px;color:var(--mute);">${s.desc}</div>
            </div>
          `;
        }).join('') + `</div>`;
    } else if (codexTab === 'gems') {
      const gemMap = {};
      Object.values(DATA.GEMS).forEach((g) => (gemMap[g.gemKey] = g.short));
      body.innerHTML = `<div style="font-size:12px;color:var(--mute);margin-bottom:10px;">三槽可放同类宝石，按类型累加等级判定。已激活过的羁绊永久点亮明文，未激活过显示部分线索。</div>` +
        DATA.GEM_BONDS.map((b) => {
          const unlocked = !!(meta.codex.activatedGemBonds && meta.codex.activatedGemBonds[b.id]) || SaveManager.settings.devUnlockAll;
          const reqEntries = Object.entries(b.req);
          const reqStr = unlocked
            ? reqEntries.map(([k, lv]) => `${gemMap[k]} ≥ ${lv}`).join(' + ')
            : `${gemMap[reqEntries[0][0]]} ≥ ${reqEntries[0][1]} + [未知晶石] ≥ ${reqEntries[1][1]}`;
          return `
            <div class="book-row" style="border-color:${unlocked ? 'var(--gold)' : '#334155'};">
              <div>
                <strong>${b.id} ${unlocked ? b.name : '???'}</strong> ${b.m2 ? '<span class="mini-chip" style="color:#4ade80;">M2推荐</span>' : ''}
                <span class="mini-chip">${reqStr}</span>
                <div style="font-size:12px;color:var(--mute);margin-top:2px;">${unlocked ? b.desc : '在战斗中激活此晶石组合即可永久点亮图鉴说明'}</div>
              </div>
            </div>
          `;
        }).join('');
    } else if (codexTab === 'items') {
      body.innerHTML = `<div class="codex-grid" style="--card-width:260px">` +
        Object.values(DATA.ITEMS).map((it) => {
          const picked = !!(meta.codex.pickedItems && meta.codex.pickedItems[it.id]);
          return `
            <div class="skill-choice-card" style="--tier-c:${picked ? it.color : '#334155'};cursor:default;">
              <div style="display:flex;justify-content:space-between;">
                <span>${it.icon} <strong>${it.name}</strong></span>
                <span class="mini-chip">${picked ? '✓ 已拾取' : '未拾取'}</span>
              </div>
              <div style="font-size:11px;color:var(--gold);">占格 ${it.shape.length} · 基准价 ${it.basePrice}金</div>
              <div style="font-size:11.5px;color:var(--mute);">${it.desc}</div>
            </div>
          `;
        }).join('') + `</div>`;
    } else if (codexTab === 'affixes') {
      body.innerHTML = Object.values(DATA.MONSTER_AFFIXES).map((a) => `
        <div class="book-row">
          <div><strong>${a.name}</strong> <span class="mini-chip">${a.type}</span><div style="font-size:12px;color:var(--mute);">${a.desc}</div></div>
        </div>
      `).join('');
    } else if (codexTab === 'history') {
      if (!SaveManager.history.length) {
        body.innerHTML = '<div style="color:var(--mute);padding:20px;text-align:center;">暂无历史战报记录。完成一局后将自动归档（保留最近 50 局）。</div>';
        return;
      }
      body.innerHTML = SaveManager.history.map((h, i) => {
        const hero = DATA.HEROES.find((x) => x.id === h.heroId);
        const tag = h.outcome === 'victory' ? '<span style="color:#4ade80;">🏆 胜利</span>' : h.outcome === 'abandoned' ? '<span style="color:#fbbf24;">放弃</span>' : '<span style="color:#fb7185;">战败</span>';
        return `
          <div class="book-row">
            <div>
              <div>${tag} <strong>${hero ? hero.shortName : h.heroId}</strong> · 难${h.difficulty} (${h.mode}关) · 通过 ${h.clearedWaves} 关 · ${fmtTime(h.combatTimeSec)} · +${h.dustTotal} 星尘</div>
              <div style="font-size:11.5px;color:var(--mute);">种子 ${h.seed} · 击杀 ${h.validKills} ${h.deathCause ? `· ${h.deathCause}` : ''}</div>
            </div>
            <button class="btn btn-sm" data-copy-hist="${i}">复制构筑摘要</button>
          </div>
        `;
      }).join('');
      body.querySelectorAll('[data-copy-hist]').forEach((btn) => {
        btn.onclick = () => {
          const h = SaveManager.history[+btn.dataset.copyHist];
          const text = `《星界秘匣》战报 | ${h.outcome} | ${h.mode}关 难${h.difficulty} | 过${h.clearedWaves}关 | 种子:${h.seed} | 技能:${h.skills.join(',')}`;
          if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
          showToast('已复制构筑摘要至剪贴板');
        };
      });
    }
  }

  $('btn-codex-back').onclick = () => showScene(codexReturnScene);
  document.querySelectorAll('[data-codex-tab]').forEach((b) => {
    b.onclick = () => {
      codexTab = b.dataset.codexTab;
      $('codex-content').scrollTop = 0;
      renderCodex();
    };
  });

  // ==================== 5. 出战准备大厅 (Doc 09 & 16 §4) ====================
  function renderPrepHall() {
    const meta = SaveManager.meta;
    const devAll = !!SaveManager.settings.devUnlockAll;
    $('prep-dust-badge').textContent = `✨ 星尘：${meta.astralDust}`;
    $('chk-prep-whiteboard').checked = !!meta.disableAstralDisk;

    // 主代行者列表
    const heroList = $('prep-hero-list');
    heroList.innerHTML = '';
    DATA.HEROES.forEach((h) => {
      const unlocked = devAll || meta.unlockedHeroes.includes(h.id);
      const card = document.createElement('div');
      card.className = 'hero-card' + (prepState.heroId === h.id ? ' selected' : '') + (!unlocked ? ' locked' : '');
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:20px;">${h.icon}</span>
          <strong style="color:${h.color};">${h.shortName}</strong>
        </div>
        <div style="font-size:11px;color:var(--mute);">${h.role}</div>
        <div style="font-size:11px;color:#86efac;">＋ ${h.talent.posText}</div>
        <div style="font-size:11px;color:#fda4af;">－ ${h.talent.negText}</div>
        ${!unlocked ? `<button class="btn btn-sm btn-gold" style="margin-top:4px;" data-buy-hero="${h.id}">✨ ${h.dustCost} 星尘解锁</button><div style="font-size:10px;color:var(--mute);">${h.unlockDesc}</div>` : ''}
      `;
      card.onclick = (e) => {
        if (e.target.dataset.buyHero) return;
        if (!unlocked) { showToast(`尚未解锁 ${h.shortName}：${h.unlockDesc}`); return; }
        prepState.heroId = h.id;
        if (prepState.soul1 === h.id) prepState.soul1 = null;
        if (prepState.soul2 === h.id) prepState.soul2 = null;
        renderPrepHall();
      };
      heroList.appendChild(card);
    });

    heroList.querySelectorAll('[data-buy-hero]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const h = DATA.HEROES.find((x) => x.id === btn.dataset.buyHero);
        if (meta.astralDust < h.dustCost) { showToast(`星尘不足（差 ${h.dustCost - meta.astralDust}）`); Audio.error(); return; }
        meta.astralDust -= h.dustCost;
        meta.unlockedHeroes.push(h.id);
        SaveManager.saveMeta();
        Audio.buy();
        showToast(`已解锁代行者【${h.name}】！`);
        renderPrepHall();
      };
    });

    // 双魂印位 (Doc 09 §3 & 16 §4.1)
    const soulSlotsUnlocked = devAll ? 2 : meta.soulSlotsUnlocked;
    const soulRow = $('prep-soul-row');
    soulRow.innerHTML = '';
    [0, 1].forEach((idx) => {
      const unlocked = soulSlotsUnlocked > idx;
      const key = idx === 0 ? 'soul1' : 'soul2';
      const curId = prepState[key];
      const otherId = prepState[idx === 0 ? 'soul2' : 'soul1'];
      const box = document.createElement('div');
      box.className = 'soul-box';

      if (!unlocked) {
        const cond = idx === 0 ? '单局通过第 5 关 或 累计完成 2 局解锁（可在设置中开调试全解锁）' : '完成任意模式首次通关 或 累计击败 2 只首领解锁';
        box.innerHTML = `<div style="color:var(--mute);">🔒 第 ${idx + 1} 魂印位未解锁</div><div style="font-size:11px;color:#64748b;margin-top:4px;">${cond}</div>`;
      } else {
        const cands = DATA.HEROES.filter((h) => (devAll || meta.unlockedHeroes.includes(h.id)) && h.id !== prepState.heroId && h.id !== otherId);
        const curHero = DATA.HEROES.find((h) => h.id === curId);
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
            <strong style="color:var(--gold);">魂印位 ${idx + 1}</strong>
            ${curHero ? `<button class="btn btn-sm" data-clear-soul="${key}">卸下</button>` : '<span style="font-size:11px;color:var(--mute);">可留空</span>'}
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${cands.map((c) => `<button class="btn btn-sm ${curId === c.id ? 'btn-active' : ''}" data-pick-soul="${key}:${c.id}">${c.icon} ${c.shortName}</button>`).join('')}
          </div>
          ${curHero ? `<div style="font-size:11px;color:#86efac;margin-top:5px;">＋ ${curHero.talent.posText}</div><div style="font-size:11px;color:#fda4af;">－ ${curHero.talent.negText}</div>` : ''}
        `;
      }
      soulRow.appendChild(box);
    });

    soulRow.querySelectorAll('[data-clear-soul]').forEach((b) => {
      b.onclick = () => { prepState[b.dataset.clearSoul] = null; renderPrepHall(); };
    });
    soulRow.querySelectorAll('[data-pick-soul]').forEach((b) => {
      b.onclick = () => {
        const [k, hid] = b.dataset.pickSoul.split(':');
        prepState[k] = prepState[k] === hid ? null : hid;
        renderPrepHall();
      };
    });

    // 模式与难度按钮
    $('btn-mode-10').classList.toggle('btn-active', prepState.mode === 10);
    $('btn-mode-15').classList.toggle('btn-active', prepState.mode === 15);

    const maxD = devAll ? 5 : meta.maxDifficultyUnlocked;
    const diffWrap = $('prep-diff-btns');
    diffWrap.innerHTML = '';
    DATA.DIFFICULTIES.forEach((df) => {
      const b = document.createElement('button');
      b.className = 'btn btn-sm' + (prepState.difficulty === df.d ? ' btn-active' : '');
      b.disabled = df.d > maxD;
      b.textContent = `难${df.d}·${df.name}`;
      b.onclick = () => { prepState.difficulty = df.d; renderPrepHall(); };
      diffWrap.appendChild(b);
    });

    // 右侧合并面板实时预览 (Doc 09 §1 & §3)
    const soulIds = [prepState.soul1, prepState.soul2].filter(Boolean);
    const deckPreview = GRID.computeStarterDeckPreview(prepState.heroId, soulIds);
    const hero = DATA.HEROES.find((h) => h.id === prepState.heroId);
    const metaSnap = GRID.extractMetaSnapshot(meta);
    const starterBp = hero.starterItems.map((si, idx) => ({ instanceId: 'pre_' + idx, defId: si.defId, x: si.x, y: si.y, rot: si.rot || 0 }));
    const starterSkills = deckPreview.finalDeck.map((sid, idx) => ({ uid: 'pc_' + idx, skillId: sid }));

    const merged = GRID.computeFullStats({
      heroId: prepState.heroId,
      soulIds,
      metaSnapshot: metaSnap,
      bpItems: starterBp,
      stashItems: [],
      bpMask: hero.gridMask,
      gemSockets: [null, null, null],
      ownedSkills: starterSkills,
      mode: prepState.mode,
    });
    const st = merged.stats;
    const diffCfg = DATA.DIFFICULTIES[prepState.difficulty - 1];

    $('prep-conflict-banner').hidden = deckPreview.lockConflicts.length === 0;
    $('prep-conflict-banner').textContent = deckPreview.lockConflicts.join('；');
    $('btn-prep-launch').disabled = deckPreview.lockConflicts.length > 0;

    $('prep-diff-summary').textContent = `难${diffCfg.d}：怪物血 ${diffCfg.hpMult}× / 攻 ${diffCfg.atkMult}× · 五阶书配额 ${diffCfg.bookQuotas.join('/')} · 波间回血 ${Math.round(diffCfg.interwaveHealPct * 100)}% · 星尘 ${diffCfg.dustMult}×`;

    const prepRows = [
      renderAttrRow('最大生命', `${st.maxHp}`, { title: buildBreakdownTooltip(merged.breakdown, 'maxHp') }),
      renderAttrRow('移动速度', `${Math.round(st.moveSpeed)} px/s`, { title: buildBreakdownTooltip(merged.breakdown, 'moveSpeed') }),
      renderAttrRow('物理强度', `${Number(st.attackPower.toFixed(1))}`, { title: buildBreakdownTooltip(merged.breakdown, 'attackPower') }),
      renderAttrRow('法术强度', `${Number(st.spellPower.toFixed(1))}`, { title: buildBreakdownTooltip(merged.breakdown, 'spellPower') }),
      renderAttrRow('攻击充能', `+${st.attackCharge.toFixed(1)} / 命中`, { title: buildBreakdownTooltip(merged.breakdown, 'attackCharge') }),
      renderAttrRow('自动充能', `+${st.autoCharge.toFixed(2)} / 秒`, { title: buildBreakdownTooltip(merged.breakdown, 'autoCharge') }),
      renderAttrRow('全局冷却加速', `${st.cdHastePct >= 0 ? '+' : ''}${Math.round(st.cdHastePct * 100)}%`, { title: buildBreakdownTooltip(merged.breakdown, 'cdHastePct') }),
      renderAttrRow('武器伤害加成', `${st.weaponDmgPct >= 0 ? '+' : ''}${Math.round(st.weaponDmgPct * 100)}%`, { title: buildBreakdownTooltip(merged.breakdown, 'weaponDmgPct') }),
      renderAttrRow('技能伤害加成', `${st.skillDmgPct >= 0 ? '+' : ''}${Math.round(st.skillDmgPct * 100)}%`, { title: buildBreakdownTooltip(merged.breakdown, 'skillDmgPct') }),
      renderAttrRow('召唤伤害加成', `${st.summonDmgPct >= 0 ? '+' : ''}${Math.round(st.summonDmgPct * 100)}%`, { title: buildBreakdownTooltip(merged.breakdown, 'summonDmgPct') }),
    ];
    // 动态展示因角色/魂印/星盘产生的额外非默认起始属性
    ['initShield', 'armor', 'magicResist', 'critRatePct', 'cdFlatReduce', 'weaponHastePct', 'luck', 'goldGainPct'].forEach((k) => {
      const base = DATA.BASE_CHARACTER_STATS[k];
      if (Math.abs((st[k] || 0) - base) > 1e-4 && STAT_DISPLAY_META[k]) {
        const diff = st[k] - base;
        prepRows.push(renderAttrRow(STAT_DISPLAY_META[k].name, STAT_DISPLAY_META[k].fmt(st[k]), {
          valCls: diff > 0 ? 'pos' : 'neg',
          title: buildBreakdownTooltip(merged.breakdown, k),
        }));
      }
    });

    $('prep-preview-box').innerHTML = `
      <div class="attr-sec-title" style="margin-top:0;">
        <span>合并起始属性预览（${hero.shortName}${soulIds.length ? ' + ' + soulIds.map((id) => DATA.HEROES.find((h) => h.id === id).shortName).join(' + ') : ' · 单人'}）</span>
      </div>
      <div class="attr-list">${prepRows.join('')}</div>
      <div class="beibao-details">
        <p>初始装备（仅主代行者）：<b>${hero.starterItems.map((si) => DATA.ITEMS[si.defId].name).join('、')}</b></p>
      </div>
      <div style="font-size:12px;color:var(--gold);font-weight:800;">最终 5 张起始牌</div>
      <div class="queue-strip">
        ${deckPreview.finalDeck.map((sid) => {
          const sk = SKILLS_DATA.SKILLS[sid];
          return `<span class="q-pill" style="--tier-c:${SKILLS_DATA.TIER_META[sk.tier].border};">${sk.icon} ${sk.name}</span>`;
        }).join('')}
      </div>
      ${deckPreview.notes.length ? `<div class="beibao-details">${deckPreview.notes.map((n) => `<p style="color:#fde68a;">${n}</p>`).join('')}</div>` : ''}
    `;
  }

  $('btn-prep-back').onclick = () => showScene('menu'); // 浏览不清旧档! (Doc 18 §1.1)
  $('btn-mode-10').onclick = () => { prepState.mode = 10; renderPrepHall(); };
  $('btn-mode-15').onclick = () => { prepState.mode = 15; renderPrepHall(); };
  $('chk-prep-whiteboard').onchange = (e) => {
    SaveManager.meta.disableAstralDisk = e.target.checked;
    SaveManager.saveMeta();
    renderPrepHall();
  };
  $('btn-prep-launch').onclick = () => {
    const doLaunch = () => {
      SaveManager.meta.lastPrep = Object.assign({}, prepState);
      SaveManager.saveMeta();
      SaveManager.clearActiveRunForNewGame();
      engine.startNewRun({
        heroId: prepState.heroId,
        soulIds: [prepState.soul1, prepState.soul2].filter(Boolean),
        mode: prepState.mode,
        difficulty: prepState.difficulty,
      });
    };
    if (SaveManager.hasResumableRun()) {
      const cp = SaveManager.activeRun;
      openModal(
        '覆盖现有残局确认',
        `<p>当前存在可续局存档（第 <b>${cp.clearedWaves}</b> 关已过）。确认出战将覆盖替换该残局，是否继续？</p>`,
        [{ text: '取消' }, { text: '确认覆盖并出战', cls: 'btn-gold', onClick: doLaunch }]
      );
    } else {
      doLaunch();
    }
  };

  // ==================== 6. 网格渲染通用器 (背包 / 暂存 / 商人货箱) ====================
  function renderGridContainer(opts) {
    const {
      el, cols, rows, mask, items, zone, readonly, saleCells,
      expandActive, onCellClick, onItemMouseDown, onItemRightClick,
    } = opts;

    el.innerHTML = '';
    // 底格、物品和星标共用网格线，转屏时由浏览器同步重新排版。
    el.parentElement.style.setProperty('--cols', cols);
    el.style.gridTemplateRows = `repeat(${rows}, auto)`;

    // 渲染底格
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const cell = document.createElement('div');
        cell.className = 'g-cell';
        cell.dataset.gx = x;
        cell.dataset.gy = y;
        cell.dataset.zone = zone;
        if (mask && !mask[y][x]) {
          cell.classList.add('locked');
          if (expandActive && GRID.isExpandableCell(mask, x, y)) {
            cell.classList.add('expandable');
          }
        }
        if (saleCells && saleCells.some(([sx, sy]) => sx === x && sy === y)) {
          cell.classList.add('sale-cell');
        }
        cell.onclick = (e) => {
          if (onCellClick) onCellClick(x, y, e);
        };
        el.appendChild(cell);
      }
    }

    // 渲染物品块
    const craftPrev = zone === 'bp' ? GRID.findCraftPreviews(items) : { ready: [] };
    const readyIds = new Set();
    craftPrev.ready.forEach((r) => { readyIds.add(r.base.instanceId); readyIds.add(r.mat.instanceId); });

    for (const inst of items) {
      const def = DATA.ITEMS[inst.defId];
      if (!def) continue;
      const shape = GRID.getRotatedShape(def, inst.rot || 0);
      const box = document.createElement('div');
      box.className = 'grid-item' + (readonly ? ' readonly' : '');
      if (readyIds.has(inst.instanceId)) box.classList.add('craft-ready');
      if (inst.locked) box.classList.add('locked-offer');
      if (held && ((held.inst && held.inst.instanceId === inst.instanceId) || (held.offerId && held.offerId === inst.offerId))) {
        box.classList.add('held-origin');
      }

      box.style.setProperty('--it-c', def.color || '#60a5fa');
      box.style.gridColumn = `${inst.x + 1} / span ${shape.w}`;
      box.style.gridRow = `${inst.y + 1} / span ${shape.h}`;

      // 角标
      let badgeText = '';
      if (def.category === 'gem') {
        const gi = DATA.getGemLevelInfo(inst.totalExp);
        badgeText = `Lv${gi.level}`;
      } else if (def.category === 'slotModule' && zone === 'bp') {
        const ps = engine.permSlots.find((s) => s.moduleInstId === inst.instanceId);
        if (ps) badgeText = DATA.SLOT_PALETTE[ps.badgeIdx % 6].badge;
      } else if (def.category === 'relic') {
        badgeText = zone === 'shop' ? '遗物' : '生效';
      } else if (inst.craftLocked) {
        badgeText = '🔒';
      }

      let priceHtml = '';
      if (zone === 'shop') {
        const onSale = GRID.isOfferOnSale(inst, saleCells);
        const price = GRID.calcShopItemPrice(inst.defId, engine.stats, engine.removalBoughtCount, onSale);
        priceHtml = `<span class="it-price ${onSale ? 'sale' : ''}">${price}金</span>`;
      }

      box.innerHTML = `
        ${badgeText ? `<span class="it-badge">${badgeText}</span>` : ''}
        <span class="it-ico">${def.icon}</span>
        ${shape.w >= 2 ? `<span class="it-sub">${def.name.slice(0, 4)}</span>` : ''}
        ${priceHtml}
      `;

      if (zone === 'shop') {
        const lockBtn = document.createElement('button');
        lockBtn.className = 'it-lock-btn';
        lockBtn.textContent = inst.locked ? '🔒' : '🔓';
        lockBtn.title = '锁定原位保留至下一波';
        lockBtn.onclick = (e) => {
          e.stopPropagation();
          engine.toggleOfferLock(inst.offerId);
          renderInterwaveAll();
        };
        box.appendChild(lockBtn);
      }

      // Tooltip 与星标槽位联动高亮
      box.onpointerenter = (e) => {
        if (e.pointerType !== 'mouse' || !$('modal-backdrop').hidden) return;
        if (def.category === 'slotModule' && zone === 'bp') {
          const ps = engine.permSlots.find((s) => s.moduleInstId === inst.instanceId);
          if (ps) {
            hoverSlotLinkId = ps.slotId;
            highlightLinkedSlot();
          }
        }
        showTooltip(buildItemTooltipHtml(inst, zone, saleCells), e.clientX, e.clientY);
      };
      box.onpointermove = (e) => {
        if (e.pointerType !== 'mouse') return;
        if (!$('tooltip').hidden) showTooltip(buildItemTooltipHtml(inst, zone, saleCells), e.clientX, e.clientY);
      };
      box.onpointerleave = () => {
        hoverSlotLinkId = null;
        highlightLinkedSlot();
        hideTooltip();
      };

      box.onclick = (e) => {
        e.stopPropagation();
        if (readonly) {
          // 战中 100% 只读点击：自动暂停并打开检视弹窗 (Doc 18 §2.3)
          if (currentScene === 'combat') {
            openModal(
              `只读检视 · ${def.name}（战斗已暂停）`,
              buildItemInspectHtml(inst, zone, saleCells),
              [{ text: '继续战斗', cls: 'btn-gold' }],
              null,
              { compact: true }
            );
          }
          return;
        }
        if (touchInput && !held && (!expandMode || zone === 'shop')) {
          openItemActions(inst, zone, saleCells);
          return;
        }
        if (onItemMouseDown) onItemMouseDown(inst, e);
      };

      box.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (readonly || touchInput) return;
        if (onItemRightClick) onItemRightClick(inst, e);
      };

      el.appendChild(box);
    }

    // 渲染星标四态覆盖 (仅背包)
    if (zone === 'bp' && engine.derived && engine.derived.stars) {
      for (const mk of engine.derived.stars.markerList) {
        const sp = document.createElement('span');
        sp.className = `star-mark star-${mk.state}`;
        sp.textContent = mk.mark;
        sp.style.gridColumn = `${mk.x + 1} / span 1`;
        sp.style.gridRow = `${mk.y + 1} / span 1`;
        el.appendChild(sp);
      }
    }
  }

  function buildItemDetailLines(inst, zone, saleCells) {
    const def = DATA.ITEMS[inst.defId];
    if (!def) return [];
    const lines = [];
    const shape = GRID.getRotatedShape(def, inst.rot || 0);
    lines.push({ text: def.desc, cls: '' });
    lines.push({ text: `占格尺寸：${shape.w} × ${shape.h}（共 ${def.shape.length} 格）`, cls: 'muted' });
    if (zone === 'shop') {
      const onSale = GRID.isOfferOnSale(inst, saleCells);
      const price = GRID.calcShopItemPrice(inst.defId, engine.stats, engine.removalBoughtCount, onSale);
      lines.push({ text: `${onSale ? '半价' : '售价'} ${price} 金 · 放入背包或暂存区时扣款`, cls: 'accent' });
    }
    for (const recipe of DATA.CRAFT_RECIPES) {
      if (recipe.baseDefId === inst.defId || recipe.materials.some(m => m.defId === inst.defId)) {
        lines.push({ text: `共边合成：${recipe.desc}`, cls: 'info' });
      }
    }

    if (def.category === 'weapon') {
      const ws = zone === 'bp' ? engine.getWeaponComputedStats(inst) : null;
      const w = def.weapon;
      lines.push({ text: `攻击形态：${w.kind === 'melee' ? `近战挥砍（扇角 ${w.arcDeg}°）` : '远程弹道'}`, cls: 'info' });
      lines.push({ text: `攻击距离：${Math.round(ws ? ws.effRange : w.rangePx)} px`, cls: 'info' });
      if (w.kind !== 'melee') {
        lines.push({ text: `弹道数量：${ws ? ws.projCount : (w.projectileCount || 1)}`, cls: 'info' });
        lines.push({ text: `穿透次数：${ws ? ws.pierce : (w.pierce || 0)}`, cls: 'info' });
        lines.push({ text: `弹射次数：${ws ? ws.bounce : (w.bounce || 0)}`, cls: 'info' });
      }
      if (ws) {
        lines.push({ text: `出手间隔：${GRID.formatCooldownFormula(ws.cdInfo)}`, cls: 'accent' });
      } else {
        lines.push({ text: `基础出手间隔：${w.intervalSec.toFixed(2)} 秒`, cls: 'accent' });
      }
    } else if (def.category === 'gem') {
      const gi = DATA.getGemLevelInfo(inst.totalExp);
      const gd = DATA.GEMS[inst.defId];
      lines.push({ text: `晶石等级：Lv.${gi.level}${gi.isMax ? '（已满级）' : ''}`, cls: 'accent' });
      lines.push({ text: `累计经验：${gi.totalExp}${gi.isMax ? '' : `（升级进度 ${gi.curProgress}/${gi.needed}）`}`, cls: 'muted' });
      lines.push({ text: `镶嵌属性：${gd.fmt(gd.perLv * gi.level)}`, cls: 'info' });
    } else if (def.category === 'consumable' && def.removalKind) {
      const onSale = zone === 'shop' && GRID.isOfferOnSale(inst, saleCells);
      const calc = GRID.calcRemovalPrice(inst.defId, engine.removalBoughtCount, engine.stats, onSale);
      lines.push({ text: `动态计价：${calc.pBase} × (1 + 已购 ${engine.removalBoughtCount} × ${Math.round(calc.gEff * 100)}%) = ${calc.pFinal} 金`, cls: 'accent' });
    }

    if (def.modifiers && def.modifiers.length) {
      def.modifiers.forEach((m) => {
        const meta = STAT_DISPLAY_META[m.stat];
        const label = meta ? meta.name : m.stat;
        lines.push({ text: `属性词条：${label} ${formatModDelta(m.stat, m.op, m.value)}`, cls: 'info' });
      });
    }

    if (zone === 'bp' && engine.derived && engine.derived.stars) {
      const litMarkers = engine.derived.stars.markerList.filter((mk) => mk.state === 'lit' && (mk.sourceId === inst.instanceId || mk.targetId === inst.instanceId));
      const linkedNames = [];
      litMarkers.forEach((mk) => {
        const otherId = mk.sourceId === inst.instanceId ? mk.targetId : mk.sourceId;
        const other = engine.bpItems.find((x) => x.instanceId === otherId);
        if (other && DATA.ITEMS[other.defId]) {
          const nm = DATA.ITEMS[other.defId].name;
          if (!linkedNames.includes(nm)) linkedNames.push(nm);
        }
      });
      linkedNames.forEach((nm) => {
        lines.push({ text: `★ 已星标联动：${nm}`, cls: 'accent' });
      });
    }

    if (zone !== 'shop' && inst.paidPrice != null) {
      const sell = Math.floor((inst.paidPrice || 0) * (engine.stats.shopSellRatio || 0.6));
      lines.push({ text: `实付 ${inst.paidPrice} 金 · 回收可得 ${sell} 金${inst.craftLocked ? ' · 🔒合成已锁定' : ''}`, cls: 'muted' });
    }
    return lines;
  }

  function buildItemTooltipHtml(inst, zone, saleCells) {
    const def = DATA.ITEMS[inst.defId];
    if (!def) return '';
    const lines = buildItemDetailLines(inst, zone, saleCells);
    return `
      <strong class="tip-title" style="color:${def.color || '#ffda85'};">${def.icon} ${def.name}</strong>
      ${lines.map((ln) => `<div class="tip-line${ln.cls ? ' ' + ln.cls : ''}">${ln.text}</div>`).join('')}
    `;
  }

  function buildItemInspectHtml(inst, zone, saleCells) {
    const def = DATA.ITEMS[inst.defId];
    if (!def) return '';
    const lines = buildItemDetailLines(inst, zone, saleCells);
    return `<div class="beibao-details">${lines.map((ln) => `<p>${ln.text}</p>`).join('')}</div>`;
  }

  // 触屏先检视，再明确选择动作。持物时点击仍直接落位或交换。
  function openItemActions(inst, zone, saleCells) {
    const def = DATA.ITEMS[inst.defId];
    const actions = [];
    if (zone === 'shop') {
      actions.push({
        text: inst.locked ? '取消锁定' : '锁定商品',
        onClick: () => { engine.toggleOfferLock(inst.offerId); renderInterwaveAll(); },
      });
    } else if (def.removalKind) {
      actions.push({
        text: '使用道具', keepOpen: true,
        onClick: () => { closeModal(); openRemovalConsumableModal(inst, zone); },
      });
    } else if (inst.craftLocked || DATA.CRAFT_RECIPES.some(r => r.baseDefId === inst.defId || r.materials.some(m => m.defId === inst.defId))) {
      actions.push({ text: inst.craftLocked ? '解除合成锁' : '锁定合成', onClick: () => toggleCraftLock(inst) });
    }
    if (zone !== 'stash') {
      actions.push({ text: zone === 'shop' ? '购买至暂存区' : '移入暂存区', onClick: () => quickStash(inst, zone) });
    }
    actions.push({ text: '拿起', cls: 'btn-gold', onClick: () => pickUpItem(inst, zone) });
    openModal(`${def.icon} ${def.name}`, buildItemInspectHtml(inst, zone, saleCells), actions, null, { compact: true });
  }

  function renderGemRail(containerEl, readonly) {
    containerEl.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const g = engine.gemSockets[i];
      const sock = document.createElement('div');
      sock.className = 'gem-socket' + (g ? ' filled' : '');
      if (held && DATA.ITEMS[held.defId] && DATA.ITEMS[held.defId].category === 'gem' && (held.source === 'bp' || held.source === 'stash')) {
        if (!g || (g.defId === held.defId && !DATA.getGemLevelInfo(g.totalExp).isMax)) {
          sock.classList.add('drop-ok');
        }
      }
      if (g) {
        const gd = DATA.GEMS[g.defId];
        const gi = DATA.getGemLevelInfo(g.totalExp);
        sock.style.setProperty('--gem-c', gd.color);
        sock.innerHTML = `
          <div style="font-size:16px;">${gd.icon}</div>
          <div style="font-weight:800;color:${gd.color};">${gd.short} Lv${gi.level}</div>
          <div style="font-size:10px;color:var(--mute);">${gi.isMax ? '满级' : `${gi.curProgress}/${gi.needed}`}</div>
        `;
      } else {
        sock.innerHTML = `<div style="color:var(--mute);">槽 ${i + 1}</div><div style="font-size:10px;color:var(--mute);">${readonly ? '空槽' : '放入宝石'}</div>`;
      }

      sock.onclick = () => {
        if (readonly) {
          if (currentScene === 'combat') openGemBondsInspectModal(true);
          return;
        }
        if (held && (held.source === 'bp' || held.source === 'stash') && DATA.ITEMS[held.defId].category === 'gem') {
          if (!g) {
            const heldCopy = held;
            openModal(
              '确认镶嵌宝石',
              `<p>将 <b>${DATA.ITEMS[heldCopy.defId].name}</b> 镶嵌至宝石槽 ${i + 1}？</p><p style="color:#fde68a;">提示：镶嵌后不可自由取下（仅秘境「晶匣解离台」可无损摘除），但可随时吞噬同款升级！</p>`,
              [
                { text: '取消' },
                {
                  text: '确认镶嵌',
                  cls: 'btn-gold',
                  onClick: () => {
                    const res = engine.inlayOrFuseGemToSocket(heldCopy.inst, heldCopy.source, i);
                    if (res.ok) {
                      held = null;
                      updateHeldUI();
                      showToast('💎 宝石镶嵌成功！');
                    } else showToast(res.reason);
                    renderInterwaveAll();
                  },
                },
              ]
            );
          } else {
            const res = engine.inlayOrFuseGemToSocket(held.inst, held.source, i);
            if (res.ok) {
              held = null;
              updateHeldUI();
              showToast(`💎 同款吞噬融合成功！当前 Lv.${res.newLevel}`);
              renderInterwaveAll();
            } else {
              showToast(res.reason);
              Audio.error();
            }
          }
        } else {
          openGemBondsInspectModal(false);
        }
      };
      containerEl.appendChild(sock);
    }
  }

  function inspectSkill(title, details) {
    const combat = currentScene === 'combat';
    openModal(combat ? title + '（战斗已暂停）' : title, `<div class="beibao-details">${details}</div>`,
      [{ text: combat ? '继续战斗' : '关闭', cls: 'btn-gold' }], null, { compact: true });
  }

  function renderSlotStack(containerEl) {
    const all = engine.getAllVisualSlots();
    // 战斗中每 80ms 刷新数值，保留行节点以免打断正在进行的点按。
    while (containerEl.childElementCount > all.length) containerEl.lastElementChild.remove();
    // 找最下方满能槽 (Bottom-First!)
    let priorityIdx = -1;
    for (let i = all.length - 1; i >= 0; i--) {
      const def = engine.getSlotCardDef(all[i].slot, all[i].isTemp);
      if (def && all[i].slot.energy >= engine.getEffectiveEnergyCost(all[i].slot, all[i].isTemp) - 1e-4) {
        priorityIdx = i;
        break;
      }
    }

    all.forEach(({ slot, isTemp }, idx) => {
      const def = engine.getSlotCardDef(slot, isTemp);
      const cap = engine.getEffectiveEnergyCost(slot, isTemp);
      const pct = def ? Math.min(100, (slot.energy / Math.max(1, cap)) * 100) : 0;
      const isPrio = idx === priorityIdx;
      const pal = isTemp ? { badge: '临', color: '#38bdf8', bg: 'rgba(56,189,248,.16)' } : DATA.SLOT_PALETTE[slot.badgeIdx % 6];
      const sm = isTemp ? null : engine.getPermSlotMods(slot);

      const row = containerEl.children[idx] || document.createElement('div');
      row.className = 'slot-row' + (isTemp ? ' temp-slot' : '') + (isPrio ? ' ready-priority' : '') + (hoverSlotLinkId === slot.slotId ? ' linked-hover' : '');
      row.dataset.slotId = slot.slotId;
      row.style.setProperty('--sl-c', pal.color);
      row.style.setProperty('--sl-bg', pal.bg);

      const tags = [];
      if (isTemp) {
        tags.push(`余 ${slot.usesLeft} 次`);
        if (slot.chargeRateMult > 1) tags.push(`×${slot.chargeRateMult} 充能`);
        if (slot.fillMode === 'fixed') tags.push('固定·不入库');
      } else if (sm) {
        sm.sources.forEach((s) => tags.push(s));
        if (sm.disableAutoCharge) tags.push('禁自动');
        if (sm.disableAttackCharge) tags.push('禁攻击');
      }

      row.innerHTML = `
        <div class="slot-top">
          <div style="display:flex;align-items:center;gap:5px;">
            <span class="slot-badge">${pal.badge}</span>
            <span>${def ? `${def.icon} <b>${def.name}</b>` : '<span style="color:#64748b;">待装牌 (idle)</span>'}</span>
          </div>
          <span style="font-size:11px;color:${isPrio ? '#fde047' : 'var(--mute)'};">
            ${isPrio ? '★优先点火' : def ? `${Math.floor(slot.energy)}/${cap}` : '空'}
          </span>
        </div>
        <div class="slot-bar"><div class="slot-bar-fill" style="width:${pct}%;"></div></div>
        ${tags.length ? `<div class="slot-tags">${tags.map((t) => `<span class="mini-chip">${t}</span>`).join('')}</div>` : ''}
      `;

      row.onclick = () => inspectSkill(
        `槽位检视 · ${isTemp ? '临时技能栏' : pal.badge + '号常驻槽'}`,
        `<p>当前装载：${def ? `${def.icon} <b>${def.name}</b>` : '待机空槽'}</p>
         ${def ? `<p>${def.desc}</p>` : ''}
         <p>充能进度：<b>${slot.energy.toFixed(1)} / ${cap}</b></p>
         <p>槽位附魔与词条：<b>${tags.length ? tags.join(' · ') : '无附魔'}</b></p>`
      );
      if (!row.parentElement) containerEl.appendChild(row);
    });
  }

  function highlightLinkedSlot() {
    document.querySelectorAll('.slot-row').forEach((el) => {
      el.classList.toggle('linked-hover', hoverSlotLinkId && el.dataset.slotId === hoverSlotLinkId);
    });
  }

  function renderSchoolBadges(el) {
    const sb = engine.derived.schoolBonds;
    const roman = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
    const parts = [];
    if (sb.levels.aegis > 0) parts.push(`<span class="mini-chip" style="color:#fbbf24;border-color:#fbbf24;">🛡星盾${roman[sb.levels.aegis]}重</span>`);
    if (sb.levels.summon > 0) parts.push(`<span class="mini-chip" style="color:#34d399;border-color:#34d399;">🐺灵契${roman[sb.levels.summon]}重</span>`);
    el.innerHTML = parts.length ? parts.join('') : '<span class="mini-chip" style="color:#64748b;">0羁绊</span>';
  }

  // 对比上次生成的文本，避免浏览器重写 style 等属性后重复替换点按目标。
  const queueMarkup = new WeakMap();
  function renderQueueStrip(el) {
    const q = engine.waitingQueue;
    const html = !q.length ? '<span style="font-size:11px;color:#64748b;">等待队列为空</span>' : q.slice(0, 8).map((uid, idx) => {
      const c = engine.getSkillByUid(uid);
      const d = c && SKILLS_DATA.SKILLS[c.skillId];
      if (!d) return '';
      const tm = SKILLS_DATA.TIER_META[d.tier];
      return `<span class="q-pill ${idx === 0 ? 'next' : ''}" style="--tier-c:${tm.border};" title="${d.desc}">${idx === 0 ? '▸' : ''}${d.icon} ${d.name}${d.kind === 'derived' ? '(衍)' : ''}</span>`;
    }).join('') + (q.length > 8 ? `<span class="q-pill">+${q.length - 8}</span>` : '');
    if (queueMarkup.get(el) === html) return;
    el.innerHTML = html;
    queueMarkup.set(el, html);
  }

  for (const id of ['c-wait-queue', 'iw-queue-preview']) {
    $(id).onclick = (e) => {
      const pill = e.target.closest('.q-pill[title]');
      if (pill) inspectSkill(pill.textContent, `<p>${pill.title}</p>`);
    };
  }

  // ==================== 7. 战斗页渲染与操控 ====================
  const combatTabs = document.querySelectorAll('.combat-tabs button');
  combatTabs.forEach((button) => {
    button.onclick = () => {
      const side = $('combat-side');
      side.dataset.panel = button.dataset.panel;
      side.scrollTop = 0;
      combatTabs.forEach((tab) => {
        tab.classList.toggle('active', tab === button);
        tab.setAttribute('aria-pressed', String(tab === button));
      });
    };
  });

  function renderCombatAll() {
    const hero = DATA.HEROES.find((h) => h.id === engine.heroId);
    $('c-hero-ico').textContent = hero.icon;
    $('c-hero-name').textContent = hero.shortName;
    $('c-souls-badges').innerHTML = engine.soulIds
      .map((sid) => {
        const sh = DATA.HEROES.find((x) => x.id === sid);
        return sh ? `<span class="mini-chip" style="color:${sh.color};">${sh.icon}${sh.shortName}</span>` : '';
      })
      .join('');

    renderGridContainer({
      el: $('c-bp-grid'),
      cols: GRID.BP_COLS,
      rows: GRID.BP_ROWS,
      mask: engine.bpMask,
      items: engine.bpItems,
      zone: 'bp',
      readonly: true,
    });
    renderGemRail($('c-gem-rail'), true);
    updateCombatDynamicHUD();
  }

  function updateCombatDynamicHUD() {
    if (currentScene !== 'combat') return;
    const wCfg = DATA.WAVES[engine.wave - 1];
    const { D } = engine.getDifficultyMetrics();

    $('c-hp-fill').style.width = `${Math.max(0, Math.min(100, (engine.hp / Math.max(1, engine.stats.maxHp)) * 100))}%`;
    $('c-hp-text').textContent = `${Math.max(0, Math.round(engine.hp))}/${engine.stats.maxHp}`;
    $('c-shield-text').textContent = `🛡 +${Math.round(engine.shield)}`;
    $('c-revive-badge').hidden = engine.revivesLeft <= 0;
    $('c-revive-badge').textContent = `🔥苏生×${engine.revivesLeft}`;

    $('c-wave-title').textContent = `第 ${engine.wave}/${engine.mode} 关 · 难${engine.difficulty} · ${fmtTime(engine.combatTimeSec)}`;
    $('c-wave-factor').textContent = ` · 难度 ${D.toFixed(2)}`;
    if (engine.portalState === 'portal_open') {
      $('c-goal-sub').textContent = '✦ 传送门已开启，走入中央光圈后点击进门';
      $('c-goal-sub').style.color = '#38bdf8';
    } else if (engine.portalState === 'summon_ready') {
      $('c-goal-sub').textContent = `✦ 进入中央光圈召唤首领【${wCfg.bossName}】`;
      $('c-goal-sub').style.color = '#fb7185';
    } else if (engine.portalState === 'boss_active') {
      $('c-goal-sub').textContent = `⚔️ 击败首领【${wCfg.bossName}】开启传送门`;
      $('c-goal-sub').style.color = '#fda4af';
    } else {
      $('c-goal-sub').textContent = `本关击杀 ${engine.waveKills} / ${wCfg.killTarget}${wCfg.boss ? '（达标可召唤首领）' : '（达标开启传送门）'}`;
      $('c-goal-sub').style.color = 'var(--mute)';
    }

    $('c-gold').textContent = engine.gold;
    $('c-chests').textContent = engine.waveChestsCollected.length;
    $('c-summons').textContent = engine.summons.length;

    // 扩格进度
    const lockedLeft = GRID.countMaskCells(engine.bpMask).locked;
    if (lockedLeft === 0) $('c-expand-label').textContent = '背包已满';
    else if (engine.expandPending >= lockedLeft) $('c-expand-label').textContent = `可扩充 ${engine.expandPending} (额度已足)`;
    else $('c-expand-label').textContent = `可扩充 ${engine.expandPending} (${engine.expandProgress}/${10 + 2 * engine.expandEarned})`;

    const stashRelics = engine.stashItems.filter((x) => DATA.ITEMS[x.defId].category === 'relic').length;
    $('c-stash-summary').textContent = `暂存 ${engine.stashItems.length} 件（遗物生效×${stashRelics}）`;

    // Boss 血条
    const boss = engine.enemies.find((e) => e.rank === 'boss' && !e.dead);
    if (boss) {
      $('boss-bar').hidden = false;
      $('boss-bar-name').textContent = `☠ ${boss.name}`;
      $('boss-bar-hp').textContent = `${Math.max(0, Math.round(boss.hp))} / ${boss.maxHp}`;
      $('boss-bar-fill').style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    } else {
      $('boss-bar').hidden = true;
    }

    // 中央传送门互动提示按钮（仅在 64px 交互圈内且门可用时显示）
    const inPortal = Math.hypot(engine.player.x - engine.PORTAL_X, engine.player.y - engine.PORTAL_Y) <= engine.PORTAL_RADIUS;
    const pBtn = $('btn-portal-interact');
    const keyLabel = (SaveManager.settings.keys.interact || 'KeyF').replace('Key', '');
    if (inPortal && engine.portalState === 'summon_ready') {
      pBtn.hidden = false;
      pBtn.textContent = `[${keyLabel}] 召唤首领`;
      pBtn.className = 'btn btn-danger portal-btn';
    } else if (inPortal && engine.portalState === 'portal_open') {
      pBtn.hidden = false;
      pBtn.textContent = `[${keyLabel}] 进入传送门`;
      pBtn.className = 'btn btn-gold portal-btn';
    } else {
      pBtn.hidden = true;
    }

    // 充能槽栈与队列
    $('c-slots-head').textContent = `⚡ 充能槽 常驻${engine.permSlots.length} 临时${engine.tempSlots.length}`;
    renderSchoolBadges($('c-school-bonds'));
    renderSlotStack($('c-slot-stack'));
    renderQueueStrip($('c-wait-queue'));

    if (engine.rechargingZone.length) {
      $('c-recharge-wrap').hidden = false;
      $('c-recharge-queue').innerHTML = engine.rechargingZone
        .map((r) => {
          const c = engine.getSkillByUid(r.uid);
          const d = c && SKILLS_DATA.SKILLS[c.skillId];
          return `<span class="q-pill" style="--tier-c:#38bdf8;">${d ? d.icon + d.name : ''} ${r.remaining.toFixed(1)}s</span>`;
        })
        .join('');
    } else {
      $('c-recharge-wrap').hidden = true;
    }

    // 底部按钮状态
    $('btn-autopilot').textContent = `自动走位 ${engine.autopilot ? '开' : '关'}`;
    $('btn-autopilot').classList.toggle('btn-active', engine.autopilot);
    $('btn-speed').textContent = `⏩ ${engine.speedMult}×`;
    $('btn-combat-mute').textContent = SaveManager.settings.muted ? '🔇' : '🔊';
  }

  $('btn-portal-interact').onclick = (e) => {
    e.stopPropagation();
    engine.requestPortalInteract();
  };
  $('btn-autopilot').onclick = () => { engine.autopilot = !engine.autopilot; updateCombatDynamicHUD(); };
  $('btn-speed').onclick = () => {
    engine.speedMult = engine.speedMult === 1 ? 1.5 : engine.speedMult === 1.5 ? 2 : 1;
    updateCombatDynamicHUD();
  };
  $('btn-combat-mute').onclick = () => {
    SaveManager.settings.muted = !SaveManager.settings.muted;
    SaveManager.saveSettings();
    updateCombatDynamicHUD();
  };
  $('btn-combat-hero').onclick = () => openCharacterStatsModal(true);
  $('btn-combat-stats').onclick = () => openTelemetryModal(true);
  $('btn-c-inspect-gems').onclick = () => openGemBondsInspectModal(true);
  $('btn-combat-pause').onclick = () => openPauseMenu(true);

  // 战场浮动摇杆（指针按下画布拖动随时接管）
  let joyOrigin = null;
  const touchStick = $('touch-stick');
  canvas.addEventListener('pointerdown', (e) => {
    if (currentScene !== 'combat' || engine.paused || joyOrigin || e.button !== 0) return;
    joyOrigin = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    if (touchInput) {
      const rect = $('canvas-wrap').getBoundingClientRect();
      touchStick.style.left = e.clientX - rect.left + 'px';
      touchStick.style.top = e.clientY - rect.top + 'px';
      touchStick.firstElementChild.style.transform = '';
      touchStick.hidden = false;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!joyOrigin || joyOrigin.pointerId !== e.pointerId) return;
    const dx = e.clientX - joyOrigin.x;
    const dy = e.clientY - joyOrigin.y;
    const d = Math.hypot(dx, dy);
    engine.input.joyX = d > 8 ? dx / Math.max(d, 40) : 0;
    engine.input.joyY = d > 8 ? dy / Math.max(d, 40) : 0;
    if (!touchStick.hidden) {
      touchStick.firstElementChild.style.transform = `translate(${engine.input.joyX * 28}px, ${engine.input.joyY * 28}px)`;
    }
  });
  function clearJoy() {
    joyOrigin = null;
    engine.input.joyX = engine.input.joyY = 0;
    touchStick.hidden = true;
  }
  function clearMovement() {
    engine.input.up = engine.input.down = engine.input.left = engine.input.right = false;
    engine.input.interactFresh = false;
    clearJoy();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, e => {
      if (joyOrigin && joyOrigin.pointerId === e.pointerId) clearJoy();
    });
  }
  window.addEventListener('resize', clearJoy);

  // ==================== 8. 波间整备与持物拖拽系统 (Doc 18 §3) ====================
  function renderInterwaveAll() {
    if (currentScene !== 'interwave') return;
    const isFinalLoot = engine.phase === 'final_loot';

    // 顶栏信息与 interwaveBaseHp 防刷血预览 (Doc 14 §5.2 & 18 §5.1)
    const previewHp = Math.min(engine.interwaveBaseHp, engine.stats.maxHp);
    $('iw-title').textContent = isFinalLoot ? '🏆 终局整备' : `第 ${engine.wave} 关整备`;
    $('iw-hp-pill').textContent = `♥ ${previewHp}/${engine.stats.maxHp}` + (previewHp < engine.interwaveBaseHp ? ` (基准 ${engine.interwaveBaseHp})` : engine.lastInterwaveHeal > 0 ? ` (+${engine.lastInterwaveHeal})` : '');
    $('iw-shield-pill').textContent = `🛡 下关 +${Math.round(engine.stats.initShield)}`;
    $('iw-gold-pill').textContent = `💰 ${engine.gold}`;

    $('btn-iw-loot').textContent = `🎁 战利品 (${engine.lootList.length})`;
    $('btn-iw-loot').classList.toggle('btn-gold', engine.lootList.length > 0);

    // 扩格按钮
    const lockedLeft = GRID.countMaskCells(engine.bpMask).locked;
    const expBtn = $('btn-iw-expand');
    expBtn.disabled = isFinalLoot || engine.expandPending <= 0 || lockedLeft === 0;
    expBtn.textContent = expandMode ? `✓ 正在选格 (${engine.expandPending})` : `＋ 扩充背包 (${engine.expandPending})`;
    expBtn.classList.toggle('btn-active', expandMode);

    $('btn-iw-undo').disabled = engine.undoStack.length === 0;
    $('btn-iw-redo').disabled = engine.redoStack.length === 0;

    // 背包网格
    renderGridContainer({
      el: $('iw-bp-grid'),
      cols: GRID.BP_COLS,
      rows: GRID.BP_ROWS,
      mask: engine.bpMask,
      items: engine.bpItems,
      zone: 'bp',
      readonly: false,
      expandActive: expandMode,
      onCellClick: (x, y) => handleGridCellClick('bp', x, y),
      onItemMouseDown: (inst, e) => handleGridItemClick('bp', inst, e),
      onItemRightClick: (inst, e) => handleGridItemRightClick('bp', inst, e),
    });

    // 侧面 3 槽宝石
    renderGemRail($('iw-gem-rail'), false);
    const activeGemBonds = engine.derived.gemsRes.activeBonds;
    $('iw-gem-bonds-mini').innerHTML = activeGemBonds.length
      ? activeGemBonds.map((b) => `<div>✦ ${b.name}</div>`).join('')
      : '<span style="color:#64748b;">0 组激活</span>';

    // 固定格暂存区
    $('iw-stash-head').textContent = `📦 固定格暂存区 (${engine.stashCols}×${engine.stashRows})`;
    renderGridContainer({
      el: $('iw-stash-grid'),
      cols: engine.stashCols,
      rows: engine.stashRows,
      mask: null,
      items: engine.stashItems,
      zone: 'stash',
      readonly: false,
      onCellClick: (x, y) => handleGridCellClick('stash', x, y),
      onItemMouseDown: (inst, e) => handleGridItemClick('stash', inst, e),
      onItemRightClick: (inst, e) => handleGridItemRightClick('stash', inst, e),
    });

    // 充能槽与队列预览
    renderSchoolBadges($('iw-school-bonds'));
    renderSlotStack($('iw-slot-preview'));
    renderQueueStrip($('iw-queue-preview'));

    // 货箱、书架、秘境和回收
    const hasEvent = !!(engine.secretEvent && !isFinalLoot);
    $('tab-iw-event').hidden = !hasEvent;
    if (hasEvent) {
      $('tab-iw-event').textContent = engine.secretEvent.resolved ? '秘境 ✓' : '秘境';
    }
    document.querySelectorAll('[data-iw-tab]').forEach((b) => b.classList.toggle('active', b.dataset.iwTab === iwTab));
    $('iw-pane-crate').hidden = iwTab !== 'crate';
    $('iw-pane-books').hidden = iwTab !== 'books';
    $('iw-pane-event').hidden = iwTab !== 'event';
    $('btn-iw-reroll').hidden = iwTab !== 'crate';

    // 商人货箱
    const rerollCost = engine.getRerollCost();
    $('btn-iw-reroll').textContent = rerollCost === 0 ? `刷新 免费×${engine.freeRerollsLeft}` : `刷新 ${rerollCost}金`;
    $('btn-iw-reroll').disabled = isFinalLoot || engine.gold < rerollCost;
    renderGridContainer({
      el: $('iw-shop-grid'),
      cols: GRID.SHOP_COLS,
      rows: GRID.SHOP_ROWS,
      mask: null,
      items: isFinalLoot ? [] : engine.merchantOffers,
      zone: 'shop',
      readonly: isFinalLoot,
      saleCells: engine.merchantSaleCells,
      onItemMouseDown: (offer, e) => handleShopOfferClick(offer, e),
      onItemRightClick: (offer) => { engine.toggleOfferLock(offer.offerId); renderInterwaveAll(); },
    });

    // 回收区提示
    const rz = $('iw-recycle-zone');
    const canSell = held && (held.source === 'bp' || held.source === 'stash');
    rz.hidden = iwTab !== 'recycle' && !canSell;
    if (canSell) {
      const sellVal = Math.floor((held.inst.paidPrice || 0) * (engine.stats.shopSellRatio || 0.6));
      rz.classList.add('hot');
      rz.textContent = `♻️ 点击此处出售【${DATA.ITEMS[held.defId].name}】：实收 +${sellVal} 金`;
    } else {
      rz.classList.remove('hot');
      rz.textContent = `♻️ 商人回收区：拿起自有物品后点击此处，按实付价 ${Math.round((engine.stats.shopSellRatio || 0.6) * 100)}% 折现回收`;
    }

    // 五阶书架
    const bList = $('iw-books-list');
    bList.innerHTML = '';
    DATA.SKILL_BOOKS.forEach((bk, idx) => {
      const info = engine.getSkillBookInfo(idx);
      const row = document.createElement('div');
      row.className = 'book-row';
      row.style.borderColor = bk.color;
      row.innerHTML = `
        <div>
          <strong style="color:${bk.color};">📘 ${bk.name}</strong>
          <span class="mini-chip">剩余 ${info.remain} / ${info.cap}</span>
        </div>
        <button class="btn btn-sm ${info.remain > 0 && engine.gold >= info.price ? 'btn-gold' : ''}" ${isFinalLoot || info.remain <= 0 || engine.gold < info.price ? 'disabled' : ''}>
          ${info.remain <= 0 ? '已售罄' : engine.gold < info.price ? `差 ${info.price - engine.gold} 金` : `购买 ${info.price} 金`}
        </button>
      `;
      row.querySelector('button').onclick = () => {
        const res = engine.buySkillBook(idx);
        if (res.ok) {
          showToast(`📘 开启${bk.label}阶盲盒获得：${res.gained.join('、')}`);
          renderInterwaveAll();
        } else showToast(res.reason);
      };
      bList.appendChild(row);
    });

    // 秘境事件
    if (hasEvent) renderSecretEventPane();

    // 底部合成提示与开战按钮
    const cp = GRID.findCraftPreviews(engine.bpItems);
    const hint = touchInput
      ? '点物品查看详情，拿起后点目标格放置。金格商品半价。'
      : '提示：星辉穿云弓 + 磨晶片共边 → 裂光星弓；双星短刃 + 折光棱镜(催化) → 星刃流光';
    $('iw-craft-hint').textContent = cp.ready.length
      ? `✨ 过关后自动合成：${cp.ready.map((r) => r.recipe.name).join('、')}（${touchInput ? '点物品' : 'Alt+右键'}可锁定）`
      : hint;
    $('btn-iw-start').textContent = isFinalLoot ? '🏆 前往通关胜利结算' : `▶ 开始第 ${engine.wave + 1} 关`;
  }

  // ==================== 持物拿起、落位、单件交换、旋转与取消 ====================
  function updateHeldUI() {
    const ghost = $('cursor-ghost');
    const bar = $('held-action-bar');
    const lootOv = $('loot-overlay');
    if (held) bar.parentElement.dataset.held = held.source;
    else delete bar.parentElement.dataset.held;
    if (held && bar.hidden) document.querySelector('.inventory-col').scrollTop = 0;
    if (!held) {
      ghost.hidden = true;
      bar.hidden = true;
      lootOv.classList.remove('retreat');
      return;
    }
    const def = DATA.ITEMS[held.defId];
    const sh = GRID.getRotatedShape(def, held.rot);
    ghost.hidden = touchInput;
    ghost.innerHTML = `${def.icon} <b>${def.name}</b> (${sh.w}×${sh.h}) · [R]旋转 [Esc]退回`;
    bar.hidden = false;
    $('held-bar-name').textContent = `${def.icon} ${def.name} · ${sh.w}×${sh.h}`;
    if (!lootOv.hidden && held.source === 'loot') {
      lootOv.classList.add('retreat');
    }
  }

  function rotateHeld(delta) {
    if (!held) return;
    held.rot = (held.rot + delta + 4) % 4;
    updateHeldUI();
  }

  function cancelHeldItem() {
    if (!held) return;
    // 若进行了整串交换尚未落定，严格一步回滚至交换前原布局 (Doc 18 §3.1)
    if (held.origStateSnapshot) {
      const snap = JSON.parse(held.origStateSnapshot);
      engine.bpItems = snap.bpItems;
      engine.stashItems = snap.stashItems;
      engine.syncInterwaveSlots();
      engine.recalcStats();
    }
    held = null;
    updateHeldUI();
    if (currentScene === 'interwave') {
      renderInterwaveAll();
      if (lootVisible) renderLootOverlay();
    }
  }

  function handleGridCellClick(zone, gx, gy) {
    // 扩格模式
    if (zone === 'bp' && expandMode && !held) {
      if (engine.expandCell(gx, gy)) {
        if (engine.expandPending <= 0) expandMode = false;
        renderInterwaveAll();
      }
      return;
    }
    if (!held) return;
    attemptPlaceHeldAt(zone, gx, gy);
  }

  function quickStash(inst, zone) {
    const def = DATA.ITEMS[inst.defId];
    const fit = GRID.findFirstFit(def, engine.stashCols, engine.stashRows, null, engine.stashItems);
    if (!fit) { showToast('暂存区空间不足'); Audio.error(); return; }
    if (zone === 'shop') {
      const res = engine.buyMerchantOffer(inst.offerId, 'stash', fit.x, fit.y, fit.rot);
      if (res.ok) showToast(`已购入【${def.name}】至暂存区 (-${res.price} 金)`);
      else { showToast(res.reason); Audio.error(); }
    } else {
      engine.pushUndoSnapshot();
      engine.removeItemInstance(inst.instanceId, 'bp');
      inst.x = fit.x; inst.y = fit.y; inst.rot = fit.rot;
      engine.stashItems.push(inst);
      engine.syncInterwaveSlots();
      engine.recalcStats();
    }
    renderInterwaveAll();
  }

  function pickUpItem(inst, zone) {
    expandMode = false;
    held = { source: zone, defId: inst.defId, rot: inst.rot || 0 };
    if (zone === 'shop') {
      held.offerId = inst.offerId;
    } else {
      held.inst = inst;
      held.origStateSnapshot = JSON.stringify({ bpItems: engine.bpItems, stashItems: engine.stashItems });
    }
    updateHeldUI();
    renderInterwaveAll();
  }

  function handleGridItemClick(zone, inst, e) {
    if (expandMode) { expandMode = false; renderInterwaveAll(); return; }
    const def = DATA.ITEMS[inst.defId];

    // 未持物时
    if (!held) {
      // Ctrl+左键：快捷移入暂存区 (Doc 18 §3.1)
      if (e.ctrlKey && zone === 'bp') return quickStash(inst, zone);

      // 删牌消耗品：未拖拽点击直接打开使用界面 (或可先弹窗确认“使用 / 移动”)
      if (def.category === 'consumable' && def.removalKind) {
        openRemovalConsumableModal(inst, zone);
        return;
      }

      // 拿起自有物品
      return pickUpItem(inst, zone);
    }

    // 持物状态下点击另一个物品：
    // ① 同款宝石融合
    if (DATA.ITEMS[held.defId].category === 'gem' && def.category === 'gem' && (held.source === 'bp' || held.source === 'stash')) {
      if (held.inst.instanceId === inst.instanceId) { cancelHeldItem(); return; }
      const res = engine.fuseGridGems(inst, held.inst, held.source);
      if (res.ok) {
        held = null;
        updateHeldUI();
        showToast(`💎 宝石融合成功！当前 Lv.${res.newLevel}`);
        renderInterwaveAll();
        return;
      }
    }

    // ② 尝试落位/单件交换到该物品坐标
    attemptPlaceHeldAt(zone, inst.x, inst.y);
  }

  function toggleCraftLock(inst) {
    inst.craftLocked = !inst.craftLocked;
    showToast(`${DATA.ITEMS[inst.defId].name}：${inst.craftLocked ? '🔒 合成已锁定' : '🔓 合成锁已解除'}`);
    renderInterwaveAll();
  }

  function handleGridItemRightClick(zone, inst, e) {
    if (held) {
      rotateHeld(1);
      return;
    }
    // Alt + 右键切换合成锁 (Doc 18 §3.1)
    if (e.altKey) return toggleCraftLock(inst);
    // 右键未持物时直接旋转就地测试或拿起
    const def = DATA.ITEMS[inst.defId];
    const nextRot = ((inst.rot || 0) + 1) % 4;
    const arr = zone === 'stash' ? engine.stashItems : engine.bpItems;
    const cols = zone === 'stash' ? engine.stashCols : GRID.BP_COLS;
    const rows = zone === 'stash' ? engine.stashRows : GRID.BP_ROWS;
    const mask = zone === 'stash' ? null : engine.bpMask;
    const chk = GRID.checkPlacement(def, inst.x, inst.y, nextRot, cols, rows, mask, arr, inst.instanceId);
    if (chk.ok) {
      engine.pushUndoSnapshot();
      inst.rot = nextRot;
      engine.recalcStats();
      renderInterwaveAll();
    } else {
      showToast('原地旋转空间不足，请先左键拿起再按 R 旋转');
    }
  }

  function handleShopOfferClick(offer, e) {
    if (held) { cancelHeldItem(); return; }
    if (expandMode) { expandMode = false; renderInterwaveAll(); return; }
    // Ctrl + 左键快捷购入暂存区
    if (e.ctrlKey) return quickStash(offer, 'shop');
    pickUpItem(offer, 'shop');
  }

  function attemptPlaceHeldAt(targetZone, gx, gy) {
    const def = DATA.ITEMS[held.defId];

    // 1. 货箱商品直购
    if (held.source === 'shop') {
      const res = engine.buyMerchantOffer(held.offerId, targetZone, gx, gy, held.rot);
      if (res.ok) {
        held = null;
        updateHeldUI();
        showToast(`购入【${def.name}】(-${res.price} 金)`);
        renderInterwaveAll();
      } else {
        showToast(res.reason);
        Audio.error();
      }
      return;
    }

    // 2. 战利品列表待领物品落位
    if (held.source === 'loot') {
      const res = engine.placeLootItem(held.rowId, targetZone, gx, gy, held.rot);
      if (res.ok) {
        held = null;
        updateHeldUI();
        showToast(`已领取并放入【${def.name}】`);
        renderInterwaveAll();
        renderLootOverlay();
      } else {
        showToast(res.reason);
        Audio.error();
      }
      return;
    }

    // 3. 自有物品移动或单件交换
    const arr = targetZone === 'stash' ? engine.stashItems : engine.bpItems;
    const cols = targetZone === 'stash' ? engine.stashCols : GRID.BP_COLS;
    const rows = targetZone === 'stash' ? engine.stashRows : GRID.BP_ROWS;
    const mask = targetZone === 'stash' ? null : engine.bpMask;

    // 槽位上限校验（从暂存区移入背包的槽位模块）
    if (targetZone === 'bp' && held.source === 'stash' && def.category === 'slotModule' && engine.permSlots.length >= 6) {
      showToast('常驻槽上限为 6，请先卸下其他槽位模块');
      Audio.error();
      return;
    }

    const chk = GRID.checkPlacement(def, gx, gy, held.rot, cols, rows, mask, arr, held.inst.instanceId);
    if (chk.ok) {
      if (!held.isSwapping) engine.pushUndoSnapshot();
      engine.removeItemInstance(held.inst.instanceId, held.source);
      held.inst.x = gx;
      held.inst.y = gy;
      held.inst.rot = held.rot;
      arr.push(held.inst);
      held = null;
      engine.syncInterwaveSlots();
      engine.recalcStats();
      updateHeldUI();
      renderInterwaveAll();
    } else if (chk.canSwap) {
      // 琥珀框单件交换拿起！保留 origStateSnapshot 供 Esc 整串回滚 (Doc 18 §3.1)
      const swapped = chk.overlapped[0];
      if (!held.isSwapping) engine.pushUndoSnapshot();
      engine.removeItemInstance(held.inst.instanceId, held.source);
      engine.removeItemInstance(swapped.instanceId, targetZone);
      held.inst.x = gx;
      held.inst.y = gy;
      held.inst.rot = held.rot;
      arr.push(held.inst);
      // 被替换物抓到手上继续安置
      held = {
        source: targetZone,
        defId: swapped.defId,
        rot: swapped.rot || 0,
        inst: swapped,
        isSwapping: true,
        origStateSnapshot: held.origStateSnapshot,
      };
      engine.syncInterwaveSlots();
      engine.recalcStats();
      updateHeldUI();
      renderInterwaveAll();
    } else {
      showToast(chk.reason);
      Audio.error();
    }
  }

  $('iw-recycle-zone').onclick = () => {
    if (!held || (held.source !== 'bp' && held.source !== 'stash')) return;
    const res = engine.sellItem(held.inst.instanceId, held.source);
    if (res.ok) {
      showToast(`♻️ 已出售【${DATA.ITEMS[held.defId].name}】+${res.refund} 金`);
      held = null;
      updateHeldUI();
      renderInterwaveAll();
    }
  };

  $('btn-held-rot').onclick = () => rotateHeld(1);
  $('btn-held-cancel').onclick = cancelHeldItem;

  // 删牌消耗品使用弹窗 (Doc 04 §4.4 & 18 §3.2)
  function openRemovalConsumableModal(inst, zone) {
    const def = DATA.ITEMS[inst.defId];
    const res = engine.getRemovalCandidates(inst);
    if (!res.ok) { showToast(res.reason); Audio.error(); return; }

    const html = `
      <p style="font-size:12.5px;color:var(--mute);">
        ${res.mode === 'random' ? '残缺遗忘卷轴已锁定以下 3 张候选（关闭重开不重抽），点击 1 张永久删除：' : '真名剥离秘典：从全部非衍生持有牌中精准自选 1 张永久移除：'}
      </p>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${res.candidates.map((c) => {
          const sk = SKILLS_DATA.SKILLS[c.skillId];
          const tm = SKILLS_DATA.TIER_META[sk.tier];
          // 预览删除后羁绊是否降重
          const afterList = engine.ownedSkills.filter((x) => x.uid !== c.uid);
          const beforeBonds = engine.derived.schoolBonds.levels;
          const afterBonds = GRID.resolveSchoolBonds(afterList).levels;
          let warn = '';
          if (afterBonds.aegis < beforeBonds.aegis) warn = `⚠️ 星盾羁绊将降为 ${afterBonds.aegis} 重`;
          if (afterBonds.summon < beforeBonds.summon) warn = `⚠️ 灵契羁绊将降为 ${afterBonds.summon} 重`;
          return `
            <div class="book-row" style="border-color:${tm.border};">
              <div>
                <strong>${sk.icon} ${sk.name}</strong> <span class="mini-chip">${SKILLS_DATA.SCHOOLS[sk.school].name}·${tm.name}</span>
                <div style="font-size:11.5px;color:var(--mute);">${sk.desc}</div>
                ${warn ? `<div style="font-size:11px;color:#fb7185;">${warn}</div>` : ''}
              </div>
              <button class="btn btn-sm btn-danger" data-rem-uid="${c.uid}">永久删除</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
    openModal(
      `${def.icon} 使用 ${def.name}`,
      html,
      [
        {
          text: '改为拿起移动此道具',
          onClick: () => pickUpItem(inst, zone),
        },
        { text: '暂不使用' },
      ],
      (body) => {
        body.querySelectorAll('[data-rem-uid]').forEach((btn) => {
          btn.onclick = () => {
            const r = engine.confirmUseRemovalItem(inst.instanceId, zone, btn.dataset.remUid);
            if (r.ok) {
              closeModal();
              showToast('🔥 已永久移除所选技能！');
              renderInterwaveAll();
            }
          };
        });
      }
    );
  }

  // ==================== 9. 杀戮尖塔式过关战利品列表 (Doc 14 §4.2 & 18 §3.4) ====================
  function renderLootOverlay() {
    const ov = $('loot-overlay');
    if (!lootVisible || (currentScene !== 'interwave')) {
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    const isFinal = engine.phase === 'final_loot';
    $('loot-title').textContent = isFinal ? '🏆 末关战利品' : `🎁 第 ${engine.wave} 关战利品`;
    $('loot-final-footer').hidden = !isFinal;

    const listEl = $('loot-list');
    listEl.innerHTML = '';

    if (!engine.lootList.length) {
      listEl.innerHTML = '<div style="text-align:center;color:var(--mute);padding:18px;">本波战利品已全部领取完毕！点击右上隐藏列表继续整理背包。</div>';
      return;
    }

    for (const row of engine.lootList) {
      const box = document.createElement('div');
      box.className = 'loot-row';

      if (row.kind === 'skillDraft') {
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <strong style="color:var(--gold);">✦ 免费技能三选一（独立个体 · 入队尾）</strong>
            <div style="display:flex;gap:6px;">
              ${engine.draftRerollsLeft > 0 ? `<button class="btn btn-sm btn-purple" data-reroll-draft="${row.rowId}">🎲 重随 (余${engine.draftRerollsLeft})</button>` : ''}
              <button class="btn btn-sm btn-gold" data-skip-draft="${row.rowId}">💰 跳过 (+${row.skipGold} 金)</button>
            </div>
          </div>
          <div class="draft-3-grid">
            ${row.choices.map((sid) => {
              const sk = SKILLS_DATA.SKILLS[sid];
              const tm = SKILLS_DATA.TIER_META[sk.tier];
              const sc = SKILLS_DATA.SCHOOLS[sk.school];
              return `
                <div class="skill-choice-card" style="--tier-c:${tm.border};" data-pick-skill="${row.rowId}:${sid}">
                  <div style="display:flex;justify-content:space-between;">
                    <span>${sk.icon} <b>${sk.name}</b></span>
                    <span class="mini-chip" style="color:${sc.color};">${sc.name}·${tm.name}</span>
                  </div>
                  <div style="font-size:10.5px;color:#93c5fd;">耗能 ${sk.energyCost}${sk.kind === 'charge' ? ` · 冷却 ${sk.rechargeSec}s` : ''}</div>
                  <div style="font-size:11px;color:var(--mute);">${sk.desc}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (row.kind === 'chest' && !row.opened) {
        const name = row.chestType === 'relic' ? '👑 遗物宝箱' : '📦 道具宝箱';
        const canAfford = engine.gold >= row.cost;
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <strong>${name}</strong> <span class="mini-chip">当前幸运 ${Math.round(engine.stats.luck)}</span>
              <div style="font-size:11px;color:var(--mute);">可先隐藏列表装上幸运装备或卖旧货凑钱后再开启</div>
            </div>
            <button class="btn btn-sm ${canAfford ? 'btn-gold' : ''}" ${!canAfford ? 'disabled' : ''} data-open-chest="${row.rowId}">
              ${canAfford ? `开启 (${row.cost} 金)` : `金币不足 (${row.cost} 金)`}
            </button>
          </div>
        `;
      } else if (row.kind === 'chest' && row.opened && row.choices) {
        // 秘宝罗盘三选一子面板
        box.innerHTML = `
          <strong style="color:#38bdf8;">🧭 宝箱三选一（已付费 · 请任选 1 件）</strong>
          <div class="draft-3-grid">
            ${row.choices.map((defId) => {
              const d = DATA.ITEMS[defId];
              return `
                <div class="skill-choice-card" style="--tier-c:${d.color};" data-choose-chest="${row.rowId}:${defId}">
                  <strong>${d.icon} ${d.name}</strong>
                  <div style="font-size:11px;color:var(--mute);">${d.desc}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (row.claimedItem) {
        const d = DATA.ITEMS[row.claimedItem.defId];
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <strong style="color:${d.color};">${d.icon} ${d.name}</strong>
              <span class="mini-chip">${row.kind === 'chest' ? '已付费 · 待放入' : row.label || '免费待领'}</span>
              <div style="font-size:11px;color:var(--mute);">${d.desc}</div>
            </div>
            <button class="btn btn-sm btn-gold" data-grab-loot="${row.rowId}">✋ 点击抓起放入网格</button>
          </div>
        `;
      }

      listEl.appendChild(box);
    }

    // 绑定列表按钮事件
    listEl.querySelectorAll('[data-pick-skill]').forEach((el) => {
      el.onclick = () => {
        const [rid, sid] = el.dataset.pickSkill.split(':');
        engine.pickLootDraftSkill(rid, sid);
        showToast(`获得技能【${SKILLS_DATA.SKILLS[sid].name}】！`);
        renderInterwaveAll();
        renderLootOverlay();
      };
    });
    listEl.querySelectorAll('[data-skip-draft]').forEach((el) => {
      el.onclick = () => {
        engine.skipLootDraft(el.dataset.skipDraft);
        showToast('💰 已跳过选卡，赏金立即入账！');
        renderInterwaveAll();
        renderLootOverlay();
      };
    });
    listEl.querySelectorAll('[data-reroll-draft]').forEach((el) => {
      el.onclick = () => {
        engine.rerollLootDraft(el.dataset.rerollDraft);
        renderLootOverlay();
      };
    });
    listEl.querySelectorAll('[data-open-chest]').forEach((el) => {
      el.onclick = () => {
        const r = engine.openLootChest(el.dataset.openChest);
        if (!r.ok) { showToast(r.reason); Audio.error(); }
        renderInterwaveAll();
        renderLootOverlay();
      };
    });
    listEl.querySelectorAll('[data-choose-chest]').forEach((el) => {
      el.onclick = () => {
        const [rid, defId] = el.dataset.chooseChest.split(':');
        engine.chooseLootChestItem(rid, defId);
        renderLootOverlay();
      };
    });
    listEl.querySelectorAll('[data-grab-loot]').forEach((el) => {
      el.onclick = () => {
        const row = engine.lootList.find((r) => r.rowId === el.dataset.grabLoot);
        if (!row || !row.claimedItem) return;
        held = { source: 'loot', rowId: row.rowId, defId: row.claimedItem.defId, rot: 0 };
        updateHeldUI();
      };
    });
  }

  $('btn-loot-hide').onclick = () => { lootVisible = false; renderLootOverlay(); };
  $('btn-iw-loot').onclick = () => { lootVisible = !lootVisible; renderLootOverlay(); };
  $('btn-loot-to-victory').onclick = () => {
    lootVisible = false;
    $('loot-overlay').hidden = true;
    engine.phase = 'settled';
    showScene('result');
  };

  // ==================== 10. 三类星界秘境事件 UI (Doc 14 §6 & 18 §3.3) ====================
  function renderSecretEventPane() {
    const ev = engine.secretEvent;
    const body = $('iw-event-body');
    if (!ev) return;
    if (ev.resolved) {
      body.innerHTML = '<div style="padding:18px;text-align:center;color:#4ade80;">✦ 本关星界秘境事件已结清。</div>';
      return;
    }

    if (ev.type === 'altar') {
      const slotsHtml = engine.permSlots.map((ps) => {
        const pal = DATA.SLOT_PALETTE[ps.badgeIdx % 6];
        const curIns = ps.inscriptionId ? DATA.REALM_INSCRIPTIONS.find((x) => x.id === ps.inscriptionId).name : '未铭刻';
        return `<option value="${ps.slotId}">${pal.badge} 号常驻槽（当前：${curIns}）</option>`;
      }).join('');
      body.innerHTML = `
        <h3 style="margin:0 0 6px;color:var(--gold);">✦ 秘境铭刻祭坛（常驻槽附魔）</h3>
        <div style="font-size:12px;color:var(--mute);margin-bottom:10px;">任选 1 张正负面铭刻挂载至常驻槽（临时栏不可挂载；覆盖旧秘境铭刻）。</div>
        <div style="margin-bottom:10px;">
          目标常驻槽：<select id="sel-altar-slot" class="btn btn-sm">${slotsHtml}</select>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${ev.inscriptionIds.map((iid) => {
            const ins = DATA.REALM_INSCRIPTIONS.find((x) => x.id === iid);
            return `
              <div class="book-row">
                <div>
                  <strong style="color:var(--gold);">${ins.name}</strong>
                  <div style="font-size:11.5px;color:#86efac;">＋ ${ins.pos}</div>
                  <div style="font-size:11.5px;color:#fda4af;">－ ${ins.neg}</div>
                </div>
                <button class="btn btn-sm btn-gold" data-pick-ins="${iid}">铭刻至此槽</button>
              </div>
            `;
          }).join('')}
        </div>
        <button class="btn btn-sm" style="margin-top:10px;" id="btn-ev-leave">离开秘境</button>
      `;
      body.querySelectorAll('[data-pick-ins]').forEach((b) => {
        b.onclick = () => {
          const slotId = $('sel-altar-slot').value;
          if (engine.resolveRealmAltar(b.dataset.pickIns, slotId)) {
            showToast('✦ 秘境铭刻成功挂载！');
            renderInterwaveAll();
          }
        };
      });
    } else if (ev.type === 'scroll') {
      const resSk = SKILLS_DATA.SKILLS[ev.resonanceSkillId];
      const costHp = Math.round(engine.interwaveBaseHp * 0.25);
      const afterHp = Math.max(1, engine.interwaveBaseHp - costHp);
      const lowCards = engine.ownedSkills.filter((c) => {
        const d = SKILLS_DATA.SKILLS[c.skillId];
        return d.kind !== 'derived' && d.tier <= 2;
      });
      const nonDerivedCnt = engine.ownedSkills.filter((c) => SKILLS_DATA.SKILLS[c.skillId].kind !== 'derived').length;

      body.innerHTML = `
        <h3 style="margin:0 0 6px;color:var(--gold);">📜 星界残卷拓印</h3>
        <div class="book-row">
          <div>
            <strong>① 流派共鸣</strong>
            <div style="font-size:11.5px;color:var(--mute);">免费获得：${resSk.icon} <b>${resSk.name}</b>（${resSk.desc}）</div>
          </div>
          <button class="btn btn-sm btn-gold" id="btn-ev-res">领取</button>
        </div>
        <div class="book-row">
          <div>
            <strong>② 燃血求法</strong>
            <div style="font-size:11.5px;color:#fda4af;">扣除基准生命 25%（${engine.interwaveBaseHp} → ${afterHp} HP），从高阶三选一获卡</div>
          </div>
          <button class="btn btn-sm btn-danger" id="btn-ev-blood">${ev.bloodPaid ? '已献祭 · 请选卡' : '献祭生命'}</button>
        </div>
        ${ev.bloodPaid ? `<div class="draft-3-grid" style="margin-bottom:8px;">
          ${ev.bloodChoices.map((sid) => {
            const sk = SKILLS_DATA.SKILLS[sid];
            return `<div class="skill-choice-card" style="--tier-c:${SKILLS_DATA.TIER_META[sk.tier].border};" data-ev-bpick="${sid}"><b>${sk.icon} ${sk.name}</b><div style="font-size:11px;color:var(--mute);">${sk.desc}</div></div>`;
          }).join('')}
        </div>` : ''}
        <div class="book-row">
          <div>
            <strong>③ 等价易卷</strong>
            <div style="font-size:11.5px;color:var(--mute);">交出 1 张白/绿非衍生牌，换 1 张高一阶新牌（不增加商店删牌涨价）</div>
            ${lowCards.length && nonDerivedCnt > 1 ? `<select id="sel-ev-trade" class="btn btn-sm" style="margin-top:4px;">${lowCards.map((c) => `<option value="${c.uid}">${SKILLS_DATA.SKILLS[c.skillId].name}</option>`).join('')}</select>` : ''}
          </div>
          <button class="btn btn-sm btn-purple" id="btn-ev-trade" ${!lowCards.length || nonDerivedCnt <= 1 ? 'disabled' : ''}>等价易卷</button>
        </div>
        <button class="btn btn-sm" style="margin-top:8px;" id="btn-ev-leave">离开秘境</button>
      `;
      $('btn-ev-res').onclick = () => { engine.resolveRealmScrollResonance(); showToast(`获得【${resSk.name}】`); renderInterwaveAll(); };
      $('btn-ev-blood').onclick = () => { if (!ev.bloodPaid) { engine.payRealmScrollBlood(); renderInterwaveAll(); } };
      body.querySelectorAll('[data-ev-bpick]').forEach((el) => {
        el.onclick = () => {
          engine.pickRealmScrollBlood(el.dataset.evBpick);
          showToast(`燃血求法获得【${SKILLS_DATA.SKILLS[el.dataset.evBpick].name}】！`);
          renderInterwaveAll();
        };
      });
      $('btn-ev-trade').onclick = () => {
        const uid = $('sel-ev-trade').value;
        const gained = engine.resolveRealmScrollTrade(uid);
        if (gained) { showToast(`等价易卷换得【${gained.name}】！`); renderInterwaveAll(); }
      };
    } else if (ev.type === 'gem') {
      const filledSockets = engine.gemSockets.map((g, i) => ({ g, i })).filter((x) => x.g);
      const giftDef = DATA.GEMS[ev.giftGemId];
      body.innerHTML = `
        <h3 style="margin:0 0 6px;color:var(--gold);">💎 晶匣解离台（特殊宝石摘除）</h3>
        <div class="book-row">
          <div>
            <strong>① 无损解离</strong>
            <div style="font-size:11.5px;color:var(--mute);">完整摘下 1 颗已镶嵌宝石（保留全部总经验与等级）退回网格。满仓自动拦截不吞石。</div>
              ${filledSockets.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
              ${filledSockets.map(({ g, i }) => {
                const gd = DATA.GEMS[g.defId];
                const gi = DATA.getGemLevelInfo(g.totalExp);
                return `<button class="btn btn-sm btn-gold" data-ext-sock="${i}">摘除槽${i + 1}: ${gd.icon}${gd.short} Lv${gi.level}</button>`;
              }).join('')}
            </div>` : '<div style="font-size:11px;color:#64748b;margin-top:4px;">当前三槽全空，请选择下方晶簇馈赠</div>'}
          </div>
        </div>
        <div class="book-row">
          <div>
            <strong>② 晶簇馈赠</strong>
            <div style="font-size:11.5px;color:var(--mute);">免费获得 1 颗 1 级 ${giftDef.icon} <b>${giftDef.name}</b></div>
          </div>
          <button class="btn btn-sm btn-purple" id="btn-ev-gift">领取晶石</button>
        </div>
        <button class="btn btn-sm" style="margin-top:8px;" id="btn-ev-leave">离开秘境</button>
      `;
      body.querySelectorAll('[data-ext-sock]').forEach((b) => {
        b.onclick = () => {
          const res = engine.resolveRealmGemExtract(+b.dataset.extSock);
          if (res.ok) { showToast('💎 宝石已无损解离至网格！'); renderInterwaveAll(); }
          else { showToast(res.reason); Audio.error(); }
        };
      });
      $('btn-ev-gift').onclick = () => { engine.resolveRealmGemGift(); showToast(`获得 ${giftDef.name}！`); renderInterwaveAll(); };
    }

    const leaveBtn = $('btn-ev-leave');
    if (leaveBtn) leaveBtn.onclick = () => { ev.resolved = true; renderInterwaveAll(); };
  }

  // 波间顶栏与底栏按钮
  document.querySelectorAll('[data-iw-tab]').forEach((b) => {
    b.onclick = () => {
      iwTab = b.dataset.iwTab;
      document.querySelector('.merchant-col').scrollTop = 0;
      renderInterwaveAll();
    };
  });
  $('btn-iw-expand').onclick = () => {
    if (held) cancelHeldItem();
    expandMode = !expandMode;
    renderInterwaveAll();
  };
  $('btn-iw-undo').onclick = () => { if (engine.undoLayout()) renderInterwaveAll(); };
  $('btn-iw-redo').onclick = () => { if (engine.redoLayout()) renderInterwaveAll(); };
  $('btn-iw-reroll').onclick = () => {
    const r = engine.rerollMerchantCrate();
    if (!r.ok) { showToast(r.reason); Audio.error(); }
    renderInterwaveAll();
  };
  $('btn-iw-codex').onclick = () => { codexReturnScene = 'interwave'; showScene('codex'); };
  $('btn-iw-stats').onclick = () => openCharacterStatsModal(false);
  $('btn-iw-menu').onclick = () => openPauseMenu(false);

  // 开战两段式拦截校验 (Doc 18 §3.4)
  $('btn-iw-start').onclick = () => {
    if (engine.phase === 'final_loot') {
      lootVisible = false;
      $('loot-overlay').hidden = true;
      engine.phase = 'settled';
      showScene('result');
      return;
    }
    if (held) { showToast('请先放下或取消手中物品'); Audio.error(); return; }
    const val = engine.validateStartNextWave();
    if (!val.ok) {
      openModal('开战校验未通过', `<div class="banner-err">${val.errors.join('<br>')}</div>`, [{ text: '返回调整', cls: 'btn-gold' }]);
      Audio.error();
      return;
    }
    if (val.totalLoot > 0) {
      const warnLines = [];
      if (val.paidUnclaimed > 0) warnLines.push(`<div class="banner-err">⚠️ 尚有 <b>${val.paidUnclaimed}</b> 件已付费开出但未放入网格的物品！</div>`);
      if (val.otherLoot > 0) warnLines.push(`<p>尚有 <b>${val.otherLoot}</b> 项未处理的免费技能选卡或未开启宝箱。</p>`);
      openModal(
        '尚有未领取的过关战利品',
        warnLines.join('') + '<p style="font-size:12px;color:var(--mute);">过关战利品列表不跨波保留。</p>',
        [
          { text: '返回战利品列表', cls: 'btn-gold', onClick: () => { lootVisible = true; renderLootOverlay(); } },
          { text: `放弃剩余项并开始第 ${engine.wave + 1} 关`, cls: 'btn-danger', onClick: () => engine.commitAndStartNextWave() },
        ]
      );
      return;
    }
    engine.commitAndStartNextWave();
  };

  // ==================== 11. 角色属性、战斗统计、宝石羁绊与暂停/设置弹窗 ====================
  // 参考 beibao.html：属性页每一条属性严格占一行，统计页使用顶栏数字 + 占比条形图 + 逐行构筑属性
  function buildCharacterStatsHtml() {
    const st = engine.stats;
    const base = DATA.BASE_CHARACTER_STATS;
    const bd = (engine.derived && engine.derived.breakdown) || {};
    const hero = DATA.HEROES.find((h) => h.id === engine.heroId);

    const makeStatRow = (key, extraSub, customVal) => {
      const meta = STAT_DISPLAY_META[key];
      if (!meta) return '';
      const val = st[key] || 0;
      const baseVal = base[key] || 0;
      const diff = val - baseVal;
      const lowerIsBetter = key === 'slotEnergyCostPct' || key === 'shopItemPricePct' || key === 'skillBookPricePct';
      let valCls = '';
      if (Math.abs(diff) > 1e-4) {
        valCls = (lowerIsBetter ? diff < 0 : diff > 0) ? 'pos' : 'neg';
      } else if (Math.abs(val) < 1e-4) {
        valCls = 'dim';
      }
      return renderAttrRow(meta.name, customVal != null ? customVal : meta.fmt(val), {
        sub: extraSub || '',
        valCls,
        title: buildBreakdownTooltip(bd, key),
      });
    };

    const appendNonZero = (rows, keys) => {
      keys.forEach((k) => {
        const val = st[k] || 0;
        const baseVal = base[k] || 0;
        if (Math.abs(val - baseVal) > 1e-4 || (baseVal === 0 && Math.abs(val) > 1e-4)) {
          rows.push(makeStatRow(k));
        }
      });
    };

    // 1. 生存与防御
    const physDr = Math.round((1 - GRID.hyperbolicDefMult(st.armor)) * 100);
    const magDr = Math.round((1 - GRID.hyperbolicDefMult(st.magicResist)) * 100);
    const survRows = [
      renderAttrRow('当前生命', `${Math.max(0, Math.round(engine.hp))} / ${st.maxHp}`, {
        valCls: engine.hp < st.maxHp * 0.4 ? 'neg' : '',
        title: buildBreakdownTooltip(bd, 'maxHp'),
      }),
      makeStatRow('maxHp'),
      renderAttrRow('当前护盾', `${Math.round(engine.shield)}`, { valCls: engine.shield > 0 ? 'pos' : 'dim' }),
      makeStatRow('initShield'),
      makeStatRow('hpRegen'),
      makeStatRow('armor', st.armor !== 0 ? `物理减伤 ${physDr}%` : ''),
      makeStatRow('magicResist', st.magicResist !== 0 ? `法术减伤 ${magDr}%` : ''),
      makeStatRow('dodgePct', '上限 60%'),
      makeStatRow('damageReductionPct', '上限 75%'),
    ];
    appendNonZero(survRows, ['blockFlat', 'lifeOnHit', 'lifeOnKill', 'lifeOnCast', 'lifestealPct', 'shieldGainPct', 'thornsFlat', 'thornsArmorScale', 'invulnDuration']);

    // 2. 输出与暴击
    const offRows = [
      makeStatRow('attackPower'),
      makeStatRow('spellPower'),
      makeStatRow('critRatePct'),
      makeStatRow('critDmgPct'),
      makeStatRow('allDmgPct'),
      makeStatRow('weaponDmgPct'),
      makeStatRow('skillDmgPct'),
      makeStatRow('summonDmgPct'),
      makeStatRow('allPenPct'),
    ];
    appendNonZero(offRows, [
      'physDmgPct', 'magicDmgPct', 'trueDmgPct',
      'fireDmgPct', 'frostDmgPct', 'lightningDmgPct', 'venomDmgPct', 'voidDmgPct', 'astralDmgPct',
      'directDmgPct', 'dotDmgPct', 'bleedDmgPct', 'burnDmgPct', 'poisonDmgPct', 'reflectDmgPct',
      'meleeDmgPct', 'projDmgPct', 'aoeDmgPct',
      'mobDmgPct', 'eliteBossDmgPct', 'vsShieldedDmgPct', 'vsDebuffedDmgPct', 'executeDmgPct',
      'physPenFlat', 'physPenPct', 'magicPenFlat', 'magicPenPct',
    ]);

    // 3. 充能与冷却
    const cdSample = GRID.calcDualCooldown(2.0, st.cdFlatReduce, st.cdHastePct);
    const chargeRows = [
      makeStatRow('attackCharge'),
      makeStatRow('autoCharge'),
      makeStatRow('cdFlatReduce'),
      makeStatRow('cdHastePct'),
      makeStatRow('weaponHastePct'),
      renderAttrRow('冷却换算示例', `${cdSample.tFinal.toFixed(2)} 秒`, {
        sub: '基础 2.00 秒',
        valCls: cdSample.tFinal < 2.0 ? 'pos' : cdSample.tFinal > 2.0 ? 'neg' : '',
        title: GRID.formatCooldownFormula(cdSample),
      }),
    ];
    appendNonZero(chargeRows, ['skillRechargeHastePct', 'slotEnergyCostPct', 'multicastChancePct', 'statusDurationPct', 'statusPotencyPct', 'triggerBudgetBonus']);

    // 4. 机动与召唤
    const utilRows = [
      makeStatRow('moveSpeed'),
      makeStatRow('pickupRadius'),
    ];
    appendNonZero(utilRows, ['attackRangePct', 'areaSizePct', 'projCountBonus', 'pierceBonus', 'bounceBonus', 'projSpeedPct', 'knockbackForcePct', 'maxSummonCapBonus', 'summonDurationPct', 'summonInheritMultPct', 'summonToughnessPct']);

    // 5. 经济与幸运
    const ecoRows = [
      makeStatRow('luck'),
      makeStatRow('goldGainPct'),
      makeStatRow('shopSellRatio'),
    ];
    appendNonZero(ecoRows, ['skipDraftGoldFlat', 'interestRatePct', 'freeRerollsPerWave', 'shopItemPricePct', 'merchantSaleCellChancePct', 'skillBookPricePct']);

    const soulNames = engine.soulIds.map((sid) => {
      const sh = DATA.HEROES.find((x) => x.id === sid);
      return sh ? `${sh.icon}${sh.shortName}` : '';
    }).filter(Boolean).join(' + ');

    return `
      <div class="beibao-details" style="margin-top:4px;margin-bottom:8px;">
        <p>代行者：<b>${hero ? `${hero.icon} ${hero.name}` : engine.heroId}</b>${soulNames ? ` · 魂印 <b>${soulNames}</b>` : ''}</p>
        <p>双维冷却公式：<b>${GRID.formatCooldownFormula(cdSample)}</b></p>
      </div>
      ${renderAttrSection('生存与防御', survRows, touchInput ? '点属性查看加成来源' : '悬停单行可查看加成来源')}
      ${renderAttrSection('输出与暴击', offRows)}
      ${renderAttrSection('充能与冷却', chargeRows)}
      ${renderAttrSection('机动与召唤', utilRows)}
      ${renderAttrSection('经济与幸运', ecoRows)}
    `;
  }

  function buildTelemetryHtml(scope) {
    const tel = scope === 'wave' ? engine.waveTelemetry : engine.telemetry;
    const dmgArr = Object.values(tel.dmgBySource).sort((a, b) => b.dmg - a.dmg);
    const totalDmg = dmgArr.reduce((s, x) => s + x.dmg, 0);
    const dps = tel.combatSec > 0 ? totalDmg / Math.max(1, tel.combatSec) : 0;
    const castArr = Object.values(tel.skillCasts || {});
    const totalCasts = castArr.reduce((s, x) => s + (x.casts || 0), 0);
    const totalEchoes = castArr.reduce((s, x) => s + (x.echoes || 0), 0);

    const wArr = Object.values(tel.weaponStats).sort((a, b) => b.chargeGen - a.chargeGen);
    const totalCharge = wArr.reduce((s, x) => s + (x.chargeGen || 0), 0) + (tel.autoChargeGen || 0) + (tel.chainChargeGen || 0);

    const dmgMeters = dmgArr.length
      ? dmgArr.slice(0, 12).map((d) => {
          const pct = totalDmg > 0 ? Math.round((d.dmg * 100) / totalDmg) : 0;
          return `<div class="meter-row"><span class="m-name" title="${d.name}">${d.name}</span><div class="m-track"><i class="m-fill" style="width:${pct}%"></i></div><b class="m-val">${formatCompactNum(d.dmg)} (${pct}%)</b></div>`;
        }).join('')
      : '<div class="beibao-details"><p>开战后将在这里记录各项伤害占比。</p></div>';

    const chargeEntries = wArr.map((w) => ({
      name: w.name,
      val: w.chargeGen || 0,
      sub: `出手 ${w.attacks} · 点火 ${w.triggers}`,
    }));
    if (tel.autoChargeGen > 0.5) chargeEntries.push({ name: '自动充能', val: tel.autoChargeGen, sub: '' });
    if (tel.chainChargeGen > 0.5) chargeEntries.push({ name: '连锁回充', val: tel.chainChargeGen, sub: '' });

    const chargeMeters = chargeEntries.length
      ? chargeEntries.map((c) => {
          const pct = totalCharge > 0 ? Math.round((c.val * 100) / totalCharge) : 0;
          return `<div class="meter-row" title="${c.sub}"><span class="m-name">${c.name}</span><div class="m-track"><i class="m-fill charge" style="width:${pct}%"></i></div><b class="m-val">${formatCompactNum(c.val)} (${pct}%)</b></div>`;
        }).join('')
      : '<div class="beibao-details"><p>命中怪物时，武器会为所有活跃槽位同步充能。</p></div>';

    const st = engine.stats;
    const summaryRows = [
      renderAttrRow('攻击充能', `+${st.attackCharge.toFixed(1)} / 命中`),
      renderAttrRow('自动充能', `+${st.autoCharge.toFixed(2)} / 秒`),
      renderAttrRow('全局冷却加速', `${st.cdHastePct >= 0 ? '+' : ''}${Math.round(st.cdHastePct * 100)}%`),
      renderAttrRow('固定冷却减免', `${st.cdFlatReduce.toFixed(2)} 秒`),
      renderAttrRow('最大生命', `${st.maxHp}`),
      renderAttrRow('移动速度', `${Math.round(st.moveSpeed)} px/s`),
    ];

    return `
      <div class="tab-bar" style="margin-bottom:6px;">
        <button class="tab-btn ${scope === 'wave' ? 'active' : ''}" data-tel-sc="wave">本关统计</button>
        <button class="tab-btn ${scope === 'run' ? 'active' : ''}" data-tel-sc="run">本局累计</button>
        <span class="meta-pill" style="margin-left:auto;font-size:11.5px;">战斗计时 ${fmtTime(tel.combatSec)}</span>
      </div>
      <div class="figures-bar">
        <div>每秒伤害<b>${formatCompactNum(dps)}</b></div>
        <div>总伤害<b>${formatCompactNum(totalDmg)}</b></div>
        <div>施法<b>${totalCasts}</b></div>
        <div>回响<b>${totalEchoes}</b></div>
      </div>
      <div class="attr-sec-title"><span>${scope === 'wave' ? '本关伤害占比' : '本局伤害占比'}</span></div>
      ${dmgMeters}
      <div class="attr-sec-title"><span>充能产电占比</span></div>
      ${chargeMeters}
      ${renderAttrSection('当前核心构筑', summaryRows)}
    `;
  }

  function openStatsAndTelemetryModal(fromCombat, initialTab) {
    let activeTab = initialTab || 'attrs';
    let scope = fromCombat ? 'wave' : 'run';

    const buildWrapper = () => `
      <div class="tab-bar" style="margin-bottom:10px;">
        <button class="tab-btn ${activeTab === 'attrs' ? 'active' : ''}" data-st-tab="attrs">📋 角色属性</button>
        <button class="tab-btn ${activeTab === 'telemetry' ? 'active' : ''}" data-st-tab="telemetry">📊 战斗统计</button>
      </div>
      <div id="stats-modal-pane">
        ${activeTab === 'attrs' ? buildCharacterStatsHtml() : buildTelemetryHtml(scope)}
      </div>
    `;

    const titleText = () => {
      const baseTitle = activeTab === 'attrs' ? '角色属性详情' : '战斗统计';
      return fromCombat ? `${baseTitle}（战斗已暂停）` : baseTitle;
    };

    openModal(
      titleText(),
      buildWrapper(),
      [{ text: fromCombat ? '继续战斗' : '关闭', cls: 'btn-gold' }],
      (body) => {
        const bind = () => {
          body.querySelectorAll('[data-st-tab]').forEach((b) => {
            b.onclick = () => {
              activeTab = b.dataset.stTab;
              $('modal-title').textContent = titleText();
              body.innerHTML = buildWrapper();
              body.scrollTop = 0;
              bind();
            };
          });
          body.querySelectorAll('[data-tel-sc]').forEach((b) => {
            b.onclick = () => {
              scope = b.dataset.telSc;
              body.innerHTML = buildWrapper();
              bind();
            };
          });
        };
        bind();
      },
      { compact: true }
    );
  }

  function openCharacterStatsModal(fromCombat) {
    openStatsAndTelemetryModal(fromCombat, 'attrs');
  }

  function openTelemetryModal(fromCombat) {
    openStatsAndTelemetryModal(fromCombat, 'telemetry');
  }

  function openGemBondsInspectModal(fromCombat) {
    const gr = engine.derived.gemsRes;
    const gemNames = {};
    Object.values(DATA.GEMS).forEach((g) => (gemNames[g.gemKey] = g.short));
    const lvSummary = Object.entries(gr.levelsByType).map(([k, v]) => `${gemNames[k]} Lv.${v}`).join(' · ') || '三槽均空';
    const activeIds = new Set(gr.activeBonds.map((b) => b.id));
    const html = `
      <div class="meta-pill" style="margin-bottom:10px;">三槽合计等级：${lvSummary}</div>
      ${DATA.GEM_BONDS.map((b) => {
        const on = activeIds.has(b.id);
        const reqStr = Object.entries(b.req).map(([k, lv]) => `${gemNames[k]} ${gr.levelsByType[k] || 0}/${lv}`).join(' + ');
        return `<div class="book-row" style="border-color:${on ? '#4ade80' : '#334155'};">
          <div><strong style="color:${on ? '#4ade80' : 'var(--ivory)'};">${b.id} ${b.name} ${on ? '✓已激活' : ''}</strong> <span class="mini-chip">${reqStr}</span><div style="font-size:11.5px;color:var(--mute);">${b.desc}</div></div>
        </div>`;
      }).join('')}
    `;
    openModal(fromCombat ? '💎 侧面三槽与 23 组宝石羁绊（已暂停）' : '💎 三槽宝石羁绊进度', html, [{ text: '关闭', cls: 'btn-gold' }]);
  }

  // 暂停与双出口退出菜单 (Doc 17 §2.2 & 18 §6.1)
  function openPauseMenu(fromCombat) {
    const tempLeaveHint =
      engine.clearedWaves === 0
        ? '第 1 关尚未完成，暂离将不保留本局进度（0 星尘）'
        : `保留第 ${engine.clearedWaves} 关刚结束时的存档（本波整备或当前战斗不保存）`;
    const abandonWarn =
      engine.clearedWaves === 0 && engine.totalValidKills < 15
        ? '当前未通过第 1 关且有效击杀不足 15，放弃将结算 0 星尘且不可恢复。'
        : '立即结束本局并按已过关进度结算秘仪星尘，存档将终结且不可恢复。';

    openModal(
      fromCombat ? '⏸ 战斗已暂停' : '☰ 整备菜单',
      `
        <div style="display:flex;flex-direction:column;gap:10px;">
          <button class="btn btn-gold" id="pm-resume">${fromCombat ? '▶ 继续战斗' : '▶ 返回波间整备'}</button>
          <button class="btn" id="pm-settings">⚙️ 音画与操控设置</button>
          <div class="book-row" style="margin:0;">
            <div>
              <strong>🏠 暂离回主菜单</strong>
              <div style="font-size:11.5px;color:var(--mute);">${tempLeaveHint}</div>
            </div>
            <button class="btn btn-sm" id="pm-temp-leave">暂离</button>
          </div>
          <div class="book-row" style="margin:0;border-color:#fb7185;">
            <div>
              <strong style="color:#fda4af;">🏳️ 放弃本局并结算</strong>
              <div style="font-size:11.5px;color:var(--mute);">${abandonWarn}</div>
            </div>
            <button class="btn btn-sm btn-danger" id="pm-abandon">放弃并结算</button>
          </div>
        </div>
      `,
      [],
      (body) => {
        body.querySelector('#pm-resume').onclick = closeModal;
        body.querySelector('#pm-settings').onclick = () => { closeModal(); openSettingsModal(false); };
        body.querySelector('#pm-temp-leave').onclick = () => {
          closeModal();
          engine.phase = 'idle';
          showScene('menu');
        };
        body.querySelector('#pm-abandon').onclick = () => {
          closeModal();
          openModal(
            '确认放弃本局并结算？',
            `<div class="banner-err">${abandonWarn}</div>`,
            [
              { text: '取消', cls: 'btn-gold' },
              { text: '确认放弃并结算', cls: 'btn-danger', onClick: () => engine.finishRun('abandoned', false) },
            ],
            null, { returnToPause: true }
          );
        };
      }
    );
  }

  // 设置面板 (仅主菜单打开时显示“重置生涯”！Doc 18 §4.3)
  function openSettingsModal(isFromMainMenu) {
    const s = SaveManager.settings;
    const html = `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div class="stat-kv">
          <span>静音开关</span>
          <label><input type="checkbox" id="set-muted" ${s.muted ? 'checked' : ''}/> 静音</label>
        </div>
        <div class="stat-kv">
          <span>伤害跳字密度</span>
          <select id="set-dmg-den" class="btn btn-sm">
            <option value="full" ${s.dmgNumberDensity === 'full' ? 'selected' : ''}>完整跳字</option>
            <option value="compact" ${s.dmgNumberDensity === 'compact' ? 'selected' : ''}>精简直伤</option>
            <option value="critOnly" ${s.dmgNumberDensity === 'critOnly' ? 'selected' : ''}>仅暴击与首领</option>
          </select>
        </div>
        <div class="stat-kv">
          <span>屏幕震动</span>
          <label><input type="checkbox" id="set-shake" ${s.screenShake ? 'checked' : ''}/> 开启</label>
        </div>
        <div class="stat-kv">
          <span>调试开关（16 §4.1：一键解锁全魂印/全难度/全代行者）</span>
          <label><input type="checkbox" id="set-dev-all" ${s.devUnlockAll ? 'checked' : ''}/> 启用</label>
        </div>
        <div class="book-row">
          <div><strong>💾 H5 存档导入导出 (.astral.json)</strong><div style="font-size:11px;color:var(--mute);">支持备份与复现当前唯一存档</div></div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm btn-gold" id="set-export">导出</button>
            <button class="btn btn-sm" id="set-import">导入</button>
          </div>
        </div>
        ${isFromMainMenu ? `
          <div class="book-row" style="border-color:#fb7185;">
            <div><strong style="color:#fda4af;">⚠️ 开启全新生涯（重置全部存档）</strong><div style="font-size:11px;color:var(--mute);">永久清空星尘、星盘、解锁、历史战报与当前残局</div></div>
            <button class="btn btn-sm btn-danger" id="set-reset-career">重置生涯</button>
          </div>
        ` : ''}
      </div>
    `;
    openModal('⚙️ 设置与存档管理', html, [{ text: '保存并关闭', cls: 'btn-gold' }], (body) => {
      body.querySelector('#set-muted').onchange = (e) => { s.muted = e.target.checked; SaveManager.saveSettings(); };
      body.querySelector('#set-dmg-den').onchange = (e) => { s.dmgNumberDensity = e.target.value; SaveManager.saveSettings(); };
      body.querySelector('#set-shake').onchange = (e) => { s.screenShake = e.target.checked; SaveManager.saveSettings(); };
      body.querySelector('#set-dev-all').onchange = (e) => { s.devUnlockAll = e.target.checked; SaveManager.saveSettings(); showToast(s.devUnlockAll ? '已启用调试全解锁' : '已关闭调试全解锁'); };
      body.querySelector('#set-export').onclick = () => {
        const blob = new Blob([SaveManager.exportBundle()], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `astral_reliquary_${Date.now()}.astral.json`;
        a.click();
        showToast('存档包已导出');
      };
      body.querySelector('#set-import').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json';
        inp.onchange = () => {
          const f = inp.files[0];
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            try {
              SaveManager.importBundle(rd.result);
              showToast('存档导入成功！');
              closeModal();
              renderMenu();
            } catch (err) {
              showToast('导入失败：' + err.message);
            }
          };
          rd.readAsText(f);
        };
        inp.click();
      };
      const resetBtn = body.querySelector('#set-reset-career');
      if (resetBtn) {
        resetBtn.onclick = () => {
          closeModal();
          openModal(
            '二次确认：重置全部生涯进度？',
            '<div class="banner-err">此操作将永久清空秘仪星尘、星盘、已解锁代行者、成就与残局，无法撤销！</div>',
            [
              { text: '取消', cls: 'btn-gold' },
              {
                text: '确认重置生涯',
                cls: 'btn-danger',
                onClick: () => {
                  SaveManager.resetEntireCareer();
                  showToast('已重置为全新生涯');
                  renderMenu();
                },
              },
            ]
          );
        };
      }
    }, { returnToPause: !isFromMainMenu });
  }

  // ==================== 12. 终局结算页 (Doc 14 §7 & 16 §2) ====================
  function renderResult() {
    const r = engine.lastSettlementReport;
    if (!r) return;
    const hero = DATA.HEROES.find((h) => h.id === r.heroId);
    $('res-title').textContent =
      r.outcome === 'victory' ? '🏆 星界试炼通关胜利！' :
      r.outcome === 'abandoned' ? '🏳️ 本局已主动放弃并结算' : '💀 代行者阵亡 · 试炼终结';
    $('res-seed').textContent = `种子：${r.seed}`;

    const d = r.dust;
    const resRows = [
      renderAttrRow('出战阵容', `${hero.shortName}${r.souls.length ? ' + ' + r.souls.map((s) => DATA.HEROES.find((h) => h.id === s).shortName).join(' + ') : ''}`),
      renderAttrRow('挑战模式', `${r.mode} 关模式`),
      renderAttrRow('开局难度', `难度 ${r.difficulty}${r.whiteboard ? '（纯白板）' : ''}`),
      renderAttrRow('通过关数', `${r.clearedWaves} 关`),
      renderAttrRow('战斗时长', fmtTime(r.combatTimeSec)),
      renderAttrRow('有效击杀', `${r.validKills}`),
      renderAttrRow('精英击杀', `${r.eliteKills}`),
      renderAttrRow('首领击杀', `${r.bossKills}`),
    ];
    $('res-body').innerHTML = `
      <div class="attr-list" style="margin-bottom:12px;">${resRows.join('')}</div>
      ${r.deathCause ? `<div class="banner-err">终局原因：${r.deathCause}</div>` : ''}
      <div class="side-card" style="margin-bottom:12px;">
        <div class="side-card-head"><span>✨ 秘仪星尘五项核算明细</span><strong style="font-size:16px;color:var(--gold);">+${d.total} 星尘</strong></div>
        ${d.blocked ? `<div style="color:#fde68a;">${d.reason}</div>` : `
          <div style="font-size:12.5px;line-height:1.8;">
            ① 关卡推进分：<b>+${d.wavePts}</b> &nbsp;|&nbsp;
            ② 讨伐表现分：首领 <b>+${d.bossPts}</b> + 精英/特殊 <b>+${d.eliteSpecialPts}</b> + 清剿 <b>+${d.mobPts}</b> &nbsp;|&nbsp;
            ③ 通关奖：<b>+${d.clearPts}</b><br>
            ④ 开局难度倍率：<b>×${d.diffMult}</b> &nbsp;|&nbsp;
            ⑤ 首通一次性奖：<b>+${d.firstBonus}</b>
          </div>
        `}
      </div>
      ${r.newUnlocks && r.newUnlocks.length ? `<div class="banner-warn">🎉 新解锁：${r.newUnlocks.join(' · ')}</div>` : ''}
      <div style="font-size:12px;color:var(--mute);">最终持有技能 (${r.finalSkills.length})：${r.finalSkills.map((id) => SKILLS_DATA.SKILLS[id].name).join('、')}</div>
    `;
  }

  $('btn-res-retry').onclick = () => {
    const r = engine.lastSettlementReport;
    engine.startNewRun({ heroId: r.heroId, soulIds: r.souls, mode: r.mode, difficulty: r.difficulty, isSandbox: r.isSandbox });
  };
  $('btn-res-prep').onclick = () => showScene('prep');
  $('btn-res-menu').onclick = () => showScene('menu');

  // ==================== 13. 全局键盘、滚轮与失焦保护 (Doc 18 §4) ====================
  window.addEventListener('pointermove', (e) => {
    if (held && e.pointerType === 'mouse') {
      const g = $('cursor-ghost');
      g.hidden = false;
      g.style.left = e.clientX + 16 + 'px';
      g.style.top = e.clientY + 14 + 'px';
    }
  });

  window.addEventListener('wheel', (e) => {
    if (held && currentScene === 'interwave' && !modalStack.length) {
      e.preventDefault();
      rotateHeld(e.deltaY > 0 ? 1 : -1);
    }
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    // 严格防长按误触 (!e.repeat) (Doc 18 §2.1)
    if (e.code === 'Escape') {
      if (held) { cancelHeldItem(); return; }
      if (modalStack.length > 0) { closeModal(); return; }
      if (lootVisible && currentScene === 'interwave') { lootVisible = false; renderLootOverlay(); return; }
      if (currentScene === 'combat') { openPauseMenu(true); return; }
      if (currentScene === 'interwave') { openPauseMenu(false); return; }
      if (['disk', 'vault', 'codex', 'prep'].includes(currentScene)) { showScene('menu'); return; }
      return;
    }

    if (currentScene === 'interwave') {
      if (modalStack.length) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        lootVisible = !lootVisible;
        renderLootOverlay();
        return;
      }
      if (held && (e.code === 'KeyR' || e.code === 'KeyE')) { e.preventDefault(); rotateHeld(1); return; }
      if (held && e.code === 'KeyQ') { e.preventDefault(); rotateHeld(-1); return; }
      if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); if (engine.undoLayout()) renderInterwaveAll(); return; }
      if (e.ctrlKey && e.code === 'KeyY') { e.preventDefault(); if (engine.redoLayout()) renderInterwaveAll(); return; }
      return;
    }

    if (currentScene === 'combat') {
      if (engine.paused && e.code !== (SaveManager.settings.keys.pause || 'Space')) return;
      if (e.code === 'KeyW' || e.code === 'ArrowUp') engine.input.up = true;
      if (e.code === 'KeyS' || e.code === 'ArrowDown') engine.input.down = true;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') engine.input.left = true;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') engine.input.right = true;

      if (!e.repeat && e.code === (SaveManager.settings.keys.interact || 'KeyF')) {
        engine.requestPortalInteract();
      }
      if (!e.repeat && e.code === (SaveManager.settings.keys.pause || 'Space')) {
        e.preventDefault();
        if (modalStack.length > 0) closeModal();
        else openPauseMenu(true);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyW' || e.code === 'ArrowUp') engine.input.up = false;
    if (e.code === 'KeyS' || e.code === 'ArrowDown') engine.input.down = false;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') engine.input.left = false;
    if (e.code === 'KeyD' || e.code === 'ArrowRight') engine.input.right = false;
  });

  // 切后台 / 窗口失焦强制暂停并清空移动输入 (Doc 18 §4.1)
  const onFocusLost = () => {
    clearMovement();
    if (held) cancelHeldItem();
    if (currentScene === 'combat' && !engine.paused) {
      openPauseMenu(true);
    } else if (currentScene === 'combat' && modalStack.length && !$('pm-resume')) {
      // 检视途中切走，回来后关闭检视仍需主动点击继续。
      modalStack[modalStack.length - 1].returnToPause = true;
    }
  };
  window.addEventListener('blur', onFocusLost);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onFocusLost();
  });

  // ==================== 14. 主渲染与固定步长循环 ====================
  let lastFrame = performance.now();
  let hudAccum = 0;

  function mainLoop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (currentScene === 'combat' && engine.phase === 'combat') {
      engine.step(dt);
      renderer.render(engine, now / 1000);
      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        updateCombatDynamicHUD();
      }
    }
    requestAnimationFrame(mainLoop);
  }

  // 启动进入主菜单
  showScene('menu');
  requestAnimationFrame(mainLoop);

  // 暴露引擎引用供开发/自动化验收脚本检查
  ASTRAL._engine = engine;
  ASTRAL._showScene = showScene;
})(window);

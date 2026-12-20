// 《代号：星界秘匣》完整多场景主控（加载→主菜单→选代行者→战斗+实时背包→波间商店→结算）
(function () {
  'use strict';

  const DATA = window.GAME_DATA;
  const { GameEngine, calcCooldownBreakdown } = window.GAME_ENGINE;
  const { ArenaRenderer } = window.GAME_RENDERER;
  const AUDIO = window.GAME_AUDIO;

  const engine = new GameEngine();
  const canvas = document.getElementById('arena-canvas');
  const renderer = new ArenaRenderer(canvas);

  let currentScene = 'loading';
  let selectedHeroId = DATA.HEROES[0].id;
  let lastRunSandbox = false;
  let hoverLinkedSlotId = null;
  let bannerTimer = 0;

  // 全局手动物品拾取/拖拽状态（战斗背包与商店背包共用同一套严谨状态机）
  let heldItem = null; // { instanceId, defId, rotation, origin, origX, origY, origRot, downX, downY, isDragging }

  const tooltipEl = document.getElementById('tooltip');
  const cursorGhostEl = document.getElementById('cursor-ghost');

  // ==================== 场景切换器 ====================
  const SCENES = {
    loading: document.getElementById('scene-loading'),
    menu: document.getElementById('scene-menu'),
    hero: document.getElementById('scene-hero'),
    combat: document.getElementById('scene-combat'),
    shop: document.getElementById('scene-shop'),
    result: document.getElementById('scene-result'),
  };

  function showScene(name) {
    if (heldItem) returnHeldItemToOrigin();
    hideTooltip();
    currentScene = name;
    Object.entries(SCENES).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
    if (name === 'hero') renderHeroSelect();
    if (name === 'combat') {
      engine.paused = false;
      syncCombatHeader();
      combatBp.syncStructure();
      slotStackUI.syncAll(true);
      renderCombatHUD();
      renderTelemetry();
    }
    if (name === 'shop') {
      renderShopScene();
    }
    if (name === 'result') {
      renderResultScene();
    }
  }

  // ==================== 1. 加载页动画 ====================
  function runLoadingSequence() {
    const fill = document.getElementById('load-bar-fill');
    const status = document.getElementById('load-status');
    const stages = [
      { p: 25, text: '正在校准星界牌轨与双维冷却管线...' },
      { p: 58, text: '正在装载 3 名代行者与 19 张独立秘仪技能...' },
      { p: 86, text: '正在构建 6×5 背包星标与晶石羁绊矩阵...' },
      { p: 100, text: '星界秘匣已就绪 ✦' },
    ];
    let idx = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      showScene('menu');
    };
    SCENES.loading.addEventListener('click', finish, { once: true });

    const tick = () => {
      if (finished) return;
      if (idx < stages.length) {
        fill.style.width = `${stages[idx].p}%`;
        status.textContent = stages[idx].text;
        idx++;
        setTimeout(tick, 270);
      } else {
        setTimeout(finish, 260);
      }
    };
    setTimeout(tick, 120);
  }

  // ==================== 2. 主菜单与玩法说明 ====================
  document.getElementById('btn-menu-start').addEventListener('click', () => showScene('hero'));
  document.getElementById('btn-menu-sandbox').addEventListener('click', () => {
    lastRunSandbox = true;
    engine.resetRun(true, selectedHeroId);
    slotStackUI.reset();
    showScene('combat');
    showBanner('⚡ 沙盒满配第 6 波：可在右侧随时拖放背包物品，过关后进入商店场景');
  });
  const guideModal = document.getElementById('guide-modal');
  document.getElementById('btn-menu-guide').addEventListener('click', () => guideModal.classList.remove('hidden'));
  document.getElementById('btn-guide-close').addEventListener('click', () => guideModal.classList.add('hidden'));
  guideModal.addEventListener('click', (e) => {
    if (e.target === guideModal) guideModal.classList.add('hidden');
  });

  // ==================== 3. 代行者选择页 ====================
  document.getElementById('btn-hero-back').addEventListener('click', () => showScene('menu'));
  document.getElementById('btn-hero-confirm').addEventListener('click', () => {
    lastRunSandbox = false;
    engine.resetRun(false, selectedHeroId);
    slotStackUI.reset();
    showScene('combat');
    showBanner(`✦ 第 1 波：${DATA.WAVES[0].title}（WASD 手动 / 默认自动走位）`);
  });

  function renderHeroSelect() {
    const wrap = document.getElementById('hero-cards');
    wrap.innerHTML = '';
    for (const h of DATA.HEROES) {
      const card = document.createElement('div');
      card.className = `hero-card ${h.id === selectedHeroId ? 'selected' : ''}`;
      card.style.setProperty('--hero-color', h.color);

      const gridCellsHtml = h.gridMask.flat()
        .map((v) => `<div class="mini-cell ${v ? 'on' : ''}"></div>`)
        .join('');

      const traitsHtml = h.traits.map((t) => {
        const neg = t.value < 0;
        return `<div class="${neg ? 'tt-line-neg' : 'tt-line-pos'}">• ${t.text}</div>`;
      }).join('');

      const gearNames = h.starterItems.map((s) => `${DATA.ITEMS[s.defId].icon}${DATA.ITEMS[s.defId].name}`).join(' · ');
      const skillNames = h.starterSkills.map((id) => `${DATA.SKILLS[id].icon}${DATA.SKILLS[id].name}`).join(' → ');

      card.innerHTML = `
        <div class="hero-head">
          <div class="hero-avatar">${h.icon}</div>
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-role">${h.title}</div>
          </div>
        </div>
        <div class="hero-desc">${h.desc}</div>
        <div class="hero-traits">${traitsHtml}</div>
        <div style="display:flex;align-items:center;gap:12px;">
          <div>
            <div style="font-size:10px;color:#94a3b8;margin-bottom:3px;">初始背包形状</div>
            <div class="mini-grid-preview">${gridCellsHtml}</div>
          </div>
          <div style="font-size:11px;color:#cbd5e1;line-height:1.5;">
            <div><span style="color:#94a3b8">武装：</span>${gearNames}</div>
            <div style="margin-top:3px;"><span style="color:#94a3b8">队列：</span>${skillNames}</div>
          </div>
        </div>
      `;
      card.addEventListener('click', () => {
        selectedHeroId = h.id;
        renderHeroSelect();
      });
      wrap.appendChild(card);
    }
  }

  // ==================== Tooltip 与公共格式工具 ====================
  function showTooltip(html, clientX, clientY) {
    tooltipEl.innerHTML = html;
    tooltipEl.classList.remove('hidden');
    const pad = 14;
    let left = clientX + pad;
    let top = clientY + pad;
    const rect = tooltipEl.getBoundingClientRect();
    if (left + rect.width > window.innerWidth - 10) left = clientX - rect.width - pad;
    if (top + rect.height > window.innerHeight - 10) top = clientY - rect.height - pad;
    tooltipEl.style.left = `${Math.max(8, left)}px`;
    tooltipEl.style.top = `${Math.max(8, top)}px`;
  }

  function hideTooltip() {
    tooltipEl.classList.add('hidden');
  }

  function isNegativeMod(m) {
    if (m.stat === 'disableAutoCharge' || m.stat === 'slotSelfHpCostPct') return true;
    if (m.stat === 'slotEnergyCostPct' || m.stat === 'slotEnergyCostPctGlobal' || m.stat === 'shopRerollCostPct') {
      return m.value > 0;
    }
    return m.value < 0;
  }

  function formatItemTooltip(def, runtime = null) {
    const catLabel = {
      weapon: def.weaponType === 'melee' ? '近战武器' : '远程武器',
      slotModule: '技能槽模块（独立附魔槽）',
      accessory: '功能饰品',
      subGem: '1×1 副晶石',
    }[def.category] || '';

    let html = `<div class="tt-title">${def.icon} ${def.name} <span style="font-size:10px;color:#94a3b8">[${catLabel}]</span></div>`;
    html += `<div style="color:#cbd5e1;margin-bottom:4px;">${def.desc}</div>`;

    for (const m of (def.mods || [])) {
      html += `<div class="${isNegativeMod(m) ? 'tt-line-neg' : 'tt-line-pos'}">• ${m.text}</div>`;
    }
    if (def.slotConfig) {
      html += `<div style="margin-top:4px;color:#e2c275;font-weight:700;">独立槽位附魔（随槽循环）：</div>`;
      for (const m of def.slotConfig.enchantMods) {
        html += `<div class="${isNegativeMod(m) ? 'tt-line-neg' : 'tt-line-pos'}">• ${m.text}</div>`;
      }
    }
    if (def.starMods && def.starMods.length > 0) {
      html += `<div class="tt-stars">${def.starMods.map((m) => `<div>★ ${m.text}</div>`).join('')}</div>`;
    }
    if (runtime && runtime.cdInfo) {
      const c = runtime.cdInfo;
      const hasteSign = c.hastePct >= 0 ? '+' : '';
      html += `<div class="tt-formula">
        <div><b>双维冷却</b>：基础 ${c.baseCd.toFixed(2)}s - 固定 ${c.flatReduce.toFixed(2)}s = ${c.effBase.toFixed(2)}s</div>
        <div>冷却速度 ${hasteSign}${Math.round(c.hastePct * 100)}% (×${c.speedMult.toFixed(2)}) → <b>${c.finalCd.toFixed(2)}s</b></div>
        ${c.extraTriggerExp > 0 ? `<div style="color:#facc15">⚡ 溢出转多发：+${Math.round(c.extraTriggerExp * 100)}% 期望！</div>` : ''}
      </div>`;
    }
    if (def.weapon && runtime) {
      const w = def.weapon;
      const extra = def.weaponType === 'ranged'
        ? `穿透 ${runtime.pierce} · 弹射 ${runtime.bounce} · 弹道 ${w.multishot || 1}`
        : `范围 ${w.range} · 扇角 ${w.arcDeg}° · 击退 ${w.knockback}`;
      html += `<div style="margin-top:4px;color:#94a3b8">${extra} · 单攻限点火 1 技能</div>`;
    }
    if (runtime && runtime.starList && runtime.starList.length > 0) {
      html += `<div class="tt-stars">已生效 ★ 星标：${runtime.starList.map((s) => `${s.sourceName}(${s.mod.text})`).join('、')}</div>`;
    }
    return html;
  }

  function formatSkillTooltip(skillDef, skillInst = null, slot = null) {
    const sc = DATA.SCHOOLS[skillDef.school];
    const kindLabel = skillDef.kind === 'charge'
      ? `充能型（回队 CD ${skillDef.rechargeSeconds}s）`
      : (skillDef.kind === 'derived' ? '衍生型（用完销毁）' : '普通型（释放回队尾）');
    let html = `<div class="tt-title" style="color:${sc.color}">${skillDef.icon} ${skillDef.name} <span style="font-size:10px;color:#94a3b8">[${sc.name} · ${kindLabel}]</span></div>`;
    html += `<div style="color:#e2e8f0;margin-bottom:4px;">${skillDef.desc}</div>`;
    html += `<div style="color:#94a3b8">基础能耗：<b>${skillDef.energyCost}</b> · 可套娃：<b>${skillDef.imitable ? '是' : '否'}</b></div>`;
    if (slot) {
      html += `<div style="margin-top:5px;color:${slot.color};font-weight:700;">所在独立槽：${slot.badge} ${slot.label}（${Math.floor(slot.currentEnergy)} / ${engine.getSlotEnergyCost(slot)}）</div>`;
      for (const { mod } of slot.enchantMods) {
        html += `<div class="${isNegativeMod(mod) ? 'tt-line-neg' : 'tt-line-pos'}">• ${mod.text}</div>`;
      }
    }
    if (skillDef.kind === 'charge') {
      const c = calcCooldownBreakdown(skillDef.rechargeSeconds, engine.stats.cdFlatReduce, engine.stats.cdHastePct);
      html += `<div class="tt-formula">当前实效回队 CD：<b>${c.finalCd.toFixed(2)}s</b></div>`;
    }
    if (skillInst && skillInst.bonusMult > 0) {
      html += `<div class="tt-line-pos">独立击杀成长：+${Math.round(skillInst.bonusMult * 100)}% 伤害</div>`;
    }
    return html;
  }

  // ==================== 左下角极简充能槽栈（Icon + 进度条 + 三段平滑动画） ====================
  const SLOT_PITCH = 48; // 42px 高度 + 6px 间距

  const slotStackUI = {
    wrapEl: document.querySelector('.slots-stack-wrap'),
    stackEl: document.getElementById('hud-slots-stack'),
    ghostsEl: document.getElementById('hud-slots-ghosts'),
    recMiniEl: document.getElementById('hud-recharging-mini'),
    waitMiniEl: document.getElementById('hud-waiting-mini'),
    nodes: new Map(), // slotId -> DOM tile

    reset() {
      this.stackEl.innerHTML = '';
      this.ghostsEl.innerHTML = '';
      this.nodes.clear();
    },

    onSlotCycled(ev) {
      // 1. 在原位置生成“向右渐隐”的幽灵槽位
      const ghost = document.createElement('div');
      ghost.className = 'slot-exit-ghost';
      ghost.style.top = `${ev.firedIndex * SLOT_PITCH}px`;
      ghost.style.setProperty('--slot-color', ev.slotColor);
      ghost.innerHTML = `
        <div class="slot-icon-box">
          <span class="slot-rune-mini">${ev.badge}</span>
          <span>${ev.skillIcon}</span>
        </div>
        <div class="slot-bar-wrap"><div class="slot-bar-fill" style="width:100%"></div></div>
      `;
      this.ghostsEl.appendChild(ghost);
      setTimeout(() => ghost.remove(), 360);

      // 2. 把该独立槽位瞬移回顶部 (y=0) 并播放“最上方渐显”，同时保留其余槽位的向下滑动 transition！
      const recycledNode = this.nodes.get(ev.slotId);
      if (recycledNode) {
        recycledNode.style.transition = 'none';
        recycledNode.style.transform = 'translateY(0px)';
        recycledNode.classList.remove('slot-enter-top');
        void recycledNode.offsetWidth; // 强制回流以重播渐显动画
        recycledNode.style.transition = '';
        recycledNode.classList.add('slot-enter-top');
      }
      this.syncAll(false);
    },

    syncAll(instant = false) {
      const slots = engine.chargeSlots;
      const totalH = Math.max(48, slots.length * SLOT_PITCH - 6);
      this.wrapEl.style.height = `${totalH}px`;

      const aliveIds = new Set(slots.map((s) => s.slotId));
      for (const [id, node] of this.nodes.entries()) {
        if (!aliveIds.has(id)) {
          node.remove();
          this.nodes.delete(id);
        }
      }

      slots.forEach((slot, idx) => {
        let tile = this.nodes.get(slot.slotId);
        if (!tile) {
          tile = document.createElement('div');
          tile.className = 'hud-slot-tile';
          tile.innerHTML = `
            <div class="slot-icon-box">
              <span class="slot-rune-mini"></span>
              <span class="slot-skill-ico"></span>
            </div>
            <div class="slot-bar-wrap"><div class="slot-bar-fill"></div></div>
          `;
          tile.addEventListener('mousemove', (e) => {
            const liveSlot = engine.chargeSlots.find((s) => s.slotId === slot.slotId);
            if (!liveSlot || !liveSlot.currentSkill) return;
            showTooltip(formatSkillTooltip(DATA.SKILLS[liveSlot.currentSkill.defId], liveSlot.currentSkill, liveSlot), e.clientX, e.clientY);
          });
          tile.addEventListener('mouseleave', hideTooltip);
          this.stackEl.appendChild(tile);
          this.nodes.set(slot.slotId, tile);
          if (instant) {
            tile.style.transition = 'none';
            tile.style.transform = `translateY(${idx * SLOT_PITCH}px)`;
            void tile.offsetWidth;
            tile.style.transition = '';
          }
        }

        const skillDef = slot.currentSkill ? DATA.SKILLS[slot.currentSkill.defId] : null;
        const req = engine.getSlotEnergyCost(slot);
        const pct = skillDef ? Math.min(100, (slot.currentEnergy / req) * 100) : 0;

        tile.style.setProperty('--slot-color', slot.color);
        tile.style.transform = `translateY(${idx * SLOT_PITCH}px)`;
        tile.classList.toggle('is-ready', slot.state === 'ready');
        tile.classList.toggle('is-linked-hover', slot.slotId === hoverLinkedSlotId);

        tile.querySelector('.slot-rune-mini').textContent = slot.badge;
        tile.querySelector('.slot-skill-ico').textContent = skillDef ? skillDef.icon : '·';
        tile.querySelector('.slot-bar-fill').style.width = `${pct.toFixed(1)}%`;
      });

      // 极简迷你队列与冷却提示（纯图标）
      this.recMiniEl.innerHTML = engine.rechargingSkills.map((r) => {
        const def = DATA.SKILLS[r.skillInst.defId];
        return `<div class="mini-pip is-rec" title="${def.name} 冷却中">${def.icon}<span class="mini-pip-cd">${Math.max(0, r.remaining).toFixed(0)}s</span></div>`;
      }).join('');

      this.waitMiniEl.innerHTML = engine.waitingQueue.slice(0, 5).map((sk) => {
        const def = DATA.SKILLS[sk.defId];
        return `<div class="mini-pip" title="下一待命：${def.name}">${def.icon}</div>`;
      }).join('');
    },
  };

  // ==================== 零 DOM 销毁的高可靠背包组件（支持点击+拖拽+旋转+实时CD+触发特效） ====================
  class BackpackWidget {
    constructor(opts) {
      this.gridEl = document.getElementById(opts.gridId);
      this.stashEl = document.getElementById(opts.stashId);
      this.synergyEl = document.getElementById(opts.synergyId);
      this.heldBarEl = document.getElementById(opts.heldBarId);
      this.expandHintEl = opts.expandHintId ? document.getElementById(opts.expandHintId) : null;
      this.sellBtnEl = opts.sellBtnId ? document.getElementById(opts.sellBtnId) : null;
      this.allowExpand = !!opts.allowExpand;
      this.allowSell = !!opts.allowSell;
      this.showLiveCd = !!opts.showLiveCd;

      this.cells = []; // 30 persistent cell elements [y][x]
      this.cellToItem = new Map();
      this.hoverCell = null;

      this._buildPersistentGrid();
      this._bindStashDrop();
      if (this.sellBtnEl) {
        const doSellHeld = () => {
          if (!heldItem || !this.allowSell) return;
          const def = DATA.ITEMS[heldItem.defId];
          const refund = Math.max(5, Math.floor(def.price * 0.6));
          engine.gold += refund;
          heldItem = null;
          updateCursorGhost();
          engine.recalculateBuild();
          onBuildChanged();
        };
        this.sellBtnEl.addEventListener('click', doSellHeld);
        this.sellBtnEl.addEventListener('mouseup', (e) => {
          if (e.button === 0 && heldItem && heldItem.isDragging) doSellHeld();
        });
      }
    }

    _buildPersistentGrid() {
      this.gridEl.innerHTML = '';
      this.cells = [];
      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        const row = [];
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          const cell = document.createElement('div');
          cell.className = 'grid-cell';
          cell.dataset.x = x;
          cell.dataset.y = y;
          cell.innerHTML = `
            <div class="cell-cd-sweep"></div>
            <span class="cell-star-count"></span>
            <span class="cell-icon"></span>
            <span class="cell-name"></span>
            <span class="cell-cd-num"></span>
          `;

          // 鼠标进入：只刷新预览样式，绝不销毁 DOM！
          cell.addEventListener('mouseenter', () => {
            this.hoverCell = { x, y };
            const item = this.cellToItem.get(`${x},${y}`);
            if (item && DATA.ITEMS[item.defId].category === 'slotModule') {
              const linked = engine.chargeSlots.find((s) => s.sourceModuleInstanceId === item.instanceId);
              hoverLinkedSlotId = linked ? linked.slotId : null;
              slotStackUI.syncAll(false);
            } else if (hoverLinkedSlotId) {
              hoverLinkedSlotId = null;
              slotStackUI.syncAll(false);
            }
            if (heldItem) this.updatePlacementPreview();
          });

          cell.addEventListener('mousemove', (e) => {
            if (!heldItem) {
              const item = this.cellToItem.get(`${x},${y}`);
              if (item) {
                showTooltip(formatItemTooltip(DATA.ITEMS[item.defId], engine.itemRuntime.get(item.instanceId)), e.clientX, e.clientY);
              } else {
                hideTooltip();
              }
            } else {
              hideTooltip();
            }
          });

          cell.addEventListener('mouseleave', () => {
            hideTooltip();
            if (hoverLinkedSlotId) {
              hoverLinkedSlotId = null;
              slotStackUI.syncAll(false);
            }
          });

          // 混合交互：mousedown 拾取并支持直接拖拽放下，也支持单击拾取+单击放置
          cell.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            if (!heldItem) {
              if (this.allowExpand && engine.canExpandCell(x, y)) {
                engine.expandGridCell(x, y);
                onBuildChanged();
                return;
              }
              const item = this.cellToItem.get(`${x},${y}`);
              if (item) {
                pickUpFromGrid(item, e.clientX, e.clientY);
                this.hoverCell = { x, y };
                onBuildChanged();
              }
            } else {
              // 已经拿着物品：点击格子直接放下
              this._tryPlaceHeldAt(x, y);
            }
          });

          cell.addEventListener('mouseup', (e) => {
            if (e.button !== 0 || !heldItem) return;
            // 如果是从别处拖动过来的（移动距离 > 6px），松开鼠标直接放入目标格！
            if (heldItem.isDragging) {
              this._tryPlaceHeldAt(x, y);
            }
          });

          this.gridEl.appendChild(cell);
          row.push(cell);
        }
        this.cells.push(row);
      }

      this.gridEl.addEventListener('mouseleave', () => {
        this.hoverCell = null;
        this.updatePlacementPreview();
      });
    }

    _bindStashDrop() {
      const dropToStash = () => {
        if (!heldItem) return;
        engine.stashItems.push({
          instanceId: heldItem.instanceId,
          defId: heldItem.defId,
          gridX: -1,
          gridY: -1,
          rotation: heldItem.rotation,
        });
        heldItem = null;
        updateCursorGhost();
        engine.recalculateBuild();
        onBuildChanged();
      };
      this.stashEl.addEventListener('mouseup', (e) => {
        if (e.button === 0 && heldItem && heldItem.isDragging) dropToStash();
      });
      this.stashEl.addEventListener('mousedown', (e) => {
        if (e.button === 0 && heldItem && !heldItem.isDragging) {
          e.preventDefault();
          dropToStash();
        }
      });
    }

    _tryPlaceHeldAt(x, y) {
      if (!heldItem) return false;
      const inst = {
        instanceId: heldItem.instanceId,
        defId: heldItem.defId,
        gridX: -1,
        gridY: -1,
        rotation: heldItem.rotation,
      };
      if (engine.placeItemOnGrid(inst, x, y, heldItem.rotation)) {
        heldItem = null;
        updateCursorGhost();
        onBuildChanged();
        return true;
      }
      return false;
    }

    syncStructure() {
      this.cellToItem.clear();
      const cellAnchorMap = new Map();
      const litStarSet = new Set();

      for (const it of engine.backpackItems) {
        const def = DATA.ITEMS[it.defId];
        const { shape, stars } = DATA.getRotatedShapeAndStars(def, it.rotation);
        shape.forEach(([dx, dy], idx) => {
          const key = `${it.gridX + dx},${it.gridY + dy}`;
          this.cellToItem.set(key, it);
          if (idx === 0) cellAnchorMap.set(key, it);
        });
        for (const [dx, dy] of stars) {
          const sx = it.gridX + dx;
          const sy = it.gridY + dy;
          if (sx >= 0 && sx < DATA.GRID_COLS && sy >= 0 && sy < DATA.GRID_ROWS) {
            litStarSet.add(`${sx},${sy}`);
          }
        }
      }

      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          const key = `${x},${y}`;
          const cell = this.cells[y][x];
          const unlocked = engine.unlockedGrid[y][x];
          const expandable = this.allowExpand && !unlocked && engine.canExpandCell(x, y);
          const item = this.cellToItem.get(key);
          const isAnchor = cellAnchorMap.has(key);

          cell.classList.toggle('locked', !unlocked);
          cell.classList.toggle('expandable', expandable);
          cell.classList.toggle('occupied', Boolean(item));
          cell.classList.toggle('star-lit', !heldItem && litStarSet.has(key));

          const iconEl = cell.querySelector('.cell-icon');
          const nameEl = cell.querySelector('.cell-name');
          const starEl = cell.querySelector('.cell-star-count');
          const sweepEl = cell.querySelector('.cell-cd-sweep');
          const cdNumEl = cell.querySelector('.cell-cd-num');

          if (item) {
            const def = DATA.ITEMS[item.defId];
            cell.style.setProperty('--item-color', def.color);
            cell.dataset.itemId = item.instanceId;
            const rt = engine.itemRuntime.get(item.instanceId);
            const starCnt = rt && rt.starList ? rt.starList.length : 0;
            if (isAnchor) {
              iconEl.textContent = def.icon;
              iconEl.style.opacity = '1';
              nameEl.textContent = def.name;
              starEl.textContent = starCnt > 0 ? `★${starCnt}` : '';
            } else {
              iconEl.textContent = def.icon;
              iconEl.style.opacity = '0.35';
              nameEl.textContent = '';
              starEl.textContent = '';
            }
          } else {
            cell.style.removeProperty('--item-color');
            delete cell.dataset.itemId;
            iconEl.textContent = '';
            nameEl.textContent = '';
            starEl.textContent = '';
            sweepEl.style.height = '0%';
            cdNumEl.textContent = '';
          }
        }
      }

      this.updatePlacementPreview();
      this._renderStash();
      this._renderSynergies();
      this._updateToolbars();
    }

    updatePlacementPreview() {
      const previewCells = new Set();
      const previewStars = new Set();
      let valid = false;

      if (heldItem && this.hoverCell) {
        const def = DATA.ITEMS[heldItem.defId];
        const { shape, stars } = DATA.getRotatedShapeAndStars(def, heldItem.rotation);
        valid = engine.canPlaceItem(heldItem.defId, this.hoverCell.x, this.hoverCell.y, heldItem.rotation, heldItem.instanceId);
        for (const [dx, dy] of shape) previewCells.add(`${this.hoverCell.x + dx},${this.hoverCell.y + dy}`);
        for (const [dx, dy] of stars) previewStars.add(`${this.hoverCell.x + dx},${this.hoverCell.y + dy}`);
      }

      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          const key = `${x},${y}`;
          const cell = this.cells[y][x];
          const inPrev = previewCells.has(key);
          cell.classList.toggle('preview-ok', inPrev && valid);
          cell.classList.toggle('preview-bad', inPrev && !valid);
          if (heldItem) {
            cell.classList.toggle('star-lit', previewStars.has(key));
          }
        }
      }
    }

    // 实时冷却遮罩与读秒刷新（战斗中高频调用，零重排）
    updateLiveCooldowns() {
      if (!this.showLiveCd) return;
      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          const cell = this.cells[y][x];
          const itemId = cell.dataset.itemId;
          const sweepEl = cell.querySelector('.cell-cd-sweep');
          const cdNumEl = cell.querySelector('.cell-cd-num');
          if (!itemId) continue;

          const rt = engine.itemRuntime.get(itemId);
          if (rt && rt.cdInfo) {
            const pct = Math.max(0, Math.min(100, (rt.cdTimer / rt.cdInfo.finalCd) * 100));
            sweepEl.style.height = `${pct.toFixed(1)}%`;
            // 仅在锚点格（name 非空）显示倒计时读秒，保持画面清爽
            const isAnchor = cell.querySelector('.cell-name').textContent !== '';
            cdNumEl.textContent = isAnchor ? `${Math.max(0, rt.cdTimer).toFixed(1)}s` : '';
          } else {
            sweepEl.style.height = '0%';
            cdNumEl.textContent = '';
          }
        }
      }
    }

    // 物品触发闪光特效（武器攻击 / 脉冲充能 / 关联技能槽触发）
    flashItem(instanceId) {
      if (!instanceId) return;
      for (let y = 0; y < DATA.GRID_ROWS; y++) {
        for (let x = 0; x < DATA.GRID_COLS; x++) {
          const cell = this.cells[y][x];
          if (cell.dataset.itemId === instanceId) {
            cell.classList.remove('item-trigger-flash');
            void cell.offsetWidth;
            cell.classList.add('item-trigger-flash');
          }
        }
      }
    }

    _renderStash() {
      this.stashEl.classList.toggle('stash-drop-ready', Boolean(heldItem));
      if (engine.stashItems.length === 0) {
        this.stashEl.innerHTML = '<span class="empty-hint">空（拖拽或点击此处可将手中物品暂存）</span>';
        return;
      }
      this.stashEl.innerHTML = '';
      for (const it of engine.stashItems) {
        const def = DATA.ITEMS[it.defId];
        const pill = document.createElement('div');
        pill.className = 'stash-pill';
        pill.style.setProperty('--item-color', def.color);
        pill.textContent = `${def.icon} ${def.name}`;
        pill.addEventListener('mousemove', (e) => {
          if (!heldItem) showTooltip(formatItemTooltip(def), e.clientX, e.clientY);
        });
        pill.addEventListener('mouseleave', hideTooltip);
        pill.addEventListener('mousedown', (e) => {
          if (e.button !== 0 || heldItem) return;
          e.preventDefault();
          e.stopPropagation();
          pickUpFromStash(it, e.clientX, e.clientY);
          onBuildChanged();
        });
        this.stashEl.appendChild(pill);
      }
    }

    _renderSynergies() {
      const activeSet = new Set(engine.activeSynergies.map((s) => s.id));
      const names = { time: '时间', void: '湮灭', vital: '活力', greed: '贪婪', soul: '灵魂', reality: '现实' };
      this.synergyEl.innerHTML = DATA.SYNERGIES.map((syn) => {
        const isAct = activeSet.has(syn.id);
        const reqStr = Object.entries(syn.req).map(([k, v]) => `${names[k]}${engine.gemCounts[k] || 0}/${v}`).join('+');
        return `<div class="syn-row ${isAct ? 'active' : ''}">
          <div><b>${isAct ? '✦ ' : ''}${syn.name}</b>：${syn.desc}</div>
          <span style="white-space:nowrap">${reqStr}</span>
        </div>`;
      }).join('');
    }

    _updateToolbars() {
      if (this.expandHintEl) {
        this.expandHintEl.textContent = engine.pendingGridExpands > 0
          ? `✨ 可免费点击金色虚线格扩充 ${engine.pendingGridExpands} 格！`
          : `已解锁 ${engine.unlockedGrid.flat().filter(Boolean).length} / ${DATA.GRID_COLS * DATA.GRID_ROWS} 格`;
      }
      if (this.heldBarEl) {
        if (heldItem) {
          const def = DATA.ITEMS[heldItem.defId];
          this.heldBarEl.textContent = `手中：${def.icon} ${def.name}（${heldItem.rotation}° · R/右键旋转 · Esc 放回）`;
        } else {
          this.heldBarEl.textContent = this.showLiveCd
            ? '点击或拖拽物品实时调整 · R/右键旋转'
            : '点击或拖拽摆放 · R/右键旋转';
        }
      }
      if (this.sellBtnEl) {
        if (heldItem && this.allowSell) {
          const def = DATA.ITEMS[heldItem.defId];
          this.sellBtnEl.textContent = `💰 出售 ${def.name} (+${Math.max(5, Math.floor(def.price * 0.6))} 金)`;
          this.sellBtnEl.classList.remove('hidden');
        } else {
          this.sellBtnEl.classList.add('hidden');
        }
      }
      const stashCntEl = document.getElementById('combat-stash-count');
      if (stashCntEl) stashCntEl.textContent = `${engine.stashItems.length} 件`;
      const slotCntEl = document.getElementById('combat-slot-count');
      if (slotCntEl) slotCntEl.textContent = `${engine.chargeSlots.length} / ${DATA.MAX_SLOTS} 槽`;
    }
  }

  const combatBp = new BackpackWidget({
    gridId: 'combat-bp-grid',
    stashId: 'combat-stash-list',
    synergyId: 'combat-synergy-list',
    heldBarId: 'combat-held-bar',
    allowExpand: false,
    allowSell: false,
    showLiveCd: true,
  });

  const shopBp = new BackpackWidget({
    gridId: 'shop-bp-grid',
    stashId: 'shop-stash-list',
    synergyId: 'shop-synergy-list',
    heldBarId: 'shop-held-bar',
    expandHintId: 'shop-expand-hint',
    sellBtnId: 'btn-shop-sell',
    allowExpand: true,
    allowSell: true,
    showLiveCd: false,
  });

  function pickUpFromGrid(item, clientX, clientY) {
    heldItem = {
      instanceId: item.instanceId,
      defId: item.defId,
      rotation: item.rotation,
      origin: 'grid',
      origX: item.gridX,
      origY: item.gridY,
      origRot: item.rotation,
      downX: clientX,
      downY: clientY,
      isDragging: false,
    };
    engine.backpackItems = engine.backpackItems.filter((i) => i.instanceId !== item.instanceId);
    engine.recalculateBuild();
    hideTooltip();
    updateCursorGhost(clientX, clientY);
  }

  function pickUpFromStash(item, clientX, clientY) {
    heldItem = {
      instanceId: item.instanceId,
      defId: item.defId,
      rotation: item.rotation || 0,
      origin: 'stash',
      origX: -1,
      origY: -1,
      origRot: 0,
      downX: clientX,
      downY: clientY,
      isDragging: false,
    };
    engine.stashItems = engine.stashItems.filter((i) => i.instanceId !== item.instanceId);
    hideTooltip();
    updateCursorGhost(clientX, clientY);
  }

  function returnHeldItemToOrigin() {
    if (!heldItem) return;
    const inst = {
      instanceId: heldItem.instanceId,
      defId: heldItem.defId,
      gridX: -1,
      gridY: -1,
      rotation: heldItem.origRot,
    };
    if (heldItem.origin === 'grid' && engine.canPlaceItem(inst.defId, heldItem.origX, heldItem.origY, heldItem.origRot)) {
      engine.placeItemOnGrid(inst, heldItem.origX, heldItem.origY, heldItem.origRot);
    } else {
      engine.stashItems.push(inst);
      engine.recalculateBuild();
    }
    heldItem = null;
    updateCursorGhost();
    onBuildChanged();
  }

  function rotateHeldItem() {
    if (!heldItem) return;
    heldItem.rotation = (heldItem.rotation + 90) % 360;
    updateCursorGhost();
    if (currentScene === 'combat') {
      combatBp.updatePlacementPreview();
      combatBp._updateToolbars();
    } else if (currentScene === 'shop') {
      shopBp.updatePlacementPreview();
      shopBp._updateToolbars();
    }
  }

  function updateCursorGhost(x, y) {
    if (!heldItem) {
      cursorGhostEl.classList.add('hidden');
      return;
    }
    const def = DATA.ITEMS[heldItem.defId];
    cursorGhostEl.innerHTML = `<span>${def.icon}</span><span>${def.name}</span><span style="font-size:10px;color:#94a3b8">${heldItem.rotation}° [R]</span>`;
    cursorGhostEl.style.borderColor = def.color;
    cursorGhostEl.classList.remove('hidden');
    if (typeof x === 'number' && typeof y === 'number') {
      cursorGhostEl.style.left = `${x + 14}px`;
      cursorGhostEl.style.top = `${y + 14}px`;
    }
  }

  function onBuildChanged() {
    if (currentScene === 'combat') {
      combatBp.syncStructure();
      slotStackUI.syncAll(false);
      renderTelemetry();
      renderCombatHUD();
    } else if (currentScene === 'shop') {
      shopBp.syncStructure();
      renderShopHeaderAndQueue();
    }
  }

  // 全局鼠标移动与右键旋转
  window.addEventListener('mousemove', (e) => {
    if (heldItem) {
      if ((e.buttons & 1) === 1 && !heldItem.isDragging && Math.hypot(e.clientX - heldItem.downX, e.clientY - heldItem.downY) > 6) {
        heldItem.isDragging = true;
      }
      updateCursorGhost(e.clientX, e.clientY);
    }
  });

  window.addEventListener('contextmenu', (e) => {
    if (heldItem) {
      e.preventDefault();
      rotateHeldItem();
    }
  });

  // 键盘操作（WASD / 方向键走位，R 旋转，Esc 取消拿起）
  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === 'r' && heldItem) {
      rotateHeldItem();
    } else if (k === 'escape' && heldItem) {
      returnHeldItemToOrigin();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  // ==================== 4. 战斗场景按钮与 HUD ====================
  const btnAuto = document.getElementById('btn-autopilot');
  const btnSpeed = document.getElementById('btn-speed');
  const btnPause = document.getElementById('btn-pause');
  const btnMute = document.getElementById('btn-mute');

  btnAuto.addEventListener('click', () => {
    engine.autoPilot = !engine.autoPilot;
    btnAuto.textContent = `🤖 自动走位: ${engine.autoPilot ? '开' : '关'}`;
    btnAuto.classList.toggle('btn-active', engine.autoPilot);
  });

  btnSpeed.addEventListener('click', () => {
    engine.speedMult = engine.speedMult === 1 ? 2 : 1;
    btnSpeed.textContent = `⏩ ${engine.speedMult}x`;
    btnSpeed.classList.toggle('btn-active', engine.speedMult > 1);
  });

  btnPause.addEventListener('click', () => {
    engine.paused = !engine.paused;
    btnPause.textContent = engine.paused ? '▶ 继续' : '⏸ 暂停';
    btnPause.classList.toggle('btn-active', engine.paused);
  });

  btnMute.addEventListener('click', () => {
    AUDIO.muted = !AUDIO.muted;
    btnMute.textContent = AUDIO.muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-combat-menu').addEventListener('click', () => {
    engine.paused = true;
    showScene('menu');
  });

  function syncCombatHeader() {
    document.getElementById('combat-hero-icon').textContent = engine.hero ? engine.hero.icon : '✦';
    document.getElementById('combat-hero-name').textContent = engine.hero ? engine.hero.name : '星界代行者';
    document.getElementById('combat-mode-badge').textContent = engine.isSandbox ? '沙盒满配' : '10 波试炼';
    btnPause.textContent = engine.paused ? '▶ 继续' : '⏸ 暂停';
    btnPause.classList.toggle('btn-active', engine.paused);
  }

  function showBanner(text) {
    const el = document.getElementById('wave-banner');
    el.textContent = text;
    el.classList.remove('hidden');
    bannerTimer = 2.6;
  }

  function renderCombatHUD() {
    const cfg = DATA.WAVES[Math.min(engine.waveIndex, DATA.WAVES.length - 1)];
    document.getElementById('hud-wave').textContent = `${cfg.wave} / ${DATA.WAVES.length}`;
    document.getElementById('hud-timer').textContent = `${Math.max(0, engine.waveTimer).toFixed(1)}s`;
    document.getElementById('hud-hp').textContent = `${Math.ceil(engine.player.hp)} / ${engine.stats.maxHp}`;
    document.getElementById('hud-gold').textContent = engine.gold;
    document.getElementById('hud-kills').textContent = engine.kills;
    document.getElementById('hud-summons').textContent = engine.summons.length;
  }

  function renderTelemetry() {
    const st = engine.stats;
    const hasteSign = st.cdHastePct >= 0 ? '+' : '';
    const chips = [
      { lbl: '攻击充能', val: `+${st.attackCharge}/命中`, cls: st.deadlockGuardActive ? 'stat-warn' : 'stat-pos' },
      { lbl: '自动充能', val: `${st.autoCharge.toFixed(1)}/s`, cls: st.autoCharge > 0 ? 'stat-pos' : 'stat-neg' },
      { lbl: '冷却减秒', val: `-${st.cdFlatReduce.toFixed(2)}s`, cls: st.cdFlatReduce > 0 ? 'stat-pos' : '' },
      { lbl: '冷却速度', val: `${hasteSign}${Math.round(st.cdHastePct * 100)}%`, cls: st.cdHastePct >= 0 ? 'stat-pos' : 'stat-neg' },
      { lbl: '技强', val: `${Math.round(st.skillPower)}`, cls: 'stat-pos' },
      { lbl: '武器伤', val: `${Math.round(st.attackPowerMult * 100)}%`, cls: st.attackPowerMult < 1 ? 'stat-neg' : '' },
      { lbl: '穿透', val: `+${Math.round(st.penetrationPct * 100)}%`, cls: st.penetrationPct > 0 ? 'stat-pos' : '' },
      { lbl: '套娃', val: `${engine.telemetry.multicastCount} 次`, cls: 'stat-pos' },
    ];
    document.getElementById('stats-bar').innerHTML = chips
      .map((c) => `<div class="stat-chip ${c.cls}"><span>${c.lbl}</span><strong>${c.val}</strong></div>`)
      .join('');

    const t = engine.telemetry;
    const dps = Math.round(t.totalDamage / Math.max(1, engine.timeElapsed));
    const topSkills = Object.entries(t.bySkill)
      .sort((a, b) => b[1].damage - a[1].damage)
      .slice(0, 3)
      .map(([id, d]) => `<span class="dps-tag">${DATA.SKILLS[id].icon}${DATA.SKILLS[id].name} <b>${d.damage}</b></span>`)
      .join('');
    document.getElementById('dps-bar').innerHTML = `
      <span class="dps-tag">DPS <b>${dps}</b></span>
      <span class="dps-tag">武器 <b>${t.weaponDamage}</b></span>
      <span class="dps-tag">技能 <b>${t.skillDamage}</b></span>
      <span class="dps-tag">中毒 <b>${t.poisonDamage}</b></span>
      <span class="dps-tag">召唤 <b>${t.summonDamage}</b></span>
      ${topSkills}
    `;
  }

  // ==================== 5. 波间独立商店场景 ====================
  document.getElementById('btn-next-wave').addEventListener('click', () => {
    if (heldItem) returnHeldItemToOrigin();
    engine.startNextWave();
    showScene('combat');
  });
  document.getElementById('btn-skip-draft').addEventListener('click', () => {
    if (engine.skipDraftSkillForGold()) renderShopScene();
  });
  document.getElementById('btn-reroll-shop').addEventListener('click', () => {
    if (engine.rerollShop()) renderShopScene();
  });

  function renderShopHeaderAndQueue() {
    document.getElementById('shop-scene-title').textContent = `第 ${engine.waveIndex + 1} 波清除 · 秘仪工坊与商店`;
    document.getElementById('btn-next-wave').textContent = `▶ 开启第 ${engine.waveIndex + 2} 波`;
    document.getElementById('shop-hp').textContent = `${Math.ceil(engine.player.hp)} / ${engine.stats.maxHp}`;
    document.getElementById('shop-gold').textContent = engine.gold;
    const owned = engine.getAllOwnedSkills();
    document.getElementById('shop-skill-count').textContent = `${owned.length} 卡`;

    const qEl = document.getElementById('shop-queue-preview');
    qEl.innerHTML = owned.map((entry, idx) => {
      const def = DATA.SKILLS[entry.skill.defId];
      const sc = DATA.SCHOOLS[def.school];
      return `<div class="queue-chip" data-sk="${def.id}" style="color:${sc.color}">#${idx + 1} ${def.icon} ${def.name}</div>`;
    }).join('');
    qEl.querySelectorAll('.queue-chip').forEach((el) => {
      el.addEventListener('mousemove', (e) => showTooltip(formatSkillTooltip(DATA.SKILLS[el.dataset.sk]), e.clientX, e.clientY));
      el.addEventListener('mouseleave', hideTooltip);
    });
  }

  function renderShopScene() {
    renderShopHeaderAndQueue();
    shopBp.syncStructure();

    // 1. 过关技能三选一（支持跳过换钱）
    const draftSec = document.getElementById('draft-section');
    const offer = engine.skillDraftOffer;
    if (!offer || offer.resolved) {
      draftSec.classList.add('hidden');
    } else {
      draftSec.classList.remove('hidden');
      document.getElementById('btn-skip-draft').textContent = `💰 跳过选卡（+${offer.skipGold} 金币）`;
      const grid = document.getElementById('draft-choices');
      grid.innerHTML = '';
      for (const skId of offer.choices) {
        const def = DATA.SKILLS[skId];
        const sc = DATA.SCHOOLS[def.school];
        const card = document.createElement('div');
        card.className = 'draft-card';
        card.innerHTML = `
          <div class="draft-title" style="color:${sc.color}">
            <span>${def.icon} ${def.name}</span>
            <span style="font-size:10px">${def.kind === 'charge' ? `充能${def.rechargeSeconds}s` : '普通'}</span>
          </div>
          <div class="draft-meta">${sc.name} · 能耗 ${def.energyCost} · ${def.imitable ? '可套娃' : '不可套娃'}</div>
          <div class="draft-desc">${def.desc}</div>
        `;
        card.addEventListener('click', () => {
          if (engine.chooseDraftSkill(skId)) renderShopScene();
        });
        grid.appendChild(card);
      }
    }

    // 2. 商店商品（含锁定 + 刷新）
    const rerollCost = engine.getShopRerollCost();
    const rerollBtn = document.getElementById('btn-reroll-shop');
    rerollBtn.textContent = `🎲 刷新商店 (${rerollCost} 金)`;
    rerollBtn.disabled = engine.gold < rerollCost;

    const shopGrid = document.getElementById('shop-offers');
    shopGrid.innerHTML = '';
    for (const off of engine.shopOffers) {
      const card = document.createElement('div');
      card.className = `shop-card ${off.bought ? 'bought' : ''} ${off.locked ? 'locked' : ''}`;
      if (off.kind === 'item') {
        const def = DATA.ITEMS[off.defId];
        card.innerHTML = `
          <div>
            <div class="shop-head" style="color:${def.color}"><span>${def.icon} ${def.name}</span></div>
            <div class="shop-desc">${def.desc}</div>
          </div>
          <div class="shop-actions">
            <button class="btn btn-sm btn-buy ${engine.gold >= off.price && !off.bought ? 'btn-gold' : ''}" style="flex:1" ${off.bought || engine.gold < off.price ? 'disabled' : ''}>
              ${off.bought ? '已购' : `购买 (${off.price}金)`}
            </button>
            <button class="btn btn-sm btn-lock ${off.locked ? 'btn-active' : ''}" ${off.bought ? 'disabled' : ''} title="锁定留至下波">${off.locked ? '🔒' : '🔓'}</button>
          </div>
        `;
        card.addEventListener('mousemove', (e) => showTooltip(formatItemTooltip(def), e.clientX, e.clientY));
      } else {
        const def = DATA.SKILLS[off.defId];
        const sc = DATA.SCHOOLS[def.school];
        card.innerHTML = `
          <div>
            <div class="shop-head" style="color:${sc.color}"><span>${def.icon} ${def.name}</span><span style="font-size:10px">[技能]</span></div>
            <div class="shop-desc">${def.desc}</div>
          </div>
          <div class="shop-actions">
            <button class="btn btn-sm btn-buy ${engine.gold >= off.price && !off.bought ? 'btn-purple' : ''}" style="flex:1" ${off.bought || engine.gold < off.price ? 'disabled' : ''}>
              ${off.bought ? '已入队' : `购买入队 (${off.price}金)`}
            </button>
            <button class="btn btn-sm btn-lock ${off.locked ? 'btn-active' : ''}" ${off.bought ? 'disabled' : ''} title="锁定留至下波">${off.locked ? '🔒' : '🔓'}</button>
          </div>
        `;
        card.addEventListener('mousemove', (e) => showTooltip(formatSkillTooltip(def), e.clientX, e.clientY));
      }
      card.addEventListener('mouseleave', hideTooltip);
      card.querySelector('.btn-buy').addEventListener('click', () => {
        if (engine.buyShopOffer(off.offerId)) renderShopScene();
      });
      card.querySelector('.btn-lock').addEventListener('click', () => {
        if (engine.toggleShopLock(off.offerId)) renderShopScene();
      });
      shopGrid.appendChild(card);
    }

    // 3. 高门槛随机删卡祭坛
    const remBox = document.getElementById('removal-box');
    const rem = engine.shopRemovalOffer;
    if (!rem) {
      remBox.innerHTML = `<div class="removal-title"><span>🩸 高门槛删卡祭坛</span><span>本轮未刷新</span></div>
        <div class="removal-desc">商店删卡为随机稀缺事件，拿卡前请权衡队列稀释风险（可优先考虑跳过换钱）。</div>`;
    } else if (rem.used) {
      remBox.innerHTML = `<div class="removal-title"><span>🩸 ${rem.title}</span><span>本轮已使用</span></div>`;
    } else {
      const owned = engine.getAllOwnedSkills();
      const list = rem.mode === 'random3' ? owned.filter((x) => rem.candidates.includes(x.skill.uid)) : owned;
      remBox.innerHTML = `
        <div class="removal-title">
          <span>🩸 ${rem.title}</span>
          <span style="color:#facc15">${rem.price} 金${rem.hpPctCost > 0 ? ` + 扣 ${Math.round(rem.hpPctCost * 100)}% 血` : ''}</span>
        </div>
        <div class="removal-desc">${rem.desc}（已累计删卡 ${engine.removalCount} 次，每次删卡价格大幅递增）</div>
        <div class="removal-picks"></div>
      `;
      const picksEl = remBox.querySelector('.removal-picks');
      for (const entry of list) {
        const def = DATA.SKILLS[entry.skill.defId];
        const btn = document.createElement('button');
        btn.className = 'btn btn-danger btn-sm';
        btn.disabled = engine.gold < rem.price || owned.length <= 1;
        btn.textContent = `✕ 移除 ${def.icon}${def.name} (${entry.location})`;
        btn.addEventListener('click', () => {
          if (engine.executeShopRemoval(entry.skill.uid)) renderShopScene();
        });
        picksEl.appendChild(btn);
      }
    }
  }

  // ==================== 6. 结算场景 ====================
  document.getElementById('btn-res-retry').addEventListener('click', () => {
    engine.resetRun(lastRunSandbox, selectedHeroId);
    slotStackUI.reset();
    showScene('combat');
  });
  document.getElementById('btn-res-hero').addEventListener('click', () => showScene('hero'));
  document.getElementById('btn-res-menu').addEventListener('click', () => showScene('menu'));

  function renderResultScene() {
    const isWin = engine.phase === 'victory';
    document.getElementById('res-crest').textContent = isWin ? '🏆' : '💀';
    document.getElementById('res-title').textContent = isWin ? '10 波星界试炼通关！' : '星界代行者陨落';
    document.getElementById('res-subtitle').textContent = `${engine.hero.name} · 止步/通关第 ${engine.waveIndex + 1} 波 · 存活 ${Math.round(engine.timeElapsed)} 秒`;

    const t = engine.telemetry;
    document.getElementById('res-stats-grid').innerHTML = `
      <div class="res-stat"><span>总伤害</span><strong>${t.totalDamage}</strong></div>
      <div class="res-stat"><span>总击杀</span><strong>${engine.kills}</strong></div>
      <div class="res-stat"><span>释放技能</span><strong>${engine.totalCasts}</strong></div>
      <div class="res-stat"><span>套娃回响</span><strong>${t.multicastCount}</strong></div>
    `;

    const topSkills = Object.entries(t.bySkill)
      .sort((a, b) => b[1].damage - a[1].damage)
      .slice(0, 5)
      .map(([id, d]) => `${DATA.SKILLS[id].icon}${DATA.SKILLS[id].name}：<b>${d.damage}</b>（${d.casts}放 / ${d.echoes}回响）`)
      .join(' &nbsp;|&nbsp; ');
    const syns = engine.activeSynergies.map((s) => `✦${s.name}`).join('、') || '无';

    document.getElementById('res-breakdown').innerHTML = `
      <div><b>伤害构成</b>：武器 ${t.weaponDamage} · 技能 ${t.skillDamage} · 中毒 ${t.poisonDamage} · 召唤 ${t.summonDamage}</div>
      <div><b>输出核心</b>：${topSkills || '暂无'}</div>
      <div><b>激活羁绊</b>：${syns}</div>
    `;
  }

  // ==================== 60Hz 固定步长主循环 ====================
  let lastFrame = performance.now();
  let acc = 0;
  let uiTick = 0;

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (currentScene === 'combat') {
      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0) document.getElementById('wave-banner').classList.add('hidden');
      }

      const inputVec = {
        x: (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0),
        y: (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0),
      };

      const STEP = 1 / 60;
      acc += dt;
      while (acc >= STEP) {
        engine.step(STEP, inputVec);
        acc -= STEP;
      }

      // 消费事件流（音效 / 左下角三段槽位动画 / 右侧背包触发特效 / 切换独立商店或结算场景）
      const events = engine.drainEvents();
      for (const ev of events) {
        if (ev.type === 'sfx') {
          AUDIO.playEvent(ev);
        } else if (ev.type === 'item_triggered') {
          combatBp.flashItem(ev.instanceId);
        } else if (ev.type === 'slot_cycled') {
          slotStackUI.onSlotCycled(ev);
        } else if (ev.type === 'wave_start') {
          showBanner(`✦ 第 ${ev.wave} 波：${ev.title}`);
        } else if (ev.type === 'interwave_start') {
          showScene('shop');
          break;
        } else if (ev.type === 'victory' || ev.type === 'gameover') {
          showScene('result');
          break;
        }
      }

      if (currentScene === 'combat') {
        renderer.render(engine);
        slotStackUI.syncAll(false);
        combatBp.updateLiveCooldowns();

        uiTick += dt;
        if (uiTick >= 0.1) {
          uiTick = 0;
          renderCombatHUD();
          renderTelemetry();
        }
      }
    }

    requestAnimationFrame(loop);
  }

  // 启动加载页与主循环
  runLoadingSequence();
  requestAnimationFrame(loop);
})();

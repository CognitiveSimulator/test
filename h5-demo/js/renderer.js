// 《代号：星界秘匣》严格 6 级 Z-Order 竞技场渲染器 (对齐 18 §2.2 & 15 §4.4)
(function (root) {
  'use strict';

  const ASTRAL = (root.ASTRAL = root.ASTRAL || {});

  class ArenaRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      // 只在显示尺寸变化时采样像素密度，避免每帧读取布局。
      if (root.ResizeObserver) {
        new ResizeObserver(([entry]) => {
          const width = entry.contentRect.width;
          if (width > 0) this.pixelWidth = Math.round(width * (root.devicePixelRatio || 1));
        }).observe(canvas);
      }
    }

    render(engine, nowSec) {
      const ctx = this.ctx;
      const W = engine.ARENA_W;
      const H = engine.ARENA_H;
      // 高分屏最多绘制两倍分辨率，碰撞、投射物与摇杆仍使用原战场坐标。
      const width = Math.min(W * 2, Math.max(W, this.pixelWidth || W));
      if (this.canvas.width !== width) {
        this.canvas.width = width;
        this.canvas.height = Math.round(width * H / W);
      }
      const meta = ASTRAL.SaveManager.meta;
      const eq = (meta && meta.equippedCosmetics) || {};
      const skinCfg = ASTRAL.DATA.COSMETICS.find((c) => c.id === eq.skin) || ASTRAL.DATA.COSMETICS[0];
      const portalCfg = ASTRAL.DATA.COSMETICS.find((c) => c.id === eq.portal) || { color: '#38bdf8' };

      ctx.save();
      ctx.scale(this.canvas.width / W, this.canvas.height / H);
      if (engine.shakeTime > 0) {
        const s = engine.shakeMag * (engine.shakeTime / 0.14);
        ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
      }

      // ===== 背景：暗黑星界符文竞技场 =====
      const bgGrad = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.65);
      const diffTint = engine.difficulty >= 4 ? '#221426' : engine.difficulty >= 2 ? '#161b2f' : '#131a2c';
      bgGrad.addColorStop(0, '#1e2740');
      bgGrad.addColorStop(1, diffTint);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 星图辅助网格
      ctx.strokeStyle = 'rgba(148,163,184,0.06)';
      ctx.lineWidth = 1;
      for (let x = 40; x < W; x += 60) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 40; y < H; y += 60) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }

      // 中央传送门底座（L6 地面层）
      this.drawPortalBase(ctx, engine, nowSec, portalCfg.color);

      // ===== L6：友方投射物、地面光效、掉落物与伤害跳字 =====
      this.drawDrops(ctx, engine, nowSec);
      this.drawVfx(ctx, engine);
      this.drawPlayerProjectiles(ctx, engine);

      // ===== L5：友方召唤物与构装体 (除环绕护盾外) =====
      this.drawFriendlyConstructs(ctx, engine, nowSec);

      // ===== L4：敌方单位（普通/精英/首领/金色逃跑特殊怪） =====
      this.drawEnemies(ctx, engine, nowSec);

      // Boss 降临预警光柱
      if (engine.bossSpawnBuffer > 0) {
        const prog = 1 - engine.bossSpawnBuffer / 0.8;
        ctx.save();
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(engine.PORTAL_X, engine.PORTAL_Y, 44 * (1.2 - prog * 0.2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(251,113,133,${0.18 + prog * 0.28})`;
        ctx.fill();
        ctx.restore();
      }

      // ===== L3：玩家本体与环绕护盾 (orbit_shield) =====
      this.drawPlayerAndOrbitShields(ctx, engine, nowSec, skinCfg.accent || '#ffd77e');

      // ===== L2：敌方危险预警几何框与敌方弹幕（严禁被友方特效遮挡！） =====
      this.drawEnemyTelegraphs(ctx, engine);
      this.drawEnemyProjectiles(ctx, engine);

      // 伤害跳字（置于弹幕与怪物之上或 L6，半透明清晰可读）
      this.drawFloatTexts(ctx, engine);

      // ===== L1：最高交互与受击锚点（玩家中心点描边、受击无敌闪烁） =====
      this.drawTopAnchors(ctx, engine, nowSec);

      ctx.restore();
    }

    drawPortalBase(ctx, engine, nowSec, portalColor) {
      const px = engine.PORTAL_X;
      const py = engine.PORTAL_Y;
      const r = engine.PORTAL_RADIUS;
      const st = engine.portalState;

      ctx.save();
      ctx.translate(px, py);

      // 基座外环
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      if (st === 'portal_open') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fill();
        ctx.strokeStyle = portalColor;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = -nowSec * 36;
        ctx.stroke();
      } else if (st === 'summon_ready') {
        ctx.fillStyle = 'rgba(251, 113, 133, 0.16)';
        ctx.fill();
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = nowSec * 42;
        ctx.stroke();
      } else if (st === 'boss_active') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 内部旋转星阵
      ctx.setLineDash([]);
      ctx.rotate(nowSec * (st === 'portal_open' ? 1.2 : st === 'summon_ready' ? -1.4 : 0.2));
      ctx.strokeStyle =
        st === 'portal_open' ? portalColor :
        st === 'summon_ready' ? '#fb7185' : 'rgba(148,163,184,0.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const x = Math.cos(a) * 26;
        const y = Math.sin(a) * 26;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.restore();
    }

    drawDrops(ctx, engine, nowSec) {
      for (const dr of engine.drops) {
        ctx.save();
        if (dr.kind === 'gold') {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(dr.x, dr.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fef08a';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          const pulse = 1 + Math.sin(nowSec * 7) * 0.12;
          ctx.translate(dr.x, dr.y);
          ctx.scale(pulse, pulse);
          ctx.fillStyle = dr.chestType === 'relic' ? '#c084fc' : '#f59e0b';
          ctx.fillRect(-8, -7, 16, 14);
          ctx.strokeStyle = '#fff5d7';
          ctx.lineWidth = 1.8;
          ctx.strokeRect(-8, -7, 16, 14);
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(dr.chestType === 'relic' ? '👑' : '📦', 0, 0);
        }
        ctx.restore();
      }
    }

    drawVfx(ctx, engine) {
      for (const v of engine.vfx) {
        const alpha = Math.max(0, v.life / v.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha * 0.72;
        if (v.type === 'ring') {
          ctx.strokeStyle = v.color || '#a78bfa';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(v.x, v.y, v.r * (0.7 + 0.3 * (1 - alpha)), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = v.color || '#a78bfa';
          ctx.globalAlpha = alpha * 0.14;
          ctx.fill();
        } else if (v.type === 'slash') {
          ctx.fillStyle = v.color || '#f97316';
          ctx.globalAlpha = alpha * 0.32;
          ctx.beginPath();
          ctx.moveTo(v.x, v.y);
          ctx.arc(v.x, v.y, v.r, v.angle - v.halfArc, v.angle + v.halfArc);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = alpha * 0.85;
          ctx.strokeStyle = v.color || '#fde047';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else if (v.type === 'beam') {
          ctx.strokeStyle = v.color || '#38bdf8';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(v.x1, v.y1);
          ctx.lineTo(v.x2, v.y2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    drawPlayerProjectiles(ctx, engine) {
      for (const p of engine.playerProjs) {
        ctx.save();
        ctx.fillStyle = p.color || '#60a5fa';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
    }

    isConstructExpiring(s) {
      if (s.remainingSec != null && s.remainingSec <= 1.5) return true;
      if (s.remainingAttacks != null && s.remainingAttacks <= 1) return true;
      if (s.remainingBlocks != null && s.remainingBlocks <= 1) return true;
      if (s.remainingHits != null && s.remainingHits <= 1) return true;
      if (s.maxAbsorb && s.remainingAbsorb / s.maxAbsorb <= 0.25) return true;
      if (s.maxDealt && s.remainingDealt / s.maxDealt <= 0.25) return true;
      return false;
    }

    drawFriendlyConstructs(ctx, engine, nowSec) {
      for (const s of engine.summons) {
        if (s.archetype === 'orbit_shield') continue; // L3 绘制
        const expiring = this.isConstructExpiring(s);
        const alpha = expiring ? 0.35 + 0.45 * Math.abs(Math.sin(nowSec * 14)) : 0.9;

        ctx.save();
        ctx.globalAlpha = alpha;

        // 跟随浮游炮/灵灯：淡青虚线牵引
        if (s.archetype === 'follow_ranged') {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(engine.player.x, engine.player.y);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 淡绿/青友方识别底圈（彻底区别于敌方红圈）
        ctx.strokeStyle = s.archetype === 'orbit_collision' ? 'rgba(251,146,60,0.55)' : 'rgba(52,211,153,0.45)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.archetype === 'orbit_collision' ? s.hitRadiusPx : 12, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fill();
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.icon, s.x, s.y + 1);

        ctx.restore();
      }
    }

    drawEnemies(ctx, engine, nowSec) {
      const rewardIcons = { stat: '⚡', book: '📘', itemChest: '📦', relicChest: '👑' };
      for (const e of engine.enemies) {
        if (e.dead) continue;
        ctx.save();
        const isFrozen = !!(e.statuses.freeze && e.statuses.freeze.remaining > 0);
        const isChilled = !!(e.statuses.chill && e.statuses.chill.stacks > 0);

        // 静滞力场范围淡圈
        if (e.affixIds.includes('affix_dampener')) {
          ctx.strokeStyle = 'rgba(147, 197, 253, 0.25)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.radius * 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // 本体棋子圆
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
        if (e.hitFlash > 0) {
          ctx.fillStyle = '#ffffff';
        } else if (isFrozen) {
          ctx.fillStyle = '#38bdf8';
        } else if (e.rank === 'special') {
          ctx.fillStyle = '#713f12';
        } else if (e.rank === 'boss') {
          ctx.fillStyle = '#7f1d1d';
        } else if (e.rank === 'elite') {
          ctx.fillStyle = '#581c87';
        } else {
          ctx.fillStyle = e.combatType === 'ranged' ? '#334155' : '#475569';
        }
        ctx.fill();

        // 描边
        ctx.lineWidth = e.rank === 'special' || e.rank === 'boss' ? 3 : e.rank === 'elite' ? 2.4 : 1.5;
        ctx.strokeStyle =
          e.rank === 'special' ? '#fde047' :
          e.rank === 'boss' ? '#fb7185' :
          e.rank === 'elite' ? '#c084fc' :
          isChilled ? '#67e8f9' : '#94a3b8';
        ctx.stroke();

        // 怪物护盾环
        if (e.shield > 0) {
          ctx.strokeStyle = '#60a5fa';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.radius + 3, 0, Math.PI * 2);
          ctx.stroke();
        }

        // 内部标识
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(10, Math.round(e.radius * 0.72))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const glyph =
          e.rank === 'special' ? rewardIcons[e.rewardType] || '★' :
          e.rank === 'boss' ? '☠' :
          e.rank === 'elite' ? '◆' :
          e.combatType === 'ranged' ? '◈' : '●';
        ctx.fillText(glyph, e.x, e.y + 1);

        // 血条（非 Boss 或血量不满时显示）
        if (e.rank !== 'boss' && (e.hp < e.maxHp || e.rank !== 'normal')) {
          const bw = Math.max(24, e.radius * 2);
          const bx = e.x - bw / 2;
          const by = e.y - e.radius - 9;
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.fillRect(bx, by, bw, 4);
          ctx.fillStyle = e.rank === 'special' ? '#facc15' : e.rank === 'elite' ? '#c084fc' : '#f87171';
          ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
        }

        // 异常状态小点
        const stKeys = Object.keys(e.statuses);
        if (stKeys.length) {
          const colors = { bleed: '#ef4444', burn: '#f97316', poison: '#4ade80', shock: '#facc15', chill: '#38bdf8', freeze: '#bae6fd', vulnerable: '#e879f9', weak: '#94a3b8' };
          stKeys.slice(0, 4).forEach((sk, idx) => {
            ctx.fillStyle = colors[sk] || '#fff';
            ctx.beginPath();
            ctx.arc(e.x - 9 + idx * 6, e.y + e.radius + 5, 2.5, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        ctx.restore();
      }
    }

    drawPlayerAndOrbitShields(ctx, engine, nowSec, accentColor) {
      const p = engine.player;
      const hero = ASTRAL.DATA.HEROES.find((h) => h.id === engine.heroId) || ASTRAL.DATA.HEROES[0];

      // 环绕护盾 (orbit_shield)
      for (const s of engine.summons) {
        if (s.archetype !== 'orbit_shield') continue;
        const exp = this.isConstructExpiring(s);
        ctx.save();
        ctx.globalAlpha = exp ? 0.4 + 0.5 * Math.abs(Math.sin(nowSec * 15)) : 0.92;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.strokeStyle = exp ? '#fef08a' : '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.interceptRadiusPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🛡', s.x, s.y + 1);
        ctx.restore();
      }

      // 玩家棋子
      ctx.save();
      ctx.translate(p.x, p.y);

      // 玩家护盾外圈
      if (engine.shield > 0) {
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, engine.PLAYER_RADIUS + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(0, 0, engine.PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = p.hitFlash > 0 ? '#ef4444' : '#1e293b';
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = accentColor || hero.color;
      ctx.stroke();

      ctx.fillStyle = '#fff5d7';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hero.icon, 0, 1);

      ctx.restore();
    }

    // L2：高饱和红/橙敌方蓄力几何预警框 (Doc 10 §2.4 & 18 §2.2)
    drawEnemyTelegraphs(ctx, engine) {
      for (const e of engine.enemies) {
        if (e.dead || !e.telegraph) continue;
        const tg = e.telegraph;
        const prog = Math.min(1, tg.elapsed / Math.max(0.05, tg.windup));
        ctx.save();

        if (tg.kind === 'sector') {
          ctx.beginPath();
          ctx.moveTo(tg.x, tg.y);
          ctx.arc(tg.x, tg.y, tg.r, tg.angle - tg.halfArc, tg.angle + tg.halfArc);
          ctx.closePath();
          ctx.fillStyle = `rgba(239, 68, 68, ${0.12 + prog * 0.25})`;
          ctx.fill();
          ctx.strokeStyle = '#ff5757';
          ctx.lineWidth = 2;
          ctx.stroke();

          // 内部填充推进度
          ctx.beginPath();
          ctx.moveTo(tg.x, tg.y);
          ctx.arc(tg.x, tg.y, tg.r * prog, tg.angle - tg.halfArc, tg.angle + tg.halfArc);
          ctx.closePath();
          ctx.fillStyle = 'rgba(255, 87, 87, 0.35)';
          ctx.fill();
        } else if (tg.kind === 'circle') {
          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
          ctx.fill();
          ctx.strokeStyle = '#ff5757';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(tg.x, tg.y, tg.r * prog, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.34)';
          ctx.fill();
        } else if (tg.kind === 'beam') {
          ctx.translate(tg.x, tg.y);
          ctx.rotate(tg.angle);
          ctx.fillStyle = `rgba(239, 68, 68, ${0.14 + prog * 0.3})`;
          ctx.fillRect(0, -tg.width / 2, tg.length, tg.width);
          ctx.strokeStyle = '#ff5757';
          ctx.lineWidth = 2;
          ctx.strokeRect(0, -tg.width / 2, tg.length, tg.width);
        } else if (tg.kind === 'dash') {
          const ang = Math.atan2(tg.ty - tg.sy, tg.tx - tg.sx);
          const len = Math.hypot(tg.tx - tg.sx, tg.ty - tg.sy);
          ctx.translate(tg.sx, tg.sy);
          ctx.rotate(ang);
          ctx.fillStyle = `rgba(251, 146, 60, ${0.12 + prog * 0.25})`;
          ctx.fillRect(0, -tg.width / 2, len, tg.width);
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 2;
          ctx.strokeRect(0, -tg.width / 2, len, tg.width);
        } else if (tg.kind === 'barrage') {
          // 发射点圆 + 含弹体直径的弹道预告线
          ctx.strokeStyle = 'rgba(255, 120, 80, 0.72)';
          ctx.lineWidth = 10; // 包含弹体直径
          for (let i = 0; i < tg.count; i++) {
            const a = tg.angle + (i - (tg.count - 1) / 2) * tg.spreadRad;
            ctx.beginPath();
            ctx.moveTo(tg.launchX, tg.launchY);
            ctx.lineTo(tg.launchX + Math.cos(a) * 180, tg.launchY + Math.sin(a) * 180);
            ctx.strokeStyle = `rgba(255, 87, 87, ${0.15 + prog * 0.22})`;
            ctx.stroke();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#ff7b54';
            ctx.stroke();
            ctx.lineWidth = 10;
          }
          ctx.fillStyle = '#ff5757';
          ctx.beginPath();
          ctx.arc(tg.launchX, tg.launchY, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawEnemyProjectiles(ctx, engine) {
      for (const b of engine.enemyProjs) {
        ctx.save();
        ctx.fillStyle = '#ff4d6d';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius + 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe5ec';
        ctx.beginPath();
        ctx.arc(b.x, b.y, Math.max(2, b.radius - 2), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawFloatTexts(ctx, engine) {
      for (const ft of engine.floatTexts) {
        const a = Math.max(0, ft.life / ft.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = ft.big ? '900 15px system-ui,sans-serif' : '700 12px system-ui,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }
    }

    drawTopAnchors(ctx, engine, nowSec) {
      const p = engine.player;
      ctx.save();
      // 玩家中心高对比受击判定锚点
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 无敌帧闪烁轮廓
      if (p.invuln > 0) {
        ctx.strokeStyle = `rgba(255, 245, 215, ${0.4 + 0.5 * Math.abs(Math.sin(nowSec * 22))})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, engine.PLAYER_RADIUS + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ASTRAL.ArenaRenderer = ArenaRenderer;
})(window);

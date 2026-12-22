// Canvas 2D 暗黑星界秘仪风高质感竞技场渲染器
(function (root) {
  'use strict';

  class ArenaRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      // 静态星尘背景点
      this.stars = Array.from({ length: 72 }, () => ({
        x: Math.random() * 860,
        y: Math.random() * 560,
        r: 0.6 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        hue: Math.random() < 0.3 ? '#e2c275' : (Math.random() < 0.6 ? '#a78bfa' : '#94a3b8'),
      }));
    }

    render(engine) {
      const ctx = this.ctx;
      const W = engine.arenaW;
      const H = engine.arenaH;
      const t = engine.timeElapsed || 0;

      // 1. 深邃星界径向渐变底色
      const bgGrad = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.68);
      bgGrad.addColorStop(0, '#11162a');
      bgGrad.addColorStop(0.55, '#090c18');
      bgGrad.addColorStop(1, '#04050b');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. 闪烁星尘
      for (const st of this.stars) {
        const a = 0.22 + 0.35 * Math.sin(t * 1.6 + st.phase);
        ctx.fillStyle = st.hue;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 3. 暗黑符文网格
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.065)';
      ctx.lineWidth = 1;
      const step = 48;
      ctx.beginPath();
      for (let x = step; x < W; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
      }
      for (let y = step; y < H; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
      }
      ctx.stroke();

      // 4. 缓慢旋转的中央星界法阵
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.strokeStyle = 'rgba(226, 194, 117, 0.10)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 155, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(t * 0.08);
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, 138, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 内六芒星几何线
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.08)';
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3;
          const px = Math.cos(ang) * 132;
          const py = Math.sin(ang) * 132;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();

      // 5. 地面冲击波 / 剑气 / 天罚光柱
      for (const ef of engine.effects) {
        const ratio = Math.max(0, ef.life / ef.maxLife);
        ctx.save();
        if (ef.kind === 'ring') {
          const r = ef.radius * (0.38 + 0.62 * (1 - ratio));
          ctx.strokeStyle = ef.color;
          ctx.globalAlpha = ratio * 0.9;
          ctx.lineWidth = 2.8;
          ctx.shadowColor = ef.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(ef.x, ef.y, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = ef.color;
          ctx.globalAlpha = ratio * 0.16;
          ctx.fill();
        } else if (ef.kind === 'slash') {
          ctx.translate(ef.x, ef.y);
          ctx.rotate(ef.angle);
          ctx.globalAlpha = ratio * 0.85;
          const grad = ctx.createRadialGradient(0, 0, ef.radius * 0.2, 0, 0, ef.radius);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(0.7, ef.color);
          grad.addColorStop(1, '#ffffff');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, ef.radius, -ef.arc / 2, ef.arc / 2);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, ef.radius, -ef.arc / 2, ef.arc / 2);
          ctx.stroke();
        } else if (ef.kind === 'beam') {
          ctx.globalAlpha = ratio;
          const grad = ctx.createLinearGradient(ef.x - 22, 0, ef.x + 22, 0);
          grad.addColorStop(0, 'rgba(56,189,248,0)');
          grad.addColorStop(0.5, '#e0f2fe');
          grad.addColorStop(1, 'rgba(56,189,248,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(ef.x - 22, 0, 44, ef.y + 14);
        }
        ctx.restore();
      }

      // 6. 金币掉落（棱形星币）
      for (const p of engine.pickups) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.moveTo(0, -5.5);
        ctx.lineTo(4.5, 0);
        ctx.lineTo(0, 5.5);
        ctx.lineTo(-4.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 7. 构装召唤物与能量连线
      for (const s of engine.summons) {
        ctx.save();
        if (s.type === 'turret') {
          // 玩家与浮游炮间的细微星能牵引线
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(engine.player.x, engine.player.y);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
        }
        ctx.translate(s.x, s.y);
        if (s.type === 'turret') {
          ctx.rotate(s.angle * 2);
          ctx.strokeStyle = '#bae6fd';
          ctx.fillStyle = 'rgba(56,189,248,0.34)';
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 10;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(10, 0);
          ctx.lineTo(0, 10);
          ctx.lineTo(-10, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (s.type === 'guard') {
          ctx.strokeStyle = '#7dd3fc';
          ctx.fillStyle = 'rgba(14,165,233,0.4)';
          ctx.shadowColor = '#0ea5e9';
          ctx.shadowBlur = 10;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + t * 0.8;
            const px = Math.cos(a) * 13;
            const py = Math.sin(a) * 13;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = '#7dd3fc';
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(0, 0, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 8. 敌人差异化几何徽章（Slime圆 / Runner三角 / Brute方盾 / Wisp菱形 / Elite&Boss多角星环）
      for (const e of engine.enemies) {
        ctx.save();
        ctx.translate(e.x, e.y);

        // 脚下阴影
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(0, e.radius * 0.8, e.radius * 0.85, e.radius * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();

        // 浸毒光环
        if (e.soakedTimer > 0) {
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.82)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const fill = e.hitFlash > 0 ? '#ffffff' : e.color;
        ctx.fillStyle = fill;
        ctx.strokeStyle = e.isBoss ? '#fef08a' : (e.isElite ? '#fecdd3' : '#0f172a');
        ctx.lineWidth = e.isBoss ? 3.5 : (e.isElite ? 2.8 : 2);
        if (e.isBoss || e.isElite) {
          ctx.shadowColor = e.color;
          ctx.shadowBlur = 14;
        }

        this._drawEnemyBody(ctx, e, t);

        // 血条
        ctx.shadowBlur = 0;
        const bw = Math.max(26, e.radius * 2.1);
        const hpRatio = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(9, 13, 26, 0.9)';
        ctx.fillRect(-bw / 2, -e.radius - 10, bw, 4.5);
        ctx.fillStyle = e.isBoss ? '#facc15' : (e.isElite ? '#fb7185' : '#f43f5e');
        ctx.fillRect(-bw / 2, -e.radius - 10, bw * hpRatio, 4.5);

        if (e.poison > 0 || e.vulnerable > 0) {
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          let tag = '';
          if (e.poison > 0) tag += `☣${e.poison}`;
          if (e.vulnerable > 0) tag += ` 🔻${e.vulnerable}`;
          ctx.fillStyle = '#020617';
          ctx.fillText(tag.trim(), 1, e.radius + 14);
          ctx.fillStyle = e.poison > 0 ? '#4ade80' : '#e879f9';
          ctx.fillText(tag.trim(), 0, e.radius + 13);
        }
        ctx.restore();
      }

      // 9. 发光弹道与拖尾
      for (const pr of engine.projectiles) {
        ctx.save();
        ctx.strokeStyle = pr.color;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = pr.radius * 1.25;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pr.x, pr.y);
        ctx.lineTo(pr.x - pr.vx * 0.036, pr.y - pr.vy * 0.036);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = pr.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 10. 粒子火花
      for (const pt of (engine.particles || [])) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11. 玩家星界代行者徽章
      const pl = engine.player;
      const heroColor = (engine.hero && engine.hero.color) || '#e2c275';
      ctx.save();
      ctx.translate(pl.x, pl.y);

      // 旋转外星环
      ctx.save();
      ctx.rotate(t * 1.4);
      ctx.strokeStyle = heroColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, pl.radius + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 朝向指示尖角
      const faceAng = Math.atan2(pl.facingY || 0, pl.facingX || 1);
      ctx.save();
      ctx.rotate(faceAng);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(pl.radius + 11, 0);
      ctx.lineTo(pl.radius + 4, -4);
      ctx.lineTo(pl.radius + 4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 核心徽章
      const plGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, pl.radius);
      plGrad.addColorStop(0, '#ffffff');
      plGrad.addColorStop(0.45, pl.hitFlash > 0 ? '#f87171' : heroColor);
      plGrad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = plGrad;
      ctx.shadowColor = heroColor;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(0, 0, pl.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#090b14';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((engine.hero && engine.hero.icon) || '✦', 0, 1);

      // 玩家脚下血条
      const pRatio = Math.max(0, pl.hp / pl.maxHp);
      ctx.fillStyle = 'rgba(9, 13, 26, 0.92)';
      ctx.fillRect(-24, pl.radius + 11, 48, 5.5);
      ctx.fillStyle = pRatio > 0.35 ? '#4ade80' : '#fb7185';
      ctx.fillRect(-24, pl.radius + 11, 48 * pRatio, 5.5);
      ctx.restore();

      // 12. 跳字
      for (const f of engine.floatTexts) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
        ctx.font = `800 ${f.size}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#020617';
        ctx.fillText(f.text, f.x + 1.2, f.y + 1.2);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      // 13. 边角暗角光晕（增强沉浸感）
      const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.65);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(2,4,10,0.45)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }

    _drawEnemyBody(ctx, e, t) {
      const r = e.radius;
      if (e.typeKey === 'runner') {
        // 尖锐飞镖三角
        ctx.save();
        ctx.rotate(t * 4);
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3;
          const px = Math.cos(a) * r * 1.15;
          const py = Math.sin(a) * r * 1.15;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (e.typeKey === 'brute') {
        // 重装八边形
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (e.typeKey === 'wisp') {
        // 发光四芒菱形
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.2);
        ctx.lineTo(r * 0.9, 0);
        ctx.lineTo(0, r * 1.2);
        ctx.lineTo(-r * 0.9, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (e.isBoss || e.isElite) {
        // 精英/BOSS 旋转多角星徽章
        ctx.save();
        ctx.rotate(t * (e.isBoss ? 0.7 : 1.1));
        const pts = e.isBoss ? 8 : 6;
        ctx.beginPath();
        for (let i = 0; i < pts * 2; i++) {
          const rad = i % 2 === 0 ? r : r * 0.68;
          const a = (i * Math.PI) / pts;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        // 标准星尘蚀灵圆球 + 内高光
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.arc(-r * 0.28, -r * 0.28, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  root.GAME_RENDERER = { ArenaRenderer };
})(window);

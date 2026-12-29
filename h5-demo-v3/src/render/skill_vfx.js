// Per-Skill Procedural VFX Registry for ALL 59 Cards in H5 Demo v3
// Every card has a distinct visual motif, palette, camera punch weight, and audio category.

const TWO_PI = Math.PI * 2;

export const SKILL_VFX_MAP = Object.freeze({
  // ==================== BASIC (2) ====================
  card_strike:             { motif: 'single_slash',     color: '#F6D98B', secondary: '#FB923C', sfx: 'skill_slash',    shake: 1.5 },
  card_defend:             { motif: 'hex_shield',       color: '#38BDF8', secondary: '#BAE6FD', sfx: 'skill_shield',   shake: 0.6 },

  // ==================== AEGIS: SHIELD & EXHAUST (13) ====================
  card_shield_slam:        { motif: 'shield_slam',      color: '#FBBF24', secondary: '#38BDF8', sfx: 'skill_slam',     shake: 4.2 },
  card_aegis_pulse:        { motif: 'aegis_vortex',     color: '#38BDF8', secondary: '#F6D98B', sfx: 'skill_shield',   shake: 2.2 },
  card_refract_slash:      { motif: 'prism_x_slash',    color: '#67E8F9', secondary: '#FBBF24', sfx: 'skill_slash',    shake: 2.4 },
  card_ember_fuel:         { motif: 'ember_spiral',     color: '#FB923C', secondary: '#FDE047', sfx: 'skill_buff',     shake: 1.2 },
  card_ember_storm:        { motif: 'ember_lightning',  color: '#FB923C', secondary: '#FEF08A', sfx: 'skill_lightning',shake: 4.5, callout: true },
  card_purify_flame:       { motif: 'purify_ring',      color: '#F97316', secondary: '#FEF3C7', sfx: 'skill_slam',     shake: 3.4, callout: true },
  card_molten_burst:       { motif: 'molten_shatter',   color: '#F97316', secondary: '#FBBF24', sfx: 'skill_ultimate', shake: 5.5, callout: true },
  card_dauntless_wall:     { motif: 'power_fortress',   color: '#FBBF24', secondary: '#38BDF8', sfx: 'skill_power',    shake: 2.4, callout: true },
  card_corrupted_pact:     { motif: 'power_corrupt',    color: '#C084FC', secondary: '#FB923C', sfx: 'skill_power',    shake: 3.0, callout: true },
  card_celestial_verdict:  { motif: 'celestial_beam',   color: '#FDE68A', secondary: '#38BDF8', sfx: 'skill_ultimate', shake: 7.2, callout: true },
  card_eternal_bastion:    { motif: 'bastion_dome',     color: '#38BDF8', secondary: '#FDE68A', sfx: 'skill_shield',   shake: 2.8, callout: true },
  card_aegis_reap:         { motif: 'shield_scythe',    color: '#FBBF24', secondary: '#38BDF8', sfx: 'skill_slash',    shake: 3.6 },
  card_footwork_stance:    { motif: 'power_wind',       color: '#38BDF8', secondary: '#A5F3FC', sfx: 'skill_power',    shake: 1.8, callout: true },

  // ==================== SHIV: DERIVED & DISCARD (15) ====================
  card_blade_flurry:       { motif: 'blade_fan',        color: '#34D399', secondary: '#D1FAE5', sfx: 'skill_slash',    shake: 1.6 },
  card_precise_dance:      { motif: 'pierce_thrust',    color: '#34D399', secondary: '#F43F5E', sfx: 'skill_slash',    shake: 2.2 },
  card_tactical_discard:   { motif: 'card_swirl',       color: '#C084FC', secondary: '#38BDF8', sfx: 'skill_buff',     shake: 1.0 },
  card_shadow_instinct:    { motif: 'shadow_daggers',   color: '#10B981', secondary: '#A78BFA', sfx: 'skill_slash',    shake: 2.6 },
  card_venom_catalyst:     { motif: 'toxic_catalyst',   color: '#22C55E', secondary: '#F43F5E', sfx: 'skill_magic',    shake: 4.0, callout: true },
  card_finisher_strike:    { motif: 'finisher_flurry',  color: '#F43F5E', secondary: '#FDE047', sfx: 'skill_slash',    shake: 4.8, callout: true },
  card_blade_temper:       { motif: 'iaido_cut',        color: '#E2E8F0', secondary: '#FBBF24', sfx: 'skill_slash',    shake: 2.4 },
  card_flex_surge:         { motif: 'adrenaline_surge', color: '#FB7185', secondary: '#FBBF24', sfx: 'skill_buff',     shake: 2.2 },
  card_inflame_aura:       { motif: 'power_flame',      color: '#F43F5E', secondary: '#FB923C', sfx: 'skill_power',    shake: 2.8, callout: true },
  card_shadow_boomerang:   { motif: 'boomerang_sweep',  color: '#34D399', secondary: '#C084FC', sfx: 'skill_slash',    shake: 3.4 },
  card_shadow_volley:      { motif: 'dagger_volley',    color: '#34D399', secondary: '#FB7185', sfx: 'skill_slash',    shake: 2.8 },
  card_venom_edge:         { motif: 'power_venom',      color: '#22C55E', secondary: '#A855F7', sfx: 'skill_power',    shake: 2.0, callout: true },
  card_thousand_resonance: { motif: 'power_blades',     color: '#34D399', secondary: '#FDE68A', sfx: 'skill_power',    shake: 3.0, callout: true },
  card_rupture_finisher:   { motif: 'blood_rend',       color: '#F43F5E', secondary: '#FECDD3', sfx: 'skill_slam',     shake: 4.5 },
  card_finale_blades:      { motif: 'blade_rain_ult',   color: '#34D399', secondary: '#FDE68A', sfx: 'skill_ultimate', shake: 6.8, callout: true },

  // ==================== SUMMON: CONSTRUCTS & SWARM (12) ====================
  card_grey_hunters:       { motif: 'summon_hunters',   color: '#2DD4BF', secondary: '#E2E8F0', sfx: 'skill_summon',   shake: 1.8 },
  card_jade_turret:        { motif: 'summon_turret',    color: '#2DD4BF', secondary: '#F6D98B', sfx: 'skill_summon',   shake: 1.8 },
  card_swarm_salvo:        { motif: 'swarm_salvo',      color: '#2DD4BF', secondary: '#FBBF24', sfx: 'skill_magic',    shake: 3.2 },
  card_astral_orbit_shield:{ motif: 'orbit_shield_fx',  color: '#38BDF8', secondary: '#2DD4BF', sfx: 'skill_shield',   shake: 1.6 },
  card_whirling_blades:    { motif: 'sawblade_ring',    color: '#2DD4BF', secondary: '#34D399', sfx: 'skill_slash',    shake: 2.2 },
  card_starlight_command:  { motif: 'power_constell',   color: '#FBBF24', secondary: '#2DD4BF', sfx: 'skill_power',    shake: 2.2, callout: true },
  card_pack_hunt:          { motif: 'power_hunt',       color: '#2DD4BF', secondary: '#FB923C', sfx: 'skill_power',    shake: 2.2, callout: true },
  card_legion_resonance:   { motif: 'power_legion',     color: '#2DD4BF', secondary: '#FDE68A', sfx: 'skill_power',    shake: 2.8, callout: true },
  card_legion_sacrifice:   { motif: 'sacrifice_summon', color: '#FB923C', secondary: '#2DD4BF', sfx: 'skill_summon',   shake: 2.8 },
  card_overclock_array:    { motif: 'overclock_surge',  color: '#2DD4BF', secondary: '#FACC15', sfx: 'skill_lightning',shake: 3.2, callout: true },
  card_feast_fang:         { motif: 'spectral_jaws',    color: '#FB7185', secondary: '#2DD4BF', sfx: 'skill_slam',     shake: 3.8 },
  card_tyrant_construct:   { motif: 'tyrant_stomp',     color: '#2DD4BF', secondary: '#FACC15', sfx: 'skill_ultimate', shake: 6.5, callout: true },

  // ==================== ECHO: DRAW, CHARGE, SHUFFLE & ECHO (13) ====================
  card_double_echo:        { motif: 'echo_mirror',      color: '#A78BFA', secondary: '#FDE68A', sfx: 'skill_magic',    shake: 1.6 },
  card_astral_accel:       { motif: 'astral_accel',     color: '#38BDF8', secondary: '#FDE68A', sfx: 'skill_buff',     shake: 1.6 },
  card_overload_draw:      { motif: 'card_draw_burst',  color: '#C084FC', secondary: '#FBBF24', sfx: 'skill_buff',     shake: 1.5 },
  card_cycle_nova:         { motif: 'cycle_mandala',    color: '#A78BFA', secondary: '#FBBF24', sfx: 'skill_magic',    shake: 4.6, callout: true },
  card_ember_reignite:     { motif: 'power_phoenix',    color: '#FB923C', secondary: '#C084FC', sfx: 'skill_power',    shake: 2.6, callout: true },
  card_void_borrow:        { motif: 'void_implosion',   color: '#9333EA', secondary: '#F43F5E', sfx: 'skill_slam',     shake: 4.8 },
  card_dark_embrace:       { motif: 'power_eclipse',    color: '#8B5CF6', secondary: '#E9D5FF', sfx: 'skill_power',    shake: 2.2, callout: true },
  card_cycle_ritual:       { motif: 'power_zodiac',     color: '#C084FC', secondary: '#F6D98B', sfx: 'skill_power',    shake: 2.4, callout: true },
  card_eternal_echo:       { motif: 'power_infinity',   color: '#A78BFA', secondary: '#22D3EE', sfx: 'skill_power',    shake: 2.6, callout: true },
  card_astral_singularity: { motif: 'singularity_ult',  color: '#A855F7', secondary: '#38BDF8', sfx: 'skill_ultimate', shake: 7.4, callout: true },
  card_chronos_rewind:     { motif: 'chronos_clock',    color: '#FBBF24', secondary: '#34D399', sfx: 'skill_magic',    shake: 2.2, callout: true },
  card_soul_harvest:       { motif: 'soul_meteor',      color: '#C084FC', secondary: '#38BDF8', sfx: 'skill_slam',     shake: 5.0 },
  card_limit_break:        { motif: 'limit_break_ult',  color: '#FACC15', secondary: '#F43F5E', sfx: 'skill_ultimate', shake: 6.2, callout: true },

  // ==================== DERIVED 0-COST EXHAUST CARDS (2) ====================
  card_shiv:               { motif: 'shiv_lance',       color: '#34D399', secondary: '#ECFDF5', sfx: 'skill_slash',    shake: 1.0 },
  card_crystal_shard:      { motif: 'prism_shatter',    color: '#38BDF8', secondary: '#C084FC', sfx: 'skill_magic',    shake: 2.0 },

  // ==================== STATUS INTERFERENCE CARDS (2) ====================
  card_status_burn:        { motif: 'status_burn',      color: '#EA580C', secondary: '#7F1D1D', sfx: 'card_exhaust',   shake: 0.8 },
  card_status_rot:         { motif: 'status_rot',       color: '#9333EA', secondary: '#3B0764', sfx: 'card_exhaust',   shake: 0.8 },
});

export function getSkillVfxSpec(cardId, fallback = {}) {
  if (cardId && SKILL_VFX_MAP[cardId]) return SKILL_VFX_MAP[cardId];
  const arch = fallback.archetype || 'basic';
  const color = arch === 'aegis' ? '#FBBF24' : arch === 'shiv' ? '#34D399' : arch === 'summon' ? '#2DD4BF' : arch === 'echo' ? '#A78BFA' : '#F6D98B';
  return {
    motif: fallback.radius ? 'cycle_mandala' : 'single_slash',
    color,
    secondary: '#FFFBEB',
    sfx: fallback.radius ? 'skill_magic' : 'skill_slash',
    shake: fallback.radius ? 2.5 : 1.5,
  };
}

/**
 * Spawns bespoke procedural visuals onto the arena renderer via `api`.
 * All friendly skill effects render on L6 (below L2 enemy danger telegraphs) for crystal-clear readability.
 */
export function spawnSkillVfx(api, ev) {
  const spec = getSkillVfxSpec(ev.cardId, { archetype: ev.archetype, radius: ev.r || ev.radius });
  const x = ev.x ?? 0;
  const y = ev.y ?? 0;
  const fx = ev.fromX ?? x;
  const fy = ev.fromY ?? y;
  const r = Math.max(0, Number(ev.r ?? ev.radius ?? 0));
  const hits = Math.max(1, Math.min(12, Math.round(Number(ev.hits) || 1)));
  const targets = Array.isArray(ev.targets) ? ev.targets : [];
  const ang = Math.atan2(y - fy, x - fx);
  const col = spec.color;
  const sec = spec.secondary;

  if (spec.shake) {
    const mult = ev.upgraded ? 1.18 : 1.0;
    const hitBoost = ev.hitCount >= 5 ? 1.25 : 1.0;
    api.shake(spec.shake * mult * hitBoost);
  }
  if (spec.callout && ev.cardName) {
    api.callout(fx, fy - 34, `${ev.cardName}!`, col, { scale: ev.manual || ev.exhaust ? 1.18 : 1.02 });
  }

  switch (spec.motif) {
    case 'single_slash': {
      api.beam(fx, fy, x, y, col, '#FFFBEB', 2.4, 0, 0.16, 'lance');
      api.slashLine(x, y, ang + 0.65, 54, 5.5, col, '#FFFBEB', 0, 0.22, 0.25);
      api.sparks(x, y, sec, 7, 130);
      break;
    }

    case 'shiv_lance': {
      api.beam(fx, fy, x, y, col, '#FFFFFF', 2.6, 0, 0.14, 'lance');
      api.slashLine(x, y, ang, 38, 3.8, col, '#FFFFFF', 0.02, 0.16, 0);
      api.sparks(x, y, col, 6, 150);
      break;
    }

    case 'iaido_cut': {
      api.beam(fx, fy, x, y, sec, '#FFFFFF', 2.2, 0, 0.15, 'lance');
      api.slashLine(x, y, ang - 0.35, 76, 6.5, '#FFFFFF', sec, 0, 0.24, 0.12);
      api.ring(x, y, 6, 44, sec, { lineWidth: 2.2, ttl: 0.24 });
      api.sparks(x, y, sec, 10, 175);
      break;
    }

    case 'pierce_thrust': {
      for (let i = 0; i < 2; i++) {
        const off = (i - 0.5) * 0.16;
        api.beam(fx, fy, x + Math.cos(ang + off) * 18, y + Math.sin(ang + off) * 18, i === 0 ? col : sec, '#FFFFFF', 3.0, i * 0.05, 0.18, 'lance');
        api.slashLine(x, y, ang + off, 64, 4.5, i === 0 ? col : sec, '#FFFFFF', i * 0.05, 0.2, 0);
      }
      api.sparks(x, y, sec, 9, 140);
      break;
    }

    case 'prism_x_slash': {
      api.beam(fx, fy, x, y, col, '#FFFFFF', 2.8, 0, 0.18, 'lance');
      api.slashLine(x, y, 0.78, 66, 5.5, col, '#FFFFFF', 0, 0.24, 0.18);
      api.slashLine(x, y, -0.78, 66, 5.5, sec, '#FFFFFF', 0.06, 0.24, -0.18);
      api.glyph(fx, fy, 16, 42, col, sec, 'prism_shatter', 0, 2.5, 0, 0.32);
      api.sparks(x, y, col, 10, 150);
      break;
    }

    case 'shadow_daggers': {
      const count = Math.max(1, hits);
      for (let i = 0; i < count; i++) {
        const delay = i * 0.045;
        const spread = (i - (count - 1) * 0.5) * 0.24;
        api.beam(fx, fy, x + Math.cos(ang + spread) * 14, y + Math.sin(ang + spread) * 14, i % 2 === 0 ? col : sec, '#ECFDF5', 3.2, delay, 0.2, 'curve');
        api.slashLine(x, y, ang + spread + (i % 2 === 0 ? 0.5 : -0.5), 52, 4.6, i % 2 === 0 ? col : sec, '#FFFFFF', delay + 0.03, 0.2, 0.2);
      }
      api.sparks(x, y, col, 8 + count * 2, 165);
      break;
    }

    case 'dagger_volley': {
      for (let i = 0; i < hits; i++) {
        const delay = i * 0.05;
        const spread = (i - (hits - 1) * 0.5) * 0.28;
        api.beam(fx, fy, x, y, i % 2 === 0 ? col : sec, '#FFFFFF', 3.2, delay, 0.18, 'curve');
        api.slashLine(x, y, ang + spread, 56, 4.8, i % 2 === 0 ? col : sec, '#FFFFFF', delay + 0.02, 0.19, 0.15);
      }
      api.sparks(x, y, sec, 12, 170);
      break;
    }

    case 'finisher_flurry': {
      const n = Math.min(10, Math.max(2, hits));
      for (let i = 0; i < n; i++) {
        const delay = i * 0.035;
        const a = (TWO_PI * i) / n + 0.4;
        const ox = Math.cos(a) * 12;
        const oy = Math.sin(a) * 12;
        api.slashLine(x + ox, y + oy, a, 72 + Math.min(30, n * 3), 5.6, i === n - 1 ? sec : col, '#FFFFFF', delay, 0.24, 0.2);
      }
      api.ring(x, y, 10, 68 + n * 4, col, { fill: col, lineWidth: 3.4, ttl: 0.36 });
      api.sparks(x, y, sec, 16, 210);
      break;
    }

    case 'blood_rend': {
      api.beam(fx, fy, x, y, col, sec, 3.6, 0, 0.18, 'lance');
      api.slashLine(x, y, 0.72, 86, 7.5, col, '#FFFFFF', 0, 0.28, 0.22);
      api.slashLine(x, y, -0.72, 86, 7.5, col, '#FFFFFF', 0.04, 0.28, -0.22);
      const burstR = ev.consumeBurst ? 118 : 64;
      api.ring(x, y, 10, burstR, col, { fill: col, lineWidth: ev.consumeBurst ? 5 : 3, ttl: 0.42 });
      api.sparks(x, y, col, ev.consumeBurst ? 22 : 12, ev.consumeBurst ? 240 : 170);
      if (ev.consumeBurst) {
        api.callout(x, y - 28, '裂伤引爆!', col, { scale: 1.15 });
      }
      break;
    }

    case 'blade_rain_ult': {
      const rad = r || 210;
      api.ring(x, y, 22, rad, col, { fill: col, lineWidth: 4.2, ttl: 0.56 });
      api.ring(x, y, 10, rad * 0.78, sec, { lineWidth: 2.8, ttl: 0.44 });
      api.glyph(x, y, rad * 0.25, rad, col, sec, 'blade_halo', 0, 4.8, 0, 0.52);
      const slashCount = Math.min(18, 8 + hits * 2);
      for (let i = 0; i < slashCount; i++) {
        const delay = (i % 5) * 0.055;
        const a = (TWO_PI * i) / slashCount + Math.sin(i * 2.1) * 0.4;
        const dist = (0.22 + ((i * 37) % 100) / 145) * rad;
        const sx = x + Math.cos(a) * dist;
        const sy = y + Math.sin(a) * dist;
        api.slashLine(sx, sy, a + 1.1, 62, 5.2, i % 3 === 0 ? sec : col, '#FFFFFF', delay, 0.24, 0.25);
      }
      api.sparks(x, y, col, 22, rad * 1.15);
      break;
    }

    case 'hex_shield': {
      api.glyph(fx, fy, 16, 48, col, sec, 'hex_shield', 0, 0.8, 0, 0.36);
      api.ring(fx, fy, 18, 46, col, { fill: col, lineWidth: 2.8, ttl: 0.32 });
      api.sparks(fx, fy, sec, 6, 85);
      break;
    }

    case 'bastion_dome': {
      api.glyph(fx, fy, 18, 68, col, sec, 'hex_shield', 0, 1.4, 0, 0.55);
      api.glyph(fx, fy, 14, 52, sec, col, 'star_mandala', 0.4, -1.8, 0.06, 0.52);
      api.ring(fx, fy, 14, 74, sec, { fill: col, lineWidth: 3.6, ttl: 0.48 });
      api.sparks(fx, fy, sec, 14, 130);
      break;
    }

    case 'shield_slam': {
      const rad = r || 135;
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 4.5, ttl: 0.42 });
      api.ring(x, y, 10, rad * 0.72, sec, { lineWidth: 3.0, ttl: 0.34 });
      api.glyph(x, y, 20, rad, col, sec, 'molten_shatter', 0, 0.6, 0, 0.4);
      api.sparks(x, y, col, 16, rad * 1.25);
      break;
    }

    case 'aegis_vortex': {
      const rad = r || 125;
      api.glyph(x, y, 18, rad, col, sec, 'hex_shield', 0, 2.2, 0, 0.42);
      api.ring(x, y, 14, rad, sec, { fill: col, lineWidth: 3.2, ttl: 0.38 });
      api.sparks(x, y, sec, 12, rad * 1.05);
      break;
    }

    case 'shield_scythe': {
      const rad = r || 150;
      api.glyph(x, y, rad * 0.35, rad, col, sec, 'boomerang_ring', 0, 7.5, 0, 0.38);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 3.4, ttl: 0.36 });
      api.sparks(x, y, sec, 14, rad * 1.15);
      break;
    }

    case 'ember_spiral': {
      api.glyph(fx, fy, 14, 62, col, sec, 'ember_spiral', 0, 3.2, 0, 0.45);
      api.ring(fx, fy, 12, 58, sec, { lineWidth: 2.6, ttl: 0.35 });
      api.sparks(fx, fy, col, 10, 115);
      break;
    }

    case 'ember_lightning': {
      const rad = r || 195;
      const bolts = Math.min(9, Math.max(2, hits));
      api.ring(x, y, 18, rad, col, { fill: col, lineWidth: 3.5, ttl: 0.5 });
      for (let i = 0; i < bolts; i++) {
        const delay = i * 0.055;
        let bx = x;
        let by = y;
        if (i < targets.length) {
          bx = targets[i].x;
          by = targets[i].y;
        } else if (i > 0) {
          const a = (TWO_PI * i) / bolts;
          const d = rad * (0.28 + (i % 3) * 0.22);
          bx = x + Math.cos(a) * d;
          by = y + Math.sin(a) * d;
        }
        api.pillar(bx, by, (i % 2 === 0 ? -1 : 1) * 18, 250, 16, col, sec, 52, delay, 0.34, 'lightning');
        api.sparks(bx, by, sec, 8, 150);
      }
      break;
    }

    case 'purify_ring': {
      const rad = r || 145;
      api.glyph(x, y, 18, rad, col, sec, 'ember_spiral', 0, 3.8, 0, 0.44);
      api.ring(x, y, 14, rad, col, { fill: col, lineWidth: 4.0, ttl: 0.42 });
      api.ring(x, y, 8, rad * 0.65, sec, { lineWidth: 2.5, ttl: 0.32 });
      api.sparks(x, y, sec, 14, rad * 1.15);
      break;
    }

    case 'molten_shatter': {
      const rad = r || 180;
      api.glyph(x, y, 22, rad, col, sec, 'molten_shatter', 0, 1.5, 0, 0.48);
      api.ring(x, y, 18, rad, col, { fill: col, lineWidth: 5.0, ttl: 0.46 });
      api.ring(x, y, 12, rad * 0.72, sec, { lineWidth: 3.2, ttl: 0.36 });
      api.sparks(x, y, sec, 22, rad * 1.35);
      break;
    }

    case 'celestial_beam': {
      const rad = r || 175;
      api.pillar(x, y, 0, 340, 48, col, sec, rad, 0, 0.56, 'celestial');
      api.glyph(x, y, 20, rad, col, sec, 'star_mandala', 0, 2.2, 0.04, 0.58);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 5.2, ttl: 0.52 });
      api.ring(x, y, 12, rad * 1.15, sec, { lineWidth: 3.0, ttl: 0.58 });
      api.sparks(x, y, col, 26, rad * 1.4);
      break;
    }

    case 'blade_fan': {
      api.glyph(fx, fy, 16, 68, col, sec, 'blade_halo', 0, 4.2, 0, 0.4);
      api.ring(fx, fy, 14, 62, col, { lineWidth: 2.5, ttl: 0.32 });
      api.sparks(fx, fy, col, 12, 130);
      break;
    }

    case 'card_swirl':
    case 'card_draw_burst': {
      api.glyph(fx, fy, 18, 66, col, sec, 'card_swirl', 0, 4.8, 0, 0.44);
      api.ring(fx, fy, 14, 60, sec, { lineWidth: 2.4, ttl: 0.34 });
      api.sparks(fx, fy, sec, 10, 120);
      break;
    }

    case 'toxic_catalyst': {
      const rad = r || 220;
      api.glyph(x, y, 24, rad, col, sec, 'toxic_sigil', 0, 1.8, 0, 0.56);
      api.ring(x, y, 20, rad, col, { fill: col, lineWidth: 4.0, ttl: 0.5 });
      for (let i = 0; i < Math.min(8, targets.length); i++) {
        const t = targets[i];
        api.pillar(t.x, t.y, 0, 95, 16, col, sec, 34, i * 0.03, 0.36, 'ascend');
        api.sparks(t.x, t.y, sec, 6, 110);
      }
      api.sparks(x, y, col, 16, rad * 0.9);
      break;
    }

    case 'boomerang_sweep': {
      const rad = r || 165;
      api.glyph(x, y, rad * 0.3, rad, col, sec, 'boomerang_ring', 0, 9.0, 0, 0.46);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 3.2, ttl: 0.4 });
      api.sparks(x, y, sec, 14, rad * 1.1);
      break;
    }

    case 'adrenaline_surge': {
      api.glyph(fx, fy, 14, 64, col, sec, 'power_aura', 0, 2.0, 0, 0.42);
      api.ring(fx, fy, 12, 68, col, { fill: col, lineWidth: 3.4, ttl: 0.36 });
      api.sparks(fx, fy, sec, 12, 145);
      break;
    }

    case 'summon_hunters':
    case 'summon_turret':
    case 'orbit_shield_fx':
    case 'sawblade_ring':
    case 'sacrifice_summon':
    case 'overclock_surge': {
      const motifKind = spec.motif === 'sawblade_ring' ? 'boomerang_ring' : spec.motif === 'orbit_shield_fx' ? 'hex_shield' : 'power_aura';
      api.glyph(fx, fy, 16, 68, col, sec, motifKind, 0, 3.6, 0, 0.44);
      api.ring(fx, fy, 14, 72, col, { fill: col, lineWidth: 3.0, ttl: 0.38 });
      if (spec.motif === 'overclock_surge') {
        for (let i = 0; i < 4; i++) {
          const a = (TWO_PI * i) / 4;
          api.lightning([{ x: fx, y: fy }, { x: fx + Math.cos(a) * 70, y: fy + Math.sin(a) * 70 }], sec);
        }
      }
      api.sparks(fx, fy, sec, 12, 130);
      break;
    }

    case 'swarm_salvo': {
      const n = Math.min(10, Math.max(2, hits));
      for (let i = 0; i < n; i++) {
        const delay = i * 0.035;
        const tx = targets.length ? targets[i % targets.length].x : x;
        const ty = targets.length ? targets[i % targets.length].y : y;
        api.beam(fx, fy, tx, ty, i % 2 === 0 ? col : sec, '#FFFFFF', 3.4, delay, 0.22, 'curve');
      }
      api.ring(x, y, 8, 56, col, { fill: col, lineWidth: 2.8, ttl: 0.32 });
      api.sparks(x, y, sec, 10 + n, 165);
      break;
    }

    case 'spectral_jaws': {
      const rad = r || 145;
      api.glyph(x, y, rad * 0.85, rad * 0.2, col, sec, 'jaws', ang, 0, 0, 0.38);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 3.6, ttl: 0.4 });
      api.sparks(x, y, col, 16, rad * 1.15);
      break;
    }

    case 'tyrant_stomp': {
      const rad = r || 175;
      api.pillar(fx, fy, 0, 260, 42, col, sec, rad, 0, 0.54, 'summon');
      api.glyph(fx, fy, 20, rad, col, sec, 'molten_shatter', 0, 2.2, 0, 0.5);
      api.ring(fx, fy, 18, rad, col, { fill: col, lineWidth: 5.0, ttl: 0.48 });
      api.ring(fx, fy, 14, rad * 1.15, sec, { lineWidth: 3.0, ttl: 0.54 });
      api.sparks(fx, fy, sec, 24, rad * 1.3);
      break;
    }

    case 'echo_mirror': {
      api.glyph(fx, fy, 16, 62, col, sec, 'card_swirl', 0, -3.5, 0, 0.46);
      api.ring(fx, fy, 12, 64, col, { fill: col, lineWidth: 3.0, ttl: 0.38 });
      api.ring(fx, fy, 22, 82, sec, { lineWidth: 2.2, ttl: 0.44 });
      api.sparks(fx, fy, sec, 12, 120);
      break;
    }

    case 'astral_accel': {
      api.glyph(fx, fy, 16, 64, col, sec, 'clock_rewind', 0, 6.5, 0, 0.44);
      api.ring(fx, fy, 12, 72, col, { lineWidth: 2.8, ttl: 0.34 });
      api.sparks(fx, fy, sec, 12, 160);
      break;
    }

    case 'chronos_clock': {
      api.glyph(fx, fy, 18, 78, col, sec, 'clock_rewind', 0, -5.5, 0, 0.56);
      api.ring(fx, fy, 14, 82, sec, { fill: sec, lineWidth: 3.2, ttl: 0.48 });
      api.sparks(fx, fy, col, 14, 130);
      break;
    }

    case 'cycle_mandala': {
      const rad = r || 185;
      api.glyph(x, y, 22, rad, col, sec, 'star_mandala', 0, 2.8, 0, 0.54);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 4.5, ttl: 0.48 });
      api.ring(x, y, 10, rad * 0.7, sec, { lineWidth: 2.6, ttl: 0.38 });
      api.sparks(x, y, sec, 20, rad * 1.2);
      break;
    }

    case 'void_implosion': {
      const rad = r || 155;
      api.glyph(x, y, rad, 14, col, sec, 'singularity', 0, 5.2, 0, 0.36);
      api.ring(x, y, 16, rad, col, { fill: col, lineWidth: 4.4, ttl: 0.44 });
      api.ring(x, y, rad, 14, sec, { lineWidth: 2.6, ttl: 0.24 });
      api.sparks(x, y, sec, 18, rad * 1.25);
      break;
    }

    case 'singularity_ult': {
      const rad = r || 210;
      api.glyph(x, y, rad * 1.05, 16, col, sec, 'singularity', 0, 6.2, 0, 0.46);
      api.glyph(x, y, 24, rad, sec, col, 'star_mandala', 0, -2.8, 0.1, 0.56);
      api.ring(x, y, rad, 12, sec, { lineWidth: 3.5, ttl: 0.26 });
      api.ring(x, y, 16, rad * 1.06, col, { fill: col, lineWidth: 5.5, ttl: 0.54 });
      for (let i = 0; i < 6; i++) {
        const a = (TWO_PI * i) / 6;
        api.lightning([{ x, y }, { x: x + Math.cos(a) * rad * 0.85, y: y + Math.sin(a) * rad * 0.85 }], sec);
      }
      api.sparks(x, y, col, 28, rad * 1.35);
      break;
    }

    case 'soul_meteor': {
      const rad = r || 165;
      api.pillar(x, y, -110, 310, 34, col, sec, rad, 0, 0.48, 'meteor');
      api.ring(x, y, 14, rad, col, { fill: col, lineWidth: 4.4, ttl: 0.46 });
      api.ring(x, y, 10, rad * 0.65, sec, { lineWidth: 2.8, ttl: 0.34 });
      api.sparks(x, y, sec, 20, rad * 1.25);
      break;
    }

    case 'limit_break_ult': {
      api.pillar(fx, fy, 0, 320, 44, col, sec, 120, 0, 0.58, 'ascend');
      api.glyph(fx, fy, 18, 125, col, sec, 'molten_shatter', 0, 3.0, 0, 0.52);
      api.ring(fx, fy, 14, 130, col, { fill: col, lineWidth: 5.0, ttl: 0.5 });
      api.ring(fx, fy, 10, 92, sec, { lineWidth: 3.2, ttl: 0.4 });
      api.sparks(fx, fy, col, 24, 210);
      break;
    }

    case 'prism_shatter': {
      const rad = r || 135;
      api.glyph(x, y, 14, rad, col, sec, 'prism_shatter', 0, 3.5, 0, 0.38);
      api.ring(x, y, 12, rad, col, { fill: col, lineWidth: 3.0, ttl: 0.34 });
      api.sparks(x, y, sec, 12, rad * 1.15);
      break;
    }

    case 'status_burn':
    case 'status_rot': {
      api.glyph(fx, fy, 10, 44, col, sec, 'status_puff', 0, 2.0, 0, 0.36);
      api.sparks(fx, fy, col, 7, 75);
      break;
    }

    // All Power cards: grand ascension pillar + unique geometric sigil
    case 'power_fortress':
    case 'power_corrupt':
    case 'power_wind':
    case 'power_flame':
    case 'power_venom':
    case 'power_blades':
    case 'power_constell':
    case 'power_hunt':
    case 'power_legion':
    case 'power_phoenix':
    case 'power_eclipse':
    case 'power_zodiac':
    case 'power_infinity': {
      const sigil =
        spec.motif === 'power_fortress' ? 'hex_shield' :
        spec.motif === 'power_blades' || spec.motif === 'power_venom' ? 'blade_halo' :
        spec.motif === 'power_flame' || spec.motif === 'power_corrupt' || spec.motif === 'power_phoenix' || spec.motif === 'power_eclipse' ? 'ember_spiral' :
        spec.motif === 'power_infinity' ? 'card_swirl' :
        'star_mandala';
      api.pillar(fx, fy, 0, 240, 34, col, sec, 84, 0, 0.56, 'ascend');
      api.glyph(fx, fy, 18, 92, col, sec, sigil, 0, 2.4, 0, 0.62);
      api.ring(fx, fy, 14, 96, col, { fill: col, lineWidth: 3.6, ttl: 0.48 });
      api.sparks(fx, fy, sec, 16, 150);
      break;
    }

    default: {
      api.ring(x, y, 14, r || 90, col, { fill: col, lineWidth: 3.0, ttl: 0.36 });
      api.sparks(x, y, sec, 10, 130);
      break;
    }
  }
}

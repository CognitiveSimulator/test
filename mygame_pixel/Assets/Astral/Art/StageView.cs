using System;
using System.Collections.Generic;
using UnityEngine;

namespace Astral {
    // Production-grade Layered 2D Pixel Renderer:
    // L0: Atmospheric pixel arena + subtle viewport framing vignette
    // L1: Ground-plane craters/frost/rune scorches, AoE rings, portals, player footing reticle (UNDER actors)
    // L2: Y-sorted coins, monsters, pets, hero, friendly projectiles
    // L3: Hard-edge palette-ramp impact VFX, Bresenham pixel beams & pooled integer-pixel physics particles
    // L4: Unobstructed hostile danger telegraphs & enemy bullets (always top priority)
    public sealed class StageView {
        const int Cell = 64;
        const int Portal = 17, Pedestal = 18, Shadow = 19, Glint = 20, Hit = 21;
        const int EnragedBoss = 29, SummonPortal = 30, GoldPet = 31;
        const int VfxBase = 32; // Shockwave..GoldAura -> rows 32..39
        const int SideBase = 40, BackBase = 48;
        const int EnragedBossSide = 56, EnragedBossBack = 57, GoldPetSide = 58, GoldPetBack = 59;
        const int SideHit = 60, BackHit = 68;
        const int MaxParticles = 280;
        const int MaxMarks = 16;

        readonly Texture2D sky, stage, dusk, jade, sheet;
        readonly List<Figure> groundVfx = new List<Figure>(64);
        readonly List<Figure> worldActors = new List<Figure>(256);
        readonly List<Figure> overVfx = new List<Figure>(64);
        readonly List<Figure> dangerVfx = new List<Figure>(64);

        // Cosmetic-only RNG (strictly isolated from deterministic Battle PRNG)
        uint rngState = 0x5A17C39Du;
        int lastBattleId = -1;
        float lastSimTime = -1f;
        float congestion = 1f;
        readonly HashSet<int> seenFx = new HashSet<int>();
        readonly HashSet<int> frameFxIds = new HashSet<int>();
        enum ViewDir : byte { Front, Side, Back }
        struct FacingState { public ViewDir view; public bool mirror; }
        readonly Dictionary<int, FacingState> actorFacing = new Dictionary<int, FacingState>(128);
        readonly HashSet<int> activeActorIds = new HashSet<int>();

        struct PixelParticle {
            public float x, y, vx, vy, g, drag, bounce, groundY, life, maxLife;
            public byte size, ramp;
            public bool over; // true = L3 overhead, false = L1 ground sparks
        }
        readonly PixelParticle[] particles = new PixelParticle[MaxParticles];
        int particleCount;

        enum MarkKind : byte { Crater, Frost, Rune, StarScorch }
        struct GroundMark {
            public float x, y, radius, age, duration, emberAcc;
            public MarkKind kind;
            public byte ramp;
            public int seed;
        }
        readonly GroundMark[] marks = new GroundMark[MaxMarks];
        int markCount;

        static readonly Color White = Color.white;
        static readonly Color Danger = new Color(1f, .29f, .34f);
        static readonly Color Aqua = new Color(.42f, .92f, 1f);
        static readonly Color Emerald = new Color(.45f, 1f, .74f);
        static readonly Color Gold = new Color(1f, .84f, .44f);
        static readonly Color FootRim = new Color(.06f, .09f, .18f, .62f);

        // Restricted master-palette 5-step color-temperature ramps (zero muddy alpha haze)
        static Color Hex(uint rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);
        static readonly Color[,] Ramps = {
            // 0: StarBlue / Frost
            { Hex(0xf5fbff), Hex(0xc8f4ff), Hex(0x8fe2ff), Hex(0x4ca3e8), Hex(0x1b3358) },
            // 1: SolarGold
            { Hex(0xf5fbff), Hex(0xfff6c4), Hex(0xffd966), Hex(0xe5a632), Hex(0x5e3418) },
            // 2: SpiritJade
            { Hex(0xf5fbff), Hex(0xccffdb), Hex(0x8cf0a8), Hex(0x38b87c), Hex(0x143d33) },
            // 3: CrimsonFire
            { Hex(0xf5fbff), Hex(0xfff6c4), Hex(0xff6d3b), Hex(0xe03c52), Hex(0x4a1426) },
            // 4: VoidViolet
            { Hex(0xf5fbff), Hex(0xdc9eff), Hex(0xa05cd6), Hex(0x63318f), Hex(0x2f1847) },
            // 5: CrushedRock / Debris
            { Hex(0xff8c7a), Hex(0xa86424), Hex(0x556078), Hex(0x2d3345), Hex(0x14101d) },
        };

        static Texture2D Load(string name) {
            var tex = Resources.Load<Texture2D>("StarPixel/" + name);
            if (tex != null) { tex.filterMode = FilterMode.Point; tex.wrapMode = TextureWrapMode.Clamp; }
            return tex;
        }

        public StageView(Camera camera) {
            sky = Load("Sky");
            stage = Load("Arena");
            dusk = Load("ArenaDusk");
            jade = Load("ArenaJade");
            sheet = Load("Atlas");
        }

        public void Dispose() { }

        float NextFloat() {
            rngState = rngState * 1664525u + 1013904223u;
            return (rngState & 0x00FFFFFFu) / 16777216f;
        }
        float Rng(float a, float b) => a + (b - a) * NextFloat();

        void ResetVfx() {
            particleCount = 0;
            markCount = 0;
            seenFx.Clear();
            actorFacing.Clear();
            lastSimTime = -1f;
        }

        FacingState ResolveFacing(int id, Vector2 dir) {
            bool has = actorFacing.TryGetValue(id, out var st);
            if (dir.sqrMagnitude < .0004f) return has ? st : new FacingState { view = ViewDir.Front, mirror = false };
            float ax = Mathf.Abs(dir.x), ay = Mathf.Abs(dir.y);
            if (!has) {
                st.view = ax >= ay * .92f ? ViewDir.Side : (dir.y < 0f ? ViewDir.Back : ViewDir.Front);
                st.mirror = st.view == ViewDir.Side && dir.x < 0f;
            } else if (st.view == ViewDir.Side) {
                if (ay > ax * 1.18f) {
                    st.view = dir.y < 0f ? ViewDir.Back : ViewDir.Front;
                    st.mirror = false;
                } else {
                    if (dir.x < -.05f) st.mirror = true;
                    else if (dir.x > .05f) st.mirror = false;
                }
            } else {
                if (ax > ay * .85f) {
                    st.view = ViewDir.Side;
                    st.mirror = dir.x < 0f;
                } else {
                    st.view = dir.y < 0f ? ViewDir.Back : ViewDir.Front;
                    st.mirror = false;
                }
            }
            actorFacing[id] = st;
            return st;
        }

        static byte ClassifyRamp(Shape kind, Color tint) {
            if (kind == Shape.FrostNova || kind == Shape.ShieldDome) return 0;
            if (kind == Shape.HealPillar) return 2;
            if (kind == Shape.GoldAura) return 1;
            // Classify cleanly by dominant semantic channel (ice has b > g; green has g > b)
            if (tint.b > .85f && tint.r > .65f && tint.g < .72f) return 4; // violet
            if (tint.b > tint.g + .04f && tint.b > .80f && tint.r < .60f) return 0; // ice / star blue
            if (tint.g > tint.b + .08f && tint.g > .80f && tint.r < .60f) return 2; // green / jade
            if (tint.r > .90f && tint.g < .68f) return 3;                  // crimson / ember
            if (tint.r > .90f && tint.g >= .68f) return 1;                 // gold
            return kind == Shape.ClawCross ? (byte)3 : kind == Shape.SummonCircle ? (byte)2 : (byte)1;
        }

        static float EstDuration(Shape kind) {
            switch (kind) {
                case Shape.Spark: return .13f;
                case Shape.Slash: return .24f;
                case Shape.Beam: return .32f;
                case Shape.Burst: return .38f;
                case Shape.ClawCross: return .48f;
                case Shape.StarLance: return .48f;
                case Shape.Shockwave: return .54f;
                case Shape.ShieldDome: return .56f;
                case Shape.SummonCircle: return .60f;
                case Shape.FrostNova: return .64f;
                case Shape.HealPillar:
                case Shape.GoldAura: return .68f;
                default: return .45f;
            }
        }

        // Preserve hard-edge palette art whenever skill uses its native color; only apply crisp tint when recolored.
        static Color SpriteTint(Shape kind, byte ramp) {
            switch (kind) {
                case Shape.FrostNova:
                case Shape.ShieldDome:
                    return ramp == 1 ? new Color(1f, .92f, .62f, 1f) : White;
                case Shape.HealPillar:
                    return White;
                case Shape.GoldAura:
                    return White;
                case Shape.ClawCross:
                    if (ramp == 1) return new Color(1f, .94f, .62f, 1f);
                    if (ramp == 0) return new Color(.68f, .94f, 1f, 1f);
                    return White;
                case Shape.SummonCircle:
                    if (ramp == 3) return new Color(1f, .68f, .46f, 1f); // Ember summon
                    if (ramp == 4) return new Color(.92f, .70f, 1f, 1f); // Violet venom summon
                    return White;
                case Shape.Shockwave:
                    if (ramp == 0) return new Color(.62f, .92f, 1f, 1f);
                    if (ramp == 2) return new Color(.66f, 1f, .76f, 1f);
                    return White;
                case Shape.StarLance:
                    if (ramp == 1) return new Color(1f, .94f, .68f, 1f);
                    return White;
                case Shape.Burst:
                    if (ramp == 0) return new Color(.66f, .92f, 1f, 1f);
                    if (ramp == 2) return new Color(.68f, 1f, .78f, 1f);
                    if (ramp == 4) return new Color(.92f, .72f, 1f, 1f);
                    return White;
                default:
                    return White;
            }
        }

        void AddParticle(PixelParticle p, float preSimAge) {
            if (preSimAge > 0f) {
                StepParticle(ref p, preSimAge);
                if (p.life <= 0f) return;
            }
            if (particleCount >= MaxParticles) {
                // Evict oldest particle slot cleanly (zero GC)
                int evict = 0;
                float minLife = particles[0].life;
                for (int i = 1; i < particleCount; i++) {
                    if (particles[i].life < minLife) { minLife = particles[i].life; evict = i; }
                }
                particles[evict] = p;
                return;
            }
            particles[particleCount++] = p;
        }

        static void StepParticle(ref PixelParticle p, float dt) {
            int steps = dt > .05f ? Mathf.Min(12, Mathf.CeilToInt(dt / .02f)) : 1;
            float h = dt / steps;
            for (int s = 0; s < steps; s++) {
                p.life -= h;
                if (p.life <= 0f) return;
                p.vy += p.g * h;
                p.x += p.vx * h;
                p.y += p.vy * h;
                if (p.bounce > 0f && p.y > p.groundY) {
                    p.y = p.groundY;
                    if (Mathf.Abs(p.vy) > 12f) {
                        p.vy = -p.vy * p.bounce;
                        p.vx *= .74f;
                    } else {
                        p.vy = 0f;
                        p.vx *= .78f;
                    }
                }
                float damp = Mathf.Pow(p.drag, h * 60f);
                p.vx *= damp;
                if (p.g == 0f) p.vy *= damp;
            }
        }

        void AddMark(float x, float y, float radius, float duration, MarkKind kind, byte ramp, int seed, float preSimAge) {
            if (preSimAge >= duration) return;
            var m = new GroundMark {
                x = x, y = y, radius = Mathf.Clamp(radius, 12f, 34f),
                age = preSimAge, duration = duration, emberAcc = 0f,
                kind = kind, ramp = ramp, seed = seed
            };
            if (markCount >= MaxMarks) {
                int evict = 0;
                float oldest = marks[0].age / marks[0].duration;
                for (int i = 1; i < markCount; i++) {
                    float ratio = marks[i].age / marks[i].duration;
                    if (ratio > oldest) { oldest = ratio; evict = i; }
                }
                marks[evict] = m;
            } else {
                marks[markCount++] = m;
            }
        }

        void SpawnVfxParticles(Figure a, float preSimAge) {
            byte ramp = ClassifyRamp(a.kind, a.tint);
            float density = congestion;
            int ScaleCount(int n) => Mathf.Max(2, Mathf.RoundToInt(n * density));
            float x = a.pos.x, y = a.pos.y;
            float facing = Mathf.Atan2(a.dir.y, a.dir.x);

            switch (a.kind) {
                case Shape.Shockwave: {
                    int sparks = ScaleCount(22);
                    for (int i = 0; i < sparks; i++) {
                        float ang = (i / (float)sparks) * Mathf.PI * 2f + Rng(-.15f, .15f);
                        float spd = Rng(34f, 92f);
                        AddParticle(new PixelParticle {
                            x = x, y = y, vx = Mathf.Cos(ang) * spd, vy = Mathf.Sin(ang) * spd * .82f - Rng(6f, 22f),
                            g = 85f, drag = .94f, bounce = .28f, groundY = y + Rng(2f, 14f),
                            life = Rng(.32f, .58f), maxLife = .58f, size = (byte)(NextFloat() > .62f ? 2 : 1),
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    int rocks = ScaleCount(14);
                    for (int i = 0; i < rocks; i++) {
                        float ang = Rng(0f, Mathf.PI * 2f);
                        float spd = Rng(26f, 68f);
                        AddParticle(new PixelParticle {
                            x = x + Rng(-6f, 6f), y = y - 2f, vx = Mathf.Cos(ang) * spd, vy = -Rng(38f, 76f),
                            g = 175f, drag = .97f, bounce = .48f, groundY = y + Rng(4f, 18f),
                            life = Rng(.68f, 1.15f), maxLife = 1.15f, size = (byte)(NextFloat() > .5f ? 2 : 1),
                            ramp = 5, over = true
                        }, preSimAge);
                    }
                    AddMark(x, y + 4f, a.size * .46f, 2.0f, ramp == 2 ? MarkKind.Rune : MarkKind.Crater, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.FrostNova: {
                    int shards = ScaleCount(24);
                    for (int i = 0; i < shards; i++) {
                        float ang = (i % 6) * (Mathf.PI / 3f) + Rng(-.18f, .18f);
                        float spd = Rng(36f, 88f);
                        AddParticle(new PixelParticle {
                            x = x + Mathf.Cos(ang) * 6f, y = y + Mathf.Sin(ang) * 4f,
                            vx = Mathf.Cos(ang) * spd, vy = Mathf.Sin(ang) * spd * .76f - Rng(10f, 30f),
                            g = 120f, drag = .95f, bounce = .42f, groundY = y + Rng(4f, 18f),
                            life = Rng(.42f, .78f), maxLife = .78f, size = (byte)(NextFloat() > .55f ? 2 : 1),
                            ramp = 0, over = true
                        }, preSimAge);
                    }
                    AddMark(x, y + 4f, a.size * .52f, 2.1f, MarkKind.Frost, 0, a.id, preSimAge);
                    break;
                }
                case Shape.Slash:
                case Shape.ClawCross: {
                    int n = ScaleCount(a.kind == Shape.ClawCross ? 18 : 14);
                    for (int i = 0; i < n; i++) {
                        float ang = facing + Rng(-1.25f, 1.25f);
                        float spd = Rng(34f, 86f);
                        AddParticle(new PixelParticle {
                            x = x + Mathf.Cos(ang) * 10f, y = y + Mathf.Sin(ang) * 10f,
                            vx = Mathf.Cos(ang) * spd, vy = Mathf.Sin(ang) * spd - Rng(8f, 20f),
                            g = 80f, drag = .93f, bounce = .25f, groundY = y + Rng(6f, 16f),
                            life = Rng(.24f, .48f), maxLife = .48f, size = (byte)(NextFloat() > .66f ? 2 : 1),
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    break;
                }
                case Shape.StarLance: {
                    int n = ScaleCount(20);
                    for (int i = 0; i < n; i++) {
                        float ang = Rng(0f, Mathf.PI * 2f);
                        float spd = Rng(28f, 80f);
                        bool vertical = i < 6;
                        AddParticle(new PixelParticle {
                            x = x + Rng(-4f, 4f), y = y - (vertical ? Rng(8f, 34f) : 2f),
                            vx = vertical ? Rng(-18f, 18f) : Mathf.Cos(ang) * spd,
                            vy = vertical ? -Rng(14f, 36f) : -Rng(24f, 64f),
                            g = vertical ? 20f : 150f, drag = .95f, bounce = vertical ? 0f : .42f,
                            groundY = y + Rng(3f, 14f), life = Rng(.35f, .68f), maxLife = .68f,
                            size = (byte)(NextFloat() > .58f ? 2 : 1), ramp = ramp, over = true
                        }, preSimAge);
                    }
                    AddMark(x, y + 6f, a.size * .42f, 1.7f, MarkKind.StarScorch, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.SummonCircle:
                case Shape.HealPillar: {
                    int n = ScaleCount(18);
                    for (int i = 0; i < n; i++) {
                        AddParticle(new PixelParticle {
                            x = x + Rng(-22f, 22f), y = y + Rng(-4f, 12f),
                            vx = Rng(-10f, 10f), vy = -Rng(22f, 54f),
                            g = -12f, drag = .97f, bounce = 0f, groundY = y + 20f,
                            life = Rng(.45f, .82f), maxLife = .82f, size = (byte)(NextFloat() > .7f ? 2 : 1),
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    AddMark(x, y + 6f, a.size * .48f, 1.9f, MarkKind.Rune, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.ShieldDome:
                case Shape.GoldAura: {
                    int n = ScaleCount(12);
                    for (int i = 0; i < n; i++) {
                        float ang = (i / (float)n) * Mathf.PI * 2f;
                        AddParticle(new PixelParticle {
                            x = x + Mathf.Cos(ang) * 16f, y = y + Mathf.Sin(ang) * 11f,
                            vx = -Mathf.Sin(ang) * 24f, vy = Mathf.Cos(ang) * 16f - 16f,
                            g = -8f, drag = .96f, bounce = 0f, groundY = y + 20f,
                            life = Rng(.38f, .64f), maxLife = .64f, size = (byte)(i % 3 == 0 ? 2 : 1),
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    break;
                }
                case Shape.Burst: {
                    int n = ScaleCount(12);
                    for (int i = 0; i < n; i++) {
                        float ang = Rng(0f, Mathf.PI * 2f);
                        float spd = Rng(24f, 70f);
                        AddParticle(new PixelParticle {
                            x = x, y = y, vx = Mathf.Cos(ang) * spd, vy = Mathf.Sin(ang) * spd * .7f - Rng(12f, 34f),
                            g = 125f, drag = .95f, bounce = .35f, groundY = y + Rng(2f, 12f),
                            life = Rng(.26f, .52f), maxLife = .52f, size = (byte)(NextFloat() > .68f ? 2 : 1),
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    if (a.size >= 24f) AddMark(x, y + 3f, a.size * .40f, 1.4f, MarkKind.Crater, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.Spark: {
                    int n = ScaleCount(5);
                    for (int i = 0; i < n; i++) {
                        float ang = facing + Rng(-1.3f, 1.3f);
                        float spd = Rng(30f, 72f);
                        AddParticle(new PixelParticle {
                            x = x, y = y, vx = Mathf.Cos(ang) * spd, vy = Mathf.Sin(ang) * spd - 10f,
                            g = 90f, drag = .92f, bounce = 0f, groundY = y + 20f,
                            life = Rng(.14f, .28f), maxLife = .28f, size = 1,
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    break;
                }
                case Shape.Beam: {
                    if (a.id < 0) break; // hostile beam has no decorative clutter
                    int n = ScaleCount(8);
                    for (int i = 0; i < n; i++) {
                        float u = Rng(.15f, .95f);
                        AddParticle(new PixelParticle {
                            x = x + a.dir.x * u, y = y + a.dir.y * u,
                            vx = Rng(-24f, 24f), vy = Rng(-32f, 10f),
                            g = 60f, drag = .93f, bounce = 0f, groundY = y + 20f,
                            life = Rng(.18f, .34f), maxLife = .34f, size = 1,
                            ramp = ramp, over = true
                        }, preSimAge);
                    }
                    break;
                }
            }
        }

        public void Draw(WorldFrame f) {
            if (f.lobby) {
                if (lastBattleId != 0) { ResetVfx(); lastBattleId = 0; }
                return;
            }
            if (f.battleId != lastBattleId || f.time < lastSimTime - .05f) {
                ResetVfx();
                lastBattleId = f.battleId;
            }
            float dt = lastSimTime < 0f ? 0f : Mathf.Clamp(f.time - lastSimTime, 0f, .12f);
            lastSimTime = f.time;

            // Compute density throttle before spawning new particles
            int activeSkillFx = 0;
            for (int i = 0; i < f.actors.Count; i++) {
                var a = f.actors[i];
                if ((int)a.kind >= (int)Shape.Burst && a.kind != Shape.Warning && a.kind != Shape.Spark) activeSkillFx++;
            }
            congestion = activeSkillFx <= 3 ? 1f : Mathf.Clamp(1f / Mathf.Sqrt(activeSkillFx / 3f), .45f, 1f);

            // Advance existing particles
            if (dt > 0f) {
                for (int i = particleCount - 1; i >= 0; i--) {
                    StepParticle(ref particles[i], dt);
                    if (particles[i].life <= 0f) {
                        particles[i] = particles[--particleCount];
                    }
                }
                // Advance ground marks & emit ambient pixel embers
                for (int i = markCount - 1; i >= 0; i--) {
                    var m = marks[i];
                    m.age += dt;
                    if (m.age >= m.duration) {
                        marks[i] = marks[--markCount];
                        continue;
                    }
                    if (m.age < m.duration * .75f && particleCount < MaxParticles - 16) {
                        m.emberAcc += dt;
                        if (m.emberAcc >= .11f) {
                            m.emberAcc = 0f;
                            AddParticle(new PixelParticle {
                                x = m.x + Rng(-m.radius * .7f, m.radius * .7f),
                                y = m.y + Rng(-m.radius * .35f, m.radius * .35f),
                                vx = Rng(-6f, 6f), vy = -Rng(14f, 28f),
                                g = -4f, drag = .98f, bounce = 0f, groundY = m.y + 10f,
                                life = Rng(.35f, .62f), maxLife = .62f, size = 1,
                                ramp = m.ramp, over = false
                            }, 0f);
                        }
                    }
                    marks[i] = m;
                }
            }

            // Detect newly appeared VFX figures and trigger their burst particles + ground marks
            frameFxIds.Clear();
            for (int i = 0; i < f.actors.Count; i++) {
                var a = f.actors[i];
                if ((int)a.kind < (int)Shape.Burst || a.kind == Shape.Warning) continue;
                frameFxIds.Add(a.id);
                if (!seenFx.Contains(a.id)) {
                    seenFx.Add(a.id);
                    float elapsed = Mathf.Clamp01(1f - a.life) * EstDuration(a.kind);
                    SpawnVfxParticles(a, elapsed);
                }
            }
            if (seenFx.Count > 256) {
                seenFx.RemoveWhere(id => !frameFxIds.Contains(id));
            }
        }

        void Px(float x, float y, int size, Color col) {
            GUI.color = col;
            GUI.DrawTexture(new Rect(Mathf.Round(x), Mathf.Round(y), size, size), Texture2D.whiteTexture);
        }

        void Stamp(int row, int frame, float x, float y, float scale, Color tint, bool mirror = false, float angle = 0, float squashY = 1f) {
            int width = Mathf.Max(1, Mathf.RoundToInt(Cell * scale));
            int height = Mathf.Max(1, Mathf.RoundToInt(Cell * scale * squashY));
            x = Mathf.Round(x); y = Mathf.Round(y);
            var pos = new Rect(x - width * .5f, y - height * .5f, width, height);
            int cellX = (row / 20) * 8 + (frame & 7);
            int cellY = row % 20;
            float u = (float)Cell / sheet.width, v = (float)Cell / sheet.height;
            var uv = new Rect((cellX + (mirror ? 1 : 0)) * u, 1f - (cellY + 1) * v, mirror ? -u : u, v);
            GUI.color = tint;
            if (angle == 0) GUI.DrawTextureWithTexCoords(pos, sheet, uv);
            else {
                var matrix = GUI.matrix;
                GUIUtility.RotateAroundPivot(angle, new Vector2(x, y));
                GUI.DrawTextureWithTexCoords(pos, sheet, uv);
                GUI.matrix = matrix;
            }
        }

        // Pure integer-grid Bresenham stepped pixel beam (zero blurry rotated rectangles!)
        void PixelBeam(Vector2 from, Vector2 diff, float life, byte ramp, bool hostile) {
            float len = diff.magnitude;
            if (len < 1f) return;
            int stepPx = hostile ? 2 : 2;
            int steps = Mathf.Clamp(Mathf.CeilToInt(len / stepPx), 2, 160);
            float dx = diff.x / steps, dy = diff.y / steps;
            Vector2 perp = new Vector2(-diff.y, diff.x) / len;
            Color rim = hostile ? Hex(0x4a1426) : Ramps[ramp, 3];
            Color mid = hostile ? Hex(0xe03c52) : Ramps[ramp, 2];
            Color core = hostile ? Hex(0xff8c7a) : (life > .45f ? Ramps[ramp, 0] : Ramps[ramp, 1]);
            int outerSize = hostile ? 2 : (life > .55f ? 4 : 3);
            int coreSize = hostile ? 1 : (life > .35f ? 2 : 1);
            for (int i = 0; i <= steps; i++) {
                float px = from.x + dx * i;
                float py = from.y + dy * i;
                if (life < .28f && ((i + (int)(life * 30)) & 1) == 0) continue;
                if (hostile && (i % 3 == 2)) continue; // crisp dashed hostile telegraph line
                Px(px - outerSize * .5f, py - outerSize * .5f, outerSize, rim);
                if (!hostile && life > .45f && (i & 3) == 1) {
                    Px(px + perp.x * 2f, py + perp.y * 2f, 1, mid);
                    Px(px - perp.x * 2f, py - perp.y * 2f, 1, mid);
                }
                Px(px - coreSize * .5f, py - coreSize * .5f, coreSize, core);
            }
            if (!hostile && life > .3f) {
                Vector2 tip = from + diff;
                Px(tip.x - 3, tip.y, 7, mid);
                Px(tip.x, tip.y - 3, 1, mid);
                Px(tip.x, tip.y + 3, 1, mid);
                Px(tip.x - 1, tip.y - 1, 3, core);
            }
        }

        static Color Fade(Color color, float alpha) { color.a *= Mathf.Clamp01(alpha); return color; }

        void DrawGroundMarks(Vector2 cam) {
            for (int i = 0; i < markCount; i++) {
                var m = marks[i];
                float sx = Mathf.Round(m.x - cam.x), sy = Mathf.Round(m.y - cam.y);
                if (sx < -48 || sx > 688 || sy < -48 || sy > 408) continue;
                float p = m.age / m.duration;
                float heat = Mathf.Clamp01(1f - p * 1.45f);
                bool ditherOut = p > .68f;
                int rx = Mathf.RoundToInt(m.radius);
                int ry = Mathf.Max(4, Mathf.RoundToInt(m.radius * .52f));
                Color darkCol = m.kind == MarkKind.Frost ? Hex(0x1b3358) : m.kind == MarkKind.Rune ? Ramps[m.ramp, 4] : Hex(0x14101d);
                Color midCol = m.kind == MarkKind.Frost ? Hex(0x4ca3e8) : Ramps[m.ramp, 3];
                Color hotCol = heat > .55f ? Ramps[m.ramp, 1] : heat > .25f ? Ramps[m.ramp, 2] : Ramps[m.ramp, 3];

                // Draw crisp 2x2 pixel-stepped crater / frost / rune scar (zero smooth alpha blur!)
                for (int dy = -ry; dy <= ry; dy += 2) {
                    for (int dx = -rx; dx <= rx; dx += 2) {
                        float nx = dx / (float)rx, ny = dy / (float)ry;
                        float d = nx * nx + ny * ny;
                        if (d > 1f) continue;
                        int hash = ((dx * 73) ^ (dy * 151) ^ m.seed) & 15;
                        if (ditherOut && (hash < (int)((p - .68f) / .32f * 15f))) continue;
                        if (m.kind == MarkKind.Rune) {
                            if (d < .62f && d > .18f) continue; // crisp ring + center sigil
                            Px(sx + dx, sy + dy, 2, (hash & 3) == 0 ? hotCol : midCol);
                        } else if (m.kind == MarkKind.Frost) {
                            bool spoke = Mathf.Abs(dx) <= 2 || Mathf.Abs(dy) <= 2 || Mathf.Abs(Mathf.Abs(dx) - Mathf.Abs(dy) * 2) <= 3;
                            if (!spoke && d > .68f) continue;
                            Px(sx + dx, sy + dy, 2, spoke && heat > .2f ? hotCol : (d < .45f ? midCol : darkCol));
                        } else if (m.kind == MarkKind.StarScorch) {
                            bool cross = Mathf.Abs(dx) <= 2 || Mathf.Abs(dy) <= 2;
                            if (!cross && d > .55f) continue;
                            Px(sx + dx, sy + dy, 2, cross && heat > .25f ? hotCol : darkCol);
                        } else { // Crater
                            bool hotCrack = d < .48f && ((dx + dy + m.seed) & 3) == 0 && heat > .12f;
                            Px(sx + dx, sy + dy, 2, hotCrack ? hotCol : (d > .78f ? midCol : darkCol));
                        }
                    }
                }
            }
        }

        void DrawParticles(Vector2 cam, bool overLayer) {
            for (int i = 0; i < particleCount; i++) {
                var p = particles[i];
                if (p.over != overLayer) continue;
                float sx = p.x - cam.x, sy = p.y - cam.y;
                if (sx < -8 || sx > 648 || sy < -8 || sy > 368) continue;
                float ageFrac = 1f - Mathf.Clamp01(p.life / p.maxLife);
                int idx = Mathf.Clamp((int)(ageFrac * 5f), 0, 4);
                Px(sx, sy, p.size, Ramps[p.ramp, idx]);
            }
        }

        void DrawVignette() {
            for (int i = 0; i < 6; i++) {
                float a = .052f * (6 - i) / 6f;
                float t = i * 9f;
                GUI.color = new Color(.03f, .05f, .12f, a);
                GUI.DrawTexture(new Rect(0, t, 640, 9), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(0, 351 - t, 640, 9), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(t, 0, 9, 360), Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(631 - t, 0, 9, 360), Texture2D.whiteTexture);
            }
            GUI.color = White;
        }

        void Moonlight(float time) {
            for (int i = 0; i < 24; i++) {
                float x = 282 + i * 79 % 351;
                float travel = Mathf.Repeat(time * (4 + i % 5) + i * 31, 215);
                float y = 245 - travel;
                float glow = .50f + .42f * Mathf.Sin(i * 2.4f + time * 2);
                Stamp(Glint, i % 3, x + Mathf.Cos(i + time * .83f) * 5, y, 1, Fade(White, glow * Mathf.Sin(travel / 215 * Mathf.PI)));
            }
        }

        void DrawFloor(WorldFrame f, Vector2 cam) {
            int phase = (int)(f.time * 8) % 8;
            Vector2 gate = Battle.Center - cam;
            if (gate.x > -64 && gate.x < 704 && gate.y > -64 && gate.y < 424) {
                Stamp(Pedestal, Mathf.Clamp(f.gate, 0, 3), gate.x, gate.y, 1, White);
                if (f.gate == 1 || f.gate == 2)
                    Stamp(f.gate == 2 ? SummonPortal : Portal, phase, gate.x, gate.y - 6, 1, White);
            }
            for (int i = 0; i < 42; i++) {
                float wx = (47 + i * 251) % (int)WorldFrame.WorldWidth;
                float wy = Mathf.Repeat(i * 89 - f.time * 5, WorldFrame.WorldHeight);
                float sx = wx - cam.x, sy = wy - cam.y;
                if (sx < -24 || sx > 664 || sy < -24 || sy > 384) continue;
                Stamp(Glint, i % 3, sx, sy, 1, Fade(White, .22f + .16f * Mathf.Sin(i + f.time * 2)));
            }
        }

        void DrawHeroFootAura(WorldFrame f, Vector2 cam) {
            if (f.lobby) return;
            Vector2 p = f.playerPos - cam;
            int phase = (int)(f.time * 8) % 8;
            Stamp(VfxBase + 1, 0, p.x, p.y + 9, .54f, FootRim, false, 0, .58f);
            Stamp(VfxBase + 1, 0, p.x, p.y + 8, .50f, Fade(Gold, .64f), false, 0, .58f);
            if (f.shieldRatio > 0) {
                float pulse = .32f + .14f * Mathf.Sin(f.time * 5.5f);
                Stamp(VfxBase + 1, phase, p.x, p.y + 2, .68f, Fade(White, pulse + .20f * f.shieldRatio), false, 0, .74f);
            }
            if (f.goldActive) {
                Stamp(VfxBase + 7, phase, p.x, p.y + 4, .78f, Fade(White, .42f + .16f * Mathf.Sin(f.time * 6.5f)), false, 0, .74f);
            }
        }

        void DrawHeroHealMotes(WorldFrame f, Vector2 cam) {
            if (f.lobby || !f.healActive) return;
            Vector2 p = f.playerPos - cam;
            int phase = (int)(f.time * 10) % 8;
            Stamp(Glint, phase % 3, p.x + Mathf.Cos(f.time * 5) * 14, p.y - 6 + Mathf.Sin(f.time * 6) * 8, .9f, Fade(Emerald, .88f));
            Stamp(Glint, (phase + 1) % 3, p.x - Mathf.Cos(f.time * 5) * 14, p.y - 10 - Mathf.Sin(f.time * 6) * 8, .8f, Fade(Emerald, .82f));
        }

        // Quantize VFX scale to avoid ugly fractional mixels while respecting skill radius
        static float PixelScale(float radius, float minS, float maxS) {
            float raw = Mathf.Clamp(radius / 28f, minS, maxS);
            return Mathf.Round(raw * 4f) * .25f;
        }

        void DrawFigure(Figure a, WorldFrame f, Vector2 cam) {
            float x = a.pos.x - cam.x, y = a.pos.y - cam.y;
            if (!f.lobby && (x < -120 || x > 760 || y < -120 || y > 480)) return;
            int kind = (int)a.kind;
            float size = Mathf.Max(.01f, a.size);
            int phase = (int)(f.time * (f.lobby ? 5.5f : 8f) + (a.id & 3)) % 4;

            if (kind <= (int)Shape.Pet) {
                float drawScale = f.lobby ? size * .75f : size;
                FacingState face = f.lobby ? new FacingState { view = ViewDir.Front, mirror = false } : ResolveFacing(a.id, a.dir);
                bool mirror = face.mirror;
                float ground = kind == (int)Shape.Boss ? 25 : kind < 3 || kind == (int)Shape.Brute ? 15 : kind == (int)Shape.Archer ? 13 : 11;
                int shadowFrame = kind == (int)Shape.Boss ? 1 : (kind < 3 || kind == (int)Shape.Brute) ? 2 : 0;
                Stamp(Shadow, shadowFrame, x, y + drawScale * ground, drawScale, White);
                if (kind == (int)Shape.Pet) y += Mathf.Sin(f.time * 4 + a.id) * 2.5f;
                int frame = a.dir.sqrMagnitude > .02f && !f.lobby ? phase + 4 : phase;
                int row;
                int hitRow;
                if (face.view == ViewDir.Side) {
                    row = SideBase + kind;
                    if (a.kind == Shape.Boss && a.hp <= .5f) row = EnragedBossSide;
                    if (a.kind == Shape.Pet && a.tint.r > .9f) row = GoldPetSide;
                    hitRow = SideHit + kind;
                } else if (face.view == ViewDir.Back) {
                    row = BackBase + kind;
                    if (a.kind == Shape.Boss && a.hp <= .5f) row = EnragedBossBack;
                    if (a.kind == Shape.Pet && a.tint.r > .9f) row = GoldPetBack;
                    hitRow = BackHit + kind;
                } else {
                    row = kind;
                    if (a.kind == Shape.Boss && a.hp <= .5f) row = EnragedBoss;
                    if (a.kind == Shape.Pet && a.tint.r > .9f) row = GoldPet;
                    hitRow = Hit + kind;
                }
                Stamp(row, frame, x, y, drawScale, White, mirror);
                if (a.flash > 0) Stamp(hitRow, frame, x, y, drawScale, Fade(White, a.flash > .35f ? 1f : a.flash * 2.4f), mirror);
                return;
            }

            float facing = Mathf.Atan2(a.dir.y, a.dir.x) * Mathf.Rad2Deg;
            byte ramp = ClassifyRamp(a.kind, a.tint);
            if (a.kind == Shape.Beam) {
                PixelBeam(new Vector2(x, y), a.dir, a.life, ramp, a.id < 0);
            } else if (a.kind == Shape.Warning) {
                Stamp(kind, phase, x, y, PixelScale(size, .75f, 2.0f), White, false, 0, .82f);
            } else if (kind >= (int)Shape.Shockwave) {
                int vfxRow = VfxBase + (kind - (int)Shape.Shockwave);
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = PixelScale(size, 1.0f, 1.75f);
                bool groundZone = IsGroundVfx(a);
                float rot = (a.kind == Shape.ClawCross) ? Mathf.Round(facing / 15f) * 15f : 0f;
                float squash = groundZone ? .78f : 1f;
                // Keep hard-edge crisp palette colors (zero muddy fade; atlas frames erode via pixel dither!)
                Color col = SpriteTint(a.kind, ramp);
                Stamp(vfxRow, step, x, groundZone ? y + 4f : y, vScale, col, false, rot, squash);
            } else if (kind >= (int)Shape.Burst) {
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = PixelScale(size, .75f, 1.5f);
                bool groundZone = a.kind == Shape.Burst;
                float rot = a.kind == Shape.Slash ? Mathf.Round(facing / 15f) * 15f : 0f;
                Color col = SpriteTint(a.kind, ramp);
                Stamp(kind, step, x, groundZone ? y + 3f : y, vScale, col, false, rot, groundZone ? .82f : 1f);
            } else if (a.kind == Shape.Coin) {
                Stamp(kind, phase, x, y, size * .84f, White);
            } else if (a.kind == Shape.Hazard) {
                Stamp(kind, phase, x, y, size * 1.08f, White);
            } else {
                Stamp(kind, phase, x, y, size, White, false, a.kind == Shape.Arrow ? facing : 0);
            }
        }

        static bool IsDanger(Figure a) => a.kind == Shape.Warning || a.kind == Shape.Hazard
            || (a.kind == Shape.Beam && a.id < 0);

        static bool IsGroundVfx(Figure a) => a.kind == Shape.Shockwave || a.kind == Shape.ShieldDome
            || a.kind == Shape.SummonCircle || a.kind == Shape.FrostNova || a.kind == Shape.GoldAura
            || a.kind == Shape.Burst;

        static bool IsOverVfx(Figure a) => a.kind == Shape.Slash || a.kind == Shape.ClawCross
            || a.kind == Shape.StarLance || a.kind == Shape.HealPillar || a.kind == Shape.Spark
            || (a.kind == Shape.Beam && a.id >= 0);

        static float SortKey(Figure a) {
            if (a.kind == Shape.Coin) return a.pos.y - 10000f;
            int k = (int)a.kind;
            float foot = k == (int)Shape.Boss ? 22f : k < 3 ? 13f : k == (int)Shape.Brute ? 13f : 9f;
            float heroBias = k < 3 ? 0.5f : 0f;
            return a.pos.y + foot + heroBias;
        }

        public void Paint(WorldFrame f) {
            var previous = GUI.color;
            GUI.color = White;
            Vector2 cam = f.lobby ? Vector2.zero : f.camera;
            if (!f.lobby && f.shake > 0) {
                // Crisp integer-pixel camera shake (matches 640x360 pixel grid)
                float amp = f.shake * 4.2f;
                cam.x += Mathf.Round(Mathf.Sin(f.time * 73f) * amp);
                cam.y += Mathf.Round(Mathf.Cos(f.time * 91f) * amp);
                cam.x = Mathf.Clamp(cam.x, 0, WorldFrame.WorldWidth - WorldFrame.ViewWidth);
                cam.y = Mathf.Clamp(cam.y, 0, WorldFrame.WorldHeight - WorldFrame.ViewHeight);
            }
            cam.x = Mathf.Round(cam.x);
            cam.y = Mathf.Round(cam.y);

            var background = f.lobby ? sky : f.stage > 10 ? jade : f.stage > 5 ? dusk : stage;
            if (background != null) {
                if (f.lobby) {
                    GUI.DrawTexture(new Rect(0, 0, 640, 360), background);
                } else {
                    float uw = WorldFrame.ViewWidth / background.width;
                    float vh = WorldFrame.ViewHeight / background.height;
                    float u = cam.x / background.width;
                    float v = 1f - (cam.y + WorldFrame.ViewHeight) / background.height;
                    GUI.DrawTextureWithTexCoords(new Rect(0, 0, 640, 360), background, new Rect(u, v, uw, vh));
                    DrawVignette();
                }
            }
            if (sheet != null) {
                if (f.lobby) {
                    Moonlight(f.time);
                    for (int i = 0; i < f.actors.Count; i++) DrawFigure(f.actors[i], f, cam);
                } else {
                    groundVfx.Clear(); worldActors.Clear(); overVfx.Clear(); dangerVfx.Clear();
                    for (int i = 0; i < f.actors.Count; i++) {
                        var actor = f.actors[i];
                        if (IsDanger(actor)) dangerVfx.Add(actor);
                        else if (IsGroundVfx(actor)) groundVfx.Add(actor);
                        else if (IsOverVfx(actor)) overVfx.Add(actor);
                        else worldActors.Add(actor);
                    }

                    // L1: Floor props, cooling craters/frost/rune scars, ground AoE rings, player footing reticle (UNDER actors!)
                    DrawFloor(f, cam);
                    DrawGroundMarks(cam);
                    DrawParticles(cam, false);
                    for (int i = 0; i < groundVfx.Count; i++) DrawFigure(groundVfx[i], f, cam);
                    DrawHeroFootAura(f, cam);

                    // L2: Y-sorted world actors (coins, monsters, pets, hero, friendly projectiles)
                    worldActors.Sort((a, b) => SortKey(a).CompareTo(SortKey(b)));
                    activeActorIds.Clear();
                    for (int i = 0; i < worldActors.Count; i++) {
                        if ((int)worldActors[i].kind <= (int)Shape.Pet) activeActorIds.Add(worldActors[i].id);
                        DrawFigure(worldActors[i], f, cam);
                    }
                    if (actorFacing.Count > 192) {
                        var stale = new List<int>();
                        foreach (var kv in actorFacing) if (!activeActorIds.Contains(kv.Key)) stale.Add(kv.Key);
                        for (int i = 0; i < stale.Count; i++) actorFacing.Remove(stale[i]);
                    }

                    // L3: Crisp hard-edge impact VFX, pixel beams & integer physics particles
                    DrawHeroHealMotes(f, cam);
                    for (int i = 0; i < overVfx.Count; i++) DrawFigure(overVfx[i], f, cam);
                    DrawParticles(cam, true);

                    // L4 (Top priority): Enemy danger telegraphs & hostile projectiles
                    for (int i = 0; i < dangerVfx.Count; i++) DrawFigure(dangerVfx[i], f, cam);
                }
            }
            GUI.color = previous;
        }
    }
}

using System.Collections.Generic;
using UnityEngine;

namespace Astral {
    // Layered 2D pixel renderer:
    // L0: Atmospheric pixel arena + subtle viewport framing vignette
    // L1: Ground-plane AoE rings, portals, player footing reticle (UNDER actors!)
    // L2: Y-sorted coins, monsters, pets, hero, friendly projectiles
    // L3: Translucent overhead impact accents (auto-attenuated under high VFX density)
    // L4: Unobstructed hostile danger telegraphs & enemy bullets
    public sealed class StageView {
        const int Cell = 64;
        const int Portal = 17, Pedestal = 18, Shadow = 19, Glint = 20, Hit = 21;
        const int EnragedBoss = 29, SummonPortal = 30, GoldPet = 31;
        const int VfxBase = 32; // Shockwave..GoldAura -> rows 32..39
        readonly Texture2D sky, stage, dusk, jade, sheet;
        readonly List<Figure> groundVfx = new List<Figure>(64);
        readonly List<Figure> worldActors = new List<Figure>(256);
        readonly List<Figure> overVfx = new List<Figure>(64);
        readonly List<Figure> dangerVfx = new List<Figure>(64);
        float congestion = 1f;
        static readonly Color White = Color.white;
        static readonly Color Danger = new Color(1f, .29f, .34f);
        static readonly Color Aqua = new Color(.42f, .92f, 1f);
        static readonly Color Emerald = new Color(.45f, 1f, .74f);
        static readonly Color Gold = new Color(1f, .84f, .44f);
        static readonly Color FootRim = new Color(.06f, .09f, .18f, .62f);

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
        public void Draw(WorldFrame f) { }

        void Stamp(int row, int frame, float x, float y, float scale, Color tint, bool mirror = false, float angle = 0, float squashY = 1f) {
            int width = Mathf.Max(1, Mathf.RoundToInt(Cell * scale));
            int height = Mathf.Max(1, Mathf.RoundToInt(Cell * scale * squashY));
            x = Mathf.Round(x); y = Mathf.Round(y);
            var pos = new Rect(x - width * .5f, y - height * .5f, width, height);
            int cellX = (row >= 20 ? 8 : 0) + (frame & 7);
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

        void Line(Vector2 from, Vector2 difference, float width, Color tint) {
            if (difference.sqrMagnitude < .01f) return;
            var matrix = GUI.matrix;
            GUI.color = tint;
            GUIUtility.RotateAroundPivot(Mathf.Atan2(difference.y, difference.x) * Mathf.Rad2Deg, from);
            GUI.DrawTexture(new Rect(from.x, from.y - width * .5f, difference.magnitude, width), Texture2D.whiteTexture);
            GUI.matrix = matrix;
        }

        static Color Fade(Color color, float alpha) { color.a *= Mathf.Clamp01(alpha); return color; }

        void DrawVignette() {
            // Soft atmospheric perimeter vignette integrates arena borders with HUD & characters.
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
            // Subtle calm hero footing reticle so player never loses sight of hero in 100+ monster swarms
            Stamp(VfxBase + 1, 0, p.x, p.y + 9, .54f, FootRim, false, 0, .58f);
            Stamp(VfxBase + 1, 0, p.x, p.y + 8, .50f, Fade(Gold, .52f), false, 0, .58f);
            if (f.shieldRatio > 0) {
                float pulse = .22f + .10f * Mathf.Sin(f.time * 5.5f);
                Stamp(VfxBase + 1, phase, p.x, p.y + 2, .64f, Fade(Aqua, pulse + .14f * f.shieldRatio), false, 0, .74f);
            }
            if (f.goldActive) {
                Stamp(VfxBase + 7, phase, p.x, p.y + 4, .74f, Fade(Gold, .28f + .10f * Mathf.Sin(f.time * 6.5f)), false, 0, .74f);
            }
        }

        void DrawHeroHealMotes(WorldFrame f, Vector2 cam) {
            if (f.lobby || !f.healActive) return;
            Vector2 p = f.playerPos - cam;
            int phase = (int)(f.time * 10) % 8;
            Stamp(Glint, phase % 3, p.x + Mathf.Cos(f.time * 5) * 14, p.y - 6 + Mathf.Sin(f.time * 6) * 8, .9f, Fade(Emerald, .78f));
            Stamp(Glint, (phase + 1) % 3, p.x - Mathf.Cos(f.time * 5) * 14, p.y - 10 - Mathf.Sin(f.time * 6) * 8, .8f, Fade(Emerald, .72f));
        }

        void DrawFigure(Figure a, WorldFrame f, Vector2 cam) {
            float x = a.pos.x - cam.x, y = a.pos.y - cam.y;
            if (!f.lobby && (x < -120 || x > 760 || y < -120 || y > 480)) return;
            int kind = (int)a.kind;
            float size = Mathf.Max(.01f, a.size);
            int phase = (int)(f.time * (f.lobby ? 5.5f : 8f) + (a.id & 3)) % 4;

            if (kind <= (int)Shape.Pet) {
                float drawScale = f.lobby ? size * .75f : size;
                bool mirror = a.dir.x < 0 && !f.lobby;
                float ground = kind == (int)Shape.Boss ? 25 : kind < 3 || kind == (int)Shape.Brute ? 15 : kind == (int)Shape.Archer ? 13 : 11;
                int shadowFrame = kind == (int)Shape.Boss ? 1 : (kind < 3 || kind == (int)Shape.Brute) ? 2 : 0;
                Stamp(Shadow, shadowFrame, x, y + drawScale * ground, drawScale, White);
                if (kind == (int)Shape.Pet) y += Mathf.Sin(f.time * 4 + a.id) * 2.5f;
                int frame = a.dir.sqrMagnitude > .02f && !f.lobby ? phase + 4 : phase;
                int row = kind;
                if (a.kind == Shape.Boss && a.hp <= .5f) row = EnragedBoss;
                if (a.kind == Shape.Pet && a.tint.r > .9f) row = GoldPet;
                Stamp(row, frame, x, y, drawScale, White, mirror);
                if (a.flash > 0) Stamp(Hit + kind, frame, x, y, drawScale, Fade(White, a.flash * .82f), mirror);
                return;
            }

            float facing = Mathf.Atan2(a.dir.y, a.dir.x) * Mathf.Rad2Deg;
            if (a.kind == Shape.Beam) {
                if (a.id < 0) {
                    Line(new Vector2(x, y), a.dir, 3.2f, Fade(Danger, .24f + .30f * (1 - a.life)));
                    Line(new Vector2(x, y), a.dir, 1.3f, Fade(a.tint, 1 - .38f * a.life));
                } else {
                    float w = Mathf.Clamp(size * .9f, 3f, 7f);
                    Line(new Vector2(x, y), a.dir, w * 1.5f, Fade(a.tint, .24f * a.life * congestion));
                    Line(new Vector2(x, y), a.dir, w, Fade(a.tint, .72f * a.life * congestion));
                    Line(new Vector2(x, y), a.dir, Mathf.Max(1.2f, w * .34f), Fade(White, .82f * a.life * congestion));
                }
            } else if (a.kind == Shape.Warning) {
                Stamp(kind, phase, x, y, size / 27f, Fade(Danger, .72f + .18f * Mathf.Sin(f.time * 14)), false, 0, .82f);
            } else if (kind >= (int)Shape.Shockwave) {
                int vfxRow = VfxBase + (kind - (int)Shape.Shockwave);
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = Mathf.Max(.75f, size / 25f);
                bool groundZone = IsGroundVfx(a);
                float baseAlpha = groundZone ? .76f : .82f;
                float alpha = Mathf.Clamp01(a.life * 2.1f) * baseAlpha * congestion;
                float rot = (a.kind == Shape.ClawCross) ? facing : 0f;
                float squash = groundZone ? .80f : 1f;
                Stamp(vfxRow, step, x, groundZone ? y + 4f : y, vScale, Fade(a.tint, alpha), false, rot, squash);
            } else if (kind >= (int)Shape.Burst) {
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = Mathf.Max(.62f, size / 25f);
                bool groundZone = a.kind == Shape.Burst;
                float alpha = Mathf.Clamp01(a.life * 2.2f) * (groundZone ? .66f : .80f) * congestion;
                float rot = a.kind == Shape.Slash ? facing : 0;
                Stamp(kind, step, x, groundZone ? y + 3f : y, vScale, Fade(a.tint, alpha), false, rot, groundZone ? .82f : 1f);
            } else if (a.kind == Shape.Coin) {
                Stamp(kind, phase, x, y, size * .84f, White);
            } else if (a.kind == Shape.Hazard) {
                Stamp(kind, phase, x, y, size * 1.08f, White);
            } else {
                Stamp(kind, phase, x, y, size, Fade(White, .88f + .12f * congestion), false, a.kind == Shape.Arrow ? facing : 0);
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
            if (a.kind == Shape.Coin) return a.pos.y - 10000f; // coins sit cleanly beneath feet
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
                float amp = f.shake * 3.6f;
                cam.x += Mathf.Sin(f.time * 67f) * amp;
                cam.y += Mathf.Cos(f.time * 83f) * amp;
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
                    int activeSkillFx = 0;
                    for (int i = 0; i < f.actors.Count; i++) {
                        var actor = f.actors[i];
                        if (IsDanger(actor)) dangerVfx.Add(actor);
                        else if (IsGroundVfx(actor)) { groundVfx.Add(actor); if (actor.kind != Shape.Burst) activeSkillFx++; }
                        else if (IsOverVfx(actor)) { overVfx.Add(actor); if (actor.kind != Shape.Spark) activeSkillFx++; }
                        else worldActors.Add(actor);
                    }
                    congestion = activeSkillFx <= 3 ? 1f : Mathf.Clamp(1f / Mathf.Sqrt(activeSkillFx / 3f), .40f, 1f);

                    // L1: Floor props, ground AoE rings, player footing reticle (UNDER characters!)
                    DrawFloor(f, cam);
                    for (int i = 0; i < groundVfx.Count; i++) DrawFigure(groundVfx[i], f, cam);
                    DrawHeroFootAura(f, cam);

                    // L2: Y-sorted world actors (coins, monsters, pets, hero, friendly projectiles)
                    worldActors.Sort((a, b) => SortKey(a).CompareTo(SortKey(b)));
                    for (int i = 0; i < worldActors.Count; i++) DrawFigure(worldActors[i], f, cam);

                    // L3: Translucent overhead impact VFX & heal motes
                    DrawHeroHealMotes(f, cam);
                    for (int i = 0; i < overVfx.Count; i++) DrawFigure(overVfx[i], f, cam);

                    // L4 (Top priority): Enemy danger telegraphs & hostile projectiles
                    for (int i = 0; i < dangerVfx.Count; i++) DrawFigure(dangerVfx[i], f, cam);
                }
            }
            GUI.color = previous;
        }
    }
}

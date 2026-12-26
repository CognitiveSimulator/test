using UnityEngine;

namespace Astral {
    // The simulation stays in floating point. All sprite anchors snap at the last draw step.
    public sealed class StageView {
        const int Cell = 64;
        const int Portal = 17, Pedestal = 18, Shadow = 19, Glint = 20, Hit = 21;
        const int EnragedBoss = 29, SummonPortal = 30, GoldPet = 31;
        const int VfxBase = 32; // Shockwave..GoldAura -> rows 32..39
        readonly Texture2D sky, stage, dusk, jade, sheet;
        static readonly Color White = Color.white;
        static readonly Color Danger = new Color(1f, .29f, .34f);
        static readonly Color Aqua = new Color(.42f, .92f, 1f);
        static readonly Color Emerald = new Color(.45f, 1f, .74f);
        static readonly Color Gold = new Color(1f, .84f, .44f);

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

        public void Dispose() { } // Unity owns the shared textures.
        public void Draw(WorldFrame f) { }

        void Stamp(int row, int frame, float x, float y, float scale, Color tint, bool mirror = false, float angle = 0) {
            int length = Mathf.Max(1, Mathf.RoundToInt(Cell * scale));
            x = Mathf.Round(x); y = Mathf.Round(y);
            var pos = new Rect(x - length * .5f, y - length * .5f, length, length);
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

        void Moonlight(float time) {
            for (int i = 0; i < 26; i++) {
                float x = 282 + i * 79 % 351;
                float travel = Mathf.Repeat(time * (4 + i % 5) + i * 31, 215);
                float y = 245 - travel;
                float glow = .55f + .45f * Mathf.Sin(i * 2.4f + time * 2);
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
            for (int i = 0; i < 64; i++) {
                float wx = (47 + i * 251) % (int)WorldFrame.WorldWidth;
                float wy = Mathf.Repeat(i * 89 - f.time * 5, WorldFrame.WorldHeight);
                float sx = wx - cam.x, sy = wy - cam.y;
                if (sx < -24 || sx > 664 || sy < -24 || sy > 384) continue;
                Stamp(Glint, i % 3, sx, sy, 1, Fade(White, .33f + .25f * Mathf.Sin(i + f.time * 2)));
            }
        }

        void DrawHeroBuffs(WorldFrame f, Vector2 cam) {
            if (f.lobby) return;
            Vector2 p = f.playerPos - cam;
            int phase = (int)(f.time * 10) % 8;
            if (f.shieldRatio > 0) {
                float pulse = .28f + .14f * Mathf.Sin(f.time * 6f);
                Stamp(VfxBase + 1, phase, p.x, p.y, .62f, Fade(Aqua, pulse + .15f * f.shieldRatio));
            }
            if (f.healActive) {
                Stamp(Glint, phase % 3, p.x + Mathf.Cos(f.time * 5) * 14, p.y - 6 + Mathf.Sin(f.time * 6) * 8, 1f, Fade(Emerald, .85f));
                Stamp(Glint, (phase + 1) % 3, p.x - Mathf.Cos(f.time * 5) * 14, p.y - 10 - Mathf.Sin(f.time * 6) * 8, .9f, Fade(Emerald, .8f));
            }
            if (f.goldActive) {
                Stamp(VfxBase + 7, phase, p.x, p.y, .72f, Fade(Gold, .32f + .12f * Mathf.Sin(f.time * 7f)));
            }
        }

        void DrawFigure(Figure a, WorldFrame f, Vector2 cam) {
            float x = a.pos.x - cam.x, y = a.pos.y - cam.y;
            if (!f.lobby && (x < -120 || x > 760 || y < -120 || y > 480)) return;
            int kind = (int)a.kind;
            float size = Mathf.Max(.01f, a.size);
            int phase = (int)(f.time * (f.lobby ? 5.5f : 8f) + (a.id & 3)) % 4;

            if (kind <= (int)Shape.Pet) {
                float drawScale = f.lobby ? size * .75f : size; // exact 3x crisp integer pixel scale in lobby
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
                if (a.flash > 0) Stamp(Hit + kind, frame, x, y, drawScale, Fade(White, a.flash * .88f), mirror);
                return;
            }

            float facing = Mathf.Atan2(a.dir.y, a.dir.x) * Mathf.Rad2Deg;
            if (a.kind == Shape.Beam) {
                if (a.id < 0) {
                    Line(new Vector2(x, y), a.dir, 3, Fade(Danger, .22f + .30f * (1 - a.life)));
                    Line(new Vector2(x, y), a.dir, 1.2f, Fade(a.tint, 1 - .42f * a.life));
                } else {
                    float w = Mathf.Clamp(size * 1.15f, 4, 10);
                    Line(new Vector2(x, y), a.dir, w * 1.7f, Fade(a.tint, .36f * a.life));
                    Line(new Vector2(x, y), a.dir, w, Fade(a.tint, .88f * a.life));
                    Line(new Vector2(x, y), a.dir, Mathf.Max(1.5f, w * .38f), Fade(White, a.life));
                }
            } else if (a.kind == Shape.Warning) {
                Stamp(kind, phase, x, y, size / 27f, Fade(Danger, .78f + .20f * Mathf.Sin(f.time * 14)));
            } else if (kind >= (int)Shape.Shockwave) {
                int vfxRow = VfxBase + (kind - (int)Shape.Shockwave);
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = Mathf.Max(.78f, size / 24f);
                float alpha = Mathf.Clamp01(a.life * 2.4f);
                float rot = (a.kind == Shape.ClawCross) ? facing : 0f;
                // Crisp outer halo + sharp primary rune/geometry layer (never washes out inner details)
                Stamp(vfxRow, step, x, y, vScale * 1.08f, Fade(a.tint, alpha * .32f), false, rot);
                Stamp(vfxRow, step, x, y, vScale, Fade(a.tint, alpha), false, rot);
            } else if (kind >= (int)Shape.Burst) {
                int step = Mathf.Clamp((int)((1f - a.life) * 8), 0, 7);
                float vScale = Mathf.Max(.65f, size / 24f);
                float alpha = Mathf.Clamp01(a.life * 2.6f);
                float rot = a.kind == Shape.Slash ? facing : 0;
                Stamp(kind, step, x, y, vScale * 1.08f, Fade(a.tint, alpha * .32f), false, rot);
                Stamp(kind, step, x, y, vScale, Fade(a.tint, alpha), false, rot);
            } else {
                Stamp(kind, phase, x, y, size, White, false, a.kind == Shape.Arrow ? facing : 0);
            }
        }

        static bool IsDanger(Figure a) => a.kind == Shape.Warning || a.kind == Shape.Hazard
            || (a.kind == Shape.Beam && a.id < 0);
        static bool IsSkillVfx(Figure a) => (int)a.kind >= (int)Shape.Burst && !IsDanger(a);

        public void Paint(WorldFrame f) {
            var previous = GUI.color;
            GUI.color = White;
            Vector2 cam = f.lobby ? Vector2.zero : f.camera;
            if (!f.lobby && f.shake > 0) {
                float amp = f.shake * 4.5f;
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
                }
            }
            if (sheet != null) {
                if (f.lobby) Moonlight(f.time);
                else { DrawFloor(f, cam); DrawHeroBuffs(f, cam); }
                // Layer 1: Characters, monsters, coins, projectiles
                foreach (var actor in f.actors)
                    if (!IsDanger(actor) && !IsSkillVfx(actor)) DrawFigure(actor, f, cam);
                // Layer 2: High-impact skill VFX
                foreach (var actor in f.actors)
                    if (IsSkillVfx(actor)) DrawFigure(actor, f, cam);
                // Layer 3 (L2 top priority): Enemy danger telegraphs & hostile projectiles
                foreach (var actor in f.actors)
                    if (IsDanger(actor)) DrawFigure(actor, f, cam);
            }
            GUI.color = previous;
        }
    }
}

using UnityEngine;

namespace Astral {
    // The simulation stays in floating point. All sprite anchors snap at the last draw step.
    public sealed class StageView {
        const int Cell = 48;
        const int Portal = 17, Pedestal = 18, Shadow = 19, Glint = 20, Hit = 21;
        const int EnragedBoss = 29, SummonPortal = 30, GoldPet = 31;
        readonly Texture2D sky, stage, dusk, jade, sheet;
        static readonly Color White = Color.white;
        static readonly Color Danger = new Color(1f, .29f, .34f);
        static readonly Vector2 Gate = new Vector2(320,175);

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
            var pos = new Rect(x - length/2, y - length/2, length, length);
            float u = (float)Cell / sheet.width, v = (float)Cell / sheet.height;
            var uv = new Rect((frame + (mirror ? 1 : 0)) * u, 1 - (row + 1) * v, mirror ? -u : u, v);
            GUI.color = tint;
            if (angle == 0) GUI.DrawTextureWithTexCoords(pos, sheet, uv);
            else {
                var matrix = GUI.matrix;
                GUIUtility.RotateAroundPivot(angle, new Vector2(x,y));
                GUI.DrawTextureWithTexCoords(pos, sheet, uv);
                GUI.matrix = matrix;
            }
        }

        void Line(Vector2 from, Vector2 difference, float width, Color tint) {
            var matrix = GUI.matrix;
            GUI.color = tint;
            GUIUtility.RotateAroundPivot(Mathf.Atan2(difference.y,difference.x)*Mathf.Rad2Deg,from);
            GUI.DrawTexture(new Rect(from.x,from.y-width*.5f,difference.magnitude,width),Texture2D.whiteTexture);
            GUI.matrix = matrix;
        }

        static Color Fade(Color color,float alpha) { color.a *= Mathf.Clamp01(alpha); return color; }

        void Moonlight(float time) {
            for (int i = 0; i < 26; i++) {
                float x = 282 + i * 79 % 351;
                float travel = Mathf.Repeat(time * (4 + i % 5) + i * 31, 215);
                float y = 245 - travel;
                float glow = .55f + .45f * Mathf.Sin(i * 2.4f + time * 2);
                Stamp(Glint, i % 3, x + Mathf.Cos(i + time*.83f)*5, y, 1, Fade(White, glow * Mathf.Sin(travel / 215 * Mathf.PI)));
            }
        }

        void DrawFloor(WorldFrame f) {
            int phase = (int)(f.time * 8) % 8;
            Stamp(Pedestal, Mathf.Clamp(f.gate,0,3), Gate.x, Gate.y, 1, White);
            if (f.gate == 1 || f.gate == 2) {
                Stamp(f.gate == 2 ? SummonPortal : Portal, phase, Gate.x, Gate.y-4, 1, White);
            }
            for (int i=0;i<28;i++) {
                float x = (23 + i * 239) % 640;
                float y = Mathf.Repeat(i * 53 - f.time*4, 360);
                Stamp(Glint, i%3, x, y, 1, Fade(White,.33f+.25f*Mathf.Sin(i+f.time*2)));
            }
        }

        void DrawFigure(Figure a, WorldFrame f) {
            float x=a.pos.x,y=a.pos.y;
            int kind = (int)a.kind;
            float size = Mathf.Max(.01f,a.size);
            int phase = (int)(f.time*(f.lobby ? 5.5f : 8f) + (a.id & 3)) % 4;
            if (kind <= (int)Shape.Pet) {
                bool mirror = a.dir.x < 0 && !f.lobby;
                float ground = kind == (int)Shape.Boss ? 19 : kind < 3 || kind == (int)Shape.Brute ? 11 : 8;
                Stamp(Shadow, kind == (int)Shape.Boss ? 1 : 0, x, y + size*ground, size, White);
                if (kind == (int)Shape.Pet) y+=Mathf.Sin(f.time*3)*2;
                int frame = a.dir.sqrMagnitude > .02f && !f.lobby ? phase+4 : phase;
                int row = kind;
                if (a.kind == Shape.Boss && a.hp <= .5f) row = EnragedBoss;
                if (a.kind == Shape.Pet && a.tint.r > .9f) row = GoldPet;
                Stamp(row,frame,x,y,size,White,mirror);
                if (a.flash > 0) Stamp(Hit+kind,frame,x,y,size,Fade(White,a.flash*.86f),mirror);
                return;
            }
            float facing = Mathf.Atan2(a.dir.y,a.dir.x) * Mathf.Rad2Deg;
            if (a.kind == Shape.Beam) {
                if (a.id < 0) {
                    // A hostile aim line brightens as the attack draws near.
                    Line(a.pos,a.dir,3,Fade(Danger,.20f+.27f*(1-a.life)));
                    Line(a.pos,a.dir,1,Fade(a.tint,1-.42f*a.life));
                } else {
                    Line(a.pos,a.dir,Mathf.Clamp(size*.7f,3,7),Fade(a.tint,.55f*a.life));
                    Line(a.pos,a.dir,1,Fade(White,a.life));
                }
            } else if (a.kind == Shape.Warning) {
                Stamp(kind,phase,x,y,size/22,Fade(Danger,.76f+.21f*Mathf.Sin(f.time*14)));
            } else if (kind >= (int)Shape.Burst) {
                int step = Mathf.Clamp((int)((1-a.life)*8),0,7);
                Stamp(kind,step,x,y,size/22,Fade(a.tint,a.life*3),false,a.kind == Shape.Slash ? facing : 0);
            } else {
                Stamp(kind,phase,x,y,size,White,false,a.kind == Shape.Arrow ? facing : 0);
            }
        }

        static bool IsDanger(Figure a) => a.kind == Shape.Warning || a.kind == Shape.Hazard
            || (a.kind == Shape.Beam && a.id < 0);

        public void Paint(WorldFrame f) {
            var previous = GUI.color;
            GUI.color = White;
            var background = f.lobby ? sky : f.stage > 10 ? jade : f.stage > 5 ? dusk : stage;
            if (background != null) GUI.DrawTexture(new Rect(0,0,640,360),background);
            if (sheet != null) {
                if (f.lobby) Moonlight(f.time);
                else DrawFloor(f);
                foreach (var actor in f.actors)
                    if (!IsDanger(actor)) DrawFigure(actor,f);
                foreach (var actor in f.actors)
                    if (IsDanger(actor)) DrawFigure(actor,f);
            }
            GUI.color = previous;
        }
    }
}

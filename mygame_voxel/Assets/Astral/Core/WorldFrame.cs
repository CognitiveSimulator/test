using System.Collections.Generic;
using UnityEngine;

namespace Astral {
    public enum Shape {
        Astra, Vick, Baal, Grunt, Archer, Brute, Boss, Pet,
        Arrow, Orb, Hazard, Coin,
        Burst, Slash, Warning, Beam, Spark,
        Shockwave, ShieldDome, HealPillar, ClawCross, SummonCircle, StarLance, FrostNova, GoldAura
    }
    public struct Figure {
        public Shape kind;
        public int id;
        public Vector2 pos, dir;
        public float size, life, flash, hp;
        public Color tint;
        public Figure(Shape k, int uid, Vector2 p, Vector2 d, float scale=1, float age=1, float hit=0, float health=1, Color? color=null) {
            kind=k; id=uid; pos=p; dir=d; size=scale; life=age; flash=hit; hp=health;
            tint=color ?? Color.white;
        }
    }
    public sealed class WorldFrame {
        public const float ViewWidth = 640f, ViewHeight = 360f;
        public const float WorldWidth = 1600f, WorldHeight = 960f;
        public bool lobby;
        public int battleId, hero, stage, gate;
        public float time, shake, hitStop, shieldRatio;
        public bool healActive, goldActive;
        public Vector2 camera, playerPos;
        public readonly List<Figure> actors = new List<Figure>(260);
    }
    // Both art implementations define public sealed class StageView in this namespace.
    // public StageView(Camera camera), public void Draw(WorldFrame f) called once per Update,
    // public void Paint(WorldFrame f) during OnGUI Repaint with GUI.matrix already set to 640x360,
    // public void Dispose(). World coordinates are logical pixels, origin top left, +Y down.
}

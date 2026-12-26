using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using V = UnityEngine.Vector2;
using P = UnityEngine.Vector3;
using Q = UnityEngine.Quaternion;
using M = UnityEngine.Matrix4x4;
using Object = UnityEngine.Object;

namespace Astral
{
    // Production-grade 3D Voxel Renderer backed by Blender-authored FBX models,
    // true 3D volumetric voxel skill VFX (Blender VFX props + pooled 3D bouncing cube particles
    // + 3D ground craters/frost/rune scars), and 8 real-time 3D colored dynamic point lights!
    public sealed class StageView : IDisposable
    {
        const int MaxParticles = 260;
        const int MaxMarks = 12;
        const int MaxLights = 8;

        readonly Camera camera;
        readonly Light key;
        readonly Material stone, floorStone, sky, mist, glowMat;
        readonly Mesh landscape, halo, background, skyQuad;
        readonly Mesh[,] models = new Mesh[12, 4];
        readonly Mesh[] gates = new Mesh[4];
        readonly Mesh[] vfxProps = new Mesh[5]; // 0:MeteorCore, 1:IceSpike, 2:SkyLance, 3:SlashArc, 4:RuneCrystal
        readonly List<Object> owned = new List<Object>();
        readonly Mesh particles, glowMesh, voxelFxMesh;
        readonly VoxelCraft fx = new VoxelCraft();
        readonly VoxelCraft glowFx = new VoxelCraft();
        readonly VoxelCraft voxelFx = new VoxelCraft();
        readonly MaterialPropertyBlock props = new MaterialPropertyBlock();

        readonly int flashProperty = Shader.PropertyToID("_Flash");
        readonly int tintProperty = Shader.PropertyToID("_TintColor");
        readonly int floorDimProperty = Shader.PropertyToID("_FloorDim");
        readonly int bounceProperty = Shader.PropertyToID("_BounceTint");
        readonly int keyProperty = Shader.PropertyToID("_KeyTint");
        readonly int rimProperty = Shader.PropertyToID("_RimTint");
        readonly int focusProperty = Shader.PropertyToID("_FocusPos");
        readonly int vfxLightCountId = Shader.PropertyToID("_VfxLightCount");
        readonly int vfxLightPosId = Shader.PropertyToID("_VfxLightPos");
        readonly int vfxLightColId = Shader.PropertyToID("_VfxLightCol");

        Mesh arena;
        int arenaChapter = -1;
        float tiltSine, tiltCosine, time, congestion = 1f;
        Q rotation;
        P cameraForward, camTarget;
        V camOrigin, worldOrigin;

        // Cosmetic-only RNG (strictly isolated from deterministic Battle PRNG)
        uint rngState = 0x7E4B21A3u;
        int lastBattleId = -1;
        float lastSimTime = -1f, frameDt;
        readonly HashSet<int> seenFx = new HashSet<int>();
        readonly HashSet<int> frameFxIds = new HashSet<int>();
        readonly Dictionary<int, float> actorYaw = new Dictionary<int, float>(128);
        readonly HashSet<int> activeActorIds = new HashSet<int>();

        struct VoxelParticle
        {
            public float x, y, z, vx, vy, vz, g, drag, bounce, size, rot, rotSpd, life, maxLife;
            public byte ramp;
            public bool emissive;
        }
        readonly VoxelParticle[] vParticles = new VoxelParticle[MaxParticles];
        int vParticleCount;

        enum MarkKind : byte { Crater, Frost, Rune, StarScorch }
        struct GroundMark
        {
            public float x, z, radius, age, duration, emberAcc;
            public MarkKind kind;
            public byte ramp;
            public int seed;
        }
        readonly GroundMark[] marks = new GroundMark[MaxMarks];
        int markCount;

        struct DynamicLight
        {
            public P pos;
            public Color color;
            public float radius, intensity, life, maxLife;
        }
        readonly DynamicLight[] dynLights = new DynamicLight[MaxLights];
        int dynLightCount;
        readonly Vector4[] lightPosBuf = new Vector4[MaxLights];
        readonly Vector4[] lightColBuf = new Vector4[MaxLights];

        const int Gold = 0xffdf95, Cyan = 0x69eafa, Red = 0xff4b50, Emerald = 0x5cffbe;
        static readonly V MinusOne = new V(-1, -1), UpLeft = new V(-1, 1), DownRight = new V(1, -1);
        static readonly int[] Sides = { -1, 1 };

        // Master 5-step color-temperature ramps matching vfx/voxel_meteor_vfx.html
        static readonly int[,] Ramps = {
            // 0: StarBlue / Frost
            { 0xf5fbff, 0xc8f4ff, 0x8fe2ff, 0x4ca3e8, 0x1b3358 },
            // 1: SolarGold
            { 0xf5fbff, 0xfff2a6, 0xffd966, 0xe5a632, 0x5e3418 },
            // 2: SpiritJade
            { 0xf5fbff, 0xccffdb, 0x8cf0a8, 0x38b87c, 0x143d33 },
            // 3: CrimsonFire
            { 0xf5fbff, 0xfff2a6, 0xff7b29, 0xe63946, 0x4a1426 },
            // 4: VoidViolet
            { 0xf5fbff, 0xdc9eff, 0xa05cd6, 0x63318f, 0x2f1847 },
            // 5: CrushedRock / Obsidian Debris
            { 0xff7b29, 0xa86424, 0x556078, 0x3b3240, 0x1c1824 },
        };

        static readonly string[] ShapeAssetNames = {
            "Astra", "Vick", "Baal", "Grunt", "Archer", "Brute", "Boss", "Pet",
            "Arrow", "Orb", "Hazard", "Coin"
        };

        T Track<T>(T o) where T : Object { owned.Add(o); return o; }

        Material MaterialFor(string resource)
        {
            var shader = Resources.Load<Shader>(resource);
            if (shader == null) throw new InvalidOperationException("Missing shader resource: " + resource);
            return Track(new Material(shader) { name = resource });
        }

        static Mesh[] LoadBlenderParts(string assetName, int expectedParts)
        {
            var loaded = Resources.LoadAll<Mesh>("VoxelModels/" + assetName);
            if (loaded == null || loaded.Length == 0)
                throw new InvalidOperationException("Missing Blender FBX asset in Resources/VoxelModels/: " + assetName);
            var result = new Mesh[expectedParts];
            for (int i = 0; i < loaded.Length; i++)
            {
                var m = loaded[i];
                if (m == null) continue;
                int idx = ParsePartIndex(m.name);
                if (idx >= 0 && idx < expectedParts) result[idx] = m;
                else if (expectedParts == 1 && result[0] == null) result[0] = m;
            }
            for (int i = 0; i < expectedParts; i++)
            {
                if (result[i] == null)
                    throw new InvalidOperationException($"Missing Part_{i} in Blender FBX asset: {assetName}");
            }
            return result;
        }

        static int ParsePartIndex(string name)
        {
            if (string.IsNullOrEmpty(name)) return -1;
            int u = name.LastIndexOf('_');
            if (u >= 0 && u + 1 < name.Length && int.TryParse(name.Substring(u + 1), out int idx)) return idx;
            return -1;
        }

        public StageView(Camera camera)
        {
            this.camera = camera;
            camera.orthographic = true;
            camera.orthographicSize = 180;
            camera.nearClipPlane = 80f;
            camera.farClipPlane = 2200f;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(.035f, .050f, .110f);
            camera.allowMSAA = true;
            camera.useOcclusionCulling = false;

            var lamp = Track(new GameObject("Dawn · main light"));
            key = lamp.AddComponent<Light>();
            key.type = LightType.Directional;
            key.color = new Color(1, .93f, .85f);
            key.intensity = 1.2f;
            key.shadows = LightShadows.None;
            key.transform.rotation = Q.LookRotation(new P(.52f, -.84f, .46f));

            stone = MaterialFor("AstralStone");
            floorStone = MaterialFor("AstralStone");
            floorStone.SetFloat(floorDimProperty, 1f);
            sky = MaterialFor("AstralSky");
            mist = MaterialFor("AstralMist");
            glowMat = MaterialFor("AstralGlow");

            var quad = new VoxelCraft();
            quad.Quad(new P(-321, -181, 0), new P(-321, 181, 0), new P(321, 181, 0), new P(321, -181, 0),
                Color.white, V.zero, V.up, V.one, V.right);
            skyQuad = Track(quad.Finish("Twilight sky"));

            particles = Track(new Mesh { name = "Pooled ground and alpha VFX", indexFormat = IndexFormat.UInt32 });
            particles.MarkDynamic();
            glowMesh = Track(new Mesh { name = "Pooled additive skill VFX", indexFormat = IndexFormat.UInt32 });
            glowMesh.MarkDynamic();
            voxelFxMesh = Track(new Mesh { name = "Pooled 3D volumetric voxel VFX", indexFormat = IndexFormat.UInt32 });
            voxelFxMesh.MarkDynamic();

            // Load Blender-authored FBX asset suite from Resources/VoxelModels/
            landscape = LoadBlenderParts("LobbyIsland", 1)[0];
            halo = LoadBlenderParts("LobbyHalo", 1)[0];
            background = LoadBlenderParts("LobbyDistance", 1)[0];
            var gateParts = LoadBlenderParts("Gates", 4);
            for (int i = 0; i < 4; i++) gates[i] = gateParts[i];
            var vfxParts = LoadBlenderParts("VfxProps", 5);
            for (int i = 0; i < 5; i++) vfxProps[i] = vfxParts[i];

            for (int i = 0; i <= 11; i++)
            {
                int parts = i < 3 || i == 5 || i == 6 || i == 7 ? 4 : (i == 3 || i == 4) ? 3 : 1;
                var loaded = LoadBlenderParts(ShapeAssetNames[i], parts);
                for (int j = 0; j < parts; j++) models[i, j] = loaded[j];
            }
        }

        float NextFloat()
        {
            rngState = rngState * 1664525u + 1013904223u;
            return (rngState & 0x00FFFFFFu) / 16777216f;
        }
        float Rng(float a, float b) => a + (b - a) * NextFloat();

        void ResetVfx()
        {
            vParticleCount = 0;
            markCount = 0;
            dynLightCount = 0;
            seenFx.Clear();
            actorYaw.Clear();
            lastSimTime = -1f;
            frameDt = 0f;
        }

        float ResolveYaw(int id, V dir, float turnSpeed)
        {
            bool hasCur = actorYaw.TryGetValue(id, out float cur);
            if (dir.sqrMagnitude < .0004f) return hasCur ? cur : 0f;
            float target = Mathf.Atan2(-dir.x, dir.y) * Mathf.Rad2Deg;
            float next = (!hasCur || frameDt <= 0f) ? target : Mathf.MoveTowardsAngle(cur, target, turnSpeed * frameDt);
            actorYaw[id] = next;
            return next;
        }

        void Submit(Mesh m, M transform, Material material = null, float hit = 0, Color? tint = null)
        {
            if (m == null || m.vertexCount == 0) return;
            var rp = new RenderParams(material ?? stone)
            {
                camera = camera,
                shadowCastingMode = ShadowCastingMode.Off,
                receiveShadows = false,
                lightProbeUsage = LightProbeUsage.Off
            };
            if (hit > 0 || tint.HasValue)
            {
                props.Clear();
                if (hit > 0) props.SetFloat(flashProperty, hit);
                if (tint.HasValue) props.SetColor(tintProperty, tint.Value);
                rp.matProps = props;
            }
            Graphics.RenderMesh(rp, m, 0, transform);
        }

        // Exact orthographic projection keeping screen-space combat, HUD bars and pickups pixel-locked
        P Ground(float x, float y, float h = 0) => new P(x - worldOrigin.x, h, (worldOrigin.y - y - h * tiltCosine) / tiltSine);
        P GroundPt(V p, float h) => Ground(p.x, p.y, h);
        P ScreenPoint(V p, float depth = -280) => camTarget + rotation * new P((p.x - camOrigin.x) - 320f, 180f - (p.y - camOrigin.y), depth);
        static M At(P p, Q rot, float s = 1) => M.TRS(p, rot, P.one * s);
        static M At(P p, Q rot, P scale) => M.TRS(p, rot, scale);
        static V Angle(float radians) => new V(Mathf.Cos(radians), Mathf.Sin(radians));
        static int Hex(Color c) => (Mathf.RoundToInt(Mathf.Clamp01(c.r) * 255) << 16) | (Mathf.RoundToInt(Mathf.Clamp01(c.g) * 255) << 8) | Mathf.RoundToInt(Mathf.Clamp01(c.b) * 255);
        static Color SrgbColor(int hex) => new Color(((hex >> 16) & 255) / 255f, ((hex >> 8) & 255) / 255f, (hex & 255) / 255f, 1f);
        static Color LinearColor(int hex)
        {
            var c = SrgbColor(hex);
            return QualitySettings.activeColorSpace == ColorSpace.Linear ? c.linear : c;
        }

        static byte ClassifyRamp(Shape kind, Color tint)
        {
            if (kind == Shape.FrostNova || kind == Shape.ShieldDome) return 0;
            if (kind == Shape.HealPillar) return 2;
            if (kind == Shape.GoldAura) return 1;
            if (tint.b > .85f && tint.r > .65f && tint.g < .72f) return 4; // violet
            if (tint.b > tint.g + .04f && tint.b > .80f && tint.r < .60f) return 0; // ice / star blue
            if (tint.g > tint.b + .08f && tint.g > .80f && tint.r < .60f) return 2; // green / jade
            if (tint.r > .90f && tint.g < .68f) return 3;                  // crimson / ember
            if (tint.r > .90f && tint.g >= .68f) return 1;                 // gold
            return kind == Shape.ClawCross ? (byte)3 : kind == Shape.SummonCircle ? (byte)2 : (byte)1;
        }

        static float EstDuration(Shape kind)
        {
            switch (kind)
            {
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

        static Color LightTintForRamp(byte ramp)
        {
            switch (ramp)
            {
                case 0: return LinearColor(0x58d4ff); // Frost / StarBlue
                case 1: return LinearColor(0xffc94d); // SolarGold
                case 2: return LinearColor(0x46f4a8); // SpiritJade
                case 3: return LinearColor(0xff6b35); // CrimsonFire / Meteor
                case 4: return LinearColor(0xb672ff); // VoidViolet
                default: return LinearColor(0xffaa55);
            }
        }

        void AddLight(P worldPos, byte ramp, float radius, float intensity, float duration, float preSimAge)
        {
            float rem = duration - preSimAge;
            if (rem <= .01f) return;
            var dl = new DynamicLight
            {
                pos = worldPos,
                color = LightTintForRamp(ramp),
                radius = radius,
                intensity = intensity,
                life = rem,
                maxLife = duration
            };
            if (dynLightCount >= MaxLights)
            {
                int evict = 0;
                float minRem = dynLights[0].life;
                for (int i = 1; i < dynLightCount; i++)
                {
                    if (dynLights[i].life < minRem) { minRem = dynLights[i].life; evict = i; }
                }
                dynLights[evict] = dl;
            }
            else dynLights[dynLightCount++] = dl;
        }

        void AddParticle(VoxelParticle p, float preSimAge)
        {
            if (preSimAge > 0f)
            {
                StepParticle(ref p, preSimAge);
                if (p.life <= 0f) return;
            }
            if (vParticleCount >= MaxParticles)
            {
                int evict = 0;
                float minLife = vParticles[0].life;
                for (int i = 1; i < vParticleCount; i++)
                {
                    if (vParticles[i].life < minLife) { minLife = vParticles[i].life; evict = i; }
                }
                vParticles[evict] = p;
                return;
            }
            vParticles[vParticleCount++] = p;
        }

        static void StepParticle(ref VoxelParticle p, float dt)
        {
            int steps = dt > .05f ? Mathf.Min(12, Mathf.CeilToInt(dt / .02f)) : 1;
            float h = dt / steps;
            for (int s = 0; s < steps; s++)
            {
                p.life -= h;
                if (p.life <= 0f) return;
                p.vy -= p.g * h;
                p.x += p.vx * h;
                p.y += p.vy * h;
                p.z += p.vz * h;
                p.rot += p.rotSpd * h;
                if (p.y < p.size * .5f)
                {
                    p.y = p.size * .5f;
                    if (p.bounce > 0f && Mathf.Abs(p.vy) > 16f)
                    {
                        p.vy = -p.vy * p.bounce;
                        p.vx *= .72f;
                        p.vz *= .72f;
                        p.rotSpd *= .7f;
                    }
                    else
                    {
                        p.vy = 0f;
                        p.vx *= .8f;
                        p.vz *= .8f;
                        p.rotSpd *= .6f;
                    }
                }
                float damp = Mathf.Pow(p.drag, h * 60f);
                p.vx *= damp;
                p.vz *= damp;
            }
        }

        void AddMark(P worldPos, float radius, float duration, MarkKind kind, byte ramp, int seed, float preSimAge)
        {
            if (preSimAge >= duration) return;
            var m = new GroundMark
            {
                x = worldPos.x,
                z = worldPos.z,
                radius = Mathf.Clamp(radius, 18f, 44f),
                age = preSimAge,
                duration = duration,
                emberAcc = 0f,
                kind = kind,
                ramp = ramp,
                seed = seed
            };
            if (markCount >= MaxMarks)
            {
                int evict = 0;
                float oldest = marks[0].age / marks[0].duration;
                for (int i = 1; i < markCount; i++)
                {
                    float ratio = marks[i].age / marks[i].duration;
                    if (ratio > oldest) { oldest = ratio; evict = i; }
                }
                marks[evict] = m;
            }
            else marks[markCount++] = m;
        }

        void SpawnVfxParticles(Figure a, float preSimAge)
        {
            byte ramp = ClassifyRamp(a.kind, a.tint);
            P wp = GroundPt(a.pos, 2f);
            float density = congestion;
            int ScaleCount(int n) => Mathf.Max(2, Mathf.RoundToInt(n * density));
            float ang0 = Mathf.Atan2(-a.dir.y, a.dir.x);

            switch (a.kind)
            {
                case Shape.Shockwave:
                {
                    AddLight(wp + P.up * 22f, ramp, Mathf.Max(140f, a.size * 3.2f), 1.65f, .62f, preSimAge);
                    int sparks = ScaleCount(20);
                    for (int i = 0; i < sparks; i++)
                    {
                        float ang = (i / (float)sparks) * Mathf.PI * 2f + Rng(-.15f, .15f);
                        float spd = Rng(55f, 155f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x, y = 8f, z = wp.z,
                            vx = Mathf.Cos(ang) * spd, vy = Rng(65f, 145f), vz = Mathf.Sin(ang) * spd,
                            g = 240f, drag = .94f, bounce = .24f, size = Rng(3.2f, 5.4f),
                            rot = Rng(0, 360), rotSpd = Rng(-320, 320),
                            life = Rng(.35f, .62f), maxLife = .62f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    int rocks = ScaleCount(16);
                    for (int i = 0; i < rocks; i++)
                    {
                        float ang = Rng(0, Mathf.PI * 2f);
                        float spd = Rng(50f, 135f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Rng(-8, 8), y = 6f, z = wp.z + Rng(-8, 8),
                            vx = Mathf.Cos(ang) * spd, vy = Rng(85f, 175f), vz = Mathf.Sin(ang) * spd,
                            g = 420f, drag = .97f, bounce = .48f, size = Rng(2.6f, 4.4f),
                            rot = Rng(0, 360), rotSpd = Rng(-400, 400),
                            life = Rng(.75f, 1.25f), maxLife = 1.25f, ramp = 5, emissive = false
                        }, preSimAge);
                    }
                    AddMark(wp, a.size * .62f, 2.2f, ramp == 2 ? MarkKind.Rune : MarkKind.Crater, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.FrostNova:
                {
                    AddLight(wp + P.up * 20f, 0, Mathf.Max(150f, a.size * 3.1f), 1.55f, .68f, preSimAge);
                    int shards = ScaleCount(22);
                    for (int i = 0; i < shards; i++)
                    {
                        float ang = (i % 6) * (Mathf.PI / 3f) + Rng(-.2f, .2f);
                        float spd = Rng(55f, 145f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Mathf.Cos(ang) * 10f, y = 6f, z = wp.z + Mathf.Sin(ang) * 10f,
                            vx = Mathf.Cos(ang) * spd, vy = Rng(65f, 140f), vz = Mathf.Sin(ang) * spd,
                            g = 320f, drag = .95f, bounce = .44f, size = Rng(2.8f, 4.8f),
                            rot = Rng(0, 360), rotSpd = Rng(-360, 360),
                            life = Rng(.45f, .85f), maxLife = .85f, ramp = 0, emissive = true
                        }, preSimAge);
                    }
                    AddMark(wp, a.size * .68f, 2.2f, MarkKind.Frost, 0, a.id, preSimAge);
                    break;
                }
                case Shape.StarLance:
                {
                    AddLight(wp + P.up * 24f, ramp, 155f, 1.75f, .52f, preSimAge);
                    int n = ScaleCount(18);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = Rng(0, Mathf.PI * 2f);
                        float spd = Rng(45f, 130f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Rng(-6, 6), y = i < 6 ? Rng(18, 52) : 6f, z = wp.z + Rng(-6, 6),
                            vx = Mathf.Cos(ang) * spd, vy = Rng(55f, 135f), vz = Mathf.Sin(ang) * spd,
                            g = 320f, drag = .95f, bounce = .42f, size = Rng(2.6f, 4.2f),
                            rot = Rng(0, 360), rotSpd = Rng(-380, 380),
                            life = Rng(.38f, .72f), maxLife = .72f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    AddMark(wp, a.size * .55f, 1.8f, MarkKind.StarScorch, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.Slash:
                case Shape.ClawCross:
                {
                    AddLight(wp + P.up * 16f, ramp, 125f, 1.35f, .38f, preSimAge);
                    int n = ScaleCount(a.kind == Shape.ClawCross ? 18 : 14);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = ang0 + Rng(-1.25f, 1.25f);
                        float spd = Rng(65f, 150f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Mathf.Cos(ang) * 14f, y = 14f + Rng(-4, 6), z = wp.z + Mathf.Sin(ang) * 14f,
                            vx = Mathf.Cos(ang) * spd, vy = Rng(35f, 95f), vz = Mathf.Sin(ang) * spd,
                            g = 240f, drag = .93f, bounce = .3f, size = Rng(2.4f, 4.0f),
                            rot = Rng(0, 360), rotSpd = Rng(-420, 420),
                            life = Rng(.28f, .52f), maxLife = .52f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    break;
                }
                case Shape.SummonCircle:
                case Shape.HealPillar:
                {
                    AddLight(wp + P.up * 22f, ramp, 145f, 1.45f, .78f, preSimAge);
                    int n = ScaleCount(18);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = Rng(0, Mathf.PI * 2f);
                        float r = Rng(6, 30);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Mathf.Cos(ang) * r, y = 4f, z = wp.z + Mathf.Sin(ang) * r,
                            vx = -Mathf.Sin(ang) * 26f, vy = Rng(55f, 115f), vz = Mathf.Cos(ang) * 26f,
                            g = -18f, drag = .97f, bounce = 0f, size = Rng(2.4f, 3.8f),
                            rot = Rng(0, 360), rotSpd = Rng(-240, 240),
                            life = Rng(.48f, .88f), maxLife = .88f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    AddMark(wp, a.size * .62f, 2.0f, MarkKind.Rune, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.ShieldDome:
                case Shape.GoldAura:
                {
                    AddLight(wp + P.up * 18f, ramp, 118f, 1.15f, .58f, preSimAge);
                    int n = ScaleCount(12);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = (i / (float)n) * Mathf.PI * 2f;
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x + Mathf.Cos(ang) * 24f, y = 6f, z = wp.z + Mathf.Sin(ang) * 24f,
                            vx = -Mathf.Sin(ang) * 35f, vy = Rng(35f, 75f), vz = Mathf.Cos(ang) * 35f,
                            g = -10f, drag = .96f, bounce = 0f, size = Rng(2.2f, 3.4f),
                            rot = Rng(0, 360), rotSpd = Rng(-260, 260),
                            life = Rng(.38f, .68f), maxLife = .68f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    break;
                }
                case Shape.Burst:
                {
                    AddLight(wp + P.up * 14f, ramp, 95f, 1.1f, .36f, preSimAge);
                    int n = ScaleCount(12);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = Rng(0, Mathf.PI * 2f);
                        float spd = Rng(45f, 115f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x, y = 8f, z = wp.z,
                            vx = Mathf.Cos(ang) * spd, vy = Rng(55f, 125f), vz = Mathf.Sin(ang) * spd,
                            g = 320f, drag = .95f, bounce = .38f, size = Rng(2.4f, 4.0f),
                            rot = Rng(0, 360), rotSpd = Rng(-380, 380),
                            life = Rng(.30f, .58f), maxLife = .58f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    if (a.size >= 24f) AddMark(wp, a.size * .54f, 1.5f, MarkKind.Crater, ramp, a.id, preSimAge);
                    break;
                }
                case Shape.Spark:
                {
                    int n = ScaleCount(5);
                    for (int i = 0; i < n; i++)
                    {
                        float ang = ang0 + Rng(-1.2f, 1.2f);
                        float spd = Rng(50f, 110f);
                        AddParticle(new VoxelParticle
                        {
                            x = wp.x, y = 14f, z = wp.z,
                            vx = Mathf.Cos(ang) * spd, vy = Rng(30f, 80f), vz = Mathf.Sin(ang) * spd,
                            g = 260f, drag = .92f, bounce = 0f, size = Rng(2.0f, 3.0f),
                            rot = Rng(0, 360), rotSpd = Rng(-400, 400),
                            life = Rng(.16f, .30f), maxLife = .30f, ramp = ramp, emissive = true
                        }, preSimAge);
                    }
                    break;
                }
            }
        }

        void ApplyAtmosphere(WorldFrame frame)
        {
            int ch = frame.lobby ? 0 : Mathf.Max(0, frame.stage - 1) / 3 % 3;
            Color bounce = ch == 1 ? new Color(.22f, .16f, .30f, 1) : ch == 2 ? new Color(.11f, .26f, .28f, 1) : new Color(.15f, .23f, .36f, 1);
            Color keyTint = ch == 1 ? new Color(.88f, .74f, .66f, 1) : ch == 2 ? new Color(.74f, .86f, .80f, 1) : new Color(.82f, .77f, .68f, 1);
            Color rimTint = ch == 1 ? new Color(.52f, .36f, .72f, 1) : ch == 2 ? new Color(.26f, .62f, .58f, 1) : new Color(.28f, .48f, .68f, 1);
            Vector4 focus = frame.lobby ? Vector4.zero : new Vector4(frame.playerPos.x - worldOrigin.x, 0, (worldOrigin.y - frame.playerPos.y) / tiltSine, 1f);
            stone.SetColor(bounceProperty, bounce); stone.SetColor(keyProperty, keyTint); stone.SetColor(rimProperty, rimTint); stone.SetVector(focusProperty, focus);
            floorStone.SetColor(bounceProperty, bounce); floorStone.SetColor(keyProperty, keyTint); floorStone.SetColor(rimProperty, rimTint); floorStone.SetVector(focusProperty, focus);

            // Push active 3D colored point lights to global shader uniforms (affecting both floor & voxel actors)
            int count = frame.lobby ? 0 : Mathf.Min(dynLightCount, MaxLights);
            for (int i = 0; i < count; i++)
            {
                var l = dynLights[i];
                float fade = Mathf.Clamp01(l.life / Mathf.Max(.01f, l.maxLife));
                lightPosBuf[i] = new Vector4(l.pos.x, l.pos.y, l.pos.z, l.radius);
                lightColBuf[i] = new Vector4(l.color.r, l.color.g, l.color.b, l.intensity * fade);
            }
            Shader.SetGlobalInt(vfxLightCountId, count);
            if (count > 0)
            {
                Shader.SetGlobalVectorArray(vfxLightPosId, lightPosBuf);
                Shader.SetGlobalVectorArray(vfxLightColId, lightColBuf);
            }
        }

        public void Draw(WorldFrame frame)
        {
            time = frame.time;
            float pitch = frame.lobby ? 22 : 38;
            rotation = Q.Euler(pitch, 0, 0);
            cameraForward = rotation * P.forward;
            tiltSine = Mathf.Sin(pitch * Mathf.Deg2Rad);
            tiltCosine = Mathf.Cos(pitch * Mathf.Deg2Rad);

            if (frame.lobby)
            {
                if (lastBattleId != 0) { ResetVfx(); lastBattleId = 0; }
                worldOrigin = new V(320f, 180f);
                camOrigin = V.zero;
                camTarget = P.zero;
            }
            else
            {
                if (frame.battleId != lastBattleId || frame.time < lastSimTime - .05f)
                {
                    ResetVfx();
                    lastBattleId = frame.battleId;
                }
                worldOrigin = Battle.Center;
                camOrigin = frame.camera;
                if (frame.shake > 0)
                {
                    float amp = frame.shake * 4.4f;
                    camOrigin.x = Mathf.Clamp(camOrigin.x + Mathf.Sin(time * 67f) * amp, 0, WorldFrame.WorldWidth - WorldFrame.ViewWidth);
                    camOrigin.y = Mathf.Clamp(camOrigin.y + Mathf.Cos(time * 83f) * amp, 0, WorldFrame.WorldHeight - WorldFrame.ViewHeight);
                }
                camTarget = Ground(camOrigin.x + 320f, camOrigin.y + 180f, 0);
            }

            camera.transform.SetPositionAndRotation(camTarget - cameraForward * 1000, rotation);
            camera.aspect = 640f / 360f;

            // Count active visible skill VFX for graceful density throttling
            int activeVfx = 0;
            if (!frame.lobby)
            {
                for (int i = 0; i < frame.actors.Count; i++)
                {
                    var a = frame.actors[i];
                    if ((int)a.kind >= (int)Shape.Burst && a.kind != Shape.Warning && a.kind != Shape.Spark && Visible(a.pos, 140)) activeVfx++;
                }
            }
            congestion = activeVfx <= 3 ? 1f : Mathf.Clamp(1f / Mathf.Sqrt(activeVfx / 3f), .42f, 1f);

            // Step 3D voxel particle physics, craters, and real-time colored point lights
            frameDt = 0f;
            if (!frame.lobby)
            {
                float dt = lastSimTime < 0f ? 0f : Mathf.Clamp(frame.time - lastSimTime, 0f, .12f);
                frameDt = dt;
                lastSimTime = frame.time;
                if (dt > 0f)
                {
                    for (int i = vParticleCount - 1; i >= 0; i--)
                    {
                        StepParticle(ref vParticles[i], dt);
                        if (vParticles[i].life <= 0f) vParticles[i] = vParticles[--vParticleCount];
                    }
                    for (int i = dynLightCount - 1; i >= 0; i--)
                    {
                        dynLights[i].life -= dt;
                        if (dynLights[i].life <= 0f) dynLights[i] = dynLights[--dynLightCount];
                    }
                    for (int i = markCount - 1; i >= 0; i--)
                    {
                        var m = marks[i];
                        m.age += dt;
                        if (m.age >= m.duration) { marks[i] = marks[--markCount]; continue; }
                        if (m.age < m.duration * .76f && vParticleCount < MaxParticles - 12)
                        {
                            m.emberAcc += dt;
                            if (m.emberAcc >= .10f)
                            {
                                m.emberAcc = 0f;
                                AddParticle(new VoxelParticle
                                {
                                    x = m.x + Rng(-m.radius * .65f, m.radius * .65f),
                                    y = 2.5f,
                                    z = m.z + Rng(-m.radius * .65f, m.radius * .65f),
                                    vx = Rng(-12, 12), vy = Rng(28, 60), vz = Rng(-12, 12),
                                    g = -10f, drag = .98f, bounce = 0f, size = Rng(2.0f, 3.0f),
                                    rot = Rng(0, 360), rotSpd = Rng(-180, 180),
                                    life = Rng(.45f, .78f), maxLife = .78f, ramp = m.ramp, emissive = true
                                }, 0f);
                            }
                        }
                        marks[i] = m;
                    }
                }
                frameFxIds.Clear();
                for (int i = 0; i < frame.actors.Count; i++)
                {
                    var a = frame.actors[i];
                    if ((int)a.kind < (int)Shape.Burst || a.kind == Shape.Warning) continue;
                    frameFxIds.Add(a.id);
                    if (!seenFx.Contains(a.id))
                    {
                        seenFx.Add(a.id);
                        float elapsed = Mathf.Clamp01(1f - a.life) * EstDuration(a.kind);
                        SpawnVfxParticles(a, elapsed);
                    }
                }
                if (seenFx.Count > 256) seenFx.RemoveWhere(id => !frameFxIds.Contains(id));
            }

            ApplyAtmosphere(frame);
            fx.Clear();
            glowFx.Clear();
            voxelFx.Clear();
            sky.SetFloat("_TimeOfDay", time);
            Submit(skyQuad, At(camTarget + cameraForward * 760, rotation), sky);

            if (frame.lobby) DrawLobby();
            else
            {
                DrawArena(frame);
                EmitGroundMarks();
            }

            activeActorIds.Clear();
            foreach (var p in frame.actors)
            {
                if ((int)p.kind < 8) { activeActorIds.Add(p.id); DrawActor(p, frame.lobby); }
                else if ((int)p.kind < 12) DrawMissile(p);
                else DrawEffect(p);
            }
            if (!frame.lobby && actorYaw.Count > 192)
            {
                var stale = new List<int>();
                foreach (var kv in actorYaw) if (!activeActorIds.Contains(kv.Key)) stale.Add(kv.Key);
                for (int i = 0; i < stale.Count; i++) actorYaw.Remove(stale[i]);
            }
            if (!frame.lobby)
            {
                DrawHeroBuffs(frame);
                EmitVoxelParticles();
            }

            voxelFx.Upload(voxelFxMesh);
            if (voxelFxMesh.vertexCount > 0) Submit(voxelFxMesh, M.identity, stone);
            fx.Upload(particles);
            if (particles.vertexCount > 0) Submit(particles, M.identity, mist);
            glowFx.Upload(glowMesh);
            if (glowMesh.vertexCount > 0) Submit(glowMesh, M.identity, glowMat);
        }

        void EmitGroundMarks()
        {
            voxelFx.frame = M.identity;
            for (int i = 0; i < markCount; i++)
            {
                var m = marks[i];
                float p = m.age / m.duration;
                float scaleFade = p > .72f ? Mathf.Clamp01(1f - (p - .72f) / .28f) : 1f;
                float heat = Mathf.Clamp01(1f - p * 1.4f);
                float cell = m.radius * .40f;
                for (int gx = -2; gx <= 2; gx++)
                {
                    for (int gz = -2; gz <= 2; gz++)
                    {
                        float d = Mathf.Sqrt(gx * gx + gz * gz);
                        if (d > 2.25f) continue;
                        if (m.kind == MarkKind.Rune && d < 1.35f && d > 0.5f) continue;
                        if (m.kind == MarkKind.StarScorch && gx != 0 && gz != 0 && d > 1.3f) continue;
                        float bx = m.x + gx * cell;
                        float bz = m.z + gz * cell;
                        bool hot = d < 1.35f && (((gx * 3 + gz * 7 + m.seed) & 1) == 0 || d < .8f);
                        int col;
                        float glow;
                        if (m.kind == MarkKind.Frost)
                        {
                            col = hot ? Ramps[0, heat > .4f ? 1 : 2] : Ramps[0, 3];
                            glow = hot ? .85f * heat + .25f : .35f;
                        }
                        else if (m.kind == MarkKind.Rune)
                        {
                            col = hot ? Ramps[m.ramp, 1] : Ramps[m.ramp, 3];
                            glow = hot ? .95f : .55f;
                        }
                        else
                        {
                            col = hot && heat > .22f ? Ramps[m.ramp, heat > .6f ? 1 : 2] : 0x1c1824;
                            glow = hot && heat > .22f ? heat : 0f;
                        }
                        float s = cell * .94f * scaleFade;
                        float h = (m.kind == MarkKind.Frost ? 1.8f : 1.35f) * scaleFade;
                        voxelFx.Box(bx, h * .5f + .18f, bz, s, h, s, col, glow);
                    }
                }
            }
        }

        void EmitVoxelParticles()
        {
            for (int i = 0; i < vParticleCount; i++)
            {
                var p = vParticles[i];
                float ageFrac = 1f - Mathf.Clamp01(p.life / p.maxLife);
                int idx = Mathf.Clamp((int)(ageFrac * 5f), 0, 4);
                int rgb = Ramps[p.ramp, idx];
                float s = p.size * (p.emissive ? (1f - ageFrac * .52f) : (1f - ageFrac * .28f));
                if (s < .6f) continue;
                voxelFx.frame = M.TRS(new P(p.x, p.y, p.z), Q.Euler(p.rot * .6f, p.rot, p.rot * .4f), P.one);
                voxelFx.Box(0, 0, 0, s, s, s, rgb, p.emissive ? (1f - ageFrac * .45f) : 0f);
            }
            voxelFx.frame = M.identity;
        }

        void DrawLobby()
        {
            Submit(background, At(cameraForward * 468, rotation));
            Submit(halo, At(ScreenPoint(new V(445, 150), 170), rotation * Q.Euler(0, 0, time * 2.2f)));
            Submit(landscape, At(Ground(445, 236, 14) - P.up * 14, Q.identity));
            Glow(new V(445, 150), 107, 101, 0x4ad4ef, .17f, 136);
            Glow(new V(445, 150), 84, 83, 0x8d75f6, .12f, 135);
            Glow(new V(545, 172), 52, 45, 0x17bbff, .26f);
            Glow(new V(344, 182), 50, 39, 0x9552f8, .26f);
            for (int i = 0; i < 50; i++)
            {
                float t = time * (5 + i % 5) + i * 52f;
                float y = 245 - Mathf.Repeat(t, 232);
                float x = 445 + Mathf.Sin(i * 38.4f) * 151 + Mathf.Sin(time + i) * 3;
                var p = new V(x, y);
                float a = .55f + .38f * Mathf.Sin(time * 1.8f + i * 24);
                int color = i % 3 == 0 ? Cyan : Gold;
                float s = .5f + (i % 4) * .22f;
                Dot(p, s, color, a, .7854f);
                if (i % 5 == 0)
                {
                    Glow(p, 5, 5, color, .14f * a);
                    Line(p - V.up * s * 3, p + V.up * s * 3, .6f, color, a);
                    Line(p - V.right * s * 2, p + V.right * s * 2, .6f, color, a);
                }
            }
            for (int i = 0; i < 4; i++)
            {
                float theta = time * .26f + i * MathF.PI * .5f;
                var p = new V(445, 150) + Angle(theta) * 112;
                Glow(p, 9, 9, Gold, .30f);
                Dot(p, 2.1f, Gold, .9f, .7854f); Dot(p, 1.1f, 0xfffced, 1, .7854f);
            }
        }

        bool Visible(V worldPos, float margin = 110f)
        {
            float sx = worldPos.x - camOrigin.x, sy = worldPos.y - camOrigin.y;
            return sx >= -margin && sx <= 640f + margin && sy >= -margin && sy <= 360f + margin;
        }

        void DrawArena(WorldFrame f)
        {
            int chapter = Mathf.Max(0, f.stage - 1) / 3;
            if (arenaChapter != chapter)
            {
                if (arena != null) Object.Destroy(arena);
                arena = VoxelLandscape.Arena(chapter); arenaChapter = chapter;
            }
            var center = Battle.Center;
            Submit(arena, M.identity, floorStone);
            int gate = Mathf.Clamp(f.gate, 0, 3);
            Submit(gates[gate], At(P.zero, Q.Euler(0, gate == 0 ? 0 : time * 18, 0)));
            if (gate > 0 && Visible(center, 100))
            {
                int color = gate == 1 ? 0x4dffb7 : gate == 2 ? Gold : Red;
                GroundGlow(center, 36, color, .26f + .07f * Mathf.Sin(time * 4.5f), .58f);
                for (int i = 0; i < 14; i++)
                {
                    float k = Mathf.Repeat(i * .397f + time * .65f, 1);
                    var pt = center + new V(Mathf.Sin(i * 5.82f + time) * 15, 4 - k * 36);
                    AddDot(pt, .75f + .7f * (1 - k), color, (1 - k) * .82f, .785f);
                }
            }
            int runeCol = chapter % 3 == 0 ? Cyan : chapter % 3 == 1 ? 0xb597ff : Gold;
            foreach (int sx in Sides) foreach (int sz in Sides)
            {
                var plaza = new V(center.x + 420 * sx, center.y + 220 * sz);
                if (Visible(plaza, 120)) GroundGlow(plaza, 30, runeCol, .16f + .04f * Mathf.Sin(time * 3 + sx + sz), .54f);
            }
        }

        void DrawHeroBuffs(WorldFrame f)
        {
            var p = f.playerPos;
            P wp = GroundPt(p, 0);
            if (f.shieldRatio > 0)
            {
                for (int i = 0; i < 6; i++)
                {
                    float ang = time * 1.6f + i * Mathf.PI / 3f;
                    P pt = wp + new P(Mathf.Cos(ang) * 20f, 3f + Mathf.Sin(time * 4f + i) * 1.4f, Mathf.Sin(ang) * 20f);
                    voxelFx.frame = M.TRS(pt, Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                    voxelFx.Box(0, 0, 0, 2.2f, 2.6f, 4.6f, Cyan, .85f);
                }
                voxelFx.frame = M.identity;
            }
            if (f.healActive)
            {
                for (int i = 0; i < 4; i++)
                {
                    float k = Mathf.Repeat(time * 1.2f + i * .25f, 1);
                    P pt = wp + new P(Mathf.Cos(time * 4 + i * 1.6f) * 16f, 4f + k * 28f, Mathf.Sin(time * 4 + i * 1.6f) * 16f);
                    voxelFx.frame = M.TRS(pt, Q.Euler(0, time * 120f, 0), P.one);
                    voxelFx.Box(0, 0, 0, 3.6f, 1.2f, 1.2f, Emerald, 1f);
                    voxelFx.Box(0, 0, 0, 1.2f, 3.6f, 1.2f, 0xf5fbff, 1f);
                }
                voxelFx.frame = M.identity;
            }
            if (f.goldActive)
            {
                for (int i = 0; i < 8; i++)
                {
                    float ang = -time * 2.0f + i * Mathf.PI * .25f;
                    P pt = wp + new P(Mathf.Cos(ang) * 24f, 3.2f, Mathf.Sin(ang) * 24f);
                    voxelFx.frame = M.TRS(pt, Q.Euler(45f, -ang * Mathf.Rad2Deg, 45f), P.one);
                    voxelFx.Box(0, 0, 0, 2.6f, 2.6f, 2.6f, i % 2 == 0 ? 0xfff2a6 : Gold, .95f);
                }
                voxelFx.frame = M.identity;
            }
        }

        void DrawActor(Figure p, bool lobby)
        {
            if (!lobby && !Visible(p.pos, 95)) return;
            int kind = (int)p.kind;
            bool hero = kind < 3;
            float scale = p.size;
            float height = hero ? 32 : kind == 3 ? 20 : kind == 4 ? 26 : kind == 5 ? 30 : kind == 6 ? 56 : 14;
            float foot = p.pos.y + height * scale * tiltCosine * .48f;
            float floor = lobby ? 14.66f : 0.54f;
            var basePos = Ground(p.pos.x, foot, floor);
            bool moving = !lobby && p.dir.sqrMagnitude > .02f;
            float phase = time * (lobby ? 2.1f : kind == 6 ? 4.2f : 9.5f) + p.id * .72f;
            float rise = Mathf.Sin(phase);
            float turnSpeed = hero ? 780f : kind == (int)Shape.Boss ? 260f : kind == (int)Shape.Brute ? 380f : 560f;
            float yaw = lobby ? 16 + 3.4f * Mathf.Sin(time * .87f) : ResolveYaw(p.id, p.dir, turnSpeed);
            var rot = Q.Euler(0, yaw, lobby ? 0 : rise * (hero ? 1.1f : 2.8f));
            float lift = (kind == 7 ? 5 : kind == 4 ? 3 : kind == 6 ? 4 : 0) + (hero ? 0 : .9f + .95f * rise);
            float shadowR = (hero ? 13.5f : kind == 6 ? 31 : kind == 5 ? 18 : kind == 7 ? 7 : 11) * scale;
            Shadow(Ground(p.pos.x, foot, lobby ? 14.56f : 0.46f), shadowR);
            float bounce = hero ? (lobby ? .48f : .42f) * scale * Mathf.Abs(rise) : lift;
            P at = basePos + P.up * bounce;

            if (hero)
            {
                Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                float stride = moving ? Mathf.Sin(phase) * 3.2f * scale : 0;
                float stepL = moving ? Mathf.Max(0, Mathf.Cos(phase)) * 1.8f * scale : 0;
                float stepR = moving ? Mathf.Max(0, -Mathf.Cos(phase)) * 1.8f * scale : 0;
                Submit(models[kind, 1], At(basePos + rot * (new P(0, stepL, stride)), rot, scale), null, p.flash);
                Submit(models[kind, 2], At(basePos + rot * (new P(0, stepR, -stride)), rot, scale), null, p.flash);
                P hand = at + P.up * (scale * Mathf.Sin(phase + .85f) * .55f);
                Submit(models[kind, 3], At(hand, rot, scale), null, p.flash);
                if (!lobby)
                {
                    var mark = new V(p.pos.x, foot + 1f);
                    GroundArc(mark, 14.5f, 0x091326, .55f, 0, 2 * Mathf.PI, 2.4f, .52f, false);
                    GroundArc(mark, 14.2f, 0x58ffe8, .85f, 0, 2 * Mathf.PI, 1.35f, .56f, false);
                    Dot(new V(p.pos.x, p.pos.y - 21), 1.8f, Gold, .95f, .7854f);
                }
            }
            else if (kind == (int)Shape.Grunt)
            {
                Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                float flap = Mathf.Sin(phase * 1.7f) * 28f;
                Submit(models[kind, 1], At(at, rot * Q.Euler(0, 0, flap), scale), null, p.flash);
                Submit(models[kind, 2], At(at, rot * Q.Euler(0, 0, -flap), scale), null, p.flash);
            }
            else if (kind == (int)Shape.Archer)
            {
                Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                Submit(models[kind, 1], At(at + P.up * (Mathf.Sin(phase * 1.3f) * 1.4f), rot * Q.Euler(0, time * 55f, 0), scale), null, p.flash);
                Submit(models[kind, 2], At(at + P.up * (Mathf.Cos(phase) * 1.1f), rot, scale), null, p.flash);
            }
            else if (kind == (int)Shape.Brute)
            {
                Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                float stomp = moving ? Mathf.Sin(phase * .85f) * 2.8f * scale : 0;
                Submit(models[kind, 1], At(basePos + rot * new P(0, Mathf.Max(0, stomp), stomp), rot, scale), null, p.flash);
                Submit(models[kind, 2], At(basePos + rot * new P(0, Mathf.Max(0, -stomp), -stomp), rot, scale), null, p.flash);
                Submit(models[kind, 3], At(at + P.up * (Mathf.Sin(phase * .85f) * 1.6f), rot * Q.Euler(0, 0, Mathf.Sin(phase * .85f) * 6f), scale), null, p.flash);
            }
            else if (kind == (int)Shape.Boss)
            {
                bool enraged = p.hp <= .5f;
                Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                var haloCenter = at + rot * new P(0, 36 * scale, 10 * scale);
                var haloRot = rot * Q.Euler(0, 0, time * (enraged ? 78f : 36f));
                Submit(models[kind, 1], M.TRS(haloCenter, haloRot, P.one * scale) * M.Translate(new P(0, -36, -10)), null, p.flash);
                Submit(models[kind, 2], At(at + P.up * (Mathf.Sin(phase * 1.2f) * 2.4f), rot, scale), null, p.flash);
                if (enraged) Submit(models[kind, 3], At(at + P.up * (Mathf.Sin(phase * 3f) * 1.5f), rot, scale), null, p.flash);
                GroundArc(new V(p.pos.x, foot + 1f), 28f, enraged ? Red : 0xa05cff, .52f, 0, Mathf.PI * 2, 2f, .55f, false);
                GroundGlow(new V(p.pos.x, foot), 30f, enraged ? 0xff4d42 : 0x9658ff, enraged ? .22f : .15f, .52f);
            }
            else if (kind == (int)Shape.Pet)
            {
                bool lantern = p.tint.r > .9f;
                if (lantern)
                {
                    Submit(models[kind, 3], At(at, Q.Euler(0, time * 48f, 0), scale), null, p.flash);
                    GroundGlow(new V(p.pos.x, foot), 14, 0xff9e44, .16f, .52f);
                }
                else
                {
                    Submit(models[kind, 0], At(at, rot, scale), null, p.flash);
                    float flap = Mathf.Sin(phase * 2f) * 26f;
                    Submit(models[kind, 1], At(at, rot * Q.Euler(0, 0, flap), scale), null, p.flash);
                    Submit(models[kind, 2], At(at, rot * Q.Euler(0, 0, -flap), scale), null, p.flash);
                    GroundGlow(new V(p.pos.x, foot), 12, Hex(p.tint), .14f, .52f);
                }
            }
        }

        void DrawMissile(Figure p)
        {
            if (!Visible(p.pos, 60)) return;
            bool coin = p.kind == Shape.Coin;
            bool hostile = p.kind == Shape.Hazard;
            float r = Mathf.Atan2(-p.dir.y, p.dir.x) * Mathf.Rad2Deg;
            Q rot = coin ? Q.Euler(-14, Mathf.Sin(time * 3 + p.id) * 56, 0) : rotation * Q.Euler(0, 0, r);
            P position = Ground(p.pos.x, p.pos.y, coin ? 4.5f : 14.5f);
            if (coin) position += P.up * Mathf.Sin(time * 4 + p.id) * .55f;
            float meshScale = coin ? p.size * .84f : p.size;
            Submit(models[(int)p.kind, 0], At(position, rot, meshScale));
            int color = coin ? 0xffc347 : p.kind == Shape.Arrow ? Cyan : hostile ? Red : 0x78f5a2;
            if (coin)
            {
                AddGlow(p.pos, 4.6f, 4.6f, color, .13f, -220);
                return;
            }
            if (hostile)
            {
                // High-priority L4 enemy projectile ring
                Arc(p.pos, 7.2f, 0x1a060e, .88f, 0, Mathf.PI * 2, 2.1f, 1, -320);
                Arc(p.pos, 6.2f, Red, .96f, 0, Mathf.PI * 2, 1.4f, 1, -325);
                AddGlow(p.pos, 9.5f, 9.5f, Red, .24f, -315);
                var d = p.dir.normalized;
                Line(p.pos - d * 4, p.pos - d * 11, 2.2f, Red, .62f, -318);
                return;
            }
            // Stepped voxel cube trail behind friendly projectiles
            var dir = p.dir.normalized;
            for (int n = 1; n <= 2; n++)
            {
                P tp = Ground(p.pos.x - dir.x * (n * 7f), p.pos.y - dir.y * (n * 7f), 14.5f);
                voxelFx.frame = M.TRS(tp, Q.Euler(45, time * 240 + n * 40, 45), P.one);
                float sz = 3.2f - n * .9f;
                voxelFx.Box(0, 0, 0, sz, sz, sz, color, .95f);
            }
            voxelFx.frame = M.identity;
        }

        // True 3D Volumetric Voxel Skill VFX (Blender FBX VFX Props + Sawtooth 3D Cube Shockwaves +
        // 3D Crystal Spikes + 3D Rune Pillars + Ground Craters + Real-Time Colored Point Lights)
        void DrawEffect(Figure p)
        {
            if (!Visible(p.pos, 180) && p.kind != Shape.Beam) return;
            float t = 1f - p.life;
            float ease = 1f - (1f - t) * (1f - t);
            float r = Mathf.Max(8f, p.size);
            byte ramp = ClassifyRamp(p.kind, p.tint);
            int c0 = Ramps[ramp, 0], c1 = Ramps[ramp, 1], c2 = Ramps[ramp, 2], c3 = Ramps[ramp, 3];
            P wp = GroundPt(p.pos, 0f);
            float fade = Mathf.Clamp01(p.life * 2.2f);
            float a = fade * congestion;

            switch (p.kind)
            {
                case Shape.Warning:
                    // L4 Hostile Warning: bold crimson ground telegraph always crisp and legible
                    GroundGlow(p.pos, r * .96f, Red, .18f + .14f * t, .56f);
                    GroundArc(p.pos, r, 0x22070d, .78f, 0, Mathf.PI * 2, 3.2f, .60f, false);
                    GroundArc(p.pos, r, Red, .98f, 0, Mathf.PI * 2, 2.0f, .62f, false);
                    GroundArc(p.pos, r * .88f, Gold, .90f, -Mathf.PI * .5f, Mathf.PI * 2 * t, 1.6f, .64f, false);
                    break;

                case Shape.Slash:
                {
                    float yawDeg = Mathf.Atan2(p.dir.y, p.dir.x) * Mathf.Rad2Deg;
                    float sweep = -35f + ease * 78f;
                    float sScale = (r / 30f) * (.72f + .30f * fade);
                    Color slashTint = ramp == 1 ? new Color(1f, .92f, .58f) : Color.white;
                    Submit(vfxProps[3], At(wp + P.up * 13f, Q.Euler(0, yawDeg + sweep, 0), sScale), null, t < .16f ? .24f : 0f, slashTint);
                    break;
                }

                case Shape.Beam:
                    if (p.id < 0)
                    {
                        float bFade = .34f + .52f * t;
                        Line(p.pos, p.pos + p.dir, 4.2f, Red, bFade * .34f, -320);
                        Line(p.pos, p.pos + p.dir, 1.4f, Red, bFade, -322);
                    }
                    else
                    {
                        // 3D stepped voxel energy nodes along the beam + crisp core
                        P bFrom = GroundPt(p.pos, 15f);
                        P bTo = GroundPt(p.pos + p.dir, 15f);
                        int nodes = Mathf.Clamp(Mathf.CeilToInt(p.dir.magnitude / 14f), 3, 20);
                        for (int i = 0; i <= nodes; i++)
                        {
                            float u = i / (float)nodes;
                            P np = P.Lerp(bFrom, bTo, u);
                            float sz = (2.6f + 1.8f * Mathf.Sin(u * Mathf.PI)) * p.life + 1.1f;
                            voxelFx.frame = M.TRS(np, Q.Euler(45f, time * 320f + i * 28f, 45f), P.one);
                            voxelFx.Box(0, 0, 0, sz, sz, sz, i % 2 == 0 ? c0 : c2, 1f);
                        }
                        voxelFx.frame = M.identity;
                        AddLine(p.pos, p.pos + p.dir, Mathf.Clamp(r * .55f, 2f, 4.5f), c1, a * .75f, -262);
                    }
                    break;

                case Shape.Shockwave:
                {
                    // Blender 3D Meteor Core flash at center on impact frames (t < 0.32)
                    if (t < .32f)
                    {
                        float mScale = (1f - t / .32f) * Mathf.Clamp(r / 36f, .9f, 1.8f);
                        Submit(vfxProps[0], At(wp + P.up * (10f + t * 24f), Q.Euler(t * 240f, t * 380f, 0), mScale), null, t < .12f ? .8f : 0f);
                    }
                    // 360-deg Sawtooth 3D Volumetric Voxel Cube Shockwave Ring (exact voxel_meteor_vfx.html feel!)
                    float sr = r * (.34f + .92f * ease);
                    int segs = 24;
                    float blockS = (5.4f * p.life + 2.2f);
                    for (int i = 0; i < segs; i++)
                    {
                        float ang = (i / (float)segs) * Mathf.PI * 2f + t * 1.4f;
                        float spike = (i % 3 == 0 ? 1.16f : 0.94f);
                        float bx = wp.x + Mathf.Cos(ang) * sr * spike;
                        float bz = wp.z + Mathf.Sin(ang) * sr * spike;
                        float bh = blockS * (i % 3 == 0 ? 2.1f : 1.15f) * p.life + 1.4f;
                        int col = t < .25f ? c0 : (i % 3 == 0 ? c1 : t < .65f ? c2 : c3);
                        voxelFx.frame = M.TRS(new P(bx, bh * .5f + .3f, bz), Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                        voxelFx.Box(0, 0, 0, blockS, bh, blockS * 1.25f, col, 1f);
                    }
                    voxelFx.frame = M.identity;
                    GroundGlow(p.pos, sr * .92f, c2, a * .22f, .58f);
                    break;
                }

                case Shape.ShieldDome:
                {
                    // 3D hollow hexagonal voxel rune segments + 6 orbiting Blender Rune Crystals (center clear!)
                    float dr = r * (.66f + .38f * Mathf.Min(1, t * 2f));
                    float hRot = time * 2.2f + p.id;
                    for (int i = 0; i < 6; i++)
                    {
                        float ang = hRot + i * Mathf.PI / 3f;
                        P pos3 = wp + new P(Mathf.Cos(ang) * dr, 3f + Mathf.Sin(time * 5 + i) * 2f, Mathf.Sin(ang) * dr);
                        Submit(vfxProps[4], At(pos3, Q.Euler(0, -ang * Mathf.Rad2Deg + time * 90f, 0), .42f * fade + .18f),
                            null, t < .18f ? .6f : 0f, SrgbColor(c2));
                        float midAng = ang + Mathf.PI / 6f;
                        P segP = wp + new P(Mathf.Cos(midAng) * dr * .92f, 2.2f, Mathf.Sin(midAng) * dr * .92f);
                        voxelFx.frame = M.TRS(segP, Q.Euler(0, -midAng * Mathf.Rad2Deg, 0), P.one);
                        voxelFx.Box(0, 0, 0, 2.2f, 3.2f * p.life + 1f, dr * .55f, i % 2 == 0 ? c1 : c2, .92f);
                    }
                    voxelFx.frame = M.identity;
                    GroundGlow(p.pos, dr * .85f, c2, a * .16f, .58f);
                    break;
                }

                case Shape.HealPillar:
                {
                    float hr = r * (.55f + .48f * ease);
                    int segs = 16;
                    for (int i = 0; i < segs; i++)
                    {
                        float ang = (i / (float)segs) * Mathf.PI * 2f + time * 2.4f;
                        P pt = wp + new P(Mathf.Cos(ang) * hr, 1.8f, Mathf.Sin(ang) * hr);
                        voxelFx.frame = M.TRS(pt, Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                        voxelFx.Box(0, 0, 0, 2.8f, (i % 4 == 0 ? 7f : 2.8f) * p.life + 1f, 3.4f, i % 4 == 0 ? c0 : c2, 1f);
                    }
                    // Rising 3D voxel '+' crosses
                    for (int i = 0; i < 6; i++)
                    {
                        float k = Mathf.Repeat(t * 1.4f + i * .19f, 1f);
                        float ang = i * 1.05f + time * 2.5f;
                        P pt = wp + new P(Mathf.Cos(ang) * (hr * .55f), 6f + k * 48f, Mathf.Sin(ang) * (hr * .55f));
                        voxelFx.frame = M.TRS(pt, Q.Euler(0, time * 110f, 0), P.one);
                        float cs = 5.4f * (1f - k * .35f);
                        voxelFx.Box(0, 0, 0, cs, 1.5f, 1.5f, c0, 1f);
                        voxelFx.Box(0, 0, 0, 1.5f, cs, 1.5f, c1, 1f);
                    }
                    voxelFx.frame = M.identity;
                    AddBeamColumn(p.pos, r * .24f * p.life + 3f, 70f, c2, a * .22f, -250);
                    GroundGlow(p.pos, hr * .88f, c2, a * .20f, .58f);
                    break;
                }

                case Shape.ClawCross:
                {
                    float yawDeg = Mathf.Atan2(p.dir.y, p.dir.x) * Mathf.Rad2Deg;
                    float sScale = (r / 29f) * (.70f + .32f * fade);
                    Color clawTint = ramp == 3 ? new Color(1f, .40f, .44f) : ramp == 1 ? new Color(1f, .90f, .50f) : Color.white;
                    // Twin crossed Blender 3D Crescent Blades slicing in X-pattern!
                    Submit(vfxProps[3], At(wp + P.up * 15f, Q.Euler(28f, yawDeg - 28f + ease * 54f, 24f), sScale), null, t < .16f ? .25f : 0f, clawTint);
                    Submit(vfxProps[3], At(wp + P.up * 15f, Q.Euler(-28f, yawDeg + 28f - ease * 54f, -24f), sScale), null, t < .16f ? .25f : 0f, clawTint);
                    if (t < .35f)
                    {
                        voxelFx.frame = M.TRS(wp + P.up * 15f, Q.Euler(45, time * 400, 45), P.one);
                        float coreS = 8f * (1f - t / .35f) + 2f;
                        voxelFx.Box(0, 0, 0, coreS, coreS, coreS, c0, 1f);
                        voxelFx.frame = M.identity;
                    }
                    GroundGlow(p.pos, r * .82f, c2, a * .20f, .58f);
                    break;
                }

                case Shape.SummonCircle:
                {
                    float cr = r * (.52f + .56f * ease);
                    int segs = 20;
                    for (int i = 0; i < segs; i++)
                    {
                        float ang = (i / (float)segs) * Mathf.PI * 2f + time * 2.2f;
                        P pt = wp + new P(Mathf.Cos(ang) * cr, 1.5f, Mathf.Sin(ang) * cr);
                        voxelFx.frame = M.TRS(pt, Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                        voxelFx.Box(0, 0, 0, 3.2f, (i % 5 == 0 ? 5.5f : 2.2f) * p.life + .8f, 3.2f, i % 5 == 0 ? c0 : c2, 1f);
                    }
                    voxelFx.frame = M.identity;
                    // 4 orbiting Blender 3D Rune Crystals rising around circle
                    Color cTint = SrgbColor(c2);
                    for (int k = 0; k < 4; k++)
                    {
                        float ang = k * Mathf.PI * .5f - time * 2.4f;
                        P cp = wp + new P(Mathf.Cos(ang) * cr * .88f, 4f + ease * 14f, Mathf.Sin(ang) * cr * .88f);
                        Submit(vfxProps[4], At(cp, Q.Euler(0, time * 140f + k * 90f, 0), .58f * fade + .18f), null, t < .2f ? .5f : 0f, cTint);
                    }
                    AddBeamColumn(p.pos, cr * .26f * p.life + 2.5f, 64f, c2, a * .22f, -250);
                    GroundGlow(p.pos, cr * .92f, c2, a * .22f, .58f);
                    break;
                }

                case Shape.StarLance:
                {
                    float lr = r * (.46f + .64f * ease);
                    // Blender 3D Celestial Sky-Lance plunging down from above!
                    float dropY = Mathf.Max(0f, (1f - t * 4.5f) * 65f);
                    float lScale = Mathf.Clamp(r / 36f, .80f, 1.35f) * (.55f + .60f * p.life);
                    Color lTint = ramp == 1 ? new Color(1f, .90f, .52f) : Color.white;
                    Submit(vfxProps[2], At(wp + P.up * dropY, Q.Euler(0, time * 260f + p.id * 30f, 0), new P(lScale, lScale * (1.22f - t * .3f), lScale)),
                        null, t < .15f ? .28f : 0f, lTint);
                    // Ground 3D radial voxel star burst
                    for (int i = 0; i < 8; i++)
                    {
                        float ang = i * Mathf.PI * .25f;
                        float d = lr * (.4f + .6f * ease);
                        P sp = wp + new P(Mathf.Cos(ang) * d, 2.2f, Mathf.Sin(ang) * d);
                        voxelFx.frame = M.TRS(sp, Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                        voxelFx.Box(0, 0, 0, (i % 2 == 0 ? 10f : 6f) * p.life + 2f, 3.2f * p.life + 1f, 3.2f * p.life + 1f, i % 2 == 0 ? c0 : c2, 1f);
                    }
                    voxelFx.frame = M.identity;
                    GroundGlow(p.pos, lr * .95f, c2, a * .26f, .58f);
                    break;
                }

                case Shape.FrostNova:
                {
                    float fr = r * (.38f + .76f * ease);
                    // 6 Blender 3D Glacial Crystal Spike Clusters erupting radially from the ground!
                    float riseS = t < .22f ? (t / .22f) : Mathf.Clamp01(p.life * 1.6f);
                    float fRot = p.id * .2f + t * .25f;
                    for (int i = 0; i < 6; i++)
                    {
                        float ang = fRot + i * Mathf.PI / 3f;
                        P sp = wp + new P(Mathf.Cos(ang) * fr * .76f, 0f, Mathf.Sin(ang) * fr * .76f);
                        float spikeS = Mathf.Clamp(r / 44f, .70f, 1.25f) * (.35f + .82f * riseS);
                        Submit(vfxProps[1], At(sp, Q.Euler(14f * Mathf.Sin(ang), -ang * Mathf.Rad2Deg + 90f, -14f * Mathf.Cos(ang)), spikeS),
                            null, t < .10f ? .18f : 0f);
                    }
                    // Outer sawtooth 3D glacial voxel rim
                    int segs = 18;
                    for (int i = 0; i < segs; i++)
                    {
                        float ang = (i / (float)segs) * Mathf.PI * 2f + fRot;
                        P pt = wp + new P(Mathf.Cos(ang) * fr, 2.4f, Mathf.Sin(ang) * fr);
                        voxelFx.frame = M.TRS(pt, Q.Euler(0, -ang * Mathf.Rad2Deg, 0), P.one);
                        float sz = 4.6f * p.life + 1.8f;
                        voxelFx.Box(0, 0, 0, sz, (i % 3 == 0 ? 7.5f : 3.2f) * p.life + 1.2f, sz, i % 3 == 0 ? c0 : c2, 1f);
                    }
                    voxelFx.frame = M.identity;
                    GroundGlow(p.pos, fr * .92f, c2, a * .22f, .58f);
                    break;
                }

                case Shape.GoldAura:
                {
                    float gr = r * (.52f + .56f * ease);
                    for (int i = 0; i < 16; i++)
                    {
                        float ang = (i / 16f) * Mathf.PI * 2f + time * 2.6f;
                        P pt = wp + new P(Mathf.Cos(ang) * gr, 2.5f + Mathf.Sin(time * 6f + i) * 1.5f, Mathf.Sin(ang) * gr);
                        voxelFx.frame = M.TRS(pt, Q.Euler(45f, -ang * Mathf.Rad2Deg, 45f), P.one);
                        float sz = (i % 4 == 0 ? 4.8f : 2.8f) * p.life + 1.2f;
                        voxelFx.Box(0, 0, 0, sz, sz, sz, i % 4 == 0 ? c0 : c2, 1f);
                    }
                    voxelFx.frame = M.identity;
                    for (int k = 0; k < 4; k++)
                    {
                        float ang = k * Mathf.PI * .5f + time * 2.8f;
                        P cp = wp + new P(Mathf.Cos(ang) * gr * .86f, 5f, Mathf.Sin(ang) * gr * .86f);
                        Submit(vfxProps[4], At(cp, Q.Euler(0, time * 160f, 0), .44f * fade + .16f), null, 0f, SrgbColor(0xffd966));
                    }
                    GroundGlow(p.pos, gr * .88f, c2, a * .22f, .58f);
                    break;
                }

                default: // Burst / Spark
                {
                    bool spark = p.kind == Shape.Spark;
                    float br = r * (.42f + .64f * ease);
                    if (!spark)
                    {
                        int segs = 12;
                        for (int i = 0; i < segs; i++)
                        {
                            float ang = (i / (float)segs) * Mathf.PI * 2f + p.id;
                            P pt = wp + new P(Mathf.Cos(ang) * br, 2.2f + (1f - ease) * 6f, Mathf.Sin(ang) * br);
                            voxelFx.frame = M.TRS(pt, Q.Euler(45, time * 240 + i * 30, 45), P.one);
                            float sz = 4.2f * p.life + 1.4f;
                            voxelFx.Box(0, 0, 0, sz, sz, sz, i % 2 == 0 ? c1 : c2, 1f);
                        }
                        voxelFx.frame = M.identity;
                        GroundGlow(p.pos, br * .84f, c2, a * .20f, .58f);
                    }
                    else
                    {
                        voxelFx.frame = M.TRS(wp + P.up * 14f, Q.Euler(45, time * 360 + p.id, 45), P.one);
                        float sz = 4.5f * p.life + 1.5f;
                        voxelFx.Box(0, 0, 0, sz, sz, sz, c0, 1f);
                        voxelFx.frame = M.identity;
                    }
                    break;
                }
            }
        }

        // ---- Ground-plane 3D primitives ----
        void Shadow(P ground, float radius)
        {
            var x = P.right * radius * 1.15f; var z = P.forward * radius * .88f;
            fx.Quad(ground - x - z, ground - x + z, ground + x + z, ground + x - z, VoxelCraft.Swatch(0x060c20, .78f), MinusOne, UpLeft, V.one, DownRight);
            var soft = ground + P.right * radius * .22f + P.forward * radius * .32f;
            fx.Quad(soft - x - z, soft - x + z, soft + x + z, soft + x - z, VoxelCraft.Swatch(0x0d1028, .34f), MinusOne, UpLeft, V.one, DownRight);
        }
        void GroundGlow(V center, float radius, int color, float alpha, float h)
        {
            if (alpha <= .005f) return;
            var p = GroundPt(center, h);
            var x = P.right * radius; var z = P.forward * (radius / tiltSine);
            glowFx.Quad(p - x - z, p - x + z, p + x + z, p + x - z, VoxelCraft.Swatch(color, alpha), MinusOne, UpLeft, V.one, DownRight);
        }
        void GroundQuad(V a, V b, V c, V d, int color, float alpha, float h, bool additive)
        {
            var target = additive ? glowFx : fx;
            target.Quad(GroundPt(a, h), GroundPt(b, h), GroundPt(c, h), GroundPt(d, h),
                VoxelCraft.Swatch(color, alpha), V.zero, V.zero, V.zero, V.zero);
        }
        void GroundArc(V p, float r, int color, float alpha, float from, float length, float width, float h, bool additive)
        {
            if (alpha <= .005f) return;
            int n = Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r * length) * .32f), 12, 64);
            var v = Angle(from);
            for (int j = 1; j <= n; j++)
            {
                var u = Angle(from + j * length / n);
                GroundQuad(p + v * r, p + u * r, p + u * (r - width), p + v * (r - width), color, alpha, h, additive);
                v = u;
            }
        }

        // ---- Screen-aligned overhead primitives ----
        void Glow(V center, float rx, float ry, int color, float alpha, float z = -280)
        {
            var x = P.right * rx; var y = rotation * P.up * ry; var p = ScreenPoint(center, z);
            fx.Quad(p - x - y, p - x + y, p + x + y, p + x - y, VoxelCraft.Swatch(color, alpha), MinusOne, UpLeft, V.one, DownRight);
        }
        void AddGlow(V center, float rx, float ry, int color, float alpha, float z = -280)
        {
            if (alpha <= .005f) return;
            var x = P.right * rx; var y = rotation * P.up * ry; var p = ScreenPoint(center, z);
            glowFx.Quad(p - x - y, p - x + y, p + x + y, p + x - y, VoxelCraft.Swatch(color, alpha), MinusOne, UpLeft, V.one, DownRight);
        }
        void Solid(V a, V b, V c, V d, int color, float alpha, float z = -280)
        {
            fx.Quad(ScreenPoint(a, z), ScreenPoint(b, z), ScreenPoint(c, z), ScreenPoint(d, z), VoxelCraft.Swatch(color, alpha), V.zero, V.zero, V.zero, V.zero);
        }
        void AddSolid(V a, V b, V c, V d, int color, float alpha, float z = -280)
        {
            glowFx.Quad(ScreenPoint(a, z), ScreenPoint(b, z), ScreenPoint(c, z), ScreenPoint(d, z), VoxelCraft.Swatch(color, alpha), V.zero, V.zero, V.zero, V.zero);
        }
        void AddBeamColumn(V foot, float halfWidth, float height, int color, float alpha, float z = -255)
        {
            if (alpha <= .005f) return;
            var a = new V(foot.x - halfWidth, foot.y + 6);
            var b = new V(foot.x - halfWidth, foot.y - height);
            var c = new V(foot.x + halfWidth, foot.y - height);
            var d = new V(foot.x + halfWidth, foot.y + 6);
            AddSolid(a, b, c, d, color, alpha, z);
        }
        void Dot(V center, float r, int color, float alpha, float angle, float z = -280)
        {
            var x = Angle(angle) * r; var y = new V(-x.y, x.x);
            Solid(center - x - y, center - x + y, center + x + y, center + x - y, color, alpha, z);
        }
        void AddDot(V center, float r, int color, float alpha, float angle, float z = -260)
        {
            if (alpha <= .005f) return;
            var x = Angle(angle) * r; var y = new V(-x.y, x.x);
            AddSolid(center - x - y, center - x + y, center + x + y, center + x - y, color, alpha, z);
        }
        void Line(V a, V b, float width, int color, float alpha, float z = -280)
        {
            if ((b - a).sqrMagnitude < .01f) return;
            var d = (b - a).normalized; var n = new V(-d.y, d.x) * (.5f * width);
            Solid(a - n, a + n, b + n, b - n, color, alpha, z);
        }
        void AddLine(V a, V b, float width, int color, float alpha, float z = -260)
        {
            if (alpha <= .005f || (b - a).sqrMagnitude < .01f) return;
            var d = (b - a).normalized; var n = new V(-d.y, d.x) * (.5f * width);
            AddSolid(a - n, a + n, b + n, b - n, color, alpha, z);
        }
        void Arc(V p, float r, int color, float alpha, float from, float length, float width, float aspect = 1, float z = -280)
        {
            int n = Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r * length) * .34f), 10, 64);
            var v = Angle(from); v.y *= aspect;
            for (int j = 1; j <= n; j++)
            {
                var u = Angle(from + j * length / n); u.y *= aspect;
                Solid(p + v * r, p + u * r, p + u * (r - width), p + v * (r - width), color, alpha, z);
                v = u;
            }
        }
        public void Paint(WorldFrame frame) { }
        public void Dispose()
        {
            Shader.SetGlobalInt(vfxLightCountId, 0);
            if (arena != null) Object.Destroy(arena);
            foreach (var o in owned) if (o != null) Object.Destroy(o);
            owned.Clear();
        }
    }
}

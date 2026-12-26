using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using V=UnityEngine.Vector2;
using P=UnityEngine.Vector3;
using Q=UnityEngine.Quaternion;
using M=UnityEngine.Matrix4x4;
using Object=UnityEngine.Object;

namespace Astral
{
    // Stage and figures are true 3-D meshes. Ground-plane VFX participate in real 3-D depth
    // testing so AoE circles naturally pass beneath voxel characters while impact accents stay crisp.
    public sealed class StageView : IDisposable
    {
        readonly Camera camera;
        readonly Light key;
        readonly Material stone,floorStone,sky,mist,glowMat;
        readonly Mesh landscape,halo,background,skyQuad;
        readonly Mesh[,] models=new Mesh[12,4];
        readonly Mesh[] gates=new Mesh[4];
        readonly List<Object> owned=new List<Object>();
        readonly Mesh particles,glowMesh;
        readonly VoxelCraft fx=new VoxelCraft();
        readonly VoxelCraft glowFx=new VoxelCraft();
        readonly MaterialPropertyBlock props=new MaterialPropertyBlock();
        readonly int flashProperty=Shader.PropertyToID("_Flash");
        readonly int floorDimProperty=Shader.PropertyToID("_FloorDim");
        readonly int bounceProperty=Shader.PropertyToID("_BounceTint");
        readonly int keyProperty=Shader.PropertyToID("_KeyTint");
        readonly int rimProperty=Shader.PropertyToID("_RimTint");
        readonly int focusProperty=Shader.PropertyToID("_FocusPos");
        Mesh arena;
        int arenaChapter=-1;
        float tiltSine,tiltCosine,time,congestion=1f;
        Q rotation;
        P cameraForward,camTarget;
        V camOrigin,worldOrigin;
        const int Gold=0xffdf95,Cyan=0x69eafa,Red=0xff4b50,Emerald=0x5cffbe;
        static readonly V MinusOne=new V(-1,-1),UpLeft=new V(-1,1),DownRight=new V(1,-1);
        static readonly int[] Sides={-1,1};

        T Track<T>(T o) where T:Object { owned.Add(o);return o; }
        Material MaterialFor(string resource)
        {
            var shader=Resources.Load<Shader>(resource);
            if(shader==null)throw new InvalidOperationException("Missing shader resource: "+resource);
            return Track(new Material(shader){name=resource});
        }

        public StageView(Camera camera)
        {
            this.camera=camera;
            camera.orthographic=true;
            camera.orthographicSize=180;
            // Tightened clip range maximizes depth-buffer precision on WebGL 16-bit/24-bit depth targets.
            camera.nearClipPlane=80f;camera.farClipPlane=2200f;
            camera.clearFlags=CameraClearFlags.SolidColor;
            camera.backgroundColor=new Color(.035f,.050f,.110f);
            camera.allowMSAA=true;
            camera.useOcclusionCulling=false;
            var lamp=Track(new GameObject("Dawn · main light"));
            key=lamp.AddComponent<Light>();key.type=LightType.Directional;
            key.color=new Color(1,.93f,.85f);key.intensity=1.2f;
            key.shadows=LightShadows.None;
            key.transform.rotation=Q.LookRotation(new P(.52f,-.84f,.46f));
            stone=MaterialFor("AstralStone");
            floorStone=MaterialFor("AstralStone");
            floorStone.SetFloat(floorDimProperty,1f);
            sky=MaterialFor("AstralSky");
            mist=MaterialFor("AstralMist");glowMat=MaterialFor("AstralGlow");
            var quad=new VoxelCraft();
            quad.Quad(new P(-321,-181,0),new P(-321,181,0),new P(321,181,0),new P(321,-181,0),
                Color.white,V.zero,V.up,V.one,V.right);
            skyQuad=Track(quad.Finish("Twilight sky"));
            particles=Track(new Mesh{name="Pooled ground and alpha VFX",indexFormat=IndexFormat.UInt32});particles.MarkDynamic();
            glowMesh=Track(new Mesh{name="Pooled additive skill VFX",indexFormat=IndexFormat.UInt32});glowMesh.MarkDynamic();
            landscape=Track(VoxelLandscape.Lobby());halo=Track(VoxelLandscape.Halo());
            background=Track(VoxelLandscape.Distance());
            for(int i=0;i<=11;i++)
            {
                int parts=i<3||i==5||i==6||i==7 ? 4 : (i==3||i==4) ? 3 : 1;
                for(int j=0;j<parts;j++) models[i,j]=Track(VoxelFigures.Make((Shape)i,j));
            }
            for(int i=0;i<4;i++)gates[i]=Track(VoxelLandscape.Gate(i));
        }

        void Submit(Mesh m,M transform,Material material=null,float hit=0)
        {
            if(m==null || m.vertexCount==0) return;
            var rp=new RenderParams(material??stone)
            {
                camera=camera,
                shadowCastingMode=ShadowCastingMode.Off,
                receiveShadows=false,
                lightProbeUsage=LightProbeUsage.Off
            };
            if(hit>0){props.SetFloat(flashProperty,hit);rp.matProps=props;}
            Graphics.RenderMesh(rp,m,0,transform);
        }

        // Exact orthographic projection keeping screen-space combat, HUD bars and pickups pixel-locked
        // even as the camera smoothly scrolls across the full 1600x960 3D sanctuary.
        P Ground(float x,float y,float h=0)=>new P(x-worldOrigin.x,h,(worldOrigin.y-y-h*tiltCosine)/tiltSine);
        P GroundPt(V p,float h)=>Ground(p.x,p.y,h);
        P ScreenPoint(V p,float depth=-280)=>camTarget+rotation*new P((p.x-camOrigin.x)-320f,180f-(p.y-camOrigin.y),depth);
        static M At(P p,Q rot,float s=1)=>M.TRS(p,rot,P.one*s);
        static V Angle(float radians)=>new V(Mathf.Cos(radians),Mathf.Sin(radians));
        static int Hex(Color c)=>(Mathf.RoundToInt(Mathf.Clamp01(c.r)*255)<<16)|(Mathf.RoundToInt(Mathf.Clamp01(c.g)*255)<<8)|Mathf.RoundToInt(Mathf.Clamp01(c.b)*255);

        void ApplyAtmosphere(WorldFrame frame)
        {
            int ch=frame.lobby ? 0 : Mathf.Max(0,frame.stage-1)/3 % 3;
            Color bounce = ch==1 ? new Color(.22f,.16f,.30f,1) : ch==2 ? new Color(.11f,.26f,.28f,1) : new Color(.15f,.23f,.36f,1);
            Color keyTint= ch==1 ? new Color(.88f,.74f,.66f,1) : ch==2 ? new Color(.74f,.86f,.80f,1) : new Color(.82f,.77f,.68f,1);
            Color rimTint= ch==1 ? new Color(.52f,.36f,.72f,1) : ch==2 ? new Color(.26f,.62f,.58f,1) : new Color(.28f,.48f,.68f,1);
            Vector4 focus = frame.lobby ? Vector4.zero : new Vector4(frame.playerPos.x-worldOrigin.x,0,(worldOrigin.y-frame.playerPos.y)/tiltSine,1f);
            stone.SetColor(bounceProperty,bounce); stone.SetColor(keyProperty,keyTint); stone.SetColor(rimProperty,rimTint); stone.SetVector(focusProperty,focus);
            floorStone.SetColor(bounceProperty,bounce); floorStone.SetColor(keyProperty,keyTint); floorStone.SetColor(rimProperty,rimTint); floorStone.SetVector(focusProperty,focus);
        }

        public void Draw(WorldFrame frame)
        {
            time=frame.time;
            float pitch=frame.lobby?22:38;
            rotation=Q.Euler(pitch,0,0);
            cameraForward=rotation*P.forward;
            tiltSine=Mathf.Sin(pitch*Mathf.Deg2Rad);tiltCosine=Mathf.Cos(pitch*Mathf.Deg2Rad);

            if(frame.lobby)
            {
                worldOrigin=new V(320f,180f);
                camOrigin=V.zero;
                camTarget=P.zero;
            }
            else
            {
                worldOrigin=Battle.Center;
                camOrigin=frame.camera;
                if(frame.shake>0)
                {
                    float amp=frame.shake*3.6f;
                    camOrigin.x=Mathf.Clamp(camOrigin.x+Mathf.Sin(time*67f)*amp,0,WorldFrame.WorldWidth-WorldFrame.ViewWidth);
                    camOrigin.y=Mathf.Clamp(camOrigin.y+Mathf.Cos(time*83f)*amp,0,WorldFrame.WorldHeight-WorldFrame.ViewHeight);
                }
                camTarget=Ground(camOrigin.x+320f,camOrigin.y+180f,0);
            }

            camera.transform.SetPositionAndRotation(camTarget-cameraForward*1000,rotation);
            camera.aspect=640f/360f;
            ApplyAtmosphere(frame);
            fx.Clear();
            glowFx.Clear();
            sky.SetFloat("_TimeOfDay",time);
            Submit(skyQuad,At(camTarget+cameraForward*760,rotation),sky);

            // Count active visible skill VFX so overlapping bursts stay crisp and never wash out to white.
            int activeVfx=0;
            if(!frame.lobby)
            {
                for(int i=0;i<frame.actors.Count;i++)
                {
                    var a=frame.actors[i];
                    if((int)a.kind>=(int)Shape.Burst && a.kind!=Shape.Warning && a.kind!=Shape.Spark && Visible(a.pos,140)) activeVfx++;
                }
            }
            congestion=activeVfx<=3 ? 1f : Mathf.Clamp(1f/Mathf.Sqrt(activeVfx/3f),.36f,1f);

            if(frame.lobby) DrawLobby();
            else DrawArena(frame);

            foreach(var p in frame.actors)
            {
                if((int)p.kind<8) DrawActor(p,frame.lobby);
                else if((int)p.kind<12) DrawMissile(p);
                else DrawEffect(p);
            }
            if(!frame.lobby) DrawHeroBuffs(frame);

            fx.Upload(particles);
            if(particles.vertexCount>0) Submit(particles,M.identity,mist);
            glowFx.Upload(glowMesh);
            if(glowMesh.vertexCount>0) Submit(glowMesh,M.identity,glowMat);
        }

        void DrawLobby()
        {
            Submit(background,At(cameraForward*468,rotation));
            Submit(halo,At(ScreenPoint(new V(445,150),170),rotation*Q.Euler(0,0,time*2.2f)));
            Submit(landscape,At(Ground(445,236,14)-P.up*14,Q.identity));
            Glow(new V(445,150),107,101,0x4ad4ef,.17f,136);
            Glow(new V(445,150),84,83,0x8d75f6,.12f,135);
            Glow(new V(545,172),52,45,0x17bbff,.26f);
            Glow(new V(344,182),50,39,0x9552f8,.26f);
            for(int i=0;i<50;i++)
            {
                float t=time*(5+i%5)+i*52f;
                float y=245-Mathf.Repeat(t,232);
                float x=445+Mathf.Sin(i*38.4f)*151+Mathf.Sin(time+i)*3;
                var p=new V(x,y);
                float a=.55f+.38f*Mathf.Sin(time*1.8f+i*24);
                int color=i%3==0?Cyan:Gold;
                float s=.5f+(i%4)*.22f;
                Dot(p,s,color,a,.7854f);
                if(i%5==0)
                {
                    Glow(p,5,5,color,.14f*a);
                    Line(p-V.up*s*3,p+V.up*s*3,.6f,color,a);
                    Line(p-V.right*s*2,p+V.right*s*2,.6f,color,a);
                }
            }
            for(int i=0;i<4;i++)
            {
                float theta=time*.26f+i*Mathf.PI*.5f;
                var p=new V(445,150)+Angle(theta)*112;
                Glow(p,9,9,Gold,.30f);
                Dot(p,2.1f,Gold,.9f,.7854f);Dot(p,1.1f,0xfffced,1,.7854f);
            }
        }

        bool Visible(V worldPos,float margin=110f)
        {
            float sx=worldPos.x-camOrigin.x, sy=worldPos.y-camOrigin.y;
            return sx>=-margin && sx<=640f+margin && sy>=-margin && sy<=360f+margin;
        }

        void DrawArena(WorldFrame f)
        {
            int chapter=Mathf.Max(0,f.stage-1)/3;
            if(arenaChapter!=chapter)
            {
                if(arena!=null) Object.Destroy(arena);
                arena=VoxelLandscape.Arena(chapter);arenaChapter=chapter;
            }
            var center=Battle.Center;
            Submit(arena,M.identity,floorStone);
            int gate=Mathf.Clamp(f.gate,0,3);
            Submit(gates[gate],At(P.zero,Q.Euler(0,gate==0?0:time*18,0)));
            if(gate>0 && Visible(center,100))
            {
                int color=gate==1?0x4dffb7:gate==2?Gold:Red;
                GroundGlow(center,36,color,.26f+.07f*Mathf.Sin(time*4.5f),.58f);
                for(int i=0;i<14;i++)
                {
                    float k=Mathf.Repeat(i*.397f+time*.65f,1);
                    var pt=center+new V(Mathf.Sin(i*5.82f+time)*15,4-k*36);
                    AddDot(pt,.75f+.7f*(1-k),color,(1-k)*.82f,.785f);
                }
            }
            int runeCol=chapter%3==0?Cyan:chapter%3==1?0xb597ff:Gold;
            foreach(int sx in Sides)foreach(int sz in Sides)
            {
                var plaza=new V(center.x+420*sx,center.y+220*sz);
                if(Visible(plaza,120)) GroundGlow(plaza,30,runeCol,.16f+.04f*Mathf.Sin(time*3+sx+sz),.54f);
            }
        }

        void DrawHeroBuffs(WorldFrame f)
        {
            var p=f.playerPos;
            if(f.shieldRatio>0)
            {
                float pulse=.26f+.10f*Mathf.Sin(time*5.5f);
                GroundArc(p,18.5f,Cyan,pulse+.14f*f.shieldRatio,time*1.4f,Mathf.PI*2,1.6f,.68f,true);
            }
            if(f.healActive)
            {
                for(int i=0;i<4;i++)
                {
                    float k=Mathf.Repeat(time*1.2f+i*.25f,1);
                    var pt=p+new V(Mathf.Cos(time*4+i*1.6f)*14,8-k*24);
                    AddDot(pt,1.3f,Emerald,(1-k)*.78f,0);
                }
            }
            if(f.goldActive)
            {
                GroundArc(p,22f,Gold,.34f+.10f*Mathf.Sin(time*6.5f),-time*1.8f,Mathf.PI*2,1.6f,.66f,true);
            }
        }

        void DrawActor(Figure p,bool lobby)
        {
            if(!lobby && !Visible(p.pos,95)) return;
            int kind=(int)p.kind;
            bool hero=kind<3;
            float scale=p.size;
            float height=hero?32:kind==3?20:kind==4?26:kind==5?30:kind==6?56:14;
            float foot=p.pos.y+height*scale*tiltCosine*.48f;
            // In lobby, hero stands cleanly atop pedestal rune rings (top y=14.50) with shadow tucked underneath.
            float floor=lobby?14.66f:0.54f;
            var basePos=Ground(p.pos.x,foot,floor);
            bool moving=!lobby && p.dir.sqrMagnitude>.02f;
            float phase=time*(lobby?2.1f:kind==6?4.2f:9.5f)+p.id*.72f;
            float rise=Mathf.Sin(phase);
            float yaw=lobby?16+3.4f*Mathf.Sin(time*.87f):-28*p.dir.x;
            var rot=Q.Euler(0,yaw,lobby?0:rise*(hero?1.1f:2.8f));
            float lift=(kind==7?5:kind==4?3:kind==6?4:0)+(hero?0:.9f+.95f*rise);
            float shadowR=(hero?13.5f:kind==6?31:kind==5?18:kind==7?7:11)*scale;
            Shadow(Ground(p.pos.x,foot,lobby?14.56f:0.46f),shadowR);
            float bounce=hero?(lobby?.48f:.42f)*scale*Mathf.Abs(rise):lift;
            P at=basePos+P.up*bounce;

            if(hero)
            {
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                float stride=moving?Mathf.Sin(phase)*3.2f*scale:0;
                float stepL=moving?Mathf.Max(0,Mathf.Cos(phase))*1.8f*scale:0;
                float stepR=moving?Mathf.Max(0,-Mathf.Cos(phase))*1.8f*scale:0;
                Submit(models[kind,1],At(basePos+rot*(new P(0,stepL,stride)),rot,scale),null,p.flash);
                Submit(models[kind,2],At(basePos+rot*(new P(0,stepR,-stride)),rot,scale),null,p.flash);
                P hand=at+P.up*(scale*Mathf.Sin(phase+.85f)*.55f);
                Submit(models[kind,3],At(hand,rot,scale),null,p.flash);
                if(!lobby)
                {
                    // Calm, always-readable ground footing ring under player (never buried in swarms)
                    var mark=new V(p.pos.x,foot+1f);
                    GroundArc(mark,14.5f,0x091326,.55f,0,2*Mathf.PI,2.4f,.52f,false);
                    GroundArc(mark,14.2f,0x58ffe8,.85f,0,2*Mathf.PI,1.35f,.56f,false);
                    Dot(new V(p.pos.x,p.pos.y-21),1.8f,Gold,.95f,.7854f);
                }
            }
            else if(kind==(int)Shape.Grunt)
            {
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                float flap=Mathf.Sin(phase*1.7f)*28f;
                Submit(models[kind,1],At(at,rot*Q.Euler(0,0,flap),scale),null,p.flash);
                Submit(models[kind,2],At(at,rot*Q.Euler(0,0,-flap),scale),null,p.flash);
            }
            else if(kind==(int)Shape.Archer)
            {
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                Submit(models[kind,1],At(at+P.up*(Mathf.Sin(phase*1.3f)*1.4f),rot*Q.Euler(0,time*55f,0),scale),null,p.flash);
                Submit(models[kind,2],At(at+P.up*(Mathf.Cos(phase)*1.1f),rot,scale),null,p.flash);
            }
            else if(kind==(int)Shape.Brute)
            {
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                float stomp=moving?Mathf.Sin(phase*.85f)*2.8f*scale:0;
                Submit(models[kind,1],At(basePos+rot*new P(0,Mathf.Max(0,stomp),stomp),rot,scale),null,p.flash);
                Submit(models[kind,2],At(basePos+rot*new P(0,Mathf.Max(0,-stomp),-stomp),rot,scale),null,p.flash);
                Submit(models[kind,3],At(at+P.up*(Mathf.Sin(phase*.85f)*1.6f),rot*Q.Euler(0,0,Mathf.Sin(phase*.85f)*6f),scale),null,p.flash);
            }
            else if(kind==(int)Shape.Boss)
            {
                bool enraged=p.hp<=.5f;
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                var haloCenter=at+rot*new P(0,36*scale,10*scale);
                var haloRot=rot*Q.Euler(0,0,time*(enraged?78f:36f));
                Submit(models[kind,1],M.TRS(haloCenter,haloRot,P.one*scale)*M.Translate(new P(0,-36,-10)),null,p.flash);
                Submit(models[kind,2],At(at+P.up*(Mathf.Sin(phase*1.2f)*2.4f),rot,scale),null,p.flash);
                if(enraged) Submit(models[kind,3],At(at+P.up*(Mathf.Sin(phase*3f)*1.5f),rot,scale),null,p.flash);
                GroundArc(new V(p.pos.x,foot+1f),28f,enraged?Red:0xa05cff,.52f,0,Mathf.PI*2,2f,.55f,false);
                GroundGlow(new V(p.pos.x,foot),30f,enraged?0xff4d42:0x9658ff,enraged?.22f:.15f,.52f);
            }
            else if(kind==(int)Shape.Pet)
            {
                bool lantern=p.tint.r>.9f;
                if(lantern)
                {
                    Submit(models[kind,3],At(at,Q.Euler(0,time*48f,0),scale),null,p.flash);
                    GroundGlow(new V(p.pos.x,foot),14,0xff9e44,.16f,.52f);
                }
                else
                {
                    Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                    float flap=Mathf.Sin(phase*2f)*26f;
                    Submit(models[kind,1],At(at,rot*Q.Euler(0,0,flap),scale),null,p.flash);
                    Submit(models[kind,2],At(at,rot*Q.Euler(0,0,-flap),scale),null,p.flash);
                    GroundGlow(new V(p.pos.x,foot),12,Hex(p.tint),.14f,.52f);
                }
            }
        }

        void DrawMissile(Figure p)
        {
            if(!Visible(p.pos,60)) return;
            bool coin=p.kind==Shape.Coin;
            bool hostile=p.kind==Shape.Hazard;
            float r=Mathf.Atan2(-p.dir.y,p.dir.x)*Mathf.Rad2Deg;
            Q rot=coin ? Q.Euler(-14,Mathf.Sin(time*3+p.id)*56,0) : rotation*Q.Euler(0,0,r);
            P position=Ground(p.pos.x,p.pos.y,coin?4.5f:14.5f);
            if(coin) position+=P.up*Mathf.Sin(time*4+p.id)*.55f;
            float meshScale=coin ? p.size*.84f : p.size;
            Submit(models[(int)p.kind,0],At(position,rot,meshScale));
            int color=coin?0xffc347:p.kind==Shape.Arrow?Cyan:hostile?Red:0x78f5a2;
            if(coin)
            {
                // Subtle warm glint so 30 dropped coins never compete with combat projectiles.
                AddGlow(p.pos,4.6f,4.6f,color,.13f,-220);
                return;
            }
            if(hostile)
            {
                // High-priority L4 enemy projectile ring (unmistakable dark-crimson silhouette + ember halo)
                Arc(p.pos,7.2f,0x1a060e,.88f,0,Mathf.PI*2,2.1f,1,-320);
                Arc(p.pos,6.2f,Red,.96f,0,Mathf.PI*2,1.4f,1,-325);
                AddGlow(p.pos,9.5f,9.5f,Red,.24f,-315);
                var d=p.dir.normalized;
                Line(p.pos-d*4,p.pos-d*11,2.2f,Red,.62f,-318);
                return;
            }
            AddGlow(p.pos,8.5f,8.5f,color,.18f*congestion,-240);
            var dir=p.dir.normalized;
            for(int n=0;n<2;n++) AddLine(p.pos-dir*(4+n*5),p.pos-dir*(9+n*5),2.4f-n*.75f,color,(.45f-n*.14f)*congestion,-240);
        }

        // Layered 3D Ground-Projected + Restrained Overhead VFX:
        // Ground rings/sigils render on the 3D floor (under voxel characters) so combat stays readable!
        void DrawEffect(Figure p)
        {
            if(!Visible(p.pos,180) && p.kind!=Shape.Beam) return;
            float t=1-p.life;
            float ease=1-(1-t)*(1-t);
            float r=Mathf.Max(6,p.size);
            int color=Hex(p.tint);
            float baseA=Mathf.Clamp01(p.life*1.9f);
            float a=baseA*congestion;
            switch(p.kind)
            {
                case Shape.Warning:
                    // L4 Hostile Warning: crisp ground zone + bold red outline always legible
                    GroundGlow(p.pos,r*.96f,Red,.18f+.14f*t,.56f);
                    GroundArc(p.pos,r,0x22070d,.72f,0,Mathf.PI*2,3f,.60f,false);
                    GroundArc(p.pos,r,Red,.95f,0,Mathf.PI*2,1.8f,.62f,false);
                    GroundArc(p.pos,r*.88f,Gold,.86f,-Mathf.PI*.5f,Mathf.PI*2*t,1.5f,.64f,false);
                    break;

                case Shape.Slash:
                    float mid=Mathf.Atan2(p.dir.y,p.dir.x);
                    AddArc(p.pos,r*(.66f+.34f*ease),color,a*.78f,mid-1.08f,2.16f,5.5f*p.life+1.6f,1,-270);
                    AddArc(p.pos,r*(.74f+.34f*ease),0xfffbe0,a*.72f,mid-.98f,1.96f,2.2f*p.life+.8f,1,-272);
                    break;

                case Shape.Beam:
                    if(p.id<0)
                    {
                        float fade=.32f+.50f*t;
                        Line(p.pos,p.pos+p.dir,4.2f,Red,fade*.34f,-320);
                        Line(p.pos,p.pos+p.dir,1.3f,Red,fade,-322);
                    }
                    else
                    {
                        float w=Mathf.Clamp(r*.88f,3.2f,7.5f);
                        AddLine(p.pos,p.pos+p.dir,w*1.75f,color,a*.26f,-260);
                        AddLine(p.pos,p.pos+p.dir,w*.85f,color,a*.74f,-262);
                        AddLine(p.pos,p.pos+p.dir,Mathf.Max(1.3f,w*.32f),0xffffff,a*.80f,-264);
                    }
                    break;

                case Shape.Shockwave:
                    float sr=r*(.36f+.80f*ease);
                    // True 3D floor-projected shockwave rings — actors stand cleanly ON TOP!
                    GroundArc(p.pos,sr,color,a*.78f,0,Mathf.PI*2,3.4f*p.life+1.4f,.64f,false);
                    GroundArc(p.pos,sr*.94f,0xfff8e6,a*.52f,0,Mathf.PI*2,1.2f,.68f,true);
                    GroundArc(p.pos,sr*.62f,color,a*.48f,0,Mathf.PI*2,1.8f*p.life+.9f,.66f,true);
                    GroundGlow(p.pos,sr*.88f,color,a*.16f,.58f);
                    for(int i=0;i<8;i++)
                    {
                        float ang=i*(Mathf.PI*2/8f)+p.id*.3f+t*.5f;
                        var dir=Angle(ang);
                        GroundLine(p.pos+dir*(sr*.64f),p.pos+dir*(sr*1.10f),1.7f*p.life+.7f,i%2==0?0xfff6cf:color,a*.66f,.70f,true);
                    }
                    break;

                case Shape.ShieldDome:
                    float dr=r*(.62f+.42f*Mathf.Min(1,t*2f));
                    GroundArc(p.pos,dr,color,a*.72f,0,Mathf.PI*2,2.6f*p.life+1.2f,.66f,false);
                    GroundArc(p.pos,dr*.94f,0xffffff,a*.45f,0,Mathf.PI*2,1.1f,.70f,true);
                    GroundGlow(p.pos,dr*.82f,color,a*.13f,.58f);
                    float hRot=time*2.0f+p.id;
                    for(int i=0;i<6;i++)
                    {
                        float a1=hRot+i*Mathf.PI/3f, a2=hRot+(i+1)*Mathf.PI/3f;
                        GroundLine(p.pos+Angle(a1)*(dr*.88f),p.pos+Angle(a2)*(dr*.88f),1.6f,color,a*.62f,.72f,true);
                    }
                    break;

                case Shape.HealPillar:
                    float hr=r*(.55f+.50f*ease);
                    float colW=r*(.32f-.14f*t);
                    GroundArc(p.pos,hr,color,a*.78f,0,Mathf.PI*2,2.8f*p.life+1.1f,.66f,false);
                    GroundArc(p.pos,hr*.70f,0xffffff,a*.48f,0,Mathf.PI*2,1.2f,.70f,true);
                    GroundGlow(p.pos,hr*.86f,color,a*.18f,.58f);
                    // Slender translucent vertical light veil (keeps hero visible!)
                    AddBeamColumn(p.pos,colW*1.15f,68f,color,a*.18f,-250);
                    AddBeamColumn(p.pos,colW*.45f,72f,0xd8ffeb,a*.34f,-252);
                    for(int i=0;i<6;i++)
                    {
                        float k=Mathf.Repeat(t*1.5f+i*.19f,1);
                        var pt=p.pos+new V(Mathf.Sin(i*2.4f+time*4f)*(colW+11),8-k*52);
                        AddLine(pt-new V(3f,0),pt+new V(3f,0),1.3f,0xffffff,a*(1-k*.5f)*.85f,-265);
                        AddLine(pt-new V(0,3f),pt+new V(0,3f),1.3f,0xffffff,a*(1-k*.5f)*.85f,-265);
                    }
                    break;

                case Shape.ClawCross:
                    float span=r*(.44f+.58f*Mathf.Min(1,t*2.1f));
                    float ang0=Mathf.Atan2(p.dir.y,p.dir.x);
                    GroundGlow(p.pos,span*.74f,color,a*.15f,.58f);
                    for(int k=-1;k<=1;k++)
                    {
                        float aa=ang0+k*.62f;
                        var vdir=Angle(aa)*span;
                        AddLine(p.pos-vdir,p.pos+vdir,3.1f*p.life+1.1f,color,a*.58f,-268);
                        AddLine(p.pos-vdir*.84f,p.pos+vdir*.84f,1.2f*p.life+.5f,0xffffff,a*.62f,-270);
                    }
                    break;

                case Shape.SummonCircle:
                    float cr=r*(.48f+.62f*ease);
                    GroundGlow(p.pos,cr*.88f,color,a*.18f,.58f);
                    GroundArc(p.pos,cr,color,a*.76f,0,Mathf.PI*2,2.8f*p.life+1.1f,.66f,false);
                    GroundArc(p.pos,cr*.74f,0xffffff,a*.48f,0,Mathf.PI*2,1.2f,.70f,true);
                    for(int sq=0;sq<2;sq++)
                    {
                        float rot0=time*2.6f+sq*Mathf.PI*.25f;
                        for(int i=0;i<4;i++)
                        {
                            var u1=Angle(rot0+i*Mathf.PI*.5f);
                            var u2=Angle(rot0+(i+1)*Mathf.PI*.5f);
                            GroundLine(p.pos+u1*cr*.88f,p.pos+u2*cr*.88f,1.5f,color,a*.66f,.72f,true);
                        }
                    }
                    AddBeamColumn(p.pos,cr*.28f*p.life+2.5f,58f,color,a*.18f,-250);
                    break;

                case Shape.StarLance:
                    float lr=r*(.44f+.66f*ease);
                    // Crisp, slender celestial lance (keeps battlefield & HUD unobstructed)
                    AddBeamColumn(p.pos,3.8f*p.life+1.4f,72f,color,a*.24f,-258);
                    AddBeamColumn(p.pos,1.4f*p.life+.7f,76f,0xffffff,a*.52f,-260);
                    GroundGlow(p.pos,lr*.88f,color,a*.18f,.58f);
                    GroundArc(p.pos,lr,color,a*.74f,0,Mathf.PI*2,2.4f*p.life+1f,.66f,false);
                    for(int i=0;i<4;i++)
                    {
                        float aa=i*Mathf.PI*.25f;
                        float len=i%2==0?lr*1.02f:lr*.66f;
                        var vdir=Angle(aa)*len;
                        GroundLine(p.pos-vdir,p.pos+vdir,2.2f*p.life+.9f,color,a*.62f,.72f,true);
                    }
                    break;

                case Shape.FrostNova:
                    float fr=r*(.36f+.80f*ease);
                    GroundGlow(p.pos,fr*.86f,color,a*.15f,.58f);
                    GroundArc(p.pos,fr,color,a*.78f,0,Mathf.PI*2,2.8f*p.life+1.2f,.66f,false);
                    GroundArc(p.pos,fr*.92f,0xffffff,a*.48f,0,Mathf.PI*2,1.1f,.70f,true);
                    float fRot=t*.32f+p.id*.2f;
                    for(int i=0;i<6;i++)
                    {
                        float aa=fRot+i*Mathf.PI/3f;
                        var dir=Angle(aa);
                        var perp=new V(-dir.y,dir.x);
                        GroundLine(p.pos,p.pos+dir*fr,2.4f*p.life+1f,color,a*.70f,.68f,false);
                        GroundLine(p.pos,p.pos+dir*fr*.90f,1.1f,0xffffff,a*.62f,.72f,true);
                        var b1=p.pos+dir*(fr*.54f);
                        var b2=p.pos+dir*(fr*.80f);
                        GroundLine(b1,b2+perp*(fr*.16f),1.4f,0xffffff,a*.58f,.72f,true);
                        GroundLine(b1,b2-perp*(fr*.16f),1.4f,0xffffff,a*.58f,.72f,true);
                    }
                    break;

                case Shape.GoldAura:
                    float gr=r*(.50f+.62f*ease);
                    GroundGlow(p.pos,gr*.88f,color,a*.18f,.58f);
                    GroundArc(p.pos,gr,color,a*.74f,0,Mathf.PI*2,2.8f*p.life+1.1f,.66f,false);
                    GroundArc(p.pos,gr*.72f,0xfff6c4,a*.58f,time*2.8f,Mathf.PI*1.3f,1.8f,.70f,true);
                    for(int i=0;i<8;i++)
                    {
                        float aa=i*(Mathf.PI*2/8f)+time*2.4f;
                        var pt=p.pos+Angle(aa)*(gr*(.58f+.46f*t));
                        AddDot(pt,1.8f*p.life+.8f,i%2==0?0xffffff:color,a*.72f,aa+.785f,-255);
                    }
                    break;

                default: // Burst / Spark
                    bool spark=p.kind==Shape.Spark;
                    float br=r*(.45f+.60f*ease);
                    if(!spark)
                    {
                        GroundArc(p.pos,br,color,a*.64f,0,2*Mathf.PI,2.2f*p.life+1f,.66f,false);
                        GroundGlow(p.pos,br*.78f,color,a*.16f,.58f);
                    }
                    else AddGlow(p.pos,br*.9f,br*.9f,color,a*.20f,-250);
                    int count=spark?5:8;
                    for(int i=0;i<count;i++)
                    {
                        var pt=p.pos+Angle(i*(Mathf.PI*2/count)+p.id)*br*(.25f+.78f*t)*(1-.12f*(i%3));
                        AddDot(pt,(1f+1.1f*p.life)*(spark?.65f:.95f),i%3==0?0xfff8d4:color,a*.72f,time*5+i,-255);
                    }
                    break;
            }
        }

        // ---- Ground-plane 3D primitives (participate in real Z-testing under 3D characters!) ----
        void Shadow(P ground,float radius)
        {
            var x=P.right*radius*1.15f;var z=P.forward*radius*.88f;
            fx.Quad(ground-x-z,ground-x+z,ground+x+z,ground+x-z,VoxelCraft.Swatch(0x060c20,.78f),MinusOne,UpLeft,V.one,DownRight);
            var soft=ground+P.right*radius*.22f+P.forward*radius*.32f;
            fx.Quad(soft-x-z,soft-x+z,soft+x+z,soft+x-z,VoxelCraft.Swatch(0x0d1028,.34f),MinusOne,UpLeft,V.one,DownRight);
        }
        void GroundGlow(V center,float radius,int color,float alpha,float h)
        {
            if(alpha<=.005f) return;
            var p=GroundPt(center,h);
            var x=P.right*radius;var z=P.forward*(radius/tiltSine);
            glowFx.Quad(p-x-z,p-x+z,p+x+z,p+x-z,VoxelCraft.Swatch(color,alpha),MinusOne,UpLeft,V.one,DownRight);
        }
        void GroundQuad(V a,V b,V c,V d,int color,float alpha,float h,bool additive)
        {
            var target=additive?glowFx:fx;
            target.Quad(GroundPt(a,h),GroundPt(b,h),GroundPt(c,h),GroundPt(d,h),
                VoxelCraft.Swatch(color,alpha),V.zero,V.zero,V.zero,V.zero);
        }
        void GroundLine(V a,V b,float width,int color,float alpha,float h,bool additive)
        {
            if(alpha<=.005f || (b-a).sqrMagnitude<.01f) return;
            var d=(b-a).normalized;var n=new V(-d.y,d.x)*(.5f*width);
            GroundQuad(a-n,a+n,b+n,b-n,color,alpha,h,additive);
        }
        void GroundArc(V p,float r,int color,float alpha,float from,float length,float width,float h,bool additive)
        {
            if(alpha<=.005f) return;
            int n=Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r*length)*.32f),12,64);
            var v=Angle(from);
            for(int j=1;j<=n;j++)
            {
                var u=Angle(from+j*length/n);
                GroundQuad(p+v*r,p+u*r,p+u*(r-width),p+v*(r-width),color,alpha,h,additive);
                v=u;
            }
        }

        // ---- Screen-aligned overhead primitives ----
        void Glow(V center,float rx,float ry,int color,float alpha,float z=-280)
        {
            var x=P.right*rx;var y=rotation*P.up*ry;var p=ScreenPoint(center,z);
            fx.Quad(p-x-y,p-x+y,p+x+y,p+x-y,VoxelCraft.Swatch(color,alpha),MinusOne,UpLeft,V.one,DownRight);
        }
        void AddGlow(V center,float rx,float ry,int color,float alpha,float z=-280)
        {
            if(alpha<=.005f) return;
            var x=P.right*rx;var y=rotation*P.up*ry;var p=ScreenPoint(center,z);
            glowFx.Quad(p-x-y,p-x+y,p+x+y,p+x-y,VoxelCraft.Swatch(color,alpha),MinusOne,UpLeft,V.one,DownRight);
        }
        void Solid(V a,V b,V c,V d,int color,float alpha,float z=-280)
        {
            fx.Quad(ScreenPoint(a,z),ScreenPoint(b,z),ScreenPoint(c,z),ScreenPoint(d,z),VoxelCraft.Swatch(color,alpha),V.zero,V.zero,V.zero,V.zero);
        }
        void AddSolid(V a,V b,V c,V d,int color,float alpha,float z=-280)
        {
            glowFx.Quad(ScreenPoint(a,z),ScreenPoint(b,z),ScreenPoint(c,z),ScreenPoint(d,z),VoxelCraft.Swatch(color,alpha),V.zero,V.zero,V.zero,V.zero);
        }
        void AddBeamColumn(V foot,float halfWidth,float height,int color,float alpha,float z=-255)
        {
            if(alpha<=.005f) return;
            var a=new V(foot.x-halfWidth,foot.y+6);
            var b=new V(foot.x-halfWidth,foot.y-height);
            var c=new V(foot.x+halfWidth,foot.y-height);
            var d=new V(foot.x+halfWidth,foot.y+6);
            AddSolid(a,b,c,d,color,alpha,z);
        }
        void Dot(V center,float r,int color,float alpha,float angle,float z=-280)
        {
            var x=Angle(angle)*r;var y=new V(-x.y,x.x);
            Solid(center-x-y,center-x+y,center+x+y,center+x-y,color,alpha,z);
        }
        void AddDot(V center,float r,int color,float alpha,float angle,float z=-260)
        {
            if(alpha<=.005f) return;
            var x=Angle(angle)*r;var y=new V(-x.y,x.x);
            AddSolid(center-x-y,center-x+y,center+x+y,center+x-y,color,alpha,z);
        }
        void Line(V a,V b,float width,int color,float alpha,float z=-280)
        {
            if((b-a).sqrMagnitude<.01f) return;
            var d=(b-a).normalized;var n=new V(-d.y,d.x)*(.5f*width);
            Solid(a-n,a+n,b+n,b-n,color,alpha,z);
        }
        void AddLine(V a,V b,float width,int color,float alpha,float z=-260)
        {
            if(alpha<=.005f || (b-a).sqrMagnitude<.01f) return;
            var d=(b-a).normalized;var n=new V(-d.y,d.x)*(.5f*width);
            AddSolid(a-n,a+n,b+n,b-n,color,alpha,z);
        }
        void Arc(V p,float r,int color,float alpha,float from,float length,float width,float aspect=1,float z=-280)
        {
            int n=Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r*length)*.34f),10,64);
            var v=Angle(from);v.y*=aspect;
            for(int j=1;j<=n;j++)
            {
                var u=Angle(from+j*length/n);u.y*=aspect;
                Solid(p+v*r,p+u*r,p+u*(r-width),p+v*(r-width),color,alpha,z);
                v=u;
            }
        }
        void AddArc(V p,float r,int color,float alpha,float from,float length,float width,float aspect=1,float z=-260)
        {
            if(alpha<=.005f) return;
            int n=Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r*length)*.34f),12,64);
            var v=Angle(from);v.y*=aspect;
            for(int j=1;j<=n;j++)
            {
                var u=Angle(from+j*length/n);u.y*=aspect;
                AddSolid(p+v*r,p+u*r,p+u*(r-width),p+v*(r-width),color,alpha,z);
                v=u;
            }
        }
        public void Paint(WorldFrame frame){ }
        public void Dispose()
        {
            if(arena!=null)Object.Destroy(arena);
            foreach(var o in owned)if(o!=null)Object.Destroy(o);
            owned.Clear();
        }
    }
}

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
    // Stage and figures are true 3-D meshes. Each static location is assembled once,
    // then submitted as a single draw, irrespective of the number of stone blocks.
    public sealed class StageView : IDisposable
    {
        readonly Camera camera;
        readonly Light key;
        readonly Material stone,sky,mist,glowMat;
        readonly Mesh landscape,halo,background,skyQuad;
        readonly Mesh[,] models=new Mesh[12,4];
        readonly Mesh[] gates=new Mesh[4];
        readonly List<Object> owned=new List<Object>();
        readonly Mesh particles,glowMesh;
        readonly VoxelCraft fx=new VoxelCraft();
        readonly VoxelCraft glowFx=new VoxelCraft();
        readonly MaterialPropertyBlock props=new MaterialPropertyBlock();
        readonly int flashProperty=Shader.PropertyToID("_Flash");
        Mesh arena;
        int arenaChapter=-1;
        float tiltSine,tiltCosine,time;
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
            camera.nearClipPlane=.1f;camera.farClipPlane=2800;
            camera.clearFlags=CameraClearFlags.SolidColor;
            camera.backgroundColor=new Color(.037f,.053f,.118f);
            camera.allowMSAA=true;
            camera.useOcclusionCulling=false;
            var lamp=Track(new GameObject("Dawn · main light"));
            key=lamp.AddComponent<Light>();key.type=LightType.Directional;
            key.color=new Color(1,.93f,.85f);key.intensity=1.2f;
            key.shadows=LightShadows.None;
            key.transform.rotation=Q.LookRotation(new P(.52f,-.84f,.46f));
            stone=MaterialFor("AstralStone");sky=MaterialFor("AstralSky");
            mist=MaterialFor("AstralMist");glowMat=MaterialFor("AstralGlow");
            var quad=new VoxelCraft();
            quad.Quad(new P(-321,-181,0),new P(-321,181,0),new P(321,181,0),new P(321,-181,0),
                Color.white,V.zero,V.up,V.one,V.right);
            skyQuad=Track(quad.Finish("Twilight sky"));
            particles=Track(new Mesh{name="Pooled motes and contact shadows",indexFormat=IndexFormat.UInt32});particles.MarkDynamic();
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
        P ScreenPoint(V p,float depth=-460)=>camTarget+rotation*new P((p.x-camOrigin.x)-320f,180f-(p.y-camOrigin.y),depth);
        static M At(P p,Q rot,float s=1)=>M.TRS(p,rot,P.one*s);
        static V Angle(float radians)=>new V(Mathf.Cos(radians),Mathf.Sin(radians));
        static int Hex(Color c)=>(Mathf.RoundToInt(Mathf.Clamp01(c.r)*255)<<16)|(Mathf.RoundToInt(Mathf.Clamp01(c.g)*255)<<8)|Mathf.RoundToInt(Mathf.Clamp01(c.b)*255);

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
                    float amp=frame.shake*4.5f;
                    camOrigin.x=Mathf.Clamp(camOrigin.x+Mathf.Sin(time*67f)*amp,0,WorldFrame.WorldWidth-WorldFrame.ViewWidth);
                    camOrigin.y=Mathf.Clamp(camOrigin.y+Mathf.Cos(time*83f)*amp,0,WorldFrame.WorldHeight-WorldFrame.ViewHeight);
                }
                camTarget=Ground(camOrigin.x+320f,camOrigin.y+180f,0);
            }

            camera.transform.SetPositionAndRotation(camTarget-cameraForward*1000,rotation);
            camera.aspect=640f/360f;
            fx.Clear();
            glowFx.Clear();
            sky.SetFloat("_TimeOfDay",time);
            Submit(skyQuad,At(camTarget+cameraForward*760,rotation),sky);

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
            Glow(new V(445,150),107,101,0x4ad4ef,.19f,136);
            Glow(new V(445,150),84,83,0x8d75f6,.14f,135);
            Glow(new V(545,172),54,47,0x17bbff,.31f);
            Glow(new V(344,182),52,41,0x9552f8,.31f);
            for(int i=0;i<55;i++)
            {
                float t=time*(5+i%5)+i*52f;
                float y=245-Mathf.Repeat(t,232);
                float x=445+Mathf.Sin(i*38.4f)*151+Mathf.Sin(time+i)*3;
                var p=new V(x,y);
                float a=.59f+.4f*Mathf.Sin(time*1.8f+i*24);
                int color=i%3==0?Cyan:Gold;
                float s=.5f+(i%4)*.23f;
                Dot(p,s,color,a,.7854f);
                if(i%5==0)
                {
                    Glow(p,5,5,color,.16f*a);
                    Line(p-V.up*s*3,p+V.up*s*3,.62f,color,a);
                    Line(p-V.right*s*2,p+V.right*s*2,.62f,color,a);
                }
            }
            for(int i=0;i<4;i++)
            {
                float theta=time*.26f+i*Mathf.PI*.5f;
                var p=new V(445,150)+Angle(theta)*112;
                Glow(p,10,10,Gold,.34f);
                Dot(p,2.2f,Gold,.9f,.7854f);Dot(p,1.15f,0xfffced,1,.7854f);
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
            Submit(arena,M.identity);
            int gate=Mathf.Clamp(f.gate,0,3);
            Submit(gates[gate],At(P.zero,Q.Euler(0,gate==0?0:time*18,0)));
            if(gate>0 && Visible(center,100))
            {
                int color=gate==1?0x4dffb7:gate==2?Gold:Red;
                AddGlow(center,44,26,color,.52f+.12f*Mathf.Sin(time*4.5f));
                for(int i=0;i<18;i++)
                {
                    float k=Mathf.Repeat(i*.397f+time*.65f,1);
                    var pt=center+new V(Mathf.Sin(i*5.82f+time)*17,4-k*40);
                    AddDot(pt,.8f+.8f*(1-k),color,(1-k)*.95f,.785f);
                }
            }
            // Ambient glowing motes at nearby outer plazas & perimeter obelisks
            int runeCol=chapter%3==0?Cyan:chapter%3==1?0xb597ff:Gold;
            foreach(int sx in Sides)foreach(int sz in Sides)
            {
                var plaza=new V(center.x+420*sx,center.y+220*sz);
                if(Visible(plaza,120)) AddGlow(plaza,38,24,runeCol,.24f+.06f*Mathf.Sin(time*3+sx+sz));
            }
        }

        void DrawHeroBuffs(WorldFrame f)
        {
            var p=f.playerPos;
            if(f.shieldRatio>0)
            {
                float pulse=.30f+.12f*Mathf.Sin(time*6f);
                AddArc(p,21f,Cyan,pulse+.16f*f.shieldRatio,time*1.5f,Mathf.PI*2,1.5f,.72f);
                AddGlow(p,22,16,Cyan,.10f+.06f*f.shieldRatio);
            }
            if(f.healActive)
            {
                for(int i=0;i<4;i++)
                {
                    float k=Mathf.Repeat(time*1.2f+i*.25f,1);
                    var pt=p+new V(Mathf.Cos(time*4+i*1.6f)*15,10-k*28);
                    AddDot(pt,1.5f,Emerald,(1-k)*.9f,0);
                }
            }
            if(f.goldActive)
            {
                AddArc(p,24f,Gold,.45f+.15f*Mathf.Sin(time*7f),-time*2,Mathf.PI*2,1.5f,.72f);
                AddGlow(p,26,20,Gold,.22f);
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
            float floor=lobby?14:0;
            var basePos=Ground(p.pos.x,foot,floor);
            bool moving=!lobby && p.dir.sqrMagnitude>.02f;
            float phase=time*(lobby?2.1f:kind==6?4.2f:9.5f)+p.id*.72f;
            float rise=Mathf.Sin(phase);
            float yaw=lobby?16+3.4f*Mathf.Sin(time*.87f):-28*p.dir.x;
            var rot=Q.Euler(0,yaw,lobby?0:rise*(hero?1.2f:3f));
            float lift=(kind==7?5:kind==4?3:kind==6?4:0)+(hero?0:.9f+.95f*rise);
            float shadowR=(hero?13.5f:kind==6?32:kind==5?18.5f:kind==7?7.5f:11.5f)*scale;
            Shadow(basePos,shadowR,lobby?1:0);
            float bounce=hero?(lobby?.55f:.45f)*scale*Mathf.Abs(rise):lift;
            P at=basePos+P.up*bounce;

            if(hero)
            {
                Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                // Articulated left/right leg stride
                float stride=moving?Mathf.Sin(phase)*3.2f*scale:0;
                float stepL=moving?Mathf.Max(0,Mathf.Cos(phase))*1.8f*scale:0;
                float stepR=moving?Mathf.Max(0,-Mathf.Cos(phase))*1.8f*scale:0;
                Submit(models[kind,1],At(basePos+rot*(new P(0,stepL,stride)),rot,scale),null,p.flash);
                Submit(models[kind,2],At(basePos+rot*(new P(0,stepR,-stride)),rot,scale),null,p.flash);
                P hand=at+P.up*(scale*Mathf.Sin(phase+.85f)*.65f);
                Submit(models[kind,3],At(hand,rot,scale),null,p.flash);
                if(!lobby)
                {
                    var mark=new V(p.pos.x,foot+1.5f);
                    Arc(mark,13.5f,0x50ffe6,.76f,-.2f,2*Mathf.PI,.95f,.45f);
                    Dot(new V(p.pos.x,p.pos.y-21),2f,Gold,.98f,.7854f);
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
                // Spinning celestial halo behind boss
                var haloCenter=at+rot*new P(0,36*scale,10*scale);
                var haloRot=rot*Q.Euler(0,0,time*(enraged?78f:36f));
                Submit(models[kind,1],M.TRS(haloCenter,haloRot,P.one*scale)*M.Translate(new P(0,-36,-10)),null,p.flash);
                // Hovering wing-blades & floating gauntlets
                Submit(models[kind,2],At(at+P.up*(Mathf.Sin(phase*1.2f)*2.4f),rot,scale),null,p.flash);
                if(enraged) Submit(models[kind,3],At(at+P.up*(Mathf.Sin(phase*3f)*1.5f),rot,scale),null,p.flash);
                AddGlow(p.pos,34,26,enraged?0xff4d42:0xa05cff,enraged?.32f:.22f);
            }
            else if(kind==(int)Shape.Pet)
            {
                bool lantern=p.tint.r>.9f;
                if(lantern)
                {
                    Submit(models[kind,3],At(at,Q.Euler(0,time*48f,0),scale),null,p.flash);
                    AddGlow(p.pos,18,16,0xff9e44,.32f);
                }
                else
                {
                    Submit(models[kind,0],At(at,rot,scale),null,p.flash);
                    float flap=Mathf.Sin(phase*2f)*26f;
                    Submit(models[kind,1],At(at,rot*Q.Euler(0,0,flap),scale),null,p.flash);
                    Submit(models[kind,2],At(at,rot*Q.Euler(0,0,-flap),scale),null,p.flash);
                    AddGlow(p.pos,15,13,Hex(p.tint),.24f);
                }
            }
        }

        void DrawMissile(Figure p)
        {
            if(!Visible(p.pos,60)) return;
            bool coin=p.kind==Shape.Coin;
            float r=Mathf.Atan2(-p.dir.y,p.dir.x)*Mathf.Rad2Deg;
            Q rot=coin ? Q.Euler(-14,Mathf.Sin(time*3+p.id)*56,0) : rotation*Q.Euler(0,0,r);
            P position=Ground(p.pos.x,p.pos.y,coin?5:15);
            if(coin) position+=P.up*Mathf.Sin(time*4+p.id)*.65f;
            Submit(models[(int)p.kind,0],At(position,rot,p.size));
            int color=coin?0xffc347:p.kind==Shape.Arrow?Cyan:p.kind==Shape.Hazard?Red:0x78f5a2;
            AddGlow(p.pos,coin?7:13,coin?7:13,color,coin?.26f:.36f);
            if(!coin)
            {
                var d=p.dir.normalized;
                for(int n=0;n<3;n++) AddLine(p.pos-d*(5+n*5),p.pos-d*(11+n*5),3.2f-n*.85f,color,.6f-n*.16f);
            }
        }

        // Dramatic, unmistakable 3D additive + alpha skill VFX!
        void DrawEffect(Figure p)
        {
            if(!Visible(p.pos,180) && p.kind!=Shape.Beam) return;
            float t=1-p.life;
            float ease=1-(1-t)*(1-t);
            float r=Mathf.Max(6,p.size);
            int color=Hex(p.tint);
            float a=Mathf.Clamp01(p.life*2.1f);
            switch(p.kind)
            {
                case Shape.Warning:
                    Glow(p.pos,r,r,Red,.24f+.27f*t);
                    Arc(p.pos,r,Red,.95f,0,Mathf.PI*2,1.6f);
                    Arc(p.pos,r*.89f,Gold,.82f,-Mathf.PI*.5f,Mathf.PI*2*t,1.3f);
                    break;

                case Shape.Slash:
                    float mid=Mathf.Atan2(p.dir.y,p.dir.x);
                    AddArc(p.pos,r*(.68f+.38f*ease),color,a,mid-1.15f,2.3f,8*p.life+2);
                    AddArc(p.pos,r*(.76f+.38f*ease),0xfffbe0,a,mid-1.05f,2.1f,3.2f*p.life+1);
                    AddGlow(p.pos+Angle(mid)*r*.75f,r*.45f,r*.45f,color,a*.45f);
                    break;

                case Shape.Beam:
                    if(p.id<0)
                    {
                        float fade=.26f+.52f*t;
                        Line(p.pos,p.pos+p.dir,5f,color,fade*.42f);
                        Line(p.pos,p.pos+p.dir,1.2f,color,fade);
                    }
                    else
                    {
                        float w=Mathf.Clamp(r*1.1f,4,10);
                        AddLine(p.pos,p.pos+p.dir,w*2.2f,color,a*.45f);
                        AddLine(p.pos,p.pos+p.dir,w,color,a*.95f);
                        AddLine(p.pos,p.pos+p.dir,Mathf.Max(1.8f,w*.38f),0xffffff,a);
                    }
                    break;

                case Shape.Shockwave:
                    float sr=r*(.35f+.85f*ease);
                    AddGlow(p.pos,sr*1.05f,sr*.88f,color,a*.28f);
                    if(p.life>.74f) AddGlow(p.pos,sr*.45f,sr*.45f,0xffffff,(p.life-.74f)*1.4f);
                    AddArc(p.pos,sr,color,a,0,Mathf.PI*2,4f*p.life+1.6f,.85f);
                    AddArc(p.pos,sr*.92f,0xffffff,a*.85f,0,Mathf.PI*2,1.5f,.85f);
                    AddArc(p.pos,sr*.64f,color,a*.82f,0,Mathf.PI*2,2.2f*p.life+1,.85f);
                    for(int i=0;i<12;i++)
                    {
                        float ang=i*(Mathf.PI*2/12f)+p.id*.3f+t*.6f;
                        var dir=Angle(ang); dir.y*=.85f;
                        AddLine(p.pos+dir*(sr*.62f),p.pos+dir*(sr*1.16f),2.2f*p.life+.8f,i%2==0?0xfff6cf:color,a);
                        AddDot(p.pos+dir*(sr*1.18f),1.8f*p.life+.8f,0xffffff,a,ang);
                    }
                    break;

                case Shape.ShieldDome:
                    float dr=r*(.62f+.48f*Mathf.Min(1,t*2f));
                    AddGlow(p.pos,dr*1.08f,dr*1.02f,color,a*.22f);
                    AddArc(p.pos,dr,color,a,0,Mathf.PI*2,3.4f*p.life+1.5f);
                    AddArc(p.pos,dr*.94f,0xffffff,a*.8f,0,Mathf.PI*2,1.3f);
                    // Rotating 6-sided hexagonal barrier polygon
                    float hRot=time*2.2f+p.id;
                    for(int i=0;i<6;i++)
                    {
                        float a1=hRot+i*Mathf.PI/3f, a2=hRot+(i+1)*Mathf.PI/3f;
                        var p1=p.pos+Angle(a1)*(dr*.88f);
                        var p2=p.pos+Angle(a2)*(dr*.88f);
                        AddLine(p1,p2,2.1f,color,a*.9f);
                        AddLine(p1,p2,.9f,0xffffff,a*.7f);
                        AddDot(p1,2.2f*p.life+1,0xfff8d6,a,a1);
                    }
                    break;

                case Shape.HealPillar:
                    float hr=r*(.55f+.55f*ease);
                    float colW=r*(.45f-.2f*t);
                    // Tall glowing vertical sanctuary light pillar!
                    AddBeamColumn(p.pos,colW*1.6f,92f,color,a*.42f);
                    AddBeamColumn(p.pos,colW*.75f,96f,0xd8ffeb,a*.82f);
                    AddBeamColumn(p.pos,colW*.28f,98f,0xffffff,a*.92f);
                    // Glowing ground healing sigil
                    AddArc(p.pos+new V(0,10),hr,color,a,0,Mathf.PI*2,3.4f*p.life+1.2f,.45f);
                    AddArc(p.pos+new V(0,10),hr*.72f,0xffffff,a*.85f,0,Mathf.PI*2,1.6f,.45f);
                    AddGlow(p.pos,hr*1.1f,hr*.75f,color,a*.45f);
                    // Ascending '+' healing crosses
                    for(int i=0;i<8;i++)
                    {
                        float k=Mathf.Repeat(t*1.6f+i*.17f,1);
                        var pt=p.pos+new V(Mathf.Sin(i*2.4f+time*4f)*(colW+12),10-k*66);
                        AddLine(pt-new V(3.5f,0),pt+new V(3.5f,0),1.5f,0xffffff,a*(1-k*.5f));
                        AddLine(pt-new V(0,3.5f),pt+new V(0,3.5f),1.5f,0xffffff,a*(1-k*.5f));
                    }
                    break;

                case Shape.ClawCross:
                    float span=r*(.48f+.72f*Mathf.Min(1,t*2.1f));
                    float ang0=Mathf.Atan2(p.dir.y,p.dir.x);
                    AddGlow(p.pos,span*.95f,span*.95f,color,a*.52f);
                    for(int k=-1;k<=1;k++)
                    {
                        float aa=ang0+k*.68f;
                        var vdir=Angle(aa)*span;
                        AddLine(p.pos-vdir,p.pos+vdir,6.5f*p.life+2,color,a*.95f);
                        AddLine(p.pos-vdir*.88f,p.pos+vdir*.88f,2.6f*p.life+.8f,0xffffff,a);
                    }
                    for(int i=0;i<8;i++)
                    {
                        var pt=p.pos+Angle(i*.785f+ang0)*span*(.4f+.75f*t);
                        AddDot(pt,2.2f*p.life+.8f,i%2==0?0xfff6cc:color,a,time*6+i);
                    }
                    break;

                case Shape.SummonCircle:
                    float cr=r*(.48f+.68f*ease);
                    AddBeamColumn(p.pos,cr*.55f*p.life+4,76f,color,a*.52f);
                    AddBeamColumn(p.pos,cr*.22f*p.life+2,82f,0xffffff,a*.85f);
                    AddGlow(p.pos+new V(0,6),cr*1.1f,cr*.65f,color,a*.48f);
                    AddArc(p.pos+new V(0,6),cr,color,a,0,Mathf.PI*2,3.4f*p.life+1.4f,.58f);
                    AddArc(p.pos+new V(0,6),cr*.76f,0xffffff,a*.85f,0,Mathf.PI*2,1.6f,.58f);
                    // Rotating 8-point summoning octagram
                    for(int sq=0;sq<2;sq++)
                    {
                        float rot0=time*3f+sq*Mathf.PI*.25f;
                        for(int i=0;i<4;i++)
                        {
                            var u1=Angle(rot0+i*Mathf.PI*.5f); u1.y*=.58f;
                            var u2=Angle(rot0+(i+1)*Mathf.PI*.5f); u2.y*=.58f;
                            AddLine(p.pos+new V(0,6)+u1*cr*.9f,p.pos+new V(0,6)+u2*cr*.9f,1.8f,color,a*.92f);
                        }
                    }
                    break;

                case Shape.StarLance:
                    float lr=r*(.45f+.75f*ease);
                    // Blinding vertical celestial lance slamming down from sky
                    AddBeamColumn(p.pos,10f*p.life+3,128f,color,a*.55f);
                    AddBeamColumn(p.pos,4.5f*p.life+1.5f,132f,0xffffff,a);
                    // Giant 8-pointed star flare at impact
                    AddGlow(p.pos,lr*1.15f,lr*1.15f,color,a*.62f);
                    if(p.life>.55f) AddGlow(p.pos,lr*.6f,lr*.6f,0xffffff,(p.life-.55f)*2f);
                    for(int i=0;i<4;i++)
                    {
                        float aa=i*Mathf.PI*.25f;
                        float len=i%2==0?lr*1.25f:lr*.82f;
                        var vdir=Angle(aa)*len;
                        AddLine(p.pos-vdir,p.pos+vdir,4.5f*p.life+1.5f,color,a);
                        AddLine(p.pos-vdir*.85f,p.pos+vdir*.85f,2f*p.life+.8f,0xffffff,a);
                    }
                    AddArc(p.pos+new V(0,4),lr,color,a,0,Mathf.PI*2,3f*p.life+1.2f,.48f);
                    break;

                case Shape.FrostNova:
                    float fr=r*(.35f+.85f*ease);
                    AddGlow(p.pos,fr*1.05f,fr*.95f,color,a*.28f);
                    AddArc(p.pos,fr,color,a,0,Mathf.PI*2,3.4f*p.life+1.4f);
                    AddArc(p.pos,fr*.93f,0xffffff,a*.85f,0,Mathf.PI*2,1.4f);
                    // 6-pointed crystalline ice mandala with chevron barbs
                    float fRot=t*.35f+p.id*.2f;
                    for(int i=0;i<6;i++)
                    {
                        float aa=fRot+i*Mathf.PI/3f;
                        var dir=Angle(aa);
                        var perp=new V(-dir.y,dir.x);
                        AddLine(p.pos,p.pos+dir*fr,3.2f*p.life+1.2f,color,a);
                        AddLine(p.pos,p.pos+dir*fr*.92f,1.4f,0xffffff,a);
                        var b1=p.pos+dir*(fr*.56f);
                        var b2=p.pos+dir*(fr*.82f);
                        AddLine(b1,b2+perp*(fr*.16f),1.8f,0xffffff,a*.9f);
                        AddLine(b1,b2-perp*(fr*.16f),1.8f,0xffffff,a*.9f);
                        AddDot(p.pos+dir*(fr*1.06f),2.4f*p.life+1,0xffffff,a,aa);
                    }
                    break;

                case Shape.GoldAura:
                    float gr=r*(.5f+.68f*ease);
                    AddGlow(p.pos,gr*1.2f,gr*1.05f,color,a*.54f);
                    AddArc(p.pos,gr,color,a,0,Mathf.PI*2,3.6f*p.life+1.5f);
                    AddArc(p.pos,gr*.72f,0xfff6c4,a*.9f,time*3f,Mathf.PI*1.4f,2.4f);
                    for(int i=0;i<10;i++)
                    {
                        float aa=i*(Mathf.PI*2/10f)+time*2.6f;
                        var pt=p.pos+Angle(aa)*(gr*(.55f+.55f*t));
                        AddDot(pt,2.5f*p.life+1,i%2==0?0xffffff:color,a,aa+.785f);
                    }
                    break;

                default: // Burst / Spark
                    bool spark=p.kind==Shape.Spark;
                    float br=r*(.45f+.65f*ease);
                    if(!spark)
                    {
                        AddArc(p.pos,br,color,a*.95f,0,2*Mathf.PI,3.2f*p.life+1.4f);
                        AddArc(p.pos,br*.92f,0xffffff,a*.8f,0,2*Mathf.PI,1.3f);
                    }
                    AddGlow(p.pos,br*1.15f,br*1.15f,color,a*(spark?.5f:.62f));
                    int count=spark?8:14;
                    for(int i=0;i<count;i++)
                    {
                        var pt=p.pos+Angle(i*(Mathf.PI*2/count)+p.id)*br*(.25f+.85f*t)*(1-.12f*(i%3));
                        AddDot(pt,(1.1f+1.5f*p.life)*(spark?.72f:1.15f),i%3==0?0xfff8d4:color,a,time*5+i);
                    }
                    break;
            }
        }

        void Shadow(P ground,float radius,float lobby)
        {
            var center=ground+P.up*(.48f+lobby*.9f);
            var x=P.right*radius*1.17f;var y=P.forward*radius*.89f;
            fx.Quad(center-x-y,center-x+y,center+x+y,center+x-y,VoxelCraft.Swatch(0x070f28,.87f),MinusOne,UpLeft,V.one,DownRight);
            center+=P.right*radius*.28f+P.forward*radius*.4f;
            fx.Quad(center-x-y,center-x+y,center+x+y,center+x-y,VoxelCraft.Swatch(0x10102a,.42f),MinusOne,UpLeft,V.one,DownRight);
        }
        void Glow(V center,float rx,float ry,int color,float alpha,float z=-460)
        {
            var x=P.right*rx;var y=rotation*P.up*ry;var p=ScreenPoint(center,z);
            fx.Quad(p-x-y,p-x+y,p+x+y,p+x-y,VoxelCraft.Swatch(color,alpha),MinusOne,UpLeft,V.one,DownRight);
        }
        void AddGlow(V center,float rx,float ry,int color,float alpha,float z=-460)
        {
            var x=P.right*rx;var y=rotation*P.up*ry;var p=ScreenPoint(center,z);
            glowFx.Quad(p-x-y,p-x+y,p+x+y,p+x-y,VoxelCraft.Swatch(color,alpha),MinusOne,UpLeft,V.one,DownRight);
        }
        void Solid(V a,V b,V c,V d,int color,float alpha)
        {
            fx.Quad(ScreenPoint(a),ScreenPoint(b),ScreenPoint(c),ScreenPoint(d),VoxelCraft.Swatch(color,alpha),V.zero,V.zero,V.zero,V.zero);
        }
        void AddSolid(V a,V b,V c,V d,int color,float alpha)
        {
            glowFx.Quad(ScreenPoint(a),ScreenPoint(b),ScreenPoint(c),ScreenPoint(d),VoxelCraft.Swatch(color,alpha),V.zero,V.zero,V.zero,V.zero);
        }
        void AddBeamColumn(V foot,float halfWidth,float height,int color,float alpha)
        {
            var a=new V(foot.x-halfWidth,foot.y+8);
            var b=new V(foot.x-halfWidth,foot.y-height);
            var c=new V(foot.x+halfWidth,foot.y-height);
            var d=new V(foot.x+halfWidth,foot.y+8);
            AddSolid(a,b,c,d,color,alpha);
        }
        void Dot(V center,float r,int color,float alpha,float angle)
        {
            var x=Angle(angle)*r;var y=new V(-x.y,x.x);
            Solid(center-x-y,center-x+y,center+x+y,center+x-y,color,alpha);
        }
        void AddDot(V center,float r,int color,float alpha,float angle)
        {
            var x=Angle(angle)*r;var y=new V(-x.y,x.x);
            AddSolid(center-x-y,center-x+y,center+x+y,center+x-y,color,alpha);
        }
        void Line(V a,V b,float width,int color,float alpha)
        {
            if((b-a).sqrMagnitude<.01f) return;
            var d=(b-a).normalized;var n=new V(-d.y,d.x)*(.5f*width);
            Solid(a-n,a+n,b+n,b-n,color,alpha);
        }
        void AddLine(V a,V b,float width,int color,float alpha)
        {
            if((b-a).sqrMagnitude<.01f) return;
            var d=(b-a).normalized;var n=new V(-d.y,d.x)*(.5f*width);
            AddSolid(a-n,a+n,b+n,b-n,color,alpha);
        }
        void Arc(V p,float r,int color,float alpha,float from,float length,float width,float aspect=1)
        {
            int n=Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r*length)*.34f),10,72);
            var v=Angle(from);v.y*=aspect;
            for(int j=1;j<=n;j++)
            {
                var u=Angle(from+j*length/n);u.y*=aspect;
                Solid(p+v*r,p+u*r,p+u*(r-width),p+v*(r-width),color,alpha);
                v=u;
            }
        }
        void AddArc(V p,float r,int color,float alpha,float from,float length,float width,float aspect=1)
        {
            int n=Mathf.Clamp(Mathf.CeilToInt(Mathf.Abs(r*length)*.34f),12,72);
            var v=Angle(from);v.y*=aspect;
            for(int j=1;j<=n;j++)
            {
                var u=Angle(from+j*length/n);u.y*=aspect;
                AddSolid(p+v*r,p+u*r,p+u*(r-width),p+v*(r-width),color,alpha);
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

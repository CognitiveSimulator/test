using System;
using System.Collections.Generic;
using UnityEngine;
using V = UnityEngine.Vector2;

namespace Astral {
    [Serializable]
    public sealed class Expedition {
        public const int Format = 1;
        public int format = Format, hero, souls, difficulty, last, stage, kills, casts, damage, seed;
        public float health, elapsed;
        public Pack pack = new Pack();
        public List<int> deck = new List<int>{0,1,0,1,0};
        public int[] choice = new int[3];
        public bool claimed;
        public int engraving;
        public bool eventDone;
        public bool Talent(int i) => hero==i || (souls & (1<<i))!=0;
        public int MaxHp => 120-(Talent(0)?15:0)+(Talent(2)?35:0)+pack.BonusHp+((engraving&2)!=0?25:0);
        public int Goal => Goals[stage-1];
        public bool IsBoss => stage==10 || stage==15;
        public static readonly int[] Goals={30,36,42,48,55,62,70,78,86,95,105,115,125,135,145};
        public static readonly string[] Heroes={"艾拉","维克","巴尔"};
        public static readonly string[] Titles={"星轨编织者","蚀毒炼金师","构装战匠"};
        public static readonly string[] Gifts={"冷却加速 +15%   自动充能 +0.6/s   生命 −15","命中充能 +1   技能 +18%   武器 −15%","生命 +35   召唤伤害 +25%   移速 −8%"};
        public static readonly string[] Cards={"普通攻击","普通防御","折光印","回光泉","星砂甲","烬心灯","分辉","镜面震爆","灰月双猎","翡翠针巢","裂隙扑袭","星痕短爪","霜翅针阵","沿途拾金"};
        public static readonly int[] Costs={9,12,10,15,12,16,12,15,18,21,14,8,17,14};
        public static readonly string[] Effects={
            "命中点追击一名敌人","获得 8 点护盾","持盾时强化范围打击","治疗 10 点，充能提速 4 秒",
            "获得 12 点护盾","召唤火灯，灼烧周围敌人","其他槽充能，自身获得护盾","护盾越厚，震爆伤害越高",
            "召唤两只猎犬持续追击","召唤三只针蜂，施加中毒","重击一群敌人并使其流血","快速范围抓击并附加流血",
            "范围伤害、流血与减速","7 秒内获取额外金币，扩大拾取"};
        public Expedition(int role,int links,int diff,int levels,int randomSeed) {
            hero=role; souls=links & ~(1<<role); difficulty=diff; last=levels; seed=randomSeed;
            pack.Init(hero); health=MaxHp;
        }
        public void Rest(System.Random rnd) {
            health=Mathf.Min(MaxHp,health+MaxHp*.24f);
            claimed=false; eventDone=stage!=3 && stage!=7;
            choice[0]=rnd.Next(2,8); choice[1]=rnd.Next(8,14);
            do {choice[2]=rnd.Next(2,14);} while(choice[2]==choice[0] || choice[2]==choice[1]);
            pack.Refresh(true);
        }
        public void Reward(int i) {
            if(claimed) return;
            if(i<0) pack.gold+=12; else deck.Add(choice[i]);
            claimed=true;
        }
    }

    public sealed class Mob {
        public int id;
        public Shape kind;
        public V p, aim, dir;
        public float hp, max, speed, cd, warn, hit, dot, dotTick, chill, radius;
        public bool Ranged => kind==Shape.Archer || (kind==Shape.Boss && radius>18);
    }
    public sealed class Bolt {
        public V p, v;
        public float ttl, damage;
        public int id, bounces, pierce;
        public bool hostile, used, magic;
        public readonly HashSet<int> hit = new HashSet<int>();
    }
    public sealed class Companion {
        public V p, dir = V.right; public float ttl, cd; public int id, kind;
    }
    public sealed class Slot {
        public int card, index;
        public float energy, glow;
        public int Cost => Expedition.Costs[card];
    }
    public struct Floater {
        public V p; public string text; public Color tint; public float duration;
    }
    public sealed class Trail {
        public Figure figure; public float total, left;
    }
    public sealed partial class Battle {
        public const float MapWidth = WorldFrame.WorldWidth, MapHeight = WorldFrame.WorldHeight;
        public static readonly V Center = new V(MapWidth * .5f, MapHeight * .5f);
        public readonly Expedition run;
        public readonly List<Mob> mobs=new List<Mob>();
        public readonly List<Bolt> bolts=new List<Bolt>();
        public readonly List<Companion> pets=new List<Companion>();
        public readonly List<Slot> slots=new List<Slot>();
        public readonly List<Floater> numbers=new List<Floater>();
        public readonly List<Trail> fx=new List<Trail>();
        public readonly Queue<int> waiting=new Queue<int>();
        public readonly Queue<int> discard=new Queue<int>();
        public readonly List<V> coins=new List<V>();
        readonly List<int> arms=new List<int>();
        readonly List<float> cooldown=new List<float>();
        readonly System.Random rand;
        static int nextBattleId=1;
        public readonly int battleId;
        public int count, gate, gained, stageDamage, chime;
        public float time, shield, immunity, healBuff, goldBuff, shake, hitStop, aimLock;
        public V pos=Center, facing=V.right;
        public bool dead, exited;
        public bool Near => V.Distance(pos,Center)<48;
        public V CameraPos => new V(
            Mathf.Clamp(pos.x - WorldFrame.ViewWidth * .5f, 0f, MapWidth - WorldFrame.ViewWidth),
            Mathf.Clamp(pos.y - WorldFrame.ViewHeight * .5f, 0f, MapHeight - WorldFrame.ViewHeight));
        public Mob boss;
        public int ShieldCap => Mathf.RoundToInt(run.MaxHp*.65f);
        public int HitCharge => run.Talent(1)?4:3;
        public float AutoCharge => (run.Talent(0)?1.8f:1.2f) + run.pack.AutoCharge + (healBuff>0?.8f:0);
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
        public const bool TestFeaturesEnabled = true;
        public static int MobCapOverride;
        public int DefaultMobCap => Mathf.Min(36, 10 + run.stage * 2);
        public int MobCap => MobCapOverride > 0 ? MobCapOverride : DefaultMobCap;
#else
        public const bool TestFeaturesEnabled = false;
        public int DefaultMobCap => Mathf.Min(36, 10 + run.stage * 2);
        public int MobCap => DefaultMobCap;
#endif
        public int Aegis, Spirit;
        public readonly float attack, spell, haste;
        int next=100;
        float spawn, coinRemainder;
        static readonly Color ice=new Color32(107,229,255,255), gold=new Color32(255,210,101,255), green=new Color32(107,253,184,255), red=new Color32(255,99,105,255), violet=new Color32(201,148,255,255), ember=new Color32(255,154,76,255);
        static V Clamp(V p) => new V(Mathf.Clamp(p.x,44,MapWidth-44),Mathf.Clamp(p.y,56,MapHeight-56));
        float Range(float a,float b) => a+(b-a)*(float)rand.NextDouble();
        static V Unit(float a) => new V(Mathf.Cos(a),Mathf.Sin(a));
        public Battle(Expedition data) {
            battleId=nextBattleId++;
            run=data; run.stage++; rand=new System.Random(unchecked(run.seed+run.stage*3457));
            var pack=run.pack;
            run.health=Mathf.Min(run.health,run.MaxHp);
            foreach(int card in run.deck) { if(card>=8) Spirit++; else if(card>=2) Aegis++; }
            float level=1+.095f*(run.stage-1);
            attack=20*level*(1+pack.Power-(run.Talent(1)?.15f:0)+((run.engraving&1)!=0?.18f:0));
            spell=20*level*(1+pack.Magic+(run.Talent(1)?.18f:0)+(Aegis>=2?.16f:0));
            haste=Mathf.Clamp(1+pack.Haste+(run.Talent(0)?.15f:0),.45f,3.5f);
            foreach(var it in pack.items) if(it.y<6 && it.kind>=0 && it.kind<4) {weapons.Add(it);arms.Add(it.kind);cooldown.Add(arms.Count*.1f);}
            foreach(int card in run.deck) waiting.Enqueue(card);
            for(int i=0;i<Mathf.Min(pack.Slots,run.deck.Count);i++) slots.Add(new Slot{index=i,card=waiting.Dequeue()});
            for(int i=0;i<Mathf.Min(12,MobCap);i++) Spawn(false);
            if(Spirit>=2) Pet(8,14);
        }
        void Spawn(bool chief) {
            float a=Range(0,6.283185f);
            float rx=Range(240,370), ry=Range(155,235);
            V p=Clamp(pos+new V(rx*Mathf.Cos(a),ry*Mathf.Sin(a)));
            if(V.Distance(pos,p)<150) p=Clamp(pos+new V(-rx*Mathf.Cos(a),-ry*Mathf.Sin(a)));
            float roll=Range(0,1);
            Shape k=chief?Shape.Boss:roll<.30f?Shape.Archer:roll<.44f?Shape.Brute:Shape.Grunt;
            float diff=1+run.difficulty*.23f, rank=1+.15f*(run.stage-1)+.00045f*run.elapsed;
            float hp=(chief?215:k==Shape.Brute?25:k==Shape.Archer?12:10)*rank*diff;
            var m=new Mob{id=next++,kind=k,p=chief?Center:p,hp=hp,max=hp,speed=(chief?34:k==Shape.Brute?23:Range(28,44))*(1+.018f*run.stage),cd=Range(.5f,2.4f),radius=chief?(run.stage==15?20:17):k==Shape.Brute?10:7,dir=V.left};
            if(chief) { boss=m; m.cd=1.4f; }
            mobs.Add(m);
        }
        public void Interact() {
            if(!Near || dead || exited) return;
            if(gate==2) {gate=3; Spawn(true); Shock(Center,68,red,.55f); shake=Mathf.Max(shake,.45f); hitStop=Mathf.Max(hitStop,.042f); return;}
            if(gate!=1) return;
            exited=true; run.health=Mathf.Max(1,run.health);
            Collect(coins.Count); coins.Clear();
            if(run.stage<run.last) run.Rest(rand);
        }
        V Pilot() {
            if(gate==1 || gate==2) return Near?V.zero:(Center-pos).normalized;
            V vector=V.zero;
            foreach(var m in mobs) {
                V away=pos-m.p; float d=away.magnitude;
                if(d<80) vector+=away.normalized*(80-d)*(m.warn>0?2:.85f);
            }
            foreach(var b in bolts) if(b.hostile && (b.p-pos).sqrMagnitude<42*42) vector+=(pos-b.p).normalized*34;
            var nearby=Closest(pos,1800);
            if(nearby!=null && !arms.Contains(0) && !arms.Contains(1) && (pos-nearby.p).magnitude>34) vector+=(nearby.p-pos).normalized*52;
            else if(nearby!=null && (pos-nearby.p).magnitude>185) vector+=(nearby.p-pos).normalized*28;
            V home=Center-pos;
            vector+=V.ClampMagnitude(home,260)*.14f + new V(-home.y,home.x).normalized*18 + Unit(time*.85f)*12;
            if(pos.x<120) vector.x+=70; if(pos.x>MapWidth-120) vector.x-=70;
            if(pos.y<120) vector.y+=70; if(pos.y>MapHeight-120) vector.y-=70;
            return V.ClampMagnitude(vector/64,1);
        }
        public void Step(float dt,V move,bool automatic) {
            if(dead || exited) return;
            run.elapsed+=dt; time+=dt; spawn-=dt; immunity-=dt; healBuff-=dt; goldBuff-=dt; aimLock=Mathf.Max(0,aimLock-dt);
            shake=Mathf.Max(0,shake-dt*2.4f);
            if(move.sqrMagnitude<.01f && automatic) move=Pilot();
            if(move.sqrMagnitude>.01f && aimLock<=0) facing=move.normalized;
            pos=Clamp(pos+V.ClampMagnitude(move,1)*dt*104*(1+run.pack.Speed-(run.Talent(2)?.08f:0)));
            int cap=MobCap;
            if(spawn<=0 && mobs.Count<cap+(boss!=null?1:0)) {
                int batch=cap>36?Mathf.Clamp((cap-mobs.Count)/8+1,1,16):1;
                for(int s=0;s<batch && mobs.Count<cap+(boss!=null?1:0);s++) Spawn(false);
                spawn=cap>36?.15f:.5f;
            }
            for(int i=fx.Count-1;i>=0;i--) if((fx[i].left-=dt)<=0) fx.RemoveAt(i);
            for(int i=numbers.Count-1;i>=0;i--){var n=numbers[i]; n.duration-=dt;n.p.y-=dt*24;if(n.duration<=0)numbers.RemoveAt(i);else numbers[i]=n;}
            foreach(var slot in slots){slot.glow=Mathf.Max(0,slot.glow-dt); slot.energy=Mathf.Min(slot.Cost,slot.energy+dt*AutoCharge);}
            Weapons(dt); Allies(dt); Missiles(dt); Enemies(dt);
            for(int i=coins.Count-1;i>=0;i--) {
                float distance=V.Distance(pos,coins[i]);
                if(distance<8) {Collect(1);coins.RemoveAt(i);}
                else if(distance<(goldBuff>0?116:82)) coins[i]=V.MoveTowards(coins[i],pos,dt*215);
            }
            if(run.health<=0) {dead=true;run.health=0;}
        }
        void Collect(int n) {gained+=n;run.pack.GainGold(n);}
        void Enemies(float dt) {
            for(int i=mobs.Count-1;i>=0;i--){
                Mob m=mobs[i];
                if(m.hp>0 && m.dot>0){m.dot-=dt;m.dotTick-=dt;if(m.dotTick<=0){m.dotTick=.5f;Hit(m,spell*.13f,green);}}
                if(m.hp<=0) {mobs.RemoveAt(i);continue;}
                m.hit=Mathf.Max(0,m.hit-dt*6);m.cd-=dt;m.chill-=dt;
                V delta=pos-m.p;float d=delta.magnitude;
                float power=(6+run.stage*.75f)*(1+run.difficulty*.25f)*(m==boss?1.8f:1);
                if(m.warn>0) {
                    m.dir=m.aim.sqrMagnitude>.01f?m.aim.normalized:m.dir;
                    m.warn-=dt;
                    if(m.warn<=0){
                        if(m.Ranged){
                            float angle=Mathf.Atan2(m.aim.y,m.aim.x);
                            for(int k=-1;k<=1;k++) bolts.Add(new Bolt{id=next++,hostile=true,p=m.p,v=Unit(angle+k*.29f)*116,ttl=2.4f,damage=power*.65f});
                        } else {
                            float radius=m.radius*3+5; Burst(m.p,radius,red);
                            if(d<=radius+5) Hurt(power);
                        }
                        m.cd=m==boss?1.5f:2.7f;
                    }
                } else {
                    m.dir=delta.normalized;
                    if(m.cd<=0 && ((m.Ranged && d<208) || (!m.Ranged && m.kind!=Shape.Grunt && d<m.radius*3+7))) {m.warn=.62f;m.aim=m.dir;}
                    else {
                        V walk=m.dir;
                        if(m.Ranged && d<134) walk=d<83?-walk:new V(walk.y,-walk.x)*.65f;
                        V push=V.zero;
                        int step=mobs.Count>160?mobs.Count/80:1, checks=0;
                        for(int j=0;j<mobs.Count;j+=step) {
                            var other=mobs[j]; if(other==m) continue;
                            V gap=m.p-other.p; float r=(other.radius+m.radius)*.9f;
                            if(gap.sqrMagnitude<r*r) { push+=gap.normalized*(r-gap.magnitude); if(++checks>=8) break; }
                        }
                        m.p=Clamp(m.p+(walk*m.speed*(m.chill>0?.46f:1)+push*4)*dt);
                    }
                }
                if(d<m.radius+5) Hurt(power);
            }
        }
        void Hurt(float amount) {
            if(immunity>0) return;
            if(rand.NextDouble()<run.pack.Dodge){immunity=.25f;Number(pos,"闪避",ice);return;}
            amount*=100f/(100+run.pack.Armor)*(1-run.pack.Mitigation);
            immunity=.46f;float absorb=Mathf.Min(shield,amount);shield-=absorb;run.health-=amount-absorb;
            Number(pos,"−"+Mathf.CeilToInt(amount),absorb>=amount?ice:red);chime=3;
        }
        void Hit(Mob m,float damage,Color color) {
            if(m==null || m.hp<=0) return;
            int amount=Mathf.Max(1,Mathf.RoundToInt(damage));
            m.hp-=amount;m.hit=1;stageDamage+=amount;run.damage+=amount;Number(m.p,amount.ToString(),color);
            if(m.hp>0) return;
            Burst(m.p,m.radius*1.6f,color);run.kills++;count++;run.pack.Kill();
            coins.Add(m.p); coinRemainder+=goldBuff>0?.2f:0;
            if(coinRemainder>=1){coins.Add(m.p+V.right*3);coinRemainder--;}
            if(run.pack.Leech>0) run.health=Mathf.Min(run.MaxHp,run.health+amount*run.pack.Leech);
            if(m==boss) { boss=null;gate=1;Collect(24);chime=4;Shock(m.p,76,gold,.62f);shake=Mathf.Max(shake,.55f);hitStop=Mathf.Max(hitStop,.048f); }
            if(count>=run.Goal && gate==0) {gate=run.IsBoss?2:1;chime=4;Shock(Center,72,green,.6f);}
        }
        void Number(V p,string s,Color c) {
            // Merge rapid overlapping numeric hits in the same area so numbers stay crisp in big swarms.
            if(int.TryParse(s,out int val)) {
                for(int i=numbers.Count-1;i>=0;i--) {
                    var n=numbers[i];
                    if(n.duration>.46f && (n.p-p).sqrMagnitude<22*22 && int.TryParse(n.text,out int prev)) {
                        n.text=(prev+val).ToString();
                        n.duration=.66f;
                        n.tint=c;
                        numbers[i]=n;
                        return;
                    }
                }
            }
            if(numbers.Count>=24) numbers.RemoveAt(0);
            V spawnPos=p+new V(Range(-7,7),-10);
            for(int i=numbers.Count-1;i>=0;i--) {
                V d=spawnPos-numbers[i].p;
                if(Mathf.Abs(d.x)<24 && Mathf.Abs(d.y)<11) spawnPos.y-=11f;
            }
            numbers.Add(new Floater{p=spawnPos,text=s,tint=c,duration=.66f});
        }
        void Effect(Shape kind,V p,V dir,float size,Color c,float seconds) {
            // Throttle minor hit sparks & duplicate nearby death bursts during dense swarms.
            if(kind==Shape.Spark && fx.Count>=18) return;
            if(kind==Shape.Burst && fx.Count>=16) {
                for(int i=fx.Count-1;i>=0;i--)
                    if(fx[i].figure.kind==Shape.Burst && fx[i].left>fx[i].total*.55f && (fx[i].figure.pos-p).sqrMagnitude<24*24) return;
            }
            if(fx.Count>=32) {
                int drop=fx.FindIndex(t=>t.figure.kind==Shape.Spark || t.figure.kind==Shape.Burst);
                fx.RemoveAt(drop>=0?drop:0);
            }
            fx.Add(new Trail{figure=new Figure(kind,next++,p,dir,size,color:c),total=seconds,left=seconds});
        }
        void Burst(V p,float r,Color c,float sec=.38f) => Effect(Shape.Burst,p,V.zero,r,c,sec);
        void Shock(V p,float r,Color c,float sec=.52f) => Effect(Shape.Shockwave,p,V.zero,r,c,sec);
        public void Render(WorldFrame frame) {
            frame.lobby=false;frame.battleId=battleId;frame.actors.Clear();frame.gate=gate;frame.time=time;frame.stage=run.stage;frame.hero=run.hero;
            frame.camera=CameraPos;frame.playerPos=pos;frame.shake=shake;frame.hitStop=hitStop;
            frame.shieldRatio=ShieldCap>0?Mathf.Clamp01(shield/ShieldCap):0;
            frame.healActive=healBuff>0;frame.goldActive=goldBuff>0;
            int c=0;foreach(V coin in coins)frame.actors.Add(new Figure(Shape.Coin,-1000-c++,coin,V.zero));
            foreach(var m in mobs) {
                if(m.warn>0){
                    if(m.Ranged){
                        if(m.kind==Shape.Boss){
                            float a=Mathf.Atan2(m.aim.y,m.aim.x);
                            for(int j=-1;j<=1;j++) frame.actors.Add(new Figure(Shape.Beam,-10*m.id+j,m.p,Unit(a+j*.29f)*260,1,m.warn/.62f,color:red));
                        }
                    }else frame.actors.Add(new Figure(Shape.Warning,-m.id,m.p,m.aim,m.radius*3+5,m.warn/.62f,color:red));
                }
                frame.actors.Add(new Figure(m.kind,m.id,m.p,m.dir,1,1,m.hit,m.hp/m.max));
            }
            foreach(var pet in pets)frame.actors.Add(new Figure(Shape.Pet,pet.id,pet.p,pet.dir,1,color:pet.kind==5?gold:green));
            frame.actors.Add(new Figure((Shape)run.hero,1,pos,facing,1,1,Mathf.Clamp01((immunity-.21f)*4)));
            foreach(var b in bolts)frame.actors.Add(new Figure(b.hostile?Shape.Hazard:b.magic?Shape.Orb:Shape.Arrow,b.id,b.p,b.v.normalized));
            foreach(var f in fx){var item=f.figure;item.life=f.left/f.total;frame.actors.Add(item);}
        }
    }
}

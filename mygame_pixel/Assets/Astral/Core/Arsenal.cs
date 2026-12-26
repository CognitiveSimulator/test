using UnityEngine;
using V=UnityEngine.Vector2;
using System.Collections.Generic;

namespace Astral {
    public sealed partial class Battle {
        readonly List<Item> weapons=new List<Item>();
        readonly float[] ranges={195,174,68,48}, intervals={1.35f,1.25f,1.8f,.68f};
        public int lastCard=-1, lastSlot;
        public float castTime, regenClock;
        Mob Closest(V from,float limit,HashSet<int> ignore=null) {
            Mob target=null;
            float best=limit*limit;
            foreach(var m in mobs){
                if(m.hp<=0 || (ignore!=null && ignore.Contains(m.id)))continue;
                float d=(from-m.p).sqrMagnitude;
                if(d<=best){best=d;target=m;}
            }
            return target;
        }
        void Weapons(float dt) {
            regenClock+=dt;
            if(regenClock>=10){regenClock-=10;run.health=Mathf.Min(run.MaxHp,run.health+run.pack.Regen(run.deck.Count));}
            for(int i=0;i<arms.Count;i++){
                cooldown[i]-=dt; if(cooldown[i]>0)continue;
                int k=arms[i]; var aim=Closest(pos,ranges[k]); if(aim==null) continue;
                var item=weapons[i];
                cooldown[i]=intervals[k]/Mathf.Max(.25f,haste+run.pack.HasteFor(item));
                V dir=(aim.p-pos).normalized; facing=dir; aimLock=.26f;
                if(k<2){
                    bolts.Add(new Bolt{id=next++,p=pos,v=dir*(k==0?285:252),ttl=k==0?.87f:1.36f,
                        damage=k==0?attack*.7f:spell*.6f,pierce=(k==0?2:0)+run.pack.Pierce(item),bounces=k==1?3:0,magic=k==1});
                }else{
                    bool used=false;
                    Effect(Shape.Slash,pos,dir,ranges[k],k==2?gold:ice,.23f);
                    foreach(var m in mobs){
                        V delta=m.p-pos;
                        if(m.hp<=0 || delta.magnitude>ranges[k]+m.radius || V.Dot(dir,delta.normalized)<(k==2?.342f:.707f)) continue;
                        Hit(m,attack*(k==2?1.3f:.45f),gold);
                        Trigger(m.p,ref used);
                        m.p=Clamp(m.p+delta.normalized*(k==2?8:3));
                    }
                }
            }
        }
        void Missiles(float dt) {
            for(int i=bolts.Count-1;i>=0;i--){
                Bolt b=bolts[i]; b.ttl-=dt;
                V start=b.p;b.p+=b.v*dt;
                if(b.hostile){
                    if(Segment(start,b.p,pos,8)){Hurt(b.damage);b.ttl=0;}
                }else{
                    foreach(var m in mobs){
                        if(m.hp<=0 || b.hit.Contains(m.id) || !Segment(start,b.p,m.p,m.radius+2))continue;
                        b.hit.Add(m.id);Hit(m,b.damage,b.magic?green:gold); Trigger(m.p,ref b.used);
                        Effect(Shape.Spark,m.p,b.v.normalized,9,ice,.13f);
                        if(b.pierce>0){b.pierce--;continue;}
                        if(b.bounces>0){
                            var other=Closest(m.p,138,b.hit);
                            if(other!=null){b.bounces--;b.v=(other.p-b.p).normalized*252;break;}
                        }
                        b.ttl=0;break;
                    }
                }
                if(b.ttl<=0 || b.p.x<0 || b.p.x>MapWidth || b.p.y<0 || b.p.y>MapHeight)bolts.RemoveAt(i);
            }
        }
        static bool Segment(V a,V b,V p,float r) {
            V v=b-a;float u=Mathf.Clamp01(V.Dot(p-a,v)/Mathf.Max(.00001f,v.sqrMagnitude));
            return (a+u*v-p).sqrMagnitude<=r*r;
        }
        void Trigger(V p,ref bool used) {
            int ready=-1;
            float charge=HitCharge+run.pack.ConsumeCharge();
            for(int i=0;i<slots.Count;i++){
                Slot s=slots[i];s.energy=Mathf.Min(s.Cost,s.energy+charge);
                if(s.energy>=s.Cost)ready=i;
            }
            if(used || ready<0)return;
            used=true;Slot active=slots[ready];
            int spellId=active.card;
            lastCard=spellId;lastSlot=active.index;castTime=time;run.casts++;
            discard.Enqueue(spellId);
            if(waiting.Count==0)while(discard.Count>0)waiting.Enqueue(discard.Dequeue());
            active.card=waiting.Dequeue();active.energy=0;active.glow=.35f;
            slots.RemoveAt(ready);slots.Insert(0,active);chime=2;
            Cast(spellId,p);
        }
        void Ward(float value,Color? tint=null,float radius=34f){
            shield=Mathf.Min(ShieldCap,shield+value*(Aegis>=3?1.25f:1));
            Color c=tint ?? ice;
            Effect(Shape.ShieldDome,pos,V.zero,radius,c,.56f);
        }
        void Area(V point,float radius,int limit,float amount,int status=0,bool emitDefaultFx=true){
            if(emitDefaultFx) Shock(point,Mathf.Max(radius*1.15f,32f),status==2?ice:status>0?green:gold,.46f);
            foreach(var m in mobs) {
                if(m.hp<=0 || (m.p-point).sqrMagnitude>radius*radius)continue;
                if(status>0){m.dot=3;m.dotTick=.5f;}if(status==2)m.chill=2.4f;
                Hit(m,amount,status>0?green:ice);if(--limit==0)break;
            }
        }
        public void Cast(int card,V p) {
            V delta=p-pos;
            V dir=delta.sqrMagnitude>1f?delta.normalized:facing;
            if(delta.sqrMagnitude>1f){facing=dir;aimLock=Mathf.Max(aimLock,.22f);}
            switch(card) {
                case 0: // 普通攻击：星辉追击光矛（精炼单主轴，不堆叠多余光环）
                    var target0=Closest(p,26);
                    V hit0=target0!=null?target0.p:p;
                    Hit(target0,1.2f*attack,ice);
                    Effect(Shape.Beam,pos,hit0-pos,4f,ice,.30f);
                    Effect(Shape.StarLance,hit0,dir,32,ice,.44f);
                    break;
                case 1: // 普通防御：星盾六角光幕
                    Ward(8,ice,34);
                    break;
                case 2: // 折光印：折射圣光柱（持盾时额外展开震爆环）
                    bool boosted=shield>=8;
                    Color c2=boosted?gold:ice;
                    Effect(Shape.Beam,pos,p-pos,boosted?5.2f:4f,c2,.34f);
                    Effect(Shape.StarLance,p,dir,boosted?46:38,c2,.50f);
                    if(boosted){ Shock(p,50,c2,.48f); shake=Mathf.Max(shake,.22f); hitStop=Mathf.Max(hitStop,.026f); }
                    Area(p,32,4,(boosted?1.4f:.9f)*spell,0,false);
                    break;
                case 3: // 回光泉：翠金圣泉光柱
                    run.health=Mathf.Min(run.MaxHp,run.health+10);healBuff=4;
                    Effect(Shape.HealPillar,pos,V.zero,40,green,.68f);
                    break;
                case 4: // 星砂甲：鎏金星砂护罩
                    Ward(12,gold,40);
                    Effect(Shape.GoldAura,pos,V.zero,36,gold,.52f);
                    break;
                case 5: // 烬心灯：烈焰召唤法阵 + 灼烧爆裂
                    Pet(card,8);
                    Effect(Shape.SummonCircle,pos,V.zero,38,ember,.60f);
                    Burst(p,36,ember,.42f);
                    Area(p,38,5,spell*.25f,1,false);
                    shake=Mathf.Max(shake,.22f); hitStop=Mathf.Max(hitStop,.026f);
                    break;
                case 6: // 分辉：充能光环 + 耀金光矛
                    foreach(var s in slots)if(s.index!=lastSlot)s.energy=Mathf.Min(s.Cost,s.energy+(shield>=20?6:4));
                    Ward(4,gold,35);
                    Effect(Shape.StarLance,pos,V.up,40,gold,.50f);
                    break;
                case 7: // 镜面震爆：棱镜震爆波 + 耀金折射核心
                    float r7=46+Mathf.Min(24,shield*.35f);
                    Shock(p,r7,ice,.58f);
                    Effect(Shape.StarLance,p,dir,r7*.84f,gold,.48f);
                    Area(p,41,6,1.25f*spell+.16f*shield,0,false);
                    shake=Mathf.Max(shake,.36f); hitStop=Mathf.Max(hitStop,.038f);
                    break;
                case 8: // 灰月双猎：银月召唤阵 + 月牙爪斩
                    Effect(Shape.SummonCircle,pos,V.zero,38,green,.58f);
                    Effect(Shape.ClawCross,p,dir,40,ice,.46f);
                    Area(p,32,5,.55f*attack,0,false);
                    Pet(card,8);Pet(card,8);
                    break;
                case 9: // 翡翠针巢：蚀毒法阵 + 翠毒冲击波
                    Effect(Shape.SummonCircle,pos,V.zero,40,violet,.60f);
                    Shock(p,44,green,.50f);
                    Area(p,37,5,.18f*spell,1,false);
                    for(int i=0;i<3;i++)Pet(card,6);
                    break;
                case 10: // 裂隙扑袭：裂隙突刺光轨 + 猩红交叉撕裂
                    Hit(Closest(p,18),.55f*attack,green);
                    Effect(Shape.Beam,pos,p-pos,5.5f,violet,.32f);
                    Effect(Shape.ClawCross,p,dir,48,red,.52f);
                    Area(p,40,6,1.2f*attack,1,false);
                    shake=Mathf.Max(shake,.32f); hitStop=Mathf.Max(hitStop,.034f);
                    break;
                case 11: // 星痕短爪：迅疾星痕裂斩
                    Effect(Shape.ClawCross,p,dir,40,gold,.46f);
                    Area(p,28,3,.8f*attack,1,false);
                    break;
                case 12: // 霜翅针阵：巨型冰晶雪花法阵（清晰独一轮廓）
                    Effect(Shape.FrostNova,p,dir,56,ice,.64f);
                    Area(p,47,8,.9f*attack,2,false);
                    shake=Mathf.Max(shake,.28f); hitStop=Mathf.Max(hitStop,.032f);
                    break;
                case 13: // 沿途拾金：鎏金聚宝光环
                    goldBuff=7;
                    Effect(Shape.GoldAura,pos,V.zero,44,gold,.68f);
                    break;
            }
        }
        void Pet(int kind,float ttl) {
            if(pets.Count>=12)pets.RemoveAt(0);
            pets.Add(new Companion{id=next++,kind=kind,p=pos,ttl=ttl,cd=.18f});
        }
        void Allies(float dt) {
            for(int i=pets.Count-1;i>=0;i--){
                var pet=pets[i];pet.ttl-=dt;pet.cd-=dt;
                if(pet.ttl<=0){pets.RemoveAt(i);continue;}
                var m=Closest(pet.p,200);
                V destination=pet.kind==8 && m!=null?m.p+Unit(pet.id)*10:pos+Unit(pet.id*2.4f+time*1.9f)*22;
                V moveDelta=destination-pet.p;
                if(moveDelta.sqrMagnitude>1f) pet.dir=moveDelta.normalized;
                pet.p=V.MoveTowards(pet.p,destination,dt*136);
                if(m==null || pet.cd>0 || V.Distance(pet.p,m.p)>(pet.kind==8?75:138))continue;
                pet.cd=pet.kind==8?1:1.25f;
                V shot=m.p-pet.p;
                if(shot.sqrMagnitude>1f) pet.dir=shot.normalized;
                Effect(Shape.Beam,pet.p,shot,2,green,.14f);
                Hit(m,(pet.kind==8?.22f*attack:pet.kind==5?.3f*spell:.15f*spell)*(run.Talent(2)?1.25f:1)*(Spirit>=3?1.35f:1),green);
            }
        }
    }
}

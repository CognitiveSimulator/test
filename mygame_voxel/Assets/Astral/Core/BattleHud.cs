using UnityEngine;
namespace Astral {
    public sealed partial class VaultGame {
        void Hud(){
            var b=battle;var p=run.pack;
            var cam=b.CameraPos;
            foreach(var m in b.mobs){
                if(m.hp>=m.max || m.hp<=0)continue;
                float sx=m.p.x-cam.x, sy=m.p.y-cam.y;
                if(sx<-24 || sx>664 || sy<-24 || sy>384) continue;
                Bar((int)sx-9,(int)sy-(m==b.boss?32:18),18,3,m.hp/m.max,pink);
            }
            float px=b.pos.x-cam.x, py=b.pos.y-cam.y;
            if(b.shield>0)Bar((int)px-12,(int)py+18,24,3,b.shield/b.ShieldCap,aqua);
            foreach(var n in b.numbers){
                float sx=n.p.x-cam.x, sy=n.p.y-cam.y;
                if(sx<-30 || sx>670 || sy<-20 || sy>380) continue;
                float alpha=Mathf.Clamp01(n.duration*4);
                var c=n.tint;c.a=alpha;
                Txt(sx-19,sy-11,40,14,n.text,9,C(0x0b0e22,alpha),true);
                Txt(sx-20,sy-12,40,14,n.text,9,c,true);
            }
            float sinceCast=b.time-b.castTime;
            if(b.lastCard>=0 && sinceCast>=0 && sinceCast<.82f){
                float u=sinceCast/.82f;
                float alpha=Mathf.Clamp01((1-u)*2.4f);
                Color ct=b.lastCard<2?aqua:b.lastCard>=8?C(0x76ffcb):gold;
                ct.a=alpha;
                float rise=u*14;
                string tag="✦ "+Expedition.Cards[b.lastCard];
                Txt(px-49,py-29-rise,100,14,tag,8.5f,C(0x080c1e,alpha*.92f),true);
                Txt(px-50,py-30-rise,100,14,tag,8.5f,ct,true);
            }
            Panel(9,9,157,36,shade,edge);Icon(30,15,14,14);
            Left(33,12,75,14,Expedition.Heroes[run.hero]+"   "+Mathf.CeilToInt(run.health)+" / "+run.MaxHp,8.5f,snow,true);
            Icon(22,120,12,13);Left(136,12,27,14,Mathf.RoundToInt(b.shield).ToString(),8.5f,aqua,true);
            Bar(16,28,143,7,run.health/run.MaxHp,C(0xe45567));Bar(16,36,143,4,b.shield/b.ShieldCap,C(0x52bed8));
            Panel(226,8,188,33,shade,edge);
            Left(235,11,92,14,"第 "+run.stage.ToString("00")+" 关    /    "+run.last,9,accent,true);
            Txt(307,11,99,14,b.boss==null?"击杀    "+b.count+" / "+run.Goal:"守门者    "+Mathf.CeilToInt(b.boss.hp),9,snow,true,TextAnchor.MiddleRight);
            Bar(234,28,172,7,b.boss==null?(float)b.count/run.Goal:b.boss.hp/b.boss.max,b.boss==null?accent:pink);
            Panel(418,9,54,18,shade,edge,1);
            Txt(418,9,54,18,"怪物 "+b.mobs.Count,8,C(0xffc98b),true);
            Panel(475,9,66,23,shade,edge);Icon(23,481,13,15);Left(500,9,39,23,p.gold.ToString(),9,gold,true);
            if(Button(546,9,39,23,"×"+rate,false,10))rate=rate%3+1;
            if(Button(590,9,40,23,"暂停",false,9))pause=true;
            Txt(480,35,148,14,Clock(run.elapsed)+"     DPS  "+Mathf.RoundToInt(b.stageDamage/Mathf.Max(1,b.time)),8,snow,true,TextAnchor.MiddleRight);
            DrawMinimap(564,51,66,40,b,cam);
            if(Button(9,319,69,28,"      背包",false,9))showBag=true;
            Icon(24,15,324,17);
            if(Button(554,319,76,28,pilot?"自动走位  T":"手动走位  T",pilot,8.5f))SwitchPilot();
            if(b.gate==1 || b.gate==2) {
                bool summon=b.gate==2;
                string action=summon?"召唤首领":"进入传送门";
                if(Button(250,48,140,23,b.Near?"F    "+action:"返回中央法阵  ·  "+action,b.Near,8.5f,b.Near)){
                    b.Interact();Resolve();return;
                }
                if(!b.Near){
                    var d=(Battle.Center-b.pos).normalized;
                    for(int k=3;k<7;k++){var point=b.pos-cam+d*(k*8);Gem(point.x,point.y,2,summon?pink:aqua);}
                }
            }else if(b.time<4) {
                Panel(235,48,170,18,shade,edge);Txt(236,48,168,18,"WASD 移动    ·    T 切换自动走位",8.2f,fog);
            }
            float start=320-b.slots.Count*37;
            Stack(start-49,b.waiting.Count,"抽牌",aqua);Stack(start+b.slots.Count*74+4,b.discard.Count,"弃牌",purple);
            for(int i=0;i<b.slots.Count;i++){
                var s=b.slots[i];float x=start+i*74,y=308-(s.glow>0?s.glow*10:0);
                Color tint=s.card<2?fog:s.card>=8?aqua:gold;
                bool full=s.energy>=s.Cost;
                Panel(x,y,70,43,C(0x101d33,.97f),full?gold:s.glow>0?snow:edge);
                Icon(cardArt[s.card],x+5,y+4,15);
                Left(x+22,y+4,46,15,Expedition.Cards[s.card],8.5f,tint,true);
                Left(x+6,y+20,27,11,"#"+(s.index+1),8,fog,true);
                Txt(x+27,y+20,37,11,(int)s.energy+" / "+s.Cost,8,full?gold:snow,true,TextAnchor.MiddleRight);
                Bar(x+5,y+33,60,6,s.energy/s.Cost,full?gold:C(0x65d8ef));
                if(Over(x,y,70,43))Tip(Expedition.Effects[s.card]);
            }
            if(b.lastCard>=0 && sinceCast>=0 && sinceCast<.82f){
                float u=Mathf.Clamp01(sinceCast/.62f);
                float fx=Mathf.Lerp(start+34,start+b.slots.Count*74+20,u);
                if(sinceCast<.62f) Icon(cardArt[b.lastCard],fx,295-Mathf.Sin(u*Mathf.PI)*20,13);
                float ba=Mathf.Clamp01((.82f-sinceCast)*2.6f);
                Color bc=b.lastCard<2?aqua:b.lastCard>=8?C(0x6ff8c8):gold;
                Panel(260,283,120,19,C(0x0b152a,.92f*ba),C(bc.r>.9f?0xffd788:0x69e5d5,ba),1);
                Icon(cardArt[b.lastCard],265,286,13);
                Left(281,283,95,19,"释放  "+Expedition.Cards[b.lastCard],8.2f,new Color(bc.r,bc.g,bc.b,ba),true);
            }
        }
        void DrawMinimap(float x,float y,float w,float h,Battle b,Vector2 cam){
            Panel(x,y,w,h,C(0x081022,.82f),edge,1);
            float ix=x+3,iy=y+3,iw=w-6,ih=h-6;
            float sx=iw/Battle.MapWidth, sy=ih/Battle.MapHeight;
            // Viewport rectangle inside the full world map
            float vx=ix+cam.x*sx, vy=iy+cam.y*sy, vw=WorldFrame.ViewWidth*sx, vh=WorldFrame.ViewHeight*sy;
            Fill(vx,vy,vw,1,C(0x69e5d5,.55f));Fill(vx,vy+vh-1,vw,1,C(0x69e5d5,.55f));
            Fill(vx,vy,1,vh,C(0x69e5d5,.55f));Fill(vx+vw-1,vy,1,vh,C(0x69e5d5,.55f));
            // Center star-gate marker
            float gx=ix+Battle.Center.x*sx, gy=iy+Battle.Center.y*sy;
            Color gc=b.gate==1?aqua:b.gate==2?gold:b.gate==3?pink:C(0x6882a8,.7f);
            Fill(gx-1.5f,gy-1.5f,3,3,gc);
            // Enemies
            int step=b.mobs.Count>90?b.mobs.Count/90:1;
            for(int i=0;i<b.mobs.Count;i+=step){
                var m=b.mobs[i];
                float mx=ix+m.p.x*sx, my=iy+m.p.y*sy;
                if(m==b.boss) Fill(mx-2,my-2,4,4,pink);
                else Fill(mx-.5f,my-.5f,1.5f,1.5f,C(0xff6b72,.85f));
            }
            // Player
            float px=ix+b.pos.x*sx, py=iy+b.pos.y*sy;
            Fill(px-1.5f,py-1.5f,3,3,snow);
        }
        void Stack(float x,int n,string name,Color c){
            Panel(x+2,316,40,32,ink,edge);Panel(x,313,40,32,shade,c);
            Txt(x,315,40,15,n.ToString(),10,c,true);Txt(x,329,40,14,name,8,fog,true);
        }
        void Tip(string s) {
            if(!paint)return;
            float x=Mathf.Clamp(cursor.x-90,8,413),y=Mathf.Max(8,cursor.y-32);
            Panel(x,y,218,24,ink,edge);Txt(x+3,y,212,24,s,8.5f,snow);
        }
        void PauseMenu(){
            Darken();
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            Panel(193,50,254,274,shade,accent);
            Txt(210,64,220,26,"远征暂停",17,snow,true);
            Txt(206,96,228,18,"第 "+run.stage+" 关   ·   "+Clock(run.elapsed)+"   ·   累计击杀 "+run.kills,9,fog);
            if(Button(218,126,204,28,"继续远征",true,11))pause=false;
            if(Button(218,162,98,23,"操作说明"))help=true;
            if(Button(324,162,98,23,muted?"开启音效":"关闭音效"))SwitchMute();
            if(Button(218,193,204,24,"返回选角")){Hall();return;}
            Txt(201,225,238,16,run.stage==1 && mode==ScreenMode.Play?"首关尚未结束，返回将放弃本次进度":"返回后可从最近一次过关时继续。",8.5f,fog);
            Txt(212,244,216,14,"ESC   /   返回",8,accent,true);
            DrawTestMobCap(200,268);
            Txt(206,294,228,14,"当前场内小怪 "+(battle==null?0:battle.mobs.Count-(battle.boss!=null?1:0))+" / "+(battle==null?(Battle.MobCapOverride>0?Battle.MobCapOverride:12):battle.MobCap),7.8f,fog);
#else
            Panel(193,60,254,242,shade,accent);
            Txt(210,74,220,26,"远征暂停",17,snow,true);
            Txt(206,107,228,18,"第 "+run.stage+" 关   ·   "+Clock(run.elapsed)+"   ·   累计击杀 "+run.kills,9,fog);
            if(Button(218,139,204,28,"继续远征",true,11))pause=false;
            if(Button(218,177,98,23,"操作说明"))help=true;
            if(Button(324,177,98,23,muted?"开启音效":"关闭音效"))SwitchMute();
            if(Button(218,209,204,24,"返回选角")){Hall();return;}
            Txt(201,245,238,16,run.stage==1 && mode==ScreenMode.Play?"首关尚未结束，返回将放弃本次进度":"返回后可从最近一次过关时继续。",8.5f,fog);
            Txt(212,265,216,14,"ESC   /   返回",8,accent,true);
#endif
        }
        void Report(){
            bool won=mode==ScreenMode.Won;Darken();Panel(146,51,348,258,shade,won?gold:edge);
            Icon(won?31:22,305,63,30);
            Txt(158,95,324,31,won?"星门已启":"远征落幕",20,won?gold:snow,true);
            Txt(157,130,326,17,Expedition.Titles[run.hero]+" · "+Expedition.Heroes[run.hero]+"    /    第 "+run.stage+" 关    /    "+Clock(run.elapsed),9,fog);
            Rule(180,157,280,edge);
            string[] names={"击杀","技能释放","总伤害"};
            int[] values={run.kills,run.casts,run.damage};
            for(int k=0;k<3;k++){Txt(170+k*100,171,100,14,names[k],8.5f,fog,true);Txt(170+k*100,186,100,23,values[k].ToString(),14,accent,true);}
            Txt(161,219,318,16,"技能牌  "+run.deck.Count+"     ·     激活槽位  "+run.pack.Slots+"     ·     金币  "+run.pack.gold,9,snow);
            if(Button(177,253,133,29,"返回选角")){Hall();return;}
            if(Button(330,253,133,29,"再来一局",true,11)){selected=run.hero;links=run.souls;length=run.last;difficulty=run.difficulty;Launch();}
        }
        void BagOverlay(){
            Darken();Panel(120,37,400,286,shade,accent);
            Left(143,52,290,23,"当前构筑    /    第 "+run.stage+" 关",13,snow,true);
            if(Button(455,52,46,21,"关闭"))showBag=false;
            DrawGrid(144,91,19,true);
            Left(317,84,194,19,"已装配技能    "+run.deck.Count,10,accent,true);
            for(int i=0;i<run.deck.Count && i<20;i++){
                int card=run.deck[i];float x=317+i%2*86,y=108+i/2*15;
                Icon(cardArt[card],x,y,13);Left(x+17,y,67,14,Expedition.Cards[card],8,snow);
            }
            Left(143,260,348,17,run.pack.Summary,8.5f,aqua);
            Left(143,281,348,17,"击杀扩格  "+run.pack.progress+"/"+run.pack.Threshold+"    ·    可扩 "+run.pack.pending+" 格    ·    战斗暂停中",8.5f,fog);
        }
    }
}

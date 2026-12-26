using UnityEngine;
namespace Astral {
    public sealed partial class VaultGame {
        void Hud(){
            var b=battle;var p=run.pack;
            var cam=b.CameraPos;
            bool dense=b.mobs.Count>42;
            foreach(var m in b.mobs){
                if(m.hp>=m.max || m.hp<=0)continue;
                if(dense && m!=b.boss && m.hp/m.max>.75f)continue;
                float sx=m.p.x-cam.x, sy=m.p.y-cam.y;
                if(sx<-28 || sx>668 || sy<-28 || sy>388) continue;
                if(m==b.boss) Bar((int)sx-18,(int)sy-34,36,4.5f,m.hp/m.max,pink);
                else Bar((int)sx-8,(int)sy-17,16,2.8f,m.hp/m.max,pink);
            }
            float px=b.pos.x-cam.x, py=b.pos.y-cam.y;
            if(b.shield>0)Bar((int)px-12,(int)py+18,24,3,b.shield/b.ShieldCap,aqua);
            foreach(var n in b.numbers){
                float sx=n.p.x-cam.x, sy=n.p.y-cam.y;
                if(sx<-30 || sx>670 || sy<-20 || sy>380) continue;
                float alpha=Mathf.Clamp01(n.duration*3.6f);
                var c=n.tint;c.a=alpha;
                bool big=n.text.Length>=3 || n.text.StartsWith("−") || n.text=="闪避";
                float sz=big?9.6f:8.2f;
                Txt(sx-21,sy-11,44,14,n.text,sz,C(0x060916,alpha*.92f),true);
                Txt(sx-22,sy-12,44,14,n.text,sz,c,true);
            }

            // ---- Top-Left: Hero Vitals Card ----
            Panel(10,8,172,38,shade,edge,2,true);
            Icon(30,16,12,13);
            LeftS(32,11,82,14,Expedition.Heroes[run.hero]+"  "+Mathf.CeilToInt(run.health)+" / "+run.MaxHp,8.4f,snow,true);
            Icon(22,130,12,12);
            LeftS(145,11,32,14,Mathf.RoundToInt(b.shield).ToString(),8.4f,aqua,true);
            Bar(17,27,158,7,run.health/run.MaxHp,C(0xe25365),true);
            Bar(17,36,158,4,b.shield/b.ShieldCap,C(0x52c4e0));

            // ---- Top-Center: Stage Progress / Boss Health Banner ----
            bool hasBoss=b.boss!=null;
            Panel(204,8,232,36,shade,hasBoss?pink:edge,2,true);
            if(hasBoss){
                Fill(210,9,220,1.5f,pink);
                LeftS(213,11,112,14,"第 "+run.stage.ToString("00")+" 关 · 深渊守门者",8.5f,pink,true);
                TxtS(330,11,98,14,Mathf.CeilToInt(b.boss.hp)+" / "+Mathf.CeilToInt(b.boss.max),8.5f,snow,true,TextAnchor.MiddleRight);
                Bar(213,27,214,8,b.boss.hp/b.boss.max,pink,true);
            }else{
                LeftS(213,11,88,14,"第 "+run.stage.ToString("00")+" / "+run.last+" 关",8.8f,accent,true);
                TxtS(304,11,78,14,"击杀 "+b.count+" / "+run.Goal,8.5f,snow,true,TextAnchor.MiddleRight);
                Badge(388,11,40,13,"怪 "+b.mobs.Count,C(0xffcf94),C(0x19253d),C(0x546888),7.2f);
                Bar(213,28,214,7,(float)b.count/run.Goal,accent,true);
            }

            // ---- Top-Right: Unified Controls + Compact Telemetry Strip ----
            Panel(458,8,68,22,shade,edge,2);Icon(23,464,12,14);LeftS(482,8,40,22,p.gold.ToString(),9,gold,true);
            if(Button(531,8,38,22,"×"+rate,rate>1,9.5f))rate=rate%3+1;
            if(Button(574,8,56,22,"暂停",false,8.5f))pause=true;
            Color fpsCol=fps>=50?aqua:fps>=30?gold:pink;
            Panel(458,33,172,15,C(0x081022,.82f),edgeSoft,0);
            Left(464,33,96,15,Clock(run.elapsed)+"  ·  DPS "+Mathf.RoundToInt(b.stageDamage/Mathf.Max(1,b.time)),7.4f,fog,true);
            Txt(564,33,61,15,hasBoss?("怪 "+b.mobs.Count+" · "+fps+"F"):(fps+" FPS"),7.4f,fpsCol,true,TextAnchor.MiddleRight);
            DrawMinimap(556,51,74,44,b,cam);

            // ---- Portal / Boss Summon Callout or Early Control Hint ----
            if(b.gate==1 || b.gate==2) {
                bool summon=b.gate==2;
                string action=summon?"召唤守门者":"进入传送门";
                if(Button(236,50,168,23,b.Near?"[ F ]   "+action:"返回中央法阵 · "+action,b.Near,8.5f,b.Near)){
                    b.Interact();Resolve();return;
                }
                if(!b.Near){
                    var d=(Battle.Center-b.pos).normalized;
                    for(int k=3;k<7;k++){var point=b.pos-cam+d*(k*8);Gem(point.x,point.y,2,summon?pink:aqua);}
                }
            }else if(b.time<4) {
                Panel(225,50,190,17,C(0x091122,.86f),edgeSoft,1);
                Txt(226,50,188,17,"WASD 移动   ·   T 自动走位   ·   X 倍速",7.8f,fog);
            }

            // ---- Bottom Corner Utility Buttons ----
            if(Button(10,318,84,30,"",false,8.8f))showBag=true;
            Icon(24,15,324,16);
            LeftS(35,318,28,30,"背包",8.8f,Over(10,318,84,30)?accent:snow,true);
            KeyCap(66,326,22,13,"Tab",6.4f);

            if(Button(542,318,88,30,"",pilot,8.5f))SwitchPilot();
            Left(551,318,56,30,pilot?"自动走位":"手动走位",8.5f,pilot?ink:Over(542,318,88,30)?accent:snow,true);
            KeyCap(610,326,14,13,"T",6.6f);

            // ---- Bottom Center: Skill Deck & Auto-Rotation Slots ----
            float slotW=72, stepW=76;
            float start=320-b.slots.Count*stepW*.5f;
            Stack(start-48,b.waiting.Count,"抽牌",aqua);
            Stack(start+b.slots.Count*stepW+4,b.discard.Count,"弃牌",purple);
            for(int i=0;i<b.slots.Count;i++){
                var s=b.slots[i];float x=start+i*stepW, y=306-(s.glow>0?s.glow*11:0);
                Color tint=s.card<2?fog:s.card>=8?aqua:gold;
                bool full=s.energy>=s.Cost;
                Panel(x,y,slotW,44,C(0x0e1a30,.96f),full?gold:s.glow>0?snow:edge,2);
                Fill(x+3,y+1,slotW-6,2,tint);
                Icon(cardArt[s.card],x+5,y+6,15);
                LeftS(x+22,y+6,47,15,Expedition.Cards[s.card],8.2f,snow,true);
                Left(x+6,y+22,22,11,"#"+(s.index+1),7.5f,fog,true);
                Txt(x+26,y+22,40,11,(int)s.energy+" / "+s.Cost,7.6f,full?gold:snow,true,TextAnchor.MiddleRight);
                Bar(x+5,y+34,slotW-10,6,s.energy/s.Cost,full?gold:tint);
                if(Over(x,y,slotW,44))Tip(Expedition.Effects[s.card]);
            }

            // Sleek single cast toast above slots (replaces noisy duplicate overhead text on hero!)
            float sinceCast=b.time-b.castTime;
            if(b.lastCard>=0 && sinceCast>=0 && sinceCast<.78f){
                float u=Mathf.Clamp01(sinceCast/.56f);
                float fx=Mathf.Lerp(start+36,start+b.slots.Count*stepW+20,u);
                if(sinceCast<.56f) Icon(cardArt[b.lastCard],fx,293-Mathf.Sin(u*Mathf.PI)*16,12);
                float ba=Mathf.Clamp01((.78f-sinceCast)*2.8f);
                Color bc=b.lastCard<2?aqua:b.lastCard>=8?C(0x6ff8c8):gold;
                Panel(258,283,124,18,C(0x0a1326,.92f*ba),new Color(bc.r,bc.g,bc.b,ba),1);
                Icon(cardArt[b.lastCard],264,285,13);
                Left(280,283,98,18,"释放  "+Expedition.Cards[b.lastCard],8f,new Color(bc.r,bc.g,bc.b,ba),true);
            }
        }
        void DrawMinimap(float x,float y,float w,float h,Battle b,Vector2 cam){
            Panel(x,y,w,h,C(0x070e1f,.86f),edge,1);
            float ix=x+3,iy=y+3,iw=w-6,ih=h-6;
            // Faint cardinal crosshairs
            Fill(ix,iy+ih*.5f,iw,1,C(0x283d5e,.32f));
            Fill(ix+iw*.5f,iy,1,ih,C(0x283d5e,.32f));
            float sx=iw/Battle.MapWidth, sy=ih/Battle.MapHeight;
            // Viewport rectangle inside full world map
            float vx=ix+cam.x*sx, vy=iy+cam.y*sy, vw=WorldFrame.ViewWidth*sx, vh=WorldFrame.ViewHeight*sy;
            Fill(vx,vy,vw,1,C(0x69e5d5,.6f));Fill(vx,vy+vh-1,vw,1,C(0x69e5d5,.6f));
            Fill(vx,vy,1,vh,C(0x69e5d5,.6f));Fill(vx+vw-1,vy,1,vh,C(0x69e5d5,.6f));
            // Center star-gate marker
            float gx=ix+Battle.Center.x*sx, gy=iy+Battle.Center.y*sy;
            Color gc=b.gate==1?aqua:b.gate==2?gold:b.gate==3?pink:C(0x6882a8,.75f);
            Gem(gx,gy,2,gc);
            // Enemies
            int step=b.mobs.Count>90?b.mobs.Count/90:1;
            for(int i=0;i<b.mobs.Count;i+=step){
                var m=b.mobs[i];
                float mx=ix+m.p.x*sx, my=iy+m.p.y*sy;
                if(m==b.boss) Gem(mx,my,2.5f,pink);
                else Fill(mx-.5f,my-.5f,1.5f,1.5f,C(0xff6b72,.82f));
            }
            // Player
            float px=ix+b.pos.x*sx, py=iy+b.pos.y*sy;
            Fill(px-1.5f,py-1.5f,3,3,snow);
        }
        void Stack(float x,int n,string name,Color c){
            Panel(x+2,315,42,33,ink,edgeSoft,0);
            Panel(x,312,42,33,shade,c,1);
            TxtS(x,314,42,16,n.ToString(),10.5f,c,true);
            Txt(x,329,42,14,name,7.8f,fog,true);
        }
        void Tip(string s) {
            if(!paint)return;
            float x=Mathf.Clamp(cursor.x-105,8,408),y=Mathf.Max(8,cursor.y-30);
            Panel(x,y,224,23,C(0x070d1d,.96f),accent,2);
            Txt(x+4,y,216,23,s,8.2f,snow);
        }
        void PauseMenu(){
            Darken();
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            Panel(188,46,264,278,shade,accent,3,true);
            TxtS(204,58,232,24,"远 征 暂 停",16,snow,true);
            Rule(220,86,200,accent);
            Txt(200,93,240,16,"第 "+run.stage+" 关  ·  "+Clock(run.elapsed)+"  ·  击杀 "+run.kills,8.6f,fog);
            if(Button(214,118,212,28,"继续远征",true,11))pause=false;
            if(Button(214,154,102,23,"操作说明"))help=true;
            if(Button(324,154,102,23,muted?"开启音效":"关闭音效"))SwitchMute();
            if(Button(214,185,212,24,"返回选角")){Hall();return;}
            Txt(196,217,248,16,run.stage==1 && mode==ScreenMode.Play?"首关尚未结束，返回将放弃本次进度":"返回后可从最近一次过关时继续。",8.2f,fog);
            Txt(208,236,224,14,"ESC  /  空格 继续",7.8f,accent,true);
            DrawTestMobCap(202,262);
            Txt(202,288,236,14,"当前场内小怪 "+(battle==null?0:battle.mobs.Count-(battle.boss!=null?1:0))+" / "+(battle==null?(Battle.MobCapOverride>0?Battle.MobCapOverride:12):battle.MobCap),7.6f,fog);
#else
            Panel(188,58,264,244,shade,accent,3,true);
            TxtS(204,70,232,24,"远 征 暂 停",16,snow,true);
            Rule(220,98,200,accent);
            Txt(200,106,240,16,"第 "+run.stage+" 关  ·  "+Clock(run.elapsed)+"  ·  击杀 "+run.kills,8.6f,fog);
            if(Button(214,132,212,28,"继续远征",true,11))pause=false;
            if(Button(214,168,102,23,"操作说明"))help=true;
            if(Button(324,168,102,23,muted?"开启音效":"关闭音效"))SwitchMute();
            if(Button(214,199,212,24,"返回选角")){Hall();return;}
            Txt(196,232,248,16,run.stage==1 && mode==ScreenMode.Play?"首关尚未结束，返回将放弃本次进度":"返回后可从最近一次过关时继续。",8.2f,fog);
            Txt(208,252,224,14,"ESC  /  空格 继续",7.8f,accent,true);
#endif
        }
        void Report(){
            bool won=mode==ScreenMode.Won;Darken();
            Panel(142,46,356,268,shade,won?gold:edge,3,true);
            Icon(won?31:22,305,58,30);
            TxtS(156,92,328,28,won?"星 门 已 启":"远 征 落 幕",19,won?gold:snow,true);
            Txt(156,124,328,16,Expedition.Titles[run.hero]+" · "+Expedition.Heroes[run.hero]+"   /   第 "+run.stage+" 关   /   "+Clock(run.elapsed),8.6f,fog);
            Rule(178,148,284,won?gold:edge);
            string[] names={"累计击杀","技能释放","总计伤害"};
            int[] values={run.kills,run.casts,run.damage};
            for(int k=0;k<3;k++){
                float cx=164+k*106;
                Panel(cx,160,98,46,cardBg,edgeSoft,1);
                Txt(cx,165,98,14,names[k],8f,fog,true);
                TxtS(cx,180,98,22,values[k].ToString(),13.5f,won?gold:accent,true);
            }
            Panel(164,214,310,24,C(0x0d172c,.92f),edgeSoft,0);
            Txt(164,214,310,24,"技能牌 "+run.deck.Count+"   ·   激活槽位 "+run.pack.Slots+"   ·   金币 "+run.pack.gold,8.6f,snow);
            if(Button(176,252,134,30,"返回选角")){Hall();return;}
            if(Button(330,252,134,30,"再来一局",true,11)){selected=run.hero;links=run.souls;length=run.last;difficulty=run.difficulty;Launch();}
        }
        void BagOverlay(){
            Darken();Panel(114,34,412,292,shade,accent,3,true);
            LeftS(136,46,290,22,"当前构筑   /   第 "+run.stage+" 关",12.5f,snow,true);
            if(Button(460,47,48,20,"关闭"))showBag=false;
            Rule(136,73,368,edge);
            Panel(134,82,164,172,cardBg,edgeSoft,1);
            DrawGrid(140,88,19,true);
            Panel(306,82,200,172,cardBg,edgeSoft,1);
            LeftS(316,88,180,17,"已装配技能   "+run.deck.Count,9.5f,accent,true);
            for(int i=0;i<run.deck.Count && i<20;i++){
                int card=run.deck[i];float x=316+i%2*92,y=109+i/2*14;
                Icon(cardArt[card],x,y,12);Left(x+15,y,74,13,Expedition.Cards[card],7.8f,snow);
            }
            Panel(134,262,372,46,C(0x0d172c,.92f),edgeSoft,1);
            Left(144,267,352,16,run.pack.Summary,8.4f,aqua,true);
            Left(144,286,352,16,"击杀扩格 "+run.pack.progress+" / "+run.pack.Threshold+"   ·   可扩 "+run.pack.pending+" 格   ·   战斗暂停中",8.2f,fog);
        }
    }
}

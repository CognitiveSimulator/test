using UnityEngine;

namespace Astral {
    public sealed partial class VaultGame {
        int hovered=-1;
        void DrawGrid(int l,int t,int size,bool readOnly){
            var bag=run.pack;
            float gap=readOnly?4:14;
            for(int j=0;j<8;j++)for(int i=0;i<8;i++){
                float x=l+i*size,y=t+j*size+(j>=6?gap:0);
                bool open=j>=6 || bag.open[j*8+i],plus=!readOnly && bag.CanExpand(i,j);
                var it=bag.At(i,j);
                bool focus=Over(x,y,size,size);
                Color cellBg=open?(j>=6?C(0x192338):C(0x23334e)):plus?C(0x1b3d42):C(0x0d1527);
                Fill(x,y,size-1,size-1,cellBg);
                if(open) Fill(x,y,size-1,1,C(0x7aa4cc,.12f));
                if(!open) {
                    if(plus){
                        Fill(x,y,size-1,1,C(0x69e5d5,.38f));
                        Txt(x,y,size,size,"+",12.5f,aqua,true);
                        if(Tap(x,y,size,size)){if(hand==null)bag.Expand(i,j);else Notice("请先按 Esc 放回物品");}
                    }
                    else Gem(x+size/2,y+size/2,1,C(0x2a3750));
                }
                if(focus){
                    if(it!=null)hovered=it.kind;
                    if(!readOnly && open){
                        bool fit=hand!=null;
                        int pw=fit && turn?hand.Length:1,ph=fit && !turn?hand.Length:1;
                        Fill(x,y,size*pw-1,size*ph-1,C(0x83eadd,.26f));
                        if(Tap(x,y,size,size)){
                            if(hand==null){if(it!=null){hand=it;turn=it.rotated;}}
                            else if(it!=null && it!=hand && it.kind==hand.kind && Pack.IsGem(it.kind)){
                                if(bag.Fuse(it,hand))hand=null;else Notice("该宝石已满级");
                            }else if(bag.Move(hand,i,j,turn))hand=null;
                            else Notice("位置不可用，请检查占格和最后一把武器");
                        }
                    }
                }
            }
            foreach(var item in bag.items){
                float x=l+item.x*size,y=t+item.y*size+(item.y>=6?gap:0),w=item.W*size-1,h=item.H*size-1;
                Color rim=item==hand?gold:Pack.IsGem(item.kind)?purple:item.Module?aqua:item.Weapon?C(0x8bb5dc):edge;
                Panel(x,y,w,h,item==hand?C(0x573d25):C(0x1a2c44),rim,1);
                int ic=readOnly?14:17;Icon(item.kind,x+(w-ic)/2,y+(h-ic)/2,ic);
                if(bag.Stars(item)>0)Gem(x+w-3.5f,y+3.5f,2,gold);
                if(item.Level>1)TxtS(x+1,y+h-10,11,10,item.Level.ToString(),7,gold,true);
            }
        }
        void Workshop(){
            Darken();var bag=run.pack;hovered=-1;
            Panel(22,12,596,336,shade,edge,3,true);

            // ---- Top Header ----
            LeftS(40,20,120,22,"星港整备",15,snow,true);
            Badge(118,23,116,17,"第 "+run.stage+" 关已过  /  "+run.last+" 关",accent,cardBg,edgeSoft,8.2f);
            Panel(364,20,96,22,cardBg,edgeSoft,1);
            Icon(30,371,24,13);LeftS(389,20,68,22,Mathf.CeilToInt(Mathf.Min(run.health,run.MaxHp))+" / "+run.MaxHp,8.6f,snow,true);
            Panel(466,20,70,22,cardBg,edgeSoft,1);
            Icon(23,472,24,14);LeftS(490,20,44,22,bag.gold.ToString(),9.2f,gold,true);
            if(Button(542,20,58,22,"菜单"))pause=true;
            Fill(38,48,564,1,edgeSoft);

            // ---- Left Sub-Panel: Backpack Grid ----
            Panel(38,55,194,224,cardBg,edgeSoft,1);
            LeftS(46,59,102,16,"背包 · "+bag.Slots+" 槽",8.8f,snow,true);
            Txt(136,59,88,16,"可扩 "+bag.pending+" 格 ("+bag.progress+"/"+bag.Threshold+")",7.5f,aqua,true,TextAnchor.MiddleRight);
            DrawGrid(46,80,22,false);
            Left(46,213,178,13,"暂存区  ·  暂不生效",7.5f,fog);

            // ---- Middle Sub-Panel: Gem Sockets & Item Controls ----
            Panel(238,55,92,224,cardBg,edgeSoft,1);
            LeftS(246,59,76,16,"星石回路",8.8f,snow,true);
            for(int i=0;i<3;i++){
                var g=bag.gems[i];int y=80+i*44;
                Panel(244,y,80,38,C(0x142238),g.kind<0?edgeSoft:purple,1);
                if(g.kind<0)Txt(245,y,78,38,"＋  槽 "+(i+1),8.2f,fog,true);
                else {
                    Icon(g.kind,249,y+10,17);
                    LeftS(270,y+4,50,15,Pack.Names[g.kind].Replace("晶石",""),8.5f,snow,true);
                    Left(270,y+19,50,14,"Lv. "+g.Level,7.8f,purple,true);
                }
                if(Over(244,y,80,38) && g.kind>=0)hovered=g.kind;
                if(Tap(244,y,80,38)){
                    if(hand!=null){if(bag.Socket(hand,i))hand=null;else Notice("请选择晶石，或用同类晶石融合");}
                    else if(g.kind>=0){if(!bag.RemoveGem(i))Notice("摘除需要一把摘星钳和一个空格");}
                    else Notice("先点选背包中的晶石，再点空槽");
                }
            }
            if(Button(244,217,80,24,"旋转   R",false,8,hand!=null))turn=!turn;
            if(Button(244,247,80,24,"出售  +"+bag.SellPrice(hand),false,8,hand!=null)){
                if(bag.Sell(hand))hand=null;else Notice("至少保留一把已装备的武器");
            }

            // ---- Right Sub-Panel: Star Merchant Shop & Build Summary ----
            Panel(336,55,266,224,cardBg,edgeSoft,1);
            LeftS(346,59,98,16,"星商货箱",9.2f,snow,true);
            if(Button(506,58,88,19,"刷新  −"+Pack.RefreshCost+"金",false,7.8f,hand==null)){
                if(!bag.Refresh(false))Notice("金币不足或全部商品已锁定");
            }
            for(int j=0;j<4;j++){
                int y=82+j*34,k=bag.offers[j];
                Panel(344,y,250,30,C(0x14223a),bag.locked[j]?gold:edgeSoft,1);
                if(k<0){Txt(344,y,250,30,"已售出",8,fog);continue;}
                if(Over(344,y,250,30))hovered=k;
                Color catCol=k<=3?C(0x8bb5dc):Pack.IsGem(k)?purple:k>=7 && k<=9?aqua:gold;
                Fill(346,y+4,2,22,catCol);
                Icon(k,352,y+5,19);
                LeftS(376,y+1,116,15,Pack.Names[k],8.6f,snow,true);
                Left(376,y+15,116,13,(k<=3?"武器":Pack.IsGem(k)?"晶石":k>=7 && k<=9?"槽位模块":"饰品工具")+"  ·  "+Pack.Prices[k]+" 金",7.6f,gold);
                if(Button(494,y+5,44,20,bag.locked[j]?"解锁":"锁定",bag.locked[j],7.8f))bag.locked[j]=!bag.locked[j];
                if(Button(543,y+5,45,20,"购买",false,7.8f,hand==null)){
                    if(!bag.Buy(j))Notice("金币不足或背包没有空位");
                }
            }
            Panel(344,221,250,51,C(0x0c1528,.94f),edgeSoft,0);
            Left(351,224,236,15,bag.Summary,7.8f,aqua,true);
            Left(351,239,236,15,string.IsNullOrEmpty(bag.Bonds)?"镶嵌晶石可激活羁绊":bag.Bonds,7.8f,purple);
            Left(351,254,236,15,"技能牌 "+run.deck.Count+"   ·   击杀 "+run.kills+"   ·   "+Clock(run.elapsed),7.6f,fog);

            // ---- Bottom Inspector & Stage Launch Bar ----
            if(hand!=null)hovered=hand.kind;
            Panel(38,286,336,48,C(0x0c1528,.95f),hovered>=0?gold:edgeSoft,1);
            if(hovered>=0) Icon(hovered,46,298,22);
            float tx=hovered>=0?74:48;
            LeftS(tx,291,hovered>=0?294:320,17,hovered<0?"点击物品拿取，再点格子放置  ·  右键/R 旋转":Pack.Names[hovered]+"   "+Pack.Desc[hovered],8.3f,hovered<0?snow:gold,true);
            Left(tx,310,hovered>=0?294:320,16,hand==null?"点击 ＋ 扩格  /  同款晶石可融合  /  金点表示星标生效":"手持 "+Pack.Names[hand.kind]+"  ("+(turn?hand.Length+"×1":"1×"+hand.Length)+")  ·  Esc 放回",7.8f,fog);

            bool hasUnclaimed=!run.claimed || !run.eventDone;
            if(Button(382,296,94,28,hasUnclaimed?"战利品  Tab":"战利品已领",false,8.4f,hasUnclaimed)){showingLoot=true;hand=null;}
            if(Button(484,296,118,28,"进入第 "+(run.stage+1)+" 关  ›",true,9.8f))Next();
        }
        void Loot(){
            Darken();Panel(78,60,484,238,shade,accent,3,true);
            bool eventTime=run.claimed && !run.eventDone;
            TxtS(92,72,456,24,eventTime?"秘 境 铭 刻":"选 择 技 能 牌",15.5f,snow,true);
            Txt(96,99,448,16,eventTime?"选择一项持续至本局结束的祝福":"第 "+run.stage+" 关战利品   ·   新技能将加入自动轮转队列",8.6f,fog);
            Rule(128,120,384,eventTime?purple:accent);
            if(run.claimed && run.eventDone){
                TxtS(120,154,400,30,"本关战利品已全部领取",11,aqua,true);
                if(Button(238,228,164,28,"返回整备",true))showingLoot=false;
                return;
            }
            for(int j=0;j<3;j++){
                int id=run.choice[j],x=96+j*152;
                bool hot=Over(x,132,144,104);
                Color rim=eventTime?purple:id>=8?aqua:gold;
                Panel(x,132,144,104,hot?cardHi:cardBg,hot?snow:rim,2,true);
                Fill(x+4,133,136,2.5f,rim);
                // Framed icon medallion
                Panel(x+56,143,32,32,C(0x0b1428,.95f),new Color(rim.r,rim.g,rim.b,.65f),1);
                Icon(eventTime?new[]{2,30,23}[j]:cardArt[id],x+60,147,24);
                TxtS(x+4,178,136,18,eventTime?new[]{"锐刃印","不屈印","商旅印"}[j]:Expedition.Cards[id],10.8f,snow,true);
                Badge(x+26,197,92,14,eventTime?"秘境祝福":(id>=8?"灵契":"星盾")+"  ·  "+Expedition.Costs[id]+" 能",rim,C(0x0c1528),new Color(rim.r,rim.g,rim.b,.5f),7.4f);
                Txt(x+4,214,136,17,eventTime?new[]{"武器伤害 +18%","生命上限 +25 并恢复","立即获得 45 金币"}[j]:Expedition.Effects[id],7.8f,fog);
                if(Tap(x,132,144,104)){
                    if(eventTime){
                        if(j==0)run.engraving|=1;
                        if(j==1){run.engraving|=2;run.health=Mathf.Min(run.MaxHp,run.health+25);}
                        if(j==2)run.pack.gold+=45;
                        run.eventDone=true;
                    }else run.Reward(j);
                    showingLoot=!run.eventDone;return;
                }
            }
            if(Button(124,252,190,26,"先整理背包   Tab"))showingLoot=false;
            if(!eventTime && Button(326,252,190,26,"跳过   +12 金币")){run.Reward(-1);showingLoot=!run.eventDone;}
        }
    }
}

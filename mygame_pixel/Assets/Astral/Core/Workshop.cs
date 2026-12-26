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
                Fill(x,y,size-1,size-1,open?j>=6?C(0x1e2840):C(0x293853):plus?C(0x214346):C(0x10192c));
                if(!open) {
                    if(plus){Txt(x,y,size,size,"+",13,aqua,true);if(Tap(x,y,size,size)){if(hand==null)bag.Expand(i,j);else Notice("请先按 Esc 放回物品");}}
                    else Gem(x+size/2,y+size/2,1,C(0x303b52));
                }
                if(focus){
                    if(it!=null)hovered=it.kind;
                    if(!readOnly && open){
                        bool fit=hand!=null;
                        int pw=fit && turn?hand.Length:1,ph=fit && !turn?hand.Length:1;
                        Fill(x,y,size*pw-1,size*ph-1,C(0x83eadd,.24f));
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
                Panel(x,y,w,h,item==hand?C(0x614429):C(0x1d3047),rim,1);
                int ic=readOnly?14:17;Icon(item.kind,x+(w-ic)/2,y+(h-ic)/2,ic);
                if(bag.Stars(item)>0)Gem(x+w-3,y+3,2,gold);
                if(item.Level>1)Txt(x,y+h-10,10,10,item.Level.ToString(),7,gold,true);
            }
        }
        void Workshop(){
            Darken();var bag=run.pack;hovered=-1;
            Panel(25,14,590,332,shade,edge);
            Left(44,23,159,23,"星港整备",15,snow,true);
            Left(137,24,158,22,"第 "+run.stage+" 关已过    /    "+run.last+" 关",9,accent,true);
            Icon(30,384,29,13);Left(402,24,78,22,Mathf.CeilToInt(Mathf.Min(run.health,run.MaxHp))+" / "+run.MaxHp,9,snow,true);
            Icon(23,470,28,15);Left(489,24,48,22,bag.gold.ToString(),10,gold,true);
            if(Button(544,24,51,22,"菜单"))pause=true;
            Fill(44,52,551,1,edge);
            Left(45,58,105,17,"背包    "+bag.Slots+" 个技能槽",9,snow,true);
            Left(151,58,153,17,"可扩 "+bag.pending+" 格   ·   "+bag.progress+" / "+bag.Threshold,8,aqua);
            DrawGrid(45,81,23,false);
            Left(45,219,189,14,"暂存区    /    暂不生效",8,fog);
            Left(242,58,89,17,"星石回路",9,snow,true);
            for(int i=0;i<3;i++){
                var g=bag.gems[i];int y=81+i*46;
                Panel(241,y,80,40,C(0x18283c),g.kind<0?edge:purple);
                if(g.kind<0)Txt(242,y,78,40,"＋  槽 "+(i+1),8.5f,fog,true);
                else {Icon(g.kind,246,y+10,18);Left(269,y+4,50,16,Pack.Names[g.kind].Replace("晶石",""),9,snow,true);
                    Left(269,y+19,50,16,"Lv. "+g.Level,8,purple);}
                if(Over(241,y,80,40) && g.kind>=0)hovered=g.kind;
                if(Tap(241,y,80,40)){
                    if(hand!=null){if(bag.Socket(hand,i))hand=null;else Notice("请选择晶石，或用同类晶石融合");}
                    else if(g.kind>=0){if(!bag.RemoveGem(i))Notice("摘除需要一把摘星钳和一个空格");}
                    else Notice("先点选背包中的晶石，再点空槽");
                }
            }
            if(Button(241,222,80,24,"旋转   R",false,8,hand!=null))turn=!turn;
            if(Button(241,253,80,24,"出售  +"+bag.SellPrice(hand),false,8,hand!=null)){
                if(bag.Sell(hand))hand=null;else Notice("至少保留一把已装备的武器");
            }
            Fill(335,64,1,214,edge);Left(351,58,98,17,"星商货箱",10,snow,true);
            if(Button(503,57,91,20,"刷新   −"+Pack.RefreshCost+" 金",false,8,hand==null)){
                if(!bag.Refresh(false))Notice("金币不足或全部商品已锁定");
            }
            for(int j=0;j<4;j++){
                int y=83+j*36,k=bag.offers[j];
                Panel(350,y,245,32,C(0x17253d),bag.locked[j]?gold:C(0x34445d),1);
                if(k<0){Txt(350,y,245,32,"已售出",8,fog);continue;}
                if(Over(350,y,245,32))hovered=k;
                Icon(k,357,y+6,19);Left(382,y+1,117,16,Pack.Names[k],9,snow,true);
                Left(382,y+16,112,13,(k<=3?"武器":Pack.IsGem(k)?"晶石":k>=7 && k<=9?"槽位模块":"饰品与工具")+"   ·   "+Pack.Prices[k]+" 金",8,gold);
                if(Button(491,y+6,44,20,bag.locked[j]?"解锁":"锁定",false,8))bag.locked[j]=!bag.locked[j];
                if(Button(541,y+6,47,20,"购买",false,8,hand==null)){
                    if(!bag.Buy(j))Notice("金币不足或背包没有空位");
                }
            }
            Left(351,229,241,16,bag.Summary,8,aqua);
            Left(351,246,241,16,string.IsNullOrEmpty(bag.Bonds)?"镶嵌晶石可激活羁绊":bag.Bonds,8,purple);
            Left(351,263,241,16,"技能牌  "+run.deck.Count+"    ·    已击杀  "+run.kills+"    ·    "+Clock(run.elapsed),8.2f,fog);
            Fill(44,286,551,1,edge);
            if(hand!=null)hovered=hand.kind;
            Left(45,293,328,17,hovered<0?"点击物品拿取，再点格子放置    ·    右键旋转":Pack.Names[hovered]+"   "+Pack.Desc[hovered],8.5f,hovered<0?snow:gold,true);
            Left(45,311,332,16,hand==null?"点击 ＋ 扩格    /    同款晶石可融合    /    金色标记表示星标生效":"手持 "+Pack.Names[hand.kind]+"    "+(turn?hand.Length+"×1":"1×"+hand.Length)+"    ·    Esc 放回",8.2f,fog);
            if(Button(381,298,90,28,run.claimed && run.eventDone?"已领取":"战利品  Tab",false,8.5f,!run.claimed || !run.eventDone)){showingLoot=true;hand=null;}
            if(Button(481,298,113,28,"进入第 "+(run.stage+1)+" 关   ›",true,10))Next();
        }
        void Loot(){
            Darken();Panel(83,68,474,224,shade,accent);
            bool eventTime=run.claimed && !run.eventDone;
            Txt(96,81,448,25,eventTime?"秘境铭刻":"选择一张技能牌",16,snow,true);
            Txt(100,110,440,17,eventTime?"选择一项持续至本局结束的祝福":"第 "+run.stage+" 关战利品    ·    新技能将加入自动轮转队列",9,fog);
            if(run.claimed && run.eventDone){
                Txt(120,150,400,30,"本关战利品已全部领取",11,aqua,true);
                if(Button(238,223,164,28,"返回整备",true))showingLoot=false;
                return;
            }
            for(int j=0;j<3;j++){
                int id=run.choice[j],x=102+j*148;
                bool hot=Over(x,137,140,95);
                Color rim=eventTime?purple:id>=8?aqua:gold;
                Panel(x,137,140,95,hot?C(0x293e57):C(0x16233a),hot?snow:rim);
                Icon(eventTime?new[]{2,30,23}[j]:cardArt[id],x+58,145,24);
                Txt(x+4,170,132,18,eventTime?new[]{"锐刃印","不屈印","商旅印"}[j]:Expedition.Cards[id],11,snow,true);
                Txt(x+3,189,134,16,eventTime?"秘境祝福":(id>=8?"灵契":"星盾")+"    /    "+Expedition.Costs[id]+" 能量",8.2f,rim,true);
                Txt(x+2,207,136,17,eventTime?new[]{"武器伤害 +18%","生命上限 +25，并恢复 25","立即获得 45 金币"}[j]:Expedition.Effects[id],8,fog);
                if(Tap(x,137,140,95)){
                    if(eventTime){
                        if(j==0)run.engraving|=1;
                        if(j==1){run.engraving|=2;run.health=Mathf.Min(run.MaxHp,run.health+25);}
                        if(j==2)run.pack.gold+=45;
                        run.eventDone=true;
                    }else run.Reward(j);
                    showingLoot=!run.eventDone;return;
                }
            }
            if(Button(126,248,187,25,"先整理背包    Tab"))showingLoot=false;
            if(!eventTime && Button(327,248,187,25,"跳过    +12 金币")){run.Reward(-1);showingLoot=!run.eventDone;}
        }
    }
}

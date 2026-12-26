using System;
using UnityEngine;
using V=UnityEngine.Vector2;
namespace Astral {
    public sealed partial class VaultGame {
        static Color C(int rgb,float alpha=1) => new Color(((rgb>>16)&255)/255f,((rgb>>8)&255)/255f,(rgb&255)/255f,alpha);
        static readonly Color ink=C(0x080d1c), shade=C(0x0b1326,.94f), cardBg=C(0x111e38,.96f), cardHi=C(0x192c4e,.96f);
        static readonly Color snow=C(0xf5f2e8), fog=C(0xb7cbe2), gold=C(0xffd788), aqua=C(0x69e5d5), pink=C(0xff7e88), edge=C(0x3c5478), edgeSoft=C(0x273957), purple=C(0xc9a9ff);
        static readonly Color[] accents={C(0x8ce8ff),C(0x86f1c4),C(0xffbb75)};
        Color accent => pixel?gold:aqua;
        Color sheen => pixel?C(0xffeec4,.12f):C(0xd9f8ff,.14f);
        float scale,ox,oy;
        bool paint,clicked,blocked;
        V cursor;
        Font font;
        bool osFont;
        GUIStyle label;
        Texture2D icons;
        static readonly int[] cardArt={2,22,21,30,22,29,31,5,26,27,3,3,28,23};
        Rect Space(float x,float y,float w,float h) {
            float l=Mathf.Round(ox+x*scale),t=Mathf.Round(oy+y*scale);
            return new Rect(l,t,Mathf.Round(ox+(x+w)*scale)-l,Mathf.Round(oy+(y+h)*scale)-t);
        }
        void Fill(float x,float y,float w,float h,Color c) {
            if(!paint || w<=0 || h<=0)return;
            GUI.color=c;GUI.DrawTexture(Space(x,y,w,h),Texture2D.whiteTexture);
        }
        void Txt(float x,float y,float w,float h,string s,float sz,Color c,bool bold=false,TextAnchor a=TextAnchor.MiddleCenter){
            if(!paint || string.IsNullOrEmpty(s))return;
            GUI.color=Color.white;label.normal.textColor=c;label.fontSize=Mathf.RoundToInt(sz*scale);
            label.fontStyle=bold?FontStyle.Bold:FontStyle.Normal;label.alignment=a;
            GUI.Label(Space(x,y,w,h),s,label);
        }
        void TxtS(float x,float y,float w,float h,string s,float sz,Color c,bool bold=true,TextAnchor a=TextAnchor.MiddleCenter){
            if(!paint || string.IsNullOrEmpty(s))return;
            Txt(x+1,y+1,w,h,s,sz,C(0x040814,.86f*c.a),bold,a);
            Txt(x,y,w,h,s,sz,c,bold,a);
        }
        void Left(float x,float y,float w,float h,string s,float sz,Color c,bool bold=false)=>Txt(x,y,w,h,s,sz,c,bold,TextAnchor.MiddleLeft);
        void LeftS(float x,float y,float w,float h,string s,float sz,Color c,bool bold=true)=>TxtS(x,y,w,h,s,sz,c,bold,TextAnchor.MiddleLeft);
        void Icon(int id,float x,float y,float size){
            if(!paint || icons==null || id<0)return;
            GUI.color=Color.white;
            GUI.DrawTextureWithTexCoords(Space(x,y,size,size),icons,new Rect((id%8)/8f,1-(id/8+1)/4f,1f/8,1f/4));
        }
        void Gem(float x,float y,float r,Color color){
            for(int i=0;i<r;i++){float w=r-i;Fill(x-w,y-i,w*2,1,color);if(i!=0)Fill(x-w,y+i,w*2,1,color);}
        }
        void Rule(float x,float y,float width,Color color){
            Fill(x,y,width,1,new Color(color.r,color.g,color.b,color.a*.55f));
            Fill(x+width*.2f,y,width*.6f,1,color);
            Gem(x+width/2,y,3,color);Gem(x+width/2,y,1,ink);
        }
        void Panel(float x,float y,float w,float h,Color bg,Color border,int depth=2,bool ornate=false) {
            if(!paint)return;
            if(depth>0) Fill(x+2,y+depth,w-4,h,C(0x030714,.72f));
            Fill(x+2,y,w-4,h,border);Fill(x,y+2,w,h-4,border);
            Fill(x+2,y+1,w-4,h-2,bg);Fill(x+1,y+2,w-2,h-4,bg);
            // Crisp inner top sheen & subtle bottom depth rim
            if(h>=12){
                Fill(x+3,y+1,w-6,1,sheen);
                Fill(x+3,y+h-2,w-6,1,C(0x030714,.32f));
            }
            if(ornate && w>=48 && h>=26){
                // Subtle corner filigree ticks for RPG modal / showcase craft
                Color tick=new Color(border.r,border.g,border.b,Mathf.Min(1f,border.a+.15f));
                Fill(x+3,y+3,4,1,tick); Fill(x+3,y+3,1,4,tick);
                Fill(x+w-7,y+3,4,1,tick); Fill(x+w-4,y+3,1,4,tick);
                Fill(x+3,y+h-4,4,1,tick); Fill(x+3,y+h-7,1,4,tick);
                Fill(x+w-7,y+h-4,4,1,tick); Fill(x+w-4,y+h-7,1,4,tick);
            }
        }
        void Badge(float x,float y,float w,float h,string s,Color fg,Color bg,Color border,float sz=7.2f){
            Panel(x,y,w,h,bg,border,0);
            Txt(x,y,w,h,s,sz,fg,true);
        }
        void KeyCap(float x,float y,float w,float h,string s,float sz=7f){
            Panel(x,y,w,h,C(0x16243d,.95f),C(0x526d94),1);
            Fill(x+2,y+h-2,w-4,1,C(0x050a16,.55f));
            Txt(x,y,w,h-1,s,sz,accent,true);
        }
        bool Over(float x,float y,float w,float h)=>!blocked && cursor.x>=x && cursor.x<x+w && cursor.y>=y && cursor.y<y+h;
        bool Tap(float x,float y,float w,float h){
            if(!clicked || !Over(x,y,w,h))return false;
            clicked=false;Event.current.Use();Sound(1);return true;
        }
        bool Button(float x,float y,float w,float h,string s,bool primary=false,float size=9,bool enabled=true){
            bool hover=enabled && Over(x,y,w,h);
            Color bg=primary?(hover?snow:accent):(hover?C(0x283e5e):C(0x16243d));
            Color bd=!enabled?C(0x293954):primary?snow:hover?accent:edge;
            Panel(x,y,w,h,enabled?bg:C(0x111a2c),bd,primary?3:2);
            if(primary && enabled){
                Fill(x+3,y+1,w-6,1,C(0xffffff,.45f));
                Fill(x+3,y+h-3,w-6,2,pixel?C(0xd28938):C(0x299a91));
            }else if(hover && enabled){
                Fill(x+3,y+1,w-6,1,new Color(accent.r,accent.g,accent.b,.35f));
            }
            if(primary) Txt(x,y,w,h-1,s,size,!enabled?C(0x8396b0):ink,true);
            else TxtS(x,y,w,h-1,s,size,!enabled?C(0x7c90ac):hover?accent:snow,true);
            return enabled && Tap(x,y,w,h);
        }
        void Bar(float x,float y,float w,float h,float progress,Color color,bool ticks=false) {
            if(!paint)return;
            float p=Mathf.Clamp01(progress);
            Fill(x,y,w,h,C(0x060b18,.95f));
            Fill(x,y,w,1,C(0x223452,.6f));
            Fill(x,y+h-1,w,1,C(0x2c4266,.45f));
            float innerW=Mathf.Max(0,w-2), innerH=Mathf.Max(1,h-2);
            float n=innerW*p;
            if(n>.5f){
                Fill(x+1,y+1,n,innerH,color);
                if(innerH>=3) Fill(x+1,y+1,n,1,C(0xffffff,.34f));
                if(innerH>=5) Fill(x+1,y+h-2,n,1,C(0x050914,.28f));
                if(p>.03f && p<.99f && n>=3) Fill(x+n-1,y+1,2,innerH,C(0xffffff,.48f));
            }
            if(ticks && innerW>=40){
                for(int k=1;k<4;k++) Fill(x+1+innerW*(k*.25f),y+1,1,innerH,C(0x050914,.32f));
            }
        }
        static string Clock(float n)=>((int)n/60).ToString("00")+":"+((int)n%60).ToString("00");
        void OnGUI(){
            var e=Event.current;
            paint=e.type==EventType.Repaint;
            if(!paint && e.type!=EventType.MouseDown)return;
            if(label==null){
                font=Resources.Load<Font>("AstralFont");
                if(font==null){
                    font=Font.CreateDynamicFontFromOSFont(new[]{"Microsoft YaHei UI","Microsoft YaHei","SimHei","Noto Sans CJK SC","Arial"},24);
                    osFont=true;
                }
                label=new GUIStyle(GUI.skin.label){font=font,padding=new RectOffset(),margin=new RectOffset(),wordWrap=false,clipping=TextClipping.Clip,richText=false};
                icons=Resources.Load<Texture2D>("StarPixel/Icons");
                if(icons!=null)icons.filterMode=FilterMode.Point;
            }
            scale=Mathf.Min(Screen.width/640f,Screen.height/360f);
            ox=(Screen.width-640*scale)/2;oy=(Screen.height-360*scale)/2;
            cursor=(e.mousePosition-new V(ox,oy))/scale;clicked=e.type==EventType.MouseDown && e.button==0 && capture==null;
            if(paint){
                var prev=GUI.matrix;
                GUI.matrix=Matrix4x4.TRS(new Vector3(ox,oy,0),Quaternion.identity,new Vector3(scale,scale,1));
                stage.Paint(visual);GUI.matrix=prev;GUI.color=Color.white;
                if(ox>0){Fill(-ox/scale,0,ox/scale,360,ink);Fill(640,0,ox/scale,360,ink);}
                if(oy>0){Fill(0,-oy/scale,640,oy/scale,ink);Fill(0,360,640,oy/scale,ink);}
            }
            blocked=pause || showBag || help || overwrite;
            switch(mode){
                case ScreenMode.Hall: Lobby();break;
                case ScreenMode.Play: Hud();break;
                case ScreenMode.Rest:
                    blocked|=showingLoot;Workshop();blocked=pause || help;if(showingLoot && !pause)Loot();break;
                default: Report();break;
            }
            blocked=false;
            if(showBag && !pause)BagOverlay();
            if(pause){blocked=help;PauseMenu();blocked=false;}
            if(overwrite)ConfirmNew();
            if(help)Guide();
            if(Time.unscaledTime<noticeUntil) {
                Panel(155,326,330,24,ink,gold,2,true);TxtS(158,326,324,24,status,9,gold,true);
            }
            // Subtle unobtrusive FPS pill (Play mode integrates FPS into top-right telemetry strip)
            if(mode!=ScreenMode.Play) DrawFps(584,6);
            GUI.color=Color.white;
        }
        void DrawFps(float x,float y){
            Color c=fps>=50?aqua:fps>=30?gold:pink;
            Panel(x,y,48,15,C(0x091122,.78f),edgeSoft,0);
            Txt(x,y,48,15,fps+" FPS",7.2f,c,true);
        }
        void Lobby(){
            // Smooth dark gradient scrim behind the left command column
            for(int i=0;i<34;i++) Fill(i*8.5f,0,9,360,C(0x070d1e,.78f*(1-i/34f)));
            int x=28, colW=196;
            Gem(x+6,26,4,accent);Gem(x+6,26,1.5f,ink);
            Left(x+17,18,195,16,pixel?"A S T R A L   V A U L T   /   P I X E L":"A S T R A L   V A U L T   /   V O X E L",6.8f,accent,true);
            string title="星界秘匣";
            for(int i=0;i<4;i++){
                string letter=title[i].ToString();float dx=x-2+46*i;
                Txt(dx+1.5f,39.5f,44,52,letter,38,C(0x0c0e24,.95f),true);
                Txt(dx,37.5f,44,52,letter,38,pixel?C(0x9a5574):C(0x23758c),true);
                Txt(dx,35.5f,44,52,letter,38,i<2?snow:accent,true);
            }
            Rule(x,96,colW,edge);
            LeftS(x,104,132,14,"选择代行者",9.5f,snow,true);
            Txt(x+148,104,48,14,"0"+(selected+1)+" / 03",8f,fog,true,TextAnchor.MiddleRight);
            for(int i=0;i<3;i++){
                float l=x+i*67;bool on=selected==i;
                bool hot=Over(l,122,62,30);
                Panel(l,122,62,30,on?C(0x1f3652,.97f):hot?C(0x192a44,.95f):cardBg,on?accents[i]:hot?snow:edgeSoft,on?2:1);
                if(on) Fill(l+4,123,54,2,accents[i]);
                Icon(i,l+5,129,16);TxtS(l+23,122,34,30,Expedition.Heroes[i],9.5f,on?accents[i]:snow,true);
                if(Tap(l,122,62,30)){selected=i;links&=~(1<<selected);}
            }
            // Dedicated Hero Overview Card (replaces floating raw text)
            Panel(x,158,colW,39,C(0x0d172c,.92f),edgeSoft,1);
            Fill(x+2,160,2,35,accents[selected]);
            LeftS(x+9,161,116,15,Pack.Names[selected],8.8f,accents[selected],true);
            Badge(x+136,162,53,13,selected==2?"近战挥砍":selected==0?"穿透远射":"连锁弹射",accents[selected],C(0x162642),new Color(accents[selected].r,accents[selected].g,accents[selected].b,.55f),7f);
            Left(x+9,179,182,14,Expedition.Gifts[selected],7.6f,fog);

            LeftS(x,204,46,20,"双魂印",8.8f,snow,true);
            int z=0;
            for(int i=0;i<3;i++)if(i!=selected) {
                bool on=(links&(1<<i))!=0;
                if(Button(x+50+z*75,204,71,20,(on?"◆ ":"＋ ")+Expedition.Heroes[i],on,8))links^=1<<i;
                z++;
            }
            if(Button(x,230,95,21,length==10?"短程 · 10 关":"远征 · 15 关",false,8.2f))length=length==10?15:10;
            if(Button(x+101,230,95,21,new[]{"难度 · 普通","难度 · 困难","难度 · 深渊"}[difficulty],false,8.2f))difficulty=(difficulty+1)%3;
            if(Button(x,258,colW,32,saved!=null?"继续远征  ·  第 "+saved.stage+" 关":"启 程    ›",true,12.5f)){
                if(saved!=null)Resume();else Launch();
            }
            if(saved!=null){
                if(Button(x,296,62,20,"新游戏",false,8))Launch();
                if(Button(x+67,296,62,20,muted?"音效 · 关":"音效 · 开",false,8))SwitchMute();
                if(Button(x+134,296,62,20,"操作说明",false,8))help=true;
            }else{
                if(Button(x,296,95,20,"操作说明",false,8.2f))help=true;
                if(Button(x+101,296,95,20,muted?"音效 · 关":"音效 · 开",false,8.2f))SwitchMute();
            }
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            DrawTestMobCap(x,332);
#endif
            // Refined Hero Pedestal Showcase Plaque
            Panel(366,284,158,38,shade,new Color(accents[selected].r,accents[selected].g,accents[selected].b,.65f),2,true);
            Fill(376,285,138,1.5f,accents[selected]);
            Gem(377,303,3,accents[selected]);Gem(513,303,3,accents[selected]);
            Txt(382,288,126,13,Expedition.Titles[selected],7.8f,accents[selected],true);
            TxtS(382,301,126,17,Expedition.Heroes[selected],11.5f,snow,true);
#if !UNITY_WEBGL || UNITY_EDITOR
            if(Button(584,332,46,18,"退出",false,8))Application.Quit();
#endif
        }
        void Darken()=>Fill(0,0,640,360,C(0x040814,.76f));
        void Guide(){
            Darken();Panel(104,40,432,280,shade,accent,3,true);
            TxtS(120,52,400,22,"远 征 指 南",15,snow,true);
            Rule(140,78,360,accent);
            string[,] keys={
                {"WASD / 方向","移动角色，武器自动锁定射程内最近敌人"},
                {"T","切换自动走位 / 手动走位"},
                {"X","循环切换 1× / 2× / 3× 战斗倍速"},
                {"空格 / Esc","暂停战斗、返回上级或放回手持物品"},
                {"Tab","战斗中查看构筑；整备期展开或收起战利品"},
                {"F","达标后回到中央法阵进入传送门或召唤守门者"},
                {"R / 右键","整备期旋转手持物品，点选相邻 ＋ 格扩容"},
                {"构筑规则","命中为全部技能槽充能；晶石需嵌进回路槽生效"}
            };
            for(int i=0;i<keys.GetLength(0);i++){
                float ry=88+i*22;
                KeyCap(122,ry+1,72,17,keys[i,0],7.2f);
                Left(202,ry,318,19,keys[i,1],8.5f,i<4?snow:fog);
            }
            if(Button(256,278,128,26,"知道了",true,10))help=false;
        }
        void ConfirmNew(){
            Darken();Panel(166,112,308,132,shade,gold,3,true);
            TxtS(176,126,288,22,"开始新的远征？",14,snow,true);
            Rule(206,152,228,gold);
            Txt(176,160,288,20,"当前关卡的自动存档将被替换。",9.5f,fog);
            if(Button(190,198,120,26,"保留存档"))overwrite=false;
            if(Button(330,198,120,26,"重新启程",true))Launch();
        }
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
        void DrawTestMobCap(float x,float y){
            int cap=Battle.MobCapOverride;
            string value=cap==0?"默认":cap.ToString();
            Panel(x,y,236,20,C(0x10192d,.94f),C(0x9a7138),1);
            Left(x+6,y,62,20,"测试·怪上限",7.2f,gold,true);
            if(Button(x+68,y+2,24,16,"-10",false,7f))AdjustTestMobCap(-10);
            if(Button(x+94,y+2,16,16,"-",false,8f))AdjustTestMobCap(-1);
            if(Button(x+112,y+2,44,16,value,cap>0,7.2f))SetTestMobCap(0);
            if(Button(x+158,y+2,16,16,"+",false,8f))AdjustTestMobCap(1);
            if(Button(x+176,y+2,24,16,"+10",false,7f))AdjustTestMobCap(10);
            if(Button(x+202,y+2,28,16,"+50",false,7f))AdjustTestMobCap(50);
            if(Over(x+112,y+2,44,16))Tip(cap==0?"测试功能：可无限增加小怪上限，正式版隐藏":"当前上限 "+cap+" 只（点击恢复默认）");
        }
#endif
    }
}

using System;
using UnityEngine;
using V=UnityEngine.Vector2;
namespace Astral {
    public sealed partial class VaultGame {
        static Color C(int rgb,float alpha=1) => new Color(((rgb>>16)&255)/255f,((rgb>>8)&255)/255f,(rgb&255)/255f,alpha);
        static readonly Color ink=C(0x0b1022), shade=C(0x090f20,.94f), snow=C(0xf5f2e8), fog=C(0xc8daee), gold=C(0xffd788), aqua=C(0x69e5d5), pink=C(0xff878c), edge=C(0x4b6082), purple=C(0xc9a9ff);
        static readonly Color[] accents={C(0x8ce8ff),C(0x86f1c4),C(0xffbb75)};
        Color accent => pixel?gold:aqua;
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
        void Left(float x,float y,float w,float h,string s,float sz,Color c,bool bold=false)=>Txt(x,y,w,h,s,sz,c,bold,TextAnchor.MiddleLeft);
        void Icon(int id,float x,float y,float size){
            if(!paint || icons==null || id<0)return;
            GUI.color=Color.white;
            GUI.DrawTextureWithTexCoords(Space(x,y,size,size),icons,new Rect((id%8)/8f,1-(id/8+1)/4f,1f/8,1f/4));
        }
        void Gem(float x,float y,float r,Color color){
            for(int i=0;i<r;i++){float w=r-i;Fill(x-w,y-i,w*2,1,color);if(i!=0)Fill(x-w,y+i,w*2,1,color);}
        }
        void Rule(float x,float y,float width,Color color){
            Fill(x,y,width,1,color);Gem(x+width/2,y,3,color);Gem(x+width/2,y,1,ink);
        }
        void Panel(float x,float y,float w,float h,Color bg,Color border,int depth=2) {
            if(!paint)return;
            Fill(x+2,y+depth,w-4,h,C(0x050a19,.74f));
            Fill(x+2,y,w-4,h,border);Fill(x,y+2,w,h-4,border);
            Fill(x+2,y+1,w-4,h-2,bg);Fill(x+1,y+2,w-2,h-4,bg);
            if(!pixel && depth>1) {Fill(x+3,y+1,w-6,1,C(0xe7ffff,.17f));Fill(x+2,y+h-3,w-4,2,C(0x030e21,.22f));}
        }
        bool Over(float x,float y,float w,float h)=>!blocked && cursor.x>=x && cursor.x<x+w && cursor.y>=y && cursor.y<y+h;
        bool Tap(float x,float y,float w,float h){
            if(!clicked || !Over(x,y,w,h))return false;
            clicked=false;Event.current.Use();Sound(1);return true;
        }
        bool Button(float x,float y,float w,float h,string s,bool primary=false,float size=9,bool enabled=true){
            bool hover=enabled && Over(x,y,w,h);
            Color bg=primary?(hover?snow:accent):(hover?C(0x314764):C(0x192840));
            Panel(x,y,w,h,enabled?bg:C(0x161f32),!enabled?C(0x324666):primary?snow:hover?accent:edge,primary?3:2);
            if(primary && enabled){Fill(x+3,y+h-3,w-6,2,pixel?C(0xdf9948):C(0x31a79d));}
            Txt(x,y,w,h-1,s,size,!enabled?C(0x95a8c2):primary?ink:hover?accent:snow,true);
            return enabled && Tap(x,y,w,h);
        }
        void Bar(float x,float y,float w,float h,float progress,Color color) {
            Fill(x,y,w,h,C(0x090e21));float n=(w-2)*Mathf.Clamp01(progress);
            Fill(x+1,y+1,n,h-2,color);if(h>=5)Fill(x+1,y+1,n,1,C(0xfffaff,.38f));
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
                Panel(155,326,330,24,ink,gold);Txt(158,326,324,24,status,9,gold,true);
            }
            if(mode==ScreenMode.Play)DrawFps(170,9);
            else if(mode==ScreenMode.Rest)DrawFps(318,25);
            else DrawFps(578,10);
            GUI.color=Color.white;
        }
        void DrawFps(float x,float y){
            Color c=fps>=50?aqua:fps>=30?gold:pink;
            Panel(x,y,52,18,shade,edge,1);
            Txt(x,y,52,18,"FPS "+fps,8,c,true);
        }
        void Lobby(){
            for(int i=0;i<32;i++) Fill(i*9,0,9,360,C(0x080f23,.68f*(1-i/32f)));
            int x=32;
            Gem(39,30,5,accent);Gem(39,30,2,ink);
            Left(51,21,193,18,pixel?"A S T R A L   V A U L T     /     P I X E L":"A S T R A L   V A U L T     /     V O X E L",7,accent,true);
            string title="星界秘匣";
            for(int i=0;i<4;i++){
                string letter=title[i].ToString();float dx=x-3+45*i;
                Txt(dx+1,43,44,54,letter,39,C(0x12112f),true);
                Txt(dx,41,44,54,letter,39,pixel?C(0x975272):C(0x27758b),true);
                Txt(dx,39,44,54,letter,39,i<2?snow:accent,true);
            }
            Fill(x,103,184,1,C(0x53647e));Gem(x+88,103,4,accent);Gem(x+88,103,2,ink);
            Left(x,113,142,15,"选择代行者",10,snow,true);
            Txt(x+138,113,45,15,"0"+(selected+1)+" / 03",8.5f,fog,true);
            for(int i=0;i<3;i++){
                float l=x+i*63;bool on=selected==i;
                bool hot=Over(l,133,57,30);
                Panel(l,133,57,30,on?C(0x233d54):shade,on?accents[i]:hot?snow:edge);
                Icon(i,l+4,140,16);Txt(l+21,133,31,30,Expedition.Heroes[i],10,on?accents[i]:snow,true);
                if(on)Fill(l+5,161,47,1,accents[i]);
                if(Tap(l,133,57,30)){selected=i;links&=~(1<<selected);}
            }
            Left(x,170,228,15,Pack.Names[selected]+"   ·   "+(selected==2?"近战挥砍":selected==0?"穿透远射":"连锁弹射"),9,accents[selected],true);
            Left(x,185,252,14,Expedition.Gifts[selected],8.5f,fog);
            Left(x,207,46,20,"双魂印",9,snow,true);
            int z=0;
            for(int i=0;i<3;i++)if(i!=selected) {
                bool on=(links&(1<<i))!=0;
                if(Button(x+49+z*69,207,64,20,(on?"◆ ":"＋ ")+Expedition.Heroes[i],on,8))links^=1<<i;
                z++;
            }
            if(Button(x,234,88,21,length==10?"短程  ·  10 关":"远征  ·  15 关",false,8.5f))length=length==10?15:10;
            if(Button(x+95,234,88,21,new[]{"难度  ·  普通","难度  ·  困难","难度  ·  深渊"}[difficulty],false,8.5f))difficulty=(difficulty+1)%3;
            if(Button(x,265,183,31,saved!=null?"继续远征   ·   第 "+saved.stage+" 关已过":"启 程     ›",true,13)){
                if(saved!=null)Resume();else Launch();
            }
            if(saved!=null){if(Button(x,305,88,20,"新游戏",false,8.5f))Launch();}
            else if(Button(x,305,88,20,"操作说明",false,8.5f))help=true;
            if(Button(x+95,305,88,20,muted?"音效  ·  关":"音效  ·  开",false,8.5f))SwitchMute();
            if(saved!=null && Button(225,305,55,20,"帮助",false,8))help=true;
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            DrawTestMobCap(x,331);
#endif
            Panel(370,277,150,35,shade,C(0x625b67));
            Gem(379,294,3,accents[selected]);Gem(511,294,3,accents[selected]);
            Txt(382,280,126,14,Expedition.Titles[selected],8,accents[selected]);
            Txt(382,293,126,16,Expedition.Heroes[selected],11,snow,true);
#if !UNITY_WEBGL || UNITY_EDITOR
            if(Button(581,332,45,17,"退出",false,8))Application.Quit();
#endif
        }
        void Darken()=>Fill(0,0,640,360,C(0x030816,.73f));
        void Guide(){
            Darken();Panel(115,46,410,268,shade,accent);Txt(130,58,380,25,"远征指南",16,snow,true);
            string[] rows={
                "WASD  /  方向键       移动，武器会自动锁定最近的敌人",
                "T    自动走位        X    切换 1、2、3 倍速        空格    暂停",
                "Tab    检查背包或收起战利品        Esc    返回或放回物品",
                "命中会给所有技能槽充能，每次出手最多触发一张满能牌。",
                "达标后回到中央法阵，按 F 进门。首领关先按 F 召唤首领。",
                "波间点选物品，再点目标格放置。按 R 或右键旋转。",
                "点亮相邻的加号格扩容。宝石需要放进宝石槽才能生效。",
                "关卡结束自动保存，继续游戏会回到该关刚结束的整备阶段。"};
            for(int i=0;i<rows.Length;i++)Left(140,91+i*21,364,19,rows[i],9,i<3?aqua:snow);
            if(Button(261,270,118,26,"知道了",true,10))help=false;
        }
        void ConfirmNew(){
            Darken();Panel(171,114,298,126,shade,gold);
            Txt(178,127,284,22,"开始新的远征？",14,snow,true);
            Txt(178,155,284,20,"当前关卡存档将被替换。",10,fog);
            if(Button(195,192,116,26,"保留存档"))overwrite=false;
            if(Button(329,192,116,26,"重新启程",true))Launch();
        }
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
        void DrawTestMobCap(float x,float y){
            int cap=Battle.MobCapOverride;
            string value=cap==0?"默认":cap.ToString();
            Panel(x,y,240,21,C(0x131d31,.95f),C(0xb9853b),1);
            Left(x+5,y,64,21,"测试·小怪上限",7.2f,gold,true);
            if(Button(x+70,y+2,24,17,"-10",false,7.2f))AdjustTestMobCap(-10);
            if(Button(x+96,y+2,16,17,"-",false,8.2f))AdjustTestMobCap(-1);
            if(Button(x+114,y+2,46,17,value,cap>0,7.5f))SetTestMobCap(0);
            if(Button(x+162,y+2,16,17,"+",false,8.2f))AdjustTestMobCap(1);
            if(Button(x+180,y+2,24,17,"+10",false,7.2f))AdjustTestMobCap(10);
            if(Button(x+206,y+2,28,17,"+50",false,7.2f))AdjustTestMobCap(50);
            if(Over(x+114,y+2,46,17))Tip(cap==0?"测试功能：可无限增加小怪上限，正式版隐藏":"当前上限 "+cap+" 只（点击恢复默认，无上限）");
        }
#endif
    }
}

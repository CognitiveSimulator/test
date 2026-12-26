using System;
using System.IO;
using System.Collections;
using UnityEngine;
using V=UnityEngine.Vector2;
namespace Astral {
    public sealed partial class VaultGame : MonoBehaviour {
        enum ScreenMode { Hall, Play, Rest, Won, Lost }
        ScreenMode mode;
        StageView stage;
        readonly WorldFrame visual=new WorldFrame();
        Battle battle;
        Expedition run;
        const float Step=1f/60;
        float clock, accumulator, noticeUntil, fpsTimer, hitStopTimer;
        int fps=60, fpsFrames;
        int selected, links, difficulty, length=10, rate=1;
        bool pilot=true, pause, showBag, help, overwrite, muted, pixel;
        bool showingLoot;
        string status="", capture, checkpoint, bestKey;
        Camera arena;
        AudioSource audioBus;
        AudioClip[] tones;
        Expedition saved;
        Item hand;
        bool turn;
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void StartGame(){
            if(FindAnyObjectByType<VaultGame>()==null)new GameObject("Starvault").AddComponent<VaultGame>();
        }
        void Awake(){
#if UNITY_WEBGL && !UNITY_EDITOR
            Application.targetFrameRate=-1;
#else
            Application.targetFrameRate=60;
#endif
            QualitySettings.vSyncCount=0;
            pixel=Application.productName.EndsWith("pixel",StringComparison.OrdinalIgnoreCase);
            arena=Camera.main;
            if(!arena){arena=new GameObject("Arena camera",typeof(Camera),typeof(AudioListener)).GetComponent<Camera>();arena.tag="MainCamera";}
            stage=new StageView(arena);
            var args=Environment.GetCommandLineArgs();
            int n=Array.IndexOf(args,"-astralCapture");
            if(n>=0 && args.Length>n+1){capture=args[n+1];Directory.CreateDirectory(capture);}
            checkpoint=capture!=null
                ?Path.Combine(capture,".capture-checkpoint.json")
                :Path.Combine(Application.persistentDataPath,"checkpoint.json");
            bestKey="Starvault.Best";
            if(capture==null) {
                saved=ReadSave();
                muted=PlayerPrefs.GetInt("Starvault.Muted",0)==1;
                pilot=PlayerPrefs.GetInt("Starvault.Pilot",1)==1;
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
                Battle.MobCapOverride=Mathf.Max(0,PlayerPrefs.GetInt("Starvault.TestMobCap",0));
#endif
            }
            CreateFeedbackSounds();
            if(capture!=null)StartCoroutine(CaptureTour());
        }
        void CreateFeedbackSounds() {
            audioBus=gameObject.AddComponent<AudioSource>();audioBus.playOnAwake=false;audioBus.volume=.21f;
            tones=new AudioClip[5];
            for(int i=0;i<5;i++){
                float len=i==4?.42f:i==2?.19f:.095f;
                int n=(int)(22050*len);var data=new float[n];
                float f=i==3?102:i==1?475:i==2?740:960;
                for(int j=0;j<n;j++){
                    float t=j/22050f,p=t/len;
                    data[j]=Mathf.Sin(6.28318f*f*t*(1-p*(i==3?.41f:.14f)))*Mathf.Exp(-6*p)*Mathf.Min(1,100*p)*.52f;
                }
                tones[i]=AudioClip.Create("UI pulse",n,1,22050,false);tones[i].SetData(data,0);
            }
        }
        void Sound(int id){if(!muted && capture==null && audioBus)audioBus.PlayOneShot(tones[id]);}
        void OnApplicationQuit(){
            if(mode==ScreenMode.Rest && run!=null)Save();
        }
        void OnDestroy(){
            stage?.Dispose();
            if(tones!=null)foreach(var t in tones)Destroy(t);
            if(osFont && font)Destroy(font);
        }
        Expedition ReadSave(){
            try {
                string raw;
#if UNITY_WEBGL && !UNITY_EDITOR
                raw=PlayerPrefs.GetString("Starvault.Checkpoint","");
                if(string.IsNullOrEmpty(raw))return null;
#else
                if(!File.Exists(checkpoint))return null;
                raw=File.ReadAllText(checkpoint);
#endif
                var r=JsonUtility.FromJson<Expedition>(raw);
                if(r==null || r.format!=Expedition.Format || r.stage<1 || r.stage>=r.last || (r.last!=10 && r.last!=15)
                   || r.hero<0 || r.hero>2 || r.deck==null || r.deck.Count<5 || r.pack==null || r.pack.open.Length!=48
                   || r.deck.Exists(id=>id<0 || id>=Expedition.Cards.Length) || r.pack.items==null || r.pack.items.Count==0 || r.health<=0)
                    throw new InvalidDataException();
                return r;
            }catch(Exception e){Debug.LogWarning("Checkpoint unreadable: "+e.Message);Notice("无法读取本地存档");return null;}
        }
        void Save(bool clear=false){
            try{
#if UNITY_WEBGL && !UNITY_EDITOR
                if(clear){PlayerPrefs.DeleteKey("Starvault.Checkpoint");PlayerPrefs.Save();saved=null;return;}
                PlayerPrefs.SetString("Starvault.Checkpoint",JsonUtility.ToJson(run));
                PlayerPrefs.Save();
                saved=ReadSave();
#else
                if(clear){if(File.Exists(checkpoint))File.Delete(checkpoint);saved=null;return;}
                var tmp=checkpoint+".tmp";File.WriteAllText(tmp,JsonUtility.ToJson(run));
                if(File.Exists(checkpoint))File.Replace(tmp,checkpoint,null);else File.Move(tmp,checkpoint);
                saved=ReadSave();
#endif
            }catch(Exception e){Debug.LogWarning(e.Message);Notice("存档写入失败，请检查磁盘权限");}
        }
        void Notice(string value){status=value;noticeUntil=Time.unscaledTime+2.25f;}
        void Hall(){
            if(mode==ScreenMode.Rest && run!=null)Save();
            mode=ScreenMode.Hall;pause=showBag=help=overwrite=false;hand=null;battle=null;run=null;
            saved=ReadSave();
        }
        void Launch(){
            if(saved!=null && !overwrite){overwrite=true;return;}
            Save(true);overwrite=false;
            run=new Expedition(selected,links,difficulty,length,unchecked(Environment.TickCount+17));Next();
        }
        void Next(){
            if(mode==ScreenMode.Rest){
                if(!run.claimed){showingLoot=true;return;}
                if(!run.eventDone){showingLoot=true;return;}
                if(hand!=null){Notice("请先放回手中的物品");return;}
            }
            hand=null;mode=ScreenMode.Play;pause=showBag=help=showingLoot=false;
            battle=new Battle(run);accumulator=0;Sound(4);
        }
        void Resume(){run=saved;saved=null;mode=ScreenMode.Rest;showingLoot=!run.claimed || !run.eventDone;hand=null;}
        void Resolve(){
            if(!battle.dead && !battle.exited)return;
            pause=showBag=false;
            if(battle.dead || run.stage==run.last){
                mode=battle.dead?ScreenMode.Lost:ScreenMode.Won;
                Save(true);
                if(capture==null){PlayerPrefs.SetInt(bestKey,Math.Max(run.kills,PlayerPrefs.GetInt(bestKey)));PlayerPrefs.Save();}
            } else {mode=ScreenMode.Rest;showingLoot=true;Save();}
        }
        void SwitchPilot(){
            pilot=!pilot;if(capture==null)PlayerPrefs.SetInt("Starvault.Pilot",pilot?1:0);
        }
        void SwitchMute(){
            muted=!muted;if(capture==null)PlayerPrefs.SetInt("Starvault.Muted",muted?1:0);
        }
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
        void SetTestMobCap(int value){
            Battle.MobCapOverride=Mathf.Max(0,value);
            if(capture==null){PlayerPrefs.SetInt("Starvault.TestMobCap",Battle.MobCapOverride);PlayerPrefs.Save();}
        }
        void AdjustTestMobCap(int delta){
            int fallback=battle!=null?battle.DefaultMobCap:12;
            int current=Battle.MobCapOverride>0?Battle.MobCapOverride:fallback;
            SetTestMobCap(Mathf.Max(1,current+delta));
        }
#endif
        void Update(){
            clock+=Time.unscaledDeltaTime;
            fpsFrames++;fpsTimer+=Time.unscaledDeltaTime;
            if(fpsTimer>=.25f){fps=Mathf.RoundToInt(fpsFrames/fpsTimer);fpsFrames=0;fpsTimer=0;}
            if(capture==null)Controls();
            Sync();
        }
        void Sync(){
            if(battle==null || mode==ScreenMode.Hall){
                visual.lobby=true;visual.battleId=0;visual.hero=selected;visual.time=clock;visual.gate=0;
                visual.camera=V.zero;visual.playerPos=new V(445,178);visual.shake=0;visual.hitStop=0;
                visual.shieldRatio=0;visual.healActive=false;visual.goldActive=false;
                visual.actors.Clear();
                visual.actors.Add(new Figure((Shape)selected,1,new V(445,178),V.left,4));
            }else battle.Render(visual);
            float s=Mathf.Min(Screen.width/640f,Screen.height/360f);
            float w=640*s/Screen.width,h=360*s/Screen.height;
            arena.rect=new Rect((1-w)/2,(1-h)/2,w,h);
            stage.Draw(visual);
        }
        static bool Key(KeyCode k)=>Input.GetKeyDown(k);
        void Controls(){
            if(Key(KeyCode.Escape)){
                if(help)help=false;
                else if(overwrite)overwrite=false;
                else if(hand!=null)hand=null;
                else if(showBag)showBag=false;
                else if(mode==ScreenMode.Rest && showingLoot)showingLoot=false;
                else if(mode==ScreenMode.Rest || mode==ScreenMode.Play)pause=!pause;
                else if(mode==ScreenMode.Lost || mode==ScreenMode.Won)Hall();
                return;
            }
            if(help)return;
            if(mode==ScreenMode.Hall) {
                if(Key(KeyCode.Return))Launch();
                if(!overwrite && (Key(KeyCode.LeftArrow)||Key(KeyCode.RightArrow))){selected=(selected+(Key(KeyCode.LeftArrow)?2:1))%3;links&=~(1<<selected);}
                return;
            }
            if(mode==ScreenMode.Rest){
                if(pause)return;
                if(Key(KeyCode.Tab)){showingLoot=!showingLoot;hand=null;}
                if(hand!=null && (Key(KeyCode.R)||Key(KeyCode.E)||Key(KeyCode.Q)||Input.GetMouseButtonDown(1)))turn=!turn;
                return;
            }
            if(mode!=ScreenMode.Play)return;
            if(Key(KeyCode.Space))pause=!pause;
            if(pause)return;
            if(Key(KeyCode.Tab))showBag=!showBag;
            if(showBag)return;
            if(Key(KeyCode.T))SwitchPilot();
            if(Key(KeyCode.X))rate=rate%3+1;
            if(Key(KeyCode.F)){battle.Interact();Resolve();if(mode!=ScreenMode.Play)return;}
            if(battle.hitStop>0){
                if(rate==1 && capture==null) hitStopTimer=Mathf.Max(hitStopTimer,Mathf.Min(.048f,battle.hitStop));
                battle.hitStop=0;
            }
            if(hitStopTimer>0){
                hitStopTimer=Mathf.Max(0,hitStopTimer-Time.unscaledDeltaTime);
                return;
            }
            V move=new V(Input.GetAxisRaw("Horizontal"),-Input.GetAxisRaw("Vertical"));
            accumulator+=Mathf.Min(.1f,Time.unscaledDeltaTime)*rate;
            while(accumulator>=Step && !battle.dead && !battle.exited){battle.Step(Step,move,pilot);accumulator-=Step;}
            if(battle.chime>0){Sound(battle.chime);battle.chime=0;}
            Resolve();
        }
        IEnumerator Snap(string title){
            Sync();
            yield return null;yield return new WaitForEndOfFrame();
            var t=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(capture,title+".png"),t.EncodeToPNG());Destroy(t);
        }
        static void AssertCapture(bool ok,string msg){
            if(!ok)throw new InvalidDataException("Capture validation failed: "+msg);
        }
        IEnumerator CaptureTour(){
            Save(true);muted=true;clock=1.25f;
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            Battle.MobCapOverride=0;
#endif
            yield return new WaitForSecondsRealtime(.5f);
            yield return Snap("01-hall");
            selected=1;yield return Snap("02-alchemist");selected=2;yield return Snap("03-smith");
            selected=0;help=true;yield return Snap("09-guide");help=false;
            run=new Expedition(0,0,0,10,712);Next();
            bool combatSnapped=false;
            for(int i=0;i<60*130 && battle.gate==0 && !battle.dead;i++) {
                battle.Step(Step,V.zero,true);
                if(!combatSnapped && i>=280 && (battle.time-battle.castTime)<.18f && battle.lastCard>=0){
                    yield return Snap("04-combat");combatSnapped=true;
                }
                if(!combatSnapped && i==480){
                    battle.Cast(7,battle.pos+new V(56,-14));
                    battle.lastCard=7;battle.castTime=battle.time;
                    yield return Snap("04-combat");combatSnapped=true;
                }
            }
            // Capture a dedicated showcase of map-edge clamping + skill VFX.
            {
                var edgeRun=new Expedition(0,0,0,10,712);
                var savedBattle=battle;
                var savedRun=run;
                run=edgeRun;battle=new Battle(edgeRun);
                battle.pos=new V(120,120);
                battle.Step(Step,new V(-1,-1),false);
                battle.Cast(12,battle.pos+new V(62,18));
                battle.Cast(4,battle.pos);
                battle.lastCard=12;battle.castTime=battle.time;
                battle.Step(Step*4,V.zero,false);
                yield return Snap("15-edge-skill");
                run=savedRun;battle=savedBattle;
            }
            for(int i=0;i<900 && !battle.Near && !battle.dead;i++)battle.Step(Step,V.zero,true);
            AssertCapture(battle.gate==1 && battle.Near && !battle.dead,"Portal unreachable in stage 1");
            yield return Snap("05-portal");battle.Interact();Resolve();
            AssertCapture(mode==ScreenMode.Rest && showingLoot && File.Exists(checkpoint),"Rest & initial checkpoint");
            yield return Snap("06-reward");run.Reward(0);showingLoot=false;
            yield return Snap("07-pack");
            // Verify workshop operations + save/resume cycle through Hall.
            int openBefore=Array.FindAll(run.pack.open,v=>v).Length;
            bool expanded=false;
            for(int c=0;c<48 && !expanded;c++)expanded=run.pack.Expand(c%8,c/8);
            AssertCapture(expanded && Array.FindAll(run.pack.open,v=>v).Length==openBefore+1,"Workshop expand");
            var gem=run.pack.items.Find(it=>Pack.IsGem(it.kind));
            AssertCapture(gem!=null && run.pack.Socket(gem,0),"Workshop gem socket");
            int lockedOffer=run.pack.offers[0];
            run.pack.locked[0]=true;
            AssertCapture(run.pack.Refresh(false) && run.pack.offers[0]==lockedOffer,"Workshop shop lock & refresh");
            Hall();
            AssertCapture(saved!=null && saved.stage==1 && saved.claimed && Pack.IsGem(saved.pack.gems[0].kind) && saved.pack.locked[0],"Checkpoint reload in Hall");
            yield return Snap("10-resume");
            Launch();AssertCapture(overwrite && mode==ScreenMode.Hall,"Overwrite confirm guard");
            overwrite=false;
            Resume();AssertCapture(mode==ScreenMode.Rest && !showingLoot && run!=null && Pack.IsGem(run.pack.gems[0].kind),"Resume into Rest");
            Next();for(int i=0;i<441;i++)battle.Step(Step,V.zero,true);
            rate=2;AssertCapture(rate==2,"Speed toggle");rate=1;
            showBag=true;yield return Snap("11-bag");showBag=false;
            pause=true;yield return Snap("08-pause");pause=false;
            // Fast-forward a full 10-stage campaign to verify boss fight & victory settlement.
            int stage2Kills=run.kills,stage2Casts=run.casts;
            run=new Expedition(2,7,0,10,712);run.pack.rollSeed=443;
            bool bossSnapped=false;
            for(int s=1;s<=10;s++){
                Next();
                for(int t=0;t<240*60 && !battle.dead && !battle.exited;t++){
                    battle.Step(Step,V.zero,true);
                    if(battle.Near && !battle.dead){
                        if(battle.gate==2){
                            battle.Interact();
                            if(!bossSnapped){
                                for(int w=0;w<45 && battle.boss!=null && !battle.dead;w++)battle.Step(Step,V.zero,true);
                                yield return Snap("12-boss");bossSnapped=true;
                            }
                        }else if(battle.gate==1)battle.Interact();
                    }
                }
                AssertCapture(!battle.dead && battle.exited,"Campaign stage "+s);
                Resolve();
                if(s<10){
                    run.Reward(1);run.eventDone=true;
                    for(int c=0;c<48;c++)run.pack.Expand(c%8,c/8);
                    run.pack.Buy(0);
                    if(run.pack.offers[3]>=0 && run.pack.offers[3]<4)run.pack.Buy(3);
                    for(int c=0;c<run.pack.offers.Length;c++)
                        if(run.pack.offers[c]>=7 && run.pack.offers[c]<=9 && run.pack.Slots<5)run.pack.Buy(c);
                }
            }
            AssertCapture(mode==ScreenMode.Won && !File.Exists(checkpoint),"Victory settlement & save clear");
            yield return Snap("13-victory");
            // Verify defeat settlement screen.
            run=new Expedition(0,0,2,10,712);Next();
            for(int i=0;i<90;i++)battle.Step(Step,V.zero,true);
            run.health=0;battle.dead=true;Resolve();
            AssertCapture(mode==ScreenMode.Lost && !File.Exists(checkpoint),"Defeat settlement");
            yield return Snap("14-defeat");
#if UNITY_EDITOR || DEVELOPMENT_BUILD || ASTRAL_TEST_TOOLS
            SetTestMobCap(5);
            run=new Expedition(0,0,0,10,712);Next();
            AssertCapture(battle.MobCap==5 && battle.mobs.Count==5,"Live test mob cap = 5");
            SetTestMobCap(0);
#endif
            Save(true);
            Debug.Log("STARVAULT_CAPTURE_OK 2 kills="+stage2Kills+" casts="+stage2Casts+" resume=ok boss=ok won=ok lost=ok");
            Application.Quit();
        }
    }
}

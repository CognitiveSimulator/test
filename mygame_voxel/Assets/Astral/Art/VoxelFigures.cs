using UnityEngine;

namespace Astral
{
    internal static class VoxelFigures
    {
        const int Ink=0x15172e, Night=0x252748, Iron=0x435679, Steel=0x8db2ce, Ice=0xe2f7ff;
        const int Gold=0xe1a247, Honey=0xffde85, Brass=0x93532e, Cyan=0x54f7ff, Azure=0x218be1;
        const int Jade=0x46f4a8, Violet=0x935dee, Plum=0x4d3075, Red=0xc7405c, Rose=0xff7770;
        const int Skin=0xffca9b, Tan=0xb36c57, Ember=0xff7b38, Crimson=0x9a1c36;
        static readonly int[] Side = {-1,1};

        // Parts per actor:
        // Heroes (0..2): 0=Torso+Head+Cloak, 1=LeftLeg, 2=RightLeg, 3=Weapon
        // Grunt (3):     0=ImpBody+Horns+Tail, 1=LeftWing, 2=RightWing
        // Archer (4):    0=CultistHood+Robe, 1=OrbitCrystals, 2=VoidBow
        // Brute (5):     0=JuggernautTorso+Helm, 1=LeftLeg, 2=RightLeg, 3=RunedBattleAxe
        // Boss (6):      0=StarWardenTorso+Crown, 1=SpinningHalo, 2=WingBlades+Claws, 3=EnragedFlames
        // Pet (7):       0=SpiritOwlBody, 1=LeftWing, 2=RightWing, 3=EmberLantern
        public static Mesh Make(Shape k, int part=0)
        {
            var v=new VoxelCraft{antiZFight=0.004f};
            switch(k)
            {
                case Shape.Astra: Archer(v,part);break;
                case Shape.Vick: Alchemist(v,part);break;
                case Shape.Baal: Smith(v,part);break;
                case Shape.Grunt: Imp(v,part);break;
                case Shape.Archer: Wraith(v,part);break;
                case Shape.Brute: Juggernaut(v,part);break;
                case Shape.Boss: StarWarden(v,part);break;
                case Shape.Pet: Familiar(v,part);break;
                case Shape.Coin:
                    v.Box(0,0,0,5.2f,3.2f,1.86f,Gold);v.Box(0,0,0,3.2f,5.2f,1.72f,Gold);
                    v.Box(0,0,-1.04f,3.2f,3.2f,.55f,Honey,1);v.Box(0,0,-1.36f,.9f,2f,.35f,Brass);
                    v.Box(-1,1.2f,-1.44f,1.6f,.7f,.45f,Ice,1);break;
                case Shape.Arrow:
                    v.Box(-1.5f,0,0,12,1,1,Honey,1);
                    v.Tilt(5,0,0,4,4,2.2f,45,Cyan,1);
                    v.Box(3.5f,0,-1.1f,5.2f,1.2f,.9f,Ice,1);
                    foreach(int side in Side)v.Tilt(-6,side*1.2f,0,3.6f,1.6f,1.1f,-side*32,Azure,1);
                    break;
                case Shape.Orb:
                case Shape.Hazard:
                    int shell=k==Shape.Orb ? Violet : Red;
                    int light=k==Shape.Orb ? 0xc2ff98 : 0xff8442;
                    v.Tilt(0,0,0,6.6f,6.6f,4.5f,45,shell,.92f);
                    v.Tilt(.2f,.1f,-2f,4.4f,4.4f,1.4f,45,light,1);
                    v.Box(.4f,.2f,-2.9f,2.2f,2.2f,.9f,0xfff7c8,1);break;
            }
            return v.Finish(k+" · "+part);
        }

        static void SingleBoot(VoxelCraft v,int s,int trim,int pants)
        {
            v.Box(3.2f*s,5.4f,.25f,4.2f,6,5.2f,pants);
            v.Box(3.2f*s,2.8f,0,4.9f,4.2f,5.8f,Night);
            v.Box(3.2f*s,1.55f,-1.05f,5.16f,2.55f,7.7f,Iron);
            v.Box(3.2f*s,4.8f,-.16f,5.44f,1.4f,6.36f,trim);
            v.Box(3.2f*s,.62f,-1.06f,5.48f,1.22f,8.14f,Ink);
            v.Box(3.2f*s,2.5f,-4.78f,3.6f,1,1,trim);
        }
        static void Mantle(VoxelCraft v,int dark,int mid,int edge)
        {
            v.Box(0,12.5f,3.8f,12,11.5f,3.2f,dark);
            v.Box(0,16.5f,3.5f,13,3.2f,4,mid);
            foreach(int s in Side)
            {
                v.Box(6.2f*s,9.2f,4.4f,3.4f,10.5f,2.4f,mid);
                v.Box(6.2f*s,4,4.4f,3.5f,1.2f,2.5f,edge,.45f);
                v.Box(3.2f*s,6.2f,5.5f,3.2f,6.4f,2.2f,mid);
                v.Box(3.2f*s,3,5.5f,3.3f,1.1f,2.3f,edge,.45f);
                v.Box(8*s,7.5f,5.1f,1.9f,5.6f,1.8f,dark);
            }
        }

        static void Archer(VoxelCraft v,int part)
        {
            if(part==1){ SingleBoot(v,-1,Gold,0x2a4486);return; }
            if(part==2){ SingleBoot(v,1,Gold,0x2a4486);return; }
            if(part==3)
            {
                // Ornate Starlight Longbow + glowing nocked arrow (staggered depths prevent Z-fighting)
                v.Box(9.2f,12,-5.4f,1.95f,6.2f,2.28f,Brass);
                foreach(int s in Side)
                {
                    v.Tilt(10.6f,12+s*4.4f,-5.36f,2,5.2f,2.04f,-36*s,Gold);
                    v.Tilt(11.6f,12+s*8f,-5.34f,1.75f,4.2f,1.86f,15*s,Honey);
                    v.Tilt(10f,12+s*10.8f,-5.36f,1.65f,4,1.94f,48*s,Gold);
                    v.Tilt(8.2f,12+s*12.6f,-5.38f,1.5f,2.8f,1.66f,-15*s,Cyan,1);
                    v.Tilt(7.3f,12+s*6.35f,-5.4f+s*.08f,.35f,11.6f,.42f,-9*s,0xd8fcff,.96f);
                    v.Tilt(12.6f,12+s*6.5f,-5.74f,1.8f,1.8f,1.55f,45,Cyan,1);
                }
                v.Tilt(9.8f,12,-6.65f,2.7f,2.7f,1.35f,45,Honey);
                v.Tilt(9.8f,12,-7.48f,1.7f,1.7f,.88f,45,Cyan,1);
                // Nocked astral arrow
                v.Box(11.5f,12,-6.2f,10.5f,.8f,.8f,Ice,1);
                v.Tilt(16.5f,12,-6.2f,2.6f,2.6f,1.3f,45,Cyan,1);
                return;
            }
            Mantle(v,0x192f72,0x216ece,Cyan);
            // Quiver of starlight arrows on back
            v.Tilt(-4.5f,14,5.8f,3.2f,9.5f,2.8f,-18,Brass);
            v.Tilt(-5.8f,19,5.7f,1.2f,3.4f,1.2f,-18,Cyan,1);
            v.Tilt(-4.2f,19.4f,5.9f,1.2f,3.4f,1.2f,-18,Ice,1);
            // Layered tunic & armor bodice
            v.Box(0,12,0,9.4f,10.2f,7,0x2153a5);
            v.Box(0,12.4f,-3.75f,6.2f,7.2f,1.1f,Ice);
            v.Box(0,10,-.32f,10.5f,2,8.16f,Brass);
            v.Box(0,10,-4.65f,4,2.2f,1.15f,Gold);
            v.Tilt(0,10,-5.32f,1.6f,1.6f,.8f,45,Cyan,1);
            v.Box(0,7.8f,.04f,12.25f,2.8f,8.1f,0x285dab);
            v.Box(0,6.4f,-.26f,12.65f,1.15f,8.46f,Honey);
            v.Box(0,16.2f,-.48f,12.55f,3,8.32f,Azure);
            v.Tilt(0,14.8f,-4.95f,3.3f,3.3f,1.4f,45,Gold);
            v.Tilt(0,14.8f,-5.72f,2,2,.7f,45,Cyan,1);
            foreach(int s in Side)
            {
                v.Box(s*5.7f,13.8f,-.36f,3.4f,5.6f,5.9f,0x306ac1);
                v.Box(s*6.4f,15.7f,-.26f,4.65f,2.25f,6.56f,Gold);
                v.Box(s*6.3f,16.95f,-.24f,3.45f,1.4f,5.25f,Honey);
                v.Tilt(s*7.5f,17.2f,-.2f,1.8f,3,1.8f,-s*28,Cyan,.9f);
                v.Box(s*6.9f,12,-2,3.2f,3.8f,4.2f,Night);
                v.Box(s*6.9f,11.2f,-3.95f,3.45f,1.2f,3.25f,Gold);
                v.Box(s*7.1f,10.3f,-4.25f,3.1f,2.2f,2.7f,Skin);
            }
            // Sculpted Head, expressive eyes, split bangs, diadem & twin braided ponytail
            v.Box(0,22.9f,.95f,15.4f,13.2f,11.8f,0x4684bc);
            v.Box(0,22.1f,-1.45f,13.2f,10.2f,9.6f,Skin);
            v.Box(0,19.8f,-1.92f,11,5.6f,9.1f,Skin);
            foreach(int s in Side)
            {
                v.Box(3.15f*s,21.7f,-6.56f,2.45f,3.6f,.72f,Ink);
                v.Box(3.15f*s,21.1f,-6.98f,1.65f,1.7f,.52f,Azure,.65f);
                v.Box(3.15f*s-.45f,22.7f,-7.08f,1.05f,1.05f,.52f,Ice,1);
                v.Box(4.6f*s,19.7f,-6.62f,1.6f,1.05f,.52f,0xf09383);
                v.Box(7.25f*s,22.8f,-3.8f,2.25f,8.2f,4.8f,0x8fd7f6);
                v.Box(7.65f*s,18.4f,-3f,1.75f,3.4f,3.4f,0x5bb9e6);
                v.Box(7.75f*s,19f,-4.85f,1.35f,2.8f,1.35f,Honey,.45f);
                v.Box(8.4f*s,23.4f,-.6f,2.9f,2.8f,3.8f,Tan);
                v.Tilt(9.7f*s,24.8f,-1.2f,4.8f,1.9f,2.5f,s*30,Skin);
                v.Box(6.55f*s,25.1f,.45f,3.85f,5.6f,10,0xabe6ff);
            }
            v.Box(0,27.4f,-.05f,14.4f,5.6f,13.15f,0xbceaff);
            v.Box(-.5f,30.05f,.3f,11.6f,2.2f,11.2f,Ice);
            // Staggered bangs (strictly distinct Z and depth per lock -> zero Z-fighting)
            for(int i=0;i<5;i++)
            {
                float x=-5.4f+i*2.7f;
                float h=i==1 ? 5.2f : i==4 ? 4.5f : 2.9f;
                float zOff=(i%2==0)?0f:-.18f;
                v.Box(x,27.48f-h*.5f+(i%2)*.06f,-6.58f+zOff,2.62f,h,1.38f+(i%2)*.14f,i%2==0?0xa7dbf6:Ice);
            }
            v.Box(-.2f,27,-7.42f,13.9f,1.1f,1.1f,Gold);
            v.Tilt(0,27.6f,-8.15f,3.9f,3.9f,1.1f,45,Honey);
            v.Tilt(0,27.6f,-8.82f,2.3f,2.3f,.9f,45,Cyan,1);
            // Braided side ponytail + ribbon crest
            v.Box(-7.2f,27.3f,4.6f,5.2f,4.8f,5.2f,Gold);
            v.Box(-10.2f,26.1f,5.5f,5,6.2f,5.6f,Ice);
            v.Box(-11.5f,21.8f,6.4f,4.8f,5.6f,5.4f,0x9bdafa);
            v.Box(-12.2f,17.5f,7.7f,3.4f,4.8f,4.9f,0x659ace);
            v.Box(-12.6f,14,8.7f,2.2f,2.8f,3.1f,Azure);
            v.Tilt(-8.6f,30.2f,2.2f,2.6f,7.8f,2.6f,34,Azure);
            v.Tilt(-10.6f,32.2f,2.1f,1.6f,5.4f,1.6f,45,Cyan,.92f);
        }

        static void Alchemist(VoxelCraft v,int part)
        {
            if(part==1){ SingleBoot(v,-1,0xa798e8,Plum);return; }
            if(part==2){ SingleBoot(v,1,0xa798e8,Plum);return; }
            if(part==3)
            {
                // Sculpted Prism-Crystal Staff with gold crescent cradle & glowing emerald core
                v.Box(9.8f,11,-4.4f,1.8f,22,1.8f,Brass);
                v.Box(9.8f,5,-4.4f,2.1f,5.2f,2.2f,Plum);
                v.Box(9.8f,19.8f,-4.4f,3.4f,2.6f,3.4f,Gold);
                foreach(int s in Side)
                {
                    v.Tilt(9.8f+s*2.9f,23,-4.4f,1.35f,6.6f,2.3f,28*s,Honey);
                    v.Tilt(9.8f+s*3.4f,26.5f,-4.4f,1.1f,2.6f,1.6f,-20*s,Gold);
                }
                v.Tilt(9.8f,24.6f,-4.4f,4.9f,4.9f,4.9f,45,0x23cd91,.85f);
                v.Tilt(9.8f,24.6f,-7f,2.5f,2.5f,1.1f,45,0xc8ff88,1);
                v.Star(9.8f,24.6f,-7.8f,1.3f,Ice);
                return;
            }
            Mantle(v,0x271756,Plum,Jade);
            v.Box(0,10.2f,0,11.4f,11.4f,8.2f,Plum);v.Box(0,6.7f,0,13.4f,4.2f,8.8f,0x713ead);
            v.Box(0,8.6f,-.4f,12.4f,2.2f,9.2f,Brass);
            v.Box(0,13,-4.6f,4.4f,8.2f,1.1f,Ink);v.Box(0,16.2f,0,13.4f,3.2f,9.2f,Violet);
            v.Tilt(0,14,-5.6f,3.4f,3.4f,1.2f,45,Jade,1);
            // Glowing alchemy potion vials on belt & back pack
            v.Box(0,12,5.6f,7.5f,6.5f,3.5f,Brass);
            v.Box(-2,13,7.6f,2.2f,4.2f,2.2f,Jade,.9f);
            v.Box(2,13,7.6f,2.2f,4.2f,2.2f,Violet,.85f);
            foreach(int s in Side)
            {
                v.Box(7*s,12,-1,4.2f,7.2f,6.2f,0x7243af);
                v.Box(7.2f*s,10.5f,-2,4.5f,2.1f,5.2f,Gold);v.Box(7.2f*s,9,-3.7f,4,3.8f,4.2f,Night);
                v.Box(5.1f*s,7.5f,-4.5f,3,3.4f,2.4f,0x1e926d);v.Box(5.1f*s,8.5f,-5.8f,1.2f,1.6f,1.1f,Jade,1);
                v.Box(5.1f*s,9.7f,-4.5f,1.8f,1.3f,1.8f,Honey);
            }
            // Sculpted curved wizard-alchemist hat + glowing emerald goggles + silver beak-mask
            v.Box(0,23.5f,.8f,16,13.2f,13.2f,Plum);v.Box(0,28.8f,2.2f,12.8f,5.2f,13.2f,Violet);
            v.Tilt(-2.2f,31.6f,3,10,4.5f,9.5f,12,0x7954cb);
            v.Tilt(-6.4f,33.4f,4,6.8f,3.2f,5.8f,22,Plum);
            v.Box(-10,32.2f,4,2.8f,2.8f,3.4f,Honey,.85f);
            v.Box(0,22,-2,13.2f,10.2f,10.2f,Ink);
            v.Box(0,24,-6.8f,14.4f,1.9f,1.2f,Brass);
            foreach(int s in Side)
            {
                v.Box(3.5f*s,23,-7.38f,5.8f,5.2f,2.8f,Gold);v.Box(3.5f*s,23,-9.1f,4.4f,3.8f,1.3f,0x127f76);
                v.Box(3.5f*s,23.3f,-9.8f,3.1f,2.5f,.65f,Jade,1);v.Box(3.5f*s-.7f,24,-10.25f,1.2f,1,.45f,Ice,1);
                v.Box(7.65f*s,23,-.9f,2.85f,7.8f,8.45f,0x673ba1);
                v.Box(7.95f*s,18.8f,-2,2.55f,2.1f,4.6f,Gold);
            }
            v.Box(0,20.4f,-7.9f,5,3.8f,5.2f,Steel);
            v.Box(0,19.5f,-10.7f,4,3.1f,3.8f,Ice);v.Box(0,18.7f,-12.7f,2.5f,2.2f,1.9f,Steel);
            v.Box(0,27.2f,-6.8f,14.4f,1,1.1f,Gold);v.Tilt(0,28.2f,-7.5f,3,3,1.1f,45,Jade,1);
        }

        static void Smith(VoxelCraft v,int part)
        {
            if(part==1){ SingleBoot(v,-1,0xfc8c38,Iron);return; }
            if(part==2){ SingleBoot(v,1,0xfc8c38,Iron);return; }
            if(part==3)
            {
                // Towering Chiseled Rift Greatsword with molten rune channel
                v.frame=Matrix4x4.TRS(new Vector3(9.8f,10.5f,-6.2f),Quaternion.Euler(0,0,-14),Vector3.one);
                v.Box(0,0,0,2.1f,9.5f,2.1f,Brass);v.Box(0,-4.4f,0,3.8f,2.3f,3.2f,Gold);
                v.Box(0,4.2f,0,11.2f,2.8f,3.3f,Gold);
                foreach(int s in Side) v.Tilt(5.2f*s,4.8f,0,2.6f,2.2f,2.7f,-s*28,Honey);
                v.Box(0,12,0,6.6f,14,2.6f,Steel);
                v.Box(-3.05f,12,-.12f,1.3f,13.65f,2.86f,Ice);
                v.Box(0,12,-1.55f,2.6f,11.5f,1.05f,Iron);
                v.Box(0,12,-2.18f,1.1f,10.5f,.62f,Ember,1);
                v.Box(0,19.55f,0,4.4f,2.35f,2.25f,Steel);v.Box(0,21.25f,0,2.2f,1.8f,1.65f,Ice);
                return;
            }
            Mantle(v,0x782634,Red,Gold);
            v.Box(0,11,0,14.5f,10.4f,9.4f,Iron);v.Box(0,14.2f,-2.05f,14.95f,5.2f,6.5f,Steel);
            v.Box(0,8,.06f,15.5f,2.6f,10.55f,Brass);v.Box(0,8,-5.35f,4.6f,3.2f,1.5f,Honey);
            v.Box(0,13,-6.05f,6.4f,6.4f,2.2f,Brass);v.Tilt(0,13,-7.38f,3.9f,3.9f,1.1f,45,Ember,1);
            v.Tilt(0,13,-8.12f,2.2f,2.2f,.62f,45,Honey,1);
            foreach(int s in Side)
            {
                v.Box(8.6f*s,12,-.45f,5.15f,7.2f,6.1f,Iron);v.Box(8.75f*s,10,-2,5.38f,4.8f,6.32f,Brass);
                v.Box(8.8f*s,9,-3.65f,5.6f,3.1f,5.25f,Gold);v.Box(8.7f*s,15.6f,.08f,6.5f,4.8f,10.25f,0xbb6028);
                v.Box(8.7f*s,18.25f,.08f,5.65f,1.55f,8.45f,Gold);v.Box(8.7f*s,14.6f,-5.32f,4.2f,1.5f,1.15f,Honey);
            }
            // Horned Forge Helm + Crimson Crest Plume + Braided Beard
            v.Box(0,22,0,15.4f,12.2f,12.4f,0x59394b);v.Box(0,22,-3,13.4f,8.8f,7.8f,Tan);
            v.Box(0,18,-4,11.4f,5.2f,8.2f,0x963c27);v.Box(0,15.6f,-5.25f,7.4f,3.2f,6.2f,0xb64824);
            v.Box(0,15.1f,-8.2f,3.2f,3.2f,1.6f,Gold);
            v.Box(0,26.6f,.25f,16.35f,6.2f,13.9f,Iron);v.Box(0,29.45f,.25f,12.4f,3.2f,11.4f,Steel);
            v.Box(0,26.25f,-.45f,3.25f,10.15f,14.55f,Gold);v.Box(0,24.8f,-6.92f,16.8f,2.25f,2.25f,Gold);
            // Sweeping crimson plume atop helmet
            v.Box(0,31.6f,1.5f,2.8f,3.6f,9,Red);
            v.Box(0,30.2f,6.8f,2.4f,4.5f,4.5f,Crimson);
            foreach(int s in Side)
            {
                v.Box(3.1f*s,22.5f,-7.1f,3.2f,1.7f,1.1f,Ink);v.Box(3.1f*s,22.4f,-7.7f,1.7f,1.5f,.5f,0xffbc38,1);
                v.Tilt(3.1f*s,19.6f,-8.5f,6.8f,2.6f,2.5f,-15*s,0xf38b3d);
                v.Box(7.7f*s,23,0,2.5f,7.6f,8.2f,Brass);v.Box(9.8f*s,26.2f,1,3.2f,3.2f,4.2f,Honey);
                v.Box(11.2f*s,29.1f,1,2.6f,5,3.6f,Ice);
            }
            v.Box(0,20.5f,-7.8f,3.4f,2.6f,2.9f,Skin);
        }

        // Monster 0 (Grunt): Sculpted Crimson Winged Imp with articulated flapping bat wings & spiked tail!
        static void Imp(VoxelCraft v,int part)
        {
            if(part==1 || part==2)
            {
                int s=part==1 ? -1 : 1;
                // Articulated bat wing pivoting from shoulder (x=s*6, y=12)
                v.Tilt(s*10,14,2,10,2.2f,2,-s*28,0xd93850);
                v.Tilt(s*15,16.5f,2.5f,7.5f,1.9f,1.8f,-s*12,Rose);
                v.Tilt(s*11.5f,11,2.6f,9.5f,6.5f,1.2f,-s*22,0x4c1736);
                v.Tilt(s*15.5f,12,2.8f,6,5.5f,1.1f,-s*8,0x6e1f45);
                v.Tilt(s*18.5f,14,2.8f,2.5f,4.2f,1.2f,s*12,Honey,.4f);
                return;
            }
            if(part!=0) return;
            // Sculpted crouching demon torso + dark belly ribs
            v.Box(0,9.5f,0,11.5f,10,9,Crimson);
            v.Box(0,12.5f,-.5f,12.5f,7.5f,9.5f,0xd83b54);
            v.Box(0,9,-4.8f,8.5f,5.5f,1.8f,0x3c122d);
            v.Box(0,13.5f,-5f,11,3.4f,1.8f,0x731530); // fierce brow ridge
            // Glowing magma chest rune
            v.Tilt(0,9.2f,-5.8f,2.4f,2.4f,.8f,45,Ember,1);
            // Curled spiked demon tail behind
            v.Box(0,6,6,2.4f,2.4f,5.5f,Crimson);
            v.Tilt(3.2f,7.8f,8.5f,2.1f,5.5f,2.1f,-32,0xd83b54);
            v.Tilt(5.8f,10.5f,9.2f,3.2f,3.2f,1.8f,45,Honey,.8f);
            // Fierce horned brow, glowing amber eyes, fanged grin, clawed limbs
            foreach(int s in Side)
            {
                // Curved ivory-gold horns
                v.Tilt(5.2f*s,17.2f,-.4f,2.8f,5.2f,3.2f,-22*s,0xff9650);
                v.Tilt(7f*s,20.8f,-.8f,2,4.2f,2.4f,-38*s,Honey,.65f);
                v.Tilt(8f*s,23.2f,-1.1f,1.3f,2.2f,1.5f,-48*s,Ice,.85f);
                // Glowing slit eyes
                v.Tilt(3.1f*s,12.2f,-6.1f,3.3f,1.9f,1.2f,18*s,0xfff29a,1);
                v.Box(3.1f*s,12.2f,-6.8f,.9f,1.4f,.6f,Ink);
                // White fangs
                v.Box(2.2f*s,9.4f,-6,1.1f,1.9f,1.1f,Ice);
                // Clawed legs & arms
                v.Box(3.8f*s,2.6f,-.8f,4,5.2f,6.2f,0x5a1b3c);
                v.Box(3.8f*s,1.1f,-3.6f,3.6f,1.8f,2.2f,Honey);
                v.Box(7.2f*s,8.5f,-1.8f,3.2f,5,4.2f,0xb82b47);
                v.Box(7.2f*s,6.2f,-3.6f,2.8f,2,2.4f,Honey);
            }
        }

        // Monster 1 (Archer): Hooded Floating Void Cultist with orbiting crystals & arcane bow!
        static void Wraith(VoxelCraft v,int part)
        {
            if(part==1)
            {
                // Orbiting arcane crystals floating around hood
                foreach(int s in Side)
                {
                    v.Tilt(s*10.5f,17.5f,0,2.8f,5.4f,2.8f,-s*18,Rose,.92f);
                    v.Tilt(s*10.5f,17.5f,-1.6f,1.4f,2.8f,1,45,Honey,1);
                }
                return;
            }
            if(part==2)
            {
                // Floating Void-Rune Crescent Bow with charged crimson arrow
                v.Box(9.2f,12.5f,-5.5f,1.5f,5.2f,1.5f,Gold);
                foreach(int s in Side)
                {
                    v.Tilt(10.2f,12.5f+s*4.5f,-5.5f,1.8f,5.5f,1.8f,-s*32,Violet,.6f);
                    v.Tilt(9.4f,12.5f+s*8.4f,-5.5f,1.4f,3.6f,1.5f,s*25,Rose,1);
                    v.Tilt(7.8f,12.5f+s*4.8f,-5.5f,.3f,9.4f,.3f,-s*8,0xffa6d8,.9f);
                }
                v.Box(11.4f,12.5f,-5.5f,9.5f,.9f,.9f,Rose,1);
                v.Tilt(16,12.5f,-5.5f,2.8f,2.8f,1.4f,45,Honey,1);
                return;
            }
            if(part!=0) return;
            // Tattered floating shroud cloak
            v.Box(0,8.5f,0,10.5f,10,7.5f,0x3c1e5e);
            v.Box(0,13.5f,0,13.5f,7.5f,9.5f,0x5f2d8c);
            v.Box(0,16.5f,-.4f,14,2.4f,10.2f,Gold,.4f);
            // Deep pointed hooded cowl
            v.Box(0,21.5f,.5f,14.5f,10,11.5f,0x6e36a0);
            v.Tilt(0,26.8f,2.2f,11,5.2f,10.5f,0,0x904cc4);
            v.Tilt(0,29.6f,4.8f,6.5f,4,6.5f,0,0x55297c);
            // Dark shadowy recessed face + piercing twin magenta-gold eyes
            v.Box(0,20.5f,-5f,10.2f,7.5f,2.4f,Ink);
            foreach(int s in Side)
            {
                v.Box(2.6f*s,21.2f,-6.5f,2.6f,1.8f,.9f,Rose,1);
                v.Box(2.6f*s,21.4f,-7.1f,1.2f,1,.5f,Honey,1);
                // Tattered cloak tails
                v.Box(s*4.2f,3.2f,0,3.2f,6.4f,5.2f,0x502678);
                v.Box(s*4.2f,.6f,-.2f,3.4f,2,4.4f,Rose,.75f);
                v.Tilt(s*7.8f,13.5f,0,3,9.5f,3.4f,-30*s,0x8d4ec4);
            }
            v.Tilt(0,13.5f,-5.4f,3.6f,3.6f,1.2f,45,Rose,1);
            v.Tilt(0,13.5f,-6.1f,1.8f,1.8f,.7f,45,Honey,1);
        }

        // Monster 2 (Brute): Towering Obsidian Armored Juggernaut with horned helm, magma furnace & Battle-Axe!
        static void Juggernaut(VoxelCraft v,int part)
        {
            if(part==1 || part==2)
            {
                int s=part==1 ? -1 : 1;
                v.Box(5.4f*s,4.2f,0,6.6f,7.2f,8.8f,0x2e2a42);
                v.Box(5.4f*s,2.1f,-1.2f,7.2f,4.2f,10.4f,Iron);
                v.Box(5.4f*s,4.5f,-4.8f,6,1.6f,1.4f,Gold);
                v.Box(5.4f*s,.7f,-1.2f,7.4f,1.4f,10.6f,Ink);
                return;
            }
            if(part==3)
            {
                // Massive Runed Obsidian Battle-Axe
                v.frame=Matrix4x4.TRS(new Vector3(-13.5f,12,-4),Quaternion.Euler(0,0,16),Vector3.one);
                v.Box(0,2,0,2.4f,22,2.4f,Brass);
                v.Box(0,-9.2f,0,4,2.8f,4,Gold);
                v.Box(0,12,0,4.5f,4.5f,4.5f,Iron);
                v.Box(-4.8f,12,0,7.5f,11,2.6f,0x333c52);
                v.Box(-8.6f,12,0,2.2f,12.5f,1.8f,Steel);
                v.Box(-9.8f,12,0,1.2f,11.5f,1.2f,Ice,.7f);
                v.Tilt(-5.2f,12,-1.6f,3.6f,3.6f,1,45,Ember,1);
                v.Box(3.5f,12,0,4,4.2f,2.6f,Gold);
                return;
            }
            // Hulking obsidian-iron armored torso & blazing furnace grate
            v.Box(0,12,0,17.5f,13.5f,12,0x2d2a42);
            v.Box(0,13.5f,-3.4f,16.5f,9.2f,8.2f,Iron);
            v.Box(0,8.2f,-.6f,18,2.8f,12.8f,Brass);
            v.Box(0,8.2f,-7.2f,5.2f,3.4f,1.6f,Gold);
            // Blazing molten furnace core in chest
            v.Box(0,13,-7.8f,7.8f,6.4f,2.2f,0x451a2d);
            v.Tilt(0,13,-9.1f,4.8f,4.8f,1.2f,45,Ember,1);
            v.Tilt(0,13,-9.8f,2.6f,2.6f,.7f,45,Honey,1);
            // Horned Greathelm + burning crimson visor
            v.Box(0,22.2f,0,14.5f,10,11.5f,0x3b4866);
            v.Box(0,22.2f,-6f,11.5f,4.6f,1.8f,Ink);
            v.Box(0,26.8f,0,15.5f,2.4f,12.4f,Gold);
            v.Box(0,23,-6.2f,2.4f,9.5f,1.8f,Gold);
            foreach(int s in Side)
            {
                // Spiked layered pauldrons & armored arms
                v.Box(11.4f*s,15.5f,0,8.8f,7.2f,12,0x3c4a6b);
                v.Box(11.6f*s,19.4f,0,8.4f,2.2f,11,Gold);
                v.Tilt(14.5f*s,21.5f,0,2.8f,5.4f,2.8f,-24*s,Steel);
                v.Box(11.2f*s,9.5f,-2.5f,7.8f,7.4f,9.5f,Iron);
                v.Box(11.2f*s,11.2f,-7.5f,6.8f,1.8f,1.5f,Gold);
                // Burning visor eyes
                v.Box(3.4f*s,22.2f,-7.2f,3.8f,1.9f,1.1f,0xff4e3b,1);
                v.Box(3.4f*s,22.2f,-7.8f,1.8f,1,.6f,Honey,1);
                // Curved bull horns
                v.Tilt(8.6f*s,25.6f,0,3.6f,5.2f,4,-26*s,Gold);
                v.Tilt(11f*s,29.4f,0,2.6f,5.2f,3.2f,-14*s,Honey,.6f);
                v.Tilt(11.5f*s,32.5f,0,1.6f,2.8f,2,0,Ice,.8f);
            }
        }

        // Monster 3 (Boss): Bespoke Abyssal Star-Warden Sovereign (NOT a rescaled Brute!)
        static void StarWarden(VoxelCraft v,int part)
        {
            if(part==1)
            {
                // Rotating Celestial Astrolabe Halo behind shoulders (centered at y=36)
                for(int i=0;i<24;i++)
                {
                    v.frame=Matrix4x4.TRS(new Vector3(0,36,10),Quaternion.Euler(0,0,i*15),Vector3.one);
                    v.Box(0,22,0,6.2f,2.4f,2.4f,i%2==0?Gold:0x63318f,i%2==0?.5f:.7f);
                    if(i%6==0)
                    {
                        v.Tilt(0,24,-1.5f,5.4f,5.4f,2.4f,45,Violet,1);
                        v.Tilt(0,24,-2.8f,2.8f,2.8f,1.2f,45,Honey,1);
                    }
                }
                v.frame=Matrix4x4.identity;
                return;
            }
            if(part==2)
            {
                // Sweeping Obsidian-Gold Wing-Blades + Twin Floating Clawed Gauntlets
                foreach(int s in Side)
                {
                    // Sweeping Wing-Blades
                    v.Tilt(20*s,30,6,6.5f,26,4.5f,-32*s,0x2a1c42);
                    v.Tilt(23*s,34,4.5f,3.6f,24,2.8f,-32*s,Gold,.55f);
                    v.Tilt(25.5f*s,38,3.2f,2,18,1.8f,-32*s,Violet,1);
                    v.Tilt(16*s,21,8,5,18,3.5f,-18*s,Plum);
                    // Floating Armored Clawed Gauntlets on either side
                    v.Box(26*s,17,-4,9,10,9,0x34284e);
                    v.Box(26*s,22,-4,10,2.6f,10,Gold);
                    v.Tilt(26*s,17,-9.2f,4.2f,4.2f,1.4f,45,Violet,1);
                    v.Tilt(26*s,17,-10.2f,2.2f,2.2f,.8f,45,Honey,1);
                    for(int f=-1;f<=1;f++)
                        v.Box(26*s+f*2.8f,10.5f,-6,2,5.5f,2.8f,Steel);
                }
                return;
            }
            if(part==3)
            {
                // Enraged Phase-2 Blazing Crimson-Gold Solar Flames
                foreach(int s in Side)
                {
                    v.Tilt(20*s,46,2,4.5f,12,4.5f,-22*s,Red,1);
                    v.Tilt(21*s,49,0,2.4f,8,2.4f,-22*s,Honey,1);
                    v.Tilt(26*s,25,-4,4.5f,10,4.5f,0,Ember,1);
                }
                v.Tilt(0,55,0,5.5f,13,5.5f,45,Ember,1);
                v.Tilt(0,57,-2,3,8,3,45,Honey,1);
                return;
            }
            // Main Sovereign Body: Levitating Tattered Void Mantle + Dread Armor + Star-Core + 5-Spire Crown
            // Sweeping royal cloak tail
            v.Box(0,12,5,24,18,7,0x271544);
            v.Box(0,6,6,18,10,6,0x3d1e66);
            foreach(int s in Side)
            {
                v.Box(11*s,9,5.5f,6.5f,14,5,0x49237a);
                v.Box(11*s,2.5f,5.5f,6.6f,2.4f,5.2f,Gold,.6f);
            }
            // Sculpted Armored Torso & Cosmic Star-Core Reactor
            v.Box(0,22,0,22,16,14,0x2c2444);
            v.Box(0,24,-3.5f,20,11,10,0x433568);
            v.Box(0,15.5f,-.8f,22,3.4f,15,Gold);
            // Pulsing Star-Core
            v.Tilt(0,23.5f,-9.2f,9.5f,9.5f,3,45,Gold);
            v.Tilt(0,23.5f,-10.8f,7,7,2,45,Violet,1);
            v.Tilt(0,23.5f,-11.9f,3.8f,3.8f,1.2f,45,Ice,1);
            // Towering Pauldrons
            foreach(int s in Side)
            {
                v.Box(14*s,29,0,10,9,13,0x3b2c5e);
                v.Box(14.5f*s,33.5f,0,10.5f,2.8f,12,Gold);
                v.Tilt(16.5f*s,36.5f,0,3.5f,6.5f,3.5f,-22*s,Honey,.7f);
            }
            // Crowned Sovereign Head
            v.Box(0,36,0,17,13,13.5f,0x34284e);
            v.Box(0,35.5f,-7.2f,13.5f,6.5f,2.2f,Ink);
            v.Box(0,41.5f,0,18.5f,3.2f,14.5f,Gold);
            foreach(int s in Side)
            {
                v.Box(3.8f*s,36,-8.6f,4.2f,2.2f,1.2f,0xff4875,1);
                v.Box(3.8f*s,36,-9.3f,1.8f,1.1f,.6f,Honey,1);
                v.Box(7.2f*s,46,0,3.2f,8.5f,3.8f,Gold);
                v.Tilt(7.2f*s,51.2f,0,3.2f,3.2f,3.2f,45,Violet,1);
            }
            // Central Crown Spire + Blazing Star Gem
            v.Box(0,47.5f,0,4.5f,11.5f,4.5f,Honey);
            v.Tilt(0,54.5f,0,5,5,4.2f,45,0xff467e,1);
            v.Tilt(0,54.5f,-2.3f,2.4f,2.4f,1.2f,45,Ice,1);
        }

        // Pet (Familiar): Part 0..2 = Spirit Owl with Flapping Crystalline Wings, Part 3 = Ornate Ember Lantern!
        static void Familiar(VoxelCraft v,int part)
        {
            if(part==1 || part==2)
            {
                int s=part==1 ? -1 : 1;
                v.Tilt(s*6.2f,7.8f,.4f,6.2f,3.2f,2,-s*22,Jade,.88f);
                v.Tilt(s*9.4f,9.2f,.6f,4.2f,2.4f,1.5f,-s*10,0xc6ffd8,1);
                return;
            }
            if(part==3)
            {
                // Bespoke Ornate Wrought-Gold Ember Lantern (Card 5: 烬心灯)
                v.Box(0,2.5f,0,7.5f,2.2f,7.5f,Brass);
                v.Box(0,11.8f,0,8.2f,2.4f,8.2f,Gold);
                v.Box(0,14.2f,0,5.2f,2.2f,5.2f,Brass);
                v.Box(0,16.5f,0,2,3.2f,2,Gold);
                foreach(int sx in Side)foreach(int sz in Side)
                    v.Box(sx*3.1f,7.2f,sz*3.1f,1.2f,8.5f,1.2f,Gold);
                // Incandescent Inner Flame Core
                v.Tilt(0,7.2f,0,5.2f,6.2f,5.2f,45,Ember,1);
                v.Box(0,7.5f,-2.8f,3.2f,4.4f,1.6f,Honey,1);
                v.Box(0,7.8f,-3.6f,1.8f,2.4f,1,Ice,1);
                return;
            }
            // Spirit Owl / Wisp Body
            v.Box(0,6,0,8.6f,8,7,0x1fbca0);
            v.Box(0,6.2f,-3.4f,6.8f,4.8f,1.6f,0x1e355b);
            foreach(int s in Side)
            {
                v.Box(s*1.9f,6.2f,-4.5f,1.7f,2.2f,1,0xd8ffba,1);
                v.Tilt(s*3.4f,10.5f,0,2.2f,3.6f,2.2f,-s*20,Gold,.7f);
            }
            v.Tilt(0,11,0,2.8f,2.8f,2.8f,45,Honey,1);
        }
    }
}

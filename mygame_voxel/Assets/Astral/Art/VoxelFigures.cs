using UnityEngine;

namespace Astral
{
    internal static class VoxelFigures
    {
        const int Ink=0x15172e, Night=0x252748, Iron=0x435679, Steel=0x8db2ce, Ice=0xe2f7ff;
        const int Gold=0xe1a247, Honey=0xffde85, Brass=0x93532e, Cyan=0x54f7ff, Azure=0x218be1;
        const int Jade=0x46f4a8, Violet=0x935dee, Plum=0x4d3075, Red=0xc7405c, Rose=0xff7770;
        const int Skin=0xffca9b, Tan=0xb36c57;
        static readonly int[] Side = {-1,1};

        public static Mesh Make(Shape k, int part=0)
        {
            var v=new VoxelCraft();
            switch(k)
            {
                case Shape.Astra: Archer(v,part);break;
                case Shape.Vick: Alchemist(v,part);break;
                case Shape.Baal: Smith(v,part);break;
                case Shape.Grunt: Imp(v);break;
                case Shape.Archer: Wraith(v);break;
                case Shape.Brute: Golem(v,false);break;
                case Shape.Boss: Golem(v,true);break;
                case Shape.Pet: Sprite(v);break;
                case Shape.Coin:
                    v.Box(0,0,0,5,3,1.6f,Gold);v.Box(0,0,0,3,5,1.6f,Gold);
                    v.Box(0,0,-.94f,3,3,.48f,Honey,1);v.Box(0,0,-1.21f,.86f,1.9f,.3f,Brass);
                    v.Box(-1,1.2f,-1.26f,1.5f,.6f,.45f,Ice,1);break;
                case Shape.Arrow:
                    v.Box(-1,0,0,10,.85f,.85f,Honey,1);
                    v.Tilt(4,0,0,3.4f,3.4f,2,45,Cyan,1);
                    v.Box(3,0,-1.02f,4.5f,1,.8f,Ice,1);
                    foreach(int side in Side)v.Tilt(-5,side,0,3,1.4f,1,-side*32,Azure,1);
                    break;
                case Shape.Orb:
                case Shape.Hazard:
                    int shell=k==Shape.Orb ? Jade : Red;
                    int light=k==Shape.Orb ? 0xd7ffbe : 0xff793e;
                    v.Tilt(0,0,0,6,6,4,45,shell,.9f);
                    v.Tilt(.2f,.1f,-1.8f,4,4,1.2f,45,light,1);
                    v.Box(.4f,.2f,-2.65f,2,2,.8f,0xfff2ae,1);break;
            }
            return v.Finish(k+" · "+part);
        }

        static void Boots(VoxelCraft v,int trim,int pants)
        {
            foreach(int s in Side)
            {
                v.Box(3.1f*s,5.2f,.25f,4,6,5,pants);
                v.Box(3.1f*s,2.6f,0,4.8f,4.2f,5.6f,Night);
                v.Box(3.1f*s,1.4f,-1.1f,5,2.5f,7.5f,Iron);
                v.Box(3.1f*s,4.6f,-.2f,5.2f,1.3f,6,trim);
                v.Box(3.1f*s,.6f,-1,5.2f,1.2f,7.6f,Ink);
                v.Box(3.1f*s,2.4f,-4.5f,3.5f,.9f,1,trim);
            }
        }
        static void Mantle(VoxelCraft v,int dark,int mid,int edge)
        {
            v.Box(0,12,3.6f,11,11,3,dark);
            foreach(int s in Side)
            {
                v.Box(6*s,9,4.2f,3,10,2.2f,mid);
                v.Box(6*s,4,4.2f,3,1.1f,2.3f,edge);
                v.Box(3*s,6.2f,5.3f,3,5.9f,2,mid);
                v.Box(3*s,3.1f,5.3f,3,1,2.1f,edge);
                v.Box(7.7f*s,7,5,1.7f,5,1.6f,dark);
            }
        }
        static void Archer(VoxelCraft v,int part)
        {
            if(part==1){ Boots(v,Gold,0x2a4486);return; }
            if(part==2)
            {
                // Asymmetric swept limbs, a gold grip and a taut bowstring.
                v.Box(9,12,-5.4f,1.8f,6,1.9f,Brass);
                foreach(int s in Side)
                {
                    v.Tilt(10.4f,12+s*4.2f,-5.35f,1.9f,5,2,-36*s,Gold);
                    v.Tilt(11.3f,12+s*7.7f,-5.35f,1.65f,4,1.8f,15*s,Honey);
                    v.Tilt(9.7f,12+s*10.3f,-5.35f,1.55f,3.8f,2,48*s,Gold);
                    v.Tilt(8,12+s*12.1f,-5.35f,1.4f,2.5f,1.5f,-15*s,Cyan,1);
                    v.Tilt(7.2f,12+s*6.1f,-5.4f,.24f,11.8f,.35f,-9*s,0xcffbff,.95f);
                    v.Tilt(12.45f,12+s*6.3f,-5.7f,1.7f,1.7f,1.5f,45,Cyan,1);
                }
                v.Tilt(9.6f,12,-6.5f,2.5f,2.5f,1.3f,45,Honey);
                v.Tilt(9.6f,12,-7.3f,1.55f,1.55f,.8f,45,Cyan,1);return;
            }
            Mantle(v,0x1c3378,0x216ece,Cyan);
            v.Box(0,12,0,9,10,6.7f,0x2153a5);
            v.Box(0,12.2f,-3.5f,6,7,1,Ice);
            v.Box(0,10,-.4f,10,1.9f,7.8f,Brass);
            v.Box(0,10,-4.4f,3.8f,2,1,Gold);
            v.Tilt(0,10,-5,1.5f,1.5f,.7f,45,Cyan,1);
            v.Box(0,7.9f,0,12,2.7f,8,0x285dab);
            v.Box(0,6.55f,-.3f,12.2f,1,8.1f,Honey);
            v.Box(0,16,-.5f,12,2.9f,8,Azure);
            v.Tilt(0,14.7f,-4.75f,3.1f,3.1f,1.3f,45,Gold);
            v.Tilt(0,14.7f,-5.45f,1.9f,1.9f,.65f,45,Cyan,1);
            foreach(int s in Side)
            {
                v.Box(s*5.5f,13.7f,-.4f,3.2f,5.4f,5.8f,0x306ac1);
                v.Box(s*6.2f,15.5f,-.2f,4.3f,2,6,Gold);
                v.Box(s*6,16.5f,-.2f,3.1f,1.3f,4.8f,Honey);
                v.Box(s*6.7f,12,-2,3.1f,3.7f,4,Night);
                v.Box(s*6.7f,11.2f,-3.8f,3.25f,1.1f,3.1f,Gold);
                v.Box(s*6.9f,10.3f,-4,3,2.2f,2.6f,Skin);
            }
            v.Box(0,22.8f,.9f,15,13,11.5f,0x4684bc);
            v.Box(0,22,-1.45f,13,10,9.5f,Skin);
            v.Box(0,19.8f,-1.9f,10.8f,5.5f,9,Skin);
            foreach(int s in Side)
            {
                v.Box(3.15f*s,21.7f,-6.4f,2.35f,3.5f,.67f,Ink);
                v.Box(3.15f*s,21.1f,-6.8f,1.6f,1.6f,.47f,Azure,.48f);
                v.Box(3.15f*s-.4f,22.65f,-6.86f,1,1,.5f,Ice,1);
                v.Box(4.5f*s,19.75f,-6.49f,1.55f,1,.51f,0xed9383);
                v.Box(7.1f*s,22.7f,-3.75f,2,8,4.6f,0x8fd7f6);
                v.Box(7.5f*s,18.55f,-2.95f,1.55f,3.2f,3.2f,0x5bb9e6);
                v.Box(7.6f*s,19.1f,-4.7f,1.25f,2.6f,1.25f,Honey,.36f);
                v.Box(8.2f*s,23.3f,-.6f,2.8f,2.7f,3.7f,Tan);
                v.Tilt(9.5f*s,24.6f,-1.2f,4.6f,1.8f,2.4f,s*30,Skin);
                v.Box(6.4f*s,24.95f,.4f,3.6f,5.5f,9.8f,0xabe6ff);
            }
            v.Box(0,27.25f,-.1f,14,5.5f,12.9f,0xbceaff);
            v.Box(-.5f,29.6f,.3f,11,2,10.8f,Ice);
            // Split fringe, diadem and a braided side ponytail.
            for(int i=0;i<5;i++)
            {
                float x=-5.6f+i*2.65f;
                float h=i==1 ? 5.1f : i==4 ? 4.4f : 2.8f;
                v.Box(x,27.4f-h*.5f,-6.48f,2.85f,h,1.38f,i%2==0?0xa7dbf6:Ice);
            }
            v.Box(-.2f,26.9f,-7.2f,13.5f,1,1,Gold);
            v.Tilt(0,27.4f,-7.94f,3.7f,3.7f,1,45,Honey);
            v.Tilt(0,27.4f,-8.55f,2.2f,2.2f,.8f,45,0x24c7fa,1);
            v.Box(-7,27.2f,4.5f,5,4.6f,5,Gold);
            v.Box(-10,26,5.4f,4.8f,6.1f,5.5f,Ice);
            v.Box(-11.3f,21.8f,6.3f,4.7f,5.5f,5.3f,0x9bdafa);
            v.Box(-12,17.6f,7.6f,3.2f,4.7f,4.8f,0x659ace);
            v.Box(-12.4f,14.2f,8.6f,2,2.7f,3,Azure);
            v.Tilt(-8.5f,29.8f,2.2f,2.4f,7.3f,2.5f,34,Azure);
            v.Tilt(-10.4f,31.6f,2.1f,1.5f,5,1.5f,45,Cyan,.85f);
        }
        static void Alchemist(VoxelCraft v,int part)
        {
            if(part==1){Boots(v,0x9392d9,Plum);return;}
            if(part==2)
            {
                v.Box(9.6f,10.7f,-4.4f,1.7f,21,1.7f,Brass);
                v.Box(9.6f,5,-4.4f,1.95f,5,2.1f,Plum);
                v.Box(9.6f,19.4f,-4.4f,3,2.3f,3,Gold);
                foreach(int s in Side)v.Tilt(9.6f+s*2.7f,22.4f,-4.4f,1.25f,6,2.2f,28*s,Honey);
                v.Tilt(9.6f,24,-4.4f,4.4f,4.4f,4.4f,45,0x23cd91,.78f);
                v.Tilt(9.6f,24,-6.8f,2.2f,2.2f,1,45,0xc2ff82,1);return;
            }
            Mantle(v,0x271756,Plum,Jade);
            v.Box(0,10,0,11,11,8,Plum);v.Box(0,6.7f,0,13,4,8.6f,0x713ead);
            v.Box(0,8.6f,-.4f,12,2,9,Brass);
            v.Box(0,13,-4.5f,4,8,1,Ink);v.Box(0,16,0,13,3,9,Violet);
            v.Tilt(0,14,-5.4f,3,3,1,45,Jade,1);
            foreach(int s in Side)
            {
                v.Box(6.9f*s,12,-1,4,7,6,0x7243af);
                v.Box(7*s,10.5f,-2,4.3f,2,5,Gold);v.Box(7*s,9,-3.6f,3.8f,3.7f,4,Night);
                v.Box(5*s,7.5f,-4.4f,2.8f,3.2f,2.2f,0x1e926d);v.Box(5*s,8.5f,-5.6f,1,1.5f,1,Jade,1);
                v.Box(5*s,9.6f,-4.4f,1.7f,1.2f,1.6f,Honey);
            }
            v.Box(0,23.4f,.8f,15.7f,13,13,Plum);v.Box(0,28.6f,2.2f,12.4f,5,13,Violet);
            v.Box(-2,31.1f,3,9.4f,4,9,0x7954cb);v.Box(-5.8f,32.6f,4,6.3f,2.7f,5.3f,Plum);
            v.Box(-9,31.5f,4,2.5f,2.6f,3.2f,Honey);
            v.Box(0,22,-2,13,10,10,Ink);
            v.Box(0,24,-6.7f,14,1.8f,1.1f,Brass);
            foreach(int s in Side)
            {
                v.Box(3.5f*s,23,-7.2f,5.9f,5.3f,2.7f,Gold);v.Box(3.5f*s,23,-8.8f,4.5f,4,1.2f,0x127f76);
                v.Box(3.5f*s,23.3f,-9.45f,3.25f,2.65f,.6f,Jade,1);v.Box(3.5f*s-.7f,24,-9.85f,1.2f,1,.4f,Ice,1);
                v.Box(7.4f*s,23,-1,2.7f,7.5f,8,0x673ba1);
                v.Box(7.7f*s,18.8f,-2,2.4f,2,4.5f,Gold);
            }
            v.Box(0,20.4f,-7.8f,4.8f,3.7f,5,Steel);
            v.Box(0,19.5f,-10.5f,3.8f,3,3.6f,Ice);v.Box(0,18.7f,-12.4f,2.4f,2.2f,1.8f,Steel);
            v.Box(0,27,-6.7f,14,.9f,1,Gold);v.Tilt(0,28,-7.4f,2.8f,2.8f,1,45,Jade,1);
        }
        static void Smith(VoxelCraft v,int part)
        {
            if(part==1){Boots(v,0xfc8c38,Iron);return;}
            if(part==2)
            {
                v.frame=Matrix4x4.TRS(new Vector3(9.5f,10,-6),Quaternion.Euler(0,0,-14),Vector3.one);
                v.Box(0,0,0,1.9f,9,2,Brass);v.Box(0,-4,0,3.5f,2,3,Gold);
                v.Box(0,4,0,10,2.6f,3,Gold);v.Box(0,11,0,6,12,2.4f,Steel);
                v.Box(-2.7f,11,-.1f,1.2f,12,2.65f,Ice);
                v.Box(0,11,-1.4f,2.5f,10,.9f,Iron);v.Box(0,11,-1.9f,.9f,9,.5f,0xff8145,1);
                v.Box(0,17.5f,0,4,2.2f,2,Steel);v.Box(0,19,0,2,1.5f,1.5f,Ice);return;
            }
            Mantle(v,0x782634,Red,Gold);
            v.Box(0,11,0,14,10,9,Iron);v.Box(0,14,-2,14,5,6,Steel);
            v.Box(0,8,0,15,2.5f,10,Brass);v.Box(0,8,-5,4.3f,3,1.4f,Honey);
            v.Box(0,13,-5.8f,6,6,2,Brass);v.Tilt(0,13,-7,3.6f,3.6f,1,45,0xff7035,1);
            v.Tilt(0,13,-7.6f,2,2,.5f,45,Honey,1);
            foreach(int s in Side)
            {
                v.Box(8.4f*s,12,-.5f,5,7,6,Iron);v.Box(8.5f*s,10,-2,5.1f,4.6f,6,Brass);
                v.Box(8.5f*s,9,-3.4f,5.3f,3,5,Gold);v.Box(8.5f*s,15.3f,0,6,4.6f,10,0xbb6028);
                v.Box(8.5f*s,17.7f,0,5.3f,1.4f,8,Gold);v.Box(8.5f*s,14.4f,-5,4,1.4f,1,Honey);
            }
            v.Box(0,22,0,15,12,12,0x59394b);v.Box(0,22,-3,13,8.7f,7.5f,Tan);
            v.Box(0,18,-4,11,5,8,0x963c27);v.Box(0,15.8f,-5,7,3,6,0xb64824);
            v.Box(0,15.3f,-7.8f,3,3,1.5f,Gold);
            v.Box(0,26.3f,.2f,16,6,13.6f,Iron);v.Box(0,29,.2f,12,3,11,Steel);
            v.Box(0,26,-.4f,3,9.7f,14,Gold);v.Box(0,24.7f,-6.6f,16,2,2,Gold);
            foreach(int s in Side)
            {
                v.Box(3*s,22.5f,-6.98f,3,1.6f,1,Ink);v.Box(3*s,22.4f,-7.51f,1.5f,1.4f,.4f,0xffb633,1);
                v.Tilt(3*s,19.6f,-8.3f,6.5f,2.5f,2.4f,-15*s,0xf38b3d);
                v.Box(7.5f*s,23,0,2.4f,7.4f,8,Brass);v.Box(9.4f*s,26,1,3,3,4,Honey);
                v.Box(10.8f*s,28.7f,1,2.4f,4.7f,3.4f,Ice);
            }
            v.Box(0,20.5f,-7.6f,3.3f,2.5f,2.8f,Skin);
        }
        static void Imp(VoxelCraft v)
        {
            v.Box(0,7,0,13,9,10,0xa33454);v.Box(0,10,0,10,6,8,0xde4960);
            v.Box(0,7,-4.8f,10,5,2,0x481f3f);
            foreach(int s in Side)
            {
                v.Box(4*s,2.2f,-1,4.5f,4.4f,6.6f,0x5b2c51);
                v.Box(6.1f*s,11,.4f,3,4.7f,4,0xff9957);
                v.Box(6.9f*s,14,.4f,1.8f,3,3,0xffdb85);
                v.Tilt(2.8f*s,8,-6,2.9f,1.7f,1.2f,15*s,0xffec96,1);
                v.Box(2.5f*s,5.9f,-6,1,1.65f,1,Ice);
                v.Box(7*s,5.4f,-1,3.6f,4,5,Red);
            }
        }
        static void Wraith(VoxelCraft v)
        {
            v.Box(0,7,0,9,8,6,0x552973);
            v.Box(0,12,0,14,10,10,0x8349ac);v.Box(0,16,0,10,5,8,0xb66ccb);
            v.Box(0,12,-4.7f,10,7,2,0x331d4e);v.Box(0,12,-6,7.5f,2,1,0xfe587d,1);
            v.Tilt(0,13,-6.6f,2.4f,2.4f,1,45,Honey,1);
            foreach(int s in Side)
            {
                v.Tilt(s*7,12,0,2.7f,10,3,-36*s,0xe296da);
                v.Box(s*4,3.3f,0,2.8f,6,5,0x733e9e);v.Box(s*4,.9f,-.2f,2.9f,1.8f,4,Rose,.7f);
            }
            v.Box(7,8,-5,1.3f,13,1.3f,Brass);v.Tilt(7,15,-5,3.8f,3.8f,2,45,Rose,1);
        }
        static void Golem(VoxelCraft v,bool king)
        {
            float scale=king ? 1.78f : 1;
            v.frame=Matrix4x4.Scale(Vector3.one*scale);
            int plate=king ? 0x644283 : 0xb65542;
            int trim=king ? Gold : 0xe49657;
            v.Box(0,10,0,16,13,11,0x422947);
            v.Box(0,12,-3,15,8,8,plate);
            v.Tilt(0,11,-7.5f,6,6,3,45,0x77203d);
            v.Tilt(0,11,-9,3.6f,3.6f,1.4f,45,0xff4859,1);
            v.Box(0,18,0,13,9,10,plate);v.Box(0,18,-5.4f,10,4,1.6f,Ink);
            v.Box(0,21,0,14,2,11,trim);
            foreach(int s in Side)
            {
                v.Box(5*s,3,0,6.7f,6,9,0x482c49);v.Box(5*s,2,-1,7,3.9f,10,plate);
                v.Box(10*s,11,0,7.2f,10,10,Iron);v.Box(10*s,14,0,8,6,11,plate);
                v.Box(10*s,17,0,8,1.8f,10,trim);v.Box(10*s,7,-3,7.6f,6,9,plate);
                v.Box(10*s,9.6f,-3,7.7f,1.6f,9.2f,trim);v.Box(3*s,18,-6.4f,3.4f,1.6f,1,0xff724c,1);
                v.Box(7*s,22,0,3.4f,4,4,trim);v.Box(8*s,24,0,2.3f,3.4f,3,0xffde9b);
                if(king)
                {
                    v.Tilt(14*s,18,1,3.9f,13,5,-26*s,0xb9548d);
                    v.Tilt(15.8f*s,22.5f,1,3.9f,4,5.2f,-26*s,0xff8799,.8f);
                    v.Box(4*s,24,0,3,7,4,Gold);
                    v.Tilt(4*s,28,0,2.7f,2.7f,3,45,0xff7561,1);
                }
            }
            if(king){v.Box(0,25,0,3.5f,9,4,Honey);v.Tilt(0,29,0,4,4,4,45,0xff3b6d,1);}
        }
        static void Sprite(VoxelCraft v)
        {
            v.Box(0,5,0,8,7,6,0x1fbca0);v.Box(0,5,-3,6.4f,4.3f,1.5f,0x20365b);
            foreach(int s in Side)
            {
                v.Box(s*1.7f,5,-4,1.4f,2,1,0xc8ffad,1);
                v.Tilt(s*5,7.4f,.2f,2.6f,6,3,-35*s,Jade,.83f);
            }
            v.Tilt(0,9,0,2,2,2,45,Honey,1);
        }
    }
}

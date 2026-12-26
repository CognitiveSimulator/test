using UnityEngine;
using Rnd=System.Random;

namespace Astral
{
    internal static class VoxelLandscape
    {
        const int Dark=0x121932, Stone=0x354365, Edge=0x697ea0, Bronze=0xa56b42;
        const int Gold=0xe8b15b, Hot=0xffe89e, Turquoise=0x61f5f4, Lapis=0x2166ae;
        static readonly int[] Basalt={0x202d49,0x2a3556,0x313e66,0x33486b,0x25344e};
        static readonly int[] Tile={0x384d68,0x354967,0x364966,0x334761,0x394b66,0x34465e};
        static readonly int[] TileDusk={0x423557,0x3d3050,0x46385c,0x3b2e4d,0x493b5e};
        static readonly int[] TileJade={0x254b58,0x224652,0x29525e,0x20424e,0x2b5763};
        static readonly int[] Turf={0x28757c,0x22677c,0x33698e,0x2a8b8b};
        static readonly int[] Stems={0x307788,0x3eabac,0x267a89,0x499aa8};
        static readonly int[] StemsAlt={0x594d92,0x806ec5,0xa385e4,0x6457ac};
        static readonly int[] Signs={-1,1};
        static int Choose(int[] palette,Rnd r)=>palette[r.Next(palette.Length)];
        static Matrix4x4 Place(float x,float y,float z,float degrees=0,float size=1)=>
            Matrix4x4.TRS(new Vector3(x,y,z),Quaternion.Euler(0,degrees,0),Vector3.one*size);

        static void Flowers(VoxelCraft c,Rnd r,float x,float y,float z,float scale,bool lilac)
        {
            var prev=c.frame;
            c.frame=prev*Place(x,y,z,r.Next(60),scale);
            for(int i=0;i<5;i++)
            {
                float h=r.Next(3,10);
                var tint=Choose(lilac?StemsAlt:Stems,r);
                c.Tilt((i-2)*2,h*.42f,r.Next(-3,4),2.2f,h,2.2f,28-14*i,tint);
            }
            if(r.Next(3)==1) c.Box(1,8,0,2.4f,2.5f,2.5f,lilac?0xfab5e8:Hot,.9f);
            c.frame=prev;
        }

        static void RockCrystal(VoxelCraft c,float x,float y,float z,float scale,float angle,bool violet)
        {
            var prev=c.frame;
            c.frame=prev*Matrix4x4.TRS(new Vector3(x,y,z),Quaternion.Euler(-4,21,angle),Vector3.one*scale);
            int[] colors=violet ? new[]{0x413287,0x7355d0,0xad84f5,0xe3b7ff} :
                                  new[]{0x164481,0x1679bd,0x2dcddf,0x9cfff9};
            c.Box(0,4,0,7,8,7,colors[0]);c.Box(0,10,0,6.9f,8.2f,6.9f,colors[1],.35f);
            c.Box(0,16,0,5.1f,5,5.1f,colors[2],.7f);c.Box(0,19.6f,0,3.1f,2.5f,3.1f,colors[3],.94f);
            c.Box(0,21.3f,0,1.65f,1.4f,1.65f,colors[3],1);
            c.Box(-1.9f,9.5f,-3.5f,1.4f,7.5f,.55f,colors[2],.91f);
            c.Box(-1.3f,15.2f,-2.6f,1,4.6f,.55f,colors[3],1);
            c.frame=prev;
        }
        static void Geode(VoxelCraft c,float x,float z,float scale,bool violet=false)
        {
            RockCrystal(c,x-4*scale,1,z,scale*.81f,21,violet);
            RockCrystal(c,x+2*scale,1,z+3,scale*1.37f,-6,violet);
            RockCrystal(c,x+5*scale,1,z-3,scale*.65f,-33,violet);
        }
        static void Obelisk(VoxelCraft c,float x,float z,float scale,int rune)
        {
            var old=c.frame;
            c.frame=old*Place(x,0,z,17,scale);
            c.Box(0,2,0,22,5,22,Dark);c.Box(0,5,0,19,3,19,Edge);
            c.Box(0,8,0,16,3,16,Bronze);c.Box(0,18,0,14,18,14,Stone);
            c.Box(0,18,-7,7,13,1,Dark);c.Box(0,18,-7.7f,1.3f,8,1,rune,1);
            c.Tilt(0,20,-8,3.1f,3.1f,1,45,rune,1);
            c.Box(0,28,0,16,3,16,Bronze);c.Box(0,30.7f,0,19,2.6f,19,Edge);
            c.Box(0,33,0,16,2.3f,16,Dark);c.Box(0,34.7f,0,12,1.4f,12,Gold);
            c.Tilt(0,43,0,8.6f,8.6f,8.6f,45,rune,.92f);
            c.Tilt(0,43,-4.6f,4.4f,4.4f,1,45,Hot,1);
            foreach(int s in Signs)c.Tilt(s*7,36.5f,0,2.4f,8,3,-26*s,Gold);
            c.frame=old;
        }
        public static Mesh Halo()
        {
            var v=new VoxelCraft();
            for(int i=0;i<72;i++)
            {
                var rot=Quaternion.AngleAxis(i*5,Vector3.forward);
                v.frame=Matrix4x4.Rotate(rot);
                if(i%18>=2 && i%18<=16)
                {
                    v.Box(0,94,0,8.4f,3.3f,3,0x8f6348);
                    v.Box(0,95,-1.8f,8.3f,.8f,1,0xffdb92,.69f);
                    v.Box(0,89,0,7.9f,.64f,1.2f,0x62abc2,.64f);
                }
                if(i%3==0)v.Box(0,101,0,.72f,i%6==0?8:3,1,0xe5ba72,.67f);
                if(i%6==3)v.Tilt(0,93.2f,-2,3.6f,3.6f,2,45,0x53dadd,1);
                if(i%18==0)
                {
                    v.Tilt(0,94,0,13,13,5,45,Bronze);
                    v.Tilt(0,94,-3,10,10,3.5f,45,Gold);
                    v.Tilt(0,94,-5.1f,7,7,3,45,0x194271);
                    v.Star(0,94,-7,5,Turquoise);
                    v.Tilt(0,110,0,4.5f,4.5f,2,45,Hot,.85f);
                }
            }
            return v.Finish("Celestial astrolabe");
        }

        public static Mesh Lobby()
        {
            var v=new VoxelCraft();var random=new Rnd(771);
            for(int i=-9;i<=9;i++)for(int j=-6;j<=6;j++)
            {
                float r=i*i/85f + j*j/38f;
                if(r>1.05f+random.Next(-9,9)*.01f) continue;
                float x=i*15,z=j*18;
                float depth=21+random.Next(35)+Mathf.Max(0,1-r)*55;
                float top=r>.6f ? random.Next(-6,2) : -1;
                v.Box(x,top-depth*.5f,z,15.1f,depth,18.1f,Choose(Basalt,random));
                v.Box(x,top-5,z,15.3f,5.4f,18.3f,Stone);
                v.Box(x,top,z,15.4f,5.5f,18.3f,r>.66f?Choose(Turf,random):Choose(Tile,random));
                if(r>.59f && random.Next(4)!=0)
                    Flowers(v,random,x,top+2,z,random.Next(7,17)*.1f,i<0);
                if(r>.55f && j<0 && random.Next(3)!=0)
                {
                    float hang=random.Next(6,34);
                    v.Box(x-3,top-hang*.5f,z-9.5f,4,hang,3,0x1a595f);
                    v.Box(x+1,top-hang*.31f,z-9.5f,3,hang*.62f,3,0x29878a);
                    v.Box(x-3,top-hang,z-9.5f,3,4,3,0x4cb0a0,.4f);
                }
                if(r>.7f && random.Next(4)==0)
                    v.Box(x-1,top-depth-7,z,8,8,9,Choose(Basalt,random));
            }
            for(int step=0;step<4;step++)
            {
                float baseY=3+step*3;
                float radius=80-6*step;
                for(int row=-6;row<=6;row++)
                {
                    int cut=Mathf.Max(Mathf.Abs(row)-3,0);
                    float half=radius*(1-.135f*cut);
                    v.Box(0,baseY,row*radius/6.5f,2*half,3.3f,radius/6.5f+.08f,
                          step==0 ? Dark : step==1?Gold:step==2?Edge:0x3d5878);
                }
            }
            for(int i=0;i<32;i++)
            {
                v.frame=Place(0,13.85f,0,i*11.25f);
                v.Box(0,0,52,9.8f,.6f,1.4f,i%4==0?Hot:Gold,.58f);
                v.Box(0,0,44,8.8f,.5f,.63f,0x7bd1de,.6f);
                if(i%4==0)
                {
                    v.Box(0,.3f,47,2.6f,.7f,8,Turquoise,1);
                    v.Box(0,.3f,46,6,.75f,2,Turquoise,1);
                }
            }
            v.frame=Matrix4x4.identity;
            Geode(v,-98,29,1.86f,true);Geode(v,97,25,2.02f);
            Geode(v,113,-33,1.25f);Geode(v,-109,-35,.97f,true);
            Obelisk(v,87,68,1.2f,Turquoise);Obelisk(v,-84,65,.84f,0xffc685);
            for(int i=0;i<19;i++)Flowers(v,random,random.Next(77,117)*(i%2==0?1:-1),2,random.Next(-42,40),1,false);
            return v.Finish("Starfall · suspended sanctuary");
        }
        public static Mesh Distance()
        {
            var v=new VoxelCraft(); var rnd=new Rnd(187);
            foreach(var a in new []{new Vector3(280,161,.47f),new Vector3(335,94,.23f),
                new Vector3(605,186,.64f),new Vector3(574,110,.29f),new Vector3(262,267,.91f),
                new Vector3(633,301,1.25f),new Vector3(394,302,.38f),new Vector3(532,270,.25f)})
            {
                v.frame=Place(a.x-320,180-a.y,0,0,a.z);
                for(int i=-4;i<=4;i++)
                {
                    float h=rnd.Next(12,30)+(4-Mathf.Abs(i))*12;
                    v.Box(i*9,-h*.5f,0,9.1f,h,12,rnd.Next(2)==1?0x283864:0x202d55,.48f);
                    v.Box(i*9,0,0,9.3f,4,12,0x36587f,.69f);
                    if(i%2==1)
                    {
                        float column=rnd.Next(17,53);
                        v.Box(i*9,column*.5f,1,8,column,10,0x304871,.49f);
                        v.Box(i*9,column,1,11,3,12,0x5380a0,.5f);
                        v.Box(i*9,column*.7f,-4.2f,1.5f,6,1,Turquoise,.65f);
                    }
                }
                v.Tilt(0,21,0,9,9,6,45,0x64b8e6,.55f);
            }
            return v.Finish("Far citadels");
        }

        // Full 1600x960 sanctuary expanse (x in [-800,800], z in [-780,780] for 38-deg pitch)
        public static Mesh Arena(int chapter)
        {
            var v=new VoxelCraft();var r=new Rnd(887+chapter);
            int rune=chapter%3==1?0xb597ff:chapter%3==2?0xffbb78:0x50c3ce;
            int[] floorPal=chapter%3==1?TileDusk:chapter%3==2?TileJade:Tile;
            const float step=44f;
            // Solid dark foundation slab underneath all tiles
            v.Box(0,-3.4f,0,1760,4,1720,Dark);
            for(int z=-18;z<=18;z++)for(int x=-19;x<=19;x++)
            {
                float cx=x*step,cz=z*step;
                bool border=Mathf.Abs(x)>=18 || Mathf.Abs(z)>=16;
                v.Box(cx,-1.1f,cz,step-.9f,2.2f,step-.9f,Choose(floorPal,r));
                if(!border && r.Next(6)==0)
                    v.Box(cx+r.Next(-14,14),.1f,cz+r.Next(-14,14),r.Next(3,8),.26f,2.4f,0x496082);
                if(border)
                {
                    float height=r.Next(6,16);
                    v.Box(cx,height*.5f,cz,step-.8f,height,step-.8f,Choose(Basalt,r));
                    v.Box(cx,height,cz,step-.4f,1.4f,step-.4f,0x4c6e89);
                    if(r.Next(2)==0) Flowers(v,r,cx,height+1,cz,1.15f,chapter%3==1);
                }
                else if((Mathf.Abs(x)==17 || Mathf.Abs(z)==15) && r.Next(5)==0)
                    Flowers(v,r,cx,0,cz,.68f,chapter%3!=0);
            }
            // Grand Central Celestial Astrolabe Rings at (0,0)
            for(int i=0;i<64;i++)
            {
                v.frame=Place(0,.3f,0,i*5.625f);
                v.Box(0,0,92,8.8f,.32f,1.4f,0x587394);
                if(i%8<5) v.Box(0,0,85,7.8f,.3f,1.8f,0x4e6483);
                if(i%8==0)
                {
                    v.Box(0,0,72,2.8f,.35f,22,0x6483a3);
                    v.Box(0,.28f,88,6.2f,.42f,6.2f,rune,.62f);
                }
            }
            // Cardinal avenues running N/S/E/W across the big map
            v.frame=Matrix4x4.identity;
            for(int s=-1;s<=1;s+=2)
            {
                v.Box(s*430,.2f,-32,640,.3f,2.4f,0x4a6180);
                v.Box(s*430,.2f,32,640,.3f,2.4f,0x4a6180);
                v.Box(-32,.2f,s*390,2.4f,.3f,560,0x4a6180);
                v.Box(32,.2f,s*390,2.4f,.3f,560,0x4a6180);
            }
            // Four outer sanctuary sub-plazas at (+-420, +-355)
            foreach(int sx in Signs)foreach(int sz in Signs)
            {
                float px=420*sx, pz=355*sz;
                for(int i=0;i<24;i++)
                {
                    v.frame=Place(px,.3f,pz,i*15);
                    v.Box(0,0,58,14,.3f,2.2f,i%3==0?Bronze:0x546b89);
                    if(i%6==0) v.Box(0,.35f,58,5.5f,.45f,5.5f,rune,.75f);
                }
                v.frame=Matrix4x4.identity;
                v.Tilt(px,.45f,pz,12,12,1.2f,45,rune,.7f);
                Obelisk(v,px-78*sx,pz-68*sz,.72f,rune);
                Geode(v,px+76*sx,pz+62*sz,.95f,chapter%3==1);
            }
            // Perimeter curbing, rhythmic sentinel obelisks & crystal clusters
            v.frame=Matrix4x4.identity;
            foreach(int s in Signs)
            {
                for(int x=-16;x<=16;x++)
                {
                    v.Box(x*44,1.2f,690*s,42,2.6f,5,0x223551);
                    v.Box(x*44,2.8f,690*s,42,.9f,1.8f,x%3==0?rune:0x647790,x%3==0?.72f:0);
                }
                for(int z=-15;z<=15;z++)
                {
                    v.Box(s*764,1.2f,z*44,5,2.4f,42,0x21324c);
                    v.Box(s*764,2.6f,z*44,1.8f,1,42,z%3==0?rune:0x647790,z%3==0?.72f:0);
                }
                for(int k=-2;k<=2;k++)
                {
                    Obelisk(v,k*310,722*s,.76f,rune);
                    Geode(v,k*310+145,716*s,.92f,(k&1)==0);
                }
                for(int k=-1;k<=1;k++)
                {
                    Obelisk(v,788*s,k*410,.72f,rune);
                    Geode(v,786*s,k*410+195,.88f,chapter%3==1);
                }
            }
            return v.Finish("Starfall · expanse "+chapter);
        }
        public static Mesh Gate(int index)
        {
            var v=new VoxelCraft();
            int rune=index==0 ? 0x7591af : index==1 ? 0x4bffb9 : index==2 ? 0xffca57 : 0xe34f70;
            for(int i=0;i<24;i++)
            {
                v.frame=Place(0,.5f,0,i*15);
                v.Box(0,0,25,6.8f,1.2f,6,0x22304b);
                v.Box(0,.84f,25,6.1f,1.1f,4,i%3==0?Bronze:0x485b76);
                v.Box(0,1.57f,25,3,.63f,1.1f,rune,index==0?.2f:1);
                v.Box(0,.62f,19,5.1f,.54f,1.2f,rune,index==0?.2f:1);
                if(i%6==0)
                {
                    v.Box(0,1,29,7.5f,2,7.5f,0x4c5265);
                    v.Box(0,2.3f,29,5,1.1f,5,index==0?Edge:Gold);
                    v.Box(0,3.1f,29,3.5f,.75f,3.5f,rune,.93f);
                    v.Box(0,.37f,9,1.8f,.5f,14,rune,index==0?.2f:.93f);
                }
            }
            return v.Finish("Gate "+index);
        }
    }
}

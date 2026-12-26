using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Astral
{
    // A cut block carries one palette entry. Independent face vertices keep hard edges
    // and allow us to bake a soft contact gradient into the lower edge of each block.
    internal sealed class VoxelCraft
    {
        readonly List<Vector3> points = new List<Vector3>();
        readonly List<Vector3> normals = new List<Vector3>();
        readonly List<Color32> colors = new List<Color32>();
        readonly List<Vector2> uv = new List<Vector2>();
        readonly List<int> indices = new List<int>();
        public Matrix4x4 frame = Matrix4x4.identity;
        public float antiZFight;
        int boxSeq;
        public static Color32 Swatch(int c, float a=1) =>
            new Color32((byte)(c>>16),(byte)(c>>8),(byte)c,(byte)Mathf.RoundToInt(Mathf.Clamp01(a)*255));
        public void Clear()
        {
            points.Clear(); normals.Clear(); colors.Clear(); uv.Clear(); indices.Clear();
            frame = Matrix4x4.identity;
            boxSeq = 0;
        }
        public Mesh Finish(string name)
        {
            var m = new Mesh {name=name}; Upload(m); Clear(); return m;
        }
        public void Upload(Mesh m)
        {
            m.Clear(false);
            if (points.Count > 65534) m.indexFormat=IndexFormat.UInt32;
            m.SetVertices(points); m.SetNormals(normals); m.SetColors(colors);
            m.SetUVs(0,uv); m.SetTriangles(indices,0);
        }
        void Triangles()
        {
            int n=points.Count;
            indices.Add(n); indices.Add(n+1); indices.Add(n+2);
            indices.Add(n); indices.Add(n+2); indices.Add(n+3);
        }
        public void Quad(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Color32 color,
                         Vector2 u,Vector2 v,Vector2 w,Vector2 t)
        {
            Triangles();
            points.Add(a);points.Add(b);points.Add(c);points.Add(d);
            uv.Add(u);uv.Add(v);uv.Add(w);uv.Add(t);
            for(int i=0;i<4;i++){colors.Add(color);normals.Add(Vector3.up);}
        }
        void Face(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Vector3 normal,Color32 color,bool side,float glow)
        {
            Triangles();
            points.Add(a); points.Add(b); points.Add(c); points.Add(d);
            float bottom=side ? .76f : 1f;
            uv.Add(new Vector2(bottom,glow));uv.Add(new Vector2(1f,glow));uv.Add(new Vector2(1f,glow));uv.Add(new Vector2(bottom,glow));
            for(int i=0;i<4;i++){normals.Add(normal); colors.Add(color);}
        }
        public void Box(float x,float y,float z,float w,float h,float depth,int rgb,float glow=0)
        {
            if (antiZFight > 0f)
            {
                float b = (++boxSeq) * antiZFight;
                w += b; h += b; depth += b;
            }
            var mid=frame.MultiplyPoint3x4(new Vector3(x,y,z));
            var i=frame.MultiplyVector(Vector3.right);
            var j=frame.MultiplyVector(Vector3.up);
            var k=frame.MultiplyVector(Vector3.forward);
            var dx=i*(.5f*w); var dy=j*(.5f*h); var dz=k*(.5f*depth);
            var a=mid-dx-dy-dz;var b0=a+dy*2;var c=b0+dx*2;var d=a+dx*2;
            var e=a+dz*2;var f=b0+dz*2;var g=c+dz*2;var l=d+dz*2;
            var color=Swatch(rgb,glow);
            float gClamped=Mathf.Clamp01(glow);
            Face(a,b0,c,d,-k,color,true,gClamped);Face(l,g,f,e,k,color,true,gClamped);
            Face(e,f,b0,a,-i,color,true,gClamped);Face(d,c,g,l,i,color,true,gClamped);
            Face(b0,f,g,c,j,color,false,gClamped);Face(e,a,d,l,-j,color,false,gClamped);
        }
        public void Tilt(float x,float y,float z,float w,float h,float depth,float degrees,int rgb,float glow=0)
        {
            var old=frame;
            frame=old*Matrix4x4.TRS(new Vector3(x,y,z),Quaternion.Euler(0,0,degrees),Vector3.one);
            Box(0,0,0,w,h,depth,rgb,glow);frame=old;
        }
        public void Star(float x,float y,float z,float size,int rgb)
        {
            Tilt(x,y,z,size*.92f,size*.92f,size*.44f,45,rgb,1);
            Box(x,y,z,size*.4f,size*2.72f,size*.36f,rgb,1);
            Box(x,y,z,size*2,size*.4f,size*.28f,rgb,1);
        }
    }
}

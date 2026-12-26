Shader "Astral/Dusk"
{
    Properties { _TimeOfDay ("Clock",Float)=0 _SkyTone ("Sky tone",Color)=(1,1,1,1) }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Background" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            Cull Off
            ZWrite Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _TimeOfDay;
            float4 _SkyTone;
            CBUFFER_END
            struct Output { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
            Output Vert(float3 p:POSITION, float2 uv:TEXCOORD0)
            {
                Output o; o.pos=TransformObjectToHClip(p);o.uv=uv;return o;
            }
            float Hash(float2 p)
            {
                float3 h = frac(float3(p.xyx)*float3(.1031,.1030,.0973));
                h += dot(h,h.yzx+33.33);
                return frac((h.x+h.y)*h.z);
            }
            float Noise(float2 p)
            {
                float2 i=floor(p),f=frac(p);
                f=f*f*(3-2*f);
                return lerp(lerp(Hash(i),Hash(i+float2(1,0)),f.x),
                            lerp(Hash(i+float2(0,1)),Hash(i+1),f.x),f.y);
            }
            half4 Frag(Output v) : SV_Target
            {
                float2 uv = v.uv;
                float2 p = uv*float2(640,360);
                float2 c = (p-float2(447,188))/float2(246,199);
                float focus = saturate(1-dot(c,c));
                float3 col = lerp(float3(.048,.059,.149),float3(.122,.211,.382),focus);
                float time = _TimeOfDay;
                float2 q = floor(p*.60)/(.60*68);
                float cloud = Noise(q*1.2+time*.008)*.57 + Noise(q*2.4)*.26 + Noise(q*5.2)*.13 + Noise(q*10.7)*.04;
                float veil = saturate(1-abs(uv.y-.85+.56*uv.x+.13*sin(uv.x*7.1)+(cloud-.4)*.54)*3.6);
                float aurora = veil*veil*cloud;
                col += float3(.083,.19,.276) * aurora;
                col += float3(.09,.036,.135)*saturate((cloud-.36)*2)*focus;
                col += float3(.045,.073,.10)*exp(-abs(uv.y-.25)*11);
                float2 cell=floor(p/9);
                float density=Hash(cell);
                float2 d = frac(p/9)*9-2-5*float2(Hash(cell+44),Hash(cell+733));
                float star = density>.65 ? saturate((.4+.69*pow(density,9))-length(d)) : 0;
                col += star*(.7+.26*sin(density*1291+time*2))*float3(.74,.92,1);
                col *= .36+.64*smoothstep(.18,.64,uv.x);
                col *= 1-.35*length(uv-.5);
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    col = SRGBToLinear(col);
                #endif
                return half4(col*_SkyTone.rgb,1);
            }
            ENDHLSL
        }
    }
}

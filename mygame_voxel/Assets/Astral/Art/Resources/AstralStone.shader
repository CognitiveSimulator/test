Shader "Astral/Chiseled"
{
    Properties { _Flash ("Flash", Range(0,1)) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" "Queue" = "Geometry" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Flash;
            CBUFFER_END
            struct Input { float3 pos : POSITION; float3 normal : NORMAL; float4 tint : COLOR; float2 uv : TEXCOORD0; };
            struct Output { float4 pos : SV_POSITION; half3 tint : COLOR; };
            Output Vert(Input v)
            {
                Output o;
                o.pos = TransformObjectToHClip(v.pos);
                float3 n = TransformObjectToWorldNormal(v.normal);
                Light key = GetMainLight();
                float3 l = dot(key.direction,key.direction) < 0.1 ? normalize(float3(-.45,.8,-.35)) : key.direction;
                float diffuse = saturate(dot(l,n));
                float wrap = saturate(dot(n,normalize(float3(.6,.4,.7))));
                float glow = v.tint.a;
                float3 albedo = v.tint.rgb;
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    albedo = SRGBToLinear(albedo);
                #endif
                float3 light = float3(.47,.54,.73) + float3(.73,.66,.54)*diffuse + float3(.04,.16,.22)*wrap;
                float3 shaded = albedo*light*v.uv.x;
                o.tint = lerp(lerp(shaded,albedo*1.32,glow),float3(1,.94,.78),_Flash);
                return o;
            }
            half4 Frag(Output v) : SV_Target { return half4(v.tint,1); }
            ENDHLSL
        }
    }
}

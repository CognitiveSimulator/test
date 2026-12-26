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
                float3 n = normalize(TransformObjectToWorldNormal(v.normal));
                Light key = GetMainLight();
                float3 l = dot(key.direction,key.direction) < 0.1 ? normalize(float3(-.45,.8,-.35)) : key.direction;
                float diffuse = saturate(dot(l,n));
                float wrap = saturate(dot(n,normalize(float3(.6,.45,.65))));
                float3 viewDir = normalize(float3(0, .615, -.788));
                float rim = pow(1.0 - saturate(abs(dot(n, viewDir))), 2.6);
                float glow = v.tint.a;
                float3 albedo = v.tint.rgb;
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    albedo = SRGBToLinear(albedo);
                #endif
                float3 light = float3(.46,.53,.74) + float3(.78,.70,.56)*diffuse + float3(.06,.19,.28)*wrap;
                float3 shaded = albedo*light*v.uv.x + albedo*float3(.22,.34,.52)*rim*.55;
                o.tint = lerp(lerp(shaded,albedo*1.42,glow),float3(1,.95,.82),_Flash);
                return o;
            }
            half4 Frag(Output v) : SV_Target { return half4(v.tint,1); }
            ENDHLSL
        }
    }
}

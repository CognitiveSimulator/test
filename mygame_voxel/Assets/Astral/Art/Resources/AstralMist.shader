Shader "Astral/Mist"
{
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Transparent" "Queue" = "Transparent" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            ZWrite Off
            Cull Off
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            struct Input { float3 pos : POSITION; float4 tint : COLOR; float2 uv : TEXCOORD0; };
            struct Output { float4 pos : SV_POSITION; half4 tint : COLOR; float2 uv : TEXCOORD0; };
            Output Vert(Input v)
            {
                Output o;
                o.pos = TransformObjectToHClip(v.pos);
                o.tint = v.tint;
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    o.tint.rgb = SRGBToLinear(o.tint.rgb);
                #endif
                o.uv = v.uv;
                return o;
            }
            half4 Frag(Output v) : SV_Target
            {
                float a = saturate(1-dot(v.uv,v.uv));
                return half4(v.tint.rgb, v.tint.a*a*a);
            }
            ENDHLSL
        }
    }
}

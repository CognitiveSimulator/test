Shader "Astral/Chiseled"
{
    Properties
    {
        _Flash ("Flash", Range(0,1)) = 0
        _FloorDim ("Floor Dim", Range(0,1)) = 0
        _BounceTint ("Ground Bounce", Color) = (0.16, 0.24, 0.36, 1)
        _KeyTint ("Key Light Tint", Color) = (0.82, 0.76, 0.66, 1)
        _RimTint ("Rim Light Tint", Color) = (0.28, 0.46, 0.66, 1)
        _FocusPos ("Focus World Pos", Vector) = (0, 0, 0, 0)
    }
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
            float _FloorDim;
            float4 _BounceTint;
            float4 _KeyTint;
            float4 _RimTint;
            float4 _FocusPos;
            CBUFFER_END
            struct Input { float3 pos : POSITION; float3 normal : NORMAL; float4 tint : COLOR; float2 uv : TEXCOORD0; };
            struct Output { float4 pos : SV_POSITION; half3 tint : COLOR; };
            Output Vert(Input v)
            {
                Output o;
                float3 worldPos = TransformObjectToWorld(v.pos);
                o.pos = TransformWorldToHClip(worldPos);
                float3 n = normalize(TransformObjectToWorldNormal(v.normal));
                Light key = GetMainLight();
                float3 l = dot(key.direction, key.direction) < 0.1 ? normalize(float3(-.45, .8, -.35)) : key.direction;
                float diffuse = saturate(dot(l, n));
                float wrap = saturate(dot(n, normalize(float3(.55, .42, .68))));
                float3 viewDir = normalize(float3(0, .615, -.788));
                float rim = pow(1.0 - saturate(abs(dot(n, viewDir))), 2.5);
                float glow = v.tint.a;
                float3 albedo = v.tint.rgb;
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    albedo = SRGBToLinear(albedo);
                #endif

                float3 ambient = lerp(float3(.42, .48, .66), _BounceTint.rgb * 1.45, .36);
                float3 light = ambient + _KeyTint.rgb * diffuse + float3(.05, .15, .24) * wrap;
                float3 shaded = albedo * light * v.uv.x;

                // Ground-to-character bounce tint so characters sit naturally inside the arena palette
                float groundFactor = (1.0 - _FloorDim) * saturate(1.0 - max(0.0, worldPos.y) / 18.0) * saturate(-n.y * .5 + .55);
                shaded += albedo * _BounceTint.rgb * groundFactor * .42;

                // Crisp atmospheric rim for actors/props (muted on arena floor)
                shaded += albedo * _RimTint.rgb * rim * lerp(.52, .12, _FloorDim);

                // Soft hero-centered focus pool + gentle edge falloff on arena floor for figure-ground clarity
                if (_FloorDim > 0.01 && _FocusPos.w > 0.5)
                {
                    float2 d = worldPos.xz - _FocusPos.xz;
                    float dist = length(d * float2(1.0, 0.72));
                    float pool = saturate(1.0 - dist / 240.0);
                    float edge = saturate((dist - 190.0) / 290.0);
                    float mod = 0.86 + pool * 0.14 - edge * 0.16;
                    shaded *= lerp(1.0, mod, _FloorDim);
                    shaded += _RimTint.rgb * (pool * pool * 0.045 * _FloorDim);
                }

                float3 lit = lerp(shaded, albedo * 1.32, glow);
                o.tint = lerp(lit, float3(1, .95, .82), _Flash);
                return o;
            }
            half4 Frag(Output v) : SV_Target { return half4(v.tint, 1); }
            ENDHLSL
        }
    }
}

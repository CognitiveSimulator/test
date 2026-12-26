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
        _TintColor ("Tint Color", Color) = (1, 1, 1, 1)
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
            float4 _TintColor;
            CBUFFER_END

            // Up to 8 real-time 3D colored VFX point lights illuminating both floor tiles and voxel actors
            int _VfxLightCount;
            float4 _VfxLightPos[8]; // xyz = worldPos, w = radius
            float4 _VfxLightCol[8]; // rgb = color (linear), a = intensity

            struct Input {
                float3 pos : POSITION;
                float3 normal : NORMAL;
                float4 tint : COLOR;
                float2 uv : TEXCOORD0;
            };
            struct Output {
                float4 pos : SV_POSITION;
                float3 worldPos : TEXCOORD0;
                float3 worldNormal : TEXCOORD1;
                half3 baseLit : COLOR0;
                half3 albedo : TEXCOORD2;
                half glow : TEXCOORD3;
            };

            Output Vert(Input v)
            {
                Output o;
                float3 worldPos = TransformObjectToWorld(v.pos);
                o.pos = TransformWorldToHClip(worldPos);
                float3 n = normalize(TransformObjectToWorldNormal(v.normal));
                o.worldPos = worldPos;
                o.worldNormal = n;

                Light key = GetMainLight();
                float3 l = dot(key.direction, key.direction) < 0.1 ? normalize(float3(-.45, .8, -.35)) : key.direction;
                float diffuse = saturate(dot(l, n));
                float wrap = saturate(dot(n, normalize(float3(.55, .42, .68))));
                float3 viewDir = normalize(float3(0, .615, -.788));
                float rim = pow(1.0 - saturate(abs(dot(n, viewDir))), 2.5);

                // Both Blender FBX assets and VoxelCraft meshes encode contact AO in uv.x and emission in uv.y
                float ao = v.uv.x > 0.01 ? v.uv.x : 1.0;
                float glow = saturate(v.uv.y);

                float3 albedo = v.tint.rgb;
                #if !defined(UNITY_COLORSPACE_GAMMA)
                    albedo = SRGBToLinear(albedo);
                #endif
                albedo *= _TintColor.rgb;

                float3 ambient = lerp(float3(.42, .48, .66), _BounceTint.rgb * 1.45, .36);
                float3 light = ambient + _KeyTint.rgb * diffuse + float3(.05, .15, .24) * wrap;
                float3 shaded = albedo * light * ao;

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

                o.baseLit = lerp(shaded, albedo * 1.38, glow);
                o.albedo = albedo;
                o.glow = glow;
                return o;
            }

            half4 Frag(Output v) : SV_Target
            {
                float3 col = v.baseLit;
                // Real-time 3D colored point lights cast by voxel skills onto floor & characters
                int count = min(_VfxLightCount, 8);
                if (count > 0 && v.glow < 0.95)
                {
                    float3 n = normalize(v.worldNormal);
                    float3 dynLight = float3(0, 0, 0);
                    [loop]
                    for (int i = 0; i < count; i++)
                    {
                        float3 toL = _VfxLightPos[i].xyz - v.worldPos;
                        float rad = max(1.0, _VfxLightPos[i].w);
                        float distSq = dot(toL, toL);
                        float radSq = rad * rad;
                        if (distSq < radSq)
                        {
                            float dist = sqrt(distSq);
                            float atten = 1.0 - dist / rad;
                            atten = atten * atten;
                            float3 lDir = toL / max(dist, 0.001);
                            float ndl = saturate(dot(n, lDir) * 0.65 + 0.35);
                            dynLight += _VfxLightCol[i].rgb * (_VfxLightCol[i].a * atten * ndl);
                        }
                    }
                    // Combine multiplicative bounce + warm additive sheen so dark stone tiles light up vividly
                    col += (v.albedo * 1.35 + float3(0.08, 0.08, 0.08)) * dynLight * (1.0 - v.glow * 0.6);
                }
                col = lerp(col, float3(1.0, 0.96, 0.86), _Flash);
                return half4(col, 1.0);
            }
            ENDHLSL
        }
    }
}

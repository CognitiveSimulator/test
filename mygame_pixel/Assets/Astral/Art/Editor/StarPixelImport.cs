using System;
using UnityEditor;
using UnityEngine;

namespace Astral.Editor {
    // Authoring files are 1x RGBA. A point-sampled atlas is used directly by IMGUI.
    public sealed class StarPixelImport : AssetPostprocessor {
        void OnPreprocessTexture() {
            if (!assetPath.StartsWith("Assets/Astral/Art/Resources/StarPixel/", StringComparison.Ordinal)) return;
            var texture = (TextureImporter)assetImporter;
            texture.textureType = TextureImporterType.Default;
            texture.npotScale = TextureImporterNPOTScale.None;
            texture.maxTextureSize = 2048;
            texture.filterMode = FilterMode.Point;
            texture.textureCompression = TextureImporterCompression.Uncompressed;
            texture.mipmapEnabled = false;
            texture.wrapMode = TextureWrapMode.Clamp;
            texture.alphaIsTransparency = true;
            texture.spritePixelsPerUnit = 16;
        }
    }
}

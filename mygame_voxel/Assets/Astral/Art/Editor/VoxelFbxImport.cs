using System;
using UnityEditor;

namespace Astral.Editor {
    // Enforces clean, zero-bloat import settings for Blender-authored 3D voxel FBX assets.
    public sealed class VoxelFbxImport : AssetPostprocessor {
        void OnPreprocessModel() {
            if (!assetPath.StartsWith("Assets/Astral/Art/Resources/VoxelModels/", StringComparison.Ordinal)) return;
            var importer = (ModelImporter)assetImporter;
            importer.globalScale = 1f;
            importer.useFileScale = true;
            importer.importBlendShapes = false;
            importer.importVisibility = false;
            importer.importCameras = false;
            importer.importLights = false;
            importer.importAnimation = false;
            importer.animationType = ModelImporterAnimationType.None;
            importer.materialImportMode = ModelImporterMaterialImportMode.None;
            importer.isReadable = true;
            importer.meshCompression = ModelImporterMeshCompression.Off;
            importer.optimizeMeshPolygons = false;
            importer.optimizeMeshVertices = false;
            importer.importNormals = ModelImporterNormals.Import;
            importer.importTangents = ModelImporterTangents.None;
            importer.swapUVChannels = false;
            importer.generateSecondaryUV = false;
            importer.bakeAxisConversion = false;
        }
    }
}

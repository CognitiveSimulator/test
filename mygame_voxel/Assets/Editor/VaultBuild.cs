using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
public static class VaultBuild {
    const string PathToScene = "Assets/Scenes/Starvault.unity";
    [MenuItem("Starvault/Prepare launch scene")]
    public static void Prepare() {
        if (!File.Exists(PathToScene)) {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var cam = new GameObject("Arena camera",typeof(Camera),typeof(AudioListener));
            cam.tag="MainCamera";
            cam.GetComponent<Camera>().clearFlags = CameraClearFlags.SolidColor;
            cam.GetComponent<Camera>().backgroundColor = new Color(.045f,.062f,.11f);
            EditorSceneManager.SaveScene(scene,PathToScene);
        }
        EditorBuildSettings.scenes=new[]{new EditorBuildSettingsScene(PathToScene,true)};
        PlayerSettings.runInBackground=true;
        PlayerSettings.SetScriptingBackend(UnityEditor.Build.NamedBuildTarget.Standalone, ScriptingImplementation.Mono2x);
        AssetDatabase.SaveAssets();
        Debug.Log("STARVAULT_READY "+Application.productName);
    }
    static void BuildInternal(bool includeTestTools) {
        Prepare();
        string destination=Path.GetFullPath("../Builds/"+Application.productName+"/"+Application.productName+".exe");
        var options = new BuildPlayerOptions {
            scenes = new[] { PathToScene },
            locationPathName = destination,
            target = BuildTarget.StandaloneWindows64,
            options = BuildOptions.None,
            extraScriptingDefines = includeTestTools ? new[] { "ASTRAL_TEST_TOOLS" } : Array.Empty<string>()
        };
        var result = BuildPipeline.BuildPlayer(options);
        Debug.Log("STARVAULT_BUILD "+(includeTestTools?"TEST ":"RELEASE ")+result.summary.result+" "+destination);
        if(result.summary.result!=BuildResult.Succeeded) throw new Exception(result.summary.result.ToString());
    }
    [MenuItem("Starvault/Build Windows (Test)")]
    public static void Build() => BuildInternal(true);
    [MenuItem("Starvault/Build Windows (Release)")]
    public static void BuildRelease() => BuildInternal(false);

    static void BuildWebGLInternal(bool includeTestTools) {
        Prepare();
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
        PlayerSettings.WebGL.decompressionFallback = true;
        PlayerSettings.WebGL.dataCaching = true;
        PlayerSettings.WebGL.nameFilesAsHashes = false;
        PlayerSettings.defaultWebScreenWidth = 1280;
        PlayerSettings.defaultWebScreenHeight = 720;
        string style = Application.productName.EndsWith("pixel", StringComparison.OrdinalIgnoreCase) ? "pixel" : "voxel";
        string destination = Path.GetFullPath("../web/" + style);
        Directory.CreateDirectory(destination);
        var options = new BuildPlayerOptions {
            scenes = new[] { PathToScene },
            locationPathName = destination,
            target = BuildTarget.WebGL,
            options = BuildOptions.None,
            extraScriptingDefines = includeTestTools ? new[] { "ASTRAL_TEST_TOOLS" } : Array.Empty<string>()
        };
        var result = BuildPipeline.BuildPlayer(options);
        Debug.Log("STARVAULT_WEBGL_BUILD " + (includeTestTools ? "TEST " : "RELEASE ") + result.summary.result + " " + destination);
        if (result.summary.result != BuildResult.Succeeded) throw new Exception(result.summary.result.ToString());
    }
    [MenuItem("Starvault/Build WebGL (Test)")]
    public static void BuildWebGL() => BuildWebGLInternal(true);
    [MenuItem("Starvault/Build WebGL (Release)")]
    public static void BuildWebGLRelease() => BuildWebGLInternal(false);
}

"""
Offline Blender 4.5 Voxel Asset Pipeline for Starvault (mygame_voxel).
Builds sculpted multi-part 3D voxel meshes with baked contact AO (UV0.x),
per-voxel emission strength (UV0.y), and sRGB vertex colors (Col), then
exports clean Unity-ready FBX assets into Assets/Astral/Art/Resources/VoxelModels/.

Run:
  blender.exe -b -P mygame_voxel/Assets/Astral/Art/Blender~/build_voxel_assets.py
"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "Resources", "VoxelModels"))
os.makedirs(OUT_DIR, exist_ok=True)

# Master Voxel Palette
INK = 0x15172E
NIGHT = 0x252748
IRON = 0x435679
STEEL = 0x8DB2CE
ICE = 0xE2F7FF
GOLD = 0xE1A247
HONEY = 0xFFDE85
BRASS = 0x93532E
CYAN = 0x54F7FF
AZURE = 0x218BE1
JADE = 0x46F4A8
VIOLET = 0x935DEE
PLUM = 0x4D3075
RED = 0xC7405C
ROSE = 0xFF7770
SKIN = 0xFFCA9B
TAN = 0xB36C57
EMBER = 0xFF7B38
CRIMSON = 0x9A1C36
DARK = 0x161F36
STONE = 0x2C3B59
EDGE = 0x5E7597
BRONZE = 0x9C6742
HOT = 0xFFE89E
TURQUOISE = 0x5CEAE9
LAPIS = 0x2166AE
WHITE = 0xF5FBFF
SOLAR = 0xFFF2A6
ROCK = 0x3B3240

BASALT = [0x1C2842, 0x243150, 0x2A385B, 0x2C4061, 0x212F49]
TILE = [0x273750, 0x25354D, 0x2A3A54, 0x24334B, 0x2B3C56, 0x26364E]
TURF = [0x28757C, 0x22677C, 0x33698E, 0x2A8B8B]
STEMS = [0x307788, 0x3EABAC, 0x267A89, 0x499AA8]
STEMS_ALT = [0x594D92, 0x806EC5, 0xA385E4, 0x6457AC]
SIDES = (-1, 1)


def hex_rgba(rgb_int, alpha=1.0):
    r = ((rgb_int >> 16) & 255) / 255.0
    g = ((rgb_int >> 8) & 255) / 255.0
    b = (rgb_int & 255) / 255.0
    return (r, g, b, max(0.0, min(1.0, float(alpha))))


def unity_to_blender_mat(pos_u=(0.0, 0.0, 0.0), rot_u_deg=(0.0, 0.0, 0.0), scale_u=1.0):
    """Map Unity left-handed TRS (X right, Y up, Z forward) into Blender right-handed space
    such that FBX export with axis_forward='Z', axis_up='Y' lands back at exact Unity coords."""
    ux, uy, uz = pos_u
    rx, ry, rz = rot_u_deg
    # Unity (+X,+Y,+Z) -> Blender (+X, +Z, +Y); Euler Y->-Z, Z->-Y, X->-X
    m_t = Matrix.Translation((ux, uz, uy))
    m_rz = Matrix.Rotation(math.radians(-ry), 4, 'Z')
    m_rx = Matrix.Rotation(math.radians(-rx), 4, 'X')
    m_ry = Matrix.Rotation(math.radians(-rz), 4, 'Y')
    if isinstance(scale_u, (tuple, list)):
        sx, sy, sz = scale_u
        m_s = Matrix.Diagonal((sx, sz, sy, 1.0))
    else:
        m_s = Matrix.Diagonal((scale_u, scale_u, scale_u, 1.0))
    return m_t @ m_rz @ m_rx @ m_ry @ m_s


class VoxelPartBuilder:
    """Builds a single sculpted voxel mesh part using Blender BMesh with split hard edges,
    contact AO gradient in UV0.x, emission flag in UV0.y, and vertex color in Col."""

    def __init__(self, name, anti_z_fight=0.004):
        self.name = name
        self.anti_z_fight = anti_z_fight
        self.box_seq = 0
        self.frame = Matrix.Identity(4)
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")
        self.col_layer = self.bm.loops.layers.color.new("Col")

    def box(self, x, y, z, w, h, depth, rgb, glow=0.0):
        if self.anti_z_fight > 0.0:
            self.box_seq += 1
            b = self.box_seq * self.anti_z_fight
            w += b
            h += b
            depth += b

        # Local unit cube scaled to (w in X, depth in Blender Y=Unity Z, h in Blender Z=Unity Y)
        local_m = Matrix.Translation((x, z, y)) @ Matrix.Diagonal((w, depth, h, 1.0))
        world_m = self.frame @ local_m
        ret = bmesh.ops.create_cube(self.bm, size=1.0, matrix=world_m)
        verts = ret["verts"]
        vset = set(verts)
        faces = [f for f in self.bm.faces if all(v in vset for v in f.verts)]

        # Compute min/max Z (height in Blender) of this box to bake crisp vertical contact AO on side faces
        zs = [v.co.z for v in verts]
        z_min = min(zs)
        z_span = max(1e-4, max(zs) - z_min)

        rgba = hex_rgba(rgb, glow)
        glow_clamped = max(0.0, min(1.0, float(glow)))

        for f in faces:
            f.smooth = False
            f.normal_update()
            is_side = abs(f.normal.z) < 0.55
            for loop in f.loops:
                loop[self.col_layer] = rgba
                if is_side:
                    t = (loop.vert.co.z - z_min) / z_span
                    ao = 0.74 + 0.26 * max(0.0, min(1.0, t))
                else:
                    ao = 1.0 if f.normal.z > 0 else 0.82
                loop[self.uv_layer].uv = (ao, glow_clamped)

    def tilt(self, x, y, z, w, h, depth, degrees, rgb, glow=0.0):
        old = self.frame.copy()
        self.frame = old @ unity_to_blender_mat((x, y, z), (0.0, 0.0, degrees), 1.0)
        self.box(0.0, 0.0, 0.0, w, h, depth, rgb, glow)
        self.frame = old

    def star(self, x, y, z, size, rgb):
        self.tilt(x, y, z, size * 0.92, size * 0.92, size * 0.44, 45.0, rgb, 1.0)
        self.box(x, y, z, size * 0.4, size * 2.72, size * 0.36, rgb, 1.0)
        self.box(x, y, z, size * 2.0, size * 0.4, size * 0.28, rgb, 1.0)

    def to_object(self):
        # Split edges so every voxel face keeps razor-sharp flat shading in Unity
        bmesh.ops.split_edges(self.bm, edges=list(self.bm.edges))
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_fbx(filename, builders):
    clear_scene()
    objs = []
    for b in builders:
        objs.append(b.to_object())
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.fbx(
        filepath=path,
        use_selection=True,
        axis_forward='Z',
        axis_up='Y',
        apply_unit_scale=True,
        global_scale=1.0,
        apply_scale_options='FBX_SCALE_ALL',
        bake_space_transform=True,
        object_types={'MESH'},
        use_mesh_modifiers=True,
        mesh_smooth_type='FACE',
        use_tspace=False,
        colors_type='SRGB',
        add_leaf_bones=False,
    )
    total_verts = sum(len(o.data.vertices) for o in objs)
    print(f"Exported {filename} ({len(objs)} parts, {total_verts} verts)")


# =========================================================================
# SHARED CHARACTER SUB-ASSEMBLIES
# =========================================================================

def single_boot(v, s, trim, pants):
    v.box(3.2 * s, 5.4, 0.25, 4.2, 6.0, 5.2, pants)
    v.box(3.2 * s, 2.8, 0.0, 4.9, 4.2, 5.8, NIGHT)
    v.box(3.2 * s, 1.55, -1.05, 5.16, 2.55, 7.7, IRON)
    v.box(3.2 * s, 4.8, -0.16, 5.44, 1.4, 6.36, trim)
    v.box(3.2 * s, 0.62, -1.06, 5.48, 1.22, 8.14, INK)
    v.box(3.2 * s, 2.5, -4.78, 3.6, 1.0, 1.0, trim)


def mantle(v, dark, mid, edge):
    v.box(0.0, 12.5, 3.8, 12.0, 11.5, 3.2, dark)
    v.box(0.0, 16.5, 3.5, 13.0, 3.2, 4.0, mid)
    for s in SIDES:
        v.box(6.2 * s, 9.2, 4.4, 3.4, 10.5, 2.4, mid)
        v.box(6.2 * s, 4.0, 4.4, 3.5, 1.2, 2.5, edge, 0.45)
        v.box(3.2 * s, 6.2, 5.5, 3.2, 6.4, 2.2, mid)
        v.box(3.2 * s, 3.0, 5.5, 3.3, 1.1, 2.3, edge, 0.45)
        v.box(8.0 * s, 7.5, 5.1, 1.9, 5.6, 1.8, dark)


# =========================================================================
# HEROES (Astra, Vick, Baal)
# =========================================================================

def build_astra():
    p0 = VoxelPartBuilder("Part_0")
    mantle(p0, 0x192F72, 0x216ECE, CYAN)
    p0.tilt(-4.5, 14.0, 5.8, 3.2, 9.5, 2.8, -18.0, BRASS)
    p0.tilt(-5.8, 19.0, 5.7, 1.2, 3.4, 1.2, -18.0, CYAN, 1.0)
    p0.tilt(-4.2, 19.4, 5.9, 1.2, 3.4, 1.2, -18.0, ICE, 1.0)
    p0.box(0.0, 12.0, 0.0, 9.4, 10.2, 7.0, 0x2153A5)
    p0.box(0.0, 12.4, -3.75, 6.2, 7.2, 1.1, ICE)
    p0.box(0.0, 10.0, -0.32, 10.5, 2.0, 8.16, BRASS)
    p0.box(0.0, 10.0, -4.65, 4.0, 2.2, 1.15, GOLD)
    p0.tilt(0.0, 10.0, -5.32, 1.6, 1.6, 0.8, 45.0, CYAN, 1.0)
    p0.box(0.0, 7.8, 0.04, 12.25, 2.8, 8.1, 0x285DAB)
    p0.box(0.0, 6.4, -0.26, 12.65, 1.15, 8.46, HONEY)
    p0.box(0.0, 16.2, -0.48, 12.55, 3.0, 8.32, AZURE)
    p0.tilt(0.0, 14.8, -4.95, 3.3, 3.3, 1.4, 45.0, GOLD)
    p0.tilt(0.0, 14.8, -5.72, 2.0, 2.0, 0.7, 45.0, CYAN, 1.0)
    for s in SIDES:
        p0.box(s * 5.7, 13.8, -0.36, 3.4, 5.6, 5.9, 0x306AC1)
        p0.box(s * 6.4, 15.7, -0.26, 4.65, 2.25, 6.56, GOLD)
        p0.box(s * 6.3, 16.95, -0.24, 3.45, 1.4, 5.25, HONEY)
        p0.tilt(s * 7.5, 17.2, -0.2, 1.8, 3.0, 1.8, -s * 28.0, CYAN, 0.9)
        p0.box(s * 6.9, 12.0, -2.0, 3.2, 3.8, 4.2, NIGHT)
        p0.box(s * 6.9, 11.2, -3.95, 3.45, 1.2, 3.25, GOLD)
        p0.box(s * 7.1, 10.3, -4.25, 3.1, 2.2, 2.7, SKIN)
    p0.box(0.0, 22.9, 0.95, 15.4, 13.2, 11.8, 0x4684BC)
    p0.box(0.0, 22.1, -1.45, 13.2, 10.2, 9.6, SKIN)
    p0.box(0.0, 19.8, -1.92, 11.0, 5.6, 9.1, SKIN)
    for s in SIDES:
        p0.box(3.15 * s, 21.7, -6.56, 2.45, 3.6, 0.72, INK)
        p0.box(3.15 * s, 21.1, -6.98, 1.65, 1.7, 0.52, AZURE, 0.65)
        p0.box(3.15 * s - 0.45, 22.7, -7.08, 1.05, 1.05, 0.52, ICE, 1.0)
        p0.box(4.6 * s, 19.7, -6.62, 1.6, 1.05, 0.52, 0xF09383)
        p0.box(7.25 * s, 22.8, -3.8, 2.25, 8.2, 4.8, 0x8FD7F6)
        p0.box(7.65 * s, 18.4, -3.0, 1.75, 3.4, 3.4, 0x5BB9E6)
        p0.box(7.75 * s, 19.0, -4.85, 1.35, 2.8, 1.35, HONEY, 0.45)
        p0.box(8.4 * s, 23.4, -0.6, 2.9, 2.8, 3.8, TAN)
        p0.tilt(9.7 * s, 24.8, -1.2, 4.8, 1.9, 2.5, s * 30.0, SKIN)
        p0.box(6.55 * s, 25.1, 0.45, 3.85, 5.6, 10.0, 0xABE6FF)
    p0.box(0.0, 27.4, -0.05, 14.4, 5.6, 13.15, 0xBCEAFF)
    p0.box(-0.5, 30.05, 0.3, 11.6, 2.2, 11.2, ICE)
    for i in range(5):
        x = -5.4 + i * 2.7
        h = 5.2 if i == 1 else (4.5 if i == 4 else 2.9)
        z_off = 0.0 if (i % 2 == 0) else -0.18
        p0.box(x, 27.48 - h * 0.5 + (i % 2) * 0.06, -6.58 + z_off, 2.62, h, 1.38 + (i % 2) * 0.14, 0xA7DBF6 if i % 2 == 0 else ICE)
    p0.box(-0.2, 27.0, -7.42, 13.9, 1.1, 1.1, GOLD)
    p0.tilt(0.0, 27.6, -8.15, 3.9, 3.9, 1.1, 45.0, HONEY)
    p0.tilt(0.0, 27.6, -8.82, 2.3, 2.3, 0.9, 45.0, CYAN, 1.0)
    p0.box(-7.2, 27.3, 4.6, 5.2, 4.8, 5.2, GOLD)
    p0.box(-10.2, 26.1, 5.5, 5.0, 6.2, 5.6, ICE)
    p0.box(-11.5, 21.8, 6.4, 4.8, 5.6, 5.4, 0x9BDAFA)
    p0.box(-12.2, 17.5, 7.7, 3.4, 4.8, 4.9, 0x659ACE)
    p0.box(-12.6, 14.0, 8.7, 2.2, 2.8, 3.1, AZURE)
    p0.tilt(-8.6, 30.2, 2.2, 2.6, 7.8, 2.6, 34.0, AZURE)
    p0.tilt(-10.6, 32.2, 2.1, 1.6, 5.4, 1.6, 45.0, CYAN, 0.92)

    p1 = VoxelPartBuilder("Part_1")
    single_boot(p1, -1, GOLD, 0x2A4486)
    p2 = VoxelPartBuilder("Part_2")
    single_boot(p2, 1, GOLD, 0x2A4486)

    p3 = VoxelPartBuilder("Part_3")
    p3.box(9.2, 12.0, -5.4, 1.95, 6.2, 2.28, BRASS)
    for s in SIDES:
        p3.tilt(10.6, 12.0 + s * 4.4, -5.36, 2.0, 5.2, 2.04, -36.0 * s, GOLD)
        p3.tilt(11.6, 12.0 + s * 8.0, -5.34, 1.75, 4.2, 1.86, 15.0 * s, HONEY)
        p3.tilt(10.0, 12.0 + s * 10.8, -5.36, 1.65, 4.0, 1.94, 48.0 * s, GOLD)
        p3.tilt(8.2, 12.0 + s * 12.6, -5.38, 1.5, 2.8, 1.66, -15.0 * s, CYAN, 1.0)
        p3.tilt(7.3, 12.0 + s * 6.35, -5.4 + s * 0.08, 0.35, 11.6, 0.42, -9.0 * s, 0xD8FCFF, 0.96)
        p3.tilt(12.6, 12.0 + s * 6.5, -5.74, 1.8, 1.8, 1.55, 45.0, CYAN, 1.0)
    p3.tilt(9.8, 12.0, -6.65, 2.7, 2.7, 1.35, 45.0, HONEY)
    p3.tilt(9.8, 12.0, -7.48, 1.7, 1.7, 0.88, 45.0, CYAN, 1.0)
    p3.box(11.5, 12.0, -6.2, 10.5, 0.8, 0.8, ICE, 1.0)
    p3.tilt(16.5, 12.0, -6.2, 2.6, 2.6, 1.3, 45.0, CYAN, 1.0)
    export_fbx("Astra.fbx", [p0, p1, p2, p3])


def build_vick():
    p0 = VoxelPartBuilder("Part_0")
    mantle(p0, 0x271756, PLUM, JADE)
    p0.box(0.0, 10.2, 0.0, 11.4, 11.4, 8.2, PLUM)
    p0.box(0.0, 6.7, 0.0, 13.4, 4.2, 8.8, 0x713EAD)
    p0.box(0.0, 8.6, -0.4, 12.4, 2.2, 9.2, BRASS)
    p0.box(0.0, 13.0, -4.6, 4.4, 8.2, 1.1, INK)
    p0.box(0.0, 16.2, 0.0, 13.4, 3.2, 9.2, VIOLET)
    p0.tilt(0.0, 14.0, -5.6, 3.4, 3.4, 1.2, 45.0, JADE, 1.0)
    p0.box(0.0, 12.0, 5.6, 7.5, 6.5, 3.5, BRASS)
    p0.box(-2.0, 13.0, 7.6, 2.2, 4.2, 2.2, JADE, 0.9)
    p0.box(2.0, 13.0, 7.6, 2.2, 4.2, 2.2, VIOLET, 0.85)
    for s in SIDES:
        p0.box(7.0 * s, 12.0, -1.0, 4.2, 7.2, 6.2, 0x7243AF)
        p0.box(7.2 * s, 10.5, -2.0, 4.5, 2.1, 5.2, GOLD)
        p0.box(7.2 * s, 9.0, -3.7, 4.0, 3.8, 4.2, NIGHT)
        p0.box(5.1 * s, 7.5, -4.5, 3.0, 3.4, 2.4, 0x1E926D)
        p0.box(5.1 * s, 8.5, -5.8, 1.2, 1.6, 1.1, JADE, 1.0)
        p0.box(5.1 * s, 9.7, -4.5, 1.8, 1.3, 1.8, HONEY)
    p0.box(0.0, 23.5, 0.8, 16.0, 13.2, 13.2, PLUM)
    p0.box(0.0, 28.8, 2.2, 12.8, 5.2, 13.2, VIOLET)
    p0.tilt(-2.2, 31.6, 3.0, 10.0, 4.5, 9.5, 12.0, 0x7954CB)
    p0.tilt(-6.4, 33.4, 4.0, 6.8, 3.2, 5.8, 22.0, PLUM)
    p0.box(-10.0, 32.2, 4.0, 2.8, 2.8, 3.4, HONEY, 0.85)
    p0.box(0.0, 22.0, -2.0, 13.2, 10.2, 10.2, INK)
    p0.box(0.0, 24.0, -6.8, 14.4, 1.9, 1.2, BRASS)
    for s in SIDES:
        p0.box(3.5 * s, 23.0, -7.38, 5.8, 5.2, 2.8, GOLD)
        p0.box(3.5 * s, 23.0, -9.1, 4.4, 3.8, 1.3, 0x127F76)
        p0.box(3.5 * s, 23.3, -9.8, 3.1, 2.5, 0.65, JADE, 1.0)
        p0.box(3.5 * s - 0.7, 24.0, -10.25, 1.2, 1.0, 0.45, ICE, 1.0)
        p0.box(7.65 * s, 23.0, -0.9, 2.85, 7.8, 8.45, 0x673BA1)
        p0.box(7.95 * s, 18.8, -2.0, 2.55, 2.1, 4.6, GOLD)
    p0.box(0.0, 20.4, -7.9, 5.0, 3.8, 5.2, STEEL)
    p0.box(0.0, 19.5, -10.7, 4.0, 3.1, 3.8, ICE)
    p0.box(0.0, 18.7, -12.7, 2.5, 2.2, 1.9, STEEL)
    p0.box(0.0, 27.2, -6.8, 14.4, 1.0, 1.1, GOLD)
    p0.tilt(0.0, 28.2, -7.5, 3.0, 3.0, 1.1, 45.0, JADE, 1.0)

    p1 = VoxelPartBuilder("Part_1")
    single_boot(p1, -1, 0xA798E8, PLUM)
    p2 = VoxelPartBuilder("Part_2")
    single_boot(p2, 1, 0xA798E8, PLUM)

    p3 = VoxelPartBuilder("Part_3")
    p3.box(9.8, 11.0, -4.4, 1.8, 22.0, 1.8, BRASS)
    p3.box(9.8, 5.0, -4.4, 2.1, 5.2, 2.2, PLUM)
    p3.box(9.8, 19.8, -4.4, 3.4, 2.6, 3.4, GOLD)
    for s in SIDES:
        p3.tilt(9.8 + s * 2.9, 23.0, -4.4, 1.35, 6.6, 2.3, 28.0 * s, HONEY)
        p3.tilt(9.8 + s * 3.4, 26.5, -4.4, 1.1, 2.6, 1.6, -20.0 * s, GOLD)
    p3.tilt(9.8, 24.6, -4.4, 4.9, 4.9, 4.9, 45.0, 0x23CD91, 0.85)
    p3.tilt(9.8, 24.6, -7.0, 2.5, 2.5, 1.1, 45.0, 0xC8FF88, 1.0)
    p3.star(9.8, 24.6, -7.8, 1.3, ICE)
    export_fbx("Vick.fbx", [p0, p1, p2, p3])


def build_baal():
    p0 = VoxelPartBuilder("Part_0")
    mantle(p0, 0x782634, RED, GOLD)
    p0.box(0.0, 11.0, 0.0, 14.5, 10.4, 9.4, IRON)
    p0.box(0.0, 14.2, -2.05, 14.95, 5.2, 6.5, STEEL)
    p0.box(0.0, 8.0, 0.06, 15.5, 2.6, 10.55, BRASS)
    p0.box(0.0, 8.0, -5.35, 4.6, 3.2, 1.5, HONEY)
    p0.box(0.0, 13.0, -6.05, 6.4, 6.4, 2.2, BRASS)
    p0.tilt(0.0, 13.0, -7.38, 3.9, 3.9, 1.1, 45.0, EMBER, 1.0)
    p0.tilt(0.0, 13.0, -8.12, 2.2, 2.2, 0.62, 45.0, HONEY, 1.0)
    for s in SIDES:
        p0.box(8.6 * s, 12.0, -0.45, 5.15, 7.2, 6.1, IRON)
        p0.box(8.75 * s, 10.0, -2.0, 5.38, 4.8, 6.32, BRASS)
        p0.box(8.8 * s, 9.0, -3.65, 5.6, 3.1, 5.25, GOLD)
        p0.box(8.7 * s, 15.6, 0.08, 6.5, 4.8, 10.25, 0xBB6028)
        p0.box(8.7 * s, 18.25, 0.08, 5.65, 1.55, 8.45, GOLD)
        p0.box(8.7 * s, 14.6, -5.32, 4.2, 1.5, 1.15, HONEY)
    p0.box(0.0, 22.0, 0.0, 15.4, 12.2, 12.4, 0x59394B)
    p0.box(0.0, 22.0, -3.0, 13.4, 8.8, 7.8, TAN)
    p0.box(0.0, 18.0, -4.0, 11.4, 5.2, 8.2, 0x963C27)
    p0.box(0.0, 15.6, -5.25, 7.4, 3.2, 6.2, 0xB64824)
    p0.box(0.0, 15.1, -8.2, 3.2, 3.2, 1.6, GOLD)
    p0.box(0.0, 26.6, 0.25, 16.35, 6.2, 13.9, IRON)
    p0.box(0.0, 29.45, 0.25, 12.4, 3.2, 11.4, STEEL)
    p0.box(0.0, 26.25, -0.45, 3.25, 10.15, 14.55, GOLD)
    p0.box(0.0, 24.8, -6.92, 16.8, 2.25, 2.25, GOLD)
    p0.box(0.0, 31.6, 1.5, 2.8, 3.6, 9.0, RED)
    p0.box(0.0, 30.2, 6.8, 2.4, 4.5, 4.5, CRIMSON)
    for s in SIDES:
        p0.box(3.1 * s, 22.5, -7.1, 3.2, 1.7, 1.1, INK)
        p0.box(3.1 * s, 22.4, -7.7, 1.7, 1.5, 0.5, 0xFFBC38, 1.0)
        p0.tilt(3.1 * s, 19.6, -8.5, 6.8, 2.6, 2.5, -15.0 * s, 0xF38B3D)
        p0.box(7.7 * s, 23.0, 0.0, 2.5, 7.6, 8.2, BRASS)
        p0.box(9.8 * s, 26.2, 1.0, 3.2, 3.2, 4.2, HONEY)
        p0.box(11.2 * s, 29.1, 1.0, 2.6, 5.0, 3.6, ICE)
    p0.box(0.0, 20.5, -7.8, 3.4, 2.6, 2.9, SKIN)

    p1 = VoxelPartBuilder("Part_1")
    single_boot(p1, -1, 0xFC8C38, IRON)
    p2 = VoxelPartBuilder("Part_2")
    single_boot(p2, 1, 0xFC8C38, IRON)

    p3 = VoxelPartBuilder("Part_3")
    p3.frame = unity_to_blender_mat((9.8, 10.5, -6.2), (0.0, 0.0, -14.0), 1.0)
    p3.box(0.0, 0.0, 0.0, 2.1, 9.5, 2.1, BRASS)
    p3.box(0.0, -4.4, 0.0, 3.8, 2.3, 3.2, GOLD)
    p3.box(0.0, 4.2, 0.0, 11.2, 2.8, 3.3, GOLD)
    for s in SIDES:
        p3.tilt(5.2 * s, 4.8, 0.0, 2.6, 2.2, 2.7, -s * 28.0, HONEY)
    p3.box(0.0, 12.0, 0.0, 6.6, 14.0, 2.6, STEEL)
    p3.box(-3.05, 12.0, -0.12, 1.3, 13.65, 2.86, ICE)
    p3.box(0.0, 12.0, -1.55, 2.6, 11.5, 1.05, IRON)
    p3.box(0.0, 12.0, -2.18, 1.1, 10.5, 0.62, EMBER, 1.0)
    p3.box(0.0, 19.55, 0.0, 4.4, 2.35, 2.25, STEEL)
    p3.box(0.0, 21.25, 0.0, 2.2, 1.8, 1.65, ICE)
    export_fbx("Baal.fbx", [p0, p1, p2, p3])


# =========================================================================
# MONSTERS & BOSS & PETS
# =========================================================================

def build_grunt():
    p0 = VoxelPartBuilder("Part_0")
    p0.box(0.0, 9.5, 0.0, 11.5, 10.0, 9.0, CRIMSON)
    p0.box(0.0, 12.5, -0.5, 12.5, 7.5, 9.5, 0xD83B54)
    p0.box(0.0, 9.0, -4.8, 8.5, 5.5, 1.8, 0x3C122D)
    p0.box(0.0, 13.5, -5.0, 11.0, 3.4, 1.8, 0x731530)
    p0.tilt(0.0, 9.2, -5.8, 2.4, 2.4, 0.8, 45.0, EMBER, 1.0)
    p0.box(0.0, 6.0, 6.0, 2.4, 2.4, 5.5, CRIMSON)
    p0.tilt(3.2, 7.8, 8.5, 2.1, 5.5, 2.1, -32.0, 0xD83B54)
    p0.tilt(5.8, 10.5, 9.2, 3.2, 3.2, 1.8, 45.0, HONEY, 0.8)
    for s in SIDES:
        p0.tilt(5.2 * s, 17.2, -0.4, 2.8, 5.2, 3.2, -22.0 * s, 0xFF9650)
        p0.tilt(7.0 * s, 20.8, -0.8, 2.0, 4.2, 2.4, -38.0 * s, HONEY, 0.65)
        p0.tilt(8.0 * s, 23.2, -1.1, 1.3, 2.2, 1.5, -48.0 * s, ICE, 0.85)
        p0.tilt(3.1 * s, 12.2, -6.1, 3.3, 1.9, 1.2, 18.0 * s, 0xFFF29A, 1.0)
        p0.box(3.1 * s, 12.2, -6.8, 0.9, 1.4, 0.6, INK)
        p0.box(2.2 * s, 9.4, -6.0, 1.1, 1.9, 1.1, ICE)
        p0.box(3.8 * s, 2.6, -0.8, 4.0, 5.2, 6.2, 0x5A1B3C)
        p0.box(3.8 * s, 1.1, -3.6, 3.6, 1.8, 2.2, HONEY)
        p0.box(7.2 * s, 8.5, -1.8, 3.2, 5.0, 4.2, 0xB82B47)
        p0.box(7.2 * s, 6.2, -3.6, 2.8, 2.0, 2.4, HONEY)

    parts = [p0]
    for idx, s in ((1, -1), (2, 1)):
        pw = VoxelPartBuilder(f"Part_{idx}")
        pw.tilt(s * 10.0, 14.0, 2.0, 10.0, 2.2, 2.0, -s * 28.0, 0xD93850)
        pw.tilt(s * 15.0, 16.5, 2.5, 7.5, 1.9, 1.8, -s * 12.0, ROSE)
        pw.tilt(s * 11.5, 11.0, 2.6, 9.5, 6.5, 1.2, -s * 22.0, 0x4C1736)
        pw.tilt(s * 15.5, 12.0, 2.8, 6.0, 5.5, 1.1, -s * 8.0, 0x6E1F45)
        pw.tilt(s * 18.5, 14.0, 2.8, 2.5, 4.2, 1.2, s * 12.0, HONEY, 0.4)
        parts.append(pw)
    export_fbx("Grunt.fbx", parts)


def build_archer():
    p0 = VoxelPartBuilder("Part_0")
    p0.box(0.0, 8.5, 0.0, 10.5, 10.0, 7.5, 0x3C1E5E)
    p0.box(0.0, 13.5, 0.0, 13.5, 7.5, 9.5, 0x5F2D8C)
    p0.box(0.0, 16.5, -0.4, 14.0, 2.4, 10.2, GOLD, 0.4)
    p0.box(0.0, 21.5, 0.5, 14.5, 10.0, 11.5, 0x6E36A0)
    p0.box(0.0, 26.8, 2.2, 11.0, 5.2, 10.5, 0x904CC4)
    p0.box(0.0, 29.6, 4.8, 6.5, 4.0, 6.5, 0x55297C)
    p0.box(0.0, 20.5, -5.0, 10.2, 7.5, 2.4, INK)
    for s in SIDES:
        p0.box(2.6 * s, 21.2, -6.5, 2.6, 1.8, 0.9, ROSE, 1.0)
        p0.box(2.6 * s, 21.4, -7.1, 1.2, 1.0, 0.5, HONEY, 1.0)
        p0.box(s * 4.2, 3.2, 0.0, 3.2, 6.4, 5.2, 0x502678)
        p0.box(s * 4.2, 0.6, -0.2, 3.4, 2.0, 4.4, ROSE, 0.75)
        p0.tilt(s * 7.8, 13.5, 0.0, 3.0, 9.5, 3.4, -30.0 * s, 0x8D4EC4)
    p0.tilt(0.0, 13.5, -5.4, 3.6, 3.6, 1.2, 45.0, ROSE, 1.0)
    p0.tilt(0.0, 13.5, -6.1, 1.8, 1.8, 0.7, 45.0, HONEY, 1.0)

    p1 = VoxelPartBuilder("Part_1")
    for s in SIDES:
        p1.tilt(s * 10.5, 17.5, 0.0, 2.8, 5.4, 2.8, -s * 18.0, ROSE, 0.92)
        p1.tilt(s * 10.5, 17.5, -1.6, 1.4, 2.8, 1.0, 45.0, HONEY, 1.0)

    p2 = VoxelPartBuilder("Part_2")
    p2.box(9.2, 12.5, -5.5, 1.5, 5.2, 1.5, GOLD)
    for s in SIDES:
        p2.tilt(10.2, 12.5 + s * 4.5, -5.5, 1.8, 5.5, 1.8, -s * 32.0, VIOLET, 0.6)
        p2.tilt(9.4, 12.5 + s * 8.4, -5.5, 1.4, 3.6, 1.5, s * 25.0, ROSE, 1.0)
        p2.tilt(7.8, 12.5 + s * 4.8, -5.5, 0.3, 9.4, 0.3, -s * 8.0, 0xFFA6D8, 0.9)
    p2.box(11.4, 12.5, -5.5, 9.5, 0.9, 0.9, ROSE, 1.0)
    p2.tilt(16.0, 12.5, -5.5, 2.8, 2.8, 1.4, 45.0, HONEY, 1.0)
    export_fbx("Archer.fbx", [p0, p1, p2])


def build_brute():
    p0 = VoxelPartBuilder("Part_0")
    p0.box(0.0, 12.0, 0.0, 17.5, 13.5, 12.0, 0x2D2A42)
    p0.box(0.0, 13.5, -3.4, 16.5, 9.2, 8.2, IRON)
    p0.box(0.0, 8.2, -0.6, 18.0, 2.8, 12.8, BRASS)
    p0.box(0.0, 8.2, -7.2, 5.2, 3.4, 1.6, GOLD)
    p0.box(0.0, 13.0, -7.8, 7.8, 6.4, 2.2, 0x451A2D)
    p0.tilt(0.0, 13.0, -9.1, 4.8, 4.8, 1.2, 45.0, EMBER, 1.0)
    p0.tilt(0.0, 13.0, -9.8, 2.6, 2.6, 0.7, 45.0, HONEY, 1.0)
    p0.box(0.0, 22.2, 0.0, 14.5, 10.0, 11.5, 0x3B4866)
    p0.box(0.0, 22.2, -6.0, 11.5, 4.6, 1.8, INK)
    p0.box(0.0, 26.8, 0.0, 15.5, 2.4, 12.4, GOLD)
    p0.box(0.0, 23.0, -6.2, 2.4, 9.5, 1.8, GOLD)
    for s in SIDES:
        p0.box(11.4 * s, 15.5, 0.0, 8.8, 7.2, 12.0, 0x3C4A6B)
        p0.box(11.6 * s, 19.4, 0.0, 8.4, 2.2, 11.0, GOLD)
        p0.tilt(14.5 * s, 21.5, 0.0, 2.8, 5.4, 2.8, -24.0 * s, STEEL)
        p0.box(11.2 * s, 9.5, -2.5, 7.8, 7.4, 9.5, IRON)
        p0.box(11.2 * s, 11.2, -7.5, 6.8, 1.8, 1.5, GOLD)
        p0.box(3.4 * s, 22.2, -7.2, 3.8, 1.9, 1.1, 0xFF4E3B, 1.0)
        p0.box(3.4 * s, 22.2, -7.8, 1.8, 1.0, 0.6, HONEY, 1.0)
        p0.tilt(8.6 * s, 25.6, 0.0, 3.6, 5.2, 4.0, -26.0 * s, GOLD)
        p0.tilt(11.0 * s, 29.4, 0.0, 2.6, 5.2, 3.2, -14.0 * s, HONEY, 0.6)
        p0.tilt(11.5 * s, 32.5, 0.0, 1.6, 2.8, 2.0, 0.0, ICE, 0.8)

    p1 = VoxelPartBuilder("Part_1")
    p2 = VoxelPartBuilder("Part_2")
    for pb, s in ((p1, -1), (p2, 1)):
        pb.box(5.4 * s, 4.2, 0.0, 6.6, 7.2, 8.8, 0x2E2A42)
        pb.box(5.4 * s, 2.1, -1.2, 7.2, 4.2, 10.4, IRON)
        pb.box(5.4 * s, 4.5, -4.8, 6.0, 1.6, 1.4, GOLD)
        pb.box(5.4 * s, 0.7, -1.2, 7.4, 1.4, 10.6, INK)

    p3 = VoxelPartBuilder("Part_3")
    p3.frame = unity_to_blender_mat((-13.5, 12.0, -4.0), (0.0, 0.0, 16.0), 1.0)
    p3.box(0.0, 2.0, 0.0, 2.4, 22.0, 2.4, BRASS)
    p3.box(0.0, -9.2, 0.0, 4.0, 2.8, 4.0, GOLD)
    p3.box(0.0, 12.0, 0.0, 4.5, 4.5, 4.5, IRON)
    p3.box(-4.8, 12.0, 0.0, 7.5, 11.0, 2.6, 0x333C52)
    p3.box(-8.6, 12.0, 0.0, 2.2, 12.5, 1.8, STEEL)
    p3.box(-9.8, 12.0, 0.0, 1.2, 11.5, 1.2, ICE, 0.7)
    p3.tilt(-5.2, 12.0, -1.6, 3.6, 3.6, 1.0, 45.0, EMBER, 1.0)
    p3.box(3.5, 12.0, 0.0, 4.0, 4.2, 2.6, GOLD)
    export_fbx("Brute.fbx", [p0, p1, p2, p3])


def build_boss():
    p0 = VoxelPartBuilder("Part_0")
    p0.box(0.0, 12.0, 5.0, 24.0, 18.0, 7.0, 0x271544)
    p0.box(0.0, 6.0, 6.0, 18.0, 10.0, 6.0, 0x3D1E66)
    for s in SIDES:
        p0.box(11.0 * s, 9.0, 5.5, 6.5, 14.0, 5.0, 0x49237A)
        p0.box(11.0 * s, 2.5, 5.5, 6.6, 2.4, 5.2, GOLD, 0.6)
    p0.box(0.0, 22.0, 0.0, 22.0, 16.0, 14.0, 0x2C2444)
    p0.box(0.0, 24.0, -3.5, 20.0, 11.0, 10.0, 0x433568)
    p0.box(0.0, 15.5, -0.8, 22.0, 3.4, 15.0, GOLD)
    p0.tilt(0.0, 23.5, -9.2, 9.5, 9.5, 3.0, 45.0, GOLD)
    p0.tilt(0.0, 23.5, -10.8, 7.0, 7.0, 2.0, 45.0, VIOLET, 1.0)
    p0.tilt(0.0, 23.5, -11.9, 3.8, 3.8, 1.2, 45.0, ICE, 1.0)
    for s in SIDES:
        p0.box(14.0 * s, 29.0, 0.0, 10.0, 9.0, 13.0, 0x3B2C5E)
        p0.box(14.5 * s, 33.5, 0.0, 10.5, 2.8, 12.0, GOLD)
        p0.tilt(16.5 * s, 36.5, 0.0, 3.5, 6.5, 3.5, -22.0 * s, HONEY, 0.7)
    p0.box(0.0, 36.0, 0.0, 17.0, 13.0, 13.5, 0x34284E)
    p0.box(0.0, 35.5, -7.2, 13.5, 6.5, 2.2, INK)
    p0.box(0.0, 41.5, 0.0, 18.5, 3.2, 14.5, GOLD)
    for s in SIDES:
        p0.box(3.8 * s, 36.0, -8.6, 4.2, 2.2, 1.2, 0xFF4875, 1.0)
        p0.box(3.8 * s, 36.0, -9.3, 1.8, 1.1, 0.6, HONEY, 1.0)
        p0.box(7.2 * s, 46.0, 0.0, 3.2, 8.5, 3.8, GOLD)
        p0.tilt(7.2 * s, 51.2, 0.0, 3.2, 3.2, 3.2, 45.0, VIOLET, 1.0)
    p0.box(0.0, 47.5, 0.0, 4.5, 11.5, 4.5, HONEY)
    p0.tilt(0.0, 54.5, 0.0, 5.0, 5.0, 4.2, 45.0, 0xFF467E, 1.0)
    p0.tilt(0.0, 54.5, -2.3, 2.4, 2.4, 1.2, 45.0, ICE, 1.0)

    p1 = VoxelPartBuilder("Part_1")
    for i in range(24):
        p1.frame = unity_to_blender_mat((0.0, 36.0, 10.0), (0.0, 0.0, i * 15.0), 1.0)
        p1.box(0.0, 22.0, 0.0, 6.2, 2.4, 2.4, GOLD if i % 2 == 0 else 0x63318F, 0.5 if i % 2 == 0 else 0.7)
        if i % 6 == 0:
            p1.tilt(0.0, 24.0, -1.5, 5.4, 5.4, 2.4, 45.0, VIOLET, 1.0)
            p1.tilt(0.0, 24.0, -2.8, 2.8, 2.8, 1.2, 45.0, HONEY, 1.0)

    p2 = VoxelPartBuilder("Part_2")
    for s in SIDES:
        p2.tilt(20.0 * s, 30.0, 6.0, 6.5, 26.0, 4.5, -32.0 * s, 0x2A1C42)
        p2.tilt(23.0 * s, 34.0, 4.5, 3.6, 24.0, 2.8, -32.0 * s, GOLD, 0.55)
        p2.tilt(25.5 * s, 38.0, 3.2, 2.0, 18.0, 1.8, -32.0 * s, VIOLET, 1.0)
        p2.tilt(16.0 * s, 21.0, 8.0, 5.0, 18.0, 3.5, -18.0 * s, PLUM)
        p2.box(26.0 * s, 17.0, -4.0, 9.0, 10.0, 9.0, 0x34284E)
        p2.box(26.0 * s, 22.0, -4.0, 10.0, 2.6, 10.0, GOLD)
        p2.tilt(26.0 * s, 17.0, -9.2, 4.2, 4.2, 1.4, 45.0, VIOLET, 1.0)
        p2.tilt(26.0 * s, 17.0, -10.2, 2.2, 2.2, 0.8, 45.0, HONEY, 1.0)
        for fi in (-1, 0, 1):
            p2.box(26.0 * s + fi * 2.8, 10.5, -6.0, 2.0, 5.5, 2.8, STEEL)

    p3 = VoxelPartBuilder("Part_3")
    for s in SIDES:
        p3.tilt(20.0 * s, 46.0, 2.0, 4.5, 12.0, 4.5, -22.0 * s, RED, 1.0)
        p3.tilt(21.0 * s, 49.0, 0.0, 2.4, 8.0, 2.4, -22.0 * s, HONEY, 1.0)
        p3.tilt(26.0 * s, 25.0, -4.0, 4.5, 10.0, 4.5, 0.0, EMBER, 1.0)
    p3.tilt(0.0, 55.0, 0.0, 5.5, 13.0, 5.5, 45.0, EMBER, 1.0)
    p3.tilt(0.0, 57.0, -2.0, 3.0, 8.0, 3.0, 45.0, HONEY, 1.0)
    export_fbx("Boss.fbx", [p0, p1, p2, p3])


def build_pet():
    p0 = VoxelPartBuilder("Part_0")
    p0.box(0.0, 6.0, 0.0, 8.6, 8.0, 7.0, 0x1FBCA0)
    p0.box(0.0, 6.2, -3.4, 6.8, 4.8, 1.6, 0x1E355B)
    for s in SIDES:
        p0.box(s * 1.9, 6.2, -4.5, 1.7, 2.2, 1.0, 0xD8FFBA, 1.0)
        p0.tilt(s * 3.4, 10.5, 0.0, 2.2, 3.6, 2.2, -s * 20.0, GOLD, 0.7)
    p0.tilt(0.0, 11.0, 0.0, 2.8, 2.8, 2.8, 45.0, HONEY, 1.0)

    p1 = VoxelPartBuilder("Part_1")
    p2 = VoxelPartBuilder("Part_2")
    for pw, s in ((p1, -1), (p2, 1)):
        pw.tilt(s * 6.2, 7.8, 0.4, 6.2, 3.2, 2.0, -s * 22.0, JADE, 0.88)
        pw.tilt(s * 9.4, 9.2, 0.6, 4.2, 2.4, 1.5, -s * 10.0, 0xC6FFD8, 1.0)

    p3 = VoxelPartBuilder("Part_3")
    p3.box(0.0, 2.5, 0.0, 7.5, 2.2, 7.5, BRASS)
    p3.box(0.0, 11.8, 0.0, 8.2, 2.4, 8.2, GOLD)
    p3.box(0.0, 14.2, 0.0, 5.2, 2.2, 5.2, BRASS)
    p3.box(0.0, 16.5, 0.0, 2.0, 3.2, 2.0, GOLD)
    for sx in SIDES:
        for sz in SIDES:
            p3.box(sx * 3.1, 7.2, sz * 3.1, 1.2, 8.5, 1.2, GOLD)
    p3.tilt(0.0, 7.2, 0.0, 5.2, 6.2, 5.2, 45.0, EMBER, 1.0)
    p3.box(0.0, 7.5, -2.8, 3.2, 4.4, 1.6, HONEY, 1.0)
    p3.box(0.0, 7.8, -3.6, 1.8, 2.4, 1.0, ICE, 1.0)
    export_fbx("Pet.fbx", [p0, p1, p2, p3])


# =========================================================================
# PROJECTILES & COINS
# =========================================================================

def build_items():
    # Arrow
    a = VoxelPartBuilder("Part_0")
    a.box(-1.5, 0.0, 0.0, 12.0, 1.0, 1.0, HONEY, 1.0)
    a.tilt(5.0, 0.0, 0.0, 4.0, 4.0, 2.2, 45.0, CYAN, 1.0)
    a.box(3.5, 0.0, -1.1, 5.2, 1.2, 0.9, ICE, 1.0)
    for s in SIDES:
        a.tilt(-6.0, s * 1.2, 0.0, 3.6, 1.6, 1.1, -s * 32.0, AZURE, 1.0)
    export_fbx("Arrow.fbx", [a])

    # Orb
    o = VoxelPartBuilder("Part_0")
    o.tilt(0.0, 0.0, 0.0, 6.6, 6.6, 4.5, 45.0, VIOLET, 0.92)
    o.tilt(0.2, 0.1, -2.0, 4.4, 4.4, 1.4, 45.0, 0xC2FF98, 1.0)
    o.box(0.4, 0.2, -2.9, 2.2, 2.2, 0.9, 0xFFF7C8, 1.0)
    export_fbx("Orb.fbx", [o])

    # Hazard
    h = VoxelPartBuilder("Part_0")
    h.tilt(0.0, 0.0, 0.0, 6.8, 6.8, 4.6, 45.0, RED, 0.94)
    h.tilt(0.2, 0.1, -2.0, 4.5, 4.5, 1.5, 45.0, 0xFF8442, 1.0)
    h.box(0.4, 0.2, -2.9, 2.4, 2.4, 1.0, 0xFFF7C8, 1.0)
    export_fbx("Hazard.fbx", [h])

    # Coin
    c = VoxelPartBuilder("Part_0")
    c.box(0.0, 0.0, 0.0, 5.2, 3.2, 1.86, GOLD)
    c.box(0.0, 0.0, 0.0, 3.2, 5.2, 1.72, GOLD)
    c.box(0.0, 0.0, -1.04, 3.2, 3.2, 0.55, HONEY, 1.0)
    c.box(0.0, 0.0, -1.36, 0.9, 2.0, 0.35, BRASS)
    c.box(-1.0, 1.2, -1.44, 1.6, 0.7, 0.45, ICE, 1.0)
    export_fbx("Coin.fbx", [c])


# =========================================================================
# ENVIRONMENT LANDMARKS (Gates, Lobby Halo, Lobby Island, Far Citadels)
# =========================================================================

def build_gates():
    parts = []
    for idx in range(4):
        v = VoxelPartBuilder(f"Part_{idx}", anti_z_fight=0.002)
        rune = [0x7591AF, 0x4BFFB9, 0xFFCA57, 0xE34F70][idx]
        for i in range(24):
            v.frame = unity_to_blender_mat((0.0, 0.5, 0.0), (0.0, i * 15.0, 0.0), 1.0)
            v.box(0.0, 0.0, 25.0, 6.46, 1.2, 6.0, 0x22304B)
            v.box(0.0, 0.84, 25.0, 5.96, 1.1, 4.0, BRONZE if i % 3 == 0 else 0x485B76)
            v.box(0.0, 1.57, 25.0, 2.95, 0.63, 1.1, rune, 0.2 if idx == 0 else 1.0)
            v.box(0.0, 0.62, 19.0, 4.90, 0.54, 1.2, rune, 0.2 if idx == 0 else 1.0)
            if i % 6 == 0:
                v.box(0.0, 1.0, 29.0, 7.4, 2.0, 7.4, 0x4C5265)
                v.box(0.0, 2.3, 29.0, 5.0, 1.1, 5.0, EDGE if idx == 0 else GOLD)
                v.box(0.0, 3.1, 29.0, 3.5, 0.75, 3.5, rune, 0.93)
                v.box(0.0, 0.37, 9.0, 1.8, 0.5, 14.0, rune, 0.2 if idx == 0 else 0.93)
        parts.append(v)
    export_fbx("Gates.fbx", parts)


def _flowers(c, rng, x, y, z, scale, lilac):
    prev = c.frame.copy()
    c.frame = prev @ unity_to_blender_mat((x, y, z), (0.0, rng.randrange(60), 0.0), scale)
    pal = STEMS_ALT if lilac else STEMS
    for i in range(5):
        h = rng.randrange(3, 10)
        tint = pal[rng.randrange(len(pal))]
        c.tilt((i - 2) * 2.0, h * 0.42, rng.randrange(-3, 4), 2.2, h, 2.2, 28.0 - 14.0 * i, tint)
    if rng.randrange(3) == 1:
        c.box(1.0, 8.0, 0.0, 2.4, 2.5, 2.5, 0xFAB5E8 if lilac else HOT, 0.9)
    c.frame = prev


def _rock_crystal(c, x, y, z, scale, angle, violet):
    prev = c.frame.copy()
    c.frame = prev @ unity_to_blender_mat((x, y, z), (-4.0, 21.0, angle), scale)
    colors = (0x413287, 0x7355D0, 0xAD84F5, 0xE3B7FF) if violet else (0x164481, 0x1679BD, 0x2DCDDF, 0x9CFFF9)
    c.box(0.0, 4.0, 0.0, 7.0, 8.0, 7.0, colors[0])
    c.box(0.0, 10.0, 0.0, 6.9, 8.2, 6.9, colors[1], 0.35)
    c.box(0.0, 16.0, 0.0, 5.1, 5.0, 5.1, colors[2], 0.7)
    c.box(0.0, 19.6, 0.0, 3.1, 2.5, 3.1, colors[3], 0.94)
    c.box(0.0, 21.3, 0.0, 1.65, 1.4, 1.65, colors[3], 1.0)
    c.box(-1.9, 9.5, -3.5, 1.4, 7.5, 0.55, colors[2], 0.91)
    c.box(-1.3, 15.2, -2.6, 1.0, 4.6, 0.55, colors[3], 1.0)
    c.frame = prev


def _geode(c, x, z, scale, violet=False):
    _rock_crystal(c, x - 4.0 * scale, 1.0, z, scale * 0.81, 21.0, violet)
    _rock_crystal(c, x + 2.0 * scale, 1.0, z + 3.0, scale * 1.37, -6.0, violet)
    _rock_crystal(c, x + 5.0 * scale, 1.0, z - 3.0, scale * 0.65, -33.0, violet)


def _obelisk(c, x, z, scale, rune):
    old = c.frame.copy()
    c.frame = old @ unity_to_blender_mat((x, 0.0, z), (0.0, 17.0, 0.0), scale)
    c.box(0.0, 2.0, 0.0, 22.0, 5.0, 22.0, DARK)
    c.box(0.0, 5.0, 0.0, 19.0, 3.0, 19.0, EDGE)
    c.box(0.0, 8.0, 0.0, 16.0, 3.0, 16.0, BRONZE)
    c.box(0.0, 18.0, 0.0, 14.0, 18.0, 14.0, STONE)
    c.box(0.0, 18.0, -7.0, 7.0, 13.0, 1.0, DARK)
    c.box(0.0, 18.0, -7.7, 1.3, 8.0, 1.0, rune, 1.0)
    c.tilt(0.0, 20.0, -8.0, 3.1, 3.1, 1.0, 45.0, rune, 1.0)
    c.box(0.0, 28.0, 0.0, 16.0, 3.0, 16.0, BRONZE)
    c.box(0.0, 30.7, 0.0, 19.0, 2.6, 19.0, EDGE)
    c.box(0.0, 33.0, 0.0, 16.0, 2.3, 16.0, DARK)
    c.box(0.0, 34.7, 0.0, 12.0, 1.4, 12.0, GOLD)
    c.tilt(0.0, 43.0, 0.0, 8.6, 8.6, 8.6, 45.0, rune, 0.92)
    c.tilt(0.0, 43.0, -4.6, 4.4, 4.4, 1.0, 45.0, HOT, 1.0)
    for s in SIDES:
        c.tilt(s * 7.0, 36.5, 0.0, 2.4, 8.0, 3.0, -26.0 * s, GOLD)
    c.frame = old


def build_lobby_assets():
    # Halo
    h = VoxelPartBuilder("Part_0", anti_z_fight=0.0)
    for i in range(72):
        h.frame = unity_to_blender_mat((0.0, 0.0, 0.0), (0.0, 0.0, i * 5.0), 1.0)
        if 2 <= i % 18 <= 16:
            h.box(0.0, 94.0, 0.0, 8.14, 3.3, 3.0, 0x8F6348)
            h.box(0.0, 95.0, -1.85, 8.05, 0.8, 1.0, 0xFFDB92, 0.69)
            h.box(0.0, 89.0, 0.0, 7.65, 0.64, 1.2, 0x62ABC2, 0.64)
        if i % 3 == 0:
            h.box(0.0, 101.0, 0.0, 0.72, 8.0 if i % 6 == 0 else 3.0, 1.0, 0xE5BA72, 0.67)
        if i % 6 == 3:
            h.tilt(0.0, 93.2, -2.1, 3.6, 3.6, 2.0, 45.0, 0x53DADD, 1.0)
        if i % 18 == 0:
            h.tilt(0.0, 94.0, 0.0, 13.0, 13.0, 5.0, 45.0, BRONZE)
            h.tilt(0.0, 94.0, -3.1, 10.0, 10.0, 3.5, 45.0, GOLD)
            h.tilt(0.0, 94.0, -5.2, 7.0, 7.0, 3.0, 45.0, 0x194271)
            h.star(0.0, 94.0, -7.1, 5.0, TURQUOISE)
            h.tilt(0.0, 110.0, 0.0, 4.5, 4.5, 2.0, 45.0, HOT, 0.85)
    export_fbx("LobbyHalo.fbx", [h])

    # Lobby Island
    v = VoxelPartBuilder("Part_0", anti_z_fight=0.0)
    rng = random.Random(771)
    for i in range(-9, 10):
        for j in range(-6, 7):
            r = i * i / 85.0 + j * j / 38.0
            if r > 1.05 + rng.randrange(-9, 9) * 0.01:
                continue
            x, z = i * 15.0, j * 18.0
            depth = 21.0 + rng.randrange(35) + max(0.0, 1.0 - r) * 55.0
            micro = (((i * 7 + j * 13) & 3) - 1.5) * 0.06
            top = (rng.randrange(-6, 2) if r > 0.6 else -1.0) + micro
            v.box(x, top - depth * 0.5 - 0.1, z, 14.92, depth, 17.92, BASALT[rng.randrange(len(BASALT))])
            v.box(x, top - 5.0, z, 14.96, 5.2, 17.96, STONE)
            v.box(x, top, z, 14.98, 5.4, 17.98, TURF[rng.randrange(len(TURF))] if r > 0.66 else TILE[rng.randrange(len(TILE))])
            if r > 0.59 and rng.randrange(4) != 0:
                _flowers(v, rng, x, top + 2.0, z, rng.randrange(7, 17) * 0.1, i < 0)
            if r > 0.55 and j < 0 and rng.randrange(3) != 0:
                hang = rng.randrange(6, 34)
                v.box(x - 3.0, top - hang * 0.5, z - 9.5, 4.0, hang, 3.0, 0x1A595F)
                v.box(x + 1.0, top - hang * 0.31, z - 9.5, 3.0, hang * 0.62, 3.0, 0x29878A)
                v.box(x - 3.0, top - hang, z - 9.5, 3.0, 4.0, 3.0, 0x4CB0A0, 0.4)
            if r > 0.7 and rng.randrange(4) == 0:
                v.box(x - 1.0, top - depth - 7.0, z, 8.0, 8.0, 9.0, BASALT[rng.randrange(len(BASALT))])
    for step in range(4):
        base_y = 3.0 + step * 3.0
        radius = 80.0 - 6.0 * step
        row_depth = radius / 6.5
        col = [DARK, GOLD, EDGE, 0x334D6C][step]
        for row in range(-6, 7):
            cut = max(abs(row) - 3, 0)
            half = radius * (1.0 - 0.135 * cut)
            v.box(0.0, base_y + (row & 1) * 0.03, row * row_depth, 2.0 * half, 3.26, row_depth - 0.02, col)
    for i in range(32):
        v.frame = unity_to_blender_mat((0.0, 13.85, 0.0), (0.0, i * 11.25, 0.0), 1.0)
        v.box(0.0, 0.0, 52.0, 9.7, 0.58, 1.4, HOT if i % 4 == 0 else GOLD, 0.58)
        v.box(0.0, 0.02, 44.0, 8.45, 0.48, 0.63, 0x7BD1DE, 0.6)
        if i % 4 == 0:
            v.box(0.0, 0.3, 47.0, 2.55, 0.62, 7.9, TURQUOISE, 1.0)
            v.box(0.0, 0.34, 46.0, 5.9, 0.62, 1.95, TURQUOISE, 1.0)
    v.frame = Matrix.Identity(4)
    _geode(v, -98.0, 29.0, 1.86, True)
    _geode(v, 97.0, 25.0, 2.02, False)
    _geode(v, 113.0, -33.0, 1.25, False)
    _geode(v, -109.0, -35.0, 0.97, True)
    _obelisk(v, 87.0, 68.0, 1.2, TURQUOISE)
    _obelisk(v, -84.0, 65.0, 0.84, 0xFFC685)
    for i in range(19):
        _flowers(v, rng, rng.randrange(77, 117) * (1 if i % 2 == 0 else -1), 2.0, rng.randrange(-42, 40), 1.0, False)
    export_fbx("LobbyIsland.fbx", [v])

    # Far Citadels
    d = VoxelPartBuilder("Part_0", anti_z_fight=0.0)
    rnd = random.Random(187)
    for ax, ay, az in (
        (280, 161, 0.47), (335, 94, 0.23), (605, 186, 0.64), (574, 110, 0.29),
        (262, 267, 0.91), (633, 301, 1.25), (394, 302, 0.38), (532, 270, 0.25),
    ):
        d.frame = unity_to_blender_mat((ax - 320.0, 180.0 - ay, 0.0), (0.0, 0.0, 0.0), az)
        for i in range(-4, 5):
            hh = rnd.randrange(12, 30) + (4 - abs(i)) * 12
            d.box(i * 9.0, -hh * 0.5, 0.0, 9.1, hh, 12.0, 0x283864 if rnd.randrange(2) == 1 else 0x202D55, 0.48)
            d.box(i * 9.0, 0.0, 0.0, 9.3, 4.0, 12.0, 0x36587F, 0.69)
            if i % 2 == 1:
                col_h = rnd.randrange(17, 53)
                d.box(i * 9.0, col_h * 0.5, 1.0, 8.0, col_h, 10.0, 0x304871, 0.49)
                d.box(i * 9.0, col_h, 1.0, 11.0, 3.0, 12.0, 0x5380A0, 0.5)
                d.box(i * 9.0, col_h * 0.7, -4.2, 1.5, 6.0, 1.0, TURQUOISE, 0.65)
        d.tilt(0.0, 21.0, 0.0, 9.0, 9.0, 6.0, 45.0, 0x64B8E6, 0.55)
    export_fbx("LobbyDistance.fbx", [d])


# =========================================================================
# DEDICATED 3D VOXEL VFX PROPS (Sculpted in Blender for Minecraft Dungeons /
# Voxel VFX Lab quality volumetric skill impacts!)
#   Part_0: Meteor / Molten Impact Core
#   Part_1: Glacial Crystal Spike Cluster (FrostNova)
#   Part_2: Celestial Sky-Lance Blade (StarLance)
#   Part_3: Stepped Voxel Crescent Slash Arc (Slash / ClawCross)
#   Part_4: Floating Arcane Rune Crystal (Summon / Shield / GoldAura)
# =========================================================================

def build_vfx_props():
    # Part_0: Sculpted 3D Voxel Meteor / Impact Core (matches voxel_meteor_vfx.html!)
    m = VoxelPartBuilder("Part_0", anti_z_fight=0.002)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                dist = abs(dx) + abs(dy) + abs(dz)
                if dist == 3:
                    continue
                is_core = dist <= 1
                is_crack = (dx == 0 and dy == -1) or (dz == 0 and dy == 0)
                col = SOLAR if is_core else (EMBER if is_crack else ROCK)
                glow = 1.0 if is_core else (0.95 if is_crack else 0.0)
                m.box(dx * 3.6, dy * 3.6, dz * 3.6, 3.8, 3.8, 3.8, col, glow)
    m.tilt(0.0, 0.0, 0.0, 3.2, 3.2, 3.2, 45.0, WHITE, 1.0)

    # Part_1: Sculpted 3D Glacial Ice Spike Cluster (FrostNova radial shards!)
    ic = VoxelPartBuilder("Part_1", anti_z_fight=0.002)
    ic.box(0.0, 5.5, 0.0, 5.2, 11.0, 5.2, 0x2B5CA8, 0.35)
    ic.box(0.0, 13.0, 0.0, 4.0, 9.0, 4.0, 0x4CA3E8, 0.72)
    ic.box(0.0, 19.5, 0.0, 2.6, 6.5, 2.6, 0x8FE2FF, 0.94)
    ic.box(0.0, 24.0, 0.0, 1.4, 4.0, 1.4, WHITE, 1.0)
    for s in SIDES:
        ic.tilt(s * 3.8, 6.5, 0.0, 2.8, 10.5, 2.8, -s * 24.0, 0x4CA3E8, 0.65)
        ic.tilt(s * 5.2, 11.5, 0.0, 1.8, 6.0, 1.8, -s * 24.0, 0xC8F4FF, 0.95)

    # Part_2: Sculpted 3D Celestial Sky-Lance (StarLance)
    ln = VoxelPartBuilder("Part_2", anti_z_fight=0.002)
    ln.box(0.0, 36.0, 0.0, 3.2, 72.0, 3.2, WHITE, 1.0)
    ln.box(0.0, 32.0, 0.0, 6.4, 58.0, 6.4, CYAN, 0.85)
    ln.tilt(0.0, 10.0, 0.0, 11.0, 11.0, 5.0, 45.0, GOLD, 0.92)
    ln.tilt(0.0, 10.0, 0.0, 6.2, 6.2, 6.2, 45.0, WHITE, 1.0)
    for s in SIDES:
        ln.tilt(s * 6.5, 16.0, 0.0, 2.6, 14.0, 2.6, -s * 22.0, HONEY, 0.95)
        ln.tilt(s * 9.0, 25.0, 0.0, 1.8, 9.0, 1.8, -s * 14.0, ICE, 1.0)

    # Part_3: Stepped 3D Voxel Crescent Slash Arc (centred at origin, sweeps +X)
    sl = VoxelPartBuilder("Part_3", anti_z_fight=0.002)
    steps = 11
    for i in range(steps):
        u = i / float(steps - 1)
        ang = -1.15 + u * 2.30
        taper = math.sin(u * math.pi)
        r = 24.0
        thick = 2.0 + 4.4 * taper
        h = 2.6 + 3.2 * taper
        px = math.cos(ang) * r
        pz = math.sin(ang) * r
        col = WHITE if (0.3 <= u <= 0.72) else (SOLAR if (0.15 <= u <= 0.85) else CYAN)
        sl.frame = unity_to_blender_mat((px, 0.0, pz), (0.0, -math.degrees(ang), 0.0), 1.0)
        sl.box(0.0, 0.0, 0.0, thick, h, 4.2, col, 1.0)
        sl.box(-thick * 0.65, 0.0, 0.0, thick * 0.65, h * 0.75, 3.6, AZURE, 0.82)
    sl.frame = Matrix.Identity(4)

    # Part_4: Floating Arcane Rune Crystal (neutral bright alabaster so element tints shine purely!)
    cr = VoxelPartBuilder("Part_4", anti_z_fight=0.002)
    cr.tilt(0.0, 8.0, 0.0, 5.2, 11.0, 5.2, 0.0, WHITE, 0.92)
    cr.tilt(0.0, 14.5, 0.0, 3.2, 4.5, 3.2, 45.0, WHITE, 1.0)
    cr.tilt(0.0, 1.5, 0.0, 3.2, 4.5, 3.2, 45.0, 0xCBD6E6, 0.8)

    export_fbx("VfxProps.fbx", [m, ic, ln, sl, cr])


def main():
    print(f"Building Starvault Blender Voxel FBX suite -> {OUT_DIR}")
    build_astra()
    build_vick()
    build_baal()
    build_grunt()
    build_archer()
    build_brute()
    build_boss()
    build_pet()
    build_items()
    build_gates()
    build_lobby_assets()
    build_vfx_props()
    print("STARVAULT_BLENDER_FBX_OK")


if __name__ == "__main__":
    main()

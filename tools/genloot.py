"""落ちている物資(スクラップ・弾薬・設計図のかけら)を立体で組み立て、絵を描き出す。

使い方: python tools/genloot.py [種類...]   (bpy と Pillow と numpy が必要)
出力: src/assets/skins/loot_{種類}.png(メニューなどのアイコン)と loot_{種類}_ground.png(床に落ちている姿。影つき)
視点・光・材質は tools/genchars.py と同じ。模型は、ゲーム内の 2 倍の大きさで組む。
"""

import math
import random
import sys
import tempfile
from pathlib import Path

import bpy  # bmesh と mathutils は、bpy の後でないと読めない
import bmesh
from mathutils import Matrix, Vector
from PIL import Image

import genchars as g
from packchars import soften

OUT = Path(__file__).resolve().parent.parent / 'src/assets/skins'
SKIN_PX = 6  # src/world/bake.ts の SKIN_PX
SCALE = 2
# 絵の一辺(ゲーム内の px)。src/world/Textures.ts の LOOT_ART と合わせる
ICON, GROUND = 24, 48


def frame_along(d, roll=0.0):
    """z 軸を d に向ける回転"""
    return Vector((0, 0, 1)).rotation_difference(Vector(d).normalized()).to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Z')


def lathe(b, profile, mat, matrix, segments=20):
    """profile は (高さ, 半径) の並び。z 軸のまわりに回した形"""
    bm = bmesh.new()
    rings = [[bm.verts.new((max(r, 0.01) * math.cos(k * math.tau / segments), max(r, 0.01) * math.sin(k * math.tau / segments), z)) for k in range(segments)] for z, r in profile]
    for p, q in zip(rings, rings[1:]):
        for k in range(segments):
            bm.faces.new((p[k], p[(k + 1) % segments], q[(k + 1) % segments], q[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    me = bpy.data.meshes.new('lathe')
    bm.to_mesh(me)
    bm.free()
    o = b.add(me, mat, matrix)
    e = o.modifiers.new('e', 'EDGE_SPLIT')
    e.split_angle = math.radians(35)
    return o


def prism(b, outline, height, mat, matrix, bevel=0.5, hole=0.0):
    """平らな形 outline(x, y の並び)に厚みを付けたもの。hole は真ん中の丸い穴の半径"""
    bm = bmesh.new()
    n = len(outline)
    lo = [bm.verts.new((x, y, -height / 2)) for x, y in outline]
    hi = [bm.verts.new((x, y, height / 2)) for x, y in outline]
    for k in range(n):
        bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
    if hole:
        angle = [math.atan2(y, x) for x, y in outline]
        li = [bm.verts.new((hole * math.cos(a), hole * math.sin(a), -height / 2)) for a in angle]
        hi2 = [bm.verts.new((hole * math.cos(a), hole * math.sin(a), height / 2)) for a in angle]
        for k in range(n):
            j = (k + 1) % n
            bm.faces.new((hi[k], hi[j], hi2[j], hi2[k]))
            bm.faces.new((lo[j], lo[k], li[k], li[j]))
            bm.faces.new((li[j], li[k], hi2[k], hi2[j]))
    else:
        bm.faces.new(hi)
        bm.faces.new(lo[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('prism')
    bm.to_mesh(me)
    bm.free()
    return b.add(me, mat, matrix, smooth=False, bevel=bevel)


def tube(b, points, radius, mat):
    """点をなめらかにつないだ管"""
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = '3D', radius, 4, True
    s = cu.splines.new('POLY')
    s.points.add(len(points) - 1)
    for p, q in zip(s.points, points):
        p.co = (*q, 1)
    o = bpy.data.objects.new('tube', cu)
    g.scene.collection.objects.link(o)
    cu.materials.append(mat)
    o.parent = b.root
    b.parts.append(o)
    return o


def circle(n, r, phase=0.0):
    return [(r * math.cos(phase + k * math.tau / n), r * math.sin(phase + k * math.tau / n)) for k in range(n)]


# --- スクラップ: 磁石の芯に、鉄くずが群がって固まった玉。すき間から、熱を持った芯がのぞく ---
def scrap(b):
    rnd = random.Random(11)
    steel = g.material('steel', g.rgb(0xB4BAC0), rough=0.4, metal=0.6, wear=0.8, dirt=0.5)
    iron = g.material('iron', g.rgb(0x6E747B), rough=0.45, metal=0.5, wear=0.9, dirt=0.4)
    rust = g.material('rust', g.rgb(0x8A4A24), rough=0.8, metal=0.2, wear=0.5, dirt=0.7, bump=0.35)
    yellow = g.material('yellow', g.rgb(0xF08C00), rough=0.5, wear=1.0, dirt=0.6)
    copper = g.material('copper', g.rgb(0xC46A35), rough=0.35, metal=0.9, dirt=0.5)
    core = molten()
    c = Vector((0, 0, 17))
    eye = Vector((0.12, -0.62, 0.78)).normalized()  # 芯がのぞく向き。視点の方
    b.add(sphere(9.5), core, Matrix.Translation(c))
    # 芯のまわりを、割れた殻のように囲む輪
    tilt = Matrix.Translation(c + eye * 7.5) @ frame_along(eye)
    teeth = [(r * math.cos(a), r * math.sin(a)) for k in range(9) for a, r in [((k + t) * math.tau / 9, v) for t, v in ((0.0, 9.2), (0.28, 11.8), (0.58, 11.8), (0.84, 9.2))]]
    prism(b, teeth, 4.4, iron, tilt, hole=6.0)
    n = 46
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        a = i * math.pi * (3 - math.sqrt(5))
        d = Vector((math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z))
        if d.dot(eye) > 0.80 or c.z + d.z * 13 < 1:
            continue
        at = lambda r: Matrix.Translation(c + d * r) @ frame_along(d, rnd.random() * math.tau) @ Matrix.Rotation(rnd.uniform(-0.45, 0.45), 4, 'X')
        kind = (0, 1, 2, 3, 1, 4, 5)[i % 7]
        if kind == 0:  # 立ったボルト
            m = at(10)
            lathe(b, [(0, 1.7), (9, 1.7)], steel, m, 12)
            prism(b, circle(6, 3.5), 2.8, steel, m @ Matrix.Translation((0, 0, 9.5)), 0.3)
        elif kind == 1:  # めくれた装甲の板
            w, h = rnd.uniform(9, 12), rnd.uniform(7, 10)
            prism(b, [(-w / 2, -h / 2), (w * 0.35, -h * 0.6), (w / 2, h * 0.2), (w * 0.1, h / 2), (-w * 0.55, h * 0.3)], 1.6, yellow, at(13.5), 0.3)
        elif kind == 2:  # ナット
            prism(b, circle(6, 4.4), 3.2, rust if i % 4 else steel, at(12.8), 0.4, hole=2.2)
        elif kind == 3:  # ばね
            m = at(10.5)
            tube(b, [m @ Vector((2.5 * math.cos(t * 0.5), 2.5 * math.sin(t * 0.5), t * 0.19)) for t in range(52)], 0.75, steel)
        elif kind == 4:  # 折れた板
            prism(b, [(-5, -3), (5, -4), (6, 2), (1, 3.4), (-4, 4)], 1.8, rust, at(12.6), 0.3)
        else:  # 切れた管
            m = at(9)
            lathe(b, [(0, 2.3), (8.5, 2.3), (8.5, 1.5), (5, 1.5)], copper, m, 16)


def matte(mat):
    """空の照り返しで白っぽくならないようにする"""
    next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Specular IOR Level'].default_value = 0


def molten():
    """冷めかけの、ひび割れから光が漏れる鉄"""
    mat, nt, bsdf = g.nodes_of('core')
    new, link = nt.nodes.new, nt.links.new
    coord, cells, ramp = new('ShaderNodeTexCoord'), new('ShaderNodeTexVoronoi'), new('ShaderNodeValToRGB')
    cells.feature = 'DISTANCE_TO_EDGE'
    cells.inputs['Scale'].default_value = 0.2
    link(coord.outputs['Object'], cells.inputs['Vector'])
    link(cells.outputs['Distance'], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (1, 0.55, 0.03, 1)
    e[1].position, e[1].color = 0.5, (0.22, 0.025, 0.0, 1)
    mid = e.new(0.2)
    mid.color = (1, 0.21, 0.0, 1)
    bsdf.inputs['Base Color'].default_value = (0.05, 0.02, 0.01, 1)
    link(ramp.outputs[0], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
    matte(mat)
    return mat


def sphere(r):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=r)
    me = bpy.data.meshes.new('sphere')
    bm.to_mesh(me)
    bm.free()
    return me


# --- 弾薬: 弾帯が、巻貝のように渦を巻いて固まったもの。中心へ行くほど小さく、高くなる ---
def ammo(b):
    brass = g.material('brass', g.rgb(0xF2B640), rough=0.3, metal=0.75, dirt=0.45, stain=0.8, bump=0.03)
    tip = g.material('tip', g.rgb(0xC9602E), rough=0.3, metal=0.7, dirt=0.3, stain=0.85, bump=0.03)
    iron = g.material('iron', g.rgb(0x4A4F56), rough=0.42, metal=0.6, dirt=0.5, bump=0.05)
    n, per = 25, 11  # 弾の数と、1周の弾の数
    back = []
    for i in range(n):
        k = 1 - i / (n - 1)  # 外の端が 1、中心が 0
        a = -0.55 - i * math.tau / per
        size = 0.24 + 0.84 * k ** 1.15
        r = 1.6 + 14.5 * k ** 1.25
        z = 4 + 13 * (1 - k) ** 1.1
        out = Vector((math.cos(a), math.sin(a), -0.10 - 0.25 * (1 - k)))
        m = Matrix.Translation((r * math.cos(a), r * math.sin(a), z)) @ frame_along(out)
        s = size * 3.9
        lathe(b, [(z0 * s, r0 * s) for z0, r0 in [(0, 0.88), (0.22, 0.88), (0.24, 0.7), (0.42, 0.7), (0.5, 0.9), (2.5, 0.86), (2.95, 0.56), (3.35, 0.56)]], brass, m, 22)
        lathe(b, [(z0 * s, r0 * s) for z0, r0 in [(3.3, 0.5), (3.7, 0.5), (4.2, 0.4), (4.65, 0.22), (4.9, 0.02)]], tip, m, 22)
        # 弾をつなぐ輪
        lathe(b, [(z0 * s, r0 * s) for z0, r0 in [(1.15, 0.9), (1.17, 1.0), (1.5, 1.0), (1.52, 0.88)]], iron, m, 22)
        back.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    tube(b, back, 1.9, iron)
    lathe(b, [(0, 9), (8, 7), (13, 4), (17, 2)], iron, Matrix(), 24)


# --- 設計図のかけら: 壁ごと割れ落ちた、設計図の一部。鉄筋の出たコンクリートの面に、光る線が残っている ---
def blueprint(b):
    rnd = random.Random(5)
    stone = g.material('stone', g.rgb(0x9A978C), rough=0.9, wear=0.0, dirt=0.75, bump=0.6, scale=0.5, stain=0.6)
    blue = g.material('blue', (0.001, 0.035, 0.26, 1), rough=0.8, dirt=0.3, bump=0.3, stain=0.4)
    matte(blue)
    rust = g.material('rust', g.rgb(0x7A3F20), rough=0.75, metal=0.3, wear=0.0, dirt=0.4, bump=0.4)
    line = g.glow('line', (0.06, 0.5, 1.0, 1), 3.2)
    lean = Matrix.Translation((-2, 1, 11)) @ Matrix.Rotation(math.radians(9), 4, 'X') @ Matrix.Rotation(math.radians(-5), 4, 'Y') @ Matrix.Rotation(math.radians(-14), 4, 'Z')
    edge = [(-23, -9), (-17, -15), (-6, -13.5), (3, -17), (13, -14), (22, -5), (19, 4), (23.5, 11), (12, 15), (5, 12.5), (-5, 17), (-15, 13), (-19, 14), (-24, 3)]
    # 割れ口のでこぼこ
    bm = bmesh.new()
    rows = []
    fine = []
    for p, q in zip(edge, edge[1:] + edge[:1]):
        fine += [Vector(p).lerp(Vector(q), t / 4) for t in range(4)]
    for z, grow in ((5, 1.0), (3.6, 1.05), (0, 1.06), (-5, 1.0), (-10, 0.86)):
        rows.append([bm.verts.new((p.x * grow + (0 if z == 5 else rnd.uniform(-1.4, 1.4)), p.y * grow + (0 if z == 5 else rnd.uniform(-1.4, 1.4)), z + (0 if z == 5 else rnd.uniform(-0.8, 0.8)))) for p in fine])
    n = len(fine)
    for u, d in zip(rows, rows[1:]):
        for k in range(n):
            bm.faces.new((u[k], d[k], d[(k + 1) % n], u[(k + 1) % n]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('chunk')
    bm.to_mesh(me)
    bm.free()
    b.add(me, stone, lean, smooth=False)
    # 青く塗られた面。割れ口では、塗りがはがれて石が出ている
    prism(b, [(p.x * 0.9 + rnd.uniform(-0.8, 0.8), p.y * 0.88 + rnd.uniform(-0.8, 0.8)) for p in fine], 0.8, blue, lean @ Matrix.Translation((0, 0, 5.2)), 0.1)
    on = lambda pts: [lean @ Vector((x, y, 5.9)) for x, y in pts]
    # 銃の図面。左が割れて、続きがない
    gun = [(-20, 3.5), (-9, 4.5), (-9, 7), (3, 7), (3, 4.2), (15.5, 4.2), (15.5, 1.4), (4, 1.4), (3, -1), (-1, -1), (-2.6, -8), (-6.6, -8), (-5.4, -1), (-10, -1), (-12.5, -6.5), (-16, -6.5), (-14, 0), (-20.5, -1.5)]
    tube(b, on(gun), 0.62, line)
    # 寸法の線と、丸い目盛り
    tube(b, on([(2, -9.5), (17, -9.5)]), 0.4, line)
    for x in (2, 17):
        tube(b, on([(x, -11.3), (x, -7.7)]), 0.4, line)
    tube(b, on([(11 + x, -3.6 + y) for x, y in circle(28, 2.9) + circle(28, 2.9)[:1]]), 0.45, line)
    tube(b, on([(-6, 11), (8, 9.6)]), 0.35, line)
    # 折れ曲がった鉄筋
    for pts in (
        [(16, 9, -2), (24, 10, -2), (28, 13, 1), (29, 15, 6)],
        [(18, 0, -2), (25, 1, -3), (28, 0, -2)],
        [(16, -8, -2), (24, -9, -2), (29, -12, 0), (33, -12, 3)],
    ):
        way = [Vector(p) for p in pts]
        curve = [catmull(way, i / 24) for i in range(25)]
        tube(b, [lean @ p for p in curve], 1.35, rust)
        for i in range(2, 25, 2):
            o = curve[i]
            d = (curve[min(24, i + 1)] - curve[i - 1]).normalized()
            lathe(b, [(-0.4, 1.35), (0, 1.75), (0.4, 1.35)], rust, lean @ Matrix.Translation(o) @ frame_along(d), 14)


def catmull(p, t):
    """点を全部通るなめらかな曲線の、t(0〜1)の位置"""
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    s = min(t, 0.99999) * (len(p) - 3)
    i, u = int(s), s - int(s)
    a, b, c, d = p[i : i + 4]
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u**3)


LOOT = {'scrap': scrap, 'ammo': ammo, 'blueprint': blueprint}


def shoot(path, size, center):
    g.frame(size * SCALE, center, SKIN_PX / SCALE)
    g.scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    return Image.open(path).convert('RGBA')


def draw(name, samples):
    g.reset()
    g.scene.cycles.samples = samples
    b = g.Body()
    LOOT[name](b)
    tmp = Path(tempfile.mkdtemp())
    big = shoot(tmp / 'icon.png', 60, (0, 0, 10))
    # アイコンは、余白を切り、いちばん長い辺を ICON にそろえる
    box = big.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox()
    art = big.crop(box)
    k = ICON * SKIN_PX / max(art.size)
    art = art.resize((round(art.width * k), round(art.height * k)), Image.LANCZOS)
    icon = Image.new('RGBA', (ICON * SKIN_PX,) * 2)
    icon.paste(art, ((icon.width - art.width) // 2, (icon.height - art.height) // 2))
    icon.save(OUT / f'loot_{name}.png', optimize=True)
    # 床に落ちている姿
    bpy.ops.mesh.primitive_plane_add(size=900)
    bpy.context.object.is_shadow_catcher = True
    soften(shoot(tmp / 'ground.png', GROUND, (0, 0, 6))).save(OUT / f'loot_{name}_ground.png', optimize=True)


if __name__ == '__main__':
    names = [a for a in sys.argv[1:] if a in LOOT]
    samples = next((int(a) for a in sys.argv[1:] if a.isdigit()), 96)
    for name in names or LOOT:
        draw(name, samples)

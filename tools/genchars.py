"""キャラと銃を立体で組み立て、ゲームの視点(斜め上)から見た絵を全方向ぶん描き出す。

使い方: python tools/genchars.py <作業フォルダ> <種類> [部品...]   (bpy が必要。pip install bpy)
種類は player / grunt / rusher / marksman、部品は PARTS のキー。まとめて実行すると遅いので、分けて並べて動かせる。
全部そろったら tools/packchars.py を実行して、ゲームで使う画像にまとめる。
長さの単位は、ゲーム内の px。体の座標は (前, 右, 上) で、原点は足元。
"""

import json
import math
import sys
from pathlib import Path

import bpy
import mathutils
from mathutils import Matrix, Vector

# --- 視点と光。src/config/balance.ts の VIEW と合わせる ---
PITCH = math.radians(55)  # 見下ろす角度
PX = 3  # 1px を何画素で描くか
SUN = Vector((0.60, -0.50, -0.95)).normalized()  # 光の進む向き。左上の奥から右下へ

scene = bpy.context.scene


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global scene
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    c = scene.cycles
    c.device, c.samples, c.use_denoising = 'CPU', 48, True
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces = 4, 2, 3
    c.filter_width = 0.9
    scene.render.film_transparent = True
    scene.render.threads_mode, scene.render.threads = 'FIXED', 4
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.35
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background') or world.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value = (0.42, 0.52, 0.72, 1)
    bg.inputs[1].default_value = 0.42
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle, sun.data.color = 6.6, math.radians(2), (1, 0.92, 0.79)
    sun.rotation_mode = 'QUATERNION'
    sun.rotation_quaternion = Vector((0, 0, -1)).rotation_difference(SUN)
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 2000
    cam.rotation_euler = (math.pi / 2 - PITCH, 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam


def frame(size, center=(0, 0, 0), px=PX):
    """地面の上の点か空中の点 center(画面の右, 奥, 上)を画像の中心にして、一辺 size px の正方形を写す"""
    cam = scene.camera
    cam.data.ortho_scale = size
    cam.location = Vector(center) + Matrix.Rotation(math.pi / 2 - PITCH, 3, 'X') @ Vector((0, 0, 600))
    scene.render.resolution_x = scene.render.resolution_y = int(size * px)


# --- 材質 ---
def nodes_of(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        nt.nodes.clear()
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    return mat, nt, bsdf


def rgb(h):
    """sRGB の色を、計算用の明るさに直す"""
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


def material(name, color, rough=0.45, metal=0.0, wear=0.0, dirt=0.5, bump=0.12, scale=0.9, coat=0.0, seams=0.0, stain=0.7, cloth=0.0):
    """角の塗装がはげ、くぼみに汚れがたまった材質"""
    mat, nt, b = nodes_of(name)
    new, link = nt.nodes.new, nt.links.new
    coord = new('ShaderNodeTexCoord')
    noise = new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = scale * 0.35, 8
    link(coord.outputs['Object'], noise.inputs['Vector'])
    fine = new('ShaderNodeTexNoise')
    fine.inputs['Scale'].default_value, fine.inputs['Detail'].default_value = scale * 2.2, 4
    link(coord.outputs['Object'], fine.inputs['Vector'])

    folds = None
    if cloth:
        wave = new('ShaderNodeTexNoise')
        wave.inputs['Scale'].default_value, wave.inputs['Detail'].default_value, wave.inputs['Distortion'].default_value = 0.14, 1.2, 0.7
        stretch = new('ShaderNodeMapping')
        stretch.inputs['Scale'].default_value = (1, 1.5, 0.45)
        link(coord.outputs['Object'], stretch.inputs['Vector'])
        link(stretch.outputs[0], wave.inputs['Vector'])
        folds = wave.outputs['Fac']

    def mix(kind, fac, a, bcol):
        m = new('ShaderNodeMix')
        m.data_type, m.blend_type = 'RGBA', kind
        if hasattr(fac, 'links'):
            link(fac, m.inputs[0])
        else:
            m.inputs[0].default_value = fac
        for sock, v in ((m.inputs[6], a), (m.inputs[7], bcol)):
            if hasattr(v, 'links'):
                link(v, sock)
            else:
                sock.default_value = v
        return m.outputs[2]

    def ramp(src, lo, hi):
        r = new('ShaderNodeMapRange')
        r.inputs[1].default_value, r.inputs[2].default_value = lo, hi
        link(src, r.inputs[0])
        return r.outputs[0]

    def calc(op, x, y=0.0):
        m = new('ShaderNodeMath')
        m.operation = op
        for sock, v in zip(m.inputs, (x, y)):
            if hasattr(v, 'links'):
                link(v, sock)
            else:
                sock.default_value = v
        return m.outputs[0]

    dark = tuple(v * stain for v in color[:3]) + (1,)
    col = mix('MIX', ramp(noise.outputs['Fac'], 0.66, 0.40), color, dark)
    # 細かいすり傷と土ぼこり
    col = mix('MIX', ramp(fine.outputs['Fac'], 0.66, 0.80), col, tuple(v * 0.35 + 0.03 * min(1, max(color[:3]) * 12) for v in color[:3]) + (1,))
    line = None
    if seams or wear:
        # 部品のふちまでの長さ。部品の大きさと、ふちから溝までの長さは Body.add が o.color に入れる
        info = new('ShaderNodeObjectInfo')
        dims, at = new('ShaderNodeSeparateColor'), new('ShaderNodeSeparateXYZ')
        link(info.outputs['Color'], dims.inputs[0])
        link(coord.outputs['Generated'], at.inputs[0])
        rims = [calc('MULTIPLY', calc('SUBTRACT', 0.5, calc('ABSOLUTE', calc('SUBTRACT', at.outputs[i], 0.5))), dims.outputs[i]) for i in range(3)]
    if seams:
        # 板のふちに沿う溝
        for rim in rims:
            groove = ramp(calc('ABSOLUTE', calc('SUBTRACT', rim, info.outputs['Alpha'])), 0.34, 0.16)
            line = groove if line is None else calc('MAXIMUM', line, groove)
        line = calc('MULTIPLY', line, seams)
        col = mix('MIX', line, col, tuple(v * 0.06 for v in color[:3]) + (1,))
    if dirt:
        ao = new('ShaderNodeAmbientOcclusion')
        ao.samples = 4
        ao.inputs['Distance'].default_value = 3.0
        inv = ramp(ao.outputs['AO'], 0.85, 0.35)
        m = new('ShaderNodeMath')
        m.operation = 'MULTIPLY'
        link(inv, m.inputs[0])
        m.inputs[1].default_value = dirt
        col = mix('MIX', m.outputs[0], col, (0.012, 0.010, 0.008, 1))
    if folds is not None:
        # 布のしわ。谷を暗くする
        col = mix('MIX', calc('MULTIPLY', ramp(folds, 0.50, 0.32), 0.6), col, tuple(v * 0.3 for v in color[:3]) + (1,))
    if wear:
        # 角(2つの面のふちが重なる所)の塗装がはげる
        x, y, z = rims
        edge = calc('MAXIMUM', calc('MINIMUM', x, y), calc('MINIMUM', calc('MAXIMUM', x, y), z))
        bare = calc('MULTIPLY', calc('MULTIPLY', ramp(edge, 0.62, 0.3), ramp(fine.outputs['Fac'], 0.40, 0.56)), wear)
        col = mix('MIX', bare, col, tuple(min(1, v * 0.45 + 0.24) for v in color[:3]) + (1,))
    link(col, b.inputs['Base Color'])
    b.inputs['Metallic'].default_value = metal
    r = ramp(fine.outputs['Fac'], 0.2, 0.8)
    rr = new('ShaderNodeMapRange')
    rr.inputs[3].default_value, rr.inputs[4].default_value = rough - 0.1, rough + 0.14
    link(r, rr.inputs[0])
    link(rr.outputs[0], b.inputs['Roughness'])
    if coat:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.2
    bp = new('ShaderNodeBump')
    bp.inputs['Strength'].default_value, bp.inputs['Distance'].default_value = bump, 0.5
    height = fine.outputs['Fac']
    if line is not None:
        cut = new('ShaderNodeMath')
        cut.operation, cut.inputs[1].default_value = 'MULTIPLY_ADD', -4.0
        link(line, cut.inputs[0])
        link(height, cut.inputs[2])
        height = cut.outputs[0]
    if folds is not None:
        height = calc('ADD', calc('MULTIPLY', folds, cloth), height)
    link(height, bp.inputs['Height'])
    link(bp.outputs[0], b.inputs['Normal'])
    return mat


def glow(name, color, power):
    mat, nt, b = nodes_of(name)
    b.inputs['Base Color'].default_value = color
    b.inputs['Roughness'].default_value = 0.08
    b.inputs['Emission Color'].default_value = color
    b.inputs['Emission Strength'].default_value = power
    return mat


# --- 形。どれも (前, 右, 上) の座標で置く ---
def V(f, s, u):
    return Vector((f, -s, u))


class Body:
    """部品を集めて、足元を軸にまとめて向きを変えられるようにする"""

    def __init__(self):
        self.root = bpy.data.objects.new('root', None)
        scene.collection.objects.link(self.root)
        self.parts = []

    def add(self, mesh, mat, matrix, smooth=True, bevel=0.0, subdiv=0, solid=0.0, seam=None, split=None):
        o = bpy.data.objects.new('part', mesh)
        dims = [max(v.co[i] for v in mesh.vertices) - min(v.co[i] for v in mesh.vertices) for i in range(3)]
        inset = 1.5 if seam is None else seam * dims['xyz'.index(split)]
        if split:
            # 溝を入れない向きは、ふちが無いとみなす大きさにする
            dims = [d if axis == split else 1000 for d, axis in zip(dims, 'xyz')]
        o.color = (*dims, inset)
        scene.collection.objects.link(o)
        mesh.materials.append(mat)
        if smooth:
            for p in mesh.polygons:
                p.use_smooth = True
        if solid:
            m = o.modifiers.new('s', 'SOLIDIFY')
            m.thickness, m.offset = solid, 1
        if bevel:
            m = o.modifiers.new('b', 'BEVEL')
            m.width, m.segments, m.limit_method = bevel, 3, 'ANGLE'
            m.angle_limit = math.radians(35)
        if subdiv:
            m = o.modifiers.new('d', 'SUBSURF')
            m.levels = m.render_levels = subdiv
        o.parent = self.root
        o.matrix_local = matrix
        self.parts.append(o)
        return o

    def box(self, at, size, mat, rot=(0, 0, 0), bevel=0.8, taper=1.0, shear=0.0):
        """size は (前後, 左右, 上下)。rot は (右回りの横倒し, 前かがみ, 右向き) の度。taper は上の面の大きさの割合"""
        import bmesh

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            k = taper if v.co.z > 0 else 1
            v.co = Vector((v.co.x * size[0] * k + (shear if v.co.z > 0 else 0), v.co.y * size[1] * k, v.co.z * size[2]))
        me = bpy.data.meshes.new('m')
        bm.to_mesh(me)
        bm.free()
        return self.add(me, mat, place(at, rot), bevel=min(bevel, min(size) * 0.45))

    def ball(self, at, radii, mat, rot=(0, 0, 0), cut=None, solid=0.0):
        """だ円体。cut を渡すと、その高さ(-1〜1)より下を切り落とした殻にする"""
        import bmesh

        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=1)
        if cut is not None:
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, cut), plane_no=(0, 0, -1), clear_outer=True)
        for v in bm.verts:
            v.co = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
        me = bpy.data.meshes.new('m')
        bm.to_mesh(me)
        bm.free()
        return self.add(me, mat, place(at, rot), solid=solid, bevel=solid * 0.4)

    def limb(self, a, b, ra, rb, mat, flat=1.0, segments=24):
        """a から b へ伸びる、両端が丸い棒"""
        import bmesh

        a, b = V(*a), V(*b)
        d = b - a
        n = d.length
        bm = bmesh.new()
        rings = []
        steps = 6
        prof = [(-ra * math.cos(t * math.pi / 2 / steps), ra * math.sin(t * math.pi / 2 / steps)) for t in range(steps)]
        prof += [(n * t / 4, ra + (rb - ra) * t / 4) for t in range(5)]
        prof += [(n + rb * math.sin(t * math.pi / 2 / steps), rb * math.cos(t * math.pi / 2 / steps)) for t in range(1, steps + 1)]
        for z, r in prof:
            r = max(r, 0.01)
            rings.append([bm.verts.new((r * math.cos(k * 2 * math.pi / segments), r * flat * math.sin(k * 2 * math.pi / segments), z)) for k in range(segments)])
        for p, q in zip(rings, rings[1:]):
            for k in range(segments):
                bm.faces.new((p[k], p[(k + 1) % segments], q[(k + 1) % segments], q[k]))
        me = bpy.data.meshes.new('m')
        bm.to_mesh(me)
        bm.free()
        rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        return self.add(me, mat, Matrix.Translation(a) @ rot)

    def along(self, a, b, at, out, size, mat, bevel=0.8, lift=0.0, taper=1.0):
        """a→b の棒に沿う板。at は棒の上の位置(0〜1)、out は板の向く向き(前, 右, 上)、size は (長さ, 幅, 厚み)"""
        a, b, out = V(*a), V(*b), V(*out)
        x = (b - a).normalized()
        z = (out - x * out.dot(x)).normalized()
        y = z.cross(x)
        m = Matrix((x, y, z)).transposed().to_4x4()
        m.translation = a.lerp(b, at) + z * lift
        o = self.box((0, 0, 0), size, mat, bevel=bevel, taper=taper)
        o.matrix_local = m
        return o

    def ring(self, a, b, at, radius, tube, mat):
        a, b = V(*a), V(*b)
        bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=tube, major_segments=32, minor_segments=10)
        o = bpy.context.object
        me = o.data
        bpy.data.objects.remove(o)
        rot = Vector((0, 0, 1)).rotation_difference((b - a).normalized()).to_matrix().to_4x4()
        return self.add(me, mat, Matrix.Translation(a.lerp(b, at)) @ rot)

    def sheet(self, grid, mat, thick=0.5):
        """点の並び(行ごと)を張った布"""
        import bmesh

        bm = bmesh.new()
        rows = [[bm.verts.new(V(*p)) for p in row] for row in grid]
        for p, q in zip(rows, rows[1:]):
            for k in range(len(p) - 1):
                bm.faces.new((p[k], p[k + 1], q[k + 1], q[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new('m')
        bm.to_mesh(me)
        bm.free()
        return self.add(me, mat, Matrix(), solid=thick, subdiv=2)


def place(at, rot):
    r = [math.radians(v) for v in rot]
    m = Matrix.Rotation(-r[2], 4, 'Z') @ Matrix.Rotation(r[1], 4, 'Y') @ Matrix.Rotation(r[0], 4, 'X')
    m.translation = V(*at)
    return m


def elbow(shoulder, hand, upper, lower, hint):
    """肩と手の位置から、ひじの位置を求める。hint の側へ曲げる"""
    s, h = Vector(shoulder), Vector(hand)
    d = h - s
    n = min(d.length, (upper + lower) * 0.995)
    a = (upper * upper - lower * lower + n * n) / (2 * n)
    up = Vector(hint) - d.normalized() * Vector(hint).dot(d.normalized())
    return tuple(s + d.normalized() * a + up.normalized() * math.sqrt(max(0, upper * upper - a * a)))


def patch(body, at, radii, az, el, mat, rot=(0, 0, 0), solid=0.5, n=16, split='y'):
    """だ円体の表面の一部を切り出した板。az は正面からの左右の角度、el は上下の角度の範囲(度)"""
    import bmesh

    bm = bmesh.new()
    rows = []
    for i in range(n + 1):
        e = math.radians(el[0] + (el[1] - el[0]) * i / n)
        row = []
        for k in range(n + 1):
            a = math.radians(az[0] + (az[1] - az[0]) * k / n)
            row.append(bm.verts.new((radii[0] * math.cos(e) * math.cos(a), -radii[1] * math.cos(e) * math.sin(a), radii[2] * math.sin(e))))
        rows.append(row)
    for p, q in zip(rows, rows[1:]):
        for k in range(n):
            bm.faces.new((p[k], q[k], q[k + 1], p[k + 1]))
    me = bpy.data.meshes.new('m')
    bm.to_mesh(me)
    bm.free()
    me.update()
    # 外向きに厚みを付ける
    outward = me.polygons[0].normal.dot(me.polygons[0].center) > 0
    return body.add(me, mat, place(at, rot), solid=solid if outward else -solid, bevel=min(0.35, solid * 0.45), seam=0.29, split=split)


# --- 武器。銃身の軸は f の向き。g は (右, 上) の位置 ---
def rifle(b, m, stance, muzzle, style):
    first = len(b.parts)
    ahead, s, u = stance['gun']
    steel, black, wood, glass = m['steel'], m['black'], m['wood'], m['lens']
    P = lambda f, ds, du: (f, s + ds, u + du)
    body = {'smg': m['black'], 'grunt': m['tan']}.get(style, black)
    long = style in ('dmr', 'sniper')
    # 銃身と先端
    b.limb(P(22, 0, 0), P(muzzle - 1, 0, 0), 0.85 if not long else 1.0, 0.8 if not long else 0.95, steel)
    tip = 4.5 if style != 'sniper' else 5.5
    b.box(P(muzzle - tip / 2, 0, 0), (tip, 2.4 if style != 'sniper' else 3.6, 2.4), black, bevel=0.5)
    # 機関部
    b.box(P(15, 0, -0.6), (15, 3.0, 4.6), body, bevel=0.6)
    b.box(P(15, 0, 2.0), (14, 2.2, 1.0), black, bevel=0.3)
    b.box(P(13.5, 1.6, 0.4), (5, 0.4, 1.5), steel, bevel=0.15)
    # 銃床と握り
    if style == 'sg':
        b.box(P(3.5, 0, -1.6), (12, 2.4, 4.2), wood, rot=(0, 6, 0), bevel=0.9)
    elif style == 'smg':
        b.box(P(5, 0, 0.6), (9, 1.4, 1.2), steel, bevel=0.3)
        b.box(P(0.8, 0, -1), (1.6, 2.2, 5.5), black, bevel=0.5)
    else:
        b.box(P(4.5, 0, -0.3), (9, 2.0, 2.4), black, bevel=0.6)
        b.box(P(1.2, 0, -1.4), (4.4, 2.5, 5.6), body, bevel=0.8)
    b.box(P(10.5, 0, -4.6), (2.4, 1.9, 5), black, rot=(0, 16, 0), bevel=0.7)
    # 弾倉
    if style != 'sg':
        size = {'smg': (2.4, 1.7, 8.5), 'dmr': (3.6, 2.0, 4.6), 'sniper': (4.4, 2.2, 4)}.get(style, (3.2, 1.9, 7.5))
        b.box(P(17.5, 0, -3 - size[2] / 2), size, m['steel'] if style == 'smg' else black, rot=(0, -9, 0), bevel=0.5)
    # 前の持ち手
    end = {'ar': 38, 'grunt': 31, 'smg': 29, 'sg': 38, 'dmr': 42, 'sniper': 38}[style]
    if style == 'sg':
        b.limb(P(22, 0, -2.4), P(muzzle - 5, 0, -2.4), 1.0, 1.0, steel)
        b.box(P(30, 0, -2.3), (12, 3.6, 3.4), wood, bevel=1.1)
        for k in range(5):
            b.box(P(26 + k * 2, 0, -2.3), (0.5, 3.9, 3.6), m['black'], bevel=0.2)
    else:
        n = end - 21
        b.box(P(21 + n / 2, 0, 0), (n, 3.0, 3.4), body, bevel=0.6)
        for k in range(int(n / 1.7)):
            b.box(P(22 + k * 1.7, 0, 1.9), (0.8, 1.9, 0.9), black, bevel=0.15)
            if k % 2:
                for d in (-1, 1):
                    b.box(P(22 + k * 1.7, d * 1.5, 0), (1.9, 0.35, 1.1), m['hole'], bevel=0.1)
    # 照準器
    if long:
        L = 17 if style == 'sniper' else 13
        b.limb(P(9, 0, 5), P(9 + L, 0, 5), 1.35, 1.35, black)
        b.limb(P(8, 0, 5), P(11, 0, 5), 1.9, 1.9, black)
        b.limb(P(9 + L - 3, 0, 5), P(9 + L + 0.5, 0, 5), 2.3, 2.3, black)
        b.ball(P(9 + L + 2.2, 0, 5), (0.8, 1.9, 1.9), glass)
        b.box(P(9 + L / 2, 0, 6.6), (2.2, 2, 1.4), black, bevel=0.4)
        for f in (12, 9 + L - 5):
            b.box(P(f, 0, 3), (1.6, 2.6, 2.6), black, bevel=0.3)
        for d in (-1, 1):
            b.limb(P(end - 1, d * 1.2, -1.8), P(end + 9, d * 1.7, -2.4), 0.55, 0.5, steel)
    elif style != 'sg':
        b.box(P(15.5, 0, 3.8), (5.5, 2.6, 2.8), black, bevel=0.7)
        b.ball(P(18.2, 0, 4), (0.5, 0.95, 0.95), glass)
        b.box(P(end - 1.5, 0, 3.1), (1.2, 1.2, 2.6), black, bevel=0.3)
    else:
        b.ball(P(muzzle - 2, 0, 1.6), (0.6, 0.6, 0.6), m['brass'])
        for k in range(4):
            b.limb(P(13 + k * 1.9, 1.9, 1.2), P(13 + k * 1.9, 1.9, -1.4), 0.75, 0.75, m['shell'])
    thicken(b.parts[first:], (s, u))
    move(b.parts[first:], Matrix.Translation(V(ahead, 0, 0)))


def thicken(parts, g, k=1.3):
    """遠目にも銃と分かるように、長さはそのままで太くする"""
    axis = V(0, *g)
    grow = Matrix.Translation(axis) @ Matrix.Diagonal((1, k, k, 1)) @ Matrix.Translation(-axis)
    for o in parts:
        o.data.transform(grow @ o.matrix_basis)
        o.matrix_basis = Matrix()


def move(parts, by):
    for o in parts:
        o.matrix_basis = by @ o.matrix_basis


def club(b, m, a, z):
    """鬼の金棒。a が持ち手の端、z が先"""
    A, Z = Vector(a), Vector(z)
    at = lambda t: tuple(A.lerp(Z, t))
    b.limb(at(0.02), at(0.36), 1.3, 1.4, m['leather'])
    for t in (0.05, 0.12, 0.19, 0.26):
        b.ring(at(t), at(t + 0.1), 0, 1.4, 0.35, m['black'])
    b.ring(a, tuple(A * 2 - Z), 0.06, 2.0, 0.5, m['steel'])
    b.limb(at(0.36), at(0.95), 2.4, 4.4, m['iron'], segments=8)
    b.ring(at(0.36), at(0.5), 0, 2.8, 0.6, m['steel'])
    d = (Z - A).normalized()
    side = d.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(d)
    for i in range(6):
        t = 0.44 + i * 0.09
        r = 2.4 + (4.4 - 2.4) * (t - 0.36) / 0.59
        for k in range(6):
            q = (k + (i % 2) * 0.5) * math.pi / 3
            o = side * math.cos(q) + up * math.sin(q)
            p = A.lerp(Z, t)
            b.limb(tuple(p + o * r * 0.8), tuple(p + o * (r + 1.7)), 0.95, 0.12, m['steel'], segments=10)


# --- 体 ---
KINDS = {
    'player': dict(main=0xE0A818, dark=0x6B4E17, cloth=0x23262C, boots=0x8A5A18, visor=(0.02, 0.75, 1.0, 1), gun='ar', muzzle=50),
    'grunt': dict(main=0xB4231F, dark=0x571210, cloth=0x23242A, boots=0x5E1614, visor=(0.25, 0.65, 1.0, 1), gun='grunt', muzzle=40),
    'rusher': dict(main=0xD0611A, dark=0x6E2C08, cloth=0x26221F, boots=0x5A2A10, visor=(1.0, 0.35, 0.02, 1), gun=None, muzzle=40),
    'marksman': dict(main=0x7B3DAE, dark=0x3A1D58, cloth=0x201E2A, boots=0x2C2440, visor=(0.05, 0.75, 1.0, 1), gun='sniper', muzzle=62),
}

# 銃の構え。0 が下ろした構え、1 が持ち上げる途中、2 が照準器をのぞく構え。src/entities/Rig.ts が、この順に替える。
# gun は銃身の軸の (前への移動, 右, 上)、right と left は手の位置と、ひじを曲げる向き、
# head は頭の (前, 右, 上) への移動と、右への傾き(度)、lean は上半身を腰から前へ倒す角度(度)
STANCES = [
    dict(gun=(0, 3.2, 52), right=((10.4, 3.6, 46.8), (-0.7, 0.9, -0.8)), left=((28.5, 2.6, 48.8), (0.1, -0.8, -0.9)), head=((0, 0, 0), 0), lean=0),
    dict(gun=(5, 4.4, 57.5), right=((15.4, 4.8, 52.3), (-0.4, 1, -0.3)), left=((28.6, 3.8, 54.3), (0.1, -0.9, -0.7)), head=((0.6, 1.0, -0.6), 6), lean=6),
    dict(gun=(9, 5.4, 62.5), right=((19.4, 5.8, 57.3), (-0.2, 1, 0.25)), left=((29.5, 4.8, 59.3), (0.1, -0.9, -0.5)), head=((1.0, 2.6, -1.2), 14), lean=12),
]


def lean(stance):
    """上半身を、腰を軸に前へ倒す"""
    waist = Matrix.Translation(V(-0.5, 0, 37))
    return waist @ Matrix.Rotation(math.radians(stance['lean']), 4, 'Y') @ waist.inverted()


def leaned(stance, p):
    """点 (前, 右, 上) が、上半身を倒した時に来る所"""
    v = lean(stance) @ V(*p)
    return (v.x, -v.y, v.z)


def materials(kind):
    k = KINDS[kind]
    return dict(
        main=material('main', rgb(k['main']), rough=0.36, wear=1.0, coat=0.35, bump=0.09, seams=0.95, dirt=0.85, stain=0.7),
        dark=material('dark', rgb(k['dark']), rough=0.55, wear=0.5),
        cloth=material('cloth', rgb(k['cloth']), rough=0.85, bump=0.4, scale=1.6, cloth=6),
        cape=material('cape', tuple(v * (0.8 if kind == 'marksman' else 1) for v in rgb(k['main'])[:3]) + (1,), rough=0.85, bump=0.5, scale=1.2, dirt=0.85, cloth=6),
        pants=material('pants', tuple(v * 0.42 + 0.004 for v in rgb(k['main'])[:3]) + (1,), rough=0.85, bump=0.45, scale=1.5, cloth=8),
        boots=material('boots', rgb(k['boots']), rough=0.6, wear=0.5),
        leather=material('leather', rgb(0x5B4A33), rough=0.75, bump=0.25, wear=0.3),
        pack=material('pack', rgb(0x6A5C3C), rough=0.85, bump=0.4, scale=1.4, cloth=5),
        roll=material('roll', rgb(0x4A4634 if kind == 'player' else 0x33312F), rough=0.9, bump=0.4, scale=1.4, cloth=5),
        rubber=material('rubber', rgb(0x15171B), rough=0.6),
        steel=material('steel', rgb(0x6C7178), rough=0.38, metal=0.9, wear=0.4),
        iron=material('iron', rgb(0x3E4146), rough=0.5, metal=0.7, wear=0.8),
        black=material('black', rgb(0x1E2024), rough=0.42, metal=0.35, wear=0.9),
        hole=material('hole', rgb(0x050506), rough=0.9, dirt=0),
        tan=material('tan', rgb(0x5E4F38), rough=0.5, metal=0.2, wear=0.7),
        wood=material('wood', rgb(0x7A4218), rough=0.45, coat=0.3, bump=0.2),
        brass=material('brass', rgb(0xC9983A), rough=0.3, metal=1.0),
        shell=material('shell', rgb(0xA8261C), rough=0.45),
        bone=material('bone', rgb(0xD8C9A2), rough=0.45, dirt=0.7),
        white=material('white', rgb(0xD5D7D9), rough=0.5),
        visor=glow('visor', k['visor'], 1.6),
        lens=glow('lens', (0.05, 0.25, 0.5, 1), 0.25),
    )


def arm(b, m, shoulder, hand, hint, right):
    e = elbow(shoulder, hand, 13.5, 13, hint)
    out = (0, 1 if right else -1, 0.5)
    b.limb(shoulder, e, 4.3, 3.6, m['cloth'])
    b.along(shoulder, e, 0.62, out, (7.5, 7, 2.2), m['main'], bevel=1.0, lift=2.7, taper=0.8)
    b.ring(shoulder, e, 0.95, 3.6, 0.7, m['rubber'])
    b.ball(e, (3.9, 3.9, 3.9), m['rubber'])
    b.along(shoulder, e, 1.02, tuple(Vector(e) - Vector(hand) + Vector(out) * 4), (4.8, 5, 1.8), m['main'], bevel=0.8, lift=3.0, taper=0.7)
    b.limb(e, hand, 3.7, 2.8, m['cloth'])
    top = (0, out[1] * 0.5, 1)
    b.along(e, hand, 0.52, top, (9.5, 6.6, 2.6), m['main'], bevel=1.1, lift=2.0, taper=0.82)
    b.along(e, hand, 0.52, (0, out[1], -0.2), (8.5, 4.6, 2.0), m['main'], bevel=0.9, lift=2.6, taper=0.85)
    b.along(e, hand, 0.56, top, (4.6, 2.6, 0.7), m['dark'], bevel=0.3, lift=3.7)
    b.ring(e, hand, 0.86, 3.1, 0.8, m['rubber'])
    for t in (0.22, 0.78):
        b.along(e, hand, t, top, (1.3, 7.2, 3.0), m['rubber'], bevel=0.4, lift=2.1)
    # 手袋
    d = (Vector(hand) - Vector(e)).normalized()
    b.limb(hand, tuple(Vector(hand) + d * 2.4), 2.7, 2.5, m['rubber'])
    return e


def pauldron(b, m, at, right, big=1.0):
    s = 1 if right else -1
    r = 6.4 * big
    patch(b, at, (r, r, r * 1.12), (s * 90 - 100, s * 90 + 100), (-30, 90), m['main'], rot=(s * 14, 0, 0), solid=1.0, split='x')
    patch(b, at, (r + 0.5, r + 0.5, r * 1.12 + 0.4), (s * 90 - 98, s * 90 + 98), (-34, -20), m['dark'], rot=(s * 14, 0, 0), solid=0.8)
    patch(b, at, (r + 0.8, r + 0.8, r * 1.12 + 0.8), (s * 90 - 26, s * 90 + 26), (2, 44), m['rubber'], rot=(s * 14, 0, 0), solid=0.6)
    patch(b, at, (r + 1.3, r + 1.3, r * 1.12 + 1.3), (s * 90 - 17, s * 90 + 17), (10, 36), m['dark'], rot=(s * 14, 0, 0), solid=0.5)
    for a in (-52, 52):
        for e in (8, 52):
            q, w = math.radians(s * 90 + a), math.radians(e)
            b.ball((at[0] + (r + 1) * math.cos(w) * math.cos(q), at[1] + (r + 1) * math.cos(w) * math.sin(q), at[2] + (r * 1.12 + 1) * math.sin(w)), (0.62, 0.62, 0.62), m['steel'])


def torso(b, m, kind):
    # 腹と胸。前へ少しかがむ
    b.ball((-0.5, 0, 38), (8.4, 10, 6), m['cloth'])
    b.ball((0.5, 0, 44), (8, 9.4, 7), m['cloth'])
    for k in range(3):
        b.ring((-0.4 + k * 0.4, 0, 40 + k * 2.6), (0.6 + k * 0.4, 0, 46 + k * 2.6), 0, 8.1, 0.8, m['rubber'])
    b.ball((2, 0, 52), (9, 11, 8.5), m['cloth'])
    patch(b, (2, 0, 51), (10.2, 11.6, 9.6), (-74, 74), (-34, 46), m['main'], solid=1.3)
    patch(b, (2, 0, 51), (11.4, 12.6, 10.6), (-4, 4), (-30, 40), m['rubber'], solid=0.3)
    for s in (-1, 1):
        patch(b, (2, 0, 51), (11.5, 12.8, 10.8), (s * 34 - 17, s * 34 + 17), (-8, 26), m['main'], solid=0.8)
        patch(b, (2, 0, 51), (11.6, 12.8, 10.8), (s * 34 - 12, s * 34 + 12), (-26, -14), m['dark'], solid=0.5)
        # 肩ひも
        b.box((0.5, s * 6.2, 60.3), (13, 3.2, 1.6), m['rubber'], rot=(0, 4, 0), bevel=0.6)
        b.box((3.5, s * 6.2, 61.2), (3.5, 3.6, 1.2), m['dark'], rot=(0, 6, 0), bevel=0.4)
    patch(b, (0, 0, 51), (10.4, 11.4, 9.8), (110, 250), (-40, 50), m['main'], solid=1.2)
    for k in (-1, 0, 1):
        b.box((13.2, k * 5.0, 45.4), (3.4, 4.3, 7.4), m['leather'], rot=(0, -6, k * 16), bevel=0.8)
        b.box((13.7, k * 5.0, 48.6), (3.8, 4.6, 2.2), m['leather'], rot=(0, -6, k * 16), bevel=0.6)
        b.box((15.4, k * 5.2, 47.4), (0.7, 1.3, 1.8), m['steel'], rot=(0, 0, k * 16), bevel=0.2)
    # 首
    b.limb((2, 0.4, 58), (4.5, 0.8, 63), 5.4, 5.0, m['cloth'])
    b.ring((3, 0.5, 60), (5, 1, 65), 0, 6.0, 1.3, m['rubber'])
    # 腰ベルトと小物入れ
    b.ring((-0.5, 0, 36.5), (-0.5, 0, 40), 0, 9.4, 1.5, m['leather'])
    for a, size in ((25, (4, 5, 5.5)), (-25, (4, 5, 5.5)), (68, (4, 5.4, 6)), (-68, (4, 5.4, 6)), (112, (4, 5, 5.5)), (-112, (4, 5, 5.5))):
        r = math.radians(a)
        at = (-0.5 + 10.6 * math.cos(r), 10.8 * math.sin(r), 36)
        b.box(at, size, m['leather'], rot=(0, 0, a), bevel=1.0)
        b.box((at[0] + 0.5 * math.cos(r), at[1] + 0.5 * math.sin(r), 38), (4.4, size[1] + 0.4, 1.8), m['leather'], rot=(0, 0, a), bevel=0.6)


def backpack(b, m, mat, big=1.0):
    b.box((-12.2, 0, 51), (8, 15 * big, 17), mat, rot=(0, 5, 0), bevel=2.6)
    b.box((-12.6, 0, 60.4), (8.6, 13.5 * big, 3.6), mat, rot=(0, 8, 0), bevel=1.6)
    b.box((-16.8, 0, 48), (3.6, 10, 9), mat, rot=(0, 5, 0), bevel=1.4)
    b.box((-17.4, 0, 52.4), (3.8, 10.6, 2.6), mat, rot=(0, 8, 0), bevel=0.9)
    b.limb((-11.4, -7.4 * big, 63.6), (-11.4, 7.4 * big, 63.6), 2.5, 2.5, m['roll'])
    for s in (-1, 1):
        b.ring((-11.4, s * 4.4 - 0.5, 63.6), (-11.4, s * 4.4 + 0.5, 63.6), 0.5, 2.5, 0.55, m['rubber'])
        b.ring((-11.4, s * 7.2 * big - 0.5, 63.6), (-11.4, s * 7.2 * big + 0.5, 63.6), 0.5, 1.5, 0.5, m['leather'])
    b.box((-8.6, 7.4 * big, 60.5), (3.4, 2.8, 6.4), m['black'], bevel=0.5)
    b.limb((-8.6, 7.4 * big, 63), (-9.6, 8.2 * big, 75), 0.42, 0.22, m['black'])
    for s in (-1, 1):
        b.box((-12, s * 8.6 * big, 48), (6, 3.6, 10), mat, bevel=1.4)
        b.box((-12.6, s * 4.4, 53), (9.4, 1.4, 17.5), m['rubber'], rot=(0, 5, 0), bevel=0.5)
        b.box((-17, s * 4.4, 53), (1.2, 2.2, 2), m['steel'], bevel=0.3)


def helmet(b, m, kind):
    at = (6.4, 1.4, 69.5)
    x, y, z = at
    main, dark, rub = m['main'], m['dark'], m['rubber']
    tilt = (0, 10, 0)
    b.ball(at, (7.4, 6.7, 7.4), rub)
    patch(b, at, (8.2, 7.5, 8.2), (-180, 180), (14, 90), main, rot=tilt, solid=0.8, n=28)
    patch(b, at, (8.2, 7.5, 8.2), (52, 308), (-34, 16), main, rot=tilt, solid=0.8, n=24)
    patch(b, at, (8.5, 7.6, 8.4), (-46, 46), (-52, -24), main, rot=tilt, solid=0.9)
    patch(b, at, (8.0, 7.3, 8.0), (-56, 56), (-24, 14), m['visor'], rot=tilt, solid=0.5)
    patch(b, at, (9.0, 8.3, 9.0), (-58, 58), (13, 20), dark, rot=tilt, solid=0.7)
    for s in (-1, 1):
        b.ball((x - 0.6, y + s * 7.4, z - 1), (3.1, 1.6, 3.3), rub)
        b.ball((x - 0.6, y + s * 8.3, z - 1), (1.9, 0.9, 2.1), main)
        patch(b, at, (8.9, 8.2, 8.9), (s * 90 - 60, s * 90 + 60), (30, 36), dark, rot=tilt, solid=0.35)
    for s in (-1, 1):
        b.box((x - 0.8, y + s * 6.7, z + 4.4), (7.5, 1.1, 1.5), rub, rot=(s * 40, 10, 0), bevel=0.35)
        for f in (-3, 0, 3):
            b.box((x - 0.8 + f, y + s * 7.1, z + 4.7), (0.9, 1.2, 1.7), m['steel'], rot=(s * 40, 10, 0), bevel=0.2)
        b.ball((x + 4.6, y + s * 6.1, z + 4.0), (0.7, 0.7, 0.7), m['steel'])
        b.limb((x + 5.2, y + s * 5.4, z - 5.0), (x + 7.6, y + s * 3.6, z - 5.8), 1.5, 1.3, rub)
    for k in range(3):
        b.box((x - 8.0, y, z + 1.4 - k * 2.0), (1.6, 5.6 - k * 0.5, 0.9), rub, rot=(0, 10, 0), bevel=0.25)
    if kind == 'player':
        patch(b, at, (9.0, 8.2, 9.1), (-14, 14), (22, 88), rub, rot=tilt, solid=0.4)
        patch(b, at, (9.0, 8.2, 9.1), (166, 194), (0, 88), rub, rot=tilt, solid=0.4)
        for s in (-1, 1):
            b.limb((x - 2, y + s * 7.6, z + 1), (x - 5.5, y + s * 8.6, z + 9), 0.55, 0.3, dark)
    if kind == 'grunt':
        patch(b, at, (9.2, 1.9, 9.6), (-180, 180), (20, 90), main, rot=tilt, solid=0.5)
        b.ball((x + 7.6, y, z - 4.4), (2.0, 2.6, 2.0), rub)


def oni(b, m):
    """鬼の頭。角、牙、怒った目"""
    at = (7, 0, 69)
    x, y, z = at
    main, dark = m['main'], m['dark']
    tilt = (0, 14, 0)
    b.ball(at, (7.8, 7.0, 7.8), m['rubber'])
    patch(b, at, (8.5, 7.8, 8.6), (-180, 180), (10, 90), main, rot=tilt, solid=0.8, n=28)
    patch(b, at, (8.5, 7.8, 8.6), (60, 300), (-34, 12), main, rot=tilt, solid=0.8, n=24)
    patch(b, at, (9.1, 1.8, 9.6), (-180, 180), (14, 90), dark, rot=tilt, solid=0.6)
    # 面: ほお、鼻、あご、牙
    for s in (-1, 1):
        patch(b, at, (9.0, 8.1, 8.8), (s * 34 - 26, s * 34 + 26), (-44, -6), main, rot=tilt, solid=1.0)
        patch(b, at, (9.2, 8.3, 9.0), (s * 24 - 13, s * 24 + 13), (-2, 7), m['visor'], rot=(s * 10, 14, 0), solid=0.4)
        patch(b, at, (9.9, 8.8, 9.7), (s * 26 - 20, s * 26 + 20), (8, 20), main, rot=(s * -12, 14, 0), solid=1.0)
        b.limb((x + 7.4, y + s * 2.6, z - 6.6), (x + 9.4, y + s * 3.2, z - 3.0), 0.9, 0.15, m['bone'])
        # 角。根元から外へ開き、先が前上へ反る
        path = [(x + 3.0, y + s * 4.6, z + 6.0), (x + 3.6, y + s * 8.0, z + 9.6), (x + 5.4, y + s * 9.4, z + 13.6), (x + 8.6, y + s * 8.8, z + 17.2)]
        for (p, q), (ra, rb) in zip(zip(path, path[1:]), ((2.3, 1.8), (1.8, 1.15), (1.15, 0.2))):
            b.limb(p, q, ra, rb, m['bone'])
        b.ring(path[0], path[1], 0.05, 2.4, 0.6, dark)
        b.ball((x - 0.8, y + s * 7.8, z - 1.4), (3.0, 1.5, 3.2), m['rubber'])
    b.ball((x + 9.4, y, z - 3.4), (1.5, 1.4, 1.3), main)
    b.box((x + 8.6, y, z - 6.8), (1.6, 5.4, 1.6), m['hole'], rot=(0, 14, 0), bevel=0.5)


def spikes(b, m, at, right):
    s = 1 if right else -1
    for f, u, out in ((0, 7.4, 0.35), (3.4, 5.4, 0.9), (-3.4, 5.4, 0.9)):
        base = (at[0] + f, at[1] + s * 3 * out * 1.4, at[2] + u)
        b.limb(base, (base[0] + f * 0.5, base[1] + s * 3.2 * (out + 0.3), base[2] + 4.6), 1.5, 0.12, m['bone'], segments=12)


def skirt(b, m):
    """腰のまわりの草摺(くさずり)"""
    for a in (-150, -110, -70, 70, 110, 150, 180):
        r = math.radians(a)
        for k in range(3):
            d = 10.6 + k * 0.9
            b.box((-0.5 + d * math.cos(r), d * math.sin(r), 36 - k * 3.4), (1.5, 7.4, 4.2), m['main'], rot=(0, -10, a), bevel=0.5)


def hood(b, m):
    """紫のフード"""
    at = (5.4, 1.4, 69.4)
    patch(b, at, (9.6, 9.0, 9.8), (38, 322), (-52, 90), m['cape'], rot=(0, 10, 0), solid=0.9, n=30)
    patch(b, at, (10.6, 9.4, 10.2), (-48, 48), (34, 88), m['cape'], rot=(0, 10, 0), solid=0.9)
    patch(b, at, (10.9, 9.7, 10.5), (-46, 46), (32, 38), m['dark'], rot=(0, 10, 0), solid=0.6)


def mantle(b, m):
    """背中から広がるマントと、首のまわりの布"""
    rows = []
    for i in range(9):
        t = i / 8
        row = []
        for k in range(17):
            a = math.radians(66 + (294 - 66) * k / 16)
            fold = math.sin(k * 1.9 + 0.6) * (0.5 + 1.5 * t)
            rad = 9.6 + 7.2 * math.sin(t * math.pi / 2) + fold
            # 肩に沿って広がり、背中では裾が後ろへ流れる
            back = max(0, -math.cos(a))
            row.append((1.0 + rad * math.cos(a) * (0.9 + 0.35 * t * back), rad * 1.12 * math.sin(a), 64.5 - 5.5 * t ** 0.6 - (6 + 20 * back) * t ** 1.4 + math.cos(k * 1.9) * 0.4))
        rows.append(row)
    b.sheet(rows, m['cape'], thick=0.6)
    for p, q in zip(rows[-1], rows[-1][1:]):
        b.limb(p, q, 0.75, 0.75, m['dark'], segments=10)
    for k in range(3):
        b.ring((2.4 + k * 0.4, 0.6, 60.5 + k * 1.9), (4 + k * 0.4, 0.8, 66 + k * 1.9), 0, 7.6 - k * 0.6, 1.5, m['cape'])


def neckerchief(b, m):
    """自機の首に巻いたスカーフ"""
    for k, (rad, tube) in enumerate(((8.0, 1.9), (7.4, 1.9), (6.7, 1.6))):
        b.ring((2.2 + k * 0.5, 0.6, 60.2 + k * 2.0), (3.6 + k * 0.5, 0.8 + (k % 2) * 0.6, 66 + k * 2.0), 0, rad, tube, m['cape'])
    b.ball((-5.2, -1.6, 62), (2.4, 3.0, 2.4), m['cape'])


def scarf_tails(b, m, t):
    """後ろへなびくスカーフの先。t は揺れの1周期の中の位置(0〜1)"""
    for s, length, rise in ((-1, 27, 0.5), (1, 22, -1.5)):
        grid = []
        for i in range(12):
            q = i / 11
            wave = math.sin(q * 7 - t * 2 * math.pi + (0.9 if s > 0 else 0)) * 3.0 * q
            swing = math.sin(q * 5 - t * 2 * math.pi + 1.4) * 2.2 * q
            w = 2.6 + 1.6 * math.sin(q * 2.4)
            mid = (-6 - length * q, -1.6 + s * (1.4 + 4.2 * q) + swing, 62 + rise * q * 4 - 7 * q * q + wave)
            grid.append([(mid[0], mid[1] + d * w, mid[2] + abs(d) * -0.5 + d * 0.8) for d in (-1, -0.5, 0, 0.5, 1)])
        b.sheet(grid, m['cape'], thick=0.5)


# 金棒の構え。(右手, 金棒の向き)。0 が構え、1 が振りかぶり、2〜3 が振り下ろし
CLUB = [
    ((15, 7, 50), (0.62, 0.42, 0.78)),
    ((4, 11, 64), (-0.62, 0.30, 0.86)),
    ((21, 5, 54), (0.92, 0.02, 0.38)),
    ((22, -1, 44), (0.86, -0.36, -0.30)),
]
CLUB_LENGTH = 46
SHOULDERS = ((0.5, 12.2, 56.5), (4.5, -11.6, 56.5))  # 銃を持つキャラの右と左の肩


def soldier(kind, pose=0):
    """上半身。銃は別に描く。pose は、鬼なら CLUB、ほかは STANCES の番号"""
    m = materials(kind)
    b = Body()
    torso(b, m, kind)
    right, left = (0.3, 12.8, 57.5), (4.3, -12.2, 57.5)
    if kind == 'rusher':
        hand, d = CLUB[pose]
        d = Vector(d).normalized()
        other = tuple(Vector(hand) - d * 6)
        arm(b, m, (0.5, 12.6, 56.5), hand, (-0.5, 1, -0.6), True)
        arm(b, m, (3.5, -12.2, 56.5), other, (0.2, -1, -0.7), False)
        club(b, m, tuple(Vector(hand) - d * 11), tuple(Vector(hand) + d * (CLUB_LENGTH - 11)))
        for at, side in ((right, True), (left, False)):
            pauldron(b, m, at, side, big=1.12)
            spikes(b, m, at, side)
        backpack(b, m, m['main'], big=0.9)
        skirt(b, m)
        oni(b, m)
        return b, m
    stance = STANCES[pose]
    pauldron(b, m, right, True)
    pauldron(b, m, left, False)
    first = len(b.parts)
    helmet(b, m, kind)
    if kind == 'marksman':
        hood(b, m)
    # 首を軸に、ほおを銃床へ寄せる。上半身を倒しても、顔は前を向いたままにする
    shift, roll = stance['head']
    neck = Matrix.Translation(V(4, 0.8, 62))
    move(b.parts[first:], Matrix.Translation(V(*shift)) @ neck @ Matrix.Rotation(math.radians(-stance['lean']), 4, 'Y') @ Matrix.Rotation(math.radians(roll), 4, 'X') @ neck.inverted())
    if kind == 'marksman':
        mantle(b, m)
    else:
        backpack(b, m, m['main'] if kind == 'grunt' else m['pack'], big=1.0 if kind == 'grunt' else 0.85)
    if kind == 'player':
        neckerchief(b, m)
    move(b.parts, lean(stance))
    for p, side in zip(SHOULDERS, ('right', 'left')):
        arm(b, m, leaned(stance, p), *stance[side], side == 'right')
    return b, m


# --- 脚 ---
HIP, THIGH, SHIN, ANKLE = 35, 17.5, 17, 5.2


def foot(phase, stride):
    """1周期の中での足首の位置(前, 上)と、つま先の下がる角度(ラジアン)。前半は地面を踏み、後半は持ち上げて前へ戻す"""
    stance, reach, lift = 0.42, 17 * stride, 11 * stride
    if phase < stance:
        t = phase / stance
        return reach * (1 - 2 * t), 0, math.radians(50) * stride * max(0, t - 0.6) * 2.5
    t = (phase - stance) / (1 - stance)
    smooth = t * t * (3 - 2 * t)
    return reach * (2 * smooth - 1), lift * math.sin(math.pi * t ** 0.8), math.radians(50 - 68 * smooth) * stride * (1 - max(0, t - 0.8) * 5)


def leg_joints(phase, stride):
    """左右の脚の [腰, 膝, 足首, つま先の角度]。stride が 0 なら構えて立つ"""
    out = []
    for side in (1, -1):
        if stride:
            f, up, tip = foot((phase + (0 if side > 0 else 0.5)) % 1, stride)
            s = side * 5.4
            up += max(0, math.sin(tip)) * 7
        else:
            f, up, tip, s = (-9, 0, 0, 9.5) if side > 0 else (9.5, 0, 0, -8)
        # 両足が浮く間に腰が上がり、片足で踏む間に沈む
        bob = -1.4 * stride * math.cos((phase - 0.21) * math.pi * 4) if stride else -1.5
        hip = Vector((-0.5, side * 5.2, HIP + bob))
        ankle = Vector((f, s, ANKLE + up))
        knee = Vector(elbow(tuple(hip), tuple(ankle), THIGH, SHIN, (1, side * 0.18, 0.1)))
        out.append((hip, knee, ankle, tip))
    return out


def legs(b, m, kind, phase=0.0, stride=0.0):
    main, rub = m['main'], m['rubber']
    joints = leg_joints(phase, stride)
    pants = m['pants']
    b.ball((-0.5, 0, joints[0][0].z + 0.5), (7.6, 9.4, 5.5), pants)
    b.box((5.6, 0, joints[0][0].z - 1.5), (3, 6.5, 6.5), main, rot=(0, -12, 0), bevel=1.2, taper=1.25)
    for (hip, knee, ankle, tip), side in zip(joints, (1, -1)):
        h, k, a = tuple(hip), tuple(knee), tuple(ankle)
        out = (0.25, side, 0.1)
        b.limb(h, k, 6.2, 4.8, pants)
        b.along(h, k, 0.52, (1, side * 0.35, 0.3), (12, 9, 2.8), main, bevel=1.3, lift=4.0, taper=0.84)
        b.along(h, k, 0.46, out, (7.5, 5.4, 2.6), m['rubber'], bevel=1.0, lift=5.2)
        b.ring(h, k, 0.86, 4.6, 0.9, rub)
        # 膝当て
        front = tuple((knee - (hip + ankle) / 2).normalized() + Vector((0.6, 0, 0)))
        b.ball(k, (4.5, 4.5, 4.5), rub)
        b.along(h, k, 1.0, front, (7.4, 7.2, 3), main, bevel=1.4, lift=3.2, taper=0.7)
        b.along(h, k, 1.0, front, (3.6, 4.4, 1), rub, bevel=0.4, lift=4.9)
        # すね当て
        b.limb(k, a, 4.6, 3.6, pants)
        b.along(k, a, 0.55, (1, side * 0.2, 0.25), (13, 7.8, 3.0), main, bevel=1.3, lift=2.8, taper=0.82)
        b.along(k, a, 0.6, (1, side * 0.2, 0.25), (6, 2.6, 0.8), m['dark'], bevel=0.3, lift=4.2)
        b.along(k, a, 0.55, (-1, 0, 0), (10, 6.8, 2.4), main, bevel=1.0, lift=3.0, taper=0.85)
        # 靴。つま先を少し外へ開く
        yaw = side * (8 if stride else 16)
        base = Matrix.Translation(V(*a)) @ Matrix.Rotation(math.radians(-yaw), 4, 'Z') @ Matrix.Rotation(tip, 4, 'Y')
        for at, size, mat, bevel in (((3.2, 0, -1.6), (13, 7, 5), m['boots'], 2.2), ((2.0, 0, 0.6), (7, 6.6, 4.4), m['boots'], 1.8), ((6.4, 0, -1.2), (6.6, 7.4, 4.6), main, 1.9), ((3.1, 0, -4.1), (12.6, 7.0, 1.4), rub, 0.6)):
            o = b.box((0, 0, 0), size, mat, bevel=bevel)
            o.matrix_local = base @ Matrix.Translation(V(*at))


def turn(b, phi):
    b.root.rotation_euler = (0, 0, -phi)


def yaw_for(theta):
    """画面の上で theta の向きに見える、地面の上での向き"""
    return math.atan2(math.sin(theta) / math.sin(PITCH), math.cos(theta))


# --- 描き出し ---
DIRS = {'body': 32, 'gun': 32, 'scarf': 16, 'legs': 16, 'shadow': 16}
WALK, RUN = 8, 10  # 歩きと走りの1周期のコマ数。脚のコマは、構え・歩き・走りの順
SCARF_FRAMES = 4
GUNS = {'ar_rhino': ('ar', 50), 'smg_hornet': ('smg', 40), 'sg_bulldog': ('sg', 48), 'dmr_heron': ('dmr', 60)}
LEG_FRAMES = [(0.0, 0.0)] + [(i / WALK, 0.55) for i in range(WALK)] + [(i / RUN, 1.0) for i in range(RUN)]


def snap(out, name, body, count, size, center, px=PX):
    """count 方向ぶん描く。center は体から見た高さだけ (0, 0, 上) で渡す"""
    frame(size, center, px)
    for i in range(count):
        path = out / f'{name}_{i:02d}.png'
        turn(body, yaw_for(i * 2 * math.pi / count))
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)


def hold(parts):
    """この部品に隠れる所を透明に抜く"""
    for o in parts:
        o.is_holdout = True


def start(samples):
    reset()
    scene.cycles.samples = samples
    scene.render.threads = 1


def draw_body(out, kind, poses=None):
    for pose in poses or range(len(CLUB) if kind == 'rusher' else 1):
        start(40)
        b, m = soldier(kind, pose)
        k = KINDS[kind]
        if k['gun'] and kind != 'player':
            rifle(b, m, STANCES[pose], k['muzzle'], k['gun'])
        size = {'player': 96, 'grunt': 116, 'rusher': 150, 'marksman': 156}[kind]
        snap(out, f'body{pose}', b, 16 if kind == 'rusher' else DIRS['body'], size, (0, 0, 52))


def draw_gun(out, kind, pose=0):
    for name, (style, muzzle) in GUNS.items():
        start(40)
        b, m = soldier(kind, pose)
        hold(b.parts)
        rifle(b, m, STANCES[pose], muzzle, style)
        snap(out, f'gun_{name}{pose or ""}', b, DIRS['gun'], 2 * muzzle + 32, (0, 0, 52))


def draw_scarf(out, kind, pose=0):
    for i in range(SCARF_FRAMES):
        start(40)
        b, m = soldier(kind, pose)
        first = len(b.parts)
        hold(b.parts)
        scarf_tails(b, m, i / SCARF_FRAMES)
        move(b.parts[first:], lean(STANCES[pose]))
        snap(out, f'scarf{pose or ""}{i}', b, DIRS['scarf'], 100, (0, 0, 58))


def draw_legs(out, kind, part):
    """part は (何番目, 何分割)。コマを分けて描く"""
    for i, (phase, stride) in enumerate(LEG_FRAMES):
        if i % part[1] != part[0]:
            continue
        start(28)
        b, m = Body(), materials(kind)
        legs(b, m, kind, phase, stride)
        snap(out, f'legs{i:02d}', b, DIRS['legs'], 84, (0, 0, 20), px=2.5)


def cast(b, reach):
    """模型は写さず、床に落ちる影だけを描く。reach は、影が届きうる画像の範囲(左, 右, 下, 上の割合)"""
    plain = bpy.data.materials.new('plain')
    scene.cycles.max_bounces = 0
    scene.render.use_border = True
    r = scene.render
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = reach
    for o in b.parts:
        o.visible_camera = False
        o.data.materials.clear()
        o.data.materials.append(plain)
    bpy.ops.mesh.primitive_plane_add(size=900)
    bpy.context.object.is_shadow_catcher = True


def draw_shadow(out, kind, pose=0):
    """上半身と銃の影。脚は別の向きを向いて動くので、draw_steps で別に描く"""
    start(48)
    b, m = soldier(kind, pose)
    k = KINDS[kind]
    if k['gun']:
        rifle(b, m, STANCES[pose], k['muzzle'], k['gun'])
    cast(b, (0, 1, 0, 1))
    snap(out, f'shadow{pose or ""}', b, DIRS['shadow'], 220, (24, -20, 0), px=1)


def draw_aim(out, kind, pose):
    """銃を持ち上げてのぞく構え(STANCES の 1 以降)。元の絵とは別の画像にまとめるので、フォルダを分ける"""
    out = out.parent / f'{kind}_aim'
    out.mkdir(exist_ok=True)
    draw_body(out, kind, [pose])
    draw_shadow(out, kind, pose)
    if kind == 'player':
        draw_gun(out, kind, pose)
        draw_scarf(out, kind, pose)


def draw_steps(out, kind, part):
    """脚の影。形はどのキャラも同じなので、1組だけ描いて使い回す。コマは draw_legs と同じ"""
    out = out.parent / 'steps'
    out.mkdir(exist_ok=True)
    for i, (phase, stride) in enumerate(LEG_FRAMES):
        if i % part[1] != part[0]:
            continue
        start(32)
        b, m = Body(), materials(kind)
        legs(b, m, kind, phase, stride)
        cast(b, (0.16, 0.66, 0.34, 0.82))
        snap(out, f'steps{i:02d}', b, DIRS['legs'], 220, (24, -20, 0), px=1)


def draw_icons(out, kind):
    """武器選択の画面に出す、横から見た銃(右端が銃口)"""
    for name, (style, muzzle) in GUNS.items():
        start(64)
        b, m = Body(), materials(kind)
        rifle(b, m, (0, 0), muzzle, style)
        cam = scene.camera
        cam.data.ortho_scale = 84
        cam.location = (muzzle / 2 - 6, -600, 0)
        cam.rotation_euler = (math.pi / 2, 0, 0)
        scene.render.resolution_x, scene.render.resolution_y = 1008, 420
        scene.render.filepath = str(out / f'icon_{name}.png')
        bpy.ops.render.render(write_still=True)


def draw_milcrate(out, kind):
    """軍用箱。src/assets/skins/milcrate.png(6画素が 1px)"""
    start(96)
    b, m = Body(), materials('grunt')
    green = material('green', rgb(0x55643A), rough=0.6, wear=0.9, bump=0.2, dirt=0.8)
    olive = material('olive', rgb(0x3C4829), rough=0.65, wear=0.8, dirt=0.8)
    mark = material('mark', rgb(0xE0B63C), rough=0.6, dirt=0.3)
    b.box((0, 0, 9.5), (48, 28, 17), green, bevel=1.2)
    b.box((0, 0, 20.5), (50, 30, 6), green, bevel=1.4)
    b.box((0, 0, 17.6), (49, 29, 1), m['hole'], bevel=0.1)
    for f in (-15, 15):
        b.box((f, 0, 20.6), (4.5, 30.8, 6.8), olive, bevel=0.8)
        b.box((f, 0, 9.5), (4.5, 29, 17.4), olive, bevel=0.6)
        for side in (-1, 1):
            b.box((f, side * 15.2, 17), (3.6, 1.6, 6), m['steel'], bevel=0.5)
    for f in (-1, 1):
        for side in (-1, 1):
            b.box((f * 23.4, side * 13.4, 20.6), (4.4, 4.4, 6.9), m['iron'], bevel=0.7)
            b.box((f * 22.6, side * 12.6, 3), (4.2, 4.2, 5.4), m['iron'], bevel=0.7)
        b.limb((f * 25.6, -5, 11), (f * 25.6, 5, 11), 1.1, 1.1, m['rubber'])
        for side in (-1, 1):
            b.box((f * 24.8, side * 5.4, 11), (2.4, 2, 3), m['iron'], bevel=0.4)
    # ふたの星と、手前の帯
    import bmesh

    bm = bmesh.new()
    pts = [(math.sin(k * math.pi / 5) * (7.6 if k % 2 == 0 else 3.1), math.cos(k * math.pi / 5) * (7.6 if k % 2 == 0 else 3.1)) for k in range(10)]
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in reversed(pts)])
    me = bpy.data.meshes.new('star')
    bm.to_mesh(me)
    bm.free()
    b.add(me, mark, Matrix.Translation((0, 0, 23.56)), smooth=False)
    for side in (-1, 1):
        b.box((0, side * 14.02, 9.5), (17, 0.2, 3), mark, bevel=0)
    bpy.ops.mesh.primitive_plane_add(size=900)
    bpy.context.object.is_shadow_catcher = True
    frame(104, (8, -6, 8), 6)
    b.root.rotation_euler = (0, 0, math.radians(-13))
    scene.render.filepath = str(out / 'milcrate.png')
    bpy.ops.render.render(write_still=True)


def pose_data(kind):
    """弾の当たり判定と銃口の計算に使う、体の各点の (前, 右, 上)"""
    near = lambda p: [round(float(v), 1) for v in p]
    bend = lambda s, hand: [near(s), near(elbow(s, hand[0], 13.5, 13, hand[1])), near(hand[0])]
    if kind == 'rusher':
        right, left = (0.5, 12.6, 56.5), (3.5, -12.2, 56.5)
        hand, d = CLUB[0]
        other = tuple(Vector(hand) - Vector(d).normalized() * 6)
        tip = near(Vector(hand) + Vector(d).normalized() * (CLUB_LENGTH - 11))
        arms = [bend(right, (hand, (-0.5, 1, -0.6))), bend(left, (other, (0.2, -1, -0.7)))]
        return {'muzzles': [[KINDS[kind]['muzzle'], *STANCES[0]['gun'][1:]]], 'arms': [arms], 'tip': tip}
    return {
        # 構えごとの、銃口、腕、頭と胸の移動
        'muzzles': [near((KINDS[kind]['muzzle'] + s['gun'][0], *s['gun'][1:])) for s in STANCES],
        'arms': [[bend(leaned(s, p), s[side]) for p, side in zip(SHOULDERS, ('right', 'left'))] for s in STANCES],
        'heads': [near(Vector(leaned(s, (6.4, 1.4, 69.5))) - Vector((6.4, 1.4, 69.5)) + Vector(s['head'][0])) for s in STANCES],
        'chests': [near(Vector(leaned(s, (0, 0, 51))) - Vector((0, 0, 51))) for s in STANCES],
    }


def shared_data():
    near = lambda p: [round(float(v), 1) for v in p]
    frames = []
    for phase, stride in LEG_FRAMES:
        frames.append([[near(h), near(k), near(a), round(t, 2)] for h, k, a, t in leg_joints(phase, stride)])
    return {'pitch': round(math.degrees(PITCH), 2), 'walk': WALK, 'run': RUN, 'legs': frames, 'kinds': {k: pose_data(k) for k in KINDS}, 'guns': {n: v[1] for n, v in GUNS.items()}}


def draw_test(out, kind, pose=0):
    """出来を見るための、銃と脚もそろえた試し描き"""
    start(12)
    b, m = soldier(kind, pose)
    k = KINDS[kind]
    if k['gun']:
        rifle(b, m, STANCES[pose], k['muzzle'], k['gun'])
    legs(b, m, kind)
    if kind == 'player':
        first = len(b.parts)
        scarf_tails(b, m, 0)
        move(b.parts[first:], lean(STANCES[pose]))
    snap(out, f'test{pose}', b, 8, 130, (0, 0, 44), px=3)


if __name__ == '__main__':
    root, kind, *parts = sys.argv[1:]
    out = Path(root) / kind
    out.mkdir(parents=True, exist_ok=True)
    (Path(root) / 'pose.json').write_text(json.dumps(shared_data()))
    for part in parts:
        name, _, split = part.partition(':')
        if name in ('legs', 'steps'):
            {'legs': draw_legs, 'steps': draw_steps}[name](out, kind, tuple(int(v) for v in split.split('/')) if split else (0, 1))
        elif name in ('aim', 'test'):
            {'aim': draw_aim, 'test': draw_test}[name](out, kind, int(split or 0))
        else:
            {'body': draw_body, 'gun': draw_gun, 'scarf': draw_scarf, 'shadow': draw_shadow, 'icons': draw_icons, 'milcrate': draw_milcrate}[name](out, kind)

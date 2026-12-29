"""マップの床・壁・影・草むら・木箱の画像を、見本の絵から切り出して組み立てる。

使い方: python3 tools/genmaptiles.py   (numpy、Pillow、opencv-python-headless が必要)
出力: src/assets/map/{tiles.webp,plants.webp,sheet.json}、src/assets/skins/crate.png
見本の絵の出典は src/assets/map/CREDITS.md。下の数字は、見本の絵の中の位置(画素)。
主に使うのは、斜め上から見た map_ref2.jpg。壁の配管と鉄のふたの上面だけ、真上から見た map_ref.jpg を使う。
"""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/map'
SKINS = ROOT / 'src/assets/skins'
OLD, REF = (np.asarray(Image.open(ROOT / f'tools/{n}').convert('RGB')).astype(np.float32) for n in ('map_ref.jpg', 'map_ref2.jpg'))
T = 192  # タイルの一辺。3画素が、ゲーム内の 1px
COLS = 11
# 壁の見え方。上面の奥行き、手前の面の高さ。合計がタイルより長い分(SKIRT)は、手前の床の上に重なる
TOP, FACE = 138, 114
SKIRT = TOP + FACE - T
# 影が伸びる長さ(右、下)。tools/genchars.py の SUN と向きをそろえる
SHADOW = (120, 82)
rng = np.random.default_rng(5)


def warp(src, quad, w, h):
    """四隅(左上、右上、右下、左下)で囲んだ範囲を、w×h の長方形に直す"""
    m = cv2.getPerspectiveTransform(np.float32(quad), np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
    big = max(abs(quad[1][0] - quad[0][0]) / w, 1)
    k = int(np.ceil(big))
    m = cv2.getPerspectiveTransform(np.float32(quad), np.float32([[0, 0], [w * k, 0], [w * k, h * k], [0, h * k]]))
    return cv2.resize(cv2.warpPerspective(src, m, (w * k, h * k), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), (w, h), interpolation=cv2.INTER_AREA)


def level(img, mean, keep=0.0):
    """明るさの平均をそろえる(keep は元の明るさを残す割合)"""
    now = img.mean()
    return img * ((mean * (1 - keep) + now * keep) / now)


def cool(img, amount=0.8):
    """発砲炎に照らされた赤みを抜いて、日陰の鉄やコンクリートの色へ寄せる"""
    grey = img.mean(axis=2, keepdims=True)
    return img * (1 - amount) + grey * np.array([1.0, 0.995, 0.96], np.float32) * amount


def quilt(boxes, size, block, overlap):
    """見本の小さな範囲をつぎはぎして、継ぎ目の目立たない size×size の模様を作る。上下左右もつながる"""
    step = block - overlap
    n = -(-size // step)
    full = n * step
    out = np.zeros((full, full, 3), np.float32)
    done = np.zeros((full, full), bool)
    ramp = np.minimum(np.arange(block) + 1, np.arange(block)[::-1] + 1) / overlap
    mask = np.minimum(1, np.minimum.outer(ramp, ramp))[..., None]
    for j in range(n):
        for i in range(n):
            ys = np.arange(j * step, j * step + block) % full
            xs = np.arange(i * step, i * step + block) % full
            old, seen = out[np.ix_(ys, xs)], done[np.ix_(ys, xs)]
            best, cost = None, np.inf
            for _ in range(60):
                x0, y0, x1, y1 = boxes[rng.integers(len(boxes))]
                x, y = rng.integers(x0, x1 - block + 1), rng.integers(y0, y1 - block + 1)
                p = REF[y : y + block, x : x + block]
                if rng.random() < 0.5:
                    p = p[:, ::-1]
                c = ((p - old) ** 2)[seen].mean() if seen.any() else 0
                if c < cost:
                    best, cost = p, c
            a = np.where(seen[..., None], mask, 1)
            out[np.ix_(ys, xs)] = old * (1 - a) + best * a
            done[np.ix_(ys, xs)] = True
    return cv2.resize(out, (size, size), interpolation=cv2.INTER_AREA)


# --- 床。石畳の遠近を直し、1枚ずつ切り出して、2×2枚で1タイルにする ---
GRID = np.array([[107.5695138, -23.5287634, 112.9697514], [1.7837886, 91.8658716, 86.5102540], [0.00290317, -0.02173075, 1.0]])
SLAB = T // 2
FLAT = cv2.warpPerspective(REF, GRID @ np.array([[1 / SLAB, 0, -1], [0, 1 / SLAB, -1], [0, 0, 1]]), (17 * SLAB, 9 * SLAB), flags=cv2.INTER_AREA | cv2.WARP_INVERSE_MAP)
# 使う石畳。小石・薬莢(落ちている物資と紛らわしい)・影・炎の照り返しが写っている所は使わない
SLABS = [(0, 0), (0, 1), (0, 2), (0, 3)]  # 補正した絵の中での (列, 行)
# 補正がずれる右側と手前は、目地の交わる所を四隅(左上、右上、右下、左下)で指す
SLABS += [
    [(1529, 391), (1645, 389), (1652, 500), (1535, 500)],
    [(1625, 91), (1731, 91), (1741, 188), (1631, 188)], [(1631, 188), (1741, 187), (1749, 283), (1638, 284)],
    [(1638, 284), (1749, 284), (1760, 391), (1645, 390)], [(470, 612), (590, 612), (580, 731), (457, 731)],
    [(450, 731), (574, 731), (565, 858), (439, 858)], [(574, 731), (697, 731), (692, 858), (565, 858)],
    [(697, 731), (812, 731), (808, 858), (692, 858)],
    [(62, 858), (190, 858), (182, 964), (47, 964)],
]
FLOOR = 70  # 床の明るさの平均。敵と弾が見えるように、手本より少し暗くする


def cut_slab(spot):
    if isinstance(spot, list):
        return warp(REF, spot, SLAB, SLAB).astype(np.float32)
    x, y = (spot[0] + 1) * SLAB, (spot[1] + 1) * SLAB
    return FLAT[y : y + SLAB, x : x + SLAB].astype(np.float32)


def blob(size, radius, rough=0.16):
    """ふちの不規則な、まだらの形(0〜1)"""
    yy, xx = np.mgrid[0:size, 0:size] - size / 2
    a = np.arctan2(yy, xx)
    wave = sum(np.sin(a * k + rng.random() * 6.28) * rough / k ** 0.6 for k in (2, 3, 5, 7, 11, 17))
    return np.clip((radius * (1 + wave) - np.hypot(xx * (0.8 + rng.random() * 0.4), yy)) / 7, 0, 1)


def stained(img):
    """乾ききらない水の染み。暗く沈んで、少し青い"""
    fog = sum(cv2.GaussianBlur(rng.random((T, T)).astype(np.float32), (0, 0), k) * k for k in (5, 12, 26))
    fog = (fog - fog.mean()) / fog.std()
    yy, xx = np.mgrid[0:T, 0:T] / (T - 1) * 2 - 1
    fog += 1.1 - 3.2 * np.maximum(np.abs(xx), np.abs(yy)) ** 4  # タイルのふちで途切れないように
    mask = cv2.GaussianBlur(np.clip(fog * 2.2, 0, 1), (0, 0), 1.0)[..., None]
    return img * (1 - mask * (1 - np.array([0.72, 0.75, 0.80], np.float32)))


# 石の目地に生えた草。手本の中での範囲
WEEDS = [(418, 462, 474, 508)]


def weedy(img):
    """目地に草を生やし、まわりに土をためる"""
    x0, y0, x1, y1 = WEEDS[rng.integers(len(WEEDS))]
    f = REF[y0:y1, x0:x1][:, :: 1 if rng.random() < 0.5 else -1]
    leaf = ((f[..., 1] > f[..., 2] * 1.16) & (f[..., 1] > f[..., 0] * 1.02) & (f[..., 1] > 42)).astype(np.float32)
    leaf = cv2.GaussianBlur(cv2.morphologyEx(leaf, cv2.MORPH_CLOSE, ellipse(3)), (0, 0), 0.8)[..., None]
    h, w = leaf.shape[:2]
    y, x = (T - h) // 2 + rng.integers(-34, 35), SLAB - w // 2 + rng.integers(-6, 7)
    soil = np.roll(blob(T, 30, 0.3), (y + h // 2 - SLAB, x + w // 2 - SLAB), (0, 1))
    soil = (cv2.GaussianBlur(soil, (0, 0), 4) * (0.55 + 0.45 * rng.random((T, T))))[..., None] * 0.55
    out = img * (1 - soil) + np.array([44, 36, 27], np.float32) * soil
    dark = cv2.GaussianBlur(np.pad(leaf[..., 0], 8), (0, 0), 3)[..., None] * 0.6
    out[y - 5 : y - 5 + h + 16, x - 4 : x - 4 + w + 16] *= 1 - dark
    out[y : y + h, x : x + w] = out[y : y + h, x : x + w] * (1 - leaf) + f * 0.9 * leaf
    return out


def floors(count):
    """石を4枚ずつ組んだ床。はじめは排水口、続いて染みと草が2枚ずつ、残りは石だけ"""
    slabs = [cut_slab(v) for v in SLABS]
    # 左上から光が当たって見えるまま枚数を増やすため、縦と横を入れ替える
    slabs += [v.transpose(1, 0, 2) for v in slabs]
    mean = np.mean([v.mean() for v in slabs])
    # 石どうしの明るさの差は残し、全体だけをそろえる。くすんだ黄みは抜いて、手本の青みのある灰色にする
    slabs = [v * np.array([0.95, 0.995, 1.07], np.float32) for v in slabs]
    slabs = [np.clip(level(v, FLOOR * (v.mean() / mean) ** 1.25), 0, 255) for v in slabs]
    order = []
    for n in range(count):
        if len(order) < 4:
            order += list(rng.permutation(len(slabs)))
        four = [slabs[order.pop()].copy() for _ in range(4)]
        if n == 0:
            four[3] = grate(four[3])
        img = np.vstack([np.hstack(four[:2]), np.hstack(four[2:])])
        yield stained(img) if 1 <= n <= 2 else weedy(img) if 3 <= n <= 4 else img


def grate(slab):
    """排水口"""
    lid = np.clip(level(warp(REF, [(980, 1320), (1115, 1320), (1113, 1385), (980, 1385)], 78, 40), 40), 0, 255)
    out = slab.copy()
    out[26:70, 7:89] *= 0.55
    out[28:68, 9:87] = lid
    return out


# --- 壁。上面と、手前に見える高い面 ---
# 補強の金具の左右のふち: (上面の奥, 上面の手前, 面の下) での x
CLAMPS = [((360, 409), (340, 389), (388, 440)), ((623, 674), (609, 659), (642, 693)), ((888, 938), (878, 929), (900, 948)), ((1152, 1201), (1149, 1198), (1157, 1203))]
CLAMPS += [((1416, 1464), (1418, 1466), (1415, 1462)), ((1679, 1731), (1687, 1738), (1670, 1720)), ((1936, 1994), (1956, 2008), (1930, 1977)), ((2206, 2254), (2226, 2278), (2185, 2235)), ((2469, 2518), (2499, 2548), (2441, 2492))]
Y0, Y1, Y2 = 984, 1141, 1314  # 上面の奥、上面と面の境、面の下
EDGE = 17  # 金具の半分の幅
SPAN = T - EDGE * 2 + 8


def between(i, row):
    a, b = CLAMPS[i][row][1], CLAMPS[i + 1][row][0]
    return a, b


def lid_strip(i):
    (a, b), (c, d) = between(i, 0), between(i, 1)
    return level(warp(REF, [(a, Y0), (b, Y0), (d, Y1), (c, Y1)], SPAN, TOP), 112, keep=0.5)


def front_strip(i):
    (a, b), (c, d) = between(i, 1), between(i, 2)
    return level(warp(REF, [(a, Y1 + 2), (b, Y1 + 2), (d, Y2), (c, Y2)], SPAN, FACE), 54, keep=0.4)


# 火花と煙が写っている所は使わない
LIDS = [lid_strip(i) for i in (0, 1, 2, 3, 4, 6, 7)]
LIDS += [level(cv2.resize(OLD[y0:y1, x0:x1], (SPAN, TOP), interpolation=cv2.INTER_CUBIC), 96, keep=0.5) for x0, x1, y0, y1 in ((2006, 2153, 247, 364), (2183, 2382, 249, 362), (2413, 2567, 247, 364))]
FRONTS = [front_strip(i) for i in (0, 1, 2, 3, 4, 7)]
# むき出しのコンクリート。くり返しの模様が出ないよう、つぎはぎせずに1枚のまま使う
PLAIN = [(945, 988, 1147, 1136), (2012, 990, 2196, 1134)]
solids = [level(cv2.resize(REF[y0:y1, x0:x1], (T, T), interpolation=cv2.INTER_CUBIC), 106, keep=0.3) for x0, y0, x1, y1 in PLAIN]
solids += [np.rot90(v, 2) for v in solids] + [solids[0][:, ::-1], solids[1][::-1], np.rot90(solids[0]), solids[0][::-1]]
solids = [v.copy() for v in solids]

# 金具は、いちばん正面から見えている所(5番目)を使う
CX0, CX1 = 1405, 1477
clamp = cv2.resize(REF[Y0 - 4 : Y2 + 4, CX0:CX1], (round((CX1 - CX0) * 0.72), TOP + FACE), interpolation=cv2.INTER_AREA)
CW = clamp.shape[1] // 2
clamp = clamp[:, : CW * 2]


def clamp_shape():
    big = np.zeros(((TOP + FACE) * 4, CW * 8), np.uint8)
    pts = [(1417, 975), (1463, 975), (1466, 1120), (1466, 1179), (1462, 1181), (1463, 1325), (1415, 1325), (1417, 1181), (1419, 1179), (1419, 1120)]
    ky = (TOP + FACE) * 4 / (Y2 - Y0 + 8)
    cv2.fillPoly(big, [np.array([[(x - CX0) * CW * 8 / (CX1 - CX0), (y - Y0 + 4) * ky] for x, y in pts]).astype(np.int32)], 255, cv2.LINE_AA)
    return cv2.resize(big, (CW * 2, TOP + FACE), interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255


clamp_mask = clamp_shape()
clamp[:TOP] = cool(clamp[:TOP], 0.6)
# 縦の壁の金具。上面の部分だけを横倒しにして、壁の幅まで伸ばす
bar = np.rot90(cv2.resize(clamp[:TOP], (CW * 2, T), interpolation=cv2.INTER_AREA)).copy()
bar_mask = np.rot90(cv2.resize(clamp_mask[:TOP, :, 0], (CW * 2, T), interpolation=cv2.INTER_AREA)).copy()[..., None]


def shade_of(mask, spread=5, k=0.5):
    """金具が壁に落とす影"""
    m = np.pad(mask[..., 0], ((12, 12), (12, 12)))
    return cv2.GaussianBlur(np.roll(m, (4, 6), (0, 1)), (0, 0), spread)[..., None] * k


def paste(img, part, mask, y, x):
    """はみ出す分は切り落として重ねる"""
    h, w = part.shape[:2]
    shade = shade_of(mask)
    for layer, a, oy, ox in ((None, shade, y - 12, x - 12), (part, mask, y, x)):
        H, W = a.shape[:2]
        y0, y1, x0, x1 = max(0, oy), min(img.shape[0], oy + H), max(0, ox), min(img.shape[1], ox + W)
        if y0 >= y1 or x0 >= x1:
            continue
        cut_a = a[y0 - oy : y1 - oy, x0 - ox : x1 - ox]
        base = img[y0:y1, x0:x1] * (1 - cut_a)
        img[y0:y1, x0:x1] = base if layer is None else base + layer[y0 - oy : y1 - oy, x0 - ox : x1 - ox] * cut_a


def wall(mask, lid=None, front=0):
    """1マス分の壁(手前の面のはみ出しも含む)。mask は、つながっている向き(NESW)と、角の先まで壁の所(1:右上 2:右下 3:左下 4:左上)"""
    n, e, s, w = (d in mask for d in 'NESW')
    seed = sum(ord(c) * (i + 3) for i, c in enumerate(mask))
    img = np.zeros((T + SKIRT, T, 3), np.float32)
    top = T if s else TOP
    img[:top] = solids[(seed + front) % len(solids)][:top]
    inside = slice(EDGE - 4, EDGE - 4 + SPAN)
    if lid is not None:
        if mask == 'EW':
            img[:TOP, inside] = lid
        else:
            img[inside, :] = np.rot90(cv2.resize(lid, (SPAN, T), interpolation=cv2.INTER_CUBIC))
    # 上面のふち。左と奥は光が当たり、右は陰になる
    def rim(rows, cols, k):
        img[rows, cols] = np.clip(img[rows, cols] * k, 0, 255)

    if not n:
        rim(slice(0, 5), slice(None), 1.22)
        rim(slice(0, 1), slice(None), 0.45)
    for side, diag, near in ((w, '3', True), (e, '2', False)):
        # 隣も壁でも、手前側だけは隣の上面が途切れて、ふちが見える
        y0 = 0 if not side else TOP
        if (side and (not s or diag in mask)) or y0 >= top:
            continue
        rows = slice(y0, top)
        if near:
            rim(rows, slice(0, 6), 1.2)
            rim(rows, slice(0, 1), 0.45)
        else:
            rim(rows, slice(T - 7, T), 0.66)
            rim(rows, slice(T - 1, T), 0.35)
    if not s:
        face = FRONTS[(seed + front) % len(FRONTS)]
        img[TOP:] = cv2.resize(face, (T, FACE), interpolation=cv2.INTER_CUBIC)
        img[TOP - 4 : TOP] *= 1.18
        img[TOP : TOP + 2] *= 0.5
        if not e:
            img[TOP:, T - 8 :] *= np.linspace(0.95, 0.55, 8)[None, :, None]
        if not w:
            img[TOP:, :4] *= 1.25
    # 補強の金具。となりのマスとの境目にかぶせて、継ぎ目を隠す
    for side, up, down, x in ((e, '1', '2', T - CW), (w, '4', '3', -CW)):
        if side and not (n and up in mask) and not (s and down in mask) and not s and not n:
            paste(img, clamp, clamp_mask, 0, x)
    for side, right, left, y in ((s, '2', '3', T - CW), (n, '1', '4', -CW)):
        if side and right not in mask and left not in mask and not e and not w:
            cut = np.zeros_like(img[:T])
            cut[:] = img[:T]
            paste(cut, bar, bar_mask, y, 0)
            img[:T] = cut
    return img


def used_masks():
    """つながり方のうち、まっすぐ・角・端のすべてと、今のマップに出てくるもの"""
    raw = json.loads((ROOT / 'src/data/map01.json').read_text())
    rows, legend = raw['rows'], raw['legend']
    at = lambda x, y: 0 <= y < len(rows) and 0 <= x < len(rows[0]) and legend[rows[y][x]] == 'wall'
    masks = {''.join(d for i, d in enumerate('NESW') if bits >> i & 1) for bits in range(16)}
    for y in range(len(rows)):
        for x in range(len(rows[0])):
            if at(x, y):
                n, e, s, w = at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)
                corners = (n and e and at(x + 1, y - 1), s and e and at(x + 1, y + 1), s and w and at(x - 1, y + 1), n and w and at(x - 1, y - 1))
                masks.add(''.join(d for d, on in zip('NESW1234', (n, e, s, w, *corners)) if on))
    return sorted(masks, key=lambda m: (len(m), m))


def walls():
    for mask in used_masks():
        if mask in ('EW', 'NS'):
            for i, lid in enumerate(LIDS):
                yield mask, wall(mask, lid, front=i)
        else:
            yield mask, wall(mask)
            # 端と角、縦に続く太い壁はよく並ぶので、模様を2通り用意する
            if len(mask) <= 2 or ('N' in mask and 'S' in mask):
                yield mask, wall(mask, front=3)


# --- 壁が右下の床に落とす影。左・上・左上のどこが壁かで形が変わる ---
def shadows():
    for bits in range(1, 8):
        grid = np.zeros((T * 2, T * 2), np.float32)
        if bits & 1:
            grid[T:, :T] = 1
        if bits & 2:
            grid[:T, T:] = 1
        if bits & 4:
            grid[:T, :T] = 1
        # 地面に接している所は、見た目の面の下のふちまで
        grid = np.maximum(grid, cv2.warpAffine(grid, np.float32([[1, 0, 0], [0, 1, SKIRT]]), (T * 2, T * 2)))
        reach = np.zeros_like(grid)
        for i in range(0, 61):
            t = i / 60
            reach = np.maximum(reach, cv2.warpAffine(grid, np.float32([[1, 0, SHADOW[0] * t], [0, 1, SHADOW[1] * t]]), (T * 2, T * 2)))
        soft = cv2.GaussianBlur(reach, (0, 0), 3.5, borderType=cv2.BORDER_REPLICATE)
        near = cv2.GaussianBlur(grid, (0, 0), 12, borderType=cv2.BORDER_REPLICATE)
        alpha = 1 - (1 - soft * 0.6) * (1 - near * 0.4)
        tile = np.zeros((T, T, 4), np.float32)
        tile[..., :3] = (6, 10, 22)
        tile[..., 3] = alpha[T:, T:] * 255
        yield str(bits), tile


# --- 草むら。株ごとに切り抜き、ゲーム側で少しずつずらして置く ---
SHRUBS = [(268, 2, 640, 300), (716, 456, 948, 714), (950, 456, 1180, 710), (734, 244, 956, 470), (966, 236, 1188, 466), (1186, 244, 1420, 482), (768, 54, 964, 262)]
FERNS = [(568, 426, 734, 620), (1334, 156, 1508, 334)]
PLANT_SCALE = 0.75


def ellipse(size):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def plant(box, darkest, gap, whole=True):
    """緑の葉が集まっている所を1株として切り抜く。葉の間のすき間は、gap 画素までは株の内側の影とみなす。
    whole は、いちばん大きなかたまりだけを残し、中の穴をふさぐ"""
    x0, y0, x1, y1 = box
    f = REF[y0:y1, x0:x1]
    h, w = f.shape[:2]
    leaf = ((f[..., 1] > f[..., 0] * 1.04) & (f[..., 1] > f[..., 2] * 1.2) & (f[..., 1] > darkest)).astype(np.uint8)
    yy, xx = np.mgrid[0:h, 0:w]
    leaf[np.hypot((xx - w / 2) / (w / 2), (yy - h / 2) / (h / 2)) > 0.99] = 0
    leaf = cv2.morphologyEx(leaf, cv2.MORPH_OPEN, ellipse(3))
    room = np.pad(leaf, gap)
    keep = cv2.morphologyEx(room, cv2.MORPH_CLOSE, ellipse(gap))[gap:-gap, gap:-gap]
    keep = cv2.morphologyEx(keep, cv2.MORPH_OPEN, ellipse(5))
    _, label, stats, _ = cv2.connectedComponentsWithStats(keep)
    area = stats[:, cv2.CC_STAT_AREA]
    if whole:
        keep = (label == 1 + np.argmax(area[1:])).astype(np.uint8)
        edge, _ = cv2.findContours(keep, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        cv2.drawContours(keep, edge, -1, 1, cv2.FILLED)
    else:
        keep = np.isin(label, [i for i in range(1, len(area)) if area[i] > 260])
    keep = keep.astype(np.float32)
    out = np.dstack([f, cv2.GaussianBlur(keep, (0, 0), 0.9) * 255])
    return cv2.resize(out, None, fx=PLANT_SCALE, fy=PLANT_SCALE, interpolation=cv2.INTER_AREA)


def undergrowth(size=250):
    """株の下に広がる、暗い下草。葉の茂った所をつぎはぎして暗くする"""
    tex = quilt([(760, 500, 900, 660), (1000, 500, 1130, 660), (780, 290, 920, 420)], size, 70, 26)
    tex = level(tex, 25)
    yy, xx = np.mgrid[0:size, 0:size] - size / 2
    angle = np.arctan2(yy, xx)
    wave = sum(np.sin(angle * k + rng.random() * 6.28) * 0.035 for k in (3, 5, 8, 13))
    edge = np.maximum(np.abs(xx), np.abs(yy)) * 0.45 + np.hypot(xx, yy) * 0.55
    alpha = np.clip((size * (0.42 + wave * 0.6) - edge) / (size * 0.09), 0, 1)
    return np.dstack([tex, alpha * 0.92 * 255])


def leaf_shade(img):
    """株が床に落とす、輪郭のぼけた影"""
    pad = 24
    a = cv2.GaussianBlur(np.pad(img[..., 3], pad), (0, 0), 7) * 0.62
    return np.dstack([np.full(a.shape, 6), np.full(a.shape, 10), np.full(a.shape, 20), a]).astype(np.float32)


# --- 木箱。絵の輪郭で切り抜き、影を付ける ---
def crate(size=46):
    x0, y0, x1, y1 = 124, 616, 336, 823
    pts = [(149, 620), (299, 620), (333, 677), (315, 815), (184, 819), (127, 758), (127, 738)]
    k = 4
    big = np.zeros(((y1 - y0) * k, (x1 - x0) * k), np.uint8)
    cv2.fillPoly(big, [np.array([[(x - x0) * k, (y - y0) * k] for x, y in pts])], 255, cv2.LINE_AA)
    a = cv2.resize(big, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA).astype(np.float32)
    w = size * 6
    h = round(w * (y1 - y0) / (x1 - x0))
    img = cv2.resize(np.dstack([REF[y0:y1, x0:x1], a]), (w, h), interpolation=cv2.INTER_CUBIC)
    pad = 210
    room = np.pad(img[..., 3], pad)
    base = room.copy()
    base[: pad + h // 3] = 0  # 地面に接しているのは箱の下の方だけ
    reach = np.zeros_like(room)
    for t in np.linspace(0, 1, 50):
        reach = np.maximum(reach, cv2.warpAffine(base, np.float32([[1, 0, 130 * t], [0, 1, 88 * t - 40 * t]]), room.shape[::-1]))
    out = np.zeros((*room.shape, 4), np.float32)
    out[..., :3] = (6, 10, 22)
    out[..., 3] = cv2.GaussianBlur(reach, (0, 0), 8) * 0.62
    over = np.pad(img, ((pad, pad), (pad, pad), (0, 0)))
    m = np.clip(over[..., 3:] / 255, 0, 1)
    out[..., :3] = out[..., :3] * (1 - m) + over[..., :3] * m
    out[..., 3:] = np.maximum(out[..., 3:], over[..., 3:])
    trim = 60
    Image.fromarray(np.clip(out[trim:-trim, trim:-trim], 0, 255).astype(np.uint8)).save(SKINS / 'crate.png', optimize=True)


def soil(size=290):
    """茂みの下の土。ふちは石畳の上に不規則に散る"""
    tex = level(quilt([(470, 500, 560, 600), (1196, 590, 1300, 650)], size, 54, 20), 40)
    mask = blob(size, size * 0.40, 0.10)
    grain = cv2.GaussianBlur(rng.random((size, size)).astype(np.float32), (0, 0), 1.6)
    grain = (grain - grain.min()) / (grain.max() - grain.min())
    mask = np.clip(cv2.GaussianBlur(mask, (0, 0), 13) * 2.1 - grain * 1.0, 0, 1)
    return np.dstack([tex, mask * 235])


def crisp(img, k=0.55):
    """縮めて失われた、石や塗装の細かな凹凸を起こす"""
    out = img.copy()
    out[..., :3] = img[..., :3] + (img[..., :3] - cv2.GaussianBlur(img[..., :3], (0, 0), 1.3)) * k
    return out


def main():
    OUT.mkdir(exist_ok=True)
    tiles, index = [], {'floor': [], 'wall': {}, 'skirt': {}, 'shadow': {}}

    def add(img):
        tiles.append(img if img.shape[2] == 4 else np.dstack([crisp(img), np.full((T, T), 255)]))
        return len(tiles) - 1

    for img in floors(34):
        index['floor'].append(add(img))
    for mask, img in walls():
        tile = add(img[:T])
        index['wall'].setdefault(mask, []).append(tile)
        if 'S' not in mask:
            skirt = np.zeros((T, T, 4), np.float32)
            skirt[:SKIRT, :, :3], skirt[:SKIRT, :, 3] = crisp(img)[T:], 255
            index['skirt'][tile] = add(skirt)
    for key, img in shadows():
        index['shadow'][key] = add(img)
    rows = -(-len(tiles) // COLS)
    sheet = np.zeros((rows * T, COLS * T, 4), np.float32)
    for i, img in enumerate(tiles):
        y, x = i // COLS * T, i % COLS * T
        sheet[y : y + T, x : x + T] = img
    Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8)).save(OUT / 'tiles.webp', quality=88, method=6)
    print(len(tiles), 'tiles', sheet.shape)

    parts = {'shrub': [plant(b, 34, 13) for b in SHRUBS], 'fern': [plant(b, 27, 7, whole=False) for b in FERNS], 'under': [undergrowth()], 'soil': [soil() for _ in range(3)]}
    parts['shade'] = [leaf_shade(parts['shrub'][1])]
    width, x, y, line, spots = 1024, 0, 0, 0, []
    for kind, imgs in parts.items():
        for img in imgs:
            h, w = img.shape[:2]
            if x + w > width:
                x, y, line = 0, y + line + 2, 0
            spots.append((kind, img, x, y, w, h))
            x, line = x + w + 2, max(line, h)
    sheet = np.zeros((y + line, width, 4), np.float32)
    frames = {}
    for kind, img, x, y, w, h in spots:
        sheet[y : y + h, x : x + w] = img
        frames.setdefault(kind, []).append([x, y, w, h])
    Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8)).save(OUT / 'plants.webp', quality=84, method=6)
    (OUT / 'sheet.json').write_text(json.dumps({'columns': COLS, **index, 'plants': frames}, indent=1) + '\n')
    crate()


main()

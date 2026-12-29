"""マップの床・壁・影・草むら・箱の画像を、1枚の見本の絵(tools/map_ref.jpg)から切り出して組み立てる。

使い方: python3 tools/genmaptiles.py   (numpy、Pillow、opencv-python-headless が必要)
出力: src/assets/map/{tiles.webp,plants.webp,sheet.json}、src/assets/skins/{crate,milcrate}.png
見本の絵の出典は src/assets/map/CREDITS.md。下の数字は、見本の絵の中の位置(画素)。
"""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/map'
SKINS = ROOT / 'src/assets/skins'
REF = np.asarray(Image.open(ROOT / 'tools/map_ref.jpg').convert('RGB')).astype(np.float32)
T = 192  # タイルの一辺。3画素が、ゲーム内の 1px
COLS = 10
rng = np.random.default_rng(5)


def cut(x0, y0, x1, y1, w=None, h=None):
    part = REF[y0:y1, x0:x1]
    if w is None:
        return part.copy()
    return cv2.resize(part, (w, h), interpolation=cv2.INTER_AREA if w < x1 - x0 else cv2.INTER_CUBIC)


def loop_x(img, w, fade=24):
    """左右の端がつながるように、端どうしをなじませる"""
    wide = cv2.resize(img, (w + fade, img.shape[0]), interpolation=cv2.INTER_CUBIC)
    a = np.linspace(0, 1, fade)[None, :, None]
    out = wide[:, :w].copy()
    out[:, :fade] = wide[:, w:] * (1 - a) + wide[:, :fade] * a
    return out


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


# --- 床。石畳の目地から目地までを1枚として切り出し、2×2枚で1タイルにする ---
# 水たまり・小石(落ちている物資と紛らわしい)・木箱が写っている所は使わない
JX = [44, 140, 236, 332, 428, 525, 621, 718, 816]
JY = [26, 121, 218, 315, 411, 509, 605]
SLABS = [(c, r) for r in range(4) for c in range(4) if (c, r) not in [(3, 0), (3, 1), (2, 2), (3, 2), (1, 3), (2, 3), (3, 3)]]
SLABS += [(0, 4), (5, 3), (6, 3), (4, 4), (5, 4), (6, 4), (7, 4), (0, 5)]


def slab(c, r):
    img = cut(JX[c], JY[r], JX[c + 1], JY[r + 1], T // 2, T // 2)
    return level(img, 50, keep=0.5)


def floors(count):
    slabs = [slab(c, r) for c, r in SLABS]
    order = []
    for _ in range(count):
        if len(order) < 4:
            order += list(rng.permutation(len(slabs)))
        four = [slabs[order.pop()] for _ in range(4)]
        yield np.vstack([np.hstack(four[:2]), np.hstack(four[2:])])


# --- 壁。断面は「外側の台座と斜面 → 上面」。上と左は明るい側、下と右は影の側 ---
LIT, DARK = 36, 48  # 斜面の幅
lit = cool(loop_x(cut(850, 610, 985, 645, 160, LIT), T), 0.5) * 0.92
dark = loop_x(cut(1224, 749, 1380, 795, 160, DARK), T)[::-1]  # 外側から内側の順
CONCRETE = [(1026, 650, 1180, 744)]
solids = [level(quilt(CONCRETE, T, 80, 30), 98) for _ in range(4)]
solids += [np.rot90(s, 2).copy() for s in solids]
FACE = T - LIT - DARK

# 補強の金具の間を1枚として、上面だけを使う(x の範囲、y の範囲)
FACES = [(626, 789, 645, 749), (824, 985, 645, 749), (1021, 1184, 645, 749), (1220, 1383, 645, 749), (1417, 1580, 645, 749)]
FACES += [(1813, 1973, 645, 749), (2009, 2170, 645, 749), (2206, 2366, 645, 749)]
FACES += [(2006, 2153, 247, 362), (2183, 2382, 249, 360), (2413, 2567, 247, 362)]
# 補強の金具。タイルの境目にかぶせて、継ぎ目を隠す
CLAMP_X, CLAMP_W = 1398, 24
clamp = cool(cut(CLAMP_X - CLAMP_W, 610, CLAMP_X + CLAMP_W, 795, CLAMP_W * 2, T), 0.75)
clamp[: LIT + 4] *= 0.82
clamp_mask = np.zeros((T, CLAMP_W * 2), np.uint8)
CLAMP_SHAPE = [(1378, 600), (1415, 600), (1415, 622), (1417, 640), (1417, 757), (1414, 775), (1414, 805), (1379, 805), (1379, 777), (1383, 757), (1383, 640), (1378, 620)]
cv2.fillPoly(clamp_mask, [np.array([[(x - CLAMP_X + CLAMP_W) * 4, (y - 610) * T / 185 * 4] for x, y in CLAMP_SHAPE]).astype(np.int32)], 255, cv2.LINE_AA, 2)
clamp_mask = clamp_mask.astype(np.float32)[..., None] / 255
# 金具が上面に落とす影
clamp_shade = cv2.GaussianBlur(np.pad(clamp_mask[..., 0], ((0, 0), (12, 12))), (0, 0), 5)[..., None] * 0.55

ys, xs = np.mgrid[0:T, 0:T].astype(np.float32)
SIDES = {'N': (ys, LIT, xs), 'W': (xs, LIT, T - 1 - ys), 'S': (T - 1 - ys, DARK, xs), 'E': (T - 1 - xs, DARK, T - 1 - ys)}
DIAG = {'1': 'NE', '2': 'SE', '3': 'SW', '4': 'NW'}


def side(name, u, along):
    strip, width = (lit, LIT) if name in 'NW' else (dark, DARK)
    return strip[np.clip((u * width).astype(int), 0, width - 1), along.astype(int) % T]


def wall(mask, top):
    """mask は、つながっている向き(NESW)と、角の先まで壁の所(1:右上 2:右下 3:左下 4:左上)"""
    out = top.copy()
    depth = np.full((T, T), 9.0, np.float32)
    for name, (d, width, along) in SIDES.items():
        if name in mask:
            continue
        u = d / width
        hit = (u < depth) & (u < 1)
        out[hit] = side(name, u, along)[hit]
        depth = np.minimum(depth, u)
    for digit, (a, b) in DIAG.items():
        if a not in mask or b not in mask or digit in mask:
            continue
        ua, ub = SIDES[a][0] / SIDES[a][1], SIDES[b][0] / SIDES[b][1]
        for name, u, more in ((a, ua, ua >= ub), (b, ub, ub > ua)):
            u2 = np.maximum(ua, ub)
            hit = more & (u2 < 1) & (u2 < depth)
            out[hit] = side(name, u2, SIDES[name][2])[hit]
        depth = np.minimum(depth, np.maximum(ua, ub))
    # 上面のふち。欠けた角に光が当たった細い線
    rim = np.exp(-(((depth - 1.05) / 0.045) ** 2))[..., None]
    return out * (1 + 0.22 * rim)


def add_clamps(img, mask):
    for name in 'EW':
        if name not in mask:
            continue
        up, down = ('1', '2') if name == 'E' else ('4', '3')
        if up in mask or down in mask:
            continue
        w = CLAMP_W
        shade = clamp_shade[:, : w + 12] if name == 'E' else clamp_shade[:, w + 12 :]
        part, alpha = (clamp[:, :w], clamp_mask[:, :w]) if name == 'E' else (clamp[:, w:], clamp_mask[:, w:])
        at = slice(T - w - 12, T) if name == 'E' else slice(0, w + 12)
        img[:, at] *= 1 - shade
        at = slice(T - w, T) if name == 'E' else slice(0, w)
        img[:, at] = img[:, at] * (1 - alpha) + part * alpha
    return img


TURN = str.maketrans('NESW1234', 'WNES4123')  # 左へ90度回した時の向き


def turned(img):
    return np.rot90(img).copy()


def finish(img, mask):
    """横の金具を付け、左へ90度回した状態で縦の金具も付ける"""
    img = add_clamps(img, mask)
    back = mask
    for _ in range(3):
        back = back.translate(TURN)
    # 縦の壁の金具は、横の金具を左へ90度回した物。回す前の向きに戻して付ける
    return turned(add_clamps(np.rot90(img, 3).copy(), back))


def straight(face):
    x0, x1, y0, y1 = face
    pad = 6
    img = wall('EW', solids[0])
    edge = CLAMP_W - 6
    top = cut(x0 - pad, y0, x1 + pad, y1, T - edge * 2 + pad * 2, FACE)
    img[LIT : LIT + FACE, edge - pad : T - edge + pad] = level(top, 92, keep=0.6)
    return img


def all_masks():
    for bits in range(16):
        sides = ''.join(s for i, s in enumerate('NESW') if bits >> i & 1)
        corners = [d for d, (a, b) in DIAG.items() if a in sides and b in sides]
        for pick in range(1 << len(corners)):
            yield sides + ''.join(d for i, d in enumerate(corners) if pick >> i & 1)


def walls():
    for i, mask in enumerate(all_masks()):
        if mask == 'EW':
            for f in FACES:
                yield mask, finish(straight(f), mask)
        elif mask == 'NS':
            for f in FACES:
                yield mask, turned(finish(straight(f), 'EW'))
        elif mask == '':
            for s in solids[:4]:
                yield mask, wall(mask, s)
        else:
            yield mask, finish(wall(mask, solids[i % len(solids)]), mask)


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
        reach = np.zeros_like(grid)
        for i in range(0, 61, 2):
            move = np.float32([[1, 0, i], [0, 1, i * 0.85]])
            reach = np.maximum(reach, cv2.warpAffine(grid, move, (T * 2, T * 2)))
        soft = cv2.GaussianBlur(reach, (0, 0), 4, borderType=cv2.BORDER_REPLICATE)
        near = cv2.GaussianBlur(grid, (0, 0), 14, borderType=cv2.BORDER_REPLICATE)
        alpha = 1 - (1 - soft * 0.55) * (1 - near * 0.5)
        tile = np.zeros((T, T, 4), np.float32)
        tile[..., :3] = (7, 10, 18)
        tile[..., 3] = alpha[T:, T:] * 255
        yield str(bits), tile


# --- 草むら。株ごとに切り抜き、ゲーム側で少しずつずらして置く ---
SHRUBS = [(808, 26, 1012, 222), (808, 224, 1012, 414), (1008, 224, 1200, 412), (1006, 46, 1200, 216), (1198, 28, 1398, 222)]
FERNS = [(690, 188, 826, 338), (1146, 186, 1282, 316)]


def ellipse(size):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def plant(box, darkest, gap):
    """緑の葉が集まっている所を1株として切り抜く。葉の間のすき間は、gap 画素までは株の内側の影とみなす"""
    f = cut(*box)
    h, w = f.shape[:2]
    leaf = ((f[..., 1] > f[..., 0] * 1.04) & (f[..., 1] > f[..., 2] * 1.2) & (f[..., 1] > darkest)).astype(np.uint8)
    yy, xx = np.mgrid[0:h, 0:w]
    leaf[np.hypot((xx - w / 2) / (w / 2), (yy - h / 2) / (h / 2)) > 0.99] = 0
    leaf = cv2.morphologyEx(leaf, cv2.MORPH_OPEN, ellipse(3))
    room = np.pad(leaf, gap)
    keep = cv2.morphologyEx(room, cv2.MORPH_CLOSE, ellipse(gap))[gap:-gap, gap:-gap]
    keep = cv2.morphologyEx(keep, cv2.MORPH_OPEN, ellipse(5))
    _, label, stats, _ = cv2.connectedComponentsWithStats(keep)
    keep = (label == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.float32)
    return np.dstack([f, cv2.GaussianBlur(keep, (0, 0), 0.9) * 255])


def undergrowth(size=250):
    """株の下に広がる、暗い下草。葉の茂った所をつぎはぎして暗くする"""
    tex = quilt([(850, 250, 960, 380), (1040, 260, 1160, 380), (850, 60, 960, 190)], size, 70, 26)
    tex = level(tex, 27)
    yy, xx = np.mgrid[0:size, 0:size] - size / 2
    angle = np.arctan2(yy, xx)
    wave = sum(np.sin(angle * k + rng.random() * 6.28) * 0.035 for k in (3, 5, 8, 13))
    edge = np.maximum(np.abs(xx), np.abs(yy)) * 0.45 + np.hypot(xx, yy) * 0.55
    alpha = np.clip((size * (0.42 + wave * 0.6) - edge) / (size * 0.09), 0, 1)
    return np.dstack([tex, alpha * 0.92 * 255])


# --- 箱 ---
def box_shadow(w, h, px, length):
    pad = length + 14
    grid = np.zeros((h + pad * 2, w + pad * 2), np.float32)
    grid[pad : pad + h, pad : pad + w] = 1
    reach = np.zeros_like(grid)
    for i in range(0, length + 1, 2):
        reach = np.maximum(reach, cv2.warpAffine(grid, np.float32([[1, 0, i], [0, 1, i * 0.85]]), grid.shape[::-1]))
    return cv2.GaussianBlur(reach, (0, 0), 4) * 0.6, pad


def save_box(name, img):
    """箱の中心が画像の中心。スキンの決まりに合わせて、6画素を 1px にする"""
    h, w = img.shape[:2]
    alpha, pad = box_shadow(w, h, img, 34)
    out = np.zeros((*alpha.shape, 4), np.float32)
    out[..., :3] = (7, 10, 18)
    out[..., 3] = alpha * 255
    out[pad : pad + h, pad : pad + w] = np.dstack([img, np.full((h, w), 255)])
    big = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    big.resize((big.width * 2, big.height * 2), Image.LANCZOS).save(SKINS / f'{name}.png', optimize=True)


def milcrate():
    """軍用箱。壁の鉄のふたを切り出して縮め、深緑に塗って黄色い帯と星を付ける"""
    lid = np.hstack([cut(2185, 253, 2263, 359), cut(2303, 253, 2381, 359)])
    grey = lid.mean(axis=2, keepdims=True)
    img = grey * np.array([0.78, 1.08, 0.72]) * 1.12 * 0.8 + lid * 0.22
    h, w = img.shape[:2]
    mark = np.zeros((h * 4, w * 4), np.uint8)
    cx, cy = w * 2, h * 2
    star = [(cx + np.sin(k * np.pi / 5) * (92 if k % 2 == 0 else 38), cy - np.cos(k * np.pi / 5) * (92 if k % 2 == 0 else 38)) for k in range(10)]
    cv2.fillPoly(mark, [np.array(star).astype(np.int32)], 255, cv2.LINE_AA)
    a = cv2.resize(mark, (w, h), interpolation=cv2.INTER_AREA)[..., None] / 255 * 0.88
    a = a * np.clip((grey - 40) / 30, 0.35, 1)
    img = img * (1 - a) + np.array([236, 196, 78]) * (grey / 95) * a
    edge = np.minimum(np.minimum(np.arange(w)[None], np.arange(w)[::-1][None]), np.minimum(np.arange(h)[:, None], np.arange(h)[::-1][:, None]))
    img[edge < 5] *= 0.62
    img[(edge >= 5) & (edge < 7)] *= 1.35
    return img


def main():
    OUT.mkdir(exist_ok=True)
    tiles, index = [], {'floor': [], 'wall': {}, 'shadow': {}}

    def add(img):
        tiles.append(img if img.shape[2] == 4 else np.dstack([img, np.full((T, T), 255)]))
        return len(tiles) - 1

    for img in floors(18):
        index['floor'].append(add(img))
    for mask, img in walls():
        index['wall'].setdefault(mask, []).append(add(img))
    for key, img in shadows():
        index['shadow'][key] = add(img)
    rows = -(-len(tiles) // COLS)
    sheet = np.zeros((rows * T, COLS * T, 4), np.float32)
    for i, img in enumerate(tiles):
        y, x = i // COLS * T, i % COLS * T
        sheet[y : y + T, x : x + T] = img
    Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8)).save(OUT / 'tiles.webp', quality=82, method=6)

    parts = {'shrub': [plant(b, 46, 41) for b in SHRUBS], 'fern': [plant(b, 33, 9) for b in FERNS], 'under': [undergrowth()]}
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
    Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8)).save(OUT / 'plants.webp', quality=82, method=6)
    (OUT / 'sheet.json').write_text(json.dumps({'columns': COLS, **index, 'plants': frames}, indent=1) + '\n')

    save_box('crate', cut(194, 393, 304, 507))
    save_box('milcrate', milcrate())


main()

"""tools/genchars.py が描き出した絵を、余白を切り詰めて、ゲームで使う画像にまとめる。

使い方: python3 tools/packchars.py <作業フォルダ>   (numpy と Pillow が必要)
出力: src/assets/chars/{キャラ}.webp、gun_{武器}.webp、sheet.json、src/assets/skins/{gun_*,milcrate}.png
"""

import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/chars'
WIDTH = 2048
GAP = 2
# 部品ごとの細かさ(1px あたりの画素)。tools/genchars.py の snap に渡す px と合わせる
DENSITY = {'legs': 2.5, 'shadow': 1, 'steps': 1}

# 影の色と濃さ。tools/genmaptiles.py の影とそろえる
SHADE, SHADE_ALPHA = (6, 10, 22), 0.62  # キャラの影の濃さは、ゲーム側でまとめてかける(RIG.shadowAlpha)


def soften(img, alpha=SHADE_ALPHA):
    """真っ黒な影を、マップの影と同じ色と、alpha の濃さにする"""
    a = np.asarray(img).copy()
    dark = a[..., :3].max(axis=2) < 6
    a[dark, :3] = SHADE
    a[dark, 3] = a[dark, 3] * alpha
    return Image.fromarray(a)


def trim(path):
    """透明な余白を除いた絵と、その中での元の画像の中心の位置"""
    img = Image.open(path).convert('RGBA')
    if path.stem.startswith(('shadow', 'steps')):
        img = soften(img, 1)
    else:
        img = img.filter(ImageFilter.UnsharpMask(0.8, 60, 0))
    a = np.asarray(img)[..., 3]
    ys, xs = np.nonzero(a > 6)
    if len(xs) == 0:
        return Image.new('RGBA', (1, 1)), 0, 0
    x0, y0, x1, y1 = max(0, xs.min() - 1), max(0, ys.min() - 1), xs.max() + 2, ys.max() + 2
    return img.crop((x0, y0, x1, y1)), img.width / 2 - x0, img.height / 2 - y0


def pack(name, groups):
    """groups は {部品名: [画像のパス, ...]}。部品ごとに [x, y, 幅, 高さ, 中心x, 中心y] の並びを返す"""
    items = [(part, i, *trim(p)) for part, paths in groups.items() for i, p in enumerate(paths)]
    frames = {part: [None] * len(paths) for part, paths in groups.items()}
    x = y = line = 0
    spots = []
    for part, i, img, cx, cy in sorted(items, key=lambda v: -v[2].height):
        if x + img.width > WIDTH:
            x, y, line = 0, y + line + GAP, 0
        spots.append((img, x, y))
        frames[part][i] = [x, y, img.width, img.height, round(cx, 1), round(cy, 1)]
        x, line = x + img.width + GAP, max(line, img.height)
    sheet = Image.new('RGBA', (WIDTH, y + line))
    for img, x, y in spots:
        sheet.paste(img, (x, y))
    sheet.save(OUT / f'{name}.webp', quality=88, alpha_quality=92, method=6)
    print(name, sheet.size, len(items), f'{sheet.width * sheet.height * 4 / 1e6:.1f}MB', f'{(OUT / f"{name}.webp").stat().st_size // 1024}KB')
    return frames


def main():
    src = Path(sys.argv[1])
    OUT.mkdir(exist_ok=True)
    data = json.loads((src / 'pose.json').read_text())
    # 描き直した分だけを差し替える
    kept = OUT / 'sheet.json'
    sheets = json.loads(kept.read_text())['sheets'] if kept.exists() else {}
    for folder in sorted(p for p in src.iterdir() if p.is_dir()):
        # のぞく構え(genchars.py の aim)は「種類_aim」に入る。元の絵とは別の画像にする
        tail = '_aim' if folder.name.endswith('_aim') else ''
        groups = {}
        for path in sorted(folder.glob('*_[0-9][0-9].png')):
            groups.setdefault(re.sub(r'_\d\d$', '', path.stem), []).append(path)
        if not groups:
            continue
        guns = {k: groups.pop(k) for k in list(groups) if k.startswith('gun_')}
        sheets[folder.name] = pack(folder.name, groups)
        by_gun = {}
        for name, paths in guns.items():
            gun = name.rstrip('12')
            by_gun.setdefault(gun + tail, {})['gun' + name[len(gun):]] = paths
        for name, parts in by_gun.items():
            sheets[name] = pack(name, parts)
        for path in folder.glob('icon_*.png'):
            icon = Image.open(path)
            short = {'smg_hornet': 'smg', 'sg_bulldog': 'sg', 'dmr_heron': 'dmr'}.get(path.stem[5:])
            if short:
                icon.crop(icon.getbbox()).save(ROOT / f'src/assets/skins/gun_{short}.png', optimize=True)
    crate = src / 'player/milcrate.png'
    if crate.exists():
        soften(Image.open(crate)).save(ROOT / 'src/assets/skins/milcrate.png', optimize=True)
    text = json.dumps({**data, 'density': DENSITY, 'sheets': sheets}, separators=(',', ':'))
    (OUT / 'sheet.json').write_text(text + '\n')


if __name__ == "__main__":
    main()

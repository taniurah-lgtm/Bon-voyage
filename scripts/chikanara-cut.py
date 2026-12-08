"""ちかなら（Canva AI・オーナー提供 2026-12-08）を、背景を抜いた透過PNGにする。
色は3色に寄せ（ち=オレンジ／か=黄／な・ら=ミント）、ふちの半透明は背景との距離から出す。"""
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
H, W, _ = im.shape
bg = np.array([254, 255, 254], np.float32)
C = {
    'chi': np.array([237, 145, 62], np.float32),
    'ka': np.array([247, 194, 66], np.float32),
    'na': np.array([115, 211, 174], np.float32),
}
dist = np.linalg.norm(im - bg, axis=2)
mask = dist > 18
ys, xs = np.where(mask)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
print('bbox', x0, y0, x1, y1)

# 列ごとの文字の境目（文字のすき間＝その列に色が無い所）
colhas = mask[y0:y1 + 1].any(axis=0)
gaps = []
inside = False
for x in range(x0, x1 + 1):
    if colhas[x] and not inside:
        inside = True; start = x
    if not colhas[x] and inside:
        inside = False; gaps.append((start, x - 1))
if inside:
    gaps.append((start, x1))
print('runs', gaps)

def color_for_x(x, bounds):
    # bounds: [(x_from, x_to, key)]
    for a, b, k in bounds:
        if a <= x <= b:
            return C[k]
    return C['na']

runs = gaps
# 4文字のまとまりにする（ふつうは4つの連続した列のかたまり）
if len(runs) >= 4:
    keys = ['chi', 'ka', 'na', 'na'] + ['na'] * (len(runs) - 4)
    bounds = [(a, b, k) for (a, b), k in zip(runs, keys)]
else:
    bounds = [(x0, 333, 'chi'), (334, 528, 'ka'), (529, x1, 'na')]
print('bounds', bounds)

rgba = np.zeros((H, W, 4), np.float32)
for x in range(W):
    col = color_for_x(x, bounds)
    denom = np.linalg.norm(col - bg)
    a = np.clip(dist[:, x] / denom, 0, 1)
    a[dist[:, x] < 18] = 0
    rgba[:, x, :3] = col
    rgba[:, x, 3] = a * 255

pad = 12
crop = rgba[max(0, y0 - pad):y1 + pad + 1, max(0, x0 - pad):x1 + pad + 1]
Image.fromarray(crop.astype(np.uint8), 'RGBA').save(out)
print('saved', out, crop.shape[1], 'x', crop.shape[0])

#!/usr/bin/env python3
"""
マスコット（ホンドタヌキの親子）の絵を、サイト・紙・LINE画像で使える形にする。
  python3 scripts/make-mascot.py <元の絵> <名前>
    例) python3 scripts/make-mascot.py ~/Downloads/4075.webp yomu

  出力:
    docs/print/mascot-src/<名前>.webp                  元の絵（公開しない）
    docs/print/mascot/mascot-tanuki-<名前>.png      横900px・背景を透明に（月刊誌などの紙用）
    docs/print/mascot/mascot-tanuki-<名前>-360.png  横360px（小さく置くとき）
  ★2026-12-06 オーナー「いまは月刊誌のためのストック。ホームページに使うかは今後考える」→ 公開のフォルダ（docs/homepage）には置かない

  背景の白は、絵の外側からつながっている白だけを透明にする（目・おなか・新聞などの中の白は残る）。
  使い分けは docs/mascots.md。新しい絵を足したら、そこに1行足す。
  ★Pillow が要る（このリポジトリでは scratchpad の venv を使っていた）
"""
import sys, shutil, os
from collections import deque
from PIL import Image

src, name = sys.argv[1], sys.argv[2]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(f'{ROOT}/docs/print/mascot-src', exist_ok=True)
os.makedirs(f'{ROOT}/docs/print/mascot', exist_ok=True)
ext = os.path.splitext(src)[1].lower() or '.png'
keep = f'{ROOT}/docs/print/mascot-src/{name}{ext}'
if os.path.abspath(src) != keep:
    shutil.copyfile(src, keep)

im = Image.open(src).convert('RGB')
W, H = im.size
px = im.load()

def whiteish(c):
    return min(c) >= 238 and max(c) - min(c) <= 14

# 1) 外側からつながっている白を、背景とする
bg = bytearray(W * H)
q = deque()
for x in range(W):
    for y in (0, H - 1):
        if whiteish(px[x, y]) and not bg[y * W + x]:
            bg[y * W + x] = 1; q.append((x, y))
for y in range(H):
    for x in (0, W - 1):
        if whiteish(px[x, y]) and not bg[y * W + x]:
            bg[y * W + x] = 1; q.append((x, y))
while q:
    x, y = q.popleft()
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not bg[ny * W + nx] and whiteish(px[nx, ny]):
            bg[ny * W + nx] = 1; q.append((nx, ny))

# 2) 背景から3px以内のふちは、白とのにじみを抜く（明るさから不透明さを決める）
dist = [99] * (W * H)
q = deque()
for i in range(W * H):
    if bg[i]:
        dist[i] = 0; q.append(i)
while q:
    i = q.popleft()
    if dist[i] >= 3:
        continue
    x, y = i % W, i // W
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H:
            j = ny * W + nx
            if dist[j] > dist[i] + 1:
                dist[j] = dist[i] + 1; q.append(j)

out = Image.new('RGBA', (W, H))
op = out.load()
for y in range(H):
    for x in range(W):
        i = y * W + x
        r, g, b = px[x, y]
        if bg[i]:
            op[x, y] = (255, 255, 255, 0)
        elif dist[i] <= 3 and min(r, g, b) > 120:
            # 白の上に重なった色として、白の分を抜く
            a = max(255 - r, 255 - g, 255 - b) / 255
            a = min(1.0, a * 1.6)
            if a <= 0.02:
                op[x, y] = (255, 255, 255, 0)
            else:
                f = lambda c: int(max(0, min(255, 255 - (255 - c) / max(a, 1e-3))))
                op[x, y] = (f(r), f(g), f(b), int(a * 255))
        else:
            op[x, y] = (r, g, b, 255)

bbox = out.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
pad = 10
bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(W, bbox[2] + pad), min(H, bbox[3] + pad))
out = out.crop(bbox)

def save(img, w, path):
    if img.width > w:
        img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
    # 色を256にまとめて軽くする（塗りのざらつきで、そのままだと 500KB をこえる）
    img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(path, optimize=True)
    return img.size

a = save(out, 900, f'{ROOT}/docs/print/mascot/mascot-tanuki-{name}.png')
b = save(out, 360, f'{ROOT}/docs/print/mascot/mascot-tanuki-{name}-360.png')
print(f'  ✓ mascot-tanuki-{name}.png {a[0]}x{a[1]} / -360.png {b[0]}x{b[1]}（切り出し {bbox}）')

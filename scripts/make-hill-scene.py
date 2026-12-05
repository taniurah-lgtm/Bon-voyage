# 使い方: python3 scripts/make-hill-scene.py <タヌキの絵.png> docs/homepage/assets/art/canva/hills.png <出力.png>
#   例: python3 scripts/make-hill-scene.py docs/homepage/assets/brand/mascot-tanuki-odekake.png docs/homepage/assets/art/canva/hills.png docs/print/line/hill-2026-12-09.png
#   （Pillow が要る。数字 TOP・HILL_TOP・P_LEFT は 1040×1386 の案内画像に合わせてある）
# 12/9 案内画像の下の「丘＋おでかけ中のタヌキ＋草花」を1枚に組む（2倍の解像度）
import sys
from PIL import Image, ImageOps
from collections import deque
art_p, hill_p, out_p = sys.argv[1:4]
K = 2                      # 2倍で組む
TOP = 1086                 # この絵を置くページ上の y
H = 1386 - TOP             # 300
HILL_TOP = 1199            # 丘の画像の上端（ページ y）
HILL_OP = 1.0              # 濃いめ（オーナー）
SCALE = 220 / 586          # タヌキの絵の高さ 586px → 220px
P_LEFT = 652               # タヌキ（本体）の左端（ページ x）
DOWN = 30                  # 丘の線より下げる（12/6 オーナー「タヌキの位置はもう少し下に」→ 線の上ではなく、緑の丘の中を歩く）

# 丘: 左右反転して横 1080（left -20）
h = ImageOps.mirror(Image.open(hill_p).convert('RGBA'))
HW = 1080 * K; HH = round(h.height * HW / h.width)
h = h.resize((HW, HH), Image.LANCZOS)
if HILL_OP < 1:
    a = h.getchannel('A').point(lambda v: int(v * HILL_OP)); h.putalpha(a)
hp = h.load()
def ridge(X):  # ページ x → 濃い丘（輪郭線）の y（ページ）
    x = round((X + 20) * K)
    x = max(0, min(HW - 1, x))
    for y in range(HH):
        r, g, b, al = hp[x, y]
        if al > 200 and r < 90 and g < 100 and b < 110:
            return HILL_TOP + y / K
    return HILL_TOP + HH / K

scene = Image.new('RGBA', (1040 * K, H * K), (0, 0, 0, 0))
scene.alpha_composite(h, (-20 * K, (HILL_TOP - TOP) * K))

# 絵を、つながった塊ごとに分ける（いちばん大きいのがタヌキ＋風船）
art = Image.open(art_p).convert('RGBA'); W, Hh = art.size; A = art.getchannel('A').load()
lab = [0] * (W * Hh); comps = []
for y in range(Hh):
    for x in range(W):
        if A[x, y] < 40 or lab[y * W + x]: continue
        n = len(comps) + 1; pts = []; q = deque([(x, y)]); lab[y * W + x] = n
        while q:
            cx, cy = q.popleft(); pts.append((cx, cy))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < W and 0 <= ny < Hh and A[nx, ny] >= 40 and not lab[ny * W + nx]:
                        lab[ny * W + nx] = n; q.append((nx, ny))
        comps.append(pts)
comps.sort(key=len, reverse=True)
def bbox(pts):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]; return min(xs), min(ys), max(xs) + 1, max(ys) + 1
tb = bbox(comps[0])
groups = [[comps[0]]]
for c in comps[1:]:
    b = bbox(c)
    if len(c) < 30: continue
    # タヌキの体の範囲の中の小さな線（足もとの「))」）はタヌキと一緒に
    if b[0] >= tb[0] and b[2] <= tb[2] and b[1] >= tb[1] and len(c) < 600: groups[0].append(c); continue
    # 近い塊（花びらと茎など）はまとめる
    for g in groups[1:]:
        gb = bbox([p for cc in g for p in cc])
        if b[0] < gb[2] + 12 and gb[0] < b[2] + 12 and b[1] < gb[3] + 12 and gb[1] < b[3] + 12:
            g.append(c); break
    else:
        groups.append([c])

def piece(g):
    pts = [p for cc in g for p in cc]; b = bbox(pts)
    m = Image.new('L', (W, Hh), 0); mp = m.load()
    for x, y in pts: mp[x, y] = 255
    # ふちのにじみ（αが小さい画素）も拾う
    m = m.point(lambda v: v).resize((W, Hh))
    im = art.copy(); a = Image.composite(art.getchannel('A'), Image.new('L', (W, Hh), 0), m.filter(__import__('PIL.ImageFilter', fromlist=['MaxFilter']).MaxFilter(3)))
    im.putalpha(a); return im.crop(b), b

s = SCALE * K
for i, g in enumerate(groups):
    im, b = piece(g)
    w, hgt = round(im.width * s), round(im.height * s)
    im = im.resize((w, hgt), Image.LANCZOS)
    X0 = P_LEFT + (b[0] - tb[0]) * SCALE; X1 = X0 + w / K
    if i == 0:
        # 足が丘の線の少し下（草の中）に来るように: 足の範囲での丘の高さの平均
        feet = [ridge(X) for X in range(int(X0 + 13), int(X0 + 110), 4)]
        base = sum(feet) / len(feet) + 5
    else:
        base = max(ridge(X) for X in range(int(X0), int(X1) + 1, 3)) + 4   # 浮かないよう、範囲でいちばん低いところに
    Y0 = base + DOWN - hgt / K
    scene.alpha_composite(im, (round(X0 * K), round((Y0 - TOP) * K)))
    print('piece', i, 'x', round(X0), round(X1), 'base', round(base))
scene.save(out_p, optimize=True)
print('scene', scene.size)

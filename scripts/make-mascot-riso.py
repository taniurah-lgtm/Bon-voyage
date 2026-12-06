#!/usr/bin/env python3
"""
マスコットの絵を、リソグラフの黒版用（線だけ）と、あとから家のプリンターで重ねる色版用（線を抜いた塗り）に分ける。
  <venv>/bin/python scripts/make-mascot-riso.py kanban otodoke sumaho

  入力:  docs/print/mascot/mascot-tanuki-<名前>.png（横900px・背景は透明）
  出力:  docs/print/mascot/mascot-tanuki-<名前>-k.png   黒版（濃い線だけを真っ黒に。ほかは透明）
         docs/print/mascot/mascot-tanuki-<名前>-ov.png  色版（線を抜き、まわりの塗りで埋めたもの）

  2026-12-06 オーナー「リソグラフで白黒印刷するものと、白黒印刷したあとにカラー印刷するもの」（月刊誌）。
  チラシの重ね刷り（docs/distribution.md「あすぴあは白黒1色だけ → 黒を刷って、色は家で重ねる」）と同じ考え方:
  黒は黒版だけ。色版に線を残すと、1mm ずれたときに線が二重に見える。線の下は塗りで埋めておく（ずれても白いすき間が出ない）
  ★numpy が要る（scratchpad の venv に入れてある）
"""
import sys, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DARK = 95       # これより暗い（明るさ）ところを線とみなす
FILL_R = 4      # 線の下を埋めるとき、まわりの塗りを見る半径（px）
MID = 140       # これより暗い塗り（目のまわり・しっぽ）は、黒版に網点で入れる
HT, HD = 8, 3   # 網点の間隔と点の大きさ（px。横900pxの絵を約3cmで刷ると、約0.27mmおき）

def box(a, r):
    # 正方形の窓の合計（積分画像）
    p = np.pad(a, ((r + 1, r), (r + 1, r)) + ((0, 0),) * (a.ndim - 2), mode='constant')
    c = p.cumsum(0).cumsum(1)
    return c[2 * r + 1:, 2 * r + 1:] - c[:-2 * r - 1, 2 * r + 1:] - c[2 * r + 1:, :-2 * r - 1] + c[:-2 * r - 1, :-2 * r - 1]

for name in sys.argv[1:]:
    src = f'{ROOT}/docs/print/mascot/mascot-tanuki-{name}.png'
    im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float64)
    rgb, a = im[..., :3], im[..., 3]
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    line = (lum < DARK) & (a > 128)
    # 黒版: 線だけ真っ黒に（ふちは元の透明度）。目のまわりなどの濃い茶色は、黒い点の網（網点）にする
    #   （白黒だけで刷っても、タヌキの顔と分かるように。リソは「文字」モードで刷るので、灰色ではなく点で描く）
    mid = (lum >= DARK) & (lum < MID) & (a > 128)
    yy, xx = np.mgrid[0:lum.shape[0], 0:lum.shape[1]]
    dots = ((yy % HT) < HD) & ((xx % HT) < HD)
    k = np.zeros_like(im)
    k[..., 3] = np.where(line, a, np.where(mid & dots, 255, 0))
    Image.fromarray(k.astype(np.uint8), 'RGBA').save(f'{ROOT}/docs/print/mascot/mascot-tanuki-{name}-k.png', optimize=True)
    # 色版: 線を抜いて、まわりの塗りの平均で埋める（2回くり返して太い線も埋める）
    col = rgb.copy()
    ok = (~line) & (a > 128)
    for _ in range(3):
        w = box(ok.astype(np.float64), FILL_R)
        s = box(col * ok[..., None], FILL_R)
        fill = s / np.maximum(w, 1)[..., None]
        need = (~ok) & (a > 128) & (w > 0)
        col[need] = fill[need]
        ok = ok | need
    ov = np.dstack([col, np.where(ok, a, 0)])
    Image.fromarray(np.clip(ov, 0, 255).astype(np.uint8), 'RGBA').save(f'{ROOT}/docs/print/mascot/mascot-tanuki-{name}-ov.png', optimize=True)
    print(f'  ✓ {name}: 線 {line.sum()} px → -k.png / -ov.png')

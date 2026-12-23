"""Fits a front-on picture of a face to Tern's head and writes src/face.webp.

    python3 models/face.py picture.jpg      (needs Pillow and numpy)

The picture is warped so its landmarks land on the matching points of the head
in models/tern.mjs, then src/hero.js projects it straight onto the front of the
mesh. For a different picture, measure the PICTURE column again.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# The patch of the head the texture covers, in metres. src/hero.js has the same.
HALF, TOP, BOTTOM, PER_METRE = .085, 1.775, 1.535, 3400
# (picture x, y in pixels) -> (metres to the viewer's right of the nose, height)
MARKS = [
    ((240, 620), (-.0354, 1.6845)), ((487, 608), (.0354, 1.6845)),   # pupils
    ((365, 612), (.0000, 1.6845)),                                   # between them
    ((352, 755), (-.0010, 1.6435)),                                  # tip of the nose
    ((327, 788), (-.0120, 1.6335)), ((413, 780), (.0122, 1.6345)),   # nostrils
    ((280, 887), (-.0288, 1.6050)), ((478, 869), (.0294, 1.6066)),   # corners of the mouth
    ((376, 884), (.0000, 1.6052)), ((377, 928), (.0000, 1.5930)),    # lips meet, lower lip
    ((390, 1070), (.0000, 1.5530)),                                  # chin
    ((98, 610), (-.0745, 1.6845)), ((610, 600), (.0745, 1.6845)),    # temples
    ((116, 780), (-.0720, 1.6370)), ((606, 770), (.0720, 1.6370)),   # by the ear lobes
    ((158, 905), (-.0615, 1.6010)), ((590, 893), (.0615, 1.6010)),   # jaw
    ((212, 1000), (-.0470, 1.5720)), ((546, 988), (.0470, 1.5720)),
    ((126, 470), (-.0720, 1.7270)), ((600, 470), (.0720, 1.7270)),   # hairline
    ((365, 345), (.0000, 1.7650)), ((230, 340), (-.0400, 1.7640)), ((500, 340), (.0400, 1.7640)),
]
# Outline of the face in the picture. Outside it are hair, ears and background.
OUTLINE = [(103, 650), (99, 600), (102, 556), (114, 516), (124, 476), (132, 420), (142, 352), (250, 337), (420, 337), (560, 345), (590, 420), (600, 470), (606, 530), (610, 580),
    (609, 640), (606, 700), (603, 780), (598, 850), (586, 900), (568, 948), (543, 988), (505, 1028), (455, 1074), (330, 1074), (268, 1056), (218, 1003), (188, 962), (158, 908), (138, 850), (122, 790), (111, 720)]
SKIN = np.array([0xc9, 0x96, 0x77], float)  # the skin slot in src/hero.js


def warp(source, target, at):
    """Thin-plate spline taking target points back to source points."""
    def bend(a, b):
        d = np.maximum(((a[:, None] - b[None]) ** 2).sum(-1), 1e-12)
        return d * np.log(d)
    scale = 10.
    t, q, n = target * scale, at * scale, len(target)
    edge = np.hstack([np.ones((n, 1)), t])
    left = np.block([[bend(t, t) + np.eye(n) * 2e-3, edge], [edge.T, np.zeros((3, 3))]])
    k = np.linalg.solve(left, np.vstack([source, np.zeros((3, 2))]))
    out = np.empty((len(q), 2))
    for i in range(0, len(q), 40000):
        part = q[i:i + 40000]
        out[i:i + 40000] = bend(part, t) @ k[:n] + np.hstack([np.ones((len(part), 1)), part]) @ k[n:]
    return out


def blur(a, r):
    """Three box blurs, close enough to a Gaussian of radius r."""
    n = max(1, round(r))
    for axis in (0, 1) * 3:
        pad = [(n + 1, n) if i == axis else (0, 0) for i in range(a.ndim)]
        run = np.cumsum(np.pad(a.astype(float), pad, mode='edge'), axis)
        size = a.shape[axis]
        a = (np.take(run, np.arange(size) + 2 * n + 1, axis) - np.take(run, np.arange(size), axis)) / (2 * n + 1)
    return a


def pick(a, xy):
    x, y = np.clip(xy[:, 0], 0, a.shape[1] - 1.001), np.clip(xy[:, 1], 0, a.shape[0] - 1.001)
    i, j = x.astype(int), y.astype(int)
    u, v = (x - i)[:, None], (y - j)[:, None]
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


picture = Image.open(sys.argv[1]).convert('RGB')
drawn = Image.new('L', picture.size)
ImageDraw.Draw(drawn).polygon(OUTLINE, fill=255)
w, h = round(2 * HALF * PER_METRE), round((TOP - BOTTOM) * PER_METRE)
gx, gy = np.meshgrid((np.arange(w) + .5) / PER_METRE - HALF, TOP - (np.arange(h) + .5) / PER_METRE)
marks = [np.array(m, float) for m in zip(*MARKS)]
back = warp(marks[0], marks[1], np.stack([gx.ravel(), gy.ravel()], 1))
face = pick(np.asarray(picture, float), back).reshape(h, w, 3)
inside = pick(np.asarray(drawn, float)[..., None], back).reshape(h, w) / 255

# Take out about half of the picture's own side light, so the game's sun can
# light the face, and nearly all of it by the edge, where it meets plain skin.
light = face @ [.3, .59, .11]
skin = inside * (light > 88) * (face[..., 0] > face[..., 2] * 1.12)
level = blur(face * skin[..., None], 34) / np.maximum(blur(skin, 34), 1e-3)[..., None]
sure = np.clip(blur(skin, 34) * 5, 0, 1)[..., None]
rim = np.clip(np.abs(gx) / .072, 0, 1)[..., None] ** 5
gain = np.clip(SKIN / np.maximum(level, 30), .6, 1.7) ** (.50 + .40 * rim)
face = np.clip(face * (1 + (gain - 1) * sure), 0, 255)

# Carry the colours past the outline, so nothing smears round the side.
solid = (inside > .98).astype(float)
solid = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(9)), float) / 255
filled = face.copy()
known = solid
result = np.zeros_like(face)
left = np.ones((h, w))
for r in (0, 3, 7, 15, 31, 63, 127):
    c, a = (face * known[..., None], known) if r == 0 else (blur(face * known[..., None], r), blur(known, r))
    take = left * np.clip(a * (1 if r == 0 else 4), 0, 1)
    result += take[..., None] * c / np.maximum(a, 1e-4)[..., None]
    left -= take
result += left[..., None] * SKIN
cover = np.clip(blur(np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(9)), float) / 255, 5), 0, 1)
out = np.dstack([np.clip(result, 0, 255), cover * 255]).round().astype(np.uint8)
to = Path(__file__).resolve().parent.parent / 'src' / 'face.webp'
Image.fromarray(out, 'RGBA').save(to, quality=90, method=6, exact=True)
print(to.name, w, 'x', h, round(to.stat().st_size / 1024), 'KiB')

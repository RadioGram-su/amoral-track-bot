"""Draws the launcher icon: violet-to-cyan gradient, white restart arc with a spark."""
import math, sys
from PIL import Image, ImageDraw, ImageFilter

S = 1024
img = Image.new("RGBA", (S, S))
px = img.load()
for y in range(S):
    for x in range(S):
        t = (x + y) / (2 * S)
        px[x, y] = (int(124 + (34 - 124) * t), int(92 + (211 - 92) * t), int(255 + (238 - 255) * t), 255)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=230, fill=255)
bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
bg.paste(img, (0, 0), mask)

glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([260, 260, 764, 764], fill=(255, 255, 255, 70))
bg = Image.alpha_composite(bg, glow.filter(ImageFilter.GaussianBlur(70)))

d = ImageDraw.Draw(bg)
c, r, w = S / 2, 250, 74
d.arc([c - r, c - r, c + r, c + r], start=-60, end=250, fill="white", width=w)
a = math.radians(-60)
ex, ey = c + r * math.cos(a), c + r * math.sin(a)
dx, dy = math.sin(a), -math.cos(a)          # tangent towards the gap
nx, ny = math.cos(a), math.sin(a)           # outward normal
d.polygon([(ex + dx * 110, ey + dy * 110),
           (ex + nx * 95 - dx * 20, ey + ny * 95 - dy * 20),
           (ex - nx * 95 - dx * 20, ey - ny * 95 - dy * 20)], fill="white")
d.ellipse([c - 52, c - 52, c + 52, c + 52], fill="white")
bg.resize((256, 256), Image.LANCZOS).save(sys.argv[1])

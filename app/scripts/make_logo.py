"""Orga logo (9 Dec 2026): a ring open at the top right, with a tick leaving through the opening. Black and white.
Writes the PNG icons of the app (light: white on black square... see VARIANTS) and the SVG favicon."""
import math, sys
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(sys.argv[1])
S = 4  # supersampling

# Geometry on a 100-unit canvas, mark centred.
R, W = 27, 9          # ring radius and stroke
GAP = (-62, 8)           # opening of the ring, degrees (0 = 3 o'clock, negative = up)
TICK = [(-13, 1), (-3, 11), (29, -22)]   # tick points relative to the centre

def mark(draw, cx, cy, k, fg):
    w = W * k
    r = R * k
    # ring: draw from GAP[1] to GAP[0]+360 clockwise in PIL angles (PIL: 0 = 3 o'clock, clockwise positive)
    a0, a1 = GAP[1], GAP[0] + 360
    box = [cx - r, cy - r, cx + r, cy + r]
    draw.arc(box, a0, a1, fill=fg, width=int(round(w)))
    for a in (a0, a1):
        x, y = cx + r * math.cos(math.radians(a)) , cy + r * math.sin(math.radians(a))
        # inner/outer arc edges: PIL draws width inward, so the stroke centre is at r - w/2
    # PIL's arc width grows inward: redo with the stroke centred on R
    pts = [(cx + p[0] * k, cy + p[1] * k) for p in TICK]
    draw.line(pts, fill=fg, width=int(round(w)), joint="curve")
    for x, y in (pts[0], pts[-1]):
        draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=fg)

def ring(draw, cx, cy, k, fg):
    w, r = W * k, R * k
    ro = r + w / 2
    a0, a1 = GAP[1], GAP[0] + 360
    draw.arc([cx - ro, cy - ro, cx + ro, cy + ro], a0, a1, fill=fg, width=int(round(w)))
    for a in (a0, a1):
        x, y = cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))
        draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=fg)
    pts = [(cx + p[0] * k, cy + p[1] * k) for p in TICK]
    draw.line(pts, fill=fg, width=int(round(w)), joint="curve")
    for x, y in (pts[0], pts[-1]):
        draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=fg)

def icon(size, bg, fg, scale=1.0, rounded=True, transparent_corners=True):
    n = size * S
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0) if transparent_corners else bg)
    d = ImageDraw.Draw(im)
    if rounded:
        d.rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * 0.225), fill=bg)
    else:
        d.rectangle([0, 0, n, n], fill=bg)
    k = n / 100 * scale
    ring(d, n / 2, n / 2, k, fg)
    return im.resize((size, size), Image.LANCZOS)

BLACK, WHITE = (0, 0, 0, 255), (255, 255, 255, 255)
# Light appearance: white mark on black (stands out on any home screen); Black appearance: the same, black
# background (identical by design: the logo is black and white).
for suffix in ("", "-black"):
    icon(192, BLACK, WHITE).save(OUT / f"icon-192{suffix}.png")
    icon(512, BLACK, WHITE).save(OUT / f"icon-512{suffix}.png")
    icon(512, BLACK, WHITE, scale=0.78, rounded=False, transparent_corners=False).save(OUT / f"icon-512-maskable{suffix}.png")
    icon(180, BLACK, WHITE, rounded=False, transparent_corners=False).convert("RGB").save(OUT / f"apple-touch-icon{suffix}.png")

# SVG favicon, same geometry (black square, white mark)
def svg():
    r, w = R, W
    a0, a1 = math.radians(GAP[1]), math.radians(GAP[0])
    x0, y0 = 50 + r * math.cos(a0), 50 + r * math.sin(a0)
    x1, y1 = 50 + r * math.cos(a1), 50 + r * math.sin(a1)
    tick = " ".join(f"{50 + x:.2f},{50 + y:.2f}" for x, y in TICK)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22.5" fill="#000"/>'
            f'<g fill="none" stroke="#fff" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round">'
            f'<path d="M{x0:.2f} {y0:.2f} A{r} {r} 0 1 1 {x1:.2f} {y1:.2f}"/><polyline points="{tick}"/></g></svg>\n')
(OUT / "orga-logo.svg").write_text(svg())
print("ok")

# The "New task" shortcut icon: a plus in the same style.
def plus(size):
    n = size * S
    im = Image.new("RGB", (n, n), BLACK[:3]); d = ImageDraw.Draw(im)
    k, w = n / 100, W * n / 100
    for (x0, y0, x1, y1) in ((50, 28, 50, 72), (28, 50, 72, 50)):
        d.line([(x0 * k, y0 * k), (x1 * k, y1 * k)], fill=WHITE[:3], width=int(w))
        for x, y in ((x0, y0), (x1, y1)):
            d.ellipse([x * k - w / 2, y * k - w / 2, x * k + w / 2, y * k + w / 2], fill=WHITE[:3])
    return im.resize((size, size), Image.LANCZOS)
plus(192).save(OUT / "new-task-192.png"); plus(96).save(OUT / "new-task-96.png")

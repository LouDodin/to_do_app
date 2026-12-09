"""Orga logo (9 Dec 2026, Lou: "just a modern style black tick, can also be in white, adapt to the user
interface"). One bold tick with round ends. Black tick on white for light screens, white tick on black for
dark ones: the app swaps the icons with its appearance (stores/appearance.svelte.ts), and the SVG favicon
follows the browser's light or dark mode by itself. Usage: python3 make_logo.py <out-folder>"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(sys.argv[1])
S = 4                                   # supersampling
W = 11                                  # stroke width, on a 100-unit canvas
TICK = [(27, 52), (43, 68), (74, 35)]   # short leg down, long leg up
BLACK, WHITE = (0, 0, 0), (255, 255, 255)


def draw_tick(d, k, fg, pts=TICK, w=W, dx=0, dy=0):
    p = [((x + dx) * k, (y + dy) * k) for x, y in pts]
    d.line(p, fill=fg, width=int(round(w * k)), joint="curve")
    for x, y in (p[0], p[-1]):
        r = w * k / 2
        d.ellipse([x - r, y - r, x + r, y + r], fill=fg)


def icon(size, bg, fg, scale=1.0, rounded=True):
    n = size * S
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0) if rounded else bg + (255,))
    d = ImageDraw.Draw(im)
    if rounded:
        d.rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * 0.225), fill=bg + (255,))
    # scale around the centre (maskable icons keep the tick inside the safe zone)
    pts = [(50 + (x - 50) * scale, 50 + (y - 50) * scale) for x, y in TICK]
    draw_tick(d, n / 100, fg + (255,), pts, W * scale, dy=1.5 * scale)
    return im.resize((size, size), Image.LANCZOS)


for suffix, bg, fg in (("", WHITE, BLACK), ("-black", BLACK, WHITE)):
    icon(192, bg, fg).save(OUT / f"icon-192{suffix}.png")
    icon(512, bg, fg).save(OUT / f"icon-512{suffix}.png")
    icon(512, bg, fg, scale=0.8, rounded=False).save(OUT / f"icon-512-maskable{suffix}.png")
    icon(180, bg, fg, rounded=False).convert("RGB").save(OUT / f"apple-touch-icon{suffix}.png")


def plus(size):
    """The "New task" shortcut: a plus in the same stroke."""
    n = size * S
    im = Image.new("RGB", (n, n), WHITE)
    d = ImageDraw.Draw(im)
    k = n / 100
    for seg in (((50, 28), (50, 72)), ((28, 50), (72, 50))):
        draw_tick(d, k, BLACK, list(seg))
    return im.resize((size, size), Image.LANCZOS)


plus(192).save(OUT / "new-task-192.png")
plus(96).save(OUT / "new-task-96.png")

pts = " ".join(f"{x},{y}" for x, y in TICK)
(OUT / "orga-logo.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
    '<style>path{stroke:#000}@media (prefers-color-scheme: dark){path{stroke:#fff}}</style>'
    f'<path d="M{pts.replace(" ", " L")}" fill="none" stroke-width="{W + 2}" stroke-linecap="round" stroke-linejoin="round"/></svg>\n')
print("ok")

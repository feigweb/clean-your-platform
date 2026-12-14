"""Generate the extension icon set.

Run: python3 tools/make-icons.py
Outputs extension/assets/icon{16,32,48,128}.png

The mark is a moss tile with three stacked bars of decreasing width — a filter,
read as "this feed got filtered". Flat colour, no gradient: at 16px the shape
survives and it still looks like a tool rather than a launch banner.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

SIZES = (16, 32, 48, 128)
SUPERSAMPLE = 8
OUT_DIR = Path(__file__).resolve().parent.parent / "extension" / "assets"

TILE = (63, 107, 78)       # moss-700, matches --accent in the UI
GLYPH = (244, 242, 236)    # warm paper


def render(size: int) -> Image.Image:
    s = size * SUPERSAMPLE
    tile = Image.new("RGBA", (s, s), TILE + (255,))

    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, s - 1, s - 1), radius=int(s * 0.23), fill=255
    )
    tile.putalpha(mask)

    draw = ImageDraw.Draw(tile)
    bar_h = s * 0.105
    left = s * 0.25
    for i, (width, cy) in enumerate(
        ((0.50, 0.335), (0.35, 0.50), (0.20, 0.665))
    ):
        x0 = left
        x1 = left + s * width
        y0 = s * cy - bar_h / 2
        y1 = s * cy + bar_h / 2
        draw.rounded_rectangle(
            (x0, y0, x1, y1),
            radius=bar_h / 2,
            fill=GLYPH + (255 if i == 0 else 235,),
        )

    return tile.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        img = render(size)
        path = OUT_DIR / f"icon{size}.png"
        img.save(path, "PNG")
        print(f"wrote {path}")


if __name__ == "__main__":
    main()

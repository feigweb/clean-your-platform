"""Generate Microsoft Edge Add-ons listing assets.

Run: python3 tools/make-store-assets.py
Outputs store/assets/logo-300.png, promo-440x280.png, promo-1400x560.png
and screenshot-1-popup.png (1280x800 composite).

The raw UI screenshots (screenshot-2-feed.png, -3-per-site.png, -4-model.png)
are captured at 1280x800 from the demo feed and the real options page, then downscaled.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "store" / "assets"
POPUP = ROOT / "docs" / "shots" / "popup.png"
FONT_PATH = "/System/Library/Fonts/Hiragino Sans GB.ttc"

PAPER = (243, 241, 234)
SURFACE = (253, 252, 248)
LINE = (224, 219, 207)
INK = (27, 26, 23)
MUTED = (124, 118, 105)
MOSS = (63, 107, 78)


def load_icon_renderer():
    spec = importlib.util.spec_from_file_location("cyp_icons", ROOT / "tools" / "make-icons.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.render


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_PATH, size, index=2 if bold else 0)


def text(draw: ImageDraw.ImageDraw, xy, value, size, color=INK, bold=False):
    draw.text(xy, value, font=font(size, bold), fill=color)


def card(base: Image.Image, box, radius=10):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(box, radius=radius, fill=SURFACE + (255,), outline=LINE + (255,), width=1)
    return Image.alpha_composite(base.convert("RGBA"), layer).convert("RGB")


def paste_fit(base: Image.Image, img: Image.Image, box):
    x0, y0, x1, y1 = box
    scale = min((x1 - x0) / img.width, (y1 - y0) / img.height)
    w, h = round(img.width * scale), round(img.height * scale)
    resized = img.resize((w, h), Image.LANCZOS)
    base.paste(resized, (x0 + (x1 - x0 - w) // 2, y0 + (y1 - y0 - h) // 2))


def logo(render) -> Image.Image:
    img = render(300)
    img.save(OUT / "logo-300.png")
    return img


def promo(logo_img: Image.Image, width: int, height: int, name: str):
    base = Image.new("RGB", (width, height), PAPER)
    d = ImageDraw.Draw(base)
    pad = 28 if width < 800 else 72

    icon_size = 48 if width < 800 else 72
    icon = logo_img.resize((icon_size, icon_size), Image.LANCZOS)
    base.paste(icon, (pad, pad))

    text(d, (pad + icon_size + 12, pad + 2), "Clean Your Platform", 15 if width < 800 else 22, INK, True)
    text(d, (pad + icon_size + 12, pad + 24 if width < 800 else pad + 34), "内容净化 · Chrome / Edge", 10 if width < 800 else 13, MUTED)

    headline_size = 26 if width < 800 else 54
    headline_y = 104 if width < 800 else 190
    text(d, (pad, headline_y), "不想看的，折起来。", headline_size, INK, True)

    body_size = 11 if width < 800 else 18
    body_y = headline_y + headline_size + 14
    text(d, (pad, body_y), "本地规则先判，模型只碰拿不准的。", body_size, MUTED)

    if width >= 800:
        text(d, (pad, body_y + 34), "每站独立开关 · 折叠可恢复 · BYOK 模型识别", 14, MUTED)
        base = card(base, (860, 60, 1330, 500))
        paste_fit(base, Image.open(POPUP), (876, 76, 1314, 484))
        d = ImageDraw.Draw(base)
        d.rectangle((pad, 480, pad + 36, 482), fill=MOSS)
        text(d, (pad, 496), "Manifest V3 · 零遥测 · MIT", 12, MUTED)
    else:
        d.rectangle((pad, 176, pad + 28, 178), fill=MOSS)
        text(d, (pad, 238), "Manifest V3 · MIT", 10, MUTED)

    base.save(OUT / name)


def screenshot_one(logo_img: Image.Image):
    base = Image.new("RGB", (1280, 800), PAPER)
    d = ImageDraw.Draw(base)
    left = 72

    d.rectangle((left, 84, left + 34, 87), fill=MOSS)
    text(d, (left, 100), "CLEAN YOUR PLATFORM", 12, MOSS, True)

    text(d, (left, 132), "把不想看的", 52, INK, True)
    text(d, (left, 196), "折起来。", 52, INK, True)

    text(d, (left, 286), "广告、引流、引战、NSFW。", 17, MUTED)
    text(d, (left, 314), "本地规则先判，模型只碰拿不准的。", 17, MUTED)

    rows = ["每个站点单独设", "折叠后一键恢复", "模型可选，Key 自己带"]
    y = 430
    for row in rows:
        d.ellipse((left, y + 7, left + 6, y + 13), fill=MOSS)
        text(d, (left + 18, y), row, 15, INK)
        y += 38

    text(d, (left, 574), "不改页面结构，只折叠显示。", 13, MUTED)
    text(d, (left, 704), "Chrome / Edge · Manifest V3 · MIT", 11, MUTED)

    box = (690, 150, 1210, 670)
    base = card(base, box)
    popup = Image.open(POPUP)
    paste_fit(base, popup, (706, 166, 1194, 654))

    base.save(OUT / "screenshot-1-popup.png")


def shrink(src: Path, dst: Path):
    img = Image.open(src)
    img.resize((1280, 800), Image.LANCZOS).save(dst)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    render = load_icon_renderer()
    logo_img = logo(render)
    promo(logo_img, 440, 280, "promo-440x280.png")
    promo(logo_img, 1400, 560, "promo-1400x560.png")
    screenshot_one(logo_img)

    for src_name, dst_name in (
        ("feed.png", "screenshot-2-feed.png"),
        ("options-bili.png", "screenshot-3-per-site.png"),
        ("options-llm.png", "screenshot-4-model.png"),
    ):
        src = ROOT / "store" / "src" / src_name
        if src.exists():
            shrink(src, OUT / dst_name)
    print("wrote assets to", OUT)


if __name__ == "__main__":
    main()

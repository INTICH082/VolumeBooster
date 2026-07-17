from PIL import Image, ImageDraw
import math

BG = (23, 24, 28, 255)
CONE = (236, 238, 241, 255)
ACCENT = (201, 122, 61, 255)
ACCENT_DIM = (201, 122, 61, 140)

SIZES = [16, 32, 48, 128]

def draw_icon(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = s * 0.08
    draw.rounded_rectangle([pad, pad, s - pad, s - pad], radius=s * 0.24, fill=BG)

    cx, cy = s * 0.40, s * 0.5
    body_w, body_h = s * 0.16, s * 0.30
    draw.rectangle(
        [cx - body_w / 2, cy - body_h / 2, cx + body_w / 2, cy + body_h / 2],
        fill=CONE,
    )

    cone_tip_x = cx + body_w * 1.7
    draw.polygon(
        [
            (cx + body_w / 2, cy - body_h / 2),
            (cone_tip_x, cy - s * 0.22),
            (cone_tip_x, cy + s * 0.22),
            (cx + body_w / 2, cy + body_h / 2),
        ],
        fill=CONE,
    )

    center_x, center_y = cone_tip_x, cy
    radii = [s * 0.14, s * 0.22, s * 0.30]
    colors = [ACCENT, ACCENT, ACCENT_DIM]
    width = max(1, int(s * 0.045))
    for radius, color in zip(radii, colors):
        bbox = [center_x - radius, center_y - radius, center_x + radius, center_y + radius]
        draw.arc(bbox, start=-45, end=45, fill=color, width=width)

    img = img.resize((size, size), Image.LANCZOS)
    return img


if __name__ == "__main__":
    import os

    out_dir = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in SIZES:
        icon = draw_icon(size)
        icon.save(os.path.join(out_dir, f"icon{size}.png"))
        print(f"иконка icon{size}.png сохранена")
from PIL import Image
import os

SIZES = [16, 32, 48, 128]
SOURCE = os.path.join(os.path.dirname(__file__), "..", "assets", "logo.png")

def make_icon(size: int) -> Image.Image:
    src = Image.open(SOURCE).convert("RGBA")
    return src.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    out_dir = os.path.join(os.path.dirname(__file__), "..", "public", "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in SIZES:
        icon = make_icon(size)
        icon.save(os.path.join(out_dir, f"icon{size}.png"))
        print(f"иконка icon{size}.png сохранена")
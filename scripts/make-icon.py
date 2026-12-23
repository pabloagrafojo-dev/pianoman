"""Genera el icono de PianoMan (PNG + ICO multi-resolución) con Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "build"
OUT.mkdir(exist_ok=True)
SIZE = 1024
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# Fondo: squircle con degradado azul petróleo / verde azulado.
grad = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
gd = ImageDraw.Draw(grad)
for y in range(SIZE):
    for_x = y / (SIZE - 1)
    r = int(17 + (4 - 17) * for_x + 10 * (1 - for_x) ** 2)
    g = int(124 + (84 - 124) * for_x + 28 * (1 - for_x) ** 2)
    b = int(135 + (99 - 135) * for_x + 12 * (1 - for_x) ** 2)
    gd.line([(0, y), (SIZE, y)], fill=(min(r, 255), min(g, 255), min(b, 255), 255))

# Máscara de squircle (superelipse) con antialiasing.
mask = Image.new("L", (SIZE, SIZE), 0)
md = ImageDraw.Draw(mask)
pad = 64
radius = 220
md.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, fill=255)
smooth = mask.filter(ImageFilter.GaussianBlur(1.4))
base = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
base.paste(grad, (0, 0), smooth)

# Brillo superior y ondas de marea.
overlay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
od = ImageDraw.Draw(overlay)
od.ellipse([-180, -520, 1180, 470], fill=(255, 255, 255, 46))
for i, (y0, amp, alpha, width) in enumerate([(650, 54, 70, 15), (735, 64, 46, 12), (810, 46, 34, 10)]):
    pts = []
    for x in range(pad, SIZE - pad + 1, 8):
        t = (x - pad) / (SIZE - 2 * pad)
        y = y0 + amp * (0.58 * __import__("math").sin(t * 6.28318 * 1.7 + i * 1.2) + 0.42 * __import__("math").sin(t * 6.28318 * 0.7 - i * 0.7))
        pts.append((x, y))
    od.line(pts, fill=(216, 247, 246, alpha), width=width, joint="curve")
overlay.putalpha(Image.composite(overlay.getchannel("A"), Image.new("L", (SIZE, SIZE), 0), smooth))
base = Image.alpha_composite(base, overlay)

# Icono de teclado: teclas blancas con barras verticales tipo teclado de piano.
keys = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
kd = ImageDraw.Draw(keys)
left, top, right, bottom = 226, 275, 798, 658
kd.rounded_rectangle([left, top, right, bottom], radius=48, fill=(255, 254, 249, 245))
gap = 16
white_count = 7
kw = (right - left - 2 * 34 - gap * (white_count - 1)) / white_count
for i in range(white_count):
    x0 = left + 34 + i * (kw + gap)
    kd.rounded_rectangle([x0, top + 30, x0 + kw, bottom - 26], radius=18, fill=(246, 250, 247, 255), outline=(13, 55, 64, 42), width=4)
# Teclas negras
for i in [0, 1, 3, 4, 5]:
    x_center = left + 34 + (i + 1) * (kw + gap) - gap / 2
    bw = kw * 0.62
    kd.rounded_rectangle([x_center - bw / 2, top + 30, x_center + bw / 2, top + 260], radius=16, fill=(12, 34, 43, 255), outline=(255, 255, 255, 28), width=4)

# Punto de luz y línea de acento.
kd.ellipse([right - 126, top - 122, right - 70, top - 66], fill=(255, 213, 160, 225))
kd.rounded_rectangle([left + 34, bottom + 48, left + 236, bottom + 66], radius=9, fill=(210, 245, 242, 188))
base = Image.alpha_composite(base, keys)

# Sombra interior y borde sutil.
border = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
bd = ImageDraw.Draw(border)
bd.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, outline=(255, 255, 255, 68), width=9)
base = Image.alpha_composite(base, border)

# Reducir para guardar PNG 512 y multi-ICO.
png = base.resize((512, 512), Image.LANCZOS)
png.save(OUT / "icon.png")
sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
base.save(OUT / "icon.ico", format="ICO", sizes=sizes)
print("Iconos generados en", OUT)

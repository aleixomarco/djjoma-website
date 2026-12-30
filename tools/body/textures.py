"""Texturen für den Körper von DJ JOMA aus dem Rocketbox-Avatar „Male_Adult_09“ (MIT-Lizenz, Microsoft).

- T-Shirt schwarz wie auf dem Presskit-Foto, fremder Aufdruck vorn entfernt
- Tattoo am linken Unterarm entfernt (JOMA soll kein fremdes Tattoo tragen)
- alles in Graustufen, passend zum Schwarz-Weiß-Kopf aus dem Foto
- Jeans dunkler, Haut in der Helligkeit von JOMAs Hals auf dem Foto
- Rauheit aus der Glanzkarte (Haut etwas glänzender als Stoff)

Aufruf: python textures.py <Ordner mit m017_*.tga> <Ausgabeordner>
"""
import sys
from pathlib import Path
import numpy as np
import cv2
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
col = np.asarray(Image.open(src / "m017_body_color.tga").convert("RGB")).astype(np.float32)
H, W = col.shape[:2]
assert (H, W) == (2048, 2048)
lum = 0.2126 * col[..., 0] + 0.7152 * col[..., 1] + 0.0722 * col[..., 2]
yy, xx = np.mgrid[0:H, 0:W]

# --- Bereiche im UV-Layout (Pixel der 2048er Textur) ---
dark = (col.max(axis=2) < 90) & (col.sum(axis=2) > 12)
center = (xx >= 640) & (xx < 1410)                       # Rumpf vorn (unten) und hinten (oben)
sleeves = (yy >= 880) & (yy < 1195) & ~center            # Ärmel links und rechts
tee = dark & (center | sleeves)
tee = cv2.morphologyEx(tee.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)).astype(bool) & (center | sleeves) & (col.sum(axis=2) > 12)
jeans = (yy < 880) & ~center & (col.sum(axis=2) > 12)

# --- Aufdruck vorn (Grafik, Schriftzug, kleines Logo unten) mit Stoff vom Rücken überdecken ---
pmask = np.zeros((H, W), np.uint8)
cv2.rectangle(pmask, (905, 1095), (1200, 1385), 1, -1)   # Grafik und „END OF THE ROAD“
cv2.rectangle(pmask, (1030, 1585), (1330, 1745), 1, -1)  # kleines Logo mit Schrift unten
pmask = pmask.astype(bool) & tee
# Stoffstruktur: Hochpass aus einem unbedruckten Stück Rücken, Grundton: stark geglättete Umgebung ohne Druck
plain = col.copy()
ys, xs = np.where(pmask)
y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
fill = cv2.inpaint(np.clip(col, 0, 255).astype(np.uint8), cv2.dilate(pmask.astype(np.uint8), np.ones((7, 7), np.uint8)), 15, cv2.INPAINT_TELEA).astype(np.float32)
lowpass = cv2.GaussianBlur(fill, (0, 0), 9)
back = col[250:250 + (y1 - y0), 800:800 + (x1 - x0)]
back_hp = back - cv2.GaussianBlur(back, (0, 0), 9)
patch = lowpass[y0:y1, x0:x1] + back_hp
m = cv2.GaussianBlur(cv2.dilate(pmask.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 3)[y0:y1, x0:x1, None]
col[y0:y1, x0:x1] = col[y0:y1, x0:x1] * (1 - m) + patch * m

# --- Tattoo am linken Unterarm ---
tmask = np.zeros((H, W), np.uint8)
cv2.rectangle(tmask, (185, 1515), (270, 1700), 1, -1)
tmask = (tmask.astype(bool) & (lum < 150)).astype(np.uint8)
tmask = cv2.dilate(tmask, np.ones((11, 11), np.uint8))
col = cv2.inpaint(np.clip(col, 0, 255).astype(np.uint8), tmask, 12, cv2.INPAINT_TELEA).astype(np.float32)
# Hautporen wieder drüberlegen (Inpaint glättet zu stark)
skin_hp = col[1515 - 200:1700 - 200, 185:270] - cv2.GaussianBlur(col[1515 - 200:1700 - 200, 185:270], (0, 0), 3)
tm = cv2.GaussianBlur(tmask.astype(np.float32), (0, 0), 3)[1515:1700, 185:270, None]
col[1515:1700, 185:270] += skin_hp * tm

# --- Haut erst jetzt bestimmen (ohne Tattoo), kleine dunkle Details (Falten, Nägel) einschließen ---
r, g, b = col[..., 0], col[..., 1], col[..., 2]
skin = (r > g + 18) & (g > b + 8) & (r > 90) & ~tee & ~jeans
skin = cv2.morphologyEx(skin.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8)).astype(bool) & ~tee & ~jeans & (col.sum(axis=2) > 12)

# --- Graustufen und Töne je Bereich ---
gray = 0.2126 * col[..., 0] + 0.7152 * col[..., 1] + 0.0722 * col[..., 2]
outg = gray.copy()
outg[tee] = gray[tee] * 0.3                   # schwarzes Shirt (Mittel ~10), Falten zusätzlich aus der Normalen-Textur
outg[jeans] = gray[jeans] * 0.5               # dunkle Jeans
outg[skin] = gray[skin] * (110 / 166)         # Haut: im Bühnenlicht so hell wie JOMAs Gesicht (Foto-Kopf leuchtet zum Teil selbst)
outg = np.clip(outg, 0, 255)
# weiche Übergänge an den Bereichsgrenzen
blend = cv2.GaussianBlur(outg, (0, 0), 0.8)
edge = cv2.morphologyEx((tee | jeans | skin).astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).astype(bool)
outg[edge] = blend[edge]
# Zwischenräume zwischen den UV-Teilstücken mit der Randfarbe auffüllen, sonst bluten beim Verkleinern (Mipmaps)
# Schwarz bzw. ungültige Normalen in die Nähte (helle oder dunkle Linien an Ellbogen und Schultern)
island = col.sum(axis=2) > 12
def pad(img):
    img = img.astype(np.float32); m = island.copy()
    if img.ndim == 2: img = img[..., None]
    for _ in range(24):
        grow = cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~m
        if not grow.any(): break
        acc = cv2.blur(img * m[..., None], (3, 3)).reshape(img.shape); cnt = cv2.blur(m.astype(np.float32), (3, 3))[..., None]
        img[grow] = (acc / np.maximum(cnt, 1e-6))[grow]; m |= grow
    return img.squeeze()
# Haut warm getönt (gleicher Ton wie der Foto-Kopf in der Szene, SKIN_TINT in src/booth.src.js), Stoff bleibt neutral
SKIN_TINT = np.array([1.3, 1.0, 0.74], np.float32)
skinF = cv2.GaussianBlur(skin.astype(np.float32), (0, 0), 1.5)[..., None]
rgb = outg[..., None] * (1 + skinF * (SKIN_TINT - 1))
rgb = pad(rgb)
Image.fromarray(np.clip(rgb, 0, 255).round().astype(np.uint8), "RGB").save(out / "body-color.png")

# --- Normalen unverändert, Rauheit aus Glanz ---
nmap = pad(np.asarray(Image.open(src / "m017_body_normal.tga").convert("RGB")))
Image.fromarray(np.clip(nmap, 0, 255).round().astype(np.uint8), "RGB").save(out / "body-normal.png")
spec = np.asarray(Image.open(src / "m017_body_specular.tga").convert("L")).astype(np.float32) / 255
spec = cv2.GaussianBlur(spec, (0, 0), 1.5)
rough = np.clip(0.93 - spec * 2.2, 0.5, 0.95)
rough[skin] = np.clip(rough[skin], 0.66, 0.74)  # Haut: weicher Glanz, nicht wie Plastik
rough[tee] = np.maximum(rough[tee], 0.92)     # Baumwolle glänzt nicht
rough[jeans] = np.maximum(rough[jeans], 0.85)
rough = pad(rough * 255) / 255
orm = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], axis=2).round().astype(np.uint8)
Image.fromarray(orm, "RGB").resize((1024, 1024), Image.LANCZOS).save(out / "body-orm.png")
print("tee px", tee.sum(), "jeans px", jeans.sum(), "skin px", skin.sum(), "print px", pmask.sum(), "tattoo px", int(tmask.sum()))
print("means: tee", round(float(outg[tee].mean()), 1), "jeans", round(float(outg[jeans].mean()), 1), "skin", round(float(outg[skin].mean()), 1))

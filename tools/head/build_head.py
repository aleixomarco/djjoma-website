# Baut aus dem frontalen Presskit-Foto einen echten 3D-Kopf (Foto und Kopf sind eins):
# - Gesichtsrelief aus den MediaPipe-Landmarks (echte Tiefe von Nase, Wangen, Kinn)
# - Schädel/Haar/Hals per Poisson-"Aufblasen" der Kopfsilhouette (ohne Ohren)
# - Ohren als eigene, nach hinten geneigte Flächen
# - Hinterkopf als zweite Fläche mit Haar-/Fade-/Hautfarben, nahtlos an die Fotokante
import json, math, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy.interpolate import RBFInterpolator
from scipy.sparse import lil_matrix, csr_matrix
from scipy.sparse.linalg import spsolve
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out', 'head')
SRC_RGB, SRC_MASK = os.path.join(HERE, 'src', 'joma-front.png'), os.path.join(HERE, 'src', 'joma-front-mask.png')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
PAD = 90
K_SKULL_FRONT = 0.6   # wie stark Stirn/Haar nach vorn gewölbt werden
K_SKULL_BACK = 1.08   # Tiefe des Hinterkopfs
K_NECK_FRONT, K_NECK_BACK = 0.62, 0.66
EAR_K = 0.6           # Ohren laufen nach außen hin nach hinten (kleiner = mehr Ohrbreite von vorn, wie auf dem Foto)
BAND = 12             # Randstreifen der Textur, der in die Hinterkopffarbe übergeht (px im Foto)
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]

det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mpt.BaseOptions(model_asset_path=os.path.join(HERE, 'face_landmarker.task')), num_faces=1))

def landmarks(rgb):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    P = np.array([[p.x, p.y, p.z] for p in r.face_landmarks[0]])
    h, w = rgb.shape[:2]
    return P[:, 0] * w, P[:, 1] * h, -P[:, 2] * w  # x, y in px; Tiefe zur Kamera in px

def smooth01(t):
    t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

# ---------- 1. Person ohne weiße Sticker-Kontur ----------
rgb0 = np.array(Image.open(SRC_RGB).convert('RGB'))
m0 = np.array(Image.open(SRC_MASK).convert('L')) > 127
white = rgb0.min(axis=2) > 218
band = m0 & ~ndi.binary_erosion(m0, iterations=22)
person0 = m0 & ~(white & band)
person0 = ndi.binary_opening(person0, iterations=2)
lab, n = ndi.label(person0); sizes = ndi.sum(person0, lab, range(1, n + 1)); person0 = lab == (1 + int(np.argmax(sizes)))
person0 = ndi.binary_fill_holes(person0)
# eingeschlossene Hintergrund-Lücken (z. B. zwischen Ohr und Kopf) wieder entfernen
_edge = person0 & ~ndi.binary_erosion(person0, iterations=40)
person0 &= ~(_edge & ndi.binary_dilation(rgb0.min(axis=2) > 240, iterations=1))
person0 = ndi.binary_opening(person0, iterations=1)
lab, n = ndi.label(person0); sizes = ndi.sum(person0, lab, range(1, n + 1)); person0 = lab == (1 + int(np.argmax(sizes)))

# ---------- 2. Gerade drehen (Kopf ist ~5° geneigt), oben Platz fürs Haar ----------
ex, ey, _ = landmarks(rgb0)
ang = float(np.median([math.degrees(math.atan2(ey[b] - ey[a], ex[b] - ex[a])) for a, b in [(33, 263), (133, 362), (61, 291), (234, 454), (127, 356), (70, 300)]]))
cx, cy = float(ex[168]), float(ey[168]) + PAD
def padrot(a, fill, resample):
    a = np.pad(a, ((PAD, 0), (0, 0)) + (((0, 0),) if a.ndim == 3 else ()), constant_values=fill)
    return np.array(Image.fromarray(a).rotate(ang, resample=resample, center=(cx, cy), fillcolor=fill))
rgb = np.array(Image.fromarray(np.pad(rgb0, ((PAD, 0), (0, 0), (0, 0)), constant_values=255)).rotate(ang, resample=Image.BICUBIC, center=(cx, cy), fillcolor=(255, 255, 255)))
person = padrot((person0 * 255).astype(np.uint8), 0, Image.BILINEAR) > 127
valid = padrot(np.full(m0.shape, 255, np.uint8), 0, Image.BILINEAR) > 250
H, W = person.shape
print('roll', round(ang, 2), 'size', W, H)

lx, ly, lz = landmarks(np.where(person[..., None], rgb, 255).astype(np.uint8))
zplane = float(np.mean(lz[[234, 454, 127, 356, 93, 323]]))
lzr = lz - zplane  # Tiefe relativ zur Ohr-Ebene (= Silhouettenebene)
print('zplane', round(zplane, 1), 'nose', round(lzr[1], 1), 'chin', round(lzr[152], 1), 'forehead', round(lzr[10], 1))

# ---------- 3. Haar oben ergänzen (im Original angeschnitten) ----------
cols_v = np.argmax(valid, axis=0)
above = np.arange(H)[:, None] < cols_v[None, :] + 4
hole = above.astype(np.uint8) * 255
# nur aus dem Haar ergänzen: Hintergrund neben dem Kopf (weiß) ebenfalls als "unbekannt" markieren
_src_hole = (above | (~person & (np.arange(H)[:, None] < ly[10]))).astype(np.uint8) * 255
filled = cv2.inpaint(np.ascontiguousarray(rgb), _src_hole, 9, cv2.INPAINT_TELEA).astype(np.float32)
rng = np.random.default_rng(7)
grain = ndi.gaussian_filter(rng.normal(0, 1, (H, W)), 0.7) * 14
grain = (grain + ndi.gaussian_filter1d(rng.normal(0, 1, (H, W)), 2.5, axis=0) * 10)[..., None]
img = np.where(hole[..., None] > 0, np.clip(filled * 0.92 + grain, 0, 255), rgb.astype(np.float32))

# ---------- 4. Kopfsilhouette je Zeile, Ohren herausgelöst ----------
chin_y = float(ly[152]); jaw_y = float(np.mean(ly[[172, 397]]))
_w = {y: (person[y].nonzero()[0].max() - person[y].nonzero()[0].min()) for y in range(int(chin_y) - 40, int(chin_y) + 160) if person[y].any()}
_neck = float(np.median([_w[y] for y in range(int(chin_y) - 30, int(chin_y) + 20) if y in _w]))
y_cut = next(y for y in sorted(_w) if y > chin_y and _w[y] > 1.08 * _neck) + 6  # Halsansatz (= Ursprung des Modells)
# Der Hals läuft darunter noch NECK_EXT px weiter, durch den Kragen ins T-Shirt: so steckt er in der Figur und es
# gibt keine sichtbare Schnittkante. Das Foto liefert dort Hals → Kragen → schwarzes Shirt wie auf dem Bild.
NECK_EXT = 80
y_end = y_cut + NECK_EXT
rows = {}
for y in range(H):
    xs = np.where(person[y])[0]
    if len(xs): rows[y] = (float(xs.min()), float(xs.max()))

def ear_range(k):
    ys_ = [y for y in range(int(ly[70]), int(ly[172]) + 1) if y in rows]
    xs_ = np.array([rows[y][k] for y in ys_])
    base = np.interp(ys_, [ys_[0], ys_[-1]], [xs_[0], xs_[-1]])
    out = (base - xs_) if k == 0 else (xs_ - base)
    flag = np.array(out) > 8
    # längster zusammenhängender Abschnitt = Ohr
    best, cur, start = (0, 0, 0), 0, 0
    for i, f in enumerate(flag):
        if f:
            if cur == 0: start = i
            cur += 1
            if cur > best[0]: best = (cur, start, i)
        else: cur = 0
    return ys_[best[1]] - 5, ys_[best[2]] + 5

skull = {y: list(v) for y, v in rows.items()}
EARS = {}
for k in (0, 1):
    ya, yb = ear_range(k)
    sa = (rows[ya][k] - rows[ya - 12][k]) / 12; sb = (rows[yb + 12][k] - rows[yb][k]) / 12
    xa, xb, L_ = rows[ya][k], rows[yb][k], yb - ya
    for y in range(ya, yb + 1):
        t = (y - ya) / L_
        v = (2*t**3 - 3*t**2 + 1) * xa + (t**3 - 2*t**2 + t) * L_ * sa + (-2*t**3 + 3*t**2) * xb + (t**3 - t**2) * L_ * sb
        skull[y][k] = max(v, rows[y][0]) if k == 0 else min(v, rows[y][1])
    EARS[k] = (ya, yb)
print('ears', EARS, 'cut', y_cut)

# erste Zeile, deren Kopfbreite vollständig im Originalbild liegt; darüber Ellipse
y_v0 = next(y + 4 for y in sorted(rows) if y > PAD - 30 and valid[y, max(int(rows[y][0]) - 12, 0):min(int(rows[y][1]) + 12, W - 1)].all())
ys = np.arange(y_v0, int(ly[10]) + 10)
pts = np.array([(skull[y][0], y) for y in ys] + [(skull[y][1], y) for y in ys], float)
A = np.c_[pts[:, 0] ** 2, pts[:, 1] ** 2, pts[:, 0], pts[:, 1]]
a_, b_, c_, d_ = np.linalg.lstsq(A, np.ones(len(A)), rcond=None)[0]
ecx, ecy = -c_ / (2 * a_), -d_ / (2 * b_)
G = 1 + a_ * ecx ** 2 + b_ * ecy ** 2
ea, eb = math.sqrt(G / a_), math.sqrt(G / b_)
y_top = ecy - eb
print('crown y', round(y_top, 1), 'valid from', y_v0)

def interval(y):
    def ell(y):
        t = (y - ecy) / eb; hw = ea * math.sqrt(max(0.0, 1 - t * t)); return ecx - hw, ecx + hw
    if y < y_v0: return ell(y)
    yi = int(round(y)); xl, xr = skull.get(yi, skull[min(skull, key=lambda r: abs(r - yi))])
    if y < y_v0 + 14:
        w = (y - y_v0) / 14; el = ell(y)
        return el[0] * (1 - w) + xl * w, el[1] * (1 - w) + xr * w
    return float(xl), float(xr)

YS = np.arange(math.ceil(y_top) + 1, y_end + 1)
IV = np.array([interval(y) for y in YS])
# unten kein Ausfransen in die Schultern: Halsbreite begrenzen
_nk = np.array([interval(y) for y in range(int(chin_y) - 10, int(chin_y) + 15)])
_nl, _nr = np.median(_nk[:, 0]), np.median(_nk[:, 1])
_low = YS > chin_y
IV[_low, 0] = np.maximum(IV[_low, 0], _nl); IV[_low, 1] = np.minimum(IV[_low, 1], _nr)
for k in (0, 1):
    IV[:, k] = ndi.gaussian_filter1d(ndi.median_filter(IV[:, k], 9), 9.0, mode="nearest")  # sehr glatte Kontur: jede Schwankung der Steigung wird an den steilen Seiten zu einem Streifen
IV[:, 0] += 1.5; IV[:, 1] -= 1.5
def skull_at(y, k): return float(np.interp(y, YS, IV[:, k]))

# Raster für Tiefenfelder und Texturausschnitt (inkl. Ohren)
raw_l = min(rows[y][0] for y in range(int(YS[0]) if YS[0] in rows else y_v0, y_cut + 1) if y in rows)
raw_r = max(rows[y][1] for y in range(int(YS[0]) if YS[0] in rows else y_v0, y_cut + 1) if y in rows)
Y0 = int(math.floor(y_top)) - 6; X0 = int(min(IV[:, 0].min(), raw_l)) - 8; X1 = int(max(IV[:, 1].max(), raw_r)) + 8; Y1 = y_end + 6
gh, gw = Y1 - Y0 + 1, X1 - X0 + 1
S = np.zeros((gh, gw), bool)
for (y, (xl, xr)) in zip(YS, IV):
    S[y - Y0, max(0, int(math.ceil(xl)) - X0):int(math.floor(xr)) - X0 + 1] = True

# ---------- 5. Gesichtsrelief ----------
oval = [(lx[i] - X0, ly[i] - Y0) for i in OVAL]
Fimg = Image.new('L', (gw, gh), 0); ImageDraw.Draw(Fimg).polygon(oval, fill=255)
F = (np.array(Fimg) > 127) & S
# Glatte Fläche durch die 478 Punkte (Thin-Plate-Spline mit leichter Glättung): keine Knicke entlang der
# Landmark-Dreiecke, die im Streiflicht der Bühne als Streifen auf den Wangen sichtbar würden
TPS_SMOOTH = 8.0  # Glättung der Gesichtsfläche (0 = exakt durch die Punkte)
interp = RBFInterpolator(np.c_[lx - X0, ly - Y0], lzr, kernel='thin_plate_spline', smoothing=TPS_SMOOTH)
gy, gx = np.mgrid[0:gh, 0:gw]
zF = interp(np.c_[gx[F], gy[F]]); okF = ~np.isnan(zF)
Fz = np.full((gh, gw), np.nan); Fz[np.where(F)[0][okF], np.where(F)[1][okF]] = np.maximum(zF[okF], 0)
F = ~np.isnan(Fz)

# ---------- 6. Poisson-Aufblasen (s = z², ∇²s = -4k²) ----------
def k_of_y(y_abs, k_skull, k_neck):
    t = smooth01((y_abs - jaw_y) / max(1.0, chin_y + 20 - jaw_y))
    return k_skull * (1 - t) + k_neck * t

def inflate(S, fixed_mask, fixed_val, k_skull, k_neck, step=2):
    Sg = S[::step, ::step]; fm = fixed_mask[::step, ::step]; fv = fixed_val[::step, ::step]
    hh, ww = Sg.shape
    unk = Sg & ~fm
    idx = -np.ones((hh, ww), int); idx[unk] = np.arange(unk.sum())
    N = int(unk.sum()); Amat = lil_matrix((N, N)); b = np.zeros(N)
    yy, xx = np.where(unk)
    kk = k_of_y(yy * step + Y0, k_skull, k_neck)
    for n, (y, x) in enumerate(zip(yy, xx)):
        deg = 0
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            y2, x2 = y + dy, x + dx
            if y2 >= hh or y2 * step + Y0 > y_end: continue  # unten offen: Hals geht in den Körper
            deg += 1
            if 0 <= y2 < hh and 0 <= x2 < ww and unk[y2, x2]: Amat[n, idx[y2, x2]] = 1
            elif 0 <= y2 < hh and 0 <= x2 < ww and fm[y2, x2]: b[n] -= fv[y2, x2]
        Amat[n, n] = -deg
        b[n] -= 4 * kk[n] ** 2 * step * step
    s = spsolve(csr_matrix(Amat), b)
    out = np.zeros((hh, ww)); out[unk] = s; out[fm & Sg] = fv[fm & Sg]
    out = np.sqrt(np.maximum(out, 0))
    zf = ndi.zoom(out, step, order=1)[:S.shape[0], :S.shape[1]]
    return np.pad(zf, ((0, max(0, S.shape[0] - zf.shape[0])), (0, max(0, S.shape[1] - zf.shape[1]))), mode='edge')

zFront = inflate(S, F, np.where(F, np.nan_to_num(Fz) ** 2, 0.0), K_SKULL_FRONT, K_NECK_FRONT)
zFront[F] = Fz[F]
# Übergang Gesicht → Stirn/Haar/Hals weich (sonst Kante am Haaransatz)
_seam_w = ndi.gaussian_filter((ndi.binary_dilation(F, iterations=10) & ~ndi.binary_erosion(F, iterations=10)).astype(float), 3.0)
zFront = zFront * (1 - _seam_w) + ndi.gaussian_filter(zFront, 4.0) * _seam_w
# Nasenflügel und Nasenlöcher: dort ist das Relief sehr steil, die dunkle Falte würde über die Wände gezogen
# (sieht von schräg aus wie ein zweiter Schnurrbart). Relief dort weich machen, Nasenspitze bleibt.
NOSE_BASE = [2, 97, 326, 98, 327, 64, 294, 240, 460, 75, 305, 79, 309, 166, 392, 99, 328, 60, 290, 20, 250, 59, 289, 219, 439, 218, 438, 237, 457, 44, 274, 125, 354, 141, 370, 94, 19, 48, 278, 115, 344, 129, 358]
_nb = Image.new('L', (gw, gh), 0)
_nbh = cv2.convexHull(np.array([[lx[i] - X0, ly[i] - Y0] for i in NOSE_BASE], np.float32)).reshape(-1, 2)
ImageDraw.Draw(_nb).polygon([tuple(p) for p in _nbh], fill=255)
_nbw = ndi.gaussian_filter((np.array(_nb) > 127).astype(float), 4.0)
zFront = zFront * (1 - _nbw) + ndi.gaussian_filter(zFront, 7.5) * _nbw
# Seitliche Flanken (Wange → Ohr, Schläfen, Kiefer): dort fällt die Tiefe steil zur Silhouette ab, kleine
# Unruhen entlang der Kante werden zu Wellen. Entlang der Kante (vertikal) glätten, Profil quer dazu bleibt.
def _masked_blur_y(Z, M, sigma):
    num = ndi.gaussian_filter1d(Z * M, sigma, axis=0); den = ndi.gaussian_filter1d(M.astype(float), sigma, axis=0)
    return np.where(den > 1e-3, num / np.maximum(den, 1e-3), Z)
_edge_d = ndi.distance_transform_edt(S)
_fc = Image.new('L', (gw, gh), 0)
_fch = cv2.convexHull(np.array([[lx[i] - X0, ly[i] - Y0] for i in [33, 133, 362, 263, 70, 300, 168, 1, 4, 61, 291, 0, 17, 152, 98, 327]], np.float32)).reshape(-1, 2)
ImageDraw.Draw(_fc).polygon([tuple(p) for p in _fch], fill=255)
_face_core = ndi.gaussian_filter((np.array(_fc) > 127).astype(float), 6.0)
_rows_face = smooth01((np.arange(gh)[:, None] + Y0 - (ly[10] - 10)) / 30.0)  # erst ab der Stirn, nicht am Scheitel
_wl = (smooth01(1 - _edge_d / 55.0) * (1 - _face_core) * S * _rows_face)
for _sig in (7.0, 4.0):
    zFront = zFront * (1 - _wl) + _masked_blur_y(zFront, S, _sig) * _wl
# außerhalb des Gesichts (Haar, Schläfen, Hals) gleichmäßig in 2D glätten: keine Rillen aus dem Poisson-Raster
_Sf0 = S.astype(float)
_zs2 = ndi.gaussian_filter(zFront * _Sf0, 3.5) / np.maximum(ndi.gaussian_filter(_Sf0, 3.5), 1e-3)
_wo = (1 - ndi.gaussian_filter((np.array(_fc) > 127).astype(float), 10.0)) * _Sf0
zFront = zFront * (1 - _wo) + _zs2 * _wo
zFront[~S] = 0
zBack = inflate(S, np.zeros_like(S), np.zeros_like(S, float), K_SKULL_BACK, K_NECK_BACK)
# Hinterkopf ist eine glatte Kuppel: leichte Glättung (maskiert, damit der Rand nicht nach innen gezogen wird)
_Sf = S.astype(float)
zBack = np.where(S, ndi.gaussian_filter(zBack * _Sf, 3.5) / np.maximum(ndi.gaussian_filter(_Sf, 3.5), 1e-3), 0)
zBack[~S] = 0
print('front max', round(zFront.max(), 1), 'back max', round(zBack.max(), 1))

# ---------- 7. Farben: Haar oben, Fade an den Seiten, Haut am Hals ----------
def mean_color(sel):
    return img[sel].reshape(-1, 3).mean(axis=0)
lum = img.mean(axis=2)
yy_, xx_ = np.mgrid[0:H, 0:W]
hair_sel = person & (yy_ > y_v0) & (yy_ < ly[10] - 25) & (np.abs(xx_ - ecx) < 90) & (lum < 110)
# Haarfarbe = Median der dunkleren Hälfte (einzelne helle Strähnen/Glanz nicht mitzählen)
_hl = lum[hair_sel]; C_hair = np.full(3, float(np.percentile(_hl, 22)))  # dunkler Kern des Haars, ohne Glanz
ya_ears = min(EARS[0][0], EARS[1][0]); yb_ears = max(EARS[0][1], EARS[1][1])
fade_sel = np.zeros((H, W), bool); neck_sel = np.zeros((H, W), bool)
for y in range(ya_ears - 45, ya_ears - 8):
    l, r = skull_at(y, 0), skull_at(y, 1); fade_sel[y, int(l) + 3:int(l) + 14] = True; fade_sel[y, int(r) - 14:int(r) - 3] = True
for y in range(y_cut - 35, y_cut - 6):
    l, r = skull_at(y, 0), skull_at(y, 1); neck_sel[y, int(l) + 4:int(l) + 16] = True; neck_sel[y, int(r) - 16:int(r) - 4] = True
C_fade = mean_color(fade_sel & person); C_neck = mean_color(neck_sel & person)
_shirt = person & (yy_ > y_cut + 105) & (yy_ < y_cut + 145) & (np.abs(xx_ - ecx) < 70)  # Shirt unter dem Kragen
C_shirt = np.full(3, float(np.median(lum[_shirt]))) if _shirt.any() else np.full(3, 22.0)
print('colors hair', C_hair.round(), 'fade', C_fade.round(), 'neck', C_neck.round(), 'shirt', C_shirt.round())

def back_color(y):
    """Farbe der Kopfseiten/des Hinterkopfs in Zeile y (sRGB 0..255)."""
    t1 = smooth01((y - (ya_ears - 45)) / 45.0)          # Haar → Fade
    t2 = smooth01((y - (yb_ears - 10)) / 45.0)          # Fade → Hals
    t3 = smooth01((y - (y_cut + 35)) / 30.0)             # Hals → T-Shirt (Kragen hinten sitzt höher als vorn)
    c = C_hair * (1 - t1) + C_fade * t1
    c = c * (1 - t2) + C_neck * t2
    return c * (1 - t3) + C_shirt * t3

# Fotorand ringsum (auch am Scheitel) in die Seitenfarbe überblenden: nahtloser Übergang nach hinten
_dist = ndi.distance_transform_edt(S)
_wb = (smooth01(1 - _dist / BAND) * 0.9 * S)[..., None]
# Seitenfarbe je Zeile aus dem Foto direkt innerhalb der Kante (vor dem Überblenden gemessen), vertikal geglättet:
# so ist der Übergang Foto → Kopfseite unsichtbar, egal ob dort Haar, Fade oder Hals ist.
_side = np.zeros((gh, 3))
for _r in range(gh):
    y = _r + Y0
    if y < 0 or y >= H: continue
    row = []
    for k in (0, 1):
        e = skull_at(min(max(y, YS[0]), YS[-1]), k)
        xs = [int(round(e + d)) if k == 0 else int(round(e - d)) for d in range(BAND + 1, BAND + 10)]
        row += [img[y, x] for x in xs if 0 <= x < W and person[y, x]]
    _side[_r] = np.median(row, axis=0) if row else back_color(y)
_side = ndi.gaussian_filter1d(_side, 8.0, axis=0)
def side_color(y): return _side[int(np.clip(round(y) - Y0, 0, gh - 1))]
_bc = _side[:, None, :]
img[Y0:Y0 + gh, X0:X0 + gw] = img[Y0:Y0 + gh, X0:X0 + gw] * (1 - _wb) + _bc * _wb

# Steile Flanken (Wange zum Ohr, Schläfen) werden stark gedehnt: dort vertikal weichzeichnen, sonst Streifen
# Maß der Dehnung = sqrt(1 + (dz/dx)²). Augen, Nase und Mund bleiben scharf.
_sl = np.abs(np.gradient(ndi.gaussian_filter(zFront, 1.5), axis=1))
_stretch = np.sqrt(1 + _sl ** 2)
_core_ids = [33, 133, 362, 263, 70, 300, 105, 334, 168, 6, 1, 4, 5, 195, 197, 61, 291, 0, 17]
_core_img = Image.new('L', (gw, gh), 0)
_hull = cv2.convexHull(np.array([[lx[i] - X0, ly[i] - Y0] for i in _core_ids], np.float32)).reshape(-1, 2)
ImageDraw.Draw(_core_img).polygon([tuple(p) for p in _hull], fill=255)
_core = ndi.binary_dilation(np.array(_core_img) > 127, iterations=6)
_steep = smooth01((_stretch - 1.45) / 1.6) * (S & ~_core)
_steep = ndi.gaussian_filter(_steep.astype(float), 2.5)
_crop = img[Y0:Y0 + gh, X0:X0 + gw]
_b1 = ndi.gaussian_filter1d(_crop, 3.0, axis=0); _b2 = ndi.gaussian_filter1d(_crop, 7.0, axis=0)
_mix = smooth01((_stretch - 2.5) / 2.0)[..., None]
_blur = _b1 * (1 - _mix) + _b2 * _mix
_out = _crop * (1 - _steep[..., None]) + _blur * _steep[..., None]
# sehr flach angeschnittene Flächen (> ~65° zur Blickrichtung): nur noch der weiche Grundton, keine Linien
_low = ndi.gaussian_filter(_crop, (6, 6, 0))
_w2 = ndi.gaussian_filter((smooth01((_stretch - 2.1) / 1.2) * (S & ~_core)).astype(float), 2.0)[..., None]
img[Y0:Y0 + gh, X0:X0 + gw] = _out * (1 - _w2) + _low * _w2

# Spitzlichter sanft zusammendrücken (Knie bei 175): die Stirn überstrahlt im Spot sonst und erzeugt Glow
_lum = img.mean(axis=2, keepdims=True)
_knee = 175.0
_lum2 = np.where(_lum > _knee, _knee + (_lum - _knee) * 0.45, _lum)
img = img * (_lum2 / np.maximum(_lum, 1e-3))

# ---------- 8. Textur ----------
# Füllfarbe außerhalb der Person aus dem Inneren holen (4 px Abstand): der Freistellrand ist etwas heller und gäbe
# sonst eine graue Linie ums dunkle Haar
known = ndi.binary_erosion(person, iterations=4) | (np.arange(H)[:, None] < cols_v[None, :] + 3)
_, (iy, ix) = ndi.distance_transform_edt(~known, return_indices=True)
tex = img[iy, ix]
TX0, TY0 = X0 - 4, Y0 - 4; TW, TH = gw + 8, gh + 8
crop = np.clip(tex[max(TY0, 0):TY0 + TH, TX0:TX0 + TW], 0, 255).astype(np.uint8)
if TY0 < 0: crop = np.pad(crop, ((-TY0, 0), (0, 0), (0, 0)), mode='edge')
TEXW = 512; TEXH = int(round(TEXW * TH / TW / 4)) * 4
ta = np.array(Image.fromarray(crop).resize((TEXW, TEXH), Image.LANCZOS))
ta[:24, :24] = 255  # weißes Feld: dort holen Hinterkopf und Ohrrückseiten ihre Farbe aus den Vertexfarben
Image.fromarray(ta).save(OUT + '-tex.png')
Image.fromarray(ta).save(OUT + '-tex.webp', quality=90, method=6)
# glTF-Konvention: UV (0,0) = linke obere Bildecke (im Code: Textur mit flipY = false laden)
WHITE_UV = (10 / TEXW, 10 / TEXH)
def tex_uv(x, y): return ((x - TX0) / TW, (y - TY0) / TH)

# ---------- 9. Mesh ----------
pos, uv, col, tris, nrm_group = [], [], [], [], []
def vert(p, t, c):
    pos.append(p); uv.append(t); col.append(c); return len(pos) - 1
def bil(Z, x, y): return float(ndi.map_coordinates(Z, [[y - Y0], [x - X0]], order=1, mode='nearest')[0])

NC, ROW_STEP = 60, 4.0  # Spalten je Zeile, Zeilenabstand in Foto-Pixeln
ry = list(np.arange(YS[0], y_end, ROW_STEP)) + [float(y_end)]
u_cols = -np.cos(np.pi * np.arange(NC + 1) / NC)
xl_f = np.interp(ry, YS, IV[:, 0]); xr_f = np.interp(ry, YS, IV[:, 1])
front_id = np.zeros((len(ry), NC + 1), int); back_id = np.zeros((len(ry), NC + 1), int)
WHITE = (255, 255, 255)
# Am Rand (|u| > EDGE_U0) folgt die Tiefe je Zeile einem runden Profil zur Silhouette (senkrechte Tangente, gleich
# für Gesicht und Hinterkopf). Das Tiefenfeld selbst ist dort treppig (Pixelraster der Silhouette) → sonst Falte/Rillen.
EDGE_U0, EDGE_U1 = 0.82, 0.92
# Startwerte des Randprofils je Zeile und Seite, über die Zeilen geglättet (sonst waagrechte Streifen an den Seiten)
_Z0 = {}
for _name, _Z in (('f', zFront), ('b', zBack)):
    for _sgn in (-1, 1):
        _v = np.array([bil(_Z, (xl + xr) / 2 + _sgn * EDGE_U0 * max((xr - xl) / 2, 0.6), y) for y, xl, xr in zip(ry, xl_f, xr_f)])
        _Z0[(_name, _sgn)] = ndi.gaussian_filter1d(_v, 2.0, mode='nearest')
_row_of = {}
def depth_at(Z, y, xc, hw, u):
    zf = bil(Z, xc + u * hw, y)
    au = abs(u)
    if au <= EDGE_U0: return zf
    z0 = _Z0[('f' if Z is zFront else 'b', 1 if u > 0 else -1)][_row_of[y]]
    z_an = z0 * math.sqrt(max(0.0, (1 - au * au) / (1 - EDGE_U0 * EDGE_U0)))
    t = smooth01((au - EDGE_U0) / (EDGE_U1 - EDGE_U0))
    return zf * (1 - t) + z_an * t
for j, (y, xl, xr) in enumerate(zip(ry, xl_f, xr_f)):
    xc, hw = (xl + xr) / 2, max((xr - xl) / 2, 0.6)
    _row_of[y] = j
    bc, sc = np.array(back_color(y)), np.array(side_color(y))
    for i, u in enumerate(u_cols):
        x = xc + u * hw
        edge = i == 0 or i == NC
        front_id[j, i] = vert((x, y, 0.0 if edge else depth_at(zFront, y, xc, hw, u)), tex_uv(x, y), WHITE)
        if edge: back_id[j, i] = front_id[j, i]  # gemeinsame Kante (für Normalen), wird unten dupliziert
        else:
            noise = 1 + 0.05 * math.sin(x * 0.9 + y * 1.7) * math.sin(y * 0.6 - x * 0.4)
            wb = smooth01((1 - abs(u)) / 0.5)  # an der Silhouette Seitenfarbe, zur Mitte des Hinterkopfs hin Haar/Fade/Hals
            back_id[j, i] = vert((x, y, -depth_at(zBack, y, xc, hw, u)), WHITE_UV, tuple((sc * (1 - wb) + bc * wb) * noise))
head_f, head_b = [], []
for j in range(len(ry) - 1):
    for i in range(NC):
        a, b, c, d = front_id[j, i], front_id[j, i + 1], front_id[j + 1, i], front_id[j + 1, i + 1]
        head_f += [(a, c, b), (b, c, d)]
        a, b, c, d = back_id[j, i], back_id[j, i + 1], back_id[j + 1, i], back_id[j + 1, i + 1]
        head_b += [(a, b, c), (b, d, c)]
# Deckel unten (steckt im T-Shirt)
j = len(ry) - 1; xcb = (xl_f[j] + xr_f[j]) / 2; yb = ry[j]
ctr = vert((xcb, yb, (bil(zFront, xcb, yb) - bil(zBack, xcb, yb)) / 2), WHITE_UV, (18, 18, 18))
ring = list(front_id[j]) + [v for v in back_id[j][::-1] if v >= 0]
cap = [(ring[k], ring[k + 1], ctr) for k in range(len(ring) - 1)]
# Scheitel schließen: die oberste Zeile ist noch einige Zentimeter breit
xct = (xl_f[0] + xr_f[0]) / 2
z_pole = (max(pos[v][2] for v in front_id[0]) + min(pos[v][2] for v in back_id[0] if v >= 0)) / 2
pole = vert((xct, float(y_top), z_pole), tex_uv(xct, float(y_top)), WHITE)
top_f = [(front_id[0, i], front_id[0, i + 1], pole) for i in range(NC)]
top_b = [(back_id[0, i], back_id[0, i + 1], pole) for i in range(NC)]

# Ohren: eigene Flächen außerhalb der Schädelkontur, nach außen hin nach hinten geneigt
ear_f, ear_b = [], []
ESTEP = 2
for k in (0, 1):
    ya, yb_ = EARS[k]
    gy_ = np.arange(ya - 2, yb_ + 3, ESTEP)
    xmin = min(rows[y][0] for y in range(ya, yb_ + 1)) - 2 if k == 0 else None
    xmax = max(rows[y][1] for y in range(ya, yb_ + 1)) + 2 if k == 1 else None
    def inside(x, y):
        yi = int(round(y)); s = skull_at(y, k)
        if not (0 <= yi < H and 0 <= int(round(x)) < W and person[yi, int(round(x))]): return False
        return x <= s + 5 if k == 0 else x >= s - 5
    if k == 0: gx_ = np.arange(xmin, max(skull_at(y, 0) for y in gy_) + 6, ESTEP)
    else: gx_ = np.arange(min(skull_at(y, 1) for y in gy_) - 6, xmax, ESTEP)
    ids_f, ids_b = {}, {}
    ear_rgb = []
    for y in gy_:
        for x in gx_:
            if inside(x, y): ear_rgb.append(img[int(round(y)), int(round(x))])
    ear_back = np.mean(ear_rgb, axis=0) * 0.62 if ear_rgb else C_fade
    for yi_, y in enumerate(gy_):
        for xi_, x in enumerate(gx_):
            if not inside(x, y): continue
            s = skull_at(y, k); dist = (s - x) if k == 0 else (x - s)  # >0 außerhalb des Schädels
            z = 2.0 - EAR_K * max(0.0, dist) - 0.004 * max(0.0, dist) ** 2
            ids_f[(yi_, xi_)] = vert((x, y, z), tex_uv(x, y), WHITE)
            ids_b[(yi_, xi_)] = vert((x, y, z), WHITE_UV, tuple(ear_back))
    for yi_ in range(len(gy_) - 1):
        for xi_ in range(len(gx_) - 1):
            # Ecken im Umlaufsinn a(oben links) → c(unten links) → d(unten rechts) → b(oben rechts)
            ring_q = [(yi_, xi_), (yi_ + 1, xi_), (yi_ + 1, xi_ + 1), (yi_, xi_ + 1)]
            have = [c in ids_f for c in ring_q]
            if all(have):
                a, c, d, b = ring_q
                tf = [(a, c, b), (b, c, d)]
            elif sum(have) == 3:  # Randzelle: ein Dreieck statt Treppenstufe
                tf = [tuple(c for c, h in zip(ring_q, have) if h)]
            else:
                continue
            for t in tf:
                ear_f.append(tuple(ids_f[c] for c in t))
                ear_b.append(tuple(ids_b[c] for c in (t[0], t[2], t[1])))

P = np.array(pos, float)
PW = np.c_[P[:, 0], -P[:, 1], P[:, 2]]  # Bild (y unten) → Welt (y oben)

def tri_normals(T):
    T = np.array(T); return np.cross(PW[T[:, 1]] - PW[T[:, 0]], PW[T[:, 2]] - PW[T[:, 0]])
# Deckel nach unten, Scheitel nach oben ausrichten
if tri_normals(cap)[:, 1].mean() > 0: cap = [(a, c, b) for (a, b, c) in cap]
if tri_normals(top_f)[:, 1].mean() < 0: top_f = [(a, c, b) for (a, b, c) in top_f]
if tri_normals(top_b)[:, 1].mean() < 0: top_b = [(a, c, b) for (a, b, c) in top_b]
assert tri_normals(head_f)[:, 2].mean() > 0 and tri_normals(head_b)[:, 2].mean() < 0

def vnormals(T, n=None):
    T = np.array(T); n = np.zeros_like(PW) if n is None else n
    fn = tri_normals(T)
    for k in range(3): np.add.at(n, T[:, k], fn)
    return n
NRM = vnormals(head_f + head_b + cap + top_f + top_b)
NRM = vnormals(ear_f, NRM); NRM = vnormals(ear_b, NRM)
NRM /= np.maximum(np.linalg.norm(NRM, axis=1, keepdims=True), 1e-9)

# Kantenvertices des Kopfes für die Rückseite duplizieren (eigene Farbe, gleiche Normale)
P2, N2, UV2, C2 = list(PW), list(NRM), list(uv), [tuple(c) for c in col]
edge_set = set(front_id[:, 0].tolist()) | set(front_id[:, -1].tolist()) | {pole}
dup = {}
def back_ref(v):
    if v not in edge_set: return v
    if v not in dup:
        dup[v] = len(P2); P2.append(PW[v]); N2.append(NRM[v]); UV2.append(WHITE_UV); C2.append(tuple(side_color(P[v, 1]) if v != pole else back_color(P[v, 1])))
    return dup[v]
head_b2 = [tuple(back_ref(v) for v in t) for t in head_b]
# Deckel unten: alle Randpunkte bekommen eigene, dunkle Kopien (keine Foto-UVs im Deckel)
front_set = set(front_id.ravel().tolist())
cap_dup = {}
def cap_ref(v):
    if v not in front_set: return back_ref(v)
    if v not in cap_dup:
        cap_dup[v] = len(P2); P2.append(PW[v]); N2.append(NRM[v]); UV2.append(WHITE_UV); C2.append((18, 18, 18))
    return cap_dup[v]
cap2 = [tuple(cap_ref(v) for v in t) for t in cap]
top_b2 = [tuple(back_ref(v) for v in t) for t in top_b]
TRIS = head_f + top_f + head_b2 + top_b2 + cap2 + ear_f + ear_b

P2 = np.array(P2, float); N2 = np.array(N2, float); UV2 = np.array(UV2, float); C2 = np.array(C2, float)
# Vertexfarben sind in glTF linear
c = np.clip(C2 / 255.0, 0, 1)
C2lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4) * 255

# Ursprung: Mitte des Halsschnitts; Einheit Meter (Maßstab über den Augenabstand)
EYE_CM = 8.8  # äußere Augenwinkel (Landmarks 33/263) – typischer Erwachsenenwert, passt zu diesem Foto
PXM = EYE_CM / 100 / math.hypot(lx[263] - lx[33], ly[263] - ly[33])
origin = np.array([xcb, -float(y_cut), 0.0])
P2 = (P2 - origin) * PXM
print('verts', len(P2), 'tris', len(TRIS), 'ear tris', len(ear_f), 'height m', round(-(y_top - y_cut) * PXM, 3))
def lm3(i): return ((np.array([lx[i], -ly[i], lzr[i]]) - origin) * PXM).round(4).tolist()
meta = {'crown': (np.array([ecx - xcb, -(y_top - y_cut), 0]) * PXM).round(4).tolist(), 'chin': lm3(152), 'nose': lm3(1),
        'earL': lm3(234), 'earR': lm3(454), 'eyeL': lm3(33), 'eyeR': lm3(263), 'tex': [TEXW, TEXH]}
json.dump(meta, open(OUT + '-meta.json', 'w'), indent=1)

# ---------- 10. GLB ----------
def glb(path, P, N, UV, C, T):
    T = np.array(T, np.uint32 if len(P) > 65535 else np.uint16).ravel()
    bufs = [P.astype(np.float32).tobytes(), N.astype(np.float32).tobytes(), UV.astype(np.float32).tobytes(),
            np.c_[np.round(C), np.full(len(C), 255)].astype(np.uint8).tobytes(), T.tobytes()]
    views, bin_ = [], b''
    for bb in bufs:
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(bb)}); bin_ += bb + b'\0' * ((4 - len(bb) % 4) % 4)
    acc = [
        {'bufferView': 0, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': P.min(0).tolist(), 'max': P.max(0).tolist()},
        {'bufferView': 1, 'componentType': 5126, 'count': len(P), 'type': 'VEC3'},
        {'bufferView': 2, 'componentType': 5126, 'count': len(P), 'type': 'VEC2'},
        {'bufferView': 3, 'componentType': 5121, 'normalized': True, 'count': len(P), 'type': 'VEC4'},
        {'bufferView': 4, 'componentType': 5125 if T.dtype == np.uint32 else 5123, 'count': len(T), 'type': 'SCALAR'}]
    js = {'asset': {'version': '2.0', 'generator': 'idB head builder'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
          'nodes': [{'name': 'JomaHead', 'mesh': 0}],
          'meshes': [{'name': 'JomaHead', 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2, 'COLOR_0': 3}, 'indices': 4}]}],
          'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    jb = json.dumps(js).encode(); jb += b' ' * ((4 - len(jb) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_)))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)
glb(OUT + '.glb', P2, N2, UV2, C2lin, TRIS)
Image.fromarray(np.clip(zFront / max(zFront.max(), 1) * 255, 0, 255).astype(np.uint8)).save(OUT + '-zfront.png')
# Schummerung (Licht von oben vorn) zur Kontrolle von Wellen im Relief
_gy, _gx = np.gradient(zFront)
_n = np.dstack([-_gx, -_gy, np.ones_like(zFront)]); _n /= np.linalg.norm(_n, axis=2, keepdims=True)
_l = np.array([0.0, -0.8, 0.6]); _l /= np.linalg.norm(_l)
Image.fromarray((np.clip((_n @ _l), 0, 1) * 255 * S).astype(np.uint8)).save(OUT + '-shade.png')
print('ok')

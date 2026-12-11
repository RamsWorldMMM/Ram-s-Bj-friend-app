"""Builds the YOLO training set for the card reader.

Sources
  practice  screenshots of the practice game with exact corner boxes (gen_practice.mjs)
  real      real card photos (one upright face per card) laid out on tables here,
            corner boxes found once per face with the current reader

Each source picture becomes a few training samples the way the live page sees a
table: a crop around some cards, as if filmed by a phone (tilt, blur, noise,
light; and for a laptop screen, moire and pixel grid), scaled so the corner
indices are 12-50 px in the 640 px input.

  python build_ds.py REPO PRACTICE_LABELS FACES_DIR OUT_DIR --real N --per K --seed S --split train|val
"""
import argparse, json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

ap = argparse.ArgumentParser()
ap.add_argument('repo'); ap.add_argument('practice'); ap.add_argument('faces'); ap.add_argument('out')
ap.add_argument('--real', type=int, default=800); ap.add_argument('--per', type=int, default=2)
ap.add_argument('--seed', type=int, default=1); ap.add_argument('--split', default='train')
ap.add_argument('--practice-limit', type=int, default=0)
a = ap.parse_args()
rng = random.Random(a.seed); nrng = np.random.default_rng(a.seed)
sys.path.insert(0, os.path.join(a.repo, 'scripts'))
from read_video import CLASSES, session, read_crop, nms
IDX = {c: i for i, c in enumerate(CLASSES)}
os.makedirs(f'{a.out}/images/{a.split}', exist_ok=True); os.makedirs(f'{a.out}/labels/{a.split}', exist_ok=True)

# ------------------------------------------------------------------ geometry

def homography(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y, -u], [0, 0, 0, x, y, 1, -v * x, -v * y, -v]]
    _, _, vt = np.linalg.svd(np.array(A, float)); H = vt[-1].reshape(3, 3); return H / H[2, 2]

def apply_h(H, pts):
    p = np.c_[np.asarray(pts, float), np.ones(len(pts))] @ H.T; return p[:, :2] / p[:, 2:3]

def warp(img, H, size, fill):
    Hi = np.linalg.inv(H); c = Hi.flatten()[:8] / Hi[2, 2]
    return img.transform(size, Image.PERSPECTIVE, tuple(c), Image.BILINEAR, fillcolor=fill)

# ------------------------------------------------------------- camera effects

def camera(img, screen):
    img = ImageEnhance.Brightness(img).enhance(rng.uniform(0.65, 1.3))
    img = ImageEnhance.Contrast(img).enhance(rng.uniform(0.7, 1.25))
    img = ImageEnhance.Color(img).enhance(rng.uniform(0.6, 1.3))
    arr = np.asarray(img, np.float32)
    arr *= np.array([rng.uniform(0.88, 1.12) for _ in range(3)], np.float32)          # white balance
    h, w = arr.shape[:2]
    if screen:
        if rng.random() < 0.7:                                                           # moire
            yy, xx = np.mgrid[0:h, 0:w]; ang = rng.uniform(0, math.pi); f = rng.uniform(0.15, 0.9)
            arr += (rng.uniform(3, 16) * np.sin(f * (xx * math.cos(ang) + yy * math.sin(ang))))[..., None]
        if rng.random() < 0.4:                                                           # pixel grid
            p = rng.choice([2, 3, 4]); arr[::p, :, :] *= rng.uniform(0.82, 0.95); arr[:, ::p, :] *= rng.uniform(0.85, 0.97)
    if rng.random() < 0.35:                                                              # glare
        yy, xx = np.mgrid[0:h, 0:w]; cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(0.15, 0.6) * max(w, h)
        arr += (rng.uniform(30, 110) * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r)))[..., None]
    arr += nrng.normal(0, rng.uniform(1, 9), arr.shape).astype(np.float32)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    if rng.random() < 0.6: img = img.filter(ImageFilter.GaussianBlur(rng.uniform(0.2, 1.4)))
    if rng.random() < 0.15:                                                              # motion blur
        k = rng.choice([3, 5]); img = img.filter(ImageFilter.BoxBlur(k / 3))
    return img

def save(img, boxes, tag):
    """boxes: [(code, x0, y0, x1, y1)] in img pixels. JPEG-compressed like a camera stream."""
    W, H = img.size; s = 640 / max(W, H)
    if abs(s - 1) > 1e-3: img = img.resize((round(W * s), round(H * s)), Image.BILINEAR); boxes = [(c, x0 * s, y0 * s, x1 * s, y1 * s) for c, x0, y0, x1, y1 in boxes]
    W, H = img.size
    lines = []
    for c, x0, y0, x1, y1 in boxes:
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
        if x1 - x0 < 3 or y1 - y0 < 4: continue
        lines.append(f"{IDX[c]} {(x0 + x1) / 2 / W:.6f} {(y0 + y1) / 2 / H:.6f} {(x1 - x0) / W:.6f} {(y1 - y0) / H:.6f}")
    if not lines: return False
    f = f"{a.out}/images/{a.split}/{tag}.jpg"
    img.save(f, quality=rng.randint(45, 92))
    open(f"{a.out}/labels/{a.split}/{tag}.txt", 'w').write('\n'.join(lines) + '\n')
    return True

def sample(img, boxes, tag, screen):
    """A crop around some labelled corners, tilted as a phone would see it."""
    hs = sorted(b[4] - b[2] for b in boxes); med = hs[len(hs) // 2]
    target = rng.uniform(14, 48)                                   # corner height in the 640 input
    side = min(max(img.size), 640 * med / target)
    side = max(side, med * 6)
    b = rng.choice(boxes); cx = (b[1] + b[3]) / 2 + rng.uniform(-0.4, 0.4) * side; cy = (b[2] + b[4]) / 2 + rng.uniform(-0.4, 0.4) * side
    asp = rng.choice([1.0, 1.0, 16 / 9, 4 / 3, 0.75])
    cw, ch = (side, side / asp) if asp >= 1 else (side * asp, side)
    x0, y0 = cx - cw / 2, cy - ch / 2
    j = 0.10 * min(cw, ch)
    src = [(x0 + rng.uniform(-j, j), y0 + rng.uniform(-j, j)), (x0 + cw + rng.uniform(-j, j), y0 + rng.uniform(-j, j)),
           (x0 + cw + rng.uniform(-j, j), y0 + ch + rng.uniform(-j, j)), (x0 + rng.uniform(-j, j), y0 + ch + rng.uniform(-j, j))]
    out_w, out_h = (640, round(640 / asp)) if asp >= 1 else (round(640 * asp), 640)
    H = homography(src, [(0, 0), (out_w, 0), (out_w, out_h), (0, out_h)])
    fill = tuple(int(v) for v in np.asarray(img.resize((1, 1))).reshape(-1)[:3])
    crop = warp(img, H, (out_w, out_h), fill)
    nb = []
    for c, bx0, by0, bx1, by1 in boxes:
        q = apply_h(H, [(bx0, by0), (bx1, by0), (bx1, by1), (bx0, by1)])
        qx0, qy0, qx1, qy1 = q[:, 0].min(), q[:, 1].min(), q[:, 0].max(), q[:, 1].max()
        area = (qx1 - qx0) * (qy1 - qy0)
        vis = max(0, min(out_w, qx1) - max(0, qx0)) * max(0, min(out_h, qy1) - max(0, qy0))
        if area <= 0 or vis / area < 0.6: continue
        nb.append((c, qx0, qy0, qx1, qy1))
    if not nb: return False
    return save(camera(crop, screen), nb, tag)

# ------------------------------------------------------------------- practice

count = {'practice': 0, 'real': 0}
rows = [json.loads(l) for l in open(a.practice)] if a.practice != '-' else []
if a.practice_limit: rows = rows[:a.practice_limit]
for i, r in enumerate(rows):
    try: img = Image.open(r['f']).convert('RGB')
    except Exception: continue
    sx, sy = img.width / r['w'], img.height / r['h']
    boxes = [(b['code'], b['x'] * sx, b['y'] * sy, (b['x'] + b['w']) * sx, (b['y'] + b['h']) * sy) for b in r['boxes'] if b['code'] in IDX]
    if not boxes: continue
    for k in range(a.per):
        if sample(img, boxes, f"p{a.seed}_{i:05d}_{k}", screen=rng.random() < 0.8): count['practice'] += 1
print('practice samples', count['practice'], flush=True)

# ----------------------------------------------------------------------- real

FACE_CACHE = os.path.join(a.faces, 'corners.json')
def face_corners():
    """Corner boxes in each 250x350 upright face, found by the current reader."""
    if os.path.exists(FACE_CACHE): return json.load(open(FACE_CACHE))
    sess = session(); out = {}
    for f in sorted(os.listdir(a.faces)):
        code = f[:-4]
        if code not in IDX: continue
        face = Image.open(os.path.join(a.faces, f)).convert('RGB')
        S = 2.0; big = face.resize((int(250 * S), int(350 * S)), Image.BICUBIC)
        canvas = Image.new('RGB', (900, 1000), (20, 90, 55)); canvas.paste(big, (200, 150))
        reads = [r for r in nms(read_crop(sess, canvas, (0, 0, 900, 1000), 0.25)) if r['code'] == code]
        out[code] = [[float((r['x'] - r['w'] / 2 - 200) / S), float((r['y'] - r['h'] / 2 - 150) / S), float((r['x'] + r['w'] / 2 - 200) / S), float((r['y'] + r['h'] / 2 - 150) / S)] for r in reads]
    # Fill gaps from the others: top-left and bottom-right corners sit in the same places on every face.
    tl = [b for v in out.values() for b in v if b[0] < 125 and b[1] < 175]; br = [b for v in out.values() for b in v if b[0] >= 125 and b[1] >= 175]
    med = lambda L: [float(np.median([b[i] for b in L])) for i in range(4)]
    for code in out:
        has_tl = any(b[0] < 125 and b[1] < 175 for b in out[code]); has_br = any(b[0] >= 125 and b[1] >= 175 for b in out[code])
        out[code] = [b for b in out[code] if (b[0] < 125 and b[1] < 175) or (b[0] >= 125 and b[1] >= 175)][:2]
        if not has_tl and tl: out[code].append(med(tl))
        if not has_br and br: out[code].append(med(br))
    json.dump(out, open(FACE_CACHE, 'w')); return out

def table_bg(W, H):
    base = rng.choice([(18, 92, 58), (14, 70, 45), (25, 60, 110), (110, 30, 35), (120, 85, 50), (60, 60, 64), (200, 200, 195), (35, 35, 38)])
    arr = np.zeros((H, W, 3), np.float32) + np.array(base, np.float32)
    arr += nrng.normal(0, rng.uniform(2, 10), (H, W, 1))
    yy, xx = np.mgrid[0:H, 0:W]; arr *= (1 + rng.uniform(-0.25, 0.25) * (xx / W - 0.5) + rng.uniform(-0.25, 0.25) * (yy / H - 0.5))[..., None]
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    if rng.random() < 0.5:
        d = ImageDraw.Draw(img); d.arc((rng.uniform(-W, 0), -H, W * 1.5, H * rng.uniform(0.3, 0.9)), 0, 180, fill=(220, 200, 120), width=3)
    return img

if a.real:
    corners = face_corners(); faces = {c: Image.open(os.path.join(a.faces, c + '.png')).convert('RGBA') for c in corners}
    codes = list(corners)
    for i in range(a.real):
        W, H = 1280, 720; img = table_bg(W, H); placed = []                     # (quad, [(code, corner quad)])
        cw = rng.uniform(70, 190)
        for _ in range(rng.randint(1, 4)):                                       # hands
            n = rng.randint(1, 5); x, y = rng.uniform(0, W - cw * 2), rng.uniform(0, H - cw * 1.5)
            step = cw * rng.uniform(0.18, 0.9); drop = cw * rng.uniform(-0.1, 0.35); rot0 = rng.uniform(-30, 30)
            for k in range(n):
                code = rng.choice(codes); s = cw / 250; rot = math.radians(rot0 + rng.uniform(-6, 6))
                ox, oy = x + k * step, y + k * drop
                R = np.array([[math.cos(rot), -math.sin(rot)], [math.sin(rot), math.cos(rot)]]) * s
                T = lambda pts: [tuple(R @ np.array(p) + np.array([ox, oy])) for p in pts]
                quad = T([(0, 0), (250, 0), (250, 350), (0, 350)])
                H_ = homography([(0, 0), (250, 0), (250, 350), (0, 350)], quad)
                f = faces[code]
                layer = warp(f, H_, (W, H), (0, 0, 0, 0))
                shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); shadow.paste((0, 0, 0, 90), (5, 6), layer.split()[3])
                img.paste(shadow, (0, 0), shadow); img.paste(layer, (0, 0), layer)
                placed.append((quad, [(code, T([(b[0], b[1]), (b[2], b[1]), (b[2], b[3]), (b[0], b[3])])) for b in corners[code]]))
        def inside(pt, q):
            s = None
            for k in range(4):
                (x1, y1), (x2, y2) = q[k], q[(k + 1) % 4]; c = (x2 - x1) * (pt[1] - y1) - (y2 - y1) * (pt[0] - x1)
                if s is None: s = c > 0
                elif (c > 0) != s: return False
            return True
        boxes = []
        for n_, (quad, cs) in enumerate(placed):
            later = [q for q, _ in placed[n_ + 1:]]
            for code, cq in cs:
                cq = np.array(cq); ctr = cq.mean(0)
                pts = [ctr] + [ctr + 0.4 * (p - ctr) for p in cq]
                if any(inside(p, q) for p in pts for q in later): continue    # covered by a card on top
                boxes.append((code, cq[:, 0].min(), cq[:, 1].min(), cq[:, 0].max(), cq[:, 1].max()))
        if not boxes: continue
        for k in range(a.per):
            if sample(img, boxes, f"r{a.seed}_{i:05d}_{k}", screen=False): count['real'] += 1
        if i % 100 == 99: print('real', i + 1, flush=True)
print('done', count, flush=True)

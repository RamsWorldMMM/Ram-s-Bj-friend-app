"""Builds the fake-camera video for tests/e2e/livetable.e2e.mjs.

Two rounds dealt card by card onto a felt table, seen from above, using real card
images (JackFurby/playing-cards on Hugging Face, MIT). Each frame carries its own
number as a 9-bit black/white code in the top-left corner, outside every zone, so
the test can tell exactly when a card appeared on camera even if the browser plays
the file slower than real time.

  python3 -m venv v && v/bin/pip install pillow numpy
  v/bin/python tests/e2e/livetable/make_video.py OUT_DIR      # needs ffmpeg
Writes OUT_DIR/deal.mjpeg (30 fps: Chrome plays MJPEG at 30) and OUT_DIR/timeline.json.

  … make_video.py OUT_DIR --redeal
deals round 2 straight over round 1, with no empty table between, as a camera
filming the practice game on a laptop sees it (for tests/e2e/redeal.e2e.mjs).

  … make_video.py OUT_DIR --practice
lays the table out as the practice game does: the dealer top centre, both boxes
in the left two-thirds, box 2 a step lower, cards side by side. The old fixed
zones put box 2's cards in box 1 here (for tests/e2e/autozones.e2e.mjs).
"""
import json, os, random, subprocess, sys, urllib.request
import numpy as np
from PIL import Image, ImageDraw

OUT = sys.argv[1]
REDEAL = '--redeal' in sys.argv[2:]
PRACTICE = '--practice' in sys.argv[2:]
FACES = os.path.join(OUT, 'faces')
DS = 'https://huggingface.co/datasets/JackFurby/playing-cards/resolve/main/'
FPS = 5                      # distinct frames per second; ffmpeg repeats each to 30

# The deal. Cards chosen so the model reads every one in every intermediate state
# (checked with the model); 8D lands almost on top of 8S on purpose.
ROUNDS = [
    [('D', 'KC'), ('B1', '10S'), ('B2', '5S'), ('B1', '6H'), ('B2', '6C'), ('HOLD', None), ('B1', '5D'), ('D', '7C')],
    [('D', '6D'), ('B1', 'AS'), ('B2', '8S'), ('B1', '7C'), ('B2', '8D'), ('HOLD', None)],
]
POS = {'D': (640, 150), 'B1': (400, 500), 'B2': (880, 500)}
STEP = (34, 20)                  # each card of a hand overlaps the last
if PRACTICE:
    POS = {'D': (640, 140), 'B1': (130, 470), 'B2': (520, 540)}
    STEP = (82, 0)               # side by side


def faces():
    """Upright card faces, cut out of the dataset's photos by their corner points."""
    os.makedirs(FACES, exist_ok=True)
    names = [l.split()[0] for l in urllib.request.urlopen(DS + 'splits/single/classes.txt').read().decode().split('\n') if l.strip()]
    val = json.loads(urllib.request.urlopen(DS + 'splits/single/val.json').read())
    pick = {}
    for x in val.values():
        pick.setdefault(x['class_label'], x)
    W, H = 250, 350
    for c, x in pick.items():
        path = os.path.join(FACES, names[c] + '.png')
        if os.path.exists(path):
            continue
        raw = os.path.join(FACES, 'raw.png')
        urllib.request.urlretrieve(DS + x['img_path'], raw)
        pts = x['card_points'][0][0]
        dst = [(0, 0), (W, 0), (0, H), (W, H)]
        A, B = [], []
        for (u0, v0), (u, v) in zip(dst, pts):
            A.append([u0, v0, 1, 0, 0, 0, -u * u0, -u * v0]); B.append(u)
            A.append([0, 0, 0, u0, v0, 1, -v * u0, -v * v0]); B.append(v)
        coeffs = np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()
        Image.open(raw).convert('RGB').transform((W, H), Image.PERSPECTIVE, coeffs, Image.BICUBIC).save(path)


def felt(seed):
    rng = np.random.default_rng(seed)
    base = np.zeros((720, 1280, 3), np.float32); base[...] = (18, 92, 58)
    base += rng.normal(0, 6, (720, 1280, 1))
    img = Image.fromarray(np.clip(base, 0, 255).astype('uint8'))
    ImageDraw.Draw(img).arc((140, -520, 1140, 300), 10, 170, fill=(220, 200, 120), width=3)
    return img


def table(cards, seed):
    img = felt(seed); rnd = random.Random(seed)
    for zone, codes in cards.items():
        x0, y0 = POS[zone]
        for i, code in enumerate(codes):
            f = Image.open(os.path.join(FACES, code + '.png')).convert('RGBA')
            f = f.resize((int(f.width * 0.42), int(f.height * 0.42)), Image.LANCZOS).rotate(rnd.uniform(-6, 6), expand=True, resample=Image.BICUBIC)
            cx, cy = x0 + i * STEP[0], y0 + i * STEP[1]
            shadow = f.split()[3].point(lambda v: 90 if v else 0)
            img.paste((0, 0, 0), (int(cx - f.width / 2) + 4, int(cy - f.height / 2) + 5), shadow)
            img.paste(f, (int(cx - f.width / 2), int(cy - f.height / 2)), f)
    return img.convert('RGB')


def stamp(img, n):
    img = img.copy(); d = ImageDraw.Draw(img)
    for b in range(9):
        d.rectangle((8 + 18 * b, 8, 8 + 18 * b + 15, 23), fill=(255, 255, 255) if (n >> b) & 1 else (0, 0, 0))
    return img


faces()
frames, timeline, t = [], [], 0.0


def hold(img, secs, event):
    global t
    timeline.append({'t': round(t, 1), 'event': event})
    for _ in range(int(secs * FPS)):
        frames.append(img)
    t += secs


empty = felt(99).convert('RGB')
hold(empty, 3, 'start')
for ri, rnd in enumerate(ROUNDS):
    cards = {'D': [], 'B1': [], 'B2': []}
    for z, c in rnd:
        if z == 'HOLD':
            hold(table(cards, ri), 4, 'hold round %d' % (ri + 1)); continue
        cards[z].append(c)
        hold(table(cards, ri), 3, 'deal %s %s' % (z, c))
    if not REDEAL or ri == len(ROUNDS) - 1:
        hold(empty, 5, 'clear round %d' % (ri + 1))
hold(empty, 6, 'end')

tmp = os.path.join(OUT, 'frames'); os.makedirs(tmp, exist_ok=True)
for i, img in enumerate(frames):
    stamp(img, i).save(os.path.join(tmp, 'f%04d.jpg' % i), quality=90)
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', str(FPS), '-i', os.path.join(tmp, 'f%04d.jpg'),
                '-r', '30', '-q:v', '5', '-f', 'mjpeg', os.path.join(OUT, 'deal.mjpeg')], check=True)
json.dump({'fps': FPS, 'seconds': t, 'timeline': timeline}, open(os.path.join(OUT, 'timeline.json'), 'w'), indent=1)
print(len(frames), 'frames,', t, 's ->', os.path.join(OUT, 'deal.mjpeg'))

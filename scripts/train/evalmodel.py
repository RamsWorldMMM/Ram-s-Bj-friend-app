"""Score a card-reader model (ONNX) the same way for the base and each candidate.

  python evalmodel.py MODEL.onnx|base [--quick]

Run it in the work folder (README.md).
1. Practice game, per card: the 58 filmed snapshots (sim/snaps), read with the
   practice zones, as evalcards.py did for the baseline.
2. Held-out crops (ds/images/val): practice renders (p9_*) and real-card
   composites from the test deck's own photos (r9_*), per labelled corner.
"""
import sys, os, json, glob, collections
import numpy as np
from PIL import Image
R = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))   # the repo
sys.path.insert(0, os.path.join(R, 'scripts'))
import read_video as rv
# The work folder holding sim/snaps and ds/ (see README.md): the current one.
WORK = os.getcwd()
SC = HERE = WORK
if sys.argv[1] != 'base': rv.PARTS = [os.path.abspath(sys.argv[1])]
sess = rv.session()
VAL = lambda c: '10' if c[:-1] in ('10', 'J', 'Q', 'K') else c[:-1]
KIND = lambda c: 'ace' if c[0] == 'A' else 'ten/picture' if VAL(c) == '10' else 'number'
out = {}

# 1. practice snapshots, per card
SNAPS = os.path.join(SC, 'sim/snaps/labels.json')   # optional: filmed practice snapshots
labels = json.load(open(SNAPS)) if os.path.exists(SNAPS) else []
Z = [(0.36, 0.04, 0.28, 0.38), (0.01, 0.36, 0.325, 0.62), (0.338, 0.36, 0.325, 0.62)]
tally = collections.Counter(); kinds = collections.defaultdict(collections.Counter); stray = 0
for lab in labels:
    img = Image.open(lab['f']).convert('RGB'); W, H = img.size
    boxes = [(int(x * W), int(y * H), int((x + w) * W), int((y + h) * H)) for x, y, w, h in Z]
    reads = rv.nms([r for b in boxes for r in rv.read_crop(sess, img, b, 0.5)])
    used = set()
    for c in lab['cards']:
        x, y, w, h = c['card']
        mine = [i for i, r in enumerate(reads) if x - 4 <= r['x'] <= x + w + 4 and y - 4 <= r['y'] <= y + h + 4]
        used.update(mine); codes = [reads[i]['code'] for i in mine]
        o = 'exact' if c['code'] in codes else 'value' if any(VAL(k) == VAL(c['code']) for k in codes) else 'wrong' if codes else 'missed'
        tally[o] += 1; kinds[KIND(c['code'])][o] += 1
    stray += len([i for i in range(len(reads)) if i not in used])
n = sum(tally.values())
right = lambda t: 100 * (t['exact'] + t['value']) / max(1, sum(t.values()))
if n: out['practice_cards'] = {'n': n, 'right_value_%': round(right(tally), 1), 'exact': tally['exact'], 'wrong': tally['wrong'],
                         'missed': tally['missed'], 'stray_reads': stray,
                         **{k: round(right(t), 1) for k, t in kinds.items()}}

# 2. held-out crops, per labelled corner
def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy; return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)
quick = '--quick' in sys.argv
for tag in ('p99', 'r99'):
    files = sorted(glob.glob(os.path.join(HERE, 'ds/images/val', tag + '_*.jpg')))
    if quick: files = files[::3]
    t = collections.Counter(); stray = 0
    for f in files:
        img = Image.open(f).convert('RGB'); W, H = img.size
        reads = rv.nms(rv.read_crop(sess, img, (0, 0, W, H), 0.5))
        lab = [l.split() for l in open(f.replace('/images/', '/labels/').replace('.jpg', '.txt')) if l.strip()]
        used = set()
        for k, cx, cy, w, h in lab:
            code = rv.CLASSES[int(k)]; cx, cy, w, h = float(cx) * W, float(cy) * H, float(w) * W, float(h) * H
            g = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
            m = [i for i, r in enumerate(reads) if iou(g, (r['x'] - r['w'] / 2, r['y'] - r['h'] / 2, r['x'] + r['w'] / 2, r['y'] + r['h'] / 2)) >= 0.3]
            used.update(m); codes = [reads[i]['code'] for i in m]
            t['exact' if code in codes else 'value' if any(VAL(c) == VAL(code) for c in codes) else 'wrong' if codes else 'missed'] += 1
        stray += len([i for i in range(len(reads)) if i not in used])
    nn = sum(t.values())
    out['val_' + ('practice' if tag == 'p99' else 'real')] = {'corners': nn, 'exact_%': round(100 * t['exact'] / max(1, nn), 1),
        'right_value_%': round(right(t), 1), 'wrong': t['wrong'], 'missed': t['missed'], 'stray_reads': stray}
print(json.dumps({'model': sys.argv[1], **out}, indent=1))

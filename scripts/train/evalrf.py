"""Another deck (Roboflow's synthetic playing cards, via tukey/playingcards_roboflow_original):
per picture, which of its listed cards the reader names, and which it names that are not there.
  python evalrf.py MODEL.onnx|base PARQUET N"""
import sys, os, io, ast, collections
import pyarrow.parquet as pq
from PIL import Image
R = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))   # the repo
sys.path.insert(0, os.path.join(R, 'scripts'))
import read_video as rv
if sys.argv[1] != 'base': rv.PARTS = [os.path.abspath(sys.argv[1])]
sess = rv.session()
f = pq.ParquetFile(sys.argv[2]); N = int(sys.argv[3])
groups = f.num_row_groups; per = max(1, N // groups + 1)
hit = tot = false = imgs = 0; kinds = collections.defaultdict(lambda: [0, 0])
KIND = lambda c: 'ace' if c[0] == 'A' else 'ten/picture' if c[:-1] in ('10', 'J', 'Q', 'K') else 'number'
for g in range(groups):
    rows = f.read_row_group(g).to_pylist()[:per]
    for r in rows:
        if imgs >= N: break
        truth = set(ast.literal_eval(r['qa'][0]['answer']))
        img = Image.open(io.BytesIO(r['image']['bytes'])).convert('RGB')
        got = {d['code'] for d in rv.nms(rv.read_crop(sess, img, (0, 0, img.width, img.height), 0.5))}
        hit += len(truth & got); tot += len(truth); false += len(got - truth); imgs += 1
        for c in truth: kinds[KIND(c)][0] += c in got; kinds[KIND(c)][1] += 1
print(sys.argv[1], f'{imgs} pictures, {tot} cards: named {100 * hit / tot:.1f}%, wrong names {false} ({false / imgs:.2f} a picture);',
      ', '.join(f'{k} {100 * a / b:.0f}%' for k, (a, b) in kinds.items()))

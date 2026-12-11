"""Reads the cards in a recorded video with the live table's model.

For testing footage from a moving camera (Meta glasses) before building anything
for it. The live page reads fixed zones of a still phone camera; a head-worn
camera moves, so this reads the whole frame instead, in overlapping tiles
enlarged to the model's 640 pixels (corner indices are too small otherwise).

  python3 -m venv v && v/bin/pip install onnxruntime numpy pillow
  v/bin/python scripts/read_video.py VIDEO [--out DIR] [--fps 2] [--max-side 1280]

  --fps        frames read per second of video (default 2)
  --max-side   shrink frames first, e.g. 1280 to match the glasses' 720p live
               stream; recordings are sharper than what an app would receive
  --tile       tile side as a fraction of the frame's short side (default 0.5;
               0 = whole frame at once, as a quick check)

Writes DIR/annotated/*.jpg, DIR/annotated.mp4 (what it read, boxed), DIR/reads.csv
and DIR/summary.txt. Needs ffmpeg. Runs on 2 CPU threads, so it is gentle on the
machine but not real time.
"""
import argparse, csv, glob, os, subprocess, sys, tempfile, time
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = [os.path.join(ROOT, 'public/table/model/cards-gen3.onnx.part1'),
         os.path.join(ROOT, 'public/table/model/cards-gen3.onnx.part2')]
# Same order as public/table/vision.js.
CLASSES = ['10C', '10D', '10H', '10S', '2C', '2D', '2H', '2S', '3C', '3D', '3H', '3S',
           '4C', '4D', '4H', '4S', '5C', '5D', '5H', '5S', '6C', '6D', '6H', '6S', '7C', '7D', '7H', '7S',
           '8C', '8D', '8H', '8S', '9C', '9D', '9H', '9S', 'AC', 'AD', 'AH', 'AS', 'JC', 'JD', 'JH', 'JS',
           'KC', 'KD', 'KH', 'KS', 'QC', 'QD', 'QH', 'QS']
TARGET = 640
STABLE = 3          # frames a card must be seen in before we trust it (as the live tracker)


def session():
    model = b''.join(open(p, 'rb').read() for p in PARTS)
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 2
    opt.inter_op_num_threads = 1
    return ort.InferenceSession(model, opt, providers=['CPUExecutionProvider'])


def read_crop(sess, img, box, conf):
    """One crop, enlarged to 640 on its long side and padded grey, as vision.js does."""
    x0, y0, x1, y1 = box
    sw, sh = x1 - x0, y1 - y0
    scale = TARGET / max(sw, sh)
    dw, dh = round(sw * scale), round(sh * scale)
    cw, ch = -(-dw // 32) * 32, -(-dh // 32) * 32
    canvas = Image.new('RGB', (cw, ch), (114, 114, 114))
    canvas.paste(img.crop(box).resize((dw, dh), Image.BILINEAR), (0, 0))
    x = np.asarray(canvas, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0
    out = sess.run(None, {sess.get_inputs()[0].name: x})[0][0]   # [56, anchors]
    scores = out[4:]
    best = scores.argmax(0)
    bs = scores[best, np.arange(scores.shape[1])]
    reads = []
    for a in np.nonzero(bs > conf)[0]:
        cx, cy, bw, bh = out[0, a], out[1, a], out[2, a], out[3, a]
        if cx > dw or cy > dh:
            continue
        reads.append({'code': CLASSES[best[a]], 'conf': float(bs[a]),
                      'x': x0 + cx / scale, 'y': y0 + cy / scale, 'w': bw / scale, 'h': bh / scale})
    return reads


def tiles(W, H, frac):
    if frac <= 0:
        return [(0, 0, W, H)]
    side = max(64, int(min(W, H) * frac))
    step = max(32, int(side * 0.75))                 # 25% overlap: a corner on a seam is whole in one tile
    xs = list(range(0, max(1, W - side + 1), step)) or [0]
    ys = list(range(0, max(1, H - side + 1), step)) or [0]
    if xs[-1] + side < W: xs.append(W - side)
    if ys[-1] + side < H: ys.append(H - side)
    return [(x, y, min(W, x + side), min(H, y + side)) for y in ys for x in xs]


def iou(a, b):
    ax1, ay1, ax2, ay2 = a['x'] - a['w'] / 2, a['y'] - a['h'] / 2, a['x'] + a['w'] / 2, a['y'] + a['h'] / 2
    bx1, by1, bx2, by2 = b['x'] - b['w'] / 2, b['y'] - b['h'] / 2, b['x'] + b['w'] / 2, b['y'] + b['h'] / 2
    iw, ih = max(0, min(ax2, bx2) - max(ax1, bx1)), max(0, min(ay2, by2) - max(ay1, by1))
    inter = iw * ih
    return inter / (a['w'] * a['h'] + b['w'] * b['h'] - inter + 1e-9)


def nms(reads, iou_max=0.5):
    kept = []
    for r in sorted(reads, key=lambda r: -r['conf']):
        if all(iou(r, k) <= iou_max for k in kept):
            kept.append(r)
    return kept


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('--out')
    ap.add_argument('--fps', type=float, default=2)
    ap.add_argument('--max-side', type=int, default=0)
    ap.add_argument('--tile', type=float, default=0.5)
    ap.add_argument('--conf', type=float, default=0.5)
    a = ap.parse_args()
    out = a.out or os.path.splitext(a.video)[0] + '_reads'
    os.makedirs(os.path.join(out, 'annotated'), exist_ok=True)

    raw = tempfile.mkdtemp(prefix='frames_', dir=out)
    vf = 'fps=%g' % a.fps
    if a.max_side:
        vf += (",scale='if(gt(iw,ih),min(%d,iw),-2)':'if(gt(iw,ih),-2,min(%d,ih))'" % (a.max_side, a.max_side))
    subprocess.run(['ffmpeg', '-v', 'error', '-i', a.video, '-vf', vf, '-q:v', '2',
                    os.path.join(raw, '%05d.jpg')], check=True)
    frames = sorted(glob.glob(os.path.join(raw, '*.jpg')))
    if not frames:
        sys.exit('No frames read from ' + a.video)

    sess = session()
    rows, per_frame, ms = [], [], []
    for i, f in enumerate(frames):
        t = i / a.fps
        img = Image.open(f).convert('RGB')
        W, H = img.size
        t0 = time.time()
        reads = nms([r for b in tiles(W, H, a.tile) for r in read_crop(sess, img, b, a.conf)])
        ms.append((time.time() - t0) * 1000)
        per_frame.append(reads)
        for r in reads:
            rows.append([round(t, 2), r['code'], round(r['conf'], 3), round(r['x']), round(r['y']), round(r['w']), round(r['h'])])
        d = ImageDraw.Draw(img)
        lw = max(2, W // 400)
        for r in reads:
            box = [r['x'] - r['w'] / 2, r['y'] - r['h'] / 2, r['x'] + r['w'] / 2, r['y'] + r['h'] / 2]
            d.rectangle(box, outline=(255, 230, 0), width=lw)
            d.text((box[0], max(0, box[1] - 12 * lw)), '%s %.2f' % (r['code'], r['conf']), fill=(255, 230, 0),
                   font_size=10 * lw)
        d.text((10, 10), 't=%.1fs  %d read' % (t, len(reads)), fill=(255, 255, 255), font_size=12 * lw)
        if max(W, H) > 1280:
            img.thumbnail((1280, 1280))
        img.save(os.path.join(out, 'annotated', '%05d.jpg' % i), quality=85)
        sys.stdout.write('\r%d/%d frames' % (i + 1, len(frames)))
        sys.stdout.flush()
    print()

    with open(os.path.join(out, 'reads.csv'), 'w', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['t', 'code', 'conf', 'x', 'y', 'w', 'h'])
        w.writerows(rows)

    seen = {}
    for i, reads in enumerate(per_frame):
        for code in {r['code'] for r in reads}:
            s = seen.setdefault(code, {'frames': 0, 'first': i / a.fps, 'last': 0, 'conf': []})
            s['frames'] += 1
            s['last'] = i / a.fps
        for r in reads:
            seen[r['code']]['conf'].append(r['conf'])
    stable = sorted((c for c in seen if seen[c]['frames'] >= STABLE), key=lambda c: seen[c]['first'])
    flicker = sorted((c for c in seen if seen[c]['frames'] < STABLE), key=lambda c: seen[c]['first'])
    W, H = Image.open(frames[0]).size
    lines = [
        'Video: %s' % a.video,
        'Frames read: %d (%g a second), %dx%d, %d tiles each' % (len(frames), a.fps, W, H, len(tiles(W, H, a.tile))),
        'Frames with at least one card: %d of %d' % (sum(1 for r in per_frame if r), len(frames)),
        'Time per frame on this machine: median %.0f ms' % float(np.median(ms)),
        '',
        'Cards seen in %d+ frames (trusted), in order of first sighting:' % STABLE,
    ] + ['  %-4s %3d frames  %5.1fs-%5.1fs  conf %.2f' % (c, seen[c]['frames'], seen[c]['first'], seen[c]['last'],
                                                           float(np.mean(seen[c]['conf']))) for c in stable] + [
        '',
        'Seen in only 1-2 frames (likely misreads or glimpses):',
    ] + ['  %-4s %3d frames  at %5.1fs  conf %.2f' % (c, seen[c]['frames'], seen[c]['first'],
                                                       float(np.mean(seen[c]['conf']))) for c in flicker]
    open(os.path.join(out, 'summary.txt'), 'w').write('\n'.join(lines) + '\n')
    print('\n'.join(lines))

    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(a.fps), '-i',
                    os.path.join(out, 'annotated', '%05d.jpg'), '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
                    '-pix_fmt', 'yuv420p', os.path.join(out, 'annotated.mp4')], check=True)
    for f in frames:
        os.remove(f)
    os.rmdir(raw)
    print('\nWrote', out)


if __name__ == '__main__':
    main()

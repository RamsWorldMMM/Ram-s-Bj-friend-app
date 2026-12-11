"""Split a model into the two served parts (one asset may not exceed 25 MiB) and
check that, joined again, they are the file byte for byte.
  python split.py MODEL.onnx OUT_DIR
"""
import sys, os, hashlib
src, out = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read(); half = (len(b) + 1) // 2
assert half < 25 * 1024 * 1024, 'a part would be over 25 MiB'
os.makedirs(out, exist_ok=True)
p1, p2 = os.path.join(out, 'cards-gen3.onnx.part1'), os.path.join(out, 'cards-gen3.onnx.part2')
open(p1, 'wb').write(b[:half]); open(p2, 'wb').write(b[half:])
j = open(p1, 'rb').read() + open(p2, 'rb').read()
assert j == b
print('parts', os.path.getsize(p1), os.path.getsize(p2), 'total', len(b), 'sha256', hashlib.sha256(b).hexdigest())

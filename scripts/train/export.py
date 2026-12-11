"""Export a checkpoint to ONNX the way the served model was: dynamic input
(batch, 3, height, width), simplified, no NMS in the graph, opset 19.
  python export.py CKPT.pt OUT.onnx
"""
import sys, shutil, os
from ultralytics import YOLO
ck, out = sys.argv[1], sys.argv[2]
tmp = os.path.join(os.path.dirname(os.path.abspath(out)), 'exp_' + os.path.basename(ck))
shutil.copy(ck, tmp)
f = YOLO(tmp).export(format='onnx', dynamic=True, simplify=True, imgsz=640, opset=19, nms=False, batch=1, device='cpu')
shutil.move(f, out); os.remove(tmp)
import onnxruntime as ort
s = ort.InferenceSession(out)
print('exported', out, os.path.getsize(out), [(i.name, i.shape) for i in s.get_inputs()], [(o.name, o.shape) for o in s.get_outputs()])

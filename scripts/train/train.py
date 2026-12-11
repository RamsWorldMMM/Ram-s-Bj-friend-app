"""Fine-tune the live-table card reader (lgd-cards-gen3, YOLO11s) on CPU.

Starts from the serving weights, same 52 classes in the same order, so the
head is kept. Small learning rate and a frozen backbone: teach it the practice
game's drawn cards and this deck's Q/8 without forgetting what it knew.
Usage: python train.py DATA_DIR HOURS
"""
import os, sys, json
import torch
from ultralytics import YOLO

D = os.path.abspath(sys.argv[1]); HOURS = float(sys.argv[2])
HERE = os.getcwd()   # the work folder: base/ in, runs/ out (README.md)
names = json.load(open(os.path.join(HERE, 'base', 'model.classes.json')))
if isinstance(names, dict): names = [names[str(i)] for i in range(len(names))]
yaml = os.path.join(D, 'data.yaml')
with open(yaml, 'w') as f:
    f.write(f"path: {D}\ntrain: images/train\nval: images/val\nnames:\n")
    for i, n in enumerate(names): f.write(f"  {i}: '{n}'\n")
print('classes', len(names), names[:6], flush=True)
torch.set_num_threads(10)

m = YOLO(os.path.join(HERE, 'base', 'best.pt'))
m.train(data=yaml, time=HOURS, epochs=100, imgsz=640, batch=8, workers=2, device='cpu',
        optimizer='SGD', lr0=0.002, lrf=0.2, momentum=0.9, weight_decay=0.0005,
        warmup_epochs=0.3, freeze=10, patience=100,
        fliplr=0.0, flipud=0.0, degrees=0.0, mosaic=0.5, close_mosaic=1, mixup=0.0,
        scale=0.3, translate=0.1, hsv_h=0.01, hsv_s=0.5, hsv_v=0.3,
        project=os.path.join(HERE, 'runs'), name='ft1', exist_ok=True,
        plots=False, cache=False, amp=False, seed=0, deterministic=False, verbose=True)
print('TRAINING DONE', flush=True)

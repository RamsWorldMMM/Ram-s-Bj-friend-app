# Training the live table's card reader

How `public/table/model/cards-gen3.onnx.part*` was made: the base reader
(sroot/lgd-cards-gen3, YOLO11s, AGPL-3.0) trained further so that it also reads
the practice game's drawn cards, filmed off a laptop screen. Before, it read the
right value for 60% of them (10/J/Q/K: 6%); after, 99%.

CPU only; about 30 minutes an epoch on a 12-core laptop. Work in a folder
outside the repo (it fills with pictures), with a Python venv holding
`ultralytics torch onnx onnxruntime onnxslim pillow numpy pyarrow`.

1. **Base weights.** Into `WORK/base/`: `best.pt` and `model.classes.json` from
   https://huggingface.co/sroot/lgd-cards-gen3.
2. **Practice pictures**, labelled from the page itself (needs `wrangler dev`
   serving the repo on :8787, and Chrome):
   `node gen_practice.mjs REPO WORK/prac 300 300 1` (and a second seed for `prac_val`).
3. **Real card photos:** the train split of
   https://huggingface.co/datasets/JackFurby/playing-cards (MIT), one upright
   face per card, in `WORK/faces_tr/`; the same from its val split in
   `WORK/faces_val/`, for the held-out set only.
4. **Training set**, made to look filmed by a phone:
   `python build_ds.py REPO WORK/prac/labels.jsonl WORK/faces_tr WORK/ds --split train`
   (and `--split val` from `prac_val` with `faces_val`).
   Keep WORK out of /tmp: a reboot wipes it.
5. **Train** (in WORK): `python train.py ds 3.0` (hours). Fine-tunes from the
   base: SGD, lr 0.002, backbone frozen, no flips (a flipped 6 is a 9).
6. **Export, score, split** (in WORK):
   `python export.py runs/ft1/weights/best.pt cand.onnx`,
   `python evalmodel.py cand.onnx` (practice cards, held-out crops) and
   `python evalrf.py cand.onnx PARQUET 300` (another deck, to check it has not
   forgotten real cards), then `python split.py cand.onnx REPO/public/table/model`.
   Ship only if it reads the practice cards well and real cards no worse.

After a new model: change `CACHE` and the byte count in `public/table/vision.js`
(so phones download it again), and the sha256 in `public/table/model/NOTICE.txt`.

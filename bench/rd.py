"""Prints each library's mean SSIM at the file size sharp needs for quality 80, from what rd.mjs wrote."""
import os
from collections import defaultdict

import numpy as np
from PIL import Image, ImageOps
from skimage.metrics import structural_similarity as ssim

OUT = 'out/rd/'
QUALITIES = (60, 70, 80, 90)
libraries = sorted(os.listdir(OUT))
results = defaultdict(list)
for photo in sorted({name.rsplit('.', 2)[0] for name in os.listdir(OUT + 'sharp')}):
    original = ImageOps.exif_transpose(Image.open('photos/' + photo)).convert('RGB')
    references = {}
    curves = {}
    for library in libraries:
        curve = []
        for quality in QUALITIES:
            path = f'{OUT}{library}/{photo}.{quality}.jpg'
            result = Image.open(path).convert('L')
            if result.size not in references:
                references[result.size] = np.asarray(original.resize(result.size, Image.LANCZOS).convert('L'))
            curve.append((os.path.getsize(path), ssim(references[result.size], np.asarray(result))))
        curves[library] = curve
    target = np.log(curves['sharp'][QUALITIES.index(80)][0])
    for library, curve in curves.items():
        sizes, scores = zip(*curve)
        size, score = curve[QUALITIES.index(80)]
        results[library].append((np.interp(target, np.log(sizes), scores), size / 1024, score))
for library in libraries:
    equal, size, score = np.mean(results[library], axis=0)
    print(f'{library:16} SSIM at equal size {equal:.4f}  at quality 80: {size:.0f} KB, SSIM {score:.4f}')

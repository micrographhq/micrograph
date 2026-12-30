// Compares WebP output with sharp's: node bench/webp.mjs photo.jpg photo.png ...
// Prints how much larger (+) or smaller (-) the files are at equal luma PSNR and equal SSIM.
import fs from 'fs';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';

const engine = await load(fs.readFileSync('micrograph.wasm'));
const qualities = [30, 50, 65, 80, 90, 95];

async function luma(file) {
  const { data, info } = await sharp(file).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels: c } = info;
  const y = new Float32Array(width * height);
  for (let i = 0; i < y.length; i++) y[i] = 0.299 * data[i * c] + 0.587 * data[i * c + 1] + 0.114 * data[i * c + 2];
  return { y, width, height };
}

const decibels = (error) => -10 * Math.log10(error + 1e-9);

function psnr(a, b) {
  let sum = 0;
  for (let i = 0; i < a.y.length; i++) sum += (a.y[i] - b.y[i]) ** 2;
  return decibels(sum / a.y.length / 65025);
}

// Mean SSIM over 8x8 windows every 4 pixels, in decibels.
function ssim(a, b) {
  let total = 0, windows = 0;
  for (let top = 0; top + 8 <= a.height; top += 4) {
    for (let left = 0; left + 8 <= a.width; left += 4) {
      let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
      for (let i = 0; i < 64; i++) {
        const at = (top + (i >> 3)) * a.width + left + (i & 7);
        const p = a.y[at], q = b.y[at];
        sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
      }
      sa /= 64; sb /= 64;
      const variance = aa / 64 - sa * sa + bb / 64 - sb * sb;
      const covariance = ab / 64 - sa * sb;
      total += (2 * sa * sb + 6.5) * (2 * covariance + 58.5) / ((sa * sa + sb * sb + 6.5) * (variance + 58.5));
      windows++;
    }
  }
  return decibels(1 - total / windows);
}

/** Mean size difference in percent where the two quality ranges overlap. */
function compare(ours, theirs, measure) {
  let sum = 0, count = 0;
  for (const point of ours) {
    const i = theirs.findIndex((t) => t[measure] >= point[measure]);
    if (i < 1) continue;
    const [low, high] = [theirs[i - 1], theirs[i]];
    const part = (point[measure] - low[measure]) / (high[measure] - low[measure]);
    sum += Math.log(point.size) - Math.log(low.size) * (1 - part) - Math.log(high.size) * part;
    count++;
  }
  return (Math.exp(sum / count) - 1) * 100;
}

const all = { psnr: [], ssim: [] };
for (const file of process.argv.slice(2)) {
  const source = await sharp(file).rotate().toColourspace('srgb').removeAlpha()
    .resize(800, 800, { fit: 'inside', withoutEnlargement: true }).webp({ lossless: true }).toBuffer();
  const reference = await luma(source);
  const point = async (bytes) => {
    const picture = await luma(bytes);
    return { size: bytes.length, psnr: psnr(reference, picture), ssim: ssim(reference, picture) };
  };
  const ours = [], theirs = [];
  for (const quality of qualities) {
    ours.push(await point(Buffer.from(engine.thumbnail(source, { size: 800, quality, format: 'webp' }))));
    theirs.push(await point(await sharp(source).webp({ quality }).toBuffer()));
  }
  const line = Object.keys(all).map((measure) => {
    const difference = compare(ours, theirs, measure);
    all[measure].push(difference);
    return `${difference.toFixed(1)}% at equal ${measure}`;
  });
  console.log(file, line.join(', '));
}
const mean = (list) => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1);
console.log(`mean ${mean(all.psnr)}% at equal psnr, ${mean(all.ssim)}% at equal ssim`);

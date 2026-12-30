// Compares every photo and EXIF orientation, as JPEG and as WebP, with sharp's result.
import fs from 'node:fs';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { psnr, reference } from './psnr.mjs';

const engine = await load(fs.readFileSync('micrograph.wasm'));
const files = ['Landscape', 'Portrait'].flatMap((shape) => [1, 2, 3, 4, 5, 6, 7, 8].map((turn) => `exif/${shape}_${turn}.jpg`))
  .concat(fs.readdirSync('photos').sort().map((name) => 'photos/' + name));
let bad = 0;
for (const file of files) {
  const jpeg = fs.readFileSync(file);
  const webp = await sharp(jpeg, { failOn: 'none' }).keepExif().webp({ quality: 90 }).toBuffer();
  for (const [type, bytes] of [['jpeg', jpeg], ['webp', webp]]) {
    const expected = await reference(bytes, 800);
    const results = [];
    for (const margin of [200, 100]) {
      try {
        results.push(await psnr(engine.thumbnail(bytes, { margin, quality: 95 }), expected));
      } catch (e) {
        results.push(e.message);
      }
    }
    const ok = results.every((result) => result > 30);
    if (!ok) bad++;
    console.log(file, type, results.map((result) => result.toFixed?.(1) ?? result).join(' | '), ok ? '' : '<<<');
  }
}
console.log('bad', bad, 'of', files.length * 2);
if (bad) process.exitCode = 1;

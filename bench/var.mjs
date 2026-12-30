// Compares every kind of JPEG that mkvar.py writes with sharp's result.
import fs from 'node:fs';
import { load } from '../micrograph.mjs';
import { psnr, reference } from './psnr.mjs';

const engine = await load(fs.readFileSync('micrograph.wasm'));
let count = 0, bad = 0;
for (const file of fs.readdirSync('var')) {
  const bytes = fs.readFileSync('var/' + file);
  const results = [];
  for (const margin of [200, 100]) {
    for (const size of [800, file.startsWith('z') ? 100 : 97]) {
      count++;
      try {
        const result = await psnr(engine.thumbnail(bytes, { size, margin, quality: 95 }), await reference(bytes, size));
        if (result < 30) bad++;
        results.push(result.toFixed(1));
      } catch (e) {
        bad++;
        results.push(e.message);
      }
    }
  }
  console.log(file, results.join(' | '));
}
console.log('variants', count, 'bad', bad);
if (bad || !count) process.exitCode = 1;

// node bench/boundaries.mjs from the repository root. No external image set required.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { load } from '../micrograph.mjs';

const image = readFileSync('worker/public/examples/glasses.jpg');
const wasm = await WebAssembly.compile(readFileSync('micrograph.wasm'));
console.log('glasses.jpg sha256', createHash('sha256').update(image).digest('hex'));
console.log('size,median_ms,wasm_MiB,output_bytes');
for (const boundary of [750, 1500]) {
  for (const size of [boundary - 1, boundary, boundary + 1]) {
    const engine = await load(wasm); // isolate each size's memory high-water mark
    const warm = engine.thumbnail(image, { size });
    const samples = [];
    for (let i = 0; i < 7; i++) {
      const start = performance.now();
      engine.thumbnail(image, { size });
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    console.log([size, samples[3].toFixed(2), engine.memoryBytes / 2 ** 20, warm.length].join(','));
  }
}

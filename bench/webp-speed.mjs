// node bench/webp-speed.mjs before.wasm [after.wasm] [rounds]
// Compare the same images in alternating order. Each cell starts with fresh Wasm memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { inputs } from './inputs.mjs';

const [, , before, after = 'micrograph.wasm', count = '5'] = process.argv;
const rounds = Number(count);
assert(before && Number.isSafeInteger(rounds) && rounds > 0, 'Supply a baseline Wasm file and positive round count');
const binaries = [before, after].map(path => readFileSync(path));
const modules = await Promise.all(binaries.map(bytes => WebAssembly.compile(bytes)));
const [[, lossy], [, jpeg]] = await inputs(['lossy.webp', 'baseline.jpg']);
const photo = sharp('worker/public/examples/glasses.jpg').resize(1601);
const lossless = await photo.clone().webp({ lossless: true }).toBuffer();
const alpha = await photo.clone().ensureAlpha(0.6).webp().toBuffer();
const other = await sharp('worker/public/examples/railway.jpg').resize(1921).webp().toBuffer();
const results = {};
const warnings = [];
const median = values => {
  values.sort((a, b) => a - b);
  return (values[Math.floor((rounds - 1) / 2)] + values[Math.floor(rounds / 2)]) / 2;
};

for (const [name, bytes, size, format] of [
  ['lossy', lossy, 512, 'jpeg'], ['lossy', lossy, 512, 'webp'],
  ['filtered', other, 960, 'jpeg'], ['lossless', lossless, 512, 'jpeg'],
  ['alpha', alpha, 801, 'webp'], ['encode', jpeg, 2048, 'webp'],
  ['control', jpeg, 512, 'jpeg'],
]) {
  const engines = await Promise.all(modules.map(module => load(module)));
  const resize = i => engines[i].thumbnail(bytes, { size, format, quality: 80 });
  const expected = Buffer.from(resize(0));
  const times = [[], []], cpu = [[], []];
  for (let round = -1; round < rounds; round++) {
    for (const i of round % 2 ? [1, 0] : [0, 1]) {
      const start = process.cpuUsage();
      const t = performance.now();
      const output = resize(i);
      const elapsed = performance.now() - t;
      const { user, system } = process.cpuUsage(start);
      assert(expected.equals(output), 'Output changed for ' + [name, size, format].join(' '));
      if (round >= 0) {
        times[i].push(elapsed);
        cpu[i].push((user + system) / 1000);
      }
    }
  }
  const [oldMs, newMs] = times.map(median);
  const [oldCPU, newCPU] = cpu.map(median);
  const [oldMiB, newMiB] = engines.map(engine => engine.memoryBytes / 2 ** 20);
  const label = [name, size, format].join(' ');
  if (newMs > oldMs * 1.05) warnings.push(label + ' latency');
  if (newMiB > oldMiB * 1.05) warnings.push(label + ' memory');
  results[label] = Object.fromEntries(Object.entries({
    oldMs, newMs, 'change %': 100 * (newMs / oldMs - 1), oldCPU, newCPU, oldMiB, newMiB, bytes: expected.length,
  }).map(([key, value]) => [key, +value.toFixed(2)]));
}
console.table(results);
const [oldBytes, newBytes] = binaries.map(bytes => brotliCompressSync(bytes).length);
console.log('Brotli bytes', oldBytes, '→', newBytes);
assert(newBytes < 210000, 'Wasm exceeds the 210 kB WebP budget');
if (warnings.length) console.warn('Repeat on an idle machine to check increases over 5%', warnings);

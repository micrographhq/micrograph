// npm run regress [-- ref]. Compares the engine here with the one at a Git ref, origin/main by default: time, memory,
// output size and download size, then quality with bench/quality.mjs. Both run in turn on this machine, so its speed does not matter.
// Fails when a case takes over 10% longer or 5% more memory, a new process peaks over 15% higher, the download grows over 3%,
// or the quality check fails.
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { inputs } from './inputs.mjs';
import { quality } from './quality.mjs';
import { BASE, change, checkOut, sides as load } from './sides.mjs';

const SLOWER = 1.1, HUNGRIER = 1.05, HEAVIER = 1.03, SWOLLEN = 1.15;
const ref = process.argv[2] ?? 'origin/main';
checkOut(ref);
const sides = await load();

const set = ['jpeg', 'webp'].flatMap(format => [320, 640, 1280].map(width => ({ width, format })));
// A lossy WebP's loop filter only runs when shrinking by less than three times, as 1600 does here.
const cases = [['jpeg 320', [{ size: 320 }]], ['jpeg 1600', [{ size: 1600 }]], ['webp 1280', [{ size: 1280, format: 'webp' }]], ['set of 6', set]];

// Just above 1/8 and 1/4 of the 4000 pixels across, a JPEG needs the next larger decode.
const above = [515, 1030].map(size => [`jpeg ${size}`, [{ size }]]);

/** The fastest of `rounds` for each side, taking turns, so a busy moment hits neither for good. */
function race(works, rounds) {
  const best = works.map(() => Infinity);
  for (let i = 0; i < rounds * works.length; i++) {
    const side = (i + (i >> 1)) % 2;
    const start = performance.now();
    works[side]();
    if (i >= 2) best[side] = Math.min(best[side], performance.now() - start);
  }
  return best;
}

const rows = {};
let failed = false;
for (const [name, bytes] of await inputs()) {
  for (const [label, requests] of name.endsWith('.jpg') ? [...cases, ...above] : cases) {
    const engines = await Promise.all(sides.map(side => side.load(side.module)));
    const works = engines.map(engine => requests.length > 1
      ? () => engine.variants(bytes, requests) : () => [engine.thumbnail(bytes, requests[0])]);
    const outputs = works.map(work => work());
    let times = race(works, requests.length > 1 ? 4 : 7);
    if (times[1] > times[0] * SLOWER) times = race(works, 15); // once more before calling it slower
    const sizes = outputs.map(list => list.reduce((n, image) => n + image.length, 0));
    const same = outputs[0].every((image, i) => Buffer.compare(image, outputs[1][i]) === 0);
    if (times[1] > times[0] * SLOWER) failed = true;
    const memory = engines.map(engine => engine.memoryBytes ?? engine.memory.buffer.byteLength);
    if (memory[1] > memory[0] * HUNGRIER) failed = true;
    rows[`${name}, ${label}`] = {
      'before ms': +times[0].toFixed(1), 'now ms': +times[1].toFixed(1), time: change(...times),
      'memory MiB': memory.map(n => Math.round(n / 2 ** 20)).join(' to '), 'output size': change(...sizes), output: same ? 'same bytes' : 'changed',
    };
  }
}
console.table(rows);

const packed = sides.map(({ wasm }) => gzipSync(wasm).length);
console.log(`Wasm: ${sides.map(({ wasm }) => wasm.length).join(' to ')} bytes, ${packed.join(' to ')} gzipped (${change(...packed)})`);
if (packed[1] > packed[0] * HEAVIER) failed = true;

// V8's own memory for compiling the engine is not in the Wasm memory above, and was once five times as much.
const probe = `
  import { readFileSync } from 'node:fs';
  import { pathToFileURL } from 'node:url';
  const [, folder] = process.argv, input = readFileSync('worker/public/examples/glasses.jpg');
  const { load } = await import(pathToFileURL(folder + 'micrograph.mjs'));
  const before = process.memoryUsage.rss();
  (await load(readFileSync(folder + 'micrograph.wasm'))).thumbnail(input, { size: 800 });
  console.log(process.resourceUsage().maxRSS / 1024 - before / 2 ** 20);
  process.exit(0);`;
const grown = [BASE, './'].map(() => []);
for (let i = 0; i < 7; i++) {
  for (const [side, folder] of [BASE, './'].entries()) {
    grown[side].push(Number(execFileSync(process.execPath, ['--input-type=module', '-e', probe, folder], { encoding: 'utf8' })));
  }
}
const peaks = grown.map(list => list.sort((a, b) => a - b)[3]);
console.log(`A new process, to load the engine and resize one image: ${peaks.map(n => n.toFixed(1)).join(' to ')} MiB (${change(...peaks)})`);
if (peaks[1] > peaks[0] * SWOLLEN) failed = true;
console.log(failed ? 'Slower, or more memory or download, than ' + ref : 'No slower, and no more memory or download, than ' + ref);
if (!await quality(ref)) failed = true;
if (failed) process.exitCode = 1;

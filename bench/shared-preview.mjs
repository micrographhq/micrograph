// node bench/shared-preview.mjs [image]. Compare end-to-end source placeholders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../micrograph.mjs';

const input = readFileSync(process.argv[2] ?? 'worker/public/examples/lookout.jpg');
const module = await WebAssembly.compile(readFileSync('micrograph.wasm'));
const [a, b] = await Promise.all([load(module), load(module)]);
const requests = ['jpeg', 'webp'].flatMap(format => [320, 640].map(width => ({ width, format })));
const methods = [
  () => [...a.variants(input, requests), a.blurhash(input)],
  () => b.variants(input, [...requests, { format: 'blurhash' }]),
];
assert.deepEqual(methods[0](), methods[1]());
const times = [[], []];
for (let pass = 0; pass < 12; pass++) {
  for (const i of [pass % 2, 1 - pass % 2]) {
    const start = performance.now();
    methods[i]();
    if (pass) times[i].push(performance.now() - start);
  }
}
console.table([a, b].map((engine, i) => ({
  method: i ? 'shared' : 'separate',
  medianMs: times[i].sort((x, y) => x - y)[5],
  wasmMiB: engine.memoryBytes / 2 ** 20,
})));

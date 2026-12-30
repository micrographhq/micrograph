// node bench/series.mjs. One `variants` call against a call for each result, for a responsive set in two formats.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../micrograph.mjs';
import { inputs } from './inputs.mjs';

const module = await WebAssembly.compile(readFileSync('micrograph.wasm'));
const requests = ['jpeg', 'webp'].flatMap(format => [320, 640, 1280].map(width => ({ width, format })));
for (const [name, input] of await inputs()) {
  const separate = await load(module), shared = await load(module);
  const methods = [
    () => requests.map(options => separate.thumbnail(input, options)),
    () => shared.variants(input, requests),
  ];
  assert.deepEqual(methods[0](), methods[1]());
  const times = [[], []];
  for (let pass = 0; pass < 7; pass++) {
    for (const i of [pass % 2, 1 - pass % 2]) {
      const start = performance.now();
      methods[i]();
      times[i].push(performance.now() - start);
    }
  }
  const [single, variants] = times.map(t => t.sort((a, b) => a - b)[3]);
  console.log(name, 'separate', single.toFixed(1), 'ms, variants', variants.toFixed(1), 'ms,', (single / variants).toFixed(1) + 'x');
}

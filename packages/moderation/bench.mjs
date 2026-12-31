// Local evaluation only. Never log image paths or upload the data.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { load } from '@micrograph/core';
import { loadModerator } from './index.mjs';

const manifest = process.argv[2];
const rows = manifest ? JSON.parse(await readFile(manifest, 'utf8')) :
  ['glasses', 'lookout', 'pachinko', 'railway', 'redlight'].map(name => ({
    file: new URL('../../worker/public/examples/' + name + '.jpg', import.meta.url), label: 'ordinary'
  }));
if (!rows.length || rows.some(row => !['ordinary', 'explicit'].includes(row.label))) {
  throw new Error('Expected a nonempty array with ordinary or explicit labels');
}
const image = row => readFile(manifest ? resolve(dirname(manifest), row.file) : row.file);
const asset = name => readFile(new URL(name, import.meta.url));
const wasm = await asset('moderation.wasm'), model = await asset('model.bin');
const core = await asset('../../micrograph.wasm');
const start = performance.now();
const engine = await load(core);
const moderator = await loadModerator({ engine, wasm, model });
console.log({ loadMs: performance.now() - start, model: model.length, wasm: wasm.length, core: core.length });
const positive = rows.filter(row => row.label === 'explicit').length;
const negative = rows.length - positive;
console.log({ explicit: positive, ordinary: negative });
if (!positive) console.warn('No explicit examples. Miss rate cannot be measured.');
const configs = [44, 32, 16, 0].map(merges => ({ merges }));
configs.push({ merges: 44, retry: true });
for (const config of configs) {
  moderator.check(await image(rows[0]), config);
  const times = [];
  let missed = 0, cleared = 0, held = 0, unsure = 0;
  for (const row of rows) {
    const bytes = await image(row);
    const t = performance.now();
    const { verdict } = moderator.check(bytes, config);
    times.push(performance.now() - t);
    if (verdict === 'unsure') unsure++;
    if (row.label === 'explicit') missed += verdict === 'clear';
    else {
      cleared += verdict === 'clear';
      held += verdict === 'explicit';
    }
  }
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(times.length * p) - 1];
  console.log({ ...config, p50ms: percentile(0.5), p95ms: percentile(0.95),
    moderatorBytes: moderator.memoryBytes, unsure, missed, cleared, held,
    missRate: positive ? missed / positive : null,
    ordinaryClearRate: negative ? cleared / negative : null,
    falseHoldRate: negative ? held / negative : null });
}

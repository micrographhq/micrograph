// Compare reports from npm run baseline on the same machine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [old, now] = process.argv.slice(2).map(file => JSON.parse(readFileSync(file)));
if (!old || !now) throw Error('Usage: node bench/budgets.mjs before.json after.json');
for (const key of ['corpus', 'cpu', 'node', 'sharp']) assert.equal(now[key], old[key], 'Different ' + key);
const problems = [];
function limit(label, actual, bound) {
  if (!Number.isFinite(actual) || !Number.isFinite(bound) || actual > bound) problems.push(label + ' exceeded its budget');
}
limit('Compressed Wasm', now.gzipBytes, old.gzipBytes * 1.01);
for (const size of [512, 2048]) {
  for (const build of ['native', 'wasm']) {
    const [before, after] = [old, now].map(report => report.rows.find(row => row.build === build && row.size === size));
    for (const key of ['medianMs', 'p95Ms', 'peakGrowthMiB', 'meanBytes']) {
      limit([build, size, key].join(' '), after[key], before[key] * (key === 'meanBytes' ? 1.01 : 1.05));
    }
  }
  const [before, after] = [old, now].map(report => report.quality.filter(row => row.size === size));
  assert.ok(before.length > 0 && before.length === after.length, 'Incomplete quality data');
  for (const row of before) {
    const result = after.find(item => item.file === row.file);
    limit(row.file + ' at ' + size + ' SSIMULACRA2 loss', row.score - result.score, 0.2);
    limit(row.file + ' at ' + size + ' detail loss', row.detail - result.detail, 0.01);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log('Within baseline budgets');

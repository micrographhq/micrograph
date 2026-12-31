// Run from the root. Use fresh processes for timings, then measure quality separately.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { careful, compare, pixels, sample } from './looks.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const corpus = readFileSync('bench/photo-corpus.json');
const { photos } = JSON.parse(corpus);
const quick = (...args) => execFileSync(process.execPath, ['bench/quick.mjs', ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const read = photo => readFileSync('photos/' + photo.file);
quick('--download');
for (const photo of photos) assert.equal(digest(read(photo)), photo.sha256, photo.file);
execFileSync('sh', ['native/build.sh', '--bench'], { stdio: 'inherit' });
const wasm = readFileSync('micrograph.wasm');
const report = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  cpu: cpus()[0].model, node: process.version, sharp: sharp.versions.sharp,
  corpus: digest(corpus), wasm: digest(wasm), gzipBytes: gzipSync(wasm, { level: 9 }).length,
  rows: [], photos: [],
};
for (const size of [512, 2048]) {
  const rounds = { native: [], wasm: [] };
  for (let i = 0; i < 3; i++) {
    for (const build of i === 1 ? ['wasm', 'native'] : ['native', 'wasm']) {
      const result = JSON.parse(quick('--child', '.', build, String(size)));
      if (rounds.native.length) assert.deepEqual(result.hashes, rounds.native[0].hashes, build + ' parity at ' + size);
      rounds[build].push(result);
    }
  }
  for (const [build, runs] of Object.entries(rounds)) {
    const times = photos.map((_, i) => quantile(runs.map(r => r.times[i]), 0.5));
    report.rows.push({ build, size, medianMs: quantile(times, 0.5), p95Ms: quantile(times, 0.95),
      peakGrowthMiB: quantile(runs.map(r => r.memory), 0.5), meanBytes: mean(runs[0].lengths) });
    photos.forEach(({ file }, i) => report.photos.push({ file, build, size, ms: times[i],
      bytes: runs[0].lengths[i], hash: runs[0].hashes[i] }));
  }
}
console.table(report.rows);
const engine = await load(wasm);
report.quality = [];
for (const size of [512, 2048]) {
  for (const photo of photos) {
    const bytes = read(photo);
    const output = engine.thumbnail(bytes, { size });
    const expected = sample(await careful(bytes, size));
    const actual = sample(await pixels(sharp(output)));
    const { score, detail } = compare(expected, actual);
    let error = 0;
    for (let i = 0; i < actual.data.length; i++) error += (actual.data[i] - expected.data[i]) ** 2;
    const psnr = 10 * Math.log10(65025 * actual.data.length / (error || 1));
    report.quality.push({ file: photo.file, size, score, detail, psnr });
  }
}
mkdirSync('out/bench', { recursive: true });
writeFileSync('out/bench/baseline.json', JSON.stringify(report, null, 2) + '\n');
console.log('Saved out/bench/baseline.json');

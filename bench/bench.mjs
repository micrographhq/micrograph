import fs from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { make } from './libs.mjs';

const [, , name, repetitions = '3', directory = 'photos', requestJSON = '{}', qualitiesPath] = process.argv;
const reps = Number(repetitions);
const request = JSON.parse(requestJSON);
const qualities = qualitiesPath ? JSON.parse(fs.readFileSync(qualitiesPath, 'utf8')) : null;
const qualityFor = file => {
  const value = qualities ? qualities[file] : 80;
  if (!Number.isInteger(value) || value < 1 || value > 100) throw new Error(`Missing or invalid quality for ${file}`);
  return value;
};
if (!Number.isInteger(reps) || reps < 1 || !name) {
  throw new Error('Usage: node bench/bench.mjs library [repetitions] [photo directory or file] [request JSON] [per-photo qualities JSON]');
}
const files = fs.statSync(directory).isFile()
  ? [[directory.split('/').at(-1), fs.readFileSync(directory)]]
  : fs.readdirSync(directory).filter(x => /\.jpe?g$/i.test(x)).sort().map(file => [file, fs.readFileSync(directory + '/' + file)]);
if (!files.length) throw new Error('No JPEG files found');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
if (qualities) for (const [file] of files) qualityFor(file);
const inputs = files.map(([file, bytes]) => ({ file, bytes: bytes.length, sha256: digest(bytes) }));
let commit;
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch { /* release archives have no .git */ }

const peak = () => process.resourceUsage().maxRSS / 1024;
const rss = () => process.memoryUsage.rss() / 1048576;
const preInit = rss();
const preInitPeak = peak();
const start = performance.now();
const resize = await make(name, request);
const initMs = performance.now() - start;
const postInit = rss();
const cold = performance.now();
await resize(files[0][1], qualityFor(files[0][0]));
const firstResizeMs = performance.now() - cold;
for (const [file, bytes] of files.slice(1, 3)) await resize(bytes, qualityFor(file));

const warmPeak = peak();
const samples = Object.fromEntries(files.map(([file]) => [file, []]));
const outputBytes = {};
for (let pass = 0; pass < reps; pass++) {
  for (const [file, bytes] of files) {
    const before = performance.now();
    const result = await resize(bytes, qualityFor(file));
    samples[file].push(performance.now() - before);
    outputBytes[file] = result.byteLength;
  }
}
const peakMiB = peak();
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const med = Object.fromEntries(Object.entries(samples).map(([file, times]) => [file, median(times)]));
const all = Object.values(samples).flat().sort((a, b) => a - b);
const percentile = p => all[Math.ceil(all.length * p) - 1];
console.log(JSON.stringify({
  name, commit, node: process.version, platform: process.platform, arch: process.arch,
  cpu: os.cpus()[0]?.model, reps, quality: qualities ? null : 80, qualities: qualities ?? undefined, size: request.width ?? 800, request, inputs, outputBytes,
  binarySHA256: resize.mem ? digest(fs.readFileSync('micrograph.wasm')) : undefined,
  initMs, firstResizeMs, p95Ms: percentile(.95), p99Ms: percentile(.99),
  rss: peakMiB, memoryMiB: { preInit, preInitPeak, postInit, warmPeak, peak: peakMiB, peakGrowth: peakMiB - preInitPeak, warmPeakGrowth: peakMiB - warmPeak },
  wasm: resize.mem?.() / 1048576 || undefined,
  med, samples, total: Object.values(med).reduce((a, b) => a + b, 0),
}));

process.exit(0); // wasm-vips keeps its worker threads alive.

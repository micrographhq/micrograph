// Peak memory for one resize: each image, library and repeat gets its own new Node process, so nothing
// left over from an earlier image counts. Loading the library counts, as does Wasm compilation.
// node bench/memory.mjs 2048                  the per-image qualities of bench/retime.mjs
// node bench/memory.mjs 512 3 photos '{}'     every library at quality 80, with more request options in the JSON
// The photos can also be one file.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const MiB = 1048576;
const [, , edge = '2048', second = '3', third = 'photos', quality, name, requestJSON = '{}'] = process.argv;
const size = Number(edge);

if (name) {
  // Child: second is the photo.
  const { make } = await import('./libs.mjs');
  const bytes = readFileSync(second);
  const peak = () => process.resourceUsage().maxRSS / 1024;
  const before = process.memoryUsage.rss() / MiB, beforePeak = peak();
  const resize = await make(name, { width: size, height: size, ...JSON.parse(requestJSON) });
  const loaded = process.memoryUsage.rss() / MiB;
  const output = await resize(bytes, Number(quality));
  // Growth over the higher of the two starting points, so an earlier spike can't hide or add memory.
  console.log(JSON.stringify({ total: peak() - before, strict: peak() - Math.max(before, beforePeak), working: peak() - loaded, bytes: output.length }));
  process.exit(0);
}

const request = quality; // the fourth argument, when this is the parent
const names = ['native', 'micrograph', 'sharp', 'sharp-mozjpeg'];
if (request) names.push('wasm', ...(JSON.parse(request).format ? [] : ['jsquash']));
else if (size === 2048) names.push('wasm', 'jsquash-default');
const single = statSync(third).isFile();
const sweep = 'out/bench/size-sweep/';
const photos = single ? [''] : readdirSync(third).filter(file => /\.jpe?g$/i.test(file)).sort();
const maps = Object.fromEntries(names.map(name => {
  if (request) return [name, Object.fromEntries(photos.map(file => [file, 80]))];
  const path = [`confirmed-${size}-${name}-qualities.json`, `qualities-${size}-${name}.json`].map(file => sweep + file).find(existsSync);
  return [name, JSON.parse(readFileSync(path))];
}));
const files = Object.keys(maps.native);
const jobs = [];
for (let r = 0; r < Number(second); r++) for (const file of files) for (const name of names) jobs.push({ name, file });
const results = Object.fromEntries(names.map(name => [name, Object.fromEntries(files.map(file => [file, []]))]));
const run = promisify(execFile);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = jobs.shift());) {
    const { stdout } = await run(process.execPath, [import.meta.filename, edge, single ? third : `${third}/${job.file}`, '-', String(maps[job.name][job.file]), job.name, request ?? '{}']);
    results[job.name][job.file].push(JSON.parse(stdout));
  }
}));
const median = values => { const s = [...values].sort((a, b) => a - b), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2; };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const summary = { size, photos: files.length, repeats: Number(second), libraries: {} };
for (const name of names) summary.libraries[name] = Object.fromEntries(['total', 'strict', 'working'].map(key => {
  const each = files.map(file => median(results[name][file].map(one => one[key])));
  return [key, { mean: mean(each), least: Math.min(...each), most: Math.max(...each) }];
}));
mkdirSync('out/bench/memory', { recursive: true });
writeFileSync(`out/bench/memory/${single ? 'one' : 'photos'}-${size}${request ? '-q80' + request.replace(/\W+/g, '-') : ''}.json`, JSON.stringify({ ...summary, results }, null, 1) + '\n');
for (const [name, v] of Object.entries(summary.libraries)) console.log(name, Object.entries(v).map(([k, x]) => `${k} ${x.mean.toFixed(1)} (${x.least.toFixed(1)}-${x.most.toFixed(1)})`).join('  '));

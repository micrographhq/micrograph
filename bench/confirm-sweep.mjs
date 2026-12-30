// Confirm the selected size with whole-image quality scores on every photo, then retime all 50.
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { make } from './libs.mjs';

const [, , edge, directory = 'photos', output = 'out/bench/size-sweep'] = process.argv;
const size = Number(edge);
if (!Number.isInteger(size) || size < 1 || size > 4096) throw new Error('Provide the selected output size');
const format = process.env.QUALITY_FORMAT ?? 'jpeg';
const reference = format === 'webp' ? 'sharp' : 'sharp-mozjpeg';
const libraries = ['native', 'micrograph', reference];
const tolerance = 0.25;
const seed = join(output, `quality-${size}.json`);
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

function run(filename, args, env = {}) {
  const path = join(output, filename), temp = path + '.partial';
  console.error(filename);
  const fd = openSync(temp, 'w');
  let child;
  try { child = spawnSync(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', fd, 'inherit'] }); }
  finally { closeSync(fd); }
  if (child.status !== 0) throw new Error(`Benchmark failed: ${args.join(' ')}`, { cause: child.error });
  const result = JSON.parse(readFileSync(temp));
  renameSync(temp, path);
  return result;
}

const qualityPath = join(output, `confirmed-${size}-quality.json`);
let result;
if (existsSync(qualityPath)) result = JSON.parse(readFileSync(qualityPath));
else {
  const full = run(`full-${size}-q80.json`, ['bench/equal-quality.mjs', directory, '4', String(size), reference, 'micrograph'], { QUALITY_FORMAT: format, QUALITY_SAMPLE_ABOVE: '4096', QUALITY_SEED_RESULTS: seed });
  if (full.sampling !== 'whole image') throw new Error('Expected whole-image comparisons');
  const failed = full.photos.filter(photo => !photo.native.matched || !photo.micrograph.matched);
  // A photo that cannot reach MozJPEG Q80 gets a shared target based on Micrograph Q80 instead.
  if (failed.length) {
    const subset = join(output, `confirmed-${size}-fallback`);
    mkdirSync(subset, { recursive: true });
    for (const photo of failed) {
      const path = join(subset, photo.file);
      if (!existsSync(path)) symlinkSync(resolve(directory, photo.file), path);
    }
    const adjusted = run(`full-${size}-fallback.json`, ['bench/equal-quality.mjs', subset, '2', String(size), 'micrograph', reference], { QUALITY_FORMAT: format, QUALITY_SAMPLE_ABOVE: '4096', QUALITY_SEED_RESULTS: '', QUALITY_KEEP_CURVE: '1' });
    const [nativeResize, wasmResize] = await Promise.all(['native', 'micrograph'].map(name => make(name, { width: size, height: size, format })));
    for (const photo of adjusted.photos) {
      const bytes = readFileSync(join(directory, photo.file));
      const [native, wasm] = await Promise.all([nativeResize(bytes, 80), wasmResize(bytes, 80)]);
      if (Buffer.compare(native, wasm) !== 0) throw new Error(`Native and Wasm differ on ${photo.file}`);
      // Pick the closest measured reference score that is no more than tolerance above Micrograph.
      const candidate = photo[reference].curve.filter(one => one.score <= photo.micrograph.score + tolerance).sort((a, b) => b.score - a.score)[0];
      if (!candidate) throw new Error(`Cannot find a common quality for ${photo.file}`);
      const target = candidate.score;
      const micrograph = { ...photo.micrograph, target, matched: photo.micrograph.score >= target - tolerance };
      const replacement = { file: photo.file, native: { ...micrograph }, micrograph, [reference]: { ...candidate, target, matched: true }, adjustedReference: true };
      full.photos[full.photos.findIndex(one => one.file === photo.file)] = replacement;
    }
  }
  result = { ...full, fallbackCount: failed.length };
  writeFileSync(qualityPath, JSON.stringify(result, null, 2) + '\n');
}
if (result.photos.length !== 50 || result.photos.some(photo => libraries.some(name => !photo[name].matched))) throw new Error('Full-corpus quality match required for the headline');
const confirmed = { size, format, reference, photos: result.photos.length, sampling: result.sampling, tolerance, fallbackCount: result.fallbackCount };
for (const name of libraries) {
  const qualities = Object.fromEntries(result.photos.map(photo => [photo.file, photo[name].quality]));
  const mapPath = join(output, `confirmed-${size}-${name}-qualities.json`);
  writeFileSync(mapPath, JSON.stringify(qualities, null, 2) + '\n');
  const timed = run(`confirmed-${size}-${name}.json`, ['bench/bench.mjs', name, '3', directory, JSON.stringify({ width: size, height: size, format }), mapPath]);
  for (const photo of result.photos) if (timed.outputBytes[photo.file] !== photo[name].bytes) throw new Error(`Output changed on ${photo.file}`);
  confirmed[name] = { ms: mean(Object.values(timed.med)), KB: mean(Object.values(timed.outputBytes)) / 1000, score: mean(result.photos.map(photo => photo[name].score)), meanQuality: mean(Object.values(qualities)), worstScoreDelta: Math.min(...result.photos.map(photo => photo[name].score - photo[reference].score)) };
}
writeFileSync(join(output, `confirmed-${size}.json`), JSON.stringify(confirmed, null, 2) + '\n');
console.log(JSON.stringify(confirmed, null, 2));

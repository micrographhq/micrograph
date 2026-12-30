// Full corpus size sweep. Time one library at a time, then match each photo to MozJPEG Q80.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const resume = args.includes('--resume');
const webp = args.includes('--webp');
const format = webp ? 'webp' : 'jpeg';
const positional = args.filter(arg => arg !== '--resume' && arg !== '--webp');
const [directory = 'photos', output = webp ? 'out/bench/webp-sweep' : 'out/bench/size-sweep'] = positional;
const sizes = webp ? [512, 1024, 2048] : [256, 512, 800, 1024, 1536, 2048];
const libraries = webp ? ['native', 'micrograph', 'sharp'] : ['native', 'micrograph', 'sharp', 'sharp-mozjpeg'];
const reference = webp ? 'sharp' : 'sharp-mozjpeg';
const request = size => JSON.stringify({ width: size, height: size, ...(webp ? { format } : {}) });
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const files = readdirSync(directory).filter(file => /\.jpe?g$/i.test(file)).sort();
if (!files.length) throw new Error('No JPEGs found');
const hashes = new Map(files.map(file => [file, createHash('sha256').update(readFileSync(join(directory, file))).digest('hex')]));
mkdirSync(output, { recursive: true });

function run(file, command, valid, env = {}) {
  const path = join(output, file);
  if (resume && existsSync(path)) {
    try {
      const result = JSON.parse(readFileSync(path));
      if (valid(result)) return result;
    } catch { /* Restart an interrupted result. */ }
  }
  console.error(file);
  const temp = path + '.partial';
  const fd = openSync(temp, 'w');
  let child;
  try { child = spawnSync(process.execPath, command, { env: { ...process.env, ...env }, stdio: ['ignore', fd, 'inherit'] }); }
  finally { closeSync(fd); }
  if (child.status !== 0) throw new Error(`Benchmark failed: ${command.join(' ')}`, { cause: child.error });
  const result = JSON.parse(readFileSync(temp));
  if (!valid(result)) throw new Error(`Incomplete benchmark: ${file}`);
  renameSync(temp, path);
  return result;
}

function validTiming(result, size, names, name) {
  return result.name === name && result.reps === 3 && result.request.width === size && result.request.height === size && (result.request.format ?? 'jpeg') === format && result.inputs.length === names.length && result.inputs.every(({ file, sha256 }, i) => file === names[i] && hashes.get(file) === sha256);
}

const fixed = {};
if (!webp) for (const size of sizes) {
  fixed[size] = {};
  for (const name of libraries) fixed[size][name] = run(`fixed-${size}-${name}.json`, ['bench/bench.mjs', name, '3', directory, request(size)], result => validTiming(result, size, files, name) && result.quality === 80);
}

// Quality comparisons don't measure timings, so the score searches can run on multiple workers.
const quality = {};
for (const size of sizes) quality[size] = run(`quality-${size}.json`, ['bench/equal-quality.mjs', directory, '4', String(size), reference, webp ? 'micrograph' : 'micrograph,sharp'], result => result.size === size && result.reference === reference && (result.format ?? 'jpeg') === format && result.photos.length === files.length && result.photos.every((photo, i) => photo.file === files[i] && libraries.every(name => Object.hasOwn(photo, name))), { QUALITY_FORMAT: format });

const summary = [];
for (const size of sizes) {
  const measured = quality[size];
  const common = measured.photos.filter(photo => libraries.every(name => photo[name].matched));
  if (!common.length) throw new Error(`No common quality matches at ${size} px`);
  const matchedNames = common.map(photo => photo.file);
  let input = directory;
  if (common.length !== files.length) {
    input = join(output, `matched-${size}-photos`);
    mkdirSync(input, { recursive: true });
    for (const file of matchedNames) {
      const path = join(input, file);
      if (!existsSync(path)) symlinkSync(resolve(directory, file), path);
    }
  }
  const row = { size, photos: files.length, matchedPhotos: common.length, sampling: measured.sampling, tolerance: measured.tolerance, fixed: {}, matched: {} };
  let hardware;
  for (const name of libraries) {
    if (!webp) {
      const baseline = fixed[size][name];
      row.fixed[name] = {
        ms: mean(Object.values(baseline.med)), KB: mean(Object.values(baseline.outputBytes)) / 1000,
        score: mean(measured.photos.map(photo => (photo[name].at80 ?? photo[name]).score)),
      };
    }
    const map = Object.fromEntries(common.map(photo => [photo.file, photo[name].quality]));
    const mapPath = join(output, `qualities-${size}-${name}.json`);
    writeFileSync(mapPath, JSON.stringify(map, null, 2) + '\n');
    const timed = run(`matched-${size}-${name}.json`, ['bench/bench.mjs', name, '3', input, request(size), mapPath], result => validTiming(result, size, matchedNames, name) && Object.entries(map).every(([file, q]) => result.qualities?.[file] === q));
    for (const photo of common) if (timed.outputBytes[photo.file] !== photo[name].bytes) throw new Error(`Output size changed: ${size} ${name} ${photo.file}`);
    hardware ??= { platform: timed.platform, cpu: timed.cpu };
    row.matched[name] = {
      ms: mean(Object.values(timed.med)), KB: mean(Object.values(timed.outputBytes)) / 1000,
      score: mean(common.map(photo => photo[name].score)),
      meanQuality: mean(Object.values(map)),
      worstScoreDelta: Math.min(...common.map(photo => photo[name].score - photo[reference].score)),
    };
  }
  summary.push(row);
  // Preserve complete partial results to make a long run easy to resume.
  writeFileSync(join(output, 'summary.json'), JSON.stringify({ reference, format, ...hardware, rows: summary }, null, 2) + '\n');
}
console.table(summary.map(({ size, matchedPhotos, matched }) => ({ size, matchedPhotos, Native: (matched[reference].ms / matched.native.ms).toFixed(2), Wasm: (matched[reference].ms / matched.micrograph.ms).toFixed(2), 'Native KB': matched.native.KB.toFixed(1), 'Reference KB': matched[reference].KB.toFixed(1), 'Native score': matched.native.score.toFixed(1), 'Reference score': matched[reference].score.toFixed(1) })));

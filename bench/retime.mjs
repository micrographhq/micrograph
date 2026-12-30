// Time libraries in turns at the per-photo qualities size-sweep.mjs or confirm-sweep.mjs found, so
// background load reaches all of them alike. Each turn is a new process that makes three passes after a warm-up.
// node bench/retime.mjs 2048 [jpeg|webp] [rounds] [photo directory]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , edge, format = 'jpeg', rounds = '3', directory = 'photos'] = process.argv;
const size = Number(edge);
const sweep = format === 'webp' ? 'out/bench/webp-sweep' : 'out/bench/size-sweep';
const reference = format === 'webp' ? 'sharp' : 'sharp-mozjpeg';
const names = format === 'webp' ? ['native', 'micrograph', 'sharp', ...(size === 2048 ? ['wasm'] : [])] : ['native', 'micrograph', 'sharp', 'sharp-mozjpeg', ...(size === 2048 ? ['wasm', 'jsquash-default'] : [])];
const output = 'out/bench/retime';
mkdirSync(output, { recursive: true });

function qualities(name) {
  for (const file of [`confirmed-${size}-${name}-qualities.json`, `qualities-${size}-${name}.json`]) {
    if (existsSync(join(sweep, file))) return join(sweep, file);
  }
  throw new Error(`No qualities for ${name} at ${size} px`);
}

// The same libvips with a thread for each core, which is sharp's own default on a Mac.
const turns = [...names.map(name => ({ key: name, name })), ...(size === 2048 ? [{ key: reference + ', all cores', name: reference, env: { SHARP_THREADS: '0' } }] : [])];
for (const turn of turns) turn.map = qualities(turn.name);
const common = Object.keys(JSON.parse(readFileSync(turns[0].map))).filter(file => turns.every(({ map }) => Object.hasOwn(JSON.parse(readFileSync(map)), file)));
const times = Object.fromEntries(turns.map(({ key }) => [key, Object.fromEntries(common.map(file => [file, []]))]));
const bytes = {};
let input = directory;
if (common.length < 50) input = join(sweep, `matched-${size}-photos`);

for (let round = 0; round < Number(rounds); round++) {
  for (let k = 0; k < turns.length; k++) {
    const { key, name, map, env } = turns[(k + round) % turns.length];
    console.error(`round ${round + 1}, ${key}`);
    const child = spawnSync(process.execPath, ['bench/bench.mjs', name, '3', input, JSON.stringify({ width: size, height: size, format }), map], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (child.status !== 0) throw new Error(child.stderr);
    const result = JSON.parse(child.stdout);
    for (const file of common) times[key][file].push(...result.samples[file]);
    bytes[key] = result.outputBytes;
  }
}

const median = values => { const s = [...values].sort((a, b) => a - b), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2; };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const med = Object.fromEntries(turns.map(({ key }) => [key, common.map(file => median(times[key][file]))]));
// The 95% range for the ratio of means, from resampling the photos.
let seed = 1;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
function range(a, b) {
  const ratios = Array.from({ length: 5000 }, () => {
    let x = 0, y = 0;
    for (let i = 0; i < a.length; i++) { const k = Math.floor(random() * a.length); x += a[k]; y += b[k]; }
    return x / y;
  }).sort((p, q) => p - q);
  return [ratios[125], ratios[4875]];
}
const summary = { size, format, photos: common.length, rounds: Number(rounds), samplesPerPhoto: Number(rounds) * 3, libraries: {} };
for (const { key } of turns) {
  const versus = Object.fromEntries(['native', 'micrograph'].map(us => {
    const each = med[key].map((ms, i) => ms / med[us][i]);
    return [us, { ratio: mean(med[key]) / mean(med[us]), range: range(med[key], med[us]), least: Math.min(...each), median: median(each), most: Math.max(...each) }];
  }));
  summary.libraries[key] = { ms: mean(med[key]), KB: mean(common.map(file => bytes[key][file])) / 1000, versus };
}
writeFileSync(join(output, `${format}-${size}.json`), JSON.stringify({ ...summary, files: common, med, times }, null, 1) + '\n');
console.log(JSON.stringify(summary, null, 1));

// npm run quality [-- ref]. Checks that images look no worse than with the engine at a Git ref, origin/main by default.
// Unlike speed, none of this depends on how busy the computer is, so it uses every core. Each result is compared with
// a careful resize by sharp. Fails when a case goes over a limit below, and saves a picture of each that looks worse.
// Prints the cases that changed, and writes the numbers for all of them to out/bench/quality/results.json.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import sharp from 'sharp';
import { cameras, inputs } from './inputs.mjs';
import { careful, compare, pixels, sample, smartFocus } from './looks.mjs';
import { change, checkOut, sides } from './sides.mjs';

// What a change may cost in any one case: points of SSIMULACRA2, share of the finest detail, file size, memory (which
// grows in steps of 64 KiB), and how far a smart crop may move, as a share of the side it cuts.
const LIMITS = { score: 0.2, detail: 0.01, bytes: 1.01, memory: 1.05, focus: 0.05 };
const NEAR = { '-10%': 0.9, '-3%': 0.97, exactly: 1, '+3%': 1.03, '+10%': 1.1 };
const EXAMPLES = 'worker/public/examples/';
const OUT = 'out/bench/quality/';

/**
 * JPEGs decode at 1/8, 1/4, 1/2 or full size, and the rest is resampled. An image just above one of those sizes looks
 * soft if it is made from the smaller decode, so these sizes lie on both sides of each. PNG output shows
 * the decode and resize alone, since JPEG or WebP compression would hide small losses.
 */
function boundaries(files) {
  return files.flatMap(({ camera, kind, width, path }) => [8, 4, 2].flatMap(part =>
    Object.entries(NEAR).flatMap(([where, near]) => {
      const size = Math.round(width / part * near);
      if (size > 4096) return []; // the largest the engine makes
      const one = { name: `${camera} ${kind}, 1/${part} ${where}`, path, options: { size, format: 'png' } };
      return [one];
    })));
}

async function cases() {
  const examples = readdirSync(EXAMPLES).filter(name => name.endsWith('.jpg')).map(name => [name, EXAMPLES + name]);
  // The inputs are the lookout image in several kinds of file.
  const kinds = (await inputs()).map(([name]) => [name, 'out/bench/' + name]);
  const compressed = [...kinds, ...examples.filter(([name]) => name !== 'lookout.jpg')].flatMap(([name, path]) =>
    ['jpeg', 'webp'].map(format => ({ name: `${name}, ${format} 800`, path, options: { size: 800, format } })));
  // 800x600 before the crop, so that each crop is whole pixels of it.
  const crops = kinds.flatMap(([name, path]) => ['left', 'right'].map((position, i) =>
    ({ name: `${name}, crop ${position}`, path, options: { width: 600, height: 600, position, format: 'png' }, cut: { left: i * 200, top: 0, width: 600, height: 600 } })));
  const smart = [...kinds, ...examples].flatMap(([name, path]) => [[96, 96], [60, 120], [160, 60]].map(([width, height]) =>
    ({ name: `${name}, smart ${width}x${height}`, path, box: [width, height] })));
  return [...boundaries(await cameras()), ...compressed, ...crops, ...smart];
}

let engines;

async function measure({ name, path, options, cut, box }) {
  engines ??= await sides();
  const bytes = readFileSync(path);
  // New engines, since memory never shrinks.
  const [before, now] = await Promise.all(engines.map(side => side.load(side.module)));
  if (box) {
    const focus = [await smartFocus(before, bytes, ...box), await smartFocus(now, bytes, ...box)];
    return { focus, same: focus[0] === focus[1], worse: Math.abs(focus[1] - focus[0]) > LIMITS.focus ? ['crop moved'] : [] };
  }
  const files = [before, now].map(engine => engine.thumbnail(bytes, options));
  const memory = [before, now].map(engine => engine.memoryBytes ?? engine.memory.buffer.byteLength);
  const same = Buffer.compare(...files) === 0;
  const full = await careful(bytes, options.size ?? 800);
  const expected = sample(cut ? await pixels(sharp(full.data, { raw: full.info }).extract(cut)) : full);
  const actual = [];
  for (const file of same ? files.slice(1) : files) actual.push(sample(await pixels(sharp(file))));
  const looks = actual.map(image => compare(expected, image));
  if (same) looks.push(looks[0]);
  const worse = [];
  if (looks[1].score < looks[0].score - LIMITS.score) worse.push('score');
  if (looks[1].detail < looks[0].detail - LIMITS.detail) worse.push('detail');
  const softer = worse.length > 0;
  // A PNG's size says how much detail is left, not how well it is compressed.
  if (options.format !== 'png' && files[1].length > files[0].length * LIMITS.bytes) worse.push('size');
  if (memory[1] > memory[0] * LIMITS.memory) worse.push('memory');
  const picture = softer ? await save(name, [expected, ...actual]) : undefined;
  return { looks, same: same && Math.abs(memory[1] / memory[0] - 1) < 0.02, bytes: files.map(file => file.length), memory, worse, picture };
}

/** The careful resize, the result before and the one now, side by side at twice the size. */
async function save(name, images) {
  const { width, height } = images[0].info;
  const path = OUT + name.replace('/', '-').replace(/[^\w.+-]+/g, ' ').trim().replaceAll(' ', '-') + '.png';
  const row = await sharp({ create: { width: width * images.length, height, channels: 3, background: 'black' } })
    .composite(images.map(({ data, info }, i) => ({ input: data, raw: info, left: i * width, top: 0 }))).png().toBuffer();
  await sharp(row).resize(width * images.length * 2, null, { kernel: 'nearest' }).png().toFile(path);
  return path;
}

/** Each case's result, from a thread for each core. */
async function share(list) {
  const results = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), 8) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url));
    const give = () => next < list.length ? worker.postMessage([next, list[next++]]) : resolve(worker.terminate());
    worker.on('message', ([index, result]) => { results[index] = result; give(); });
    worker.on('error', reject);
    give();
  })));
  return results;
}

/** Prints the comparison with `ref`, of `list` or every case, and returns whether everything is within the limits. */
export async function quality(ref, list) {
  checkOut(ref);
  mkdirSync(OUT, { recursive: true });
  list ??= await cases();
  const results = await share(list);
  const looks = {}, crops = {}, failures = [];
  for (const [i, { name }] of list.entries()) {
    const { looks: pair, same, bytes, memory, focus, worse, picture } = results[i];
    if (worse.length) failures.push(`${name}: ${worse.join(', ')}${picture ? ` (${picture})` : ''}`);
    if (same) continue;
    if (focus) crops[name] = { 'middle before': +focus[0].toFixed(2), 'middle now': +focus[1].toFixed(2) };
    else looks[name] = {
      'score before': +pair[0].score.toFixed(2), 'score now': +pair[1].score.toFixed(2),
      'detail before': +pair[0].detail.toFixed(3), 'detail now': +pair[1].detail.toFixed(3),
      size: change(...bytes), 'memory MiB': memory.map(n => (n / 2 ** 20).toFixed(1)).join(' to '),
    };
  }
  writeFileSync(OUT + 'results.json', JSON.stringify(list.map(({ name }, i) => ({ name, ...results[i] })), null, 1));
  for (const table of [looks, crops]) if (Object.keys(table).length) console.table(table);
  console.log(`${results.filter(({ same }) => same).length} of ${list.length} quality cases are the same as ${ref}`);
  console.log(failures.length ? `${failures.length} went over a limit:\n${failures.join('\n')}` : 'None looks worse, is bigger or takes more memory');
  return failures.length === 0;
}

if (!isMainThread) {
  sharp.concurrency(1);
  parentPort.on('message', async ([index, one]) => parentPort.postMessage([index, await measure(one)]));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!await quality(process.argv[2] ?? 'origin/main')) process.exitCode = 1;
}

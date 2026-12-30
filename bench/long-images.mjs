// Makes the images for bench/long-run.mjs: node bench/long-images.mjs [count]
// Every file is a different random crop of a photo in photos/, at a random size and in a random format, with a random
// request beside it in jobs.json. The seed is fixed, so the same count always gives the same set. 5,000 take about 4 GB.
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import sharp from 'sharp';

const directory = 'out/bench/long/';
const count = Number(process.argv[2] ?? 5000);
const photos = readdirSync('photos').filter(file => /\.jpe?g$/i.test(file)).sort();

// mulberry32, seeded by the image's number, so an image does not depend on which process makes it.
function random(seed) {
  return () => {
    let t = seed = seed + 0x6D2B79F5 | 0;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const pick = (roll, weights) => {
  for (const [name, weight] of Object.entries(weights)) if ((roll -= weight) < 0) return name;
  return Object.keys(weights).at(-1);
};
const spread = (roll, least, most) => least * (most / least) ** roll; // as many small as large, by ratio

const encode = {
  'jpeg': image => image.jpeg({ quality: 88 }),
  'jpeg-444': image => image.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }),
  'jpeg-progressive': image => image.jpeg({ quality: 85, progressive: true }),
  'webp': image => image.webp({ quality: 85, effort: 1 }),
  'webp-lossless': image => image.webp({ lossless: true, effort: 0 }),
  'png': image => image.png({ compressionLevel: 4 }),
  'png-alpha': image => image.png({ compressionLevel: 4 }),
  'gif': image => image.gif({ effort: 1 }),
};
// The largest input, in megapixels.
const largest = { 'webp': 12, 'webp-lossless': 4, 'png': 8, 'png-alpha': 4, 'gif': 1 };

async function build(i, { data, info }) {
  const roll = random(i * 7919 + 1);
  const input = pick(roll(), {
    'jpeg': 0.5, 'jpeg-444': 0.08, 'jpeg-progressive': 0.14, 'webp': 0.12, 'webp-lossless': 0.02, 'png': 0.08, 'png-alpha': 0.04, 'gif': 0.02,
  });
  const area = spread(roll(), 0.1, largest[input] ?? 24) * 1e6, shape = spread(roll(), 0.5, 2);
  const width = Math.min(info.width - Math.floor(roll() * 64), Math.round(Math.sqrt(area * shape)));
  const height = Math.min(info.height - Math.floor(roll() * 64), Math.round(Math.sqrt(area / shape)));
  const left = Math.floor(roll() * (info.width - width + 1)), top = Math.floor(roll() * (info.height - height + 1));
  const crop = Buffer.allocUnsafe(width * height * 3);
  for (let y = 0; y < height; y++) {
    const from = ((top + y) * info.width + left) * 3;
    data.copy(crop, y * width * 3, from, from + width * 3);
  }
  let image = sharp(crop, { raw: { width, height, channels: 3 } });
  if (input === 'png-alpha') {
    const oval = `<svg width="${width}" height="${height}"><ellipse cx="50%" cy="50%" rx="50%" ry="50%"/></svg>`;
    image = image.ensureAlpha().composite([{ input: Buffer.from(oval), blend: 'dest-in' }]);
  }
  const bytes = await encode[input](image).toBuffer();
  const file = `${String(i).padStart(5, '0')}.${input.split('-')[0]}`;
  writeFileSync(directory + 'images/' + file, bytes);

  // Never larger than the input, so that no library has to decide whether to enlarge.
  const format = pick(roll(), input === 'png-alpha' ? { webp: 0.6, png: 0.4 } : { jpeg: 0.6, webp: 0.32, png: 0.08 });
  const edge = Math.round(spread(roll(), 64, 2048)), cover = roll() < 0.4, across = spread(roll(), 0.5, 2);
  const request = {
    width: Math.max(16, Math.min(width, cover && across < 1 ? Math.round(edge * across) : edge)),
    height: Math.max(16, Math.min(height, cover && across > 1 ? Math.round(edge / across) : edge)),
    fit: cover ? 'cover' : 'inside', format, quality: 80,
  };
  return { file, input, width, height, bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('hex'), request };
}

if (process.send) {
  process.on('message', async photo => {
    if (photo === null) return process.exit(0);
    const raw = await sharp('photos/' + photos[photo], { failOn: 'none' }).rotate().toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const jobs = [];
    for (let i = photo; i < count; i += photos.length) jobs.push([i, await build(i, raw)]);
    process.send(jobs);
  });
} else {
  rmSync(directory + 'images', { recursive: true, force: true });
  mkdirSync(directory + 'images', { recursive: true });
  const jobs = [], waiting = photos.map((_, i) => i);
  await Promise.all(Array.from({ length: availableParallelism() }, () => new Promise((resolve, reject) => {
    const child = fork(import.meta.filename, [String(count)], { env: { ...process.env, UV_THREADPOOL_SIZE: '1' } });
    const next = () => child.send(waiting.length ? waiting.shift() : null);
    child.on('message', made => { for (const [i, job] of made) jobs[i] = job; next(); });
    child.on('exit', code => code ? reject(new Error('an image process failed')) : resolve());
    next();
  })));
  // Photo by photo they would come out in a repeating order, so shuffle them.
  const roll = random(1);
  for (let i = jobs.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
  }
  const different = new Set(jobs.map(job => job.hash)).size;
  writeFileSync(directory + 'jobs.json', JSON.stringify(jobs));
  console.log(`${jobs.length} images, ${different} different, ${(jobs.reduce((sum, job) => sum + job.bytes, 0) / 2 ** 30).toFixed(1)} GiB`);
}

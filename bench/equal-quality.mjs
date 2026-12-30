// Match a reference library’s quality-80 JPEG score on every photo. Each worker owns its library instances.
import { readFileSync, readdirSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import sharp from 'sharp';
import { make } from './libs.mjs';
import { pixels, sample } from './looks.mjs';
import { ssimulacra2 } from './ssimulacra2.mjs';

const TOLERANCE = 0.25;

async function measure(files) {
  sharp.concurrency(1);
  sharp.cache(false);
  const { size, referenceName, libraries, sampleAbove, seeds, keepCurve, format } = workerData;
  const [referenceResize, native, ...methods] = await Promise.all([referenceName, 'native', ...libraries].map(name => make(name, { width: size, height: size, format })));
  const take = size > sampleAbove ? sample : image => image;
  const results = [];
  for (const name of files) {
    const bytes = readFileSync(`${workerData.directory}/${name}`);
    const references = new Map();
    async function referencePixels(width, height) {
      const key = `${width}x${height}`;
      if (!references.has(key)) references.set(key, await pixels(sharp(bytes, { failOn: 'none' }).autoOrient().resize(width, height, { fit: 'fill', fastShrinkOnLoad: false })));
      return references.get(key);
    }
    const reference = await referenceResize(bytes, 80);
    const actualReference = await pixels(sharp(reference));
    const { width, height } = actualReference.info;
    const expectedReference = take(await referencePixels(width, height));
    const referenceSample = take(actualReference);
    const target = ssimulacra2(expectedReference.data, referenceSample.data, referenceSample.info.width, referenceSample.info.height);
    const referenceResult = { score: target, target, bytes: reference.length, quality: 80, matched: true };
    async function score(file) {
      const actual = await pixels(sharp(file));
      const { width, height } = actual.info;
      const expected = take(await referencePixels(width, height));
      const measured = take(actual);
      return { score: ssimulacra2(expected.data, measured.data, measured.info.width, measured.info.height), target, bytes: file.length };
    }
    const result = { file: name, [referenceName]: referenceResult };
    for (const [i, library] of libraries.entries()) {
      const resize = methods[i];
      const encode = resize.prepare ? await resize.prepare(bytes) : quality => resize(bytes, quality);
      const attempts = new Map();
      let quality = seeds?.[name]?.[library] ?? 80, low = 0, high = 101;
      // A score-space search starts near the reference quality, then brackets the target.
      while (!attempts.has(quality)) {
        const file = await encode(quality);
        const measured = { ...await score(file), quality };
        attempts.set(quality, measured);
        const gap = measured.score - measured.target;
        if (gap >= -TOLERANCE) high = Math.min(high, quality);
        else low = Math.max(low, quality);
        if (high - low <= 1 || Math.abs(gap) <= TOLERANCE || (quality === 100 && gap < -TOLERANCE)) break;
        if (low > 0 && high < 101) quality = Math.floor((low + high) / 2);
        else if (gap < 0) quality = Math.min(100, quality + Math.max(3, Math.ceil(-gap * 2.5)));
        else quality = Math.max(1, quality - Math.max(3, Math.ceil(gap * 2.5)));
      }
      const candidates = [...attempts.values()].sort((a, b) => a.bytes - b.bytes);
      const matched = candidates.find(item => item.score >= item.target - TOLERANCE);
      const best = matched ?? candidates.reduce((a, b) => a.score > b.score ? a : b);
      result[library] = { ...best, matched: Boolean(matched), attempts: candidates.length, at80: attempts.get(80), ...(keepCurve ? { curve: candidates } : {}) };
      if (library === 'micrograph') {
        const wasm = await resize(bytes, best.quality);
        const nativeFile = await native(bytes, best.quality);
        if (Buffer.compare(wasm, nativeFile) !== 0) result.native = { ...await score(nativeFile), quality: best.quality };
        else result.native = { ...result.micrograph };
        if (best.quality !== 80 && attempts.has(80)) {
          const wasm80 = await resize(bytes, 80);
          const native80 = await native(bytes, 80);
          result.native.at80 = Buffer.compare(wasm80, native80) === 0 ? result.micrograph.at80 : { ...await score(native80), quality: 80 };
        } else if (best.quality === 80) {
          result.native.at80 = { score: result.native.score, target: result.native.target, bytes: result.native.bytes, quality: 80 };
        }
        result.native.matched = result.native.score >= result.native.target - TOLERANCE;
      }
    }
    results.push(result);
    parentPort.postMessage({ result });
  }
  return results;
}

if (!isMainThread) {
  await measure(workerData.files);
  process.exit(0); // wasm-vips retains worker threads.
} else {
  const [, , directory = 'photos', workerCount = '3', edge = '512', referenceName = 'sharp', libraryList = 'micrograph,sharp-mozjpeg,wasm,jsquash-default'] = process.argv;
  const libraries = libraryList.split(',').filter(name => name !== referenceName);
  const sampleAbove = Number(process.env.QUALITY_SAMPLE_ABOVE ?? 1024);
  const format = process.env.QUALITY_FORMAT ?? 'jpeg';
  const seedResults = process.env.QUALITY_SEED_RESULTS ? JSON.parse(readFileSync(process.env.QUALITY_SEED_RESULTS)) : null;
  const seeds = seedResults ? Object.fromEntries(seedResults.photos.map(photo => [photo.file, Object.fromEntries(libraries.map(name => [name, photo[name].quality]))])) : null;
  const files = readdirSync(directory).filter(file => /\.jpe?g$/i.test(file)).sort();
  const count = Math.min(Number(workerCount), files.length);
  const size = Number(edge);
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(size) || size < 1 || size > 4096) throw new Error('Expected a photo directory, positive worker count and valid size');
  const results = [];
  await Promise.all(Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { directory, size, referenceName, libraries, sampleAbove, seeds, format, keepCurve: process.env.QUALITY_KEEP_CURVE === '1', files: files.filter((_, i) => i % count === index) } });
    worker.on('message', ({ result }) => { results.push(result); console.error(`${results.length}/${files.length} ${result.file}`); });
    worker.on('error', reject);
    worker.on('exit', code => code === 0 ? resolve() : reject(new Error(`Quality worker exited ${code}`)));
  })));
  if (results.length !== files.length) throw new Error('Incomplete quality results');
  results.sort((a, b) => a.file.localeCompare(b.file));
  console.log(JSON.stringify({ tolerance: TOLERANCE, size, format, reference: referenceName, sampling: size > sampleAbove ? 'four representative patches' : 'whole image', photos: results }, null, 2));
}

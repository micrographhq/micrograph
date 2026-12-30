// node bench/jpeg.mjs. JPEG resizing performance and quality for the charts and docs: the example images,
// saved as baseline and as progressive JPEGs, to 512 pixels on the longest edge at quality 80. sharp is there for scale.
// Time is the middle of nine rounds for each image, taking turns, so leave the computer otherwise idle.
// JPEG_BENCH_ROUNDS and JPEG_BENCH_SIZES can shorten a run or test other sizes.
// Sizes above 1024 score four representative patches to limit the quality check cost.
// Run `npm run build:native -- --bench` and set JPEG_BENCH_NATIVE=1 to include native Blood.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { make } from './libs.mjs';
import { careful, compare, pixels, sample } from './looks.mjs';

const ROUNDS = Number(process.env.JPEG_BENCH_ROUNDS ?? 9);
const SIZES = (process.env.JPEG_BENCH_SIZES ?? '512').split(',').map(Number);
const EXAMPLES = 'worker/public/examples/';
sharp.concurrency(1);
sharp.cache(false);
const engine = await load(readFileSync('micrograph.wasm'));
const methods = {
  wasm: (bytes, size) => engine.thumbnail(bytes, { size }),
  sharp: (bytes, size, { width, height }) => sharp(bytes).autoOrient().resize(width, height, { fit: 'fill' }).jpeg({ quality: 80 }).toBuffer(),
};
// The other WebAssembly libraries, at quality 80 too.
for (const name of ['wasm', 'jsquash']) {
  const made = new Map();
  methods[name === 'wasm' ? 'wasm-vips' : name] = async (bytes, size) => {
    if (!made.has(size)) made.set(size, await make(name, { width: size, height: size }));
    return made.get(size)(bytes, 80);
  };
}
if (process.env.JPEG_BENCH_NATIVE === '1') {
  const { thumbnail } = createRequire(import.meta.url)('../out/micrograph-bench.node');
  methods.native = (bytes, size) => thumbnail(bytes, size, size);
}
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;

const images = readdirSync(EXAMPLES).filter(name => name.endsWith('.jpg')).map(name => readFileSync(EXAMPLES + name));
const rows = {};
for (const progressive of [false, true]) {
  // The same pixels both ways, so that the two tables can be compared.
  const files = await Promise.all(images.map(bytes => sharp(bytes).jpeg({ quality: 85, progressive }).toBuffer()));
  for (const size of SIZES) {
    const results = Object.fromEntries(Object.keys(methods).map(name => [name, []]));
    for (const bytes of files) {
      // sharp rounds some heights the other way, so it is given ours.
      const dimensions = engine.inspect(engine.thumbnail(bytes, { size }));
      const { width, height } = dimensions;
      const take = size > 1024 ? sample : image => image;
      const expected = take(await careful(bytes, width, height, { fit: 'fill' }));
      const times = Object.fromEntries(Object.keys(methods).map(name => [name, []]));
      for (let round = 0; round <= ROUNDS; round++) {
        const names = Object.keys(methods);
        for (const name of round % 2 ? names : names.reverse()) {
          const start = performance.now();
          await methods[name](bytes, size, dimensions);
          if (round) times[name].push(performance.now() - start);
        }
      }
      const scored = [];
      for (const [name, method] of Object.entries(methods)) {
        const file = await method(bytes, size, dimensions);
        const looks = scored.find(previous => Buffer.compare(previous.file, file) === 0)?.looks
          ?? await (async () => {
            const actual = await pixels(sharp(file));
            // A library that rounds the other way is compared with a careful resize to its own dimensions.
            const own = actual.info.width === width && actual.info.height === height ? expected
              : take(await careful(bytes, actual.info.width, actual.info.height, { fit: 'fill' }));
            return compare(own, take(actual));
          })();
        scored.push({ file, looks });
        results[name].push({
          ms: times[name].sort((a, b) => a - b)[ROUNDS >> 1], bytes: file.length,
          ...looks,
        });
      }
    }
    for (const [name, list] of Object.entries(results)) {
      rows[`${progressive ? 'progressive' : 'baseline'}, ${size}, ${name}`] = {
        ms: +mean(list.map(one => one.ms)).toFixed(1), KB: +(mean(list.map(one => one.bytes)) / 1000).toFixed(1),
        score: +mean(list.map(one => one.score)).toFixed(1), 'detail %': +(mean(list.map(one => one.detail)) * 100).toFixed(1),
        'detail range': [Math.min, Math.max].map(pick => (pick(...list.map(one => one.detail)) * 100).toFixed(0)).join('-'),
        'worst score vs sharp': +Math.min(...list.map((one, i) => one.score - results.sharp[i].score)).toFixed(1),
      };
    }
  }
}
console.table(rows);

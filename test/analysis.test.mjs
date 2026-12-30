import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { createPool } from '../node/index.mjs';
import { readOptions } from '../responsive/address.mjs';
import { png } from './png.mjs';

const wasm = readFileSync('micrograph.wasm');
const engine = await load(wasm);
const pattern = (x, y) => x < 64 ? [128] : [(x + y) % 2 * 255];
const wide = png(96, 32, 0, 8, pattern);
const black = png(64, 64, 0, 8, () => [0]);
const crop = { width: 32, height: 32, position: 'smart' };

test('smart seeks detail on either axis and respects explicit position', () => {
  const tall = png(32, 96, 0, 8, (x, y) => pattern(y, x));
  for (const [image, position] of [[wide, 'right'], [tall, 'bottom']]) {
    const result = engine.thumbnail(image, crop);
    assert.deepEqual(result, engine.thumbnail(image, { ...crop, position }));
    assert.notDeepEqual(result, engine.thumbnail(image, { ...crop, position: 'center' }));
    assert.deepEqual(engine.variants(image, [crop, crop]), [result, result]);
  }
  assert.throws(() => engine.thumbnail(wide, { position: 'smart' }), RangeError);
  assert.equal(readOptions(new URLSearchParams('width=32&height=32&position=smart')).position, 'smart');
  assert.equal(readOptions(new URLSearchParams('size=32&position=smart')), null);
});

test('a smart crop reads the image once, and gives the same file as looking for its point first', async t => {
  const { instantiate } = WebAssembly;
  let decodes = 0;
  t.mock.method(WebAssembly, 'instantiate', async (...args) => {
    const { exports } = (await instantiate(...args)).instance;
    const counted = name => (...numbers) => (decodes++, exports[name](...numbers));
    return { exports: { ...exports, thumb_make: counted('thumb_make'), thumb_open: counted('thumb_open') } };
  });
  const once = await load(wasm), twice = await load(wasm, { maxEstimatedBytes: 1 << 30 });
  const count = run => { decodes = 0; run(); return decodes; };
  const files = ['turn6.webp', 'turned3.webp', 'clear-lossless.webp', 'framed.webp', 'scans-progressive.jpg', 'scans-baseline.jpg', 'interlaced.gif'];
  for (const image of [wide, readFileSync('worker/public/examples/lookout.jpg'), ...files.map(f => readFileSync('test/fixtures/' + f))]) {
    for (const [width, height] of [[40, 12], [12, 40]]) {
      const requests = ['jpeg', 'webp', 'png'].map(format => ({ width, height, format, position: 'smart' }));
      let result;
      assert.equal(count(() => { result = once.variants(image, requests); }), 1);
      assert.deepEqual(result, requests.map(one => twice.thumbnail(image, one)));
      assert.deepEqual(result, twice.variants(image, requests));
    }
  }
  // Keeping this much of the image for so many crops would take too much memory: one try, the points, then the files.
  const large = png(900, 900, 0, 8, (x, y) => [x > 600 ? (x ^ y) & 255 : 128]);
  const many = Array.from({ length: 12 }, (_, i) => ({ width: 500 + i, height: 800, format: 'png', position: 'smart' }));
  let result;
  assert.equal(count(() => { result = once.variants(large, many); }), 3);
  assert.deepEqual(result, many.map(one => twice.thumbnail(large, one)));
  // Nothing to look for when nothing is cut.
  assert.deepEqual(once.thumbnail(wide, { width: 48, height: 16, position: 'smart' }), once.thumbnail(wide, { width: 48, height: 16 }));
});

test('a smart crop that takes a second decode needs no more memory than a plain one', async () => {
  const width = 3200, height = 2700, pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i % width) * 7 + (i / width | 0) * 3;
  const image = await sharp(pixels, { raw: { width, height, channels: 1 } }).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer();
  const [smart, plain] = await Promise.all(['smart', 'center'].map(async position => {
    const fresh = await load(wasm);
    fresh.thumbnail(image, { width: 2600, height: 2600, format: 'png', position });
    return fresh.memoryBytes / 2 ** 20;
  }));
  assert.ok(smart < plain + 4, `${smart} MiB, against ${plain}`);
});

test('BlurHash uses Base83, supports component counts and respects memory limits', async () => {
  assert.equal(engine.blurhash(black, { componentsX: 1, componentsY: 1 }), '000000');
  assert.equal(engine.blurhash(black), 'L00000' + 'fQ'.repeat(11));
  assert.equal(engine.blurhash(wide).length, 28);
  for (const componentsX of [0, 1.5, 10]) assert.throws(() => engine.blurhash(wide, { componentsX }), RangeError);
  const limited = await load(wasm, { maxEstimatedBytes: 1 });
  assert.throws(() => limited.blurhash(wide), /budget/);
  assert.throws(() => limited.thumbnail(wide, crop), /budget/);
});

test('pool returns hashes and smart crops for each input format', async () => {
  const pool = createPool({ threads: 1 });
  try {
    for (const image of [wide, ...['turn6.webp', 'scans-progressive.jpg', 'interlaced.gif'].map(f => readFileSync('test/fixtures/' + f))]) {
      assert.equal(await pool.blurhash(image), engine.blurhash(image));
      assert.deepEqual(await pool.thumbnail(image, crop), engine.thumbnail(image, crop));
    }
  } finally {
    await pool.close();
  }
});

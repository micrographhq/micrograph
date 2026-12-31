import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from '../micrograph.mjs';
import { createPool } from '../node/index.mjs';

const wasm = readFileSync('micrograph.wasm');
const input = readFileSync('worker/public/examples/lookout.jpg');
const requests = [{ width: 150 }, { width: 320, format: 'webp' }, { width: 150 }];
const HASH = { format: 'blurhash' };

test('a preview shares a decode, input allocation and pixel counts with the batch', async t => {
  const { instantiate } = WebAssembly;
  let calls = 0, sizes = 0, copies = 0;
  t.mock.method(WebAssembly, 'instantiate', async (...args) => {
    const { exports: e } = (await instantiate(...args)).instance;
    return { exports: { ...e,
      blood_alloc(n, align) {
        if (n === input.length) copies++;
        return e.blood_alloc(n, align);
      },
      thumb_pixels(...args) { sizes++; return e.thumb_pixels(...args); },
      thumb_make(...args) { calls++; return e.thumb_make(...args); },
    } };
  });
  const engine = await load(wasm);
  const files = engine.variants(input, [...requests, HASH]);
  assert.deepEqual([calls, sizes, copies], [1, 3, 1]);
  const hash = files.pop();
  assert.notEqual(files[0].buffer, files[2].buffer);
  assert.equal(hash, engine.blurhash(input));
  assert.deepEqual(files, requests.map(one => engine.thumbnail(input, one)));
});

test('source previews match separate calls across layouts, budgets and worker transfer', async t => {
  const pool = createPool({ threads: 1 });
  t.after(() => pool.close());
  const engine = await load(wasm);
  const limited = await load(wasm, { maxEstimatedBytes: 128 << 20 });
  for (const file of [input, readFileSync('test/fixtures/turn6.webp'), readFileSync('test/fixtures/grey.jpg')]) {
    const mixed = [requests[0], HASH, ...requests.slice(1)];
    const [first, ...others] = engine.variants(file, requests), expected = [first, engine.blurhash(file), ...others];
    assert.deepEqual(engine.variants(file, mixed), expected);
    assert.deepEqual(limited.variants(file, mixed), expected);
    assert.deepEqual(await pool.variants(file, mixed), expected);
  }
  assert.deepEqual(engine.variants(input, [HASH]), [engine.blurhash(input)]);
  const small = await load(wasm, { maxEstimatedBytes: 1 });
  assert.throws(() => small.variants(input, [...requests, HASH]), /estimated memory/);
});

test('a BlurHash among the variants takes its own components, and nothing about a size', async () => {
  const engine = await load(wasm), detailed = { componentsX: 6, componentsY: 5 };
  assert.deepEqual(engine.variants(input, [{ ...HASH, ...detailed }, HASH]), [engine.blurhash(input, detailed), engine.blurhash(input)]);
  assert.throws(() => engine.variants(input, [{ ...HASH, size: 400 }]), /size can't go with format: 'blurhash'/);
  assert.throws(() => engine.variants(input, [{ ...HASH, componentsX: 10 }]), RangeError);
  assert.throws(() => engine.thumbnail(input, HASH), RangeError);
});

test('Blood matches the original JS encoder for every BlurHash component grid', async () => {
  const engine = await load(wasm);
  const grids = Array.from({ length: 81 }, (_, i) => ({
    ...HASH, componentsX: i % 9 + 1, componentsY: Math.floor(i / 9) + 1,
  }));
  // SHA-256 of the 81 newline-separated hashes from the pre-migration encoder.
  for (const [file, expected] of [
    ['interlaced.gif', 'f323afe33f6210f9292fcf571e0598bcb3d79e73d81e0d8901db40a361ebf14c'],
    ['turn6.webp', 'dae4350e7e214074486f8c9162fbe1f9cecd2dd75b794d50dd3323defbae631e'],
    ['scans-progressive.jpg', 'bce89a9b73a2ac0830d20ce5aebacc503bb305e74dcb2b5c750b637e55ea10c6'],
  ]) {
    const hashes = engine.variants(readFileSync('test/fixtures/' + file), grids);
    assert.equal(createHash('sha256').update(hashes.join('\n')).digest('hex'), expected, file);
  }
});

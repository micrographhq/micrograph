import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { load } from '../micrograph.mjs';
import { emptyPng, openPng, storedAt } from '../heic/png.mjs';

const engine = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
const INTERNAL = Symbol.for('micrograph.internal');
const GREY = [0, 65536, 0, 0, 0, 0];

/** The same grey image as rows of samples and as a PNG. */
function image(width, height) {
  const stride = width + (width & 1), at = (x, y) => (x * 7 + y * 3 + (x * y >> 6)) & 255;
  const luma = new Uint8Array(stride * height), pairs = new Uint8Array(stride * (height + 1 >> 1)).fill(128);
  const png = openPng(width, height, 1);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    luma[y * stride + x] = at(x, y);
    for (let c = 0; c < 3; c++) png.out[png.start + storedAt(y * (width * 3 + 1) + 1 + x * 3 + c)] = at(x, y);
  }
  png.close();
  return { head: emptyPng(width, height, 1), png: png.out, luma, pairs, stride };
}

function make(work, { luma, pairs, stride }, height, by) {
  for (let top = 0; top < height; top += by) work.write({ luma, pairs, stride, top, rows: Math.min(by, height - top) });
  return work.finish();
}

test('rows of samples give what a PNG of them does, however many come at once', () => {
  for (const [width, height] of [[1, 1], [2, 3], [5, 4], [333, 77]]) {
    const one = image(width, height);
    for (const by of [1, 3, height]) for (const options of [{ size: 40 }, { size: 40, format: 'png' }]) {
      const work = engine[INTERNAL].samples(one.head, GREY, options);
      assert.deepEqual(make(work, one, height, by), engine.thumbnail(one.png, options));
      work.close();
      assert.throws(() => work.finish(), /already finished/);
    }
  }
});

test('a crop too large to keep asks for the rows again', () => {
  const [width, height] = [4000, 3200], one = image(width, height), options = { width: 3100, height: 3100, position: 'smart', format: 'png' };
  const work = engine[INTERNAL].samples(one.head, GREY, options);
  assert.equal(make(work, one, height, 512), undefined);
  assert.deepEqual(make(work, one, height, 512), engine.thumbnail(one.png, options));
});

test('refuses rows that are not all there', () => {
  const one = image(64, 48), { luma, pairs, stride } = one;
  const bad = [
    { rows: 0 }, { rows: 49 }, { rows: 48, top: 1 }, { rows: 1, left: 1 }, { rows: 1, top: 2 ** 32 - 1 }, { rows: 1, left: 2 ** 32 - 1 }, { rows: 1, stride: 2 ** 32 - 2 },
    { rows: 2 ** 32 - 1 }, { rows: 4, stride: 63 }, { rows: 4, stride: 62 }, { rows: 48, luma: luma.subarray(1) }, { rows: 48, pairs: pairs.subarray(1) }, { rows: 1, luma: new Uint8Array(0) },
  ];
  for (const key of ['stride', 'left', 'top', 'rows']) {
    for (const value of [0.5, NaN, 2 ** 32, -(2 ** 32)]) bad.push({ rows: 1, [key]: value });
  }
  for (const change of bad) {
    const work = engine[INTERNAL].samples(one.head, GREY, { size: 20 });
    assert.throws(() => work.write({ luma, pairs, stride, ...change }), /malformed image/, JSON.stringify(change));
    work.close();
  }
  const work = engine[INTERNAL].samples(one.head, GREY, { size: 20 });
  work.write({ luma, pairs, stride, rows: 47 });
  assert.throws(() => work.finish(), /malformed image/);
  for (const factors of [[], [1], [...GREY, 0], Array(6), ...[NaN, 0.5, 2 ** 31, -(2 ** 31) - 1, 2 ** 32, '1', undefined].map(n => [0, n, 0, 0, 0, 0])]) {
    assert.throws(() => engine[INTERNAL].samples(one.head, factors, { size: 20 }), RangeError, String(factors));
  }
  assert.throws(() => engine[INTERNAL].samples(new Uint8Array(100), GREY, { size: 20 }), /malformed image/);
  assert.throws(() => engine[INTERNAL].samples(one.head, GREY, { size: 0 }), RangeError);
});

test('gives back what it set aside when memory runs out part way', async t => {
  const { instantiate } = WebAssembly, held = new Map();
  let left;
  t.mock.method(WebAssembly, 'instantiate', async (...args) => {
    const { exports } = (await instantiate(...args)).instance;
    return { exports: { ...exports,
      blood_alloc(length, align) {
        if (left-- <= 0) return 0;
        const p = exports.blood_alloc(length, align);
        held.set(p, length);
        return p;
      },
      blood_free(p, length) {
        assert.equal(held.get(p), length);
        held.delete(p);
        exports.blood_free(p, length);
      },
    } };
  });
  const tight = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
  const one = image(64, 48);
  let file;
  for (let most = 0; !file; most++) {
    assert.ok(most < 20);
    left = most;
    let work;
    try {
      work = tight[INTERNAL].samples(one.head, GREY, { size: 20 });
      file = make(work, one, 48, 48);
    } catch (error) {
      assert.match(error.message, /out of memory/);
    } finally {
      work?.close();
    }
    assert.equal(held.size, 0, `${most} allocations`);
  }
  assert.deepEqual(file, engine.thumbnail(one.png, { size: 20 }));
});

test('the memory estimate includes the buffers copied for each write', async () => {
  const limited = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)), { maxEstimatedBytes: 1_000_000 });
  const { head, luma, pairs, stride, png } = image(1000, 1000), options = { size: 40 };
  const work = limited[INTERNAL].samples(head, GREY, options);
  try {
    assert.throws(() => work.write({ luma, pairs, stride, rows: 1000 }), /estimated memory budget/);
    for (let y = 0; y < 1000; y += 100) {
      work.write({ luma: luma.subarray(y * stride, (y + 100) * stride),
        pairs: pairs.subarray(y * stride / 2, (y + 100) * stride / 2), stride, rows: 100 });
    }
    assert.deepEqual(work.finish(), engine.thumbnail(png, options));
  } finally {
    work.close();
  }
});

test('the demo warms up on a progressive JPEG, as its samples are, and shrinks it as far', async () => {
  const read = async path => engine.inspect(new Uint8Array(await readFile(new URL('../worker/public/' + path, import.meta.url))));
  const warm = await read('warm-progressive.jpg');
  assert.equal(warm.progressive, true);
  for (const name of ['glasses', 'redlight', 'lookout', 'railway', 'pachinko']) {
    const sample = await read(`examples/${name}.jpg`);
    assert.equal(sample.progressive, true, name);
    assert.ok(Math.max(warm.width, warm.height) / 256 >= 8 && Math.max(sample.width, sample.height) / 512 >= 7.8, name);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../micrograph.mjs';
import { createPool } from '../node/index.mjs';
import { png } from './png.mjs';

const wasm = readFileSync('micrograph.wasm');
const engine = await load(wasm);
const interlaced = readFileSync('test/fixtures/interlaced.gif');
// A 4x3 logical screen with a blue background and a 2x1 inset local palette.
// LZW codes clear, 0, 1, end straddle two one-byte sub-blocks.
const screen = [4, 0, 3, 0, 128, 0, 0, 0, 0, 255, 255, 255, 255];
const frame = [44, 1, 0, 1, 0, 2, 0, 1, 0, 128, 255, 0, 0, 0, 255, 0, 2, 1, 68, 1, 10, 0];
const still = Buffer.from([...Buffer.from('GIF87a'), ...screen, ...frame, 59]);

test('GIF87a uses the logical screen, offsets and local colors', () => {
  assert.deepEqual(engine.inspect(still), {
    format: 'gif', width: 4, height: 3, orientation: 1, hasAlpha: false, progressive: false, fullRaster: false,
  });
  const reference = png(4, 3, 2, 8, (x, y) => {
    if (y === 1 && x === 1) return [255, 0, 0];
    if (y === 1 && x === 2) return [0, 255, 0];
    return [0, 0, 255];
  });
  assert.deepEqual(engine.thumbnail(still), engine.thumbnail(reference));
});

test('GIF89a displays only the first frame and respects transparent indices', () => {
  const control = [33, 249, 4, 1, 10, 0, 1, 0];
  const second = [...frame];
  second[1] = 2;
  const animated = Buffer.from([...Buffer.from('GIF89a'), ...screen, ...control, ...frame, ...second, 59]);
  const reference = png(4, 3, 6, 8, (x, y) => x === 1 && y === 1 ? [255, 0, 0, 255] : [0, 0, 0, 0]);
  assert.equal(engine.inspect(animated).hasAlpha, true);
  for (const format of ['jpeg', 'webp']) {
    const output = engine.thumbnail(animated, { format });
    assert.deepEqual(output, engine.thumbnail(reference, { format }));
    assert.equal(engine.inspect(output).hasAlpha, format === 'webp');
  }
});

test('interlaced GIF restores scan order through LZW growth, crops, variants and Node', async () => {
  // Pillow palette fixture, transparency index 3, generated from this pattern.
  const colors = [[235, 23, 15, 255], [0, 100, 231, 255], [255, 255, 255, 255], [0, 0, 0, 0]];
  const reference = png(127, 93, 6, 8, (x, y) => colors[(Math.floor(x / 5) + Math.floor(y / 7) + x * y % 3) % 4]);
  const options = [{ size: 127 }, { width: 30, height: 60, position: 'right', format: 'webp' }, { size: 16 }];
  const expected = engine.variants(reference, options);
  assert.equal(engine.inspect(interlaced).fullRaster, true);
  assert.deepEqual(engine.variants(interlaced, options), expected);
  const pool = createPool({ threads: 1 });
  try {
    assert.deepEqual(await pool.variants(interlaced, options), expected);
  } finally {
    await pool.close();
  }
  const limited = await load(wasm, { maxRasterPixels: 1 });
  assert.throws(() => limited.thumbnail(interlaced), /pixel budget/);
  assert.deepEqual(limited.thumbnail(still), engine.thumbnail(still));
});

test('reject malformed frames, invalid codes, excessive dimensions and GIF output', () => {
  for (const [offset, value] of [[6, 0], [20, 4], [35, 13], [36, 255], [37, 60], [40, 1]]) {
    const bad = Buffer.from(still);
    bad[offset] = value;
    assert.throws(() => engine.thumbnail(bad), /malformed/);
  }
  const huge = Buffer.from(still);
  huge.fill(255, 6, 10);
  assert.throws(() => engine.thumbnail(huge), /too large/);
  assert.throws(() => engine.thumbnail(interlaced.subarray(0, -4)), /malformed/);
  assert.throws(() => engine.thumbnail(still, { format: 'gif' }), RangeError);
  assert.ok(engine.thumbnail(still).length);
});

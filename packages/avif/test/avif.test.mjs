import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { load } from '@micrograph/core';
import { loadAvif } from '../index.mjs';

const read = path => readFile(new URL(path, import.meta.url));
const engine = await load(await read('../../../micrograph.wasm'));
const wasm = await read('../avif.wasm');
const avif = await loadAvif({ wasm, engine });
const railway = await read('../../../worker/public/examples/railway.jpg');

/** Decodes an image with Sharp, as RGB or RGBA. */
const decode = async file => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  return { data, ...info };
};
/** The root mean square difference of some of the channels. */
function difference(a, b, channels, from = 0, to = channels) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) if (i % channels >= from && i % channels < to) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum / (a.length / channels) / (to - from));
}
/** Smooth colour with a slope in each channel, and a round hole if there is a fourth. */
function picture(width, height, channels) {
  const data = new Uint8Array(width * height * channels);
  for (let i = 0; i < width * height; i++) {
    const [x, y] = [i % width, Math.floor(i / width)];
    // Gentle enough for colour at half size, however small the picture.
    const [across, down] = [x / Math.max(width, 64), y / Math.max(height, 64)];
    const values = [40 + 180 * across, 60 + 150 * down, 200 - 90 * across - 60 * down, 600 * Math.hypot(x / width - 0.5, y / height - 0.5) - 60];
    for (let c = 0; c < channels; c++) data[i * channels + c] = Math.max(0, Math.min(255, values[c]));
  }
  return { data, width, height };
}

test('an image becomes a smaller AVIF that looks like its source', async () => {
  const options = { size: 400, quality: 80 };
  const file = await avif.thumbnail(railway, options);
  const [result, source] = [await decode(file), await decode(engine.thumbnail(railway, { ...options, format: 'png' }))];
  assert.equal((await sharp(file).metadata()).compression, 'av1');
  assert.deepEqual([result.width, result.height, result.channels], [source.width, source.height, 3]);
  assert.ok(difference(result.data, source.data, 3) < 7);
  assert.ok(file.length < engine.thumbnail(railway, { ...options, format: 'webp' }).length);
});

test('quality trades size for looks', async () => {
  const source = await decode(engine.thumbnail(railway, { size: 200, format: 'png' }));
  let last = { size: 0, error: Infinity };
  for (const quality of [1, 40, 80, 100]) {
    const file = avif.encode(source, { quality });
    const error = difference((await decode(file)).data, source.data, 3);
    assert.ok(file.length > last.size && error < last.error, `${quality}: ${file.length} bytes, ${error}`);
    last = { size: file.length, error };
  }
});

test('every size works, with and without transparency', async () => {
  for (const [width, height] of [[1, 1], [7, 5], [17, 33], [64, 64], [65, 64], [31, 257], [300, 2]]) {
    for (const channels of [3, 4]) {
      const source = picture(width, height, channels);
      const result = await decode(avif.encode(source));
      const name = `${width} by ${height}, ${channels} channels`;
      assert.deepEqual([result.width, result.height], [width, height], name);
      // Sharp leaves out opacity that is full everywhere, and so does the encoder.
      if (result.channels === channels) assert.ok(difference(result.data, source.data, channels, channels === 4 ? 3 : 0) < 8, name);
    }
  }
});

test('transparent places stay so, and do not bleed into the rest', async () => {
  const source = picture(200, 150, 4);
  const clean = await decode(avif.encode(source));
  assert.equal(clean.channels, 4);
  // Whatever colour hides in the hole makes no difference.
  for (let i = 0; i < source.data.length; i += 4) if (!source.data[i + 3]) source.data.fill(i % 256, i, i + 3);
  assert.deepEqual((await decode(avif.encode(source))).data, clean.data);
  const opaque = picture(200, 150, 4);
  for (let i = 3; i < opaque.data.length; i += 4) opaque.data[i] = 255;
  assert.equal((await sharp(avif.encode(opaque)).metadata()).hasAlpha, false);
});

test('an image wider than one tile comes out whole', async () => {
  const source = picture(4200, 70, 3);
  const result = await decode(avif.encode(source));
  assert.equal(result.width, 4200);
  assert.ok(difference(result.data, source.data, 3) < 3);
});

test('the colour profile is kept', async () => {
  const input = await read('../../../test/fixtures/coded.jpg');
  const expected = (await sharp(engine.thumbnail(input, { format: 'png' })).metadata()).icc;
  assert.ok(expected.length > 0);
  assert.deepEqual((await sharp(await avif.thumbnail(input)).metadata()).icc, expected);
});

test('every PNG filter is undone', async () => {
  const { data, width, height } = await decode(engine.thumbnail(railway, { size: 64, format: 'png' }));
  // An engine that gives PNGs from elsewhere, which pick among all five filters.
  const raw = { raw: { width, height, channels: 3 } };
  const png = await sharp(data, raw).png({ adaptiveFiltering: true, palette: false }).toBuffer();
  const parts = [];
  for (let at = 33; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const rows = inflateSync(Buffer.concat(parts));
  const filters = new Set(Array.from({ length: height }, (_, y) => rows[y * (width * 3 + 1)]));
  assert.deepEqual([...filters].sort(), [1, 2, 3, 4]);
  const other = await loadAvif({ wasm, engine: { thumbnail: () => png } });
  assert.deepEqual(await other.thumbnail(railway), avif.encode({ data, width, height }));
});

test('wrong input is refused, and memory does not add up', async () => {
  const { data } = picture(8, 8, 3);
  for (const quality of [0, 101, 50.5, NaN, '80']) assert.throws(() => avif.encode({ data, width: 8, height: 8 }, { quality }), RangeError);
  for (const [width, height] of [[8, 7], [0, 8], [8.5, 8], [20000, 1]]) assert.throws(() => avif.encode({ data, width, height }), RangeError);
  await assert.rejects(avif.thumbnail(railway, { format: 'webp' }), RangeError);
  await assert.rejects((await loadAvif({ wasm })).thumbnail(railway), /engine/);
  const first = avif.encode({ data, width: 8, height: 8 });
  const memory = avif.memoryBytes;
  for (let i = 0; i < 20; i++) assert.deepEqual(avif.encode({ data, width: 8, height: 8 }), first);
  assert.equal(avif.memoryBytes, memory);
});

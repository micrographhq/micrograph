import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, inflateSync } from 'node:zlib';
import { load } from '../micrograph.mjs';
import { png } from './png.mjs';

const engine = await load(readFileSync('micrograph.wasm'));
const format = 'png';

// Independent check of the encoder's 8-bit RGB(A) Sub scanlines and chunk CRCs.
function decode(bytes) {
  const b = Buffer.from(bytes);
  assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  const channels = b[25] === 6 ? 4 : 3;
  const chunks = [];
  for (let at = 8; at < b.length;) {
    const end = at + 8 + b.readUInt32BE(at);
    assert.equal(b.readUInt32BE(end), crc32(b.subarray(at + 4, end)));
    if (b.toString('ascii', at + 4, at + 8) === 'IDAT') chunks.push(b.subarray(at + 8, end));
    at = end + 4;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  assert.equal(raw.length, (width * channels + 1) * height);
  const rows = [];
  for (let i = 0; i < raw.length;) {
    assert.equal(raw[i++], 1);
    const row = raw.subarray(i, i + width * channels);
    for (let x = channels; x < row.length; x++) row[x] += row[x - channels];
    rows.push(row);
    i += row.length;
  }
  return { width, height, channels, rows };
}

test('PNG retains RGB and partial alpha without a chroma or quality round trip', () => {
  for (const channels of [3, 4]) {
    const pixel = (x, y) => [x * 17, y * 23, (x % 2) * 255, (y * 17 + x) % 256].slice(0, channels);
    const image = png(15, 11, channels === 4 ? 6 : 2, 8, pixel);
    const output = engine.thumbnail(image, { format });
    assert.deepEqual(output, engine.thumbnail(image, { format, quality: 1 }));
    const result = decode(output);
    assert.equal(result.channels, channels);
    result.rows.forEach((row, y) => {
      assert.deepEqual(row, Buffer.from(Array.from({ length: 15 }, (_, x) => pixel(x, y)).flat()));
    });
  }
});

test('PNG crops, variants and transparency work for all input codecs', () => {
  for (const name of ['scans-progressive.jpg', 'grey.jpg', 'turn6.webp', 'clear.webp', 'clear-lossless.webp', 'interlaced.gif']) {
    const input = readFileSync('test/fixtures/' + name);
    const options = { format, width: 24, height: 17, position: 'smart' };
    const [output] = engine.variants(input, [options]);
    const { width, height, channels, rows } = decode(output);
    assert.deepEqual([width, height], [24, 17], name);
    if (name.includes('clear') || name.endsWith('.gif')) {
      assert.equal(channels, 4, name);
      assert.ok(rows.some(row => row.some((v, i) => i % 4 === 3 && v < 255)), name);
    }
    assert.equal(engine.inspect(output).format, 'png');
  }
});

test('large PNGs keep every pixel, whichever filters their rows use', () => {
  // Runs of at least eight rows take the vector paths, and odd widths leave a few pixels over.
  for (const [width, channels] of [[67, 3], [67, 4], [64, 3], [64, 4], [53, 1]]) {
    const color = { 1: 0, 3: 2, 4: 6 }[channels];
    const pixel = (x, y) => [x * 31 + y * 7, x * y * 5, (x ^ y) * 9, x % 3 ? 255 : x * 11 + y].map(v => v % 256).slice(0, channels);
    const plain = png(width, 41, color, 8, pixel);
    for (const type of [3, 4]) {
      const filtered = png(width, 41, color, 8, pixel, { filter: () => type });
      const output = engine.thumbnail(filtered, { format });
      assert.deepEqual(output, engine.thumbnail(plain, { format }));
      const { rows } = decode(output);
      const rgb = (x, y) => channels === 1 ? Array(3).fill(pixel(x, y)[0]) : pixel(x, y);
      rows.forEach((row, y) => assert.deepEqual(row, Buffer.from(Array.from({ length: width }, (_, x) => rgb(x, y)).flat())));
      for (const options of [{ size: 30, format }, { size: 30 }]) {
        assert.deepEqual(engine.thumbnail(filtered, options), engine.thumbnail(plain, options));
      }
    }
  }
});

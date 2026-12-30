import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import { load } from '../micrograph.mjs';
import { canDecode, heicToJpeg, heicToPng, isHeic } from '../heic/index.mjs';
import { readHeic } from '../heic/container.mjs';
import { codecName, isPlain, plainConfig } from '../heic/stream.mjs';
import { CONFIGS, clap, fakeDecoder, heic, icc, imir, irot, nclx, samples, u32 } from './heic.mjs';

const engine = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
const config = name => Buffer.from(CONFIGS[name], 'base64');

/** Checks every part of a PNG and returns its chunks and its rows, without their filter bytes. */
function readPng(png) {
  const file = Buffer.from(png), chunks = {};
  assert.equal(file.toString('latin1', 1, 4), 'PNG');
  for (let at = 8; at < file.length;) {
    const end = at + 8 + file.readUInt32BE(at);
    assert.equal(file.readUInt32BE(end), crc32(file.subarray(at + 4, end)));
    chunks[file.toString('latin1', at + 4, at + 8)] = file.subarray(at + 8, end);
    at = end + 4;
  }
  const width = chunks.IHDR.readUInt32BE(0), height = chunks.IHDR.readUInt32BE(4);
  const raw = inflateSync(chunks.IDAT), row = width * 3 + 1;
  assert.equal(raw.length, row * height);
  const pixel = (x, y) => [...raw.subarray(y * row + 1 + x * 3, y * row + 4 + x * 3)];
  for (let y = 0; y < height; y++) assert.equal(raw[y * row], 0);
  return { chunks, width, height, pixel };
}
const near = (actual, expected, most = 1) => assert.ok(actual.every((n, i) => Math.abs(n - expected[i]) <= most), `${actual} is not ${expected}`);
const clamp = n => Math.max(0, Math.min(255, Math.round(n)));
const bt601 = (y, u, v) => [clamp(y + 1.402 * (v - 128)), clamp(y - 0.344136 * (u - 128) - 0.714136 * (v - 128)), clamp(y + 1.772 * (u - 128))];
const grey = value => () => [value, 128, 128];
const single = (options = {}) => heic({ width: 64, height: 64, tile: 64, tiles: [samples(64, grey(90))], ...options });

/** A picture in tiles, with different brightness and colour everywhere. */
function picture(width, height, tile, options) {
  const at = (x, y) => [(x * 3 + y * 5) % 256, 60 + (x >> 1) % 120, 200 - (y >> 1) % 120];
  const columns = Math.ceil(width / tile), tiles = [];
  for (let i = 0; i < columns * Math.ceil(height / tile); i++) {
    tiles.push(samples(tile, (x, y) => at(i % columns * tile + x, Math.floor(i / columns) * tile + y)));
  }
  return { file: heic({ width, height, tile, tiles, ...options }), at };
}

test('knows HEIC from other files', () => {
  assert.equal(isHeic(single()), true);
  assert.equal(isHeic(single({ brand: 'avif' })), false);
  assert.equal(isHeic(new Uint8Array(4)), false);
  assert.equal(isHeic('heic'), false);
});

for (const format of ['NV12', 'I420']) test(`joins ${format} tiles with the right colours`, async t => {
  const { open } = fakeDecoder(t, { format });
  // Wide enough that pixels fall on both sides of a stored block's header.
  const { file, at } = picture(500, 300, 128);
  const png = readPng(await heicToPng(file));
  assert.deepEqual([png.width, png.height], [500, 300]);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 500; x++) near(png.pixel(x, y), bt601(at(x, y)[0], ...at(x & ~1, y & ~1).slice(1)));
  assert.equal(open.frames, 0);
});

test('asks for samples as they are stored', async t => {
  const { seen } = fakeDecoder(t);
  await heicToPng(single());
  assert.equal(seen[0].codec, 'hvc1.4.10.L90.9F.A8');
  // Only the full-range flag differs from the file's own settings.
  const own = config('full'), given = seen[0].description;
  assert.equal(given.length, own.length);
  const changed = [...own].flatMap((n, i) => n === given[i] ? [] : [n ^ given[i]]);
  assert.deepEqual(changed, [1]);
});

test('uses the range and matrix in the file', async t => {
  fakeDecoder(t);
  const at = () => [120, 90, 170];
  const colour = async options => readPng(await heicToPng(single({ tiles: [samples(64, at)], ...options }))).pixel(5, 5);
  near(await colour(), bt601(120, 90, 170));
  near(await colour({ extra: [nclx(1, 13, 1, true)] }), [120 + 1.5748 * 42, 120 + 0.187324 * 38 - 0.468124 * 42, 120 - 1.8556 * 38].map(clamp));
  const wide = 255 / 224, limited = bt601((120 - 16) * 255 / 219, 128 - 38 * wide, 128 + 42 * wide);
  near(await colour({ settings: config('limited') }), limited);
  // What the container says wins.
  near(await colour({ extra: [nclx(1, 13, 6, false)] }), limited);
});

test('keeps the colour profile', async t => {
  fakeDecoder(t);
  const profile = Uint8Array.from({ length: 70_000 }, (_, i) => i * 7);
  const { chunks } = readPng(await heicToPng(single({ extra: [icc(profile)] })));
  assert.equal(chunks.iCCP.toString('latin1', 0, 5), 'ICC\0\0');
  assert.deepEqual(new Uint8Array(inflateSync(chunks.iCCP.subarray(5))), profile);
});

test('turns and mirrors reach the engine', async t => {
  fakeDecoder(t);
  // A bright top left corner, a dark top right one, and grey below.
  const corners = [250, 5, 120, 180];
  const tiles = [samples(64, (x, y) => [corners[(y >> 5) * 2 + (x >> 5)], 128, 128])];
  const [a, b, c, d] = corners;
  const cases = [
    [[], [a, b, c, d]],
    [[irot(1)], [b, d, a, c]],
    [[irot(2)], [d, c, b, a]],
    [[irot(3)], [c, a, d, b]],
    [[imir(1)], [b, a, d, c]],
    [[imir(0)], [c, d, a, b]],
    [[irot(1), imir(1)], [d, b, c, a]],
    [[irot(1), imir(0)], [a, c, b, d]],
    [[irot(3), imir(0)], [d, b, c, a]],
    [[imir(1), irot(1)], [a, c, b, d]],
  ];
  for (const [extra, expected] of cases) {
    const out = engine.thumbnail(await heicToPng(single({ tiles, extra })), { size: 64, format: 'png' });
    const { pixel } = readRgb(out);
    near([pixel(8, 8), pixel(56, 8), pixel(8, 56), pixel(56, 56)], expected, 2);
  }
});

/** The red channel of the engine's own PNG output. */
function readRgb(png) {
  const file = Buffer.from(png), parts = [];
  let width, channels;
  for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at)) {
    const type = file.toString('latin1', at + 4, at + 8), data = file.subarray(at + 8, at + 8 + file.readUInt32BE(at));
    if (type === 'IHDR') [width, channels] = [data.readUInt32BE(0), { 0: 1, 2: 3, 6: 4 }[data[9]]];
    if (type === 'IDAT') parts.push(data);
  }
  const raw = inflateSync(Buffer.concat(parts)), row = width * channels, out = new Uint8Array(raw.length);
  for (let y = 0, at = 0; at < raw.length; y++) {
    const filter = raw[at++];
    for (let x = 0; x < row; x++, at++) {
      const left = x < channels ? 0 : out[y * row + x - channels], up = y ? out[(y - 1) * row + x] : 0, corner = y && x >= channels ? out[(y - 1) * row + x - channels] : 0;
      const p = left + up - corner, [l, u, c] = [left, up, corner].map(n => Math.abs(p - n));
      const guess = [0, left, up, left + up >> 1, l <= u && l <= c ? left : u <= c ? up : corner][filter];
      out[y * row + x] = raw[at] + guess;
    }
  }
  return { pixel: (x, y) => out[y * row + x * channels] };
}

test('crops as the file says', async t => {
  fakeDecoder(t);
  const { file, at } = picture(200, 150, 64, { extra: [clap(100, 80, 10, 5)] });
  const png = readPng(await heicToPng(file));
  assert.deepEqual([png.width, png.height], [100, 80]);
  for (const [x, y] of [[0, 0], [99, 0], [0, 79], [50, 40]]) near(png.pixel(x, y), bt601(at(x + 60, y + 40)[0], ...at(x + 60 & ~1, y + 40 & ~1).slice(1)));
  await assert.rejects(heicToPng(single({ extra: [clap(65, 64)] })), /malformed image/);
});

test('gives the engine what the PNG would', async t => {
  const image = options => picture(500, 300, 128, options).file;
  const profile = Uint8Array.from({ length: 5000 }, (_, i) => i * 7);
  const files = {
    plain: image(),
    turned: image({ extra: [irot(1), imir(0)] }),
    profile: image({ extra: [icc(profile)] }),
    limited: image({ settings: config('limited') }),
    wide: image({ extra: [nclx(1, 13, 1, true)] }),
    cropped: image({ extra: [clap(301, 151, 7, 9)] }),
    // Parts at each edge, with odd places to start.
    corner: image({ extra: [clap(99, 101, -199, -98)] }),
    end: image({ extra: [clap(99, 101, 199, 98)] }),
    single: single(),
  };
  const asks = [
    { size: 100 }, { size: 500, quality: 95 }, { size: 90, format: 'jpeg' }, { width: 120, height: 200 },
    { width: 100, height: 100, position: 'smart' }, { size: 80, crop: { left: 0.1, top: 0.2, width: 0.5, height: 0.6 } }, { size: 900, enlarge: true },
  ];
  for (const how of [{}, { format: 'I420' }, { shuffle: true }]) {
    const { open } = fakeDecoder(t, how);
    for (const [name, file] of Object.entries(files)) {
      const png = await heicToPng(file);
      for (const options of asks) assert.deepEqual(await heicToJpeg(file, engine, options), engine.thumbnail(png, options), name + JSON.stringify([how, options]));
    }
    assert.equal(open.frames, 0);
  }
});

test('a smart crop that needs its point first decodes twice', async t => {
  const { seen } = fakeDecoder(t);
  const { file } = picture(500, 300, 128), png = await heicToPng(file), options = { width: 100, height: 100, position: 'smart' };
  const careful = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)), { maxEstimatedBytes: 100_000_000 });
  assert.deepEqual(await heicToJpeg(file, careful, options), engine.thumbnail(png, options));
  assert.equal(seen.length, 3);
});

test('without a size, a JPEG keeps the size of the image', async t => {
  fakeDecoder(t);
  const { file } = picture(900, 300, 128, { extra: [irot(1)] });
  const made = await heicToJpeg(file, engine);
  assert.deepEqual(made, await heicToJpeg(file, engine, { size: 4096 }));
  assert.deepEqual([made[0], made[1]], [255, 216]);
  const { width, height } = engine.inspect(made);
  assert.deepEqual([width, height], [300, 900]);
  assert.deepEqual(await heicToJpeg(file, engine, { quality: 50 }), engine.thumbnail(await heicToPng(file), { size: 4096, quality: 50 }));
  assert.deepEqual(await heicToJpeg(file, engine, { width: 60 }), engine.thumbnail(await heicToPng(file), { width: 60 }));
});

test('makes only a JPEG, and says so', async t => {
  fakeDecoder(t);
  for (const format of ['webp', 'png']) await assert.rejects(heicToJpeg(single(), engine, { format }), /only makes a jpeg/);
  for (const none of [undefined, {}, { size: 100 }, { thumbnail: engine.thumbnail }]) await assert.rejects(heicToJpeg(single(), none), /expected an engine/);
});

test('errors are the same without a PNG, and leave no memory behind', async t => {
  await assert.rejects(heicToJpeg(single(), engine), /no HEIC decoder/);
  await assert.rejects(heicToJpeg('file', engine), TypeError);
  fakeDecoder(t, { fail: 'broken' });
  const { file } = picture(1000, 1000, 256), before = engine.memoryBytes;
  for (let i = 0; i < 100; i++) await assert.rejects(heicToJpeg(file, engine), /malformed image/);
  await assert.rejects(heicToJpeg(file, engine, { size: 0 }), RangeError);
  fakeDecoder(t);
  for (let i = 0; i < 60; i++) await heicToJpeg(file, engine, { size: 50 });
  assert.ok(engine.memoryBytes - before < 4 << 20);
});

test('reads a file from a real encoder', async () => {
  const image = readHeic(await readFile(new URL('fixtures/heic/lookout.heic', import.meta.url)));
  assert.deepEqual([image.crop.width, image.crop.height, image.tiles.length, image.orientation], [200, 150, 1, 1]);
  assert.equal(isPlain(image.config), true);
  assert.match(codecName(image.config), /^hvc1\.[123]\./);
  assert.equal(plainConfig(image.config).config.length, image.config.length);
  // The tile is whole: NAL units, each after its length, that end where it does.
  const [tile] = image.tiles, v = new DataView(tile.buffer, tile.byteOffset, tile.length);
  let at = 0;
  while (at < tile.length) at += 4 + v.getUint32(at);
  assert.equal(at, tile.length);
});

test('reads items in pieces, and files with stray bytes at the end', async t => {
  fakeDecoder(t);
  const whole = await heicToPng(picture(100, 100, 64).file), { file } = picture(100, 100, 64, { pieces: true });
  assert.deepEqual(await heicToPng(file), whole);
  assert.deepEqual(await heicToPng(Uint8Array.from([...file, ...Array(20).fill(65)])), whole);
});

test('tiles made to share their bytes do not fill the memory', () => {
  const { file } = picture(256, 256, 64, { pieces: true }), v = new DataView(file.buffer);
  // Every tile gets the first one's place, and with it the same two pieces.
  const list = Buffer.from(file).indexOf('iloc') + 12, entry = 6 + 16;
  const length = v.getUint32(list + 10) * 2;
  for (let i = 0; i < 16; i++) {
    v.setUint32(list + i * entry + 6, v.getUint32(list + 6));
    v.setUint32(list + i * entry + 14, v.getUint32(list + 6));
    v.setUint32(list + i * entry + 10, length);
    v.setUint32(list + i * entry + 18, length);
  }
  assert.throws(() => readHeic(file), /malformed image/);
});

test('hands over tiles as the decoder asks, and leaves no timer behind', async t => {
  const { open } = fakeDecoder(t);
  const { file } = picture(640, 640, 64), { setTimeout, clearTimeout } = globalThis, timers = new Set();
  // As in a background tab, where they hardly run.
  globalThis.setTimeout = done => {
    const timer = setTimeout(done, 5000).unref();
    timers.add(timer);
    return timer;
  };
  globalThis.clearTimeout = timer => {
    timers.delete(timer);
    clearTimeout(timer);
  };
  t.after(() => { Object.assign(globalThis, { setTimeout, clearTimeout }); });
  const began = performance.now();
  await heicToPng(file);
  assert.ok(performance.now() - began < 4000);
  assert.equal(timers.size, 0);
  assert.equal(open.frames, 0);
});

test('says when there is no decoder', async t => {
  assert.equal(await canDecode(single()), false);
  await assert.rejects(heicToPng(single()), /no HEIC decoder/);
  fakeDecoder(t, { supported: false });
  assert.equal(await canDecode(single()), false);
  await assert.rejects(heicToPng(single()), /no HEIC decoder/);
});

test('says which images it can read', async t => {
  fakeDecoder(t);
  assert.equal(await canDecode(single()), true);
  const deep = config('full');
  deep[17] |= 2;
  for (const options of [{ settings: deep }, { type: 'av01' }, { extra: [nclx(9, 16, 9, true)] }]) {
    assert.equal(await canDecode(single(options)), false);
    await assert.rejects(heicToPng(single(options)), /unsupported image/);
  }
  await assert.rejects(heicToPng('file'), TypeError);
  await assert.rejects(heicToPng(new Uint8Array(100)), /unsupported image/);
});

test('refuses sizes the engine would', async t => {
  fakeDecoder(t);
  const file = single(), at = Buffer.from(file).indexOf(Buffer.from([...u32(64), ...u32(64)]), Buffer.from(file).lastIndexOf('ispe'));
  file.set([...u32(20_000), ...u32(20_000)], at);
  await assert.rejects(heicToPng(file), /image too large/);
});

test('a damaged file never hangs or gives half an image', async t => {
  const { open } = fakeDecoder(t);
  const { file } = picture(100, 100, 64, { extra: [irot(1), icc(new Uint8Array(200))] });
  const end = Buffer.from(file).indexOf('mdat');
  for (let length = 0; length < file.length; length += length < end ? 3 : 997) await assert.rejects(heicToPng(file.slice(0, length)), /(malformed|unsupported) image/);
  for (let i = 0; i < end; i++) {
    const damaged = file.slice();
    damaged[i] ^= 0xff;
    await heicToPng(damaged).catch(error => assert.match(error.message, /^((malformed|unsupported) image|image too large)$/));
  }
  assert.equal(open.frames, 0);
});

test('reports what the decoder could not read', async t => {
  fakeDecoder(t, { fail: 'broken' });
  await assert.rejects(heicToPng(single()), error => error.message === 'malformed image' && error.cause.message === 'broken');
  fakeDecoder(t, { drop: 1 });
  await assert.rejects(heicToPng(picture(100, 100, 64).file), /malformed image/);
  const { open } = fakeDecoder(t, { format: 'P010' });
  await assert.rejects(heicToPng(single()), /unsupported image/);
  assert.equal(open.frames, 0);
});

test('odd tile sizes use the PNG path', async t => {
  fakeDecoder(t);
  // The decoder returns padded 64 by 64 frames for 63 by 63 tiles.
  const file = heic({ width: 126, height: 63, tile: 63, tiles: [samples(64, grey(90)), samples(64, grey(180))] });
  const options = { size: 40 };
  assert.equal(await canDecode(file), true);
  assert.deepEqual(await heicToJpeg(file, engine, options), engine.thumbnail(await heicToPng(file), options));
});

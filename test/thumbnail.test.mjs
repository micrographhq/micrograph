import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { constants, crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { cropPoint, load } from '../micrograph.mjs';
import { chunk, png } from './png.mjs';
import { readOptions } from '../responsive/address.mjs';

const engine = await load(readFileSync('micrograph.wasm'));
// Pillow fixtures: solid red 1000x16, and RGB-coded 300x150 with a renamed ICC description.
const wide = readFileSync('test/fixtures/wide.jpg');
const coded = readFileSync('test/fixtures/coded.jpg');
// 300x150 greyscale with a minimal grey ICC profile.
const grey = readFileSync('test/fixtures/grey.jpg');

test('reject missing scan data in the only MCU row, even with an end marker', () => {
  for (const n of [100, 200]) {
    const cut = wide.subarray(0, -n);
    for (const bytes of [cut, Buffer.concat([cut, wide.subarray(-2)])]) {
      assert.throws(() => engine.thumbnail(bytes), /malformed image/);
    }
  }
  assert.deepEqual(engine.thumbnail(wide.subarray(0, -2)), engine.thumbnail(wide));
});

test('preserve the complete ICC segment on RGB fallback', () => {
  const at = coded.indexOf('ICC_PROFILE') - 4;
  assert.ok(at > 0);
  const segment = coded.subarray(at, at + 2 + coded.readUInt16BE(at + 2));
  assert.ok(Buffer.from(engine.thumbnail(coded, { size: 100 })).includes(segment));
});

test('drop a grey ICC profile, since the output has three channels', () => {
  assert.ok(grey.includes('ICC_PROFILE'));
  const out = Buffer.from(engine.thumbnail(grey, { size: 100 }));
  assert.ok(!out.includes('ICC_PROFILE'));
});

test('reject invalid arguments before growing memory', () => {
  const before = engine.memoryBytes;
  for (const size of [-1, 0, 1.2, 4097, Infinity, NaN]) {
    assert.throws(() => engine.thumbnail(wide, { size }), RangeError);
  }
  for (const options of [{ quality: 101 }, { quality: 0 }, { margin: 99 }, { margin: 201 }, { format: 'avif' }, { format: null }]) {
    assert.throws(() => engine.thumbnail(wide, options), RangeError);
  }
  assert.throws(() => engine.thumbnail([]), TypeError);
  assert.equal(engine.memoryBytes, before);
});

// Width and height from the first baseline frame header.
const dimensions = jpeg => {
  const b = Buffer.from(jpeg);
  let at = 2;
  while (b[at + 1] !== 0xc0) at += 2 + b.readUInt16BE(at + 2);
  return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
};

test('multiply size by dpr without enlarging the image', () => {
  for (const [dpr, width, height] of [[undefined, 100, 50], [1, 100, 50], [2, 200, 100], [1.5, 150, 75], [0.5, 50, 25], [4, 300, 150]]) {
    assert.deepEqual(dimensions(engine.thumbnail(coded, { size: 100, dpr })), [width, height]);
  }
  assert.deepEqual(engine.thumbnail(wide, { size: 100, dpr: 2.625 }), engine.thumbnail(wide, { size: 263 }));
});

test('reject an invalid dpr before growing memory', () => {
  const before = engine.memoryBytes;
  for (const dpr of [0, -1, NaN, Infinity, '2', null, 0.0001, 41]) {
    assert.throws(() => engine.thumbnail(wide, { size: 100, dpr }), RangeError);
  }
  assert.equal(engine.memoryBytes, before);
});

test('clamp Worker options, letting dpr give way to the edge limit', () => {
  const read = query => readOptions(new URLSearchParams(query));
  assert.deepEqual(read(''), { size: 800, dpr: 1, quality: 80, format: 'jpeg' });
  assert.deepEqual(read('size=400&dpr=2.625&quality=70'), { size: 400, dpr: 2.625, quality: 70, format: 'jpeg' });
  for (const [dpr, expected] of [['0.5', 1], ['-2', 1], ['0', 1], ['', 1], ['9', 4], ['Infinity', 4]]) {
    assert.equal(read(`size=100&dpr=${dpr}`).dpr, expected);
  }
  assert.equal(read('size=2.5e1&dpr=2').size, 25);
  assert.equal(read('size=100.5&dpr=2'), null);
  assert.deepEqual(read('size=&dpr=&quality=+'), read(''));
  assert.deepEqual(read('size=0&dpr=0&quality=0'), { size: 16, dpr: 1, quality: 1, format: 'jpeg' });
  for (const name of ['size', 'dpr', 'quality']) for (const text of ['oops', '80px', 'NaN']) assert.equal(read(`${name}=${text}`), null, name + text);
  assert.equal(read('width=100&dpr=oops'), null);
  assert.equal(read('format=png&quality=oops').quality, 80); // PNG has no quality, so it is not read
  assert.equal(read('format=webp').format, 'webp');
  for (const format of ['avif', 'WEBP', 'image/webp']) assert.equal(read(`format=${format}`), null);
  for (let size = 16; size <= 2000; size++) {
    const o = read(`size=${size}&dpr=4`);
    assert.equal(Math.round(o.size * o.dpr), Math.min(size * 4, 2000));
  }
});

test('crop to fill width x height, without enlarging', () => {
  // `coded` is 300x150. A box larger than the image keeps its shape and shrinks to fit.
  for (const [options, expected] of [
    [{ width: 100, height: 100 }, [100, 100]],
    [{ width: 40, height: 120, fit: 'cover' }, [40, 120]],
    [{ width: 50, height: 50, dpr: 2 }, [100, 100]],
    [{ width: 101, height: 33, dpr: 1.5 }, [152, 50]],
    [{ width: 400, height: 400 }, [150, 150]],
    [{ width: 100, height: 100, dpr: 3 }, [150, 150]],
    [{ width: 1200, height: 300 }, [300, 75]],
    [{ width: 4096, height: 1 }, [300, 1]],
    [{ width: 100, height: 100, fit: 'inside' }, [100, 50]],
    [{ width: 400, height: 40, fit: 'inside' }, [80, 40]],
    [{ width: 100 }, [100, 50]],
    [{ height: 100 }, [200, 100]],
    [{ height: 30, dpr: 2 }, [120, 60]],
    [{ width: 1000 }, [300, 150]],
  ]) {
    assert.deepEqual(dimensions(engine.thumbnail(coded, options)), expected, JSON.stringify(options));
    assert.deepEqual(inspect(engine.thumbnail(coded, { ...options, format: 'webp' })).size, expected);
  }
  assert.deepEqual(engine.thumbnail(coded, { width: 100, height: 100, fit: 'inside' }), engine.thumbnail(coded, { size: 100 }));
});

test('crop from the centre, after turning the image upright', () => {
  // 32x32 squares of red, green and blue, side by side.
  const bands = readFileSync('test/fixtures/bands.jpg');
  const green = engine.thumbnail(readFileSync('test/fixtures/green.jpg'));
  assert.deepEqual(engine.thumbnail(bands, { width: 32, height: 32 }), green);
  assert.notDeepEqual(engine.thumbnail(bands, { width: 32, height: 32, fit: 'inside' }), green);
  // The same file with an EXIF orientation of 6, a quarter turn, stands 32x96.
  const exif = Buffer.from('ffe10022457869660000' + '4d4d002a00000008' + '0001' + '0112000300000001' + '00060000' + '00000000', 'hex');
  const turned = Buffer.concat([bands.subarray(0, 2), exif, bands.subarray(2)]);
  assert.deepEqual(dimensions(engine.thumbnail(turned)), [32, 96]);
  assert.deepEqual(engine.thumbnail(turned, { width: 32, height: 32 }), green);
  assert.deepEqual(dimensions(engine.thumbnail(turned, { width: 20, height: 50 })), [20, 50]);
});

test('changing a crop point changes no later crop', () => {
  for (const position of ['center', [0.5, 0.5]]) {
    cropPoint(position)[0] = 0;
    assert.deepEqual(cropPoint(position), [0.5, 0.5]);
  }
});

test('a crop point needs both of its numbers', () => {
  for (const position of [Array(2), [, 0.5], [0.5, ,], [0.5, undefined]]) {
    assert.equal(cropPoint(position), null);
    assert.throws(() => engine.thumbnail(wide, { width: 8, height: 8, position }), RangeError);
  }
});

test('crop around a position in the upright image', () => {
  // `bands` is red, green and blue squares side by side. The point is kept as near the middle as the edges allow.
  const bands = readFileSync('test/fixtures/bands.jpg');
  const crop = (input, position) => engine.thumbnail(input, { width: 32, height: 32, position });
  const [red, green, blue] = ['left', 'center', 'right'].map(position => crop(bands, position));
  assert.deepEqual(green, crop(bands));
  assert.notDeepEqual(red, green);
  assert.notDeepEqual(blue, green);
  assert.notDeepEqual(red, blue);
  for (const [position, expected] of [
    ['top-left', red], ['bottom-left', red], [[0, 1], red], [[0.1, 0.5], red], ['top', green], ['bottom', green],
    [[0.5, 0], green], ['top-right', blue], ['bottom-right', blue], [[0.9, 0.5], blue],
  ]) assert.deepEqual(crop(bands, position), expected, String(position));
  // Which band each EXIF orientation puts first, reading across or down the upright image.
  for (const [orientation, first] of [[1, red], [2, blue], [3, blue], [4, red], [5, red], [6, red], [7, blue], [8, blue]]) {
    const exif = Buffer.from(`ffe10022457869660000` + `4d4d002a00000008` + `0001` + `0112000300000001` + `000${orientation}0000` + `00000000`, 'hex');
    const turned = Buffer.concat([bands.subarray(0, 2), exif, bands.subarray(2)]);
    assert.deepEqual(crop(turned, 'top-left'), first, `orientation ${orientation}`);
    assert.deepEqual(crop(turned, 'bottom-right'), first === red ? blue : red, `orientation ${orientation}`);
  }
});

test('crop cuts out a part first, however the file is turned', () => {
  // `bands` is red, green and blue squares side by side.
  const bands = readFileSync('test/fixtures/bands.jpg');
  const part = (left, width = 1 / 3) => ({ left, top: 0, width, height: 1 });
  const cut = (input, crop, rest) => engine.thumbnail(input, { ...rest, crop });
  const at = position => engine.thumbnail(bands, { width: 32, height: 32, position });
  const [red, green, blue] = ['left', 'center', 'right'].map(at);
  for (const [left, expected] of [[0, red], [1 / 3, green], [2 / 3, blue]]) assert.deepEqual(cut(bands, part(left)), expected);
  assert.deepEqual(cut(bands, part(0, 1)), engine.thumbnail(bands));
  // The other options see only the part.
  assert.deepEqual(cut(bands, part(0, 2 / 3), { width: 32, height: 32, position: 'right' }), green);
  assert.deepEqual(dimensions(cut(bands, part(0, 2 / 3), { width: 20 })), [20, 10]);
  assert.deepEqual(dimensions(cut(bands, { left: 0.5, top: 0.5, width: 1e-9, height: 1e-9 })), [1, 1]);
  // Orientations 5 to 8 stand the bands on top of each other.
  for (const [orientation, first] of [[1, red], [2, blue], [3, blue], [4, red], [5, red], [6, red], [7, blue], [8, blue]]) {
    const exif = Buffer.from(`ffe10022457869660000` + `4d4d002a00000008` + `0001` + `0112000300000001` + `000${orientation}0000` + `00000000`, 'hex');
    const turned = Buffer.concat([bands.subarray(0, 2), exif, bands.subarray(2)]);
    const crop = orientation < 5 ? part(0) : { left: 0, top: 0, width: 1, height: 1 / 3 };
    assert.deepEqual(cut(turned, crop), first, `orientation ${orientation}`);
  }
});

test('a small image is enlarged only when asked', () => {
  for (const name of ['green.jpg', 'scans-progressive.jpg', 'clear.webp', 'clear-lossless.webp', 'interlaced.gif']) {
    const input = readFileSync('test/fixtures/' + name);
    const { width, height } = engine.inspect(input);
    for (const format of ['jpeg', 'webp', 'png']) {
      const box = { width: width * 3 + 1, height: height * 2, format };
      const size = options => { const { width, height } = engine.inspect(engine.thumbnail(input, options)); return [width, height]; };
      assert.deepEqual(size({ ...box, enlarge: true }), [box.width, box.height], name);
      assert.deepEqual(size({ ...box, fit: 'inside', enlarge: true }), [width * 2, height * 2], name);
      assert.deepEqual(size({ ...box, fit: 'inside' }), [width, height], name);
      assert.deepEqual(engine.thumbnail(input, { ...box, fit: 'inside', enlarge: false }), engine.thumbnail(input, { ...box, fit: 'inside' }));
    }
    const smaller = { width: Math.ceil(width / 2), height: Math.ceil(height / 3) };
    assert.deepEqual(engine.thumbnail(input, { ...smaller, enlarge: true }), engine.thumbnail(input, smaller), name);
  }
});

test('several crops of one image match separate calls', () => {
  const crops = [undefined, { left: 0.1, top: 0.2, width: 0.3, height: 0.3 }, { left: 0.5, top: 0.2, width: 0.3, height: 0.3 }];
  for (const name of ['coded.jpg', 'scans-progressive.jpg', 'clear.webp', 'clear-lossless.webp', 'interlaced.gif']) {
    const input = readFileSync('test/fixtures/' + name);
    const requests = crops.flatMap(crop => ['jpeg', 'png'].map(format => ({ width: 9, height: 7, crop, format })));
    assert.deepEqual(engine.variants(input, requests), requests.map(options => engine.thumbnail(input, options)), name);
  }
});

test('reject sizes that are invalid or do not go together', () => {
  const before = engine.memoryBytes;
  for (const options of [
    { width: 0 }, { height: 1.5 }, { width: 4097 }, { width: '100' }, { width: null }, { width: 100, height: NaN },
    { width: 100, height: 2100, dpr: 2 }, { size: 100, width: 100 }, { size: 100, height: 100, width: 100 }, { size: null },
    { width: 100, height: 100, fit: 'fill' }, { width: 100, fit: 'cover' }, { size: 100, fit: 'cover' }, { fit: 'cover' },
    { position: 'top' }, { width: 100, position: 'top' }, { width: 100, height: 100, fit: 'inside', position: 'top' },
    ...['', 'middle', 'left-top', '-left', 'toString', null, 0.5, [0.5], [0.5, 0.5, 0.5], [0, 1.1], [-0.1, 0], [NaN, 0], ['0', '0']]
      .map(position => ({ width: 100, height: 100, position })),
    ...[null, 'top', [0, 0, 1, 1], {}, { left: 0, top: 0, width: 1 }, { left: 0, top: 0, width: 0, height: 1 }, { left: 0.6, top: 0, width: 0.5, height: 1 },
      { left: -0.1, top: 0, width: 0.5, height: 1 }, { left: 0, top: NaN, width: 1, height: 1 }, { left: 0, top: 0, width: '1', height: 1 }].map(crop => ({ crop })),
    { width: 100, height: 100, position: 'smart', crop: { left: 0, top: 0, width: 1, height: 1 } }, { enlarge: 1 },
  ]) assert.throws(() => engine.thumbnail(wide, options), RangeError, JSON.stringify(options));
  assert.equal(engine.memoryBytes, before);
});

test('read width, height and fit in the Worker', () => {
  const read = query => readOptions(new URLSearchParams(query));
  const rest = { quality: 80, format: 'jpeg' };
  assert.deepEqual(read('width=400&height=300'), { width: 400, height: 300, fit: 'cover', dpr: 1, ...rest });
  for (const [position, point] of [['top', [0.5, 0]], ['bottom-left', [0, 1]], ['0.5,0.2', [0.5, 0.2]], ['.25,1', [0.25, 1]]]) {
    assert.deepEqual(read(`width=400&height=300&position=${position}`).position, point);
  }
  assert.deepEqual(read('width=400&height=1000&fit=inside&dpr=3'), { width: 400, height: 1000, fit: 'inside', dpr: 2, ...rest });
  assert.deepEqual(read('width=400&dpr=2'), { width: 400, height: 1000, fit: 'inside', dpr: 2, ...rest });
  assert.deepEqual(read('height=9999'), { width: 2000, height: 2000, fit: 'inside', dpr: 1, ...rest });
  for (const query of ['width=1.5', 'width=abc', 'width=100&fit=cover', 'size=100&width=100', 'width=100&height=100&fit=fill', 'fit=cover',
    'position=top', 'size=100&position=top', 'width=100&position=top', 'width=100&height=100&fit=inside&position=top',
    ...['middle', '0.5', '0.5,', '0.5,1.1', '-1,0', '0.5,0.5,0.5', '1.2.3,0'].map(p => `width=100&height=100&position=${p}`)]) {
    assert.equal(read(query), null, query);
  }
  for (let width = 16; width <= 2000; width += 7) {
    for (const dpr of [1, 2.625, 4]) {
      const o = read(`width=${width}&dpr=${dpr}`);
      assert.ok(Math.round(o.height * o.dpr) <= 2000 && Math.round(o.width * o.dpr) <= 2000);
      engine.thumbnail(wide, o);
    }
  }
});

test('release input if output allocation fails', async t => {
  const freed = [];
  let calls = 0;
  t.mock.method(WebAssembly, 'instantiate', async () => ({ exports: {
    blood_alloc: () => ++calls === 1 ? 16 : 0,
    blood_free: (...args) => freed.push(args),
    memory: { buffer: new ArrayBuffer(16 + wide.length) },
    thumb_pixels: () => 1,
  } }));
  const instance = await load();
  assert.throws(() => instance.thumbnail(wide), /out of memory/);
  assert.deepEqual(freed, [[16, wide.length]]);
});

const webp = name => readFileSync(`test/fixtures/${name}.webp`);

test('read lossy and lossless WebP as the same colour', () => {
  // Coarse quantization absorbs the one-level difference between the two files.
  const make = name => engine.thumbnail(webp(name), { size: 100, quality: 40 });
  assert.deepEqual(dimensions(make('red')), [100, 50]);
  assert.deepEqual(make('red'), make('red-lossless'));
  assert.notDeepEqual(make('red'), make('white'));
});

test('put transparent WebP on white', () => {
  const white = engine.thumbnail(webp('white'), { size: 100 });
  assert.deepEqual(engine.thumbnail(webp('clear'), { size: 100 }), white);
  assert.deepEqual(engine.thumbnail(webp('clear-lossless'), { size: 100 }), white);
});

test('turn WebP upright from its EXIF chunk', () => {
  // At full size nothing is resampled. The two files differ by a level or two, which coarse quantization absorbs.
  const make = name => engine.thumbnail(webp(name), { quality: 40 });
  for (const o of [3, 6]) assert.deepEqual(make(`turn${o}`), make(`turned${o}`));
  assert.deepEqual(dimensions(engine.thumbnail(webp('turn6'), { size: 100 })), [50, 100]);
});

test('place the first frame of an animated WebP on its canvas', () => {
  assert.deepEqual(engine.thumbnail(webp('frame'), { size: 100 }), engine.thumbnail(webp('framed'), { size: 100 }));
});

test('keep a WebP colour profile unless it is sRGB', () => {
  const file = webp('profile');
  const at = file.indexOf('ICCP');
  const profile = file.subarray(at + 8, at + 8 + file.readUInt32LE(at + 4));
  const out = Buffer.from(engine.thumbnail(file, { size: 100 }));
  assert.ok(out.includes(Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01', 'latin1'), profile])));
  assert.ok(!Buffer.from(engine.thumbnail(webp('srgb'), { size: 100 })).includes('ICC_PROFILE'));
});

test('reject truncated WebP', () => {
  for (const name of ['red', 'red-lossless', 'turn3']) {
    const file = webp(name);
    for (const n of [4, 12, 20, 30, file.length - 2]) assert.throws(() => engine.thumbnail(file.subarray(0, n)), /malformed|unsupported/);
  }
});

// Chunk names, and the canvas or frame size, of a WebP file. Checks that the lengths add up.
const inspect = bytes => {
  const b = Buffer.from(bytes);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP');
  assert.equal(b.readUInt32LE(4), b.length - 8);
  const chunks = {};
  let at = 12;
  while (at < b.length) {
    const size = b.readUInt32LE(at + 4);
    chunks[b.toString('latin1', at, at + 4)] = b.subarray(at + 8, at + 8 + size);
    at += 8 + size + (size & 1);
  }
  assert.equal(at, b.length);
  return { chunks, size: [chunks['VP8 '].readUInt16LE(6), chunks['VP8 '].readUInt16LE(8)] };
};

test('write WebP at the same size and in the same colour as JPEG', () => {
  const make = (bytes, options) => engine.thumbnail(bytes, { size: 100, ...options });
  for (const file of [wide, coded, grey, webp('red'), webp('red-lossless'), webp('turn6'), webp('frame')]) {
    assert.deepEqual(inspect(make(file, { format: 'webp' })).size, dimensions(make(file)));
  }
  assert.deepEqual(make(make(webp('red'), { format: 'webp' }), { quality: 10 }), make(webp('red'), { quality: 10 }));
});

test('compress harder at lower WebP quality', () => {
  const sizes = [100, 90, 60, 20, 1].map(quality => engine.thumbnail(webp('turned3'), { format: 'webp', quality }).length);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.ok(sizes[0] > sizes[4]);
});

test('keep transparency in WebP output', () => {
  for (const name of ['clear', 'clear-lossless']) {
    const out = engine.thumbnail(webp(name), { size: 100, format: 'webp' });
    assert.ok(inspect(out).chunks.ALPH);
    // Reading it back for a JPEG puts it on white again.
    assert.deepEqual(engine.thumbnail(out, { size: 100 }), engine.thumbnail(webp('white'), { size: 100 }));
  }
  assert.deepEqual(Object.keys(inspect(engine.thumbnail(webp('red'), { size: 100, format: 'webp' })).chunks), ['VP8 ']);
});

test('keep a colour profile in WebP output', () => {
  const file = webp('profile');
  const { ICCP } = inspect(engine.thumbnail(file, { size: 100, format: 'webp' })).chunks;
  const at = file.indexOf('ICCP');
  assert.deepEqual(ICCP, file.subarray(at + 8, at + 8 + file.readUInt32LE(at + 4)));
  // JPEG keeps its profile in APP2 segments, each with a 14-byte header.
  const from = coded.indexOf('ICC_PROFILE') + 14;
  assert.deepEqual(inspect(engine.thumbnail(coded, { size: 100, format: 'webp' })).chunks.ICCP,
    coded.subarray(from, from - 16 + coded.readUInt16BE(from - 16)));
  assert.equal(inspect(engine.thumbnail(grey, { size: 100, format: 'webp' })).chunks.ICCP, undefined);
});

// One picture with the same coefficients in all three files, 300x200, which Pillow wrote.
const scans = name => readFileSync(`test/fixtures/scans-${name}.jpg`);

test('read progressive scans, with and without restart markers', () => {
  for (const options of [{ size: 300 }, { size: 120 }, { size: 60 }, { size: 30 }, { width: 50, height: 50 }]) {
    const progressive = engine.thumbnail(scans('progressive'), options);
    assert.deepEqual(engine.thumbnail(scans('restarts'), options), progressive);
    const baseline = engine.thumbnail(scans('baseline'), options);
    assert.deepEqual(dimensions(progressive), dimensions(baseline));
    assert.ok(Math.abs(progressive.length - baseline.length) <= baseline.length * 0.02);
  }
  // Every coefficient is used at full size, so the pictures match exactly.
  assert.deepEqual(engine.thumbnail(scans('progressive'), { size: 300 }), engine.thumbnail(scans('baseline'), { size: 300 }));
});

test('reject progressive files that are cut short', () => {
  const file = scans('progressive');
  for (const part of [0.3, 0.6, 0.9]) {
    assert.throws(() => engine.thumbnail(file.subarray(0, Math.floor(file.length * part))), /malformed image/);
  }
});

// Smooth, with a little noise so that the data does not compress away.
const noisy = (x, y) => [x * 2 + (x * y * 7) % 13, y * 3 + (x * 5 + y * 11) % 17, 200 - x + (x ^ y) % 9].map(v => v & 255);
const sizes = [{ size: 150 }, { size: 70 }, { size: 20 }, { width: 30, height: 30 }];
const same = (a, b, message) => {
  for (const options of sizes) for (const format of ['jpeg', 'webp']) {
    assert.deepEqual(engine.thumbnail(a, { ...options, format }), engine.thumbnail(b, { ...options, format }), message);
  }
};

test('WebP prediction preserves the last column across macroblock rows', () => {
  // From the full-frame encoder, with one and four macroblocks across and a partial last row.
  for (const [width, expected] of [
    [13, '07a79c41074987b5c0d8d5dfcf3d017d4952758ab9b7a733c8758954c7909fe5'],
    [49, 'ec8b674d752f6d90147a6dc6e339ecb964b0431e5d3ac627d768535d62726bba'],
  ]) {
    const output = engine.thumbnail(png(width, 67, 2, 8, noisy), { format: 'webp', quality: 80, size: 100 });
    assert.equal(createHash('sha256').update(output).digest('hex'), expected);
  }
});

test('WebP alpha blending matches scalar rounding across SIMD lanes and odd edges', () => {
  const rgba = png(67, 39, 6, 8, (x, y) => [x * 3, y * 6, 173, (x * 17 + y * 29) & 255]);
  const encoded = engine.thumbnail(rgba, { size: 100, format: 'webp' });
  const decoded = engine.thumbnail(encoded, { size: 100, format: 'png' });
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(hash(encoded), '3ede490e0ac5e47af57912c99cd0dc345b741647c1bb0e4fa0e5a4a4cb8f78a8');
  assert.equal(hash(decoded), '8a4c41cc0f308387f4abc7e3f73de554eb8d404ab4d03d67703c27c7169f3f86');
});

test('WebP variants can mix filtered and unfiltered rows in either order', () => {
  const input = engine.thumbnail(png(321, 241, 2, 8, noisy), { size: 400, format: 'webp', quality: 60 });
  const requests = [{ size: 65 }, { size: 220, format: 'webp' }];
  for (const jobs of [requests, requests.toReversed()]) {
    assert.deepEqual(engine.variants(input, jobs), jobs.map(job => engine.thumbnail(input, job)));
  }
});

test('read the same picture from every way of storing it as PNG', () => {
  const plain = png(150, 101, 2, 8, noisy);
  assert.deepEqual(dimensions(engine.thumbnail(plain)), [150, 101]);
  for (let type = 1; type < 5; type++) {
    same(png(150, 101, 2, 8, noisy, { filter: () => type }), plain, `filter ${type}`);
    same(png(150, 101, 6, 8, (x, y) => [...noisy(x, y), 255], { filter: () => type }), plain, `RGBA, filter ${type}`);
    same(png(150, 101, 2, 16, (x, y) => noisy(x, y).map(v => v * 257), { filter: () => type }), plain, `16-bit, filter ${type}`);
  }
  same(png(150, 101, 2, 8, noisy, { filter: y => y * 7 % 5 }), plain, 'mixed filters');
  same(png(150, 101, 6, 16, (x, y) => [...noisy(x, y).map(v => v * 257), 65535]), plain, '16-bit RGBA');
  same(png(150, 101, 2, 8, noisy, { interlace: 1, filter: y => y % 5 }), plain, 'interlaced');
  same(png(150, 101, 2, 8, noisy, { cut: 100 }), plain, 'many chunks');
  for (const deflate of [{ level: 0 }, { level: 9 }, { strategy: constants.Z_FIXED }, { strategy: constants.Z_HUFFMAN_ONLY }, { strategy: constants.Z_RLE }, { windowBits: 9 }]) {
    same(png(150, 101, 2, 8, noisy, { deflate }), plain, JSON.stringify(deflate));
  }
});

test('read grey and palette PNG at every depth', () => {
  for (const depth of [1, 2, 4, 8]) {
    const top = 2 ** depth - 1;
    const step = (x, y) => (x * 3 + y * 5 >> 3) & top;
    const grey = (x, y) => Math.floor(step(x, y) * 255 / top);
    const rgb = png(150, 101, 2, 8, (x, y) => Array(3).fill(grey(x, y)));
    const palette = Buffer.from(Array.from({ length: top + 1 }, (_, i) => Array(3).fill(Math.floor(i * 255 / top))).flat());
    for (const interlace of [0, 1]) {
      same(png(150, 101, 3, depth, (x, y) => [step(x, y)], { interlace, before: [chunk('PLTE', palette)] }), rgb, `palette ${depth}`);
      // An 8-bit grey file has a single plane, and rounds its way there once less.
      if (depth < 8 || interlace) same(png(150, 101, 0, depth, (x, y) => [step(x, y)], { interlace }), rgb, `grey ${depth}`);
    }
  }
  const grey = png(64, 64, 0, 8, () => [90]);
  assert.deepEqual(engine.thumbnail(grey), engine.thumbnail(png(64, 64, 2, 8, () => [90, 90, 90])));
  assert.deepEqual(engine.thumbnail(grey, { size: 5 }), engine.thumbnail(png(64, 64, 4, 8, () => [90, 255]), { size: 5 }));
});

test('treat every kind of PNG transparency alike', () => {
  const clear = x => x < 60;
  const red = [200, 30, 40];
  const file = png(120, 80, 6, 8, x => clear(x) ? [9, 9, 9, 0] : [...red, 255]);
  const white = png(120, 80, 2, 8, x => clear(x) ? [255, 255, 255] : red);
  const keyed = png(120, 80, 2, 8, x => clear(x) ? [1, 2, 3] : red, { before: [chunk('tRNS', Buffer.from([0, 1, 0, 2, 0, 3]))] });
  const palette = png(120, 80, 3, 1, x => [clear(x) ? 0 : 1], { before: [chunk('PLTE', Buffer.from([7, 7, 7, ...red])), chunk('tRNS', Buffer.from([0]))] });
  for (const options of sizes) {
    const onWhite = engine.thumbnail(white, options);
    const kept = engine.thumbnail(file, { ...options, format: 'webp' });
    assert.ok(inspect(kept).chunks.ALPH);
    for (const other of [file, keyed, palette]) {
      assert.deepEqual(engine.thumbnail(other, options), onWhite);
      assert.deepEqual(engine.thumbnail(other, { ...options, format: 'webp' }), kept);
    }
  }
  // Half see-through black on white is mid grey.
  same(png(40, 40, 4, 8, () => [0, 128]), png(40, 40, 4, 8, () => [0, 128], { interlace: 1 }));
  assert.deepEqual(engine.thumbnail(png(40, 40, 4, 8, () => [0, 128])), engine.thumbnail(png(40, 40, 0, 8, () => [127])));
});

test('turn PNG upright and keep its colour profile', () => {
  const exif = Buffer.from('4d4d002a00000008' + '0001' + '0112000300000001' + '00060000' + '00000000', 'hex');
  const turned = png(101, 150, 0, 8, (x, y) => noisy(y, 100 - x).slice(2));
  // At full size nothing is resampled in a grey picture. The chunk may also follow the image data.
  for (const where of ['before', 'after']) {
    const file = png(150, 101, 0, 8, (x, y) => noisy(x, y).slice(2), { [where]: [chunk('eXIf', exif)] });
    assert.deepEqual(engine.thumbnail(file), engine.thumbnail(turned));
    assert.deepEqual(dimensions(engine.thumbnail(file, { width: 40, height: 60 })), [40, 60]);
  }
  const source = webp('profile');
  const at = source.indexOf('ICCP');
  const profile = source.subarray(at + 8, at + 8 + source.readUInt32LE(at + 4));
  const iccp = bytes => chunk('iCCP', Buffer.concat([Buffer.from('name\0\0', 'latin1'), deflateSync(bytes)]));
  const make = (color, bytes, format) => Buffer.from(engine.thumbnail(png(30, 20, color, 8, () => [1, 2, 3].slice(0, color + 1), { before: [iccp(bytes)] }), { format }));
  assert.ok(make(2, profile).includes(Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01', 'latin1'), profile])));
  assert.deepEqual(inspect(make(2, profile, 'webp')).chunks.ICCP, profile);
  assert.ok(!make(0, profile).includes('ICC_PROFILE'));
  // Far larger than the file it comes in.
  const large = Buffer.concat([profile, Buffer.alloc(1e6 - profile.length)]);
  assert.deepEqual(inspect(make(2, large, 'webp')).chunks.ICCP, large);
});

test('reject PNG that is cut short, damaged or too large', () => {
  const file = png(150, 101, 2, 8, noisy, { cut: 5000 });
  for (const n of [4, 8, 20, 33, 40, 3000, file.length - 20]) assert.throws(() => engine.thumbnail(file.subarray(0, n)), /malformed|unsupported/);
  // Without its end marker the picture is still whole.
  assert.deepEqual(engine.thumbnail(file.subarray(0, -12)), engine.thumbnail(file));
  const flipped = Buffer.from(file);
  flipped[2000] ^= 1;
  assert.throws(() => engine.thumbnail(flipped), /malformed image/);
  assert.throws(() => engine.thumbnail(png(20, 20, 2, 8, noisy, { filter: () => 0, before: [chunk('ABCD', Buffer.alloc(1))] })), /unsupported image/);
  const claims = (width, height, interlace) => {
    const head = Buffer.from(png(20, 20, 0, 8, () => [0], { interlace }));
    head.writeUInt32BE(width, 16);
    head.writeUInt32BE(height, 20);
    head.writeUInt32BE(crc32(head.subarray(12, 29)), 29);
    return head;
  };
  assert.throws(() => engine.thumbnail(claims(20, 21, 0)), /malformed image/);
  for (const [w, h, i] of [[70000, 20, 0], [20, 70000, 0], [6000, 6000, 1], [20000, 20000, 0]]) assert.throws(() => engine.thumbnail(claims(w, h, i)), /image too large/);
});

test('read a PNG in pieces, without the whole file in the engine', async () => {
  const fresh = await load(readFileSync('micrograph.wasm'));
  const file = await grain(1500, 1500).png().toBuffer();
  const data = file.subarray(file.indexOf('IDAT') - 4);
  const start = file.length - data.length;
  const pieces = [];
  for (let at = 0; at + 12 <= data.length; at += 12 + data.readUInt32BE(at)) {
    if (data.toString('latin1', at + 4, at + 8) === 'IDAT') pieces.push(data.subarray(at + 8, at + 8 + data.readUInt32BE(at)));
  }
  const stream = Buffer.concat(pieces);
  assert.ok(stream.length > 6e6);
  const cut = (...lengths) => {
    const chunks = [];
    for (let at = 0, i = 0; at < stream.length; i++) chunks.push(chunk('IDAT', stream.subarray(at, at += lengths[i % lengths.length])));
    return Buffer.concat([file.subarray(0, start), ...chunks, chunk('IEND', Buffer.alloc(0))]);
  };
  const requests = [{ size: 300 }, { size: 700, format: 'webp' }, { width: 200, height: 90, position: 'smart' }];
  const expected = fresh.variants(file, requests);
  assert.deepEqual(expected[0], engine.thumbnail(await sharp(file).png({ compressionLevel: 0 }).toBuffer(), requests[0]));
  // Chunks that end at every place in a piece, and empty ones.
  for (const lengths of [[stream.length], [65536], [65524], [65529, 3], [1, 0, 7, 40000], [200001, 0]]) {
    assert.deepEqual(fresh.variants(cut(...lengths), requests), expected, lengths.join());
  }
  const small = await load(readFileSync('micrograph.wasm'));
  assert.deepEqual(small.thumbnail(file, requests[0]), expected[0]);
  assert.ok(small.memoryBytes < 3 << 20, `${small.memoryBytes} bytes for a file of ${file.length}`);
  // Damage far into the file is still found, and later images are not affected.
  const { memoryBytes } = fresh;
  const damaged = Buffer.from(file);
  damaged[file.length - 1000] ^= 1;
  for (let i = 0; i < 20; i++) assert.throws(() => fresh.variants(damaged, requests), /malformed image/);
  assert.deepEqual(fresh.variants(file, requests), expected);
  assert.equal(fresh.memoryBytes, memoryBytes);
});

test('hold only a few rows of a large PNG', async () => {
  const small = await load(readFileSync('micrograph.wasm'));
  // 24 MP, which would be 72 MB as RGB.
  small.thumbnail(png(6000, 4000, 0, 8, x => [x & 255]), { size: 200 });
  assert.ok(small.memoryBytes < 8 << 20);
});

test('inspect headers without decoding, preserving stored dimensions and orientation', () => {
  assert.deepEqual(engine.inspect(wide), {
    width: 1000, height: 16, format: 'jpeg', orientation: 1,
    hasAlpha: false, progressive: false, fullRaster: false,
  });
  assert.equal(engine.inspect(scans('progressive')).progressive, true);
  assert.equal(engine.inspect(webp('turn6')).orientation, 6);
  assert.equal(engine.inspect(webp('clear')).hasAlpha, true);
  assert.equal(engine.inspect(png(5, 7, 2, 8, noisy, { interlace: 1 })).fullRaster, true);
  assert.equal(engine.inspect(png(5, 7, 2, 8, noisy)).fullRaster, false);
  assert.throws(() => engine.inspect(new Uint8Array([1, 2, 3])));
  assert.throws(() => engine.inspect('no'), TypeError);
});

test('a raster budget leaves streaming images and subsequent calls usable', async () => {
  const limited = await load(readFileSync('micrograph.wasm'), { maxRasterPixels: 100 });
  for (const input of [coded, webp('red-lossless'), png(20, 10, 2, 8, noisy, { interlace: 1 })]) {
    assert.throws(() => limited.thumbnail(input), /pixel budget/);
  }
  assert.deepEqual(limited.thumbnail(wide), engine.thumbnail(wide));
});

test('reassemble split JPEG colour profiles by sequence and ignore incomplete sets', () => {
  const start = coded.indexOf('ICC_PROFILE') - 4;
  const payload = coded.subarray(start + 18, start + 2 + coded.readUInt16BE(start + 2));
  function segment(number, bytes) {
    const header = Buffer.from(coded.subarray(start, start + 18));
    header.writeUInt16BE(bytes.length + 16, 2);
    header[16] = number;
    header[17] = 2;
    return Buffer.concat([header, bytes]);
  }
  const first = segment(1, payload.subarray(0, 200));
  const last = segment(2, payload.subarray(200));
  const insert = (...parts) => Buffer.concat([wide.subarray(0, 2), ...parts, wide.subarray(2)]);
  const profile = input => inspect(engine.thumbnail(input, { format: 'webp' })).chunks.ICCP;
  assert.deepEqual(profile(insert(last, first)), payload);
  assert.equal(profile(insert(first)), undefined);
  assert.equal(profile(insert(last, first, first)), undefined);
  assert.ok(!Buffer.from(engine.thumbnail(insert(last))).includes('ICC_PROFILE'));
});

test('timing instrumentation returns the same pixels as the normal path', () => {
  const options = { width: 80, height: 60, format: 'webp' };
  const { bytes, bloodMs } = engine[Symbol.for('micrograph.internal')].measure(wide, options);
  assert.deepEqual(bytes, engine.thumbnail(wide, options));
  assert.ok(Number.isFinite(bloodMs) && bloodMs >= 0);
});

test('narrow progressive crops preserve the dense decoder bytes at both edges', () => {
  const input = readFileSync('worker/public/examples/glasses.jpg');
  // Golden outputs from the dense coefficient layout before compacting crops.
  // The JPEG ones changed when its quantization did. The WebP ones show that decoding did not.
  const hashes = [
    'f9b3bba6c9b757a678e6aa4fcd663c52ea84a7b1a11b51e98e4cfef27e3f5a14',
    '5acf6a781ef71679739a189a86ece0a8e9b64af2d64d2d774533813aeb5992fa',
    '36792c7963c5e766b8e1ddd58665ede11a8b1a1cb1fbe8d4865090553bf155fc',
    '93e01828cba9affc723fb183eabc129c1607a8bb9846b221b71911566c63e96f',
  ];
  for (const position of ['left', 'right']) for (const format of ['jpeg', 'webp']) {
    const bytes = engine.thumbnail(input, { width: 90, height: 1100, position, format });
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hashes.shift());
  }
});

test('JPEG sizes just above a decode size keep their dimensions', () => {
  const input = readFileSync('worker/public/examples/glasses.jpg');
  for (const size of [751, 1501, 3001]) {
    const output = engine.inspect(engine.thumbnail(input, { size }));
    assert.deepEqual(output, engine.inspect(engine.thumbnail(input, { size, margin: 200 })));
    assert.equal(Math.max(output.width, output.height), size);
  }
});

test('variants match independent calls in request order across reductions and layouts', async () => {
  const requests = [
    { size: 800 }, { size: 240 }, { size: 160, format: 'webp' }, { size: 400 },
    { size: 240 }, { size: 320, format: 'webp' }, { width: 64, height: 96 },
    { size: 75, quality: 50 }, { size: 160 }, { size: 100, dpr: 2 },
  ];
  for (const input of [readFileSync('worker/public/examples/glasses.jpg'), wide, coded,
    readFileSync('test/fixtures/clear.webp'), readFileSync('test/fixtures/scans-restarts.jpg'),
    png(100, 80, 0, 8, () => [20])]) {
    const before = Buffer.from(input);
    const actual = engine.variants(input, requests);
    assert.deepEqual(actual, requests.map(options => engine.thumbnail(input, options)));
    assert.notEqual(actual[1].buffer, actual[4].buffer);
    assert.deepEqual(Buffer.from(input), before);
  }
  assert.deepEqual(engine.variants(wide, []), []);
  assert.throws(() => engine.variants(wide, [{ size: 10 }, { size: 0 }]), RangeError);
  const limited = await load(readFileSync('micrograph.wasm'), { maxEstimatedBytes: 1 });
  assert.throws(() => limited.variants(wide, [{ size: 20 }, { size: 40 }]), /estimated memory/);
});

test('variants decode once and match independent calls across formats, crops and every input type', async () => {
  const source = readFileSync('worker/public/examples/glasses.jpg');
  const requests = ['jpeg', 'webp', 'png'].flatMap(format => [
    { size: 60, format }, { width: 300, format }, { width: 300, format, quality: 40 }, { width: 900, format },
    { width: 120, height: 200, position: 'left', format }, { width: 500, height: 80, position: 'bottom', format }, { size: 700, format },
  ]);
  const image = sharp(source).resize(1500);
  const inputs = [
    source,
    await image.clone().jpeg({ quality: 97, chromaSubsampling: '4:4:4' }).toBuffer(),
    await image.clone().jpeg({ quality: 97, progressive: true }).toBuffer(),
    await image.clone().jpeg().withMetadata({ orientation: 6 }).toBuffer(),
    await image.clone().grayscale().jpeg({ progressive: true }).toBuffer(),
    await image.clone().toColourspace('cmyk').jpeg().toBuffer(),
    await image.clone().webp().toBuffer(),
    await image.clone().ensureAlpha(0.5).webp().toBuffer(),
    await image.clone().resize(600).ensureAlpha(0.5).webp({ lossless: true }).toBuffer(),
    await image.clone().resize(600).ensureAlpha(0.5).png().toBuffer(),
    await image.clone().resize(600).png({ progressive: true }).toBuffer(),
    readFileSync('test/fixtures/framed.webp'),
    readFileSync('test/fixtures/interlaced.gif'),
  ];
  for (const [i, input] of inputs.entries()) {
    const actual = engine.variants(input, requests);
    for (const [j, options] of requests.entries()) {
      assert.ok(Buffer.compare(actual[j], engine.thumbnail(input, options)) === 0, `input ${i}, ${JSON.stringify(options)}`);
    }
  }
});

/** An engine that counts its decodes. */
async function counted() {
  const { instantiate } = WebAssembly;
  const calls = { decodes: 0 };
  WebAssembly.instantiate = async (...args) => {
    const { exports } = (await instantiate(...args)).instance;
    const counted = name => (...numbers) => (calls.decodes++, exports[name](...numbers));
    return { exports: { ...exports, thumb_make: counted('thumb_make'), thumb_open: counted('thumb_open') } };
  };
  try {
    return [await load(readFileSync('micrograph.wasm')), calls];
  } finally {
    WebAssembly.instantiate = instantiate;
  }
}

/** An image that hardly compresses. */
function grain(width, height) {
  let seed = 1;
  return sharp(Uint8Array.from({ length: width * height * 3 }, () => (seed = seed * 48271 % 2147483647) >> 8), { raw: { width, height, channels: 3 } });
}

test('variants make a repeated request once, and give each its own bytes', async () => {
  const [counting, calls] = await counted();
  const input = await grain(1000, 1000).png().toBuffer();
  const alone = counting.thumbnail(input, { size: 1000, format: 'png' });
  const { memoryBytes } = counting;
  calls.decodes = 0;
  // Quality does not change a PNG.
  const outputs = counting.variants(input, Array.from({ length: 40 }, (_, i) => ({ size: 1000, format: 'png', quality: 50 + i })));
  assert.equal(calls.decodes, 1);
  assert.equal(counting.memoryBytes, memoryBytes);
  assert.equal(new Set(outputs.map(({ buffer }) => buffer)).size, 40);
  outputs[0].fill(0);
  assert.ok(outputs.slice(1).every(output => Buffer.compare(output, alone) === 0));
});

test('variants keep the files that fit when some come out too big', async () => {
  const [counting, calls] = await counted();
  const input = await grain(1600, 1600).jpeg({ quality: 100, chromaSubsampling: '4:4:4' }).toBuffer();
  const requests = Array.from({ length: 12 }, (_, i) => ({ size: 1600, quality: 100 - i })).concat({ size: 200 }, { size: 1600, format: 'png' });
  const outputs = counting.variants(input, requests);
  assert.ok(outputs.reduce((sum, { length }) => sum + length, 0) > 32 * 2 ** 20, 'more than the room for them');
  assert.ok(calls.decodes > 1 && calls.decodes < 5, calls.decodes + ' decodes');
  requests.forEach((options, i) => assert.ok(Buffer.compare(outputs[i], engine.thumbnail(input, options)) === 0, JSON.stringify(options)));
});

test('variants bound the memory for many large files', async () => {
  const fresh = await load(readFileSync('micrograph.wasm'));
  const input = readFileSync('worker/public/examples/glasses.jpg');
  const requests = Array.from({ length: 10 }, (_, i) => ({ width: 1600, height: 1600, quality: 91 + i }));
  const outputs = fresh.variants(input, requests);
  assert.ok(fresh.memoryBytes < 64 * 2 ** 20, fresh.memoryBytes + ' bytes');
  assert.deepEqual(outputs, requests.map(options => engine.thumbnail(input, options)));
});

test('variants count each margin as pixels of its own', async () => {
  const [counting, calls] = await counted();
  const big = { width: 2600, height: 2600, enlarge: true };
  // Together these are more than one decode may make, unless they share their pixels.
  for (const [margins, decodes] of [[[100, 100], 1], [[100, 200], 2]]) {
    calls.decodes = 0;
    counting.variants(wide, margins.map((margin, i) => ({ ...big, margin, quality: 80 + i })));
    assert.equal(calls.decodes, decodes, margins.join());
  }
});

test('variants do not repeat the work for a damaged image', async () => {
  const [counting, calls] = await counted();
  const input = await grain(300, 300).png().toBuffer();
  assert.throws(() => counting.variants(input.subarray(0, input.length >> 1), [{ size: 100 }, { size: 200 }]), /malformed/);
  assert.equal(calls.decodes, 1);
});

test('JPEG codes fit the picture and stay valid at every size and quality', () => {
  let seed = 1;
  const noise = () => (seed = seed * 48271 % 2147483647) & 255;
  const smooth = (x, y) => [x >> 1, y >> 1, 255 - (x >> 1)];
  // Up to 511 macroblocks every block is counted. From 512 one in eight is.
  for (const [width, height] of [[8, 8], [496, 256], [512, 256]]) {
    for (const [name, sample] of [['flat', () => [90, 120, 200]], ['smooth', smooth], ['noise', () => [noise(), noise(), noise()]]]) {
      const image = png(width, height, 2, 8, sample);
      for (const quality of [1, 80, 100]) {
        const bytes = Buffer.from(engine.thumbnail(image, { size: 512, quality }));
        let codes = 0;
        for (let at = 2; bytes[at + 1] !== 0xda; at += 2 + bytes.readUInt16BE(at + 2)) {
          if (bytes[at + 1] !== 0xc4) continue;
          const counts = bytes.subarray(at + 5, at + 21);
          assert.equal(bytes.readUInt16BE(at + 2), 19 + counts.reduce((a, b) => a + b));
          // The code of all ones must stay free.
          assert.ok(counts.reduce((sum, n, i) => sum + n * 2 ** (15 - i), 0) < 65536);
          codes++;
        }
        assert.equal(codes, 4);
        // The engine reads its own file back, so the codes match the data.
        assert.deepEqual(dimensions(engine.thumbnail(bytes, { size: 512 })), [width, height], `${name} ${width} ${quality}`);
      }
      if (name === 'flat' && width === 8) assert.ok(engine.thumbnail(image).length < 350);
    }
  }
});

test('reduced JPEG samples are reused only for compatible decodes of the same immutable input', async () => {
  const demo = await load(readFileSync('micrograph.wasm'));
  const { sample } = demo[Symbol.for('micrograph.internal')];
  const input = readFileSync('test/fixtures/scans-progressive.jpg');
  const check = (bytes, options, reuse) => {
    const { result, decoded } = sample(bytes, options);
    assert.deepEqual(result, engine.thumbnail(bytes, options));
    assert.equal(decoded, reuse);
  };
  for (const size of [64, 128, 256]) {
    check(input, { size }, false);
    check(input, { size: size + 1, quality: 88 }, true);
  }
  check(input.slice().subarray(0), { size: 256 }, false);
  check(wide, { size: 64 }, false);
  check(input, { size: 64 }, false);
  check(input, { size: 65 }, true);
  check(input, { size: 65, crop: { left: 0, top: 0, width: 0.3, height: 0.3 } }, false);
});

test('progressive 4:2:0 fast paths match the previous decoder across reductions', () => {
  // Pre-optimisation bytes, including an odd height and both refinement policies.
  for (const [name, size, hash] of [
    ['glasses', 480, 'e0971b523fe722d3eae5e89908b1d1110dbd74740e6ed77bc7d6c3ea1791e4de'],
    ['glasses', 980, 'fb64aa6c9a648bcc83074f309e568da97d6d7a89baf487b9f45891917f00c417'],
    ['glasses', 1024, '47d7544db6b3d768c2b9b9fa14444e765d3f2d82e97942ab4295fa95f5dbef92'],
    ['railway', 1601, '9f5f5573f25f807b16818daf0b1cda965182f1c83260ce4471529b608330ba54'],
  ]) {
    const input = readFileSync('worker/public/examples/' + name + '.jpg');
    const bytes = engine.thumbnail(input, { size, quality: 88 });
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  }
});

test('paired progressive blocks preserve odd edges, crop offsets and WebP pixels', () => {
  // Bytes from the single-block decoder, across different first-scan tables.
  for (const [name, options, hash] of [
    ['railway', { size: 775, quality: 89 }, '9ccf8b1e488a47be6b41204bcc03b3d3ec39d45edef2da63b8ab4a244052570f'],
    ['glasses', { width: 701, height: 989, position: 'right', quality: 89 }, '9dbdb7d06491f92c2f0022d7d82543b82ca90e9e036b610f9db372265ca9e27b'],
    ['lookout', { size: 755, format: 'webp' }, 'eebe34d28210b8f7645c8c4842406c6cafcbec8d20b768b036fb4c5b41a1cbc0'],
  ]) {
    const bytes = engine.thumbnail(readFileSync('worker/public/examples/' + name + '.jpg'), options);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  }
});

test('progressive DC pairs and AC runs preserve the original decoder output', () => {
  const input = readFileSync('worker/public/examples/glasses.jpg');
  // Pre-optimisation JPEG bytes at three different reduction levels.
  for (const [size, digest] of [
    [510, '744517487851213606c1d999b50ef1b6a397e4e3bfffcf0234ecac9da2a23f81'],
    [1000, '498e8374f591b1b1594988126bc342a9c0c2768ec0dadfd3c87123e1965f09ec'],
    [1501, 'ff52334e3a21ac959d27ae1f4b6e165658ccdcca2997c9f3a66e82256b49eb2d'],
  ]) {
    const jpeg = engine.thumbnail(input, { size, quality: 87 });
    assert.equal(createHash('sha256').update(jpeg).digest('hex'), digest);
  }
});

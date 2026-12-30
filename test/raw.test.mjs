import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { load } from '../micrograph.mjs';
import { isRaw, rawToJpeg } from '../raw/index.mjs';

const engine = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
const example = await readFile(new URL('../worker/public/examples/lookout.jpg', import.meta.url));
const picture = size => engine.thumbnail(example, { size });
const large = picture(600), small = picture(100);
const join = (...parts) => new Uint8Array(Buffer.concat(parts.map(part => typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const SAMPLES = [['sony.arw', 160, 120], ['canon.cr2', 160, 120]];
const CFA = 32803, LINEAR = 34892;

/**
 * A RAW file in TIFF layout. Each directory is a list of [tag, values], the first points to the others, and `at(i)` is
 * where the i-th JPEG goes.
 */
function tiff(directories, images, { magic, little = true } = {}) {
  const u16 = n => little ? [n & 255, n >> 8] : [n >> 8, n & 255];
  const u32 = n => little ? [...u16(n & 65535), ...u16(n >>> 16)] : [...u16(n >>> 16), ...u16(n & 65535)];
  const start = 2000, places = [];
  let end = start;
  for (const image of images) {
    places.push(end);
    end += image.length + 7;
  }
  const out = new Uint8Array(end).fill(7);
  out.set(join(magic ?? (little ? 'II*\0' : 'MM\0*'), u32(16)));
  const lists = directories.map(entries => entries(i => places[i])), at = lists.map((_, i) => 16 + i * 200);
  if (lists.length > 1) lists[0].push([0x14a, at.slice(1)]);
  lists.forEach((entries, i) => {
    let extra = at[i] + 120;
    out.set([...u16(entries.length), ...entries.flatMap(([tag, values]) => {
      const list = values.flatMap(u32);
      if (list.length > 4) out.set(list, extra);
      const value = list.length > 4 ? u32(extra) : list;
      if (list.length > 4) extra += list.length;
      return [...u16(tag), ...u16(4), ...u32(values.length), ...value];
    }), ...u32(0)], at[i]);
  });
  images.forEach((image, i) => out.set(image, places[i]));
  return out;
}
const camera = (orientation, images = [small, large], options) => tiff([
  () => [[0x106, [6]], [0x112, [orientation]]],
  () => [[0x106, [CFA]]],
], images, options);

test('gives the largest JPEG, exactly as the camera stored it', () => {
  for (const little of [true, false]) {
    for (const images of [[small, large], [large, small]]) {
      const file = camera(1, images, { little });
      assert.equal(isRaw(file), true);
      assert.deepEqual(rawToJpeg(file), large);
    }
  }
});

test('finds a JPEG wherever it starts, and one that ends the file', () => {
  for (let shift = 0; shift < 3; shift++) {
    const file = join(camera(1, []), new Uint8Array(shift), large);
    assert.deepEqual(rawToJpeg(file), large);
  }
});

test('the orientation reaches the engine', () => {
  const across = engine.inspect(large);
  assert.ok(across.width > across.height);
  for (let orientation = 1; orientation <= 8; orientation++) {
    const out = rawToJpeg(camera(orientation));
    assert.equal(engine.inspect(out).orientation, orientation);
    const { width, height } = engine.inspect(engine.thumbnail(out, { size: 200 }));
    assert.equal(width > height, orientation < 5);
  }
  assert.deepEqual(rawToJpeg(camera(9)), large);
});

test('keeps the orientation that the JPEG has itself', () => {
  const turned = rawToJpeg(camera(6));
  assert.deepEqual(rawToJpeg(camera(3, [small, turned])), turned);
});

test('leaves out sensor data, depth and masks stored as JPEG', () => {
  for (const kind of [CFA, LINEAR, 51177, 52527]) for (const tag of [0x111, 0x144]) {
    const file = tiff([at => [[0x106, [6]], [0x111, [at(0)]]], at => [[0x106, [kind]], [tag, [at(1), at(2)]]], () => [[0x106, [CFA]]]], [small, large, large]);
    assert.deepEqual(rawToJpeg(file), small);
  }
  // Lossless JPEG, as Canon and DNG use for the sensor.
  const lossless = large.slice();
  lossless[lossless.findIndex((n, i) => n === 255 && (lossless[i + 1] === 0xc0 || lossless[i + 1] === 0xc2)) + 1] = 0xc3;
  assert.deepEqual(rawToJpeg(camera(1, [lossless, small])), small);
});

test('knows the layouts that are not plain TIFF', () => {
  const box = (type, ...parts) => {
    const body = join(...parts), head = Buffer.alloc(4);
    head.writeUInt32BE(body.length + 8);
    return join(head, type, body);
  };
  const orientation = tiff([() => [[0x112, [6]]]], []);
  const files = {
    raf: [join('FUJIFILMCCD-RAW 0201', new Uint8Array(100), small, large), 1],
    crw: [join('II', [26, 0, 0, 0], 'HEAPCCDR', new Uint8Array(20), small, large), 1],
    cr3: [join(box('ftyp', 'crx ', new Uint8Array(8)), box('moov', box('uuid', new Uint8Array(16), box('CMT1', orientation))), box('mdat', small, large)), 6],
    cr2: [tiff([() => [[0x112, [6]]]], [small, large]), 6],
    orf: [camera(6, undefined, { magic: 'IIRO' }), 6],
    rw2: [camera(6, undefined, { magic: 'IIU\0' }), 6],
  };
  files.cr2[0].set(Buffer.from('CR'), 8);
  for (const [name, [file, expected]] of Object.entries(files)) {
    assert.equal(isRaw(file), true, name);
    const out = rawToJpeg(file);
    assert.deepEqual([engine.inspect(out).width, engine.inspect(out).orientation], [600, expected], name);
  }
});

test('reads what cameras wrote', async () => {
  for (const [name, width, height] of SAMPLES) {
    const file = await readFile(new URL('fixtures/raw/' + name, import.meta.url));
    assert.equal(isRaw(file), true, name);
    const small = engine.inspect(rawToJpeg(file));
    assert.deepEqual([small.width, small.height], [width, height], name);
    assert.ok(engine.thumbnail(rawToJpeg(file), { size: 100 }).length > 500, name);
  }
});

test('the JPEG has its own memory, also from a Buffer', () => {
  for (const orientation of [1, 6]) {
    const file = Buffer.from(camera(orientation)), before = Buffer.from(file), out = rawToJpeg(file);
    assert.equal(out.constructor, Uint8Array);
    assert.equal(out.buffer.byteLength, out.length);
    out.fill(0);
    assert.ok(file.equals(before));
  }
});

test('refuses what is not RAW, or has no JPEG', () => {
  const scan = tiff([() => [[0x106, [2]]]], [large]);
  for (const file of [scan, large, new Uint8Array(100), new Uint8Array(3)]) {
    assert.equal(isRaw(file), false);
    assert.throws(() => rawToJpeg(file), /unsupported image/);
  }
  assert.equal(isRaw('file'), false);
  assert.throws(() => rawToJpeg('file'), TypeError);
  assert.throws(() => rawToJpeg(camera(1, [])), /no JPEG in the RAW file/);
});

test('a JPEG that is cut short is passed over', () => {
  const file = camera(1);
  assert.deepEqual(rawToJpeg(file.slice(0, -100)), small);
});

test('a damaged file gives a whole JPEG or an error', () => {
  const file = camera(6, [small]);
  for (let i = 0; i < 2700; i++) {
    const damaged = file.slice();
    damaged[i] ^= 255;
    try {
      const out = rawToJpeg(damaged);
      assert.deepEqual([...out.subarray(-2)], [255, 0xd9]);
    } catch (error) {
      assert.match(error.message, /^(unsupported image|no JPEG in the RAW file)$/);
    }
  }
});

test('a file made to be slow is not', () => {
  // Every entry of the directory points back at it, and thousands of JPEG starts lead to one long scan.
  const loop = camera(1);
  loop.set([16, 0, 0, 0], 16 + 120);
  assert.deepEqual(rawToJpeg(loop), large);
  const starts = Array.from({ length: 3000 }, (_, i) => {
    const left = (3000 - i) * 20 - 4;
    return [255, 216, 255, 0xe0, left >> 8, left & 255, ...new Uint8Array(14)];
  }).flat();
  const file = join(camera(1, []), starts, [255, 0xc0, 0, 11, 8, 0, 9, 0, 9, 1, 1, 17, 0, 255, 0xda, 0, 2], new Uint8Array(20_000_000));
  const began = performance.now();
  assert.throws(() => rawToJpeg(file), /no JPEG/);
  assert.ok(performance.now() - began < 5000);
});

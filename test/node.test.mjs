import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load, release } from '../micrograph.mjs';
import { createPool, thumbnail } from '../node/index.mjs';
import { png } from './png.mjs';

const engine = await load(readFileSync('micrograph.wasm'));
const images = ['coded.jpg', 'scans-progressive.jpg', 'clear.webp', 'bands.jpg'].map(name => readFileSync('test/fixtures/' + name));

test('the pool gives the same bytes as the engine, in order, and leaves the input alone', async () => {
  const before = images.map(image => Buffer.from(image));
  const options = [{ size: 50 }, { size: 90, format: 'webp' }, { width: 20, height: 20, position: 'top-left' }, undefined];
  const jobs = Array.from({ length: 40 }, (_, i) => [images[i % 4], options[(i >> 2) % 4]]);
  const results = await Promise.all(jobs.map(job => thumbnail(...job)));
  results.forEach((bytes, i) => assert.deepEqual(bytes, engine.thumbnail(...jobs[i])));
  assert.deepEqual(images, before);
  const inShared = new Uint8Array(new SharedArrayBuffer(images[0].length + 9), 9);
  inShared.set(images[0]);
  for (let i = 0; i < 2; i++) assert.deepEqual(await thumbnail(inShared), engine.thumbnail(images[0]));
});

test('a bad image or option fails alone, with the engine\'s own error', async () => {
  const pool = createPool({ threads: 1 });
  const [text, options, damaged, uncloneable, good] = await Promise.allSettled([
    pool.thumbnail('image.jpg'), pool.thumbnail(images[0], { size: 0 }), pool.thumbnail(images[0].subarray(0, 60)),
    pool.thumbnail(images[0], { size: 100, extra() {} }), pool.thumbnail(images[0]),
  ]);
  assert.ok(text.reason instanceof TypeError);
  assert.ok(options.reason instanceof RangeError);
  assert.match(options.reason.message, /size must be/);
  assert.throws(() => engine.thumbnail(images[0].subarray(0, 60)), { message: damaged.reason.message });
  assert.equal(uncloneable.reason.name, 'DataCloneError');
  assert.deepEqual(good.value, engine.thumbnail(images[0]));
  await pool.close();
});

test('a thread reads a file itself, by path or URL, in every operation', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'micrograph-'));
  const pool = createPool({ threads: 1 });
  try {
    const pieces = join(folder, 'a png.png');
    writeFileSync(pieces, png(150, 101, 2, 8, (x, y) => [x, y, x ^ y], { cut: 100 }));
    const names = ['coded.jpg', 'scans-progressive.jpg', 'clear.webp', 'interlaced.gif'].map(name => 'test/fixtures/' + name);
    for (const path of [...names, pieces]) {
      const bytes = readFileSync(path);
      for (const format of ['jpeg', 'webp', 'png']) {
        assert.deepEqual(await pool.thumbnail({ path }, { size: 50, format }), engine.thumbnail(bytes, { size: 50, format }), path);
      }
      assert.deepEqual(await pool.thumbnail({ path: pathToFileURL(path) }), engine.thumbnail(bytes), path);
    }
    const [path] = names, bytes = readFileSync(path), requests = [{ size: 16 }, { size: 32 }];
    assert.deepEqual(await pool.variants({ path }, requests), engine.variants(bytes, requests));
    const mixed = [...requests, { format: 'blurhash' }];
    assert.deepEqual(await pool.variants({ path }, mixed), engine.variants(bytes, mixed));
    assert.deepEqual(await pool.inspect({ path }), engine.inspect(bytes));
    assert.equal(await pool.blurhash({ path }), engine.blurhash(bytes));
    const results = [];
    for await (const result of pool.thumbnails(names.map(path => ({ path })), { size: 40 })) results.push(result);
    assert.deepEqual(results, names.map(name => engine.thumbnail(readFileSync(name), { size: 40 })));
  } finally {
    await pool.close();
    rmSync(folder, { recursive: true });
  }
});

test('a file that is missing, empty, damaged or a folder fails alone', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'micrograph-'));
  const pool = createPool({ threads: 1, maxQueuedBytes: 0 }); // a path that waits takes no memory
  try {
    writeFileSync(join(folder, 'empty.jpg'), '');
    writeFileSync(join(folder, 'damaged.jpg'), images[0].subarray(0, 60));
    const paths = ['missing.jpg', '.', 'empty.jpg', 'damaged.jpg'].map(name => join(folder, name));
    const [missing, directory, empty, damaged, good] = await Promise.allSettled(
      [...paths, 'test/fixtures/coded.jpg'].map(path => pool.thumbnail({ path })));
    assert.equal(missing.reason.code, 'ENOENT');
    assert.equal(directory.status, 'rejected');
    assert.throws(() => engine.thumbnail(new Uint8Array()), { message: empty.reason.message });
    assert.throws(() => engine.thumbnail(images[0].subarray(0, 60)), { message: damaged.reason.message });
    assert.deepEqual(good.value, engine.thumbnail(images[0]));
    for (const input of ['test/fixtures/coded.jpg', {}, { path: 1 }, { path: new URL('https://example.com/a.jpg') }, { bytes: 'a' }, null, undefined]) {
      await assert.rejects(pool.thumbnail(input), TypeError);
    }
  } finally {
    await pool.close();
    rmSync(folder, { recursive: true });
  }
});

test('only bytes handed over are emptied, and not when they are refused', async () => {
  const pool = createPool({ threads: 1, maxQueuedImages: 0 });
  const own = () => new Uint8Array(images[0]), wanted = engine.thumbnail(images[0]);
  try {
    const given = own(), refused = own(), part = new Uint8Array([0, ...images[0]]).subarray(1);
    const running = pool.thumbnail({ bytes: given, transfer: true });
    await assert.rejects(pool.thumbnail({ bytes: refused, transfer: true }), /queue is full/);
    assert.deepEqual(await running, wanted);
    assert.equal(given.length, 0);
    const shared = new Uint8Array(new SharedArrayBuffer(images[0].length));
    shared.set(images[0]);
    for (const input of [{ bytes: own() }, { bytes: part, transfer: true }, { bytes: shared, transfer: true }]) {
      assert.deepEqual(await pool.thumbnail(input), wanted);
      assert.ok(images[0].equals(input.bytes));
    }
    await assert.rejects(pool.thumbnail({ bytes: refused, transfer: true }, { extra() {} }), { name: 'DataCloneError' });
    assert.ok(images[0].equals(refused));
    await assert.rejects(pool.thumbnail({ bytes: given, transfer: true })); // empty by now
  } finally {
    await pool.close();
  }
});

test('closing finishes the images passed in and refuses new ones', async () => {
  const pool = createPool({ threads: 2 });
  const results = Array.from({ length: 9 }, () => pool.thumbnail(images[0], { size: 40 }));
  await pool.close();
  assert.equal((await Promise.all(results)).length, 9);
  await assert.rejects(pool.thumbnail(images[0]), /closed/);
  await pool.close();
  await createPool().close();
  for (const threads of [0, 1.5, '2', NaN]) assert.throws(() => createPool({ threads }), RangeError);
});

test('a thread that dies fails only its own image', async () => {
  const started = [];
  const watch = worker => started.push(worker);
  process.on('worker', watch);
  const pool = createPool({ threads: 1 });
  const results = Array.from({ length: 3 }, () => pool.thumbnail(images[0]));
  while (!started.length) await new Promise(resolve => setImmediate(resolve));
  await started[0].terminate();
  const [first, ...rest] = await Promise.allSettled(results);
  assert.match(first.reason.message, /thread stopped/);
  for (const { value } of rest) assert.deepEqual(value, engine.thumbnail(images[0]));
  await started[1].terminate(); // while idle
  assert.deepEqual(await pool.thumbnail(images[0]), engine.thumbnail(images[0]));
  assert.equal(started.length, 3);
  process.off('worker', watch);
  await pool.close();
});

test('an idle pool lets the program end, whatever flags it was started with', () => {
  const program = `import { readFileSync } from 'node:fs'; import { thumbnail } from './node/index.mjs';
    process.stdout.write(String((await thumbnail(readFileSync('test/fixtures/coded.jpg'), { size: 50 })).length));`; // not console.log, which can add colours
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', program], { timeout: 20_000, encoding: 'utf8' });
  assert.equal(Number(output), engine.thumbnail(images[0], { size: 50 }).length);
});

test('queue limits reserve running slots even during startup and recover after draining', async () => {
  const image = images[0];
  for (const options of [{ maxQueuedImages: 1 }, { maxQueuedBytes: image.buffer.byteLength }]) {
    const pool = createPool({ threads: 1, ...options });
    try {
      const running = pool.thumbnail(image);
      const waiting = pool.thumbnail(image);
      await assert.rejects(pool.thumbnail(image), /queue is full/);
      await Promise.all([running, waiting]);
      await Promise.all([pool.thumbnail(image), pool.thumbnail(image)]);
    } finally {
      await pool.close();
    }
  }
});

test('a queued view retains its entire backing allocation', async () => {
  const pool = createPool({ threads: 1, maxQueuedBytes: 16 });
  const running = pool.thumbnail(images[0]);
  await assert.rejects(pool.thumbnail(new Uint8Array(17).subarray(0, 1)), /queue is full/);
  await running;
  await pool.close();
  for (const key of ['maxQueuedImages', 'maxQueuedBytes', 'maxRetainedBytes', 'maxEstimatedBytes']) {
    for (const value of [-1, 1.5, NaN]) assert.throws(() => createPool({ [key]: value }), RangeError);
  }
});

test('a memory rejection releases the slot and recycling preserves output', async () => {
  const pool = createPool({ threads: 1, maxEstimatedBytes: 300000, maxRetainedBytes: 0 });
  const options = { size: 16 };
  try {
    await assert.rejects(pool.thumbnail(readFileSync('worker/public/examples/glasses.jpg')), /estimated memory/);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await pool.thumbnail(images[0], options), engine.thumbnail(images[0], options));
    }
  } finally {
    await pool.close();
  }
});

test('variants use a single worker job and batch iteration respects the consumer', async () => {
  const pool = createPool({ threads: 2, maxQueuedImages: 0 });
  const requests = [{ size: 16 }, { size: 32 }, { size: 48, format: 'webp' }];
  try {
    const input = readFileSync('worker/public/examples/glasses.jpg');
    assert.deepEqual(await pool.variants(input, requests), engine.variants(input, requests));
    await assert.rejects(pool.variants(input, [{ size: -1 }]), RangeError);
    let pulled = 0;
    async function* inputs() {
      for (const image of images.slice(0, 3)) {
        pulled++;
        yield image;
      }
    }
    const outputs = [];
    for await (const result of pool.thumbnails(inputs(), { size: 60 })) {
      if (!outputs.length) assert.equal(pulled, 2);
      outputs.push(result);
    }
    assert.deepEqual(outputs, images.slice(0, 3).map(image => engine.thumbnail(image, { size: 60 })));
  } finally {
    await pool.close();
  }
});

test('release empties finished images, but not bytes that share a buffer', () => {
  const [small, other] = engine.variants(images[0], [{ size: 16 }, { size: 32 }]);
  const part = new Uint8Array(other.buffer, 0, 8);
  release(small, part);
  assert.equal(small.length, 0);
  assert.equal(part.length, 8);
  assert.ok(other.length > 8);
  release(small); // twice does no harm
  const shared = new Uint8Array(new SharedArrayBuffer(4));
  release(shared);
  assert.equal(shared.length, 4);
});

test('a decode leaves the bytes of the image alone', async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('micrograph.wasm'), {});
  const e = instance.exports;
  e.__wasm_call_ctors?.();
  const inputs = ['coded.jpg', 'scans-progressive.jpg', 'clear.webp', 'interlaced.gif'].map(name => [name, readFileSync('test/fixtures/' + name)]);
  inputs.push(['a PNG in many chunks', png(150, 101, 2, 8, (x, y) => [x, y, x ^ y], { cut: 100 })]);
  for (const [name, input] of inputs) {
    const room = 1 << 20;
    const p = e.blood_alloc(input.length, 16), t = e.blood_alloc(100, 16), o = e.blood_alloc(room, 16);
    new Uint8Array(e.memory.buffer, p, input.length).set(input);
    new Float64Array(e.memory.buffer, t, 12).set([64, 64, 0, 0.5, 0.5, 80, 100, 0, 0, 0, 1, 1]);
    assert.equal(e.thumb_make(p, input.length, t, 12, t + 96, 1, o, room), 0, name);
    assert.ok(input.equals(new Uint8Array(e.memory.buffer, p, input.length)), name);
  }
});

// V8 needs memory in proportion to the largest function, so one of 210 KB cost 50 MiB for every new process.
test('no Wasm function is too large to compile cheaply', () => {
  const wasm = readFileSync('micrograph.wasm');
  let at = 8, largest = 0;
  const number = () => {
    let value = 0, shift = 0, byte;
    do {
      byte = wasm[at++];
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte & 128);
    return value;
  };
  while (at < wasm.length) {
    const code = wasm[at++] === 10, length = number(), end = at + length;
    if (code) {
      for (let left = number(); left > 0; left--) {
        const size = number();
        largest = Math.max(largest, size);
        at += size;
      }
    }
    at = end;
  }
  assert.ok(largest > 0 && largest < 80_000, String(largest));
});

test('a pool closes automatically with await using', async () => {
  let leaked;
  {
    await using pool = createPool({ threads: 1 });
    leaked = pool;
    assert.deepEqual(await pool.thumbnail(images[0], { size: 40 }), engine.thumbnail(images[0], { size: 40 }));
  }
  await assert.rejects(leaked.thumbnail(images[0], { size: 40 }), /closed/);
});

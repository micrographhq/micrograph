import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from '@micrograph/core';
import { createMicrograph } from '@micrograph/core/responsive';
import { signedUrls } from '@micrograph/core/sign';
import { png } from '../../../test/png.mjs';
import { openEngine } from '../engine.mjs';
import { createImageServer } from '../index.mjs';

const repo = new URL('../../../', import.meta.url);
const file = path => fileURLToPath(new URL(path, repo));
const glasses = file('worker/public/examples/glasses.jpg');
const clear = file('test/fixtures/clear.webp');
const engine = await load(await readFile(file('micrograph.wasm')));
const signingKey = '0123456789abcdef0123456789abcdef';
const realTimeout = setTimeout; // still works while a test stands in for it
const pause = ms => new Promise(resolve => { realTimeout(resolve, ms); });
const day = 'public, max-age=86400';

async function temporary(t) {
  const path = await mkdtemp(join(tmpdir(), 'server-node-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

async function listen(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

/** A server with a folder of images. `get` keeps an address as it is written, where fetch would tidy it. */
async function serve(t, options = {}) {
  const errors = [];
  let { root } = options;
  if (!root && !options.s3) {
    root = await temporary(t);
    await mkdir(join(root, 'odd'));
    await copyFile(glasses, join(root, 'beach.jpg'));
    await copyFile(glasses, join(root, 'odd/tea & 咖啡.jpg'));
    await copyFile(clear, join(root, 'clear.webp'));
  }
  const images = await createImageServer({ root, public: options.signingKey ? undefined : true, threads: 1, onError: error => errors.push(error), ...options });
  t.after(() => images.close());
  const origin = await listen(t, images.handler);
  const get = (path, { headers, method } = {}) => new Promise((resolve, reject) => {
    httpRequest(origin, { path, headers, method }, async response => {
      const body = Buffer.concat(await response.toArray());
      resolve({ status: response.statusCode, headers: response.headers, body });
    }).on('error', reject).end();
  });
  return { root, errors, images, origin, get };
}

test('gives the same bytes as the engine, in the format asked for', async t => {
  const { get } = await serve(t);
  const input = await readFile(glasses);
  const jpeg = await get('/img/beach.jpg?width=320&height=180&position=smart');
  assert.equal(jpeg.status, 200);
  assert.equal(jpeg.headers['content-type'], 'image/jpeg');
  assert.equal(jpeg.headers['cache-control'], day);
  assert.deepEqual(jpeg.body, Buffer.from(engine.thumbnail(input, { width: 320, height: 180, position: 'smart' })));
  const webp = await get('/img/beach.jpg?size=100&dpr=2&format=webp&v=3');
  assert.deepEqual(webp.body, Buffer.from(engine.thumbnail(input, { size: 200, format: 'webp' })));
  assert.match(webp.headers['cache-control'], /immutable/);
  const part = await get('/img/beach.jpg?crop=0.2,0.1,0.4,0.4&width=1200&height=1200&enlarge=1');
  assert.deepEqual(part.body, Buffer.from(engine.thumbnail(input, { crop: { left: 0.2, top: 0.1, width: 0.4, height: 0.4 }, width: 1200, height: 1200, enlarge: true })));
  const head = await get('/img/beach.jpg?size=200&format=webp', { method: 'HEAD' });
  assert.deepEqual([head.status, Number(head.headers['content-length']), head.body.length], [200, webp.body.length, 0]);
});

// Both in turn, since most systems that run this only have one of them.
const kinds = { native: openEngine(2), wasm: openEngine(2, 'wasm') };

test('the native engine gives the same bytes as WebAssembly', { skip: kinds.native.kind !== 'native' && 'no native build for this system' }, async t => {
  const fixtures = (await readdir(file('test/fixtures'))).filter(name => /\.(jpg|webp|gif|png)$/.test(name)).map(name => file('test/fixtures/' + name));
  const requests = [];
  for (const path of [...fixtures, glasses, file('worker/public/examples/railway.jpg')]) {
    for (const options of [
      { size: 200, quality: 80, format: 'auto' }, { width: 300, height: 100, fit: 'cover', position: 'smart', quality: 60, format: 'webp' },
      { width: 90, height: 160, dpr: 1.5, fit: 'cover', position: [1, 0.2], quality: 95, format: 'png' }, { width: 1999, height: 2000, fit: 'inside', quality: 80, format: 'jpeg' },
      { width: 400, height: 400, fit: 'cover', crop: { left: 0.2, top: 0.1, width: 0.4, height: 0.4 }, quality: 80, format: 'auto' },
    ]) requests.push([path, options]);
  }
  // A square part of a wide image has far more pixels than all of it in the same box.
  const wide = join(await temporary(t), 'wide.png');
  await writeFile(wide, png(3000, 60, 2, 8, (x, y) => [x * y * 7 % 256, x * x * y % 251, (x + y * y) * 31 % 256]));
  requests.push([wide, { size: 1200, crop: { left: 0.4, top: 0, width: 0.02, height: 1 }, enlarge: true, quality: 80, format: 'png' }]);
  const answer = (engine, input, options) => engine.resize(input, options).then(({ format, image }) => [format, Buffer.from(image)], error => error.message);
  await Promise.all(requests.map(async ([path, options]) => {
    const wanted = await answer(kinds.wasm, { path }, options);
    assert.deepEqual(await answer(kinds.native, { path }, options), wanted, path);
    assert.deepEqual(await answer(kinds.native, { bytes: new Uint8Array(await readFile(path)) }, options), wanted, path);
  }));
  // Damaged files are refused for the same reason, and leave the server running.
  const input = await readFile(glasses);
  for (const bytes of [input.subarray(0, 100), Buffer.alloc(50), Buffer.alloc(0), Buffer.from('GIF89a')]) {
    const results = [];
    for (const engine of Object.values(kinds)) results.push(await answer(engine, { bytes: new Uint8Array(bytes) }, requests[0][1]));
    assert.equal(typeof results[0], 'string');
    assert.equal(results[0], results[1]);
  }
  await assert.rejects(kinds.native.resize({ path: file('nope') }, requests[0][1]), { code: 'ENOENT' });
});
test.after(() => kinds.wasm.close());

test('format=auto follows the browser and the image', async t => {
  const { get } = await serve(t, { cache: await temporary(t) });
  for (let i = 0; i < 2; i++) { // made, then kept
    for (const [name, accept, type] of [
      ['clear.webp', 'image/webp,*/*', 'image/webp'], ['clear.webp', 'image/webp;q=0,*/*', 'image/png'], ['beach.jpg', '*/*', 'image/jpeg'],
    ]) {
      const { headers } = await get(`/img/${name}?width=64&format=auto`, { headers: { accept } });
      assert.deepEqual([headers['content-type'], headers.vary], [type, 'Accept']);
    }
  }
});

test('says what is wrong with an address, and never reads outside the folder', async t => {
  const { get, root } = await serve(t);
  const outside = await temporary(t);
  await copyFile(glasses, join(outside, 'secret.jpg'));
  await symlink(join(outside, 'secret.jpg'), join(root, 'link.jpg'));
  await symlink('beach.jpg', join(root, 'alias.jpg'));
  await writeFile(join(root, 'text.jpg'), 'not an image');
  await writeFile(join(root, 'empty.jpg'), '');
  await writeFile(join(root, 'large.jpg'), Buffer.alloc(25 * 2 ** 20 + 1));
  const name = outside.split(/[\\/]/).at(-1);
  for (const [path, status] of Object.entries({
    '/img/alias.jpg?size=64': 200,
    '/img/link.jpg': 404, [`/img/../${name}/secret.jpg`]: 404, [`/img/%2e%2e/${name}/secret.jpg`]: 404, [`/img/..%5C${name}%5Csecret.jpg`]: 404,
    '/img//beach.jpg': 404, '/img/odd': 404, '/img/': 404, '/img/beach.jpg/x': 404, '/img/no%00.jpg': 404, '/img/nope.jpg': 404, '/other': 404,
    '/img/%zz': 400, '/img/beach.jpg?size=x': 400, '/img/beach.jpg?format=avif': 400, '/img/beach.jpg?fit=cover': 400,
    '/img/text.jpg': 422, '/img/empty.jpg': 422, '/img/large.jpg': 413,
  })) {
    const answer = await get(path);
    assert.equal(answer.status, status, path);
    if (status !== 200) assert.equal(answer.headers['cache-control'], 'no-store', path);
  }
  assert.equal((await get('/img/beach.jpg', { method: 'POST' })).status, 405);
});

test('with a key, only signed addresses work', async t => {
  const { get } = await serve(t, { signingKey });
  const { src } = createMicrograph({ provider: signedUrls({ signingKey }), formats: ['webp'] }).getImageProps({
    src: 'odd/tea & 咖啡.jpg', width: 320, height: 180, position: 'top-left', version: 'one two',
  }).img;
  assert.equal((await get(src)).status, 200);
  const part = signedUrls({ signingKey })({ src: 'beach.jpg', crop: { left: 0.2, top: 0.1, width: 0.4, height: 0.4 }, width: 400, height: 400, enlarge: true, format: 'webp' });
  assert.match(part, /&enlarge=true&format=webp&crop=0\.2%2C0\.1%2C0\.4%2C0\.4&s=/);
  assert.equal((await get(part)).status, 200);
  const shared = '/img/odd/tea%20%26%20%E5%92%96%E5%95%A1.jpg?width=320&height=180&position=top-left&format=webp&v=one+two&s=a5gM3t2z9F61f38BJcrW5NDGTRkJQgHdFR3E7bsGPU4';
  assert.equal((await get(shared)).status, 200);
  for (const bad of [shared.split('&s=')[0], shared + 'x', shared + '&v=x', shared.replace('320', '321'), shared.replace('tea', 'cup'), shared.replaceAll('+', '%20')]) {
    assert.equal((await get(bad)).status, 403, bad);
  }
});

test('refuses settings that would be unsafe or do nothing', async t => {
  const root = await temporary(t);
  for (const options of [
    {}, { public: true }, { root }, { root, signingKey, public: true }, { root, signingKey: 'short' }, { root, s3: { bucket: 'x' }, signingKey },
    { root, signingKey, maxAge: -1 }, { root, signingKey, widths: [5] }, { root, signingKey, cache: join(root, 'cache') }, { root: join(root, 'nope'), signingKey }, { root, signingKey, engine: 'fast' },
  ]) await assert.rejects(createImageServer(options), JSON.stringify(options));
});

test('a cache in the wrong place is refused before it touches anything', async t => {
  const root = await temporary(t);
  // Originals named by their hash, one like a file that is still being written, and one with exactly a result's name.
  const names = ['a'.repeat(64), 'a'.repeat(64) + '.11111111-1111-1111-1111-111111111111', 'b'.repeat(64) + '.micrograph'];
  for (const name of names) await copyFile(glasses, join(root, name));
  const link = join(await temporary(t), 'link');
  await symlink(root, link);
  for (const cache of [root, root + '/', link, join(root, 'new/folder'), join(link, 'new')]) {
    await assert.rejects(createImageServer({ root, public: true, cache, maxCacheBytes: 1 }), /outside root/, cache);
    assert.deepEqual((await readdir(root)).sort(), [...names].sort());
  }
  // Outside root, only files with its own names are its to delete.
  const images = await createImageServer({ root: await temporary(t), public: true, cache: root, maxCacheBytes: 1 });
  await images.close();
  assert.deepEqual((await readdir(root)).sort(), names.slice(0, 2).sort());
});

test('a max age of 0 means that nothing is kept, with or without a version', async t => {
  const { get } = await serve(t, { maxAge: 0 });
  for (const path of ['/img/beach.jpg?size=64', '/img/beach.jpg?size=64&v=2']) assert.equal((await get(path)).headers['cache-control'], 'no-store');
});

test('says why the native engine is not used, and can insist on it', async t => {
  const { images } = await serve(t);
  assert.equal(images.engine === 'wasm', images.nativeError instanceof Error);
  const wasm = await serve(t, { engine: 'wasm' });
  assert.deepEqual([wasm.images.engine, wasm.images.nativeError], ['wasm', undefined]);
  const arch = Object.getOwnPropertyDescriptor(process, 'arch');
  t.after(() => Object.defineProperty(process, 'arch', arch));
  Object.defineProperty(process, 'arch', { ...arch, value: 'abacus' });
  const other = await serve(t);
  assert.equal(other.images.engine, 'wasm');
  assert.match(other.images.nativeError.message, /no build for \w+-abacus/);
  await assert.rejects(serve(t, { engine: 'native' }), /can't run here: there is no build/);
});

test('many visitors for one kept result get it from disk, and leaving early harms nothing', async t => {
  const { get, origin, errors, root } = await serve(t, { cache: await temporary(t) });
  const path = '/img/beach.jpg?size=2000&quality=100';
  const { body } = await get(path);
  assert.ok(body.length > 200_000);
  const early = Array.from({ length: 20 }, () => new Promise(resolve => {
    const request = httpRequest(origin + path, response => response.once('data', () => { request.destroy(); resolve(); })).on('error', () => {});
    request.end();
  }));
  const answers = await Promise.all(Array.from({ length: 200 }, () => get(path)));
  await Promise.all(early);
  assert.ok(answers.every(answer => answer.status === 200 && answer.body.equals(body)));
  const head = await get(path, { method: 'HEAD' });
  assert.deepEqual([Number(head.headers['content-length']), head.body.length], [body.length, 0]);
  if (process.platform === 'linux') { // every file is closed again
    await pause(50);
    const open = await Promise.all((await readdir('/proc/self/fd')).map(fd => readlink('/proc/self/fd/' + fd).catch(() => '')));
    assert.deepEqual(open.filter(name => name.endsWith('.micrograph') || name.startsWith(root)), []);
  }
  assert.deepEqual(errors, []);
});

test('keeps results until the image changes, and across a restart', async t => {
  const cache = await temporary(t);
  await writeFile(join(cache, 'mine.txt'), 'left alone');
  const { get, root, images } = await serve(t, { cache });
  const entries = async () => (await readdir(cache)).filter(name => name !== 'mine.txt');
  const path = '/img/beach.jpg?width=200';
  const first = await get(path);
  const [entry] = await entries();
  const kept = await readFile(join(cache, entry));
  assert.ok(kept.subarray(-first.body.length).equals(first.body));

  // Marked, to see that the kept file is what comes back.
  kept[kept.length - 1] ^= 1;
  await writeFile(join(cache, entry), kept);
  const isKept = async get => (await get(path + '&unknown=1&quality=80')).body.at(-1) !== first.body.at(-1);
  assert.ok(await isKept(get));
  await images.close();
  const again = await serve(t, { cache, root });
  assert.ok(await isKept(again.get));

  await writeFile(join(cache, entry), kept.subarray(0, -9)); // damaged
  assert.deepEqual((await again.get(path)).body, first.body);
  await copyFile(clear, join(root, 'beach.jpg'));
  assert.notDeepEqual((await again.get(path)).body, first.body);
  assert.equal((await entries()).length, 1);
  await rm(join(root, 'beach.jpg'));
  assert.equal((await again.get(path)).status, 404);
  assert.deepEqual(again.errors, []);
});

test('the cache stays under its limit, and keeps what was used last', async t => {
  const cache = await temporary(t);
  const { get } = await serve(t, { cache, maxCacheBytes: 30_000 });
  const names = () => readdir(cache);
  await get('/img/beach.jpg?width=100');
  const [first] = await names();
  let total;
  for (let width = 200; width < 400; width += 20) {
    await get('/img/beach.jpg?width=' + width);
    await get('/img/beach.jpg?width=100');
    total = 0;
    for (const name of await names()) total += (await readFile(join(cache, name))).length;
    assert.ok(total <= 30_000, String(total));
  }
  assert.ok((await names()).length > 1);
  assert.ok((await names()).includes(first));
});

/** Stands in for a bucket. `requests` lists what was asked of it. */
async function store(t, files) {
  const requests = [];
  const state = { files, requests, wait: undefined, ignoreTags: false };
  state.endpoint = await listen(t, async (request, response) => {
    const name = decodeURIComponent(request.url.split('?')[0]);
    requests.push({ name, tag: request.headers['if-none-match'], authorization: request.headers.authorization });
    await state.wait;
    const refuse = (status, code) => response.writeHead(status, { 'content-type': 'application/xml' }).end(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`);
    if (name.startsWith('/private/')) return refuse(403, 'AccessDenied');
    if (!name.startsWith('/images/')) return refuse(404, 'NoSuchBucket');
    const file = state.files[name.slice(8)];
    if (!file) return refuse(404, 'NoSuchKey');
    const etag = `"${file.length}"`;
    if (request.headers['if-none-match'] === etag && !state.ignoreTags) return response.writeHead(304, { etag }).end();
    response.writeHead(200, { etag, 'content-length': file.length });
    if (state.cut) return response.write(file.subarray(0, 1000), () => response.destroy());
    response.end(file);
  });
  state.s3 = { bucket: 'images', region: 'auto', endpoint: state.endpoint, pathStyle: true, credentials: { accessKeyId: 'id', secretAccessKey: 'secret' } };
  return state;
}

test('reads a bucket, and only checks on a kept result', async t => {
  const input = await readFile(glasses);
  const files = { 'originals/a b/咖啡.jpg': input };
  const state = await store(t, files);
  const { get, errors } = await serve(t, { s3: { ...state.s3, prefix: 'originals' }, cache: await temporary(t) });
  const path = '/img/a%20b/%E5%92%96%E5%95%A1.jpg?width=200';
  const first = await get(path);
  assert.deepEqual(first.body, Buffer.from(engine.thumbnail(input, { width: 200 })));
  assert.match(state.requests[0].authorization, /^AWS4-HMAC-SHA256 Credential=id\//);
  for (state.ignoreTags of [false, true]) assert.deepEqual((await get(path)).body, first.body);
  assert.deepEqual(state.requests.map(({ tag }) => tag), [undefined, `"${input.length}"`, `"${input.length}"`]);

  files['originals/a b/咖啡.jpg'] = await readFile(clear);
  assert.notDeepEqual((await get(path)).body, first.body);
  delete files['originals/a b/咖啡.jpg'];
  assert.equal((await get(path)).status, 404);
  assert.deepEqual(errors, []);
});

test('a bucket that refuses or breaks off gives 502, and tells only the server why', async t => {
  const state = await store(t, { 'a.jpg': await readFile(glasses), 'large.jpg': Buffer.alloc(25 * 2 ** 20 + 1) });
  for (const bucket of ['private', 'missing']) {
    const { get, errors } = await serve(t, { s3: { ...state.s3, bucket } });
    const { status, body } = await get('/img/a.jpg');
    assert.equal(status, 502);
    assert.doesNotMatch(String(body), /Denied|NoSuch|127\.0/);
    assert.match(errors[0].name, /AccessDenied|NoSuchBucket/);
  }
  const { get, errors } = await serve(t, { s3: state.s3 });
  assert.equal((await get('/img/large.jpg')).status, 413);
  state.cut = true;
  assert.equal((await get('/img/a.jpg')).status, 502);
  assert.equal(errors.length, 1);
  state.cut = false;
  assert.equal((await get('/img/a.jpg?size=64')).status, 200);
});

test('requests for the same result share one resize, and work nobody waits for is dropped', async t => {
  const state = await store(t, { 'a.jpg': await readFile(glasses) });
  const { get, origin, errors } = await serve(t, { s3: state.s3 });
  let go;
  state.wait = new Promise(resolve => { go = resolve; });
  const same = Array.from({ length: 5 }, () => get('/img/a.jpg?size=64'));
  const other = get('/img/a.jpg?size=65'); // now both turns are taken
  while (state.requests.length < 2) await pause(5);
  const gone = httpRequest(origin + '/img/a.jpg?size=66').on('error', () => {}).end();
  const last = get('/img/a.jpg?size=67');
  await pause(50);
  gone.destroy();
  await pause(50);
  assert.equal(state.requests.length, 2);
  go();
  const answers = await Promise.all([...same, other, last]);
  assert.ok(answers.every(({ status }) => status === 200));
  assert.equal(state.requests.length, 3);
  assert.deepEqual(errors, []);
});

test('a busy server answers 503 after ten seconds, and recovers', async t => {
  const state = await store(t, { 'a.jpg': await readFile(glasses) });
  const { get } = await serve(t, { s3: state.s3 });
  let go;
  state.wait = new Promise(resolve => { go = resolve; });
  const slow = [64, 65].map(size => get('/img/a.jpg?size=' + size));
  while (state.requests.length < 2) await pause(5);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = get('/img/a.jpg?size=66');
  await pause(50); // until it is in line
  t.mock.timers.tick(10_000);
  t.mock.timers.reset();
  const busy = await waiting;
  assert.deepEqual([busy.status, busy.headers['retry-after']], [503, '1']);
  go();
  await Promise.all(slow);
  assert.equal((await get('/img/a.jpg?size=66')).status, 200);
});

test('fits in an app that has other pages', async t => {
  const { images } = await serve(t, { path: '/pictures/', widths: [64] });
  const origin = await listen(t, (request, response) => {
    // As Express does for app.use('/pictures', images.handler).
    request.originalUrl = request.url;
    request.url = '/';
    images.handler(request, response, () => response.end('page'));
  });
  assert.equal(await (await fetch(origin + '/about')).text(), 'page');
  const small = await fetch(origin + '/pictures/beach.jpg?width=10');
  assert.equal(engine.inspect(new Uint8Array(await small.arrayBuffer())).width, 64);
});

test('the command serves a folder and stops when asked', { skip: process.platform === 'win32' && 'no signals' }, async t => {
  const root = await temporary(t);
  await copyFile(glasses, join(root, 'beach.jpg'));
  const run = (args, env) => {
    const child = spawn(process.execPath, [file('packages/server-node/cli.mjs'), ...args], { env: { ...process.env, SIGNING_KEY: '', ...env } });
    t.after(() => child.kill('SIGKILL'));
    return child;
  };
  const child = run(['--root', root, '--port', '0'], { SIGNING_KEY: signingKey });
  const [line] = await once(child.stdout.setEncoding('utf8'), 'data');
  const endpoint = line.match(/http:\S+/)[0];
  const signed = signedUrls({ endpoint, signingKey })({ src: 'beach.jpg', width: 64 });
  assert.equal((await fetch(signed)).status, 200);
  assert.equal((await fetch(endpoint + '/beach.jpg')).status, 403);
  child.kill('SIGTERM');
  assert.deepEqual(await once(child, 'exit'), [0, null]);

  for (const args of [[], ['--root', root], ['--root', root, '--public', '--port', 'x'], ['--root', root, '--public', '--s3-region', 'auto'], ['--root', root, '--public', '--nope']]) {
    assert.equal((await once(run(args), 'exit'))[0], 1, args.join(' '));
  }
});

test('private URLs require signed, bounded lifetimes even for HEAD and disk hits', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { get } = await serve(t, { signingKey, private: true, maxUrlLifetime: '48h', cache: await temporary(t) });
  const sign = expiresIn => signedUrls({ signingKey, expiresIn })({ src: 'beach.jpg', width: 64, version: 'v1' });
  const url = sign('24h');
  assert.equal((await get(sign())).status, 403);
  assert.equal((await get(sign('49h'))).status, 403);
  const response = await get(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  now += 86400000;
  assert.equal((await get(url, { method: 'HEAD' })).status, 403);
  assert.equal((await get(sign('48h'))).status, 200);
});

test('an image server closes automatically with await using', async t => {
  const root = await temporary(t);
  await copyFile(glasses, join(root, 'beach.jpg'));
  let images;
  {
    await using server = await createImageServer({ root, public: true, cache: await temporary(t) });
    images = server;
    assert.equal(typeof server[Symbol.asyncDispose], 'function');
  }
  await images.close(); // idempotent after disposal
});

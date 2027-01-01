import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createMicrograph } from '@micrograph/core/responsive';
import { load } from '@micrograph/core';
import { readBody } from '../body.mjs';
import { createImages } from '../images.mjs';
import { readOptions } from '@micrograph/core/internal/address';
import { createResizer } from '../resizer.mjs';
import { s3Storage } from '../storage.mjs';
import { signedUrls } from '@micrograph/core/sign';

const root = new URL('../../../', import.meta.url);
const wasm = await readFile(new URL('micrograph.wasm', root));
const engine = await load(wasm);
const files = {
  'cover.jpg': await readFile(new URL('worker/public/examples/glasses.jpg', root)),
  "it's/a+b & c.jpg": await readFile(new URL('test/fixtures/grey.jpg', root)),
  'clear.webp': await readFile(new URL('test/fixtures/clear.webp', root)),
};

/** A Worker with its own bucket and cache. `resizes` lists what it had to make. */
function deploy(options, bindings) {
  const cached = new Map(), resizes = [];
  globalThis.caches = { default: {
    match: async key => cached.get(key)?.clone(),
    put: async (key, response) => { cached.set(key, response); },
  } };
  const resize = createResizer(load, wasm);
  const worker = createImages(async (input, options, operation) => {
    if (!operation) resizes.push(options);
    return resize(input, options, operation);
  }, options, options?.s3 === undefined ? undefined : s3Storage(options.s3));
  const env = { IMAGES: { get: async name => files[name] && { size: files[name].length, body: new Blob([files[name]]).stream() } }, ...bindings };
  const get = (address, headers) => worker.fetch(new Request(new URL(address, 'https://images.example.com'), { headers }), env, { waitUntil() {} });
  return { get, resizes, cached, worker, env };
}
const chrome = { accept: 'image/avif,image/webp,image/apng,*/*;q=0.8' };
const info = async response => engine.inspect(new Uint8Array(await response.arrayBuffer()));

test('format=auto follows the browser and the image', async () => {
  const { get, resizes } = deploy();
  const modern = await get('/img/clear.webp?width=80&format=auto', chrome);
  assert.equal(modern.headers.get('content-type'), 'image/webp');
  assert.equal(modern.headers.get('vary'), 'Accept');
  assert.equal((await info(modern)).format, 'webp');
  // Shared with addresses that name the format, which do not vary.
  const named = await get('/img/clear.webp?width=80&format=webp');
  assert.equal(named.headers.get('vary'), null);
  assert.equal(resizes.length, 1);

  const clear = await get('/img/clear.webp?width=80&format=auto', { accept: 'image/png,*/*' });
  assert.equal(clear.headers.get('content-type'), 'image/png');
  assert.equal((await info(clear)).hasAlpha, true);
  const solid = await get('/img/cover.jpg?width=80&format=auto');
  assert.equal(solid.headers.get('content-type'), 'image/jpeg');
  assert.equal(solid.headers.get('vary'), 'Accept');
  assert.equal(resizes.length, 3);
  assert.equal((await get('/img/cover.jpg?width=80&format=auto')).headers.get('content-type'), 'image/jpeg');
  assert.equal(resizes.length, 3);
  assert.equal((await get('/img/cover.jpg?width=80')).headers.get('vary'), null); // JPEG is still the default
});

test('format=auto gives no WebP to a client that refuses it', async () => {
  const { get } = deploy();
  for (const [accept, type] of [
    ['image/webp', 'webp'], ['IMAGE/WebP ; q=0.1, */*', 'webp'], ['image/jpeg,image/webp;q=1.0', 'webp'], ['image/webp;q=0.001', 'webp'],
    ['image/jpeg, image/webp;q=0', 'jpeg'], ['image/webp; Q=0.000, */*', 'jpeg'], ['image/webpx', 'jpeg'], ['image/*', 'jpeg'], ['', 'jpeg'],
  ]) {
    const response = await get('/img/cover.jpg?width=80&format=auto', { accept });
    assert.equal(response.headers.get('content-type'), 'image/' + type, accept);
    assert.equal(response.headers.get('vary'), 'Accept');
  }
});

test('malformed numbers are refused, not replaced by defaults', async () => {
  const { get, resizes } = deploy();
  for (const query of ['size=oops', 'quality=oops', 'width=80&dpr=oops', 'width=oops']) {
    assert.equal((await get('/img/cover.jpg?' + query)).status, 400, query);
  }
  assert.equal(resizes.length, 0);
});

test('crop cuts out a part first, and enlarge lets it grow', async () => {
  const { get, resizes, cached } = deploy();
  const crop = { left: 0.2, top: 0.1, width: 0.4, height: 0.4 };
  const image = 'crop=0.2,0.1,0.4,0.4&width=1200&height=1200';
  const large = await get(`/img/cover.jpg?${image}&enlarge=1`);
  assert.equal(large.status, 200);
  assert.deepEqual(new Uint8Array(await large.arrayBuffer()), engine.thumbnail(files['cover.jpg'], { crop, width: 1200, height: 1200, enlarge: true }));
  // Each is a result of its own, and 0 is the same as leaving `enlarge` out.
  for (const [query, count] of [[image, 2], [image + '&enlarge=0', 2], [image + '&enlarge=true', 2], ['width=1200&height=1200&enlarge=1', 3], ['width=1200&height=1200', 4]]) {
    const { status } = await get('/img/cover.jpg?' + query);
    assert.deepEqual([status, resizes.length], [200, count], query);
  }
  // Results kept from before these options existed still count.
  assert.ok([...cached.keys()].some(key => key.endsWith('?width=1200&height=1200&fit=cover&quality=80&format=jpeg&position=0.5%2C0.5')));
  const read = query => readOptions(new URLSearchParams(query), { widths: [400] });
  assert.deepEqual(read(image + '&enlarge=1'), { fit: 'cover', width: 400, height: 400, dpr: 1, quality: 80, format: 'jpeg', crop, enlarge: true });
  assert.deepEqual(read('width=300&crop=0,0,1,1').crop, { left: 0, top: 0, width: 1, height: 1 });
  assert.equal((await get('/img/cover.jpg?crop=0,0,1e-9,1e-9&size=16&enlarge=1')).status, 200);
  for (const query of ['crop=0,0,1', 'crop=0,0,1,1,1', 'crop=0,0,,1', 'crop=0,0,x,1', 'crop=0.7,0,0.4,1', 'crop=-0.1,0,0.5,1', 'crop=0,0,0,1', 'crop=0,0,Infinity,1',
    'crop=0,0,1,1&width=80&height=80&position=smart', 'enlarge=2', 'enlarge=yes', 'enlarge=toString']) {
    assert.equal((await get('/img/cover.jpg?' + query)).status, 400, query);
  }
});

test('allowed widths round up, and keep the shape of a crop', () => {
  const read = (query, widths = [100, 400, 1600]) => {
    const { size, width, height, dpr } = readOptions(new URLSearchParams(query), { widths });
    assert.equal(dpr, 1);
    return size ?? [width, height];
  };
  assert.equal(read(''), 1600);
  assert.equal(read('size=100'), 100);
  assert.equal(read('size=101'), 400);
  assert.equal(read('size=2000'), 1600);
  assert.deepEqual(read('width=60&dpr=2'), [400, 2000]);
  assert.deepEqual(read('width=2000'), [1600, 2000]);
  assert.deepEqual(read('height=90'), [2000, 100]);
  assert.deepEqual(read('width=80&height=60'), [100, 75]);
  assert.deepEqual(read('width=300&height=1200'), [400, 1600]);
  assert.deepEqual(read('width=500&height=1000'), [400, 800]); // 1600 would be 3200 high
  assert.deepEqual(read('width=20&height=1000'), [40, 2000]); // none fits
});

test('the sizes that a page offers are the ones made', () => {
  const lists = [[400, 800, 1200, 1600], [100, 400, 1600], [16, 667, 2000]];
  const edges = [undefined, 20, 33, 80, 300, 401, 667, 900, 1500, 2400];
  for (const widths of lists) {
    const { getImageProps } = createMicrograph({ widths, formats: ['webp'] });
    for (const width of edges) for (const height of edges) for (const sizes of [undefined, '50vw']) {
      for (const entry of getImageProps({ src: 'a.jpg', width, height, sizes }).img.srcset.split(', ')) {
        const [address, at] = entry.split(' ');
        const query = new URL(address, 'https://x').searchParams;
        const made = readOptions(query, { widths });
        for (const side of ['width', 'height']) if (query.has(side)) assert.equal(made[side], Math.max(16, query.get(side)), address);
        if (at.endsWith('w')) assert.equal(made.width + 'w', at);
      }
    }
  }
});

test('allowed widths limit what is made', async () => {
  const { get, resizes } = deploy({ widths: [400, 100] });
  for (let width = 16; width <= 2000; width += 97) assert.equal((await get(`/img/cover.jpg?width=${width}`)).status, 200);
  assert.deepEqual(resizes.map(({ width }) => width), [100, 400]);
  assert.throws(() => deploy({ widths: [4000] }), /widths must be/);
  assert.throws(() => deploy({ widths: [] }), /widths must be/);
});

test('a new version is made again and kept for a year', async () => {
  const { get, resizes } = deploy();
  const cache = async query => (await get('/img/cover.jpg?width=80' + query)).headers.get('cache-control');
  assert.equal(await cache(''), 'public, max-age=86400');
  assert.equal(await cache('&v=1'), 'public, max-age=31536000, immutable');
  await cache('&v=1');
  assert.equal(resizes.length, 2);
  await cache('&v=2');
  assert.equal(resizes.length, 3);
  assert.equal((await get('/img/cover.jpg?width=80&v=' + 'x'.repeat(101))).status, 400);
});

test('with a signing key, only signed addresses work', async () => {
  const { get, resizes } = deploy({ signingKeyBinding: 'SIGNING_KEY' }, { SIGNING_KEY: 'a key' });
  const { getImageProps } = createMicrograph({ provider: signedUrls({ endpoint: 'https://images.example.com/img', signingKey: 'a key' }) });
  for (const src of Object.keys(files)) {
    const { sources, img } = getImageProps({ src, width: 80, height: 60, position: [0.2, 0.5], version: '2026-12-26T20:00:00+10:00' });
    for (const [address] of [...sources, img].flatMap(({ srcset }) => srcset.split(', ').map(entry => entry.split(' ')))) {
      assert.equal((await get(address)).status, 200, address);
      const made = resizes.length;
      for (const forged of [
        address.replace('width=', 'width=1'), address.replace(/&s=.*/, ''), address + '&width=90', address.slice(0, -1),
        address.replace(/s=.*/, 's=' + 'A'.repeat(43)), address.replace('/img/', '/img/x'),
      ]) assert.equal((await get(forged)).status, 403, forged);
      assert.equal(resizes.length, made);
    }
  }
  assert.equal(getImageProps({ src: 'https://example.com/a.jpg' }).img.src, 'https://example.com/a.jpg');
  assert.throws(() => signedUrls({}), /needs a signingKey/);
  const unset = await deploy({ signingKeyBinding: 'the key itself' }).get('/img/cover.jpg?width=80');
  assert.equal(unset.status, 500);
  const message = await unset.text();
  assert.match(message, /signingKeyBinding/);
  assert.doesNotMatch(message, /the key itself/);
});

test('settings that would leave addresses unsigned are refused', () => {
  for (const options of [{ secret: 'SIGNING_KEY' }, { signingKey: 'SIGNING_KEY' }, { secret: undefined }, { signingKeyBinding: '' }, { signingKeyBinding: null }]) {
    assert.throws(() => createImages(() => {}, options), { name: 'TypeError', message: /signingKeyBinding/ });
  }
});

test('an image address can leave the format to the Worker', async () => {
  const { get } = deploy();
  const { sources, img } = createMicrograph({ formats: ['auto'], widths: [100, 200] }).getImageProps({ src: 'cover.jpg', version: 3 });
  assert.deepEqual(sources, []);
  assert.equal(img.srcset, '/img/cover.jpg?width=100&quality=80&format=auto&v=3 100w, /img/cover.jpg?width=200&quality=80&format=auto&v=3 200w');
  const response = await get(img.src, chrome);
  const { format, width } = await info(response);
  assert.deepEqual([format, width], ['webp', 200]);
});

test('resizer() looks for the IMAGES and IMAGE_LIMITER bindings', async (t) => {
  // Bundlers give a Worker its .wasm import as a compiled module. This does the same in Node.
  const hooks = registerHooks({
    load: (url, context, next) => url.endsWith('/micrograph.wasm') ? {
      format: 'module', shortCircuit: true,
      source: `import { readFileSync } from 'node:fs'; export default new WebAssembly.Module(readFileSync(new URL(${JSON.stringify(url)})));`,
    } : next(url, context),
  });
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  t.after(() => { hooks.deregister(); delete globalThis.caches; });
  const { resizer } = await import('../index.mjs');
  const get = (route, env) => route.fetch(new Request('https://me.example/img/a.jpg?width=80'), env, { waitUntil() {} });
  const body = files['cover.jpg'];
  const store = { get: async () => ({ size: body.length, body: new Blob([body]).stream() }) };
  const full = { limit: async () => ({ success: false }) };
  assert.equal((await get(resizer(), { IMAGES: store })).status, 200);
  assert.equal((await get(resizer(), { IMAGES: store, IMAGE_LIMITER: full })).status, 429);
  assert.equal((await get(resizer({ bucket: 'MINE' }), { MINE: store })).status, 200);
  t.mock.method(globalThis, 'fetch', async request => {
    assert.match(request.url, /^https:\/\/images\.s3\.us-east-1\.amazonaws\.com\/a\.jpg/);
    return new Response(body, { headers: { 'content-length': String(body.length) } });
  });
  const remote = resizer({ s3: { bucket: 'images', region: 'us-east-1' } });
  const answer = await get(remote, { AWS_ACCESS_KEY_ID: 'id', AWS_SECRET_ACCESS_KEY: 'secret' });
  assert.equal(answer.status, 200);
  assert.equal((await info(answer)).width, 80);
});

test('an entrypoint shares results through the cache in front of it', async () => {
  const shared = new Map(), sent = [], made = [];
  const resize = createResizer(load, wasm);
  const worker = createImages((input, options) => { made.push(options); return resize(input, options); }, { entrypoint: 'Images' });
  const visitors = [];
  const env = {
    IMAGES: { get: async name => files[name] && { size: files[name].length, body: new Blob([files[name]]).stream() } },
    IMAGE_LIMITER: { limit: async ({ key }) => { visitors.push(key); return { success: key !== 'greedy' }; } },
  };
  // Stands in for Cloudflare, which answers from the cache or runs the export.
  const Images = { async fetch(request, { cf }) {
    sent.push(request);
    const kept = shared.get(cf.cacheKey);
    if (kept) return new Response(kept.clone().body, { headers: { ...Object.fromEntries(kept.headers), 'cf-cache-status': 'HIT' } });
    const response = await worker.cached.fetch(request, env, ctx);
    if (response.headers.get('cache-control') !== 'no-store') shared.set(cf.cacheKey, response.clone());
    return response;
  } };
  const ctx = { exports: { Images }, waitUntil() { assert.fail('The local cache is not used as well'); } };
  const ask = (address, { visitor = 'one', ...options } = {}) => worker.fetch(
    new Request(new URL(address, 'https://images.example.com'), { ...options, headers: { 'cf-connecting-ip': visitor, authorization: 'x', ...options.headers } }),
    env, ctx);

  const head = await ask('/img/cover.jpg?width=80&format=auto', { method: 'HEAD', headers: chrome });
  assert.equal(head.headers.get('x-result-cache'), 'MISS');
  assert.equal(head.headers.get('x-engine'), 'COLD');
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  const again = await ask('/img/cover.jpg?junk=1&format=webp&width=80');
  assert.equal(again.headers.get('x-result-cache'), 'HIT');
  assert.equal(again.headers.get('x-engine'), null);
  assert.equal((await info(again)).format, 'webp');
  assert.equal(made.length, 1);
  assert.deepEqual([...sent[0].headers.keys()].sort(), ['accept', 'cf-connecting-ip']);

  assert.equal((await ask('/img/cover.jpg?width=90', { visitor: 'greedy' })).status, 429);
  assert.equal((await ask('/img/none.jpg')).status, 404);
  assert.equal(shared.size, 2); // the result and its original, but no errors
  assert.deepEqual(visitors, ['one', 'greedy', 'one']);

  const other = await ask('/img/cover.jpg?width=100');
  assert.equal(other.headers.get('x-result-cache'), 'MISS');
  assert.equal(other.headers.get('x-original-cache'), 'HIT');
  // A visitor can't ask for the original itself.
  const direct = await ask('/img/cover.jpg?width=80&format=webp', { headers: { 'x-original-name': 'cover.jpg' } });
  assert.equal(direct.headers.get('content-type'), 'image/webp');
});

test('originals are read once per version, without making results last longer', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const reads = [];
  const { get } = deploy({}, { IMAGES: { get: async name => { reads.push(name); return { size: files[name].length, body: new Blob([files[name]]).stream() }; } } });
  const age = response => response.headers.get('cache-control');
  const first = await get('/img/cover.jpg?width=80');
  assert.equal(first.headers.get('x-original-cache'), 'MISS');
  assert.equal(age(first), 'public, max-age=86400');
  t.mock.timers.setTime(60_000);
  const second = await get('/img/cover.jpg?width=90');
  assert.equal(second.headers.get('x-original-cache'), 'HIT');
  assert.equal(age(second), 'public, max-age=86340');
  assert.equal(reads.length, 1);
  assert.equal((await get('/img/cover.jpg?width=90&v=2')).headers.get('x-original-cache'), 'MISS');
  assert.equal(reads.length, 2);
  const cached = await get('/img/cover.jpg?width=80');
  assert.equal(cached.headers.get('x-original-cache'), null);
});

test('S3 uses signed GETs, the same image addresses and cache, and Worker credentials', async t => {
  const requests = [];
  const file = files["it's/a+b & c.jpg"];
  t.mock.method(globalThis, 'fetch', async request => {
    requests.push(request);
    const name = decodeURIComponent(new URL(request.url).pathname);
    if (name.endsWith('/large.jpg')) return new Response('', { headers: { 'content-length': String(25 * 2 ** 20 + 1) } });
    if (name.endsWith('/cut.jpg')) return new Response(file.subarray(0, 10), { headers: { 'content-length': String(file.length) } });
    if (name.endsWith('/denied.jpg')) return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
    if (name !== "/images/originals/it's/a+b & c.jpg") return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    return new Response(file, { headers: { 'content-length': String(file.length) } });
  });
  const s3 = { bucket: 'images', endpoint: 'https://storage.example.com', prefix: 'originals', pathStyle: true };
  const bindings = { AWS_ACCESS_KEY_ID: 'id', AWS_SECRET_ACCESS_KEY: 'secret', AWS_SESSION_TOKEN: 'token', AWS_REGION: 'auto', SIGNING_KEY: 'a key', IMAGES: undefined };
  const { get, cached } = deploy({ s3, signingKeyBinding: 'SIGNING_KEY' }, bindings);
  const sign = signedUrls({ endpoint: 'https://images.example.com/img', signingKey: 'a key' });
  const src = "it's/a+b & c.jpg";
  const url = sign({ src, width: 80, format: 'webp' });
  const first = await get(url);
  assert.equal(first.status, 200);
  assert.equal((await info(first)).format, 'webp');
  assert.equal(requests.length, 1);
  assert.match(requests[0].headers.get('authorization'), /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/auto\/s3\/aws4_request,/);
  assert.equal(requests[0].headers.get('x-amz-security-token'), 'token');
  assert.equal(requests[0].redirect, 'manual');
  assert.equal(requests[0].cache, 'no-store');
  assert.equal((await get(url)).headers.get('x-result-cache'), 'HIT');
  assert.equal((await get(sign({ src, width: 90 }))).headers.get('x-original-cache'), 'HIT');
  assert.equal(requests.length, 1);
  assert.equal((await get(sign({ src, width: 90, version: 2 }))).status, 200);
  assert.equal(requests.length, 2);
  assert.equal((await get(url.replace(/&s=.*/, ''))).status, 403);
  const unsigned = createImages(() => assert.fail('No invalid path should be resized'), { s3 }, s3Storage(s3));
  const malicious = new Request('https://images.example.com/img/a%2F..%2F..%2Fsecret.jpg?width=80');
  assert.equal((await unsigned.fetch(malicious, bindings, { waitUntil() {} })).status, 404);
  assert.equal(requests.length, 2);
  const otherS3 = { ...s3, prefix: 'different' };
  const other = createImages(() => assert.fail('The other bucket has no image'), { s3: otherS3 }, s3Storage(otherS3));
  assert.equal((await other.fetch(new Request(url), bindings, { waitUntil() {} })).status, 404);
  assert.equal(requests.length, 3);
  for (const [src, status] of [['missing.jpg', 404], ['large.jpg', 413], ['denied.jpg', 502], ['cut.jpg', 502]]) {
    const response = await get(sign({ src, width: 80 }));
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal(cached.size, 5); // three resized variants and two versions of the original
  assert.throws(() => deploy({ bucket: 'IMAGES', s3 }), /either bucket or s3/);
  assert.equal((await deploy({ s3 }, { ...bindings, AWS_SECRET_ACCESS_KEY: undefined }).get('/img/a.jpg')).status, 500);
  assert.equal((await deploy({ s3 }, { ...bindings, AWS_REGION: undefined }).get('/img/a.jpg')).status, 500);
});

test('zero TTLs bypass the caches including versioned addresses', async () => {
  assert.throws(() => deploy({ maxAge: 0 }), /Replace maxAge/);
  const { get, resizes, cached } = deploy({ browserTtl: 0, edgeTtl: 0, originalTtl: 0 });
  for (let i = 0; i < 2; i++) assert.equal((await get('/img/cover.jpg?width=80&v=1')).headers.get('cache-control'), 'no-store');
  assert.equal(resizes.length, 2);
  assert.equal(cached.size, 0);
});

function managementBucket() {
  const data = new Map();
  let revision = 0;
  return {
    data,
    async get(key) {
      const item = data.get(key);
      return item && { ...item, json: async () => JSON.parse(item.body) };
    },
    async put(key, body, { onlyIf, customMetadata }) {
      if (onlyIf?.etagDoesNotMatch === '*' && data.has(key)) return null;
      if (onlyIf?.etagMatches && onlyIf.etagMatches !== data.get(key)?.etag) return null;
      const item = { body, customMetadata, etag: String(++revision) };
      data.set(key, item);
      return item;
    },
    async list({ prefix, cursor }) {
      const keys = [...data.keys()].sort().filter(k => k.startsWith(prefix) && (!cursor || k > cursor));
      return { objects: keys.slice(0, 1).map(key => ({ key })), truncated: keys.length > 1, cursor: keys[0] };
    },
    async delete(keys) { for (const key of [keys].flat()) data.delete(key); },
  };
}

const privateOptions = { private: true, maxUrlLifetime: '48h', signingKeyBinding: 'KEY' };
const link = (expiresIn, version = 'a', width = 64) =>
  signedUrls({ signingKey: 'secret', expiresIn })({ src: 'cover.jpg', width, version });

test('private links expire before cache hits and cannot have their lifetime extended', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { get, resizes } = deploy(privateOptions, { KEY: 'secret' });
  const url = link('24h');
  for (const bad of [link(), link('49h'), url.replace('exp=', 'exp=1')]) assert.equal((await get(bad)).status, 403);
  assert.equal((await get(url)).headers.get('cache-control'), 'private, no-store');
  now += 86400000;
  assert.equal((await get(url)).status, 403);
  assert.equal((await get(link('24h'))).headers.get('x-result-cache'), 'HIT');
  assert.equal(resizes.length, 1);
  assert.throws(() => deploy({ private: true }), /signingKeyBinding/);
  for (const value of [0, -1, '24', '1.2h', NaN]) assert.throws(() => link(value), RangeError);
});

test('purge invalidates every version and original, revocation survives cache hits and subsequent purges', async t => {
  let now = Date.now(), reads = 0;
  t.mock.method(Date, 'now', () => now);
  const store = managementBucket();
  const { get, worker, env, cached, resizes } = deploy({ ...privateOptions, management: 'STATE', persist: true },
    { KEY: 'secret', STATE: store });
  const original = env.IMAGES.get;
  env.IMAGES.get = name => { reads++; return original(name); };
  const urls = [link('1h'), link('1h', 'b'), link('1h', 'b', 128)];
  for (const url of urls) assert.equal((await get(url)).status, 200);
  assert.equal(reads, 2);
  cached.clear();
  assert.equal((await info(await get(urls[0]))).width, 64);
  assert.equal(resizes.length, 3);
  await worker.purge('cover.jpg', env);
  assert.equal(store.data.size, 1); // marker only
  for (const url of urls) assert.equal((await get(url)).status, 200);
  assert.equal(reads, 4);
  assert.equal(resizes.length, 6);
  await Promise.all([worker.revoke('cover.jpg', env), worker.purge('cover.jpg', env)]);
  for (const url of urls) assert.equal((await get(url)).status, 403);
  now += 1000;
  const fresh = link('1h');
  assert.equal((await get(fresh)).status, 200);
  await worker.revoke('cover.jpg', env);
  assert.equal((await get(fresh)).status, 403);
  now += 1000;
  assert.equal((await get(link('1h'))).headers.get('x-result-cache'), 'HIT');
  await worker.purge('cover.jpg', env, { revoke: true });
  assert.equal((await get(link('1h'))).status, 403);
  delete env.STATE;
  assert.equal((await get(link('1h'))).status, 503);
});

test('a resize racing a purge cannot restore an old derivative', async () => {
  const store = managementBucket();
  const { worker, env, get, resizes } = deploy({ ...privateOptions, management: 'STATE', persist: true },
    { KEY: 'secret', STATE: store });
  const put = store.put.bind(store);
  let paused = false;
  store.put = async (key, ...args) => {
    if (!paused && key.includes('/files/')) {
      paused = true;
      await worker.purge('cover.jpg', env);
    }
    return put(key, ...args);
  };
  assert.equal((await get(link('1h'))).status, 200);
  assert.equal(store.data.size, 1);
  assert.equal((await get(link('1h'))).status, 200);
  assert.equal(resizes.length, 2);
});

test('shared cache hits require live links and purging rotates the original and result keys', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { worker, env } = deploy({ ...privateOptions, management: 'STATE', entrypoint: 'Images' },
    { KEY: 'secret', STATE: managementBucket() });
  const cache = new Map();
  let calls = 0;
  const ctx = { exports: { Images: { async fetch(request, { cf: { cacheKey } }) {
    calls++;
    if (!cache.has(cacheKey)) cache.set(cacheKey, await worker.cached.fetch(request, env, ctx));
    return cache.get(cacheKey).clone();
  } } } };
  const get = url => worker.fetch(new Request(new URL(url, 'https://example.org')), env, ctx);
  const first = link('1m');
  assert.equal((await get(first)).headers.get('cache-control'), 'private, no-store');
  assert.equal(cache.size, 2);
  now += 60000;
  assert.equal((await get(first)).status, 403);
  assert.equal(calls, 2);
  const fresh = link('1m');
  assert.equal((await get(fresh)).status, 200);
  assert.equal(cache.size, 2);
  await worker.purge('cover.jpg', env);
  assert.equal((await get(fresh)).status, 200);
  assert.equal(cache.size, 4);
  await worker.revoke('cover.jpg', env);
  assert.equal((await get(fresh)).status, 403);
  assert.equal(calls, 5);
});

test('a removed original stays missing after purge and other photos are untouched', async () => {
  const store = managementBucket();
  const options = { ...privateOptions, management: 'STATE', persist: true };
  assert.throws(() => deploy({ management: 'IMAGES' }), /separate/);
  assert.throws(() => deploy({ persist: true, management: 'STATE' }), /signed/);
  const { get, env, worker, cached } = deploy(options, { KEY: 'secret', STATE: store });
  const other = signedUrls({ signingKey: 'secret', expiresIn: '1h' })({ src: 'clear.webp', width: 80, version: 1 });
  const url = link('1h');
  assert.equal((await get(url)).status, 200);
  assert.equal((await get(other)).status, 200);
  env.IMAGES = { async get() { return null; } };
  await worker.purge('cover.jpg', env);
  assert.equal((await get(url)).status, 404);
  cached.clear();
  assert.equal((await get(other)).status, 200);
  await assert.rejects(worker.purge('cover.jpg', { ...env, STATE: env.IMAGES }), /dedicated/);
});

test('accept the exact body limit and cancel an oversized stream', async () => {
  let cancelled = false;
  const stream = close => new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(1, 2));
      controller.enqueue(Uint8Array.of(3));
      if (close) controller.close();
    },
    cancel() { cancelled = true; },
  });
  assert.deepEqual(await readBody(stream(true), 3), Uint8Array.of(1, 2, 3));
  assert.equal(await readBody(stream(false), 2), null);
  assert.ok(cancelled);
});

test('read the same body whatever length was promised', async () => {
  const stream = () => new ReadableStream({
    start(controller) {
      for (const part of [[1, 2], [3], [4, 5, 6]]) controller.enqueue(Uint8Array.from(part));
      controller.close();
    },
  });
  for (const expected of [undefined, 0, 1, 2, 3, 6, 9, NaN, -1, 1.5, 1e9]) {
    assert.deepEqual([...await readBody(stream(), 10, expected)], [1, 2, 3, 4, 5, 6]);
  }
  assert.equal(await readBody(stream(), 5, 5), null);
});

test('browser, edge and original lifetimes are independent', async () => {
  const url = '/img/cover.jpg?width=80&v=2';
  const { get, cached, resizes } = deploy({ browserTtl: 0, edgeTtl: 600, originalTtl: 30 });
  for (let i = 0; i < 2; i++) assert.equal((await get(url)).headers.get('cache-control'), 'no-store');
  assert.equal(resizes.length, 1);
  assert.deepEqual([...cached.values()].map(r => r.headers.get('cache-control')).sort(),
    ['public, max-age=30', 'public, max-age=600, immutable']);
  const uncached = deploy({ browserTtl: 10, edgeTtl: 0, originalTtl: 0 });
  assert.equal((await uncached.get(url)).headers.get('cache-control'), 'public, max-age=10, immutable');
  assert.equal(uncached.cached.size, 0);
  for (const key of ['browserTtl', 'edgeTtl', 'originalTtl']) {
    assert.throws(() => deploy({ [key]: -1 }), RangeError);
  }
});

test('preview priming shares one engine, leaves outputs intact and skips an active engine', async () => {
  const input = files['cover.jpg'];
  const options = { size: 500, quality: 85, format: 'jpeg' };
  const expected = engine.thumbnail(input, options);
  const calls = [];
  const resize = createResizer(async () => ({
    thumbnail(bytes, plan) {
      calls.push(plan.size);
      return engine.thumbnail(bytes, plan);
    },
    get memoryBytes() { return engine.memoryBytes; },
  }), wasm);
  await Promise.all([resize.prime(input), resize.prime(input)]);
  const actual = await resize(input, options);
  assert.equal(actual.reused, true);
  assert.deepEqual(actual.result, expected);
  await resize.prime(input);
  assert.deepEqual(calls, [160, 500]);
  const other = createResizer(load, wasm);
  const foreground = other(input, options);
  await other.prime(new Uint8Array());
  assert.equal((await foreground).reused, false);
});

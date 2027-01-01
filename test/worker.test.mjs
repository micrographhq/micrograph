import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createImages } from '../packages/cloudflare/images.mjs';
import { createHandler } from '../worker/src/handler.js';
import { png } from './png.mjs';
import { load } from '../index.mjs';

const worker = createHandler(new WebAssembly.Module(readFileSync('micrograph.wasm')), new WebAssembly.Module(readFileSync('worker/public/cells.wasm')));
const body = readFileSync('test/fixtures/wide.jpg');
const open = { OPEN_FOR_TESTING: 'yes' };
function post(params, env = open, input = body, headers = {}) {
  return worker.fetch(new Request('https://example.test/?' + params, {
    method: 'POST', body: input, headers,
  }), env);
}

test('the page starts locally with an enabled same-origin Web Worker', async () => {
  const response = await worker.fetch(new Request('https://example.test/'), {});
  assert.match(response.headers.get('content-security-policy'), /worker-src 'self'/);
  const html = await response.text();
  assert.match(html, /value="local" checked/);
  assert.match(html, /id="auth" hidden/);
  assert.match(html, /id="warm" checked/);
  assert.match(html, /id="chosen">512 px JPEG, in browser/);
  assert.match(html, /id="edge"[^>]*value="512"/);
});

test('the docs Node example runs as written, /install redirects, and Astro pages build', async () => {
  const moved = await worker.fetch(new Request('https://example.test/install'), {});
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get('location'), 'https://example.test/docs');
  const core = await worker.fetch(new Request('https://example.test/docs/core/#options'), {});
  assert.equal(core.headers.get('location'), 'https://example.test/docs/responsive/');
  for (const [from, to] of [['heic', 'heic-raw'], ['rust', 'cli'], ['go', 'cli'], ['other-languages', 'cli']]) {
    for (const suffix of ['', '/', '.md']) {
      const response = await worker.fetch(new Request('https://example.test/docs/' + from + suffix), {});
      assert.equal(response.status, 301);
      assert.equal(response.headers.get('location'), 'https://example.test/docs/' + to + (suffix || '/'));
    }
  }
  for (const path of ['/docs/install', '/docs/install/']) {
    assert.equal((await worker.fetch(new Request('https://example.test' + path), {})).headers.get('location'), 'https://example.test/docs');
  }
  const installMd = readFileSync('site/src/content/docs/install.md', 'utf8');
  const { name, files } = JSON.parse(readFileSync('package.json'));
  assert.match(installMd, new RegExp(`npm install ${name}`));
  const example = installMd.match(/```js\n(import \{ readFile[^]*?)\n```/)[1];
  const folder = mkdtempSync(join(tmpdir(), 'docs-'));
  try {
    const installed = join(folder, 'node_modules', name);
    mkdirSync(installed, { recursive: true });
    for (const file of ['package.json', ...files]) cpSync(file, join(installed, file), { recursive: true });
    copyFileSync('test/fixtures/wide.jpg', join(folder, 'image.jpg'));
    writeFileSync(join(folder, 'resize.mjs'), example);
    execFileSync(process.execPath, ['resize.mjs'], { cwd: folder });
    assert.deepEqual([...readFileSync(join(folder, 'small.jpg')).subarray(0, 2)], [0xff, 0xd8]);
  } finally {
    rmSync(folder, { recursive: true });
  }
  for (const [file, expected] of [
    ['worker/public/docs/index.html', /<meta name="description"/],
    ['worker/public/docs/index.html', /application\/ld\+json/],
    ['worker/public/docs/index.html', /href="\/docs\/batches\/">\s*Batching &amp; pools/],
    ['worker/public/docs/index.html', /type="text\/markdown" href="\/docs\/install\.md"/],
    ['worker/public/docs/react/index.html', /@micrograph\/react/],
    ['worker/public/docs/vue/index.html', /@micrograph\/vue/],
    ['worker/public/docs/vite/index.html', /@micrograph\/vite/],
    ['worker/public/docs/responsive/index.html', /@micrograph\/core\/responsive/],
    ['worker/public/docs/cloudflare/index.html', /@micrograph\/cloudflare/],
    ['worker/public/docs/cropping/index.html', /src="\/examples\/crops\/redlight-smart\.webp"/],
    ['worker/public/docs/cropping.md', /\]\(https:\/\/micrograph\.dev\/examples\/crops\/redlight-smart\.webp\)/],
    ['worker/public/docs/react.md', /\]\(https:\/\/micrograph\.dev\/docs\/vite\.md\)/],
    ['worker/public/404.html', /Page not found/],
    ['worker/public/500.html', /Something went wrong/],
    ['worker/public/docs/cloudflare/index.html', /<a href="#caching">Caching/],
    ['worker/public/compare/index.html', /Micrograph compared/],
    ['worker/public/compare/index.html', /at the same quality/],
    ['worker/public/compare/index.html', /benchmark-corpus\.json/],
    ['worker/public/compare/index.html', /<polyline class="native" points="0,/],
    ['worker/public/quality/index.html', /<meta name="robots" content="noindex, nofollow">/],
    ['worker/public/alphabet/index.html', /<meta name="robots" content="noindex, nofollow">/],
    ['worker/public/llms.txt', /# Micrograph/],
    ['worker/public/llms.txt', /https:\/\/github\.com\/micrographhq\/micrograph/],
    ['worker/public/docs/index.html', /href="https:\/\/github\.com\/micrographhq\/micrograph"/],
    ['worker/public/llms-full.txt', /@micrograph\/vite/],
    ['worker/public/llms.txt', /\/docs\/batches/],
    ['worker/public/llms-full.txt', /# Batching & pools/],
    ['worker/public/docs.md', /npm install @micrograph\/core/],
    ['worker/public/docs/vue.md', /import \{ Image \} from '@micrograph\/vue'/],
    ['worker/public/sitemap-index.xml', /sitemap-0\.xml/],
    ['worker/public/sitemap-0.xml', /<loc>https:\/\/micrograph\.dev\/<\/loc>/],
    ['worker/public/robots.txt', /Sitemap:/],
  ]) {
    assert.match(readFileSync(file, 'utf8'), expected, file);
  }
  // Hidden for now.
  for (const file of ['sitemap-0.xml', 'llms.txt', 'llms-full.txt', 'compare/index.html']) assert.doesNotMatch(readFileSync(`worker/public/${file}`, 'utf8'), /\/(quality|alphabet)\//, file);
});

test('every link in the docs leads to a page and a heading that exist', () => {
  const read = (path) => readFileSync(`worker/public${path}/index.html`, 'utf8');
  for (const file of readdirSync('site/src/content/docs')) {
    for (const [, path, heading] of readFileSync('site/src/content/docs/' + file, 'utf8').matchAll(/\]\((\/(?:docs|compare)[^)#.]*)?(?:#([^)]+))?\)/g)) {
      const name = file.slice(0, -3), own = name === 'install' ? '/docs' : '/docs/' + name;
      const html = read((path ?? own).replace(/\/$/, ''));
      if (heading) assert.match(html, new RegExp(` id="${heading}"`), `${file}: ${path ?? ''}#${heading}`);
    }
  }
});

test('an address with no page gets the not found page, and the root still takes images', async () => {
  const env = { ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname, { headers: { 'content-type': 'text/html' } }) } };
  for (const path of ['/nope', '/docs/nope/']) {
    const response = await worker.fetch(new Request('https://example.test' + path), env);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('content-type'), 'text/html');
    assert.equal(await response.text(), '/404');
  }
  assert.equal((await worker.fetch(new Request('https://example.test/', { method: 'HEAD' }), env)).status, 200);
  assert.equal((await worker.fetch(new Request('https://example.test/', { method: 'PUT' }), open)).status, 405);
});

test('a link to /alphabet has a preview of its text', async () => {
  const html = readFileSync('worker/public/alphabet/index.html', 'utf8');
  const env = { ASSETS: { fetch: async (request) => new URL(request.url).pathname === '/alphabet/' ? new Response(html, { headers: { etag: '"file"' } }) : new Response('', { status: 404 }) } };
  const ask = (path) => worker.fetch(new Request('https://example.test' + path), env);
  const tag = (html, name) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(html)[1];

  for (const path of ['/alphabet?text=zo%C3%AB+%26+bob', '/alphabet/?text=zo%C3%AB+%26+bob']) {
    const response = await ask(path), page = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('etag'), null);
    assert.equal(tag(page, 'og:title'), 'ZOE &amp; BOB');
    assert.equal(tag(page, 'og:url'), 'https://example.test/alphabet?text=ZOE+%26+BOB');
    for (const name of ['og:image', 'twitter:image']) assert.equal(tag(page, name), 'https://example.test/alphabet.png?text=ZOE+%26+BOB');
  }
  const plain = await (await ask('/alphabet')).text();
  assert.equal(tag(plain, 'og:title'), 'Alphabet');
  assert.equal(tag(plain, 'og:image'), 'https://example.test/alphabet.png');
  const odd = await (await ask('/alphabet?text=' + encodeURIComponent('"><script>x</script>$&'))).text();
  assert.equal(odd.match(/<script/g).length, html.match(/<script/g).length);

  const { inspect, thumbnail } = await load(readFileSync('micrograph.wasm'));
  const sizes = [];
  for (const path of ['/alphabet.png', '/alphabet.png?text=james', '/alphabet.png?text=JAMES!', '/alphabet.png?text=' + 'OK'.repeat(40)]) {
    const response = await ask(path), image = new Uint8Array(await response.arrayBuffer());
    assert.equal(response.headers.get('content-type'), 'image/png');
    const { width, height } = inspect(image);
    assert.deepEqual([width, height], [1200, 630]);
    assert.ok(thumbnail(image, { width: 120, height: 63 }).length > 0);
    sizes.push(image.length);
  }
  assert.equal(new Set(sizes).size, sizes.length);
});

test('a crash is logged and answered with a 500, as a page for people and text for programs', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const crash = new Error('R2 is down');
  const env = {
    IMAGES: { get: async () => { throw crash; } },
    ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname) },
  };
  const ask = (accept, env) => worker.fetch(new Request('https://example.test/img/a.jpg?width=100', { headers: { accept } }), env, { waitUntil() {} });
  t.after(() => { delete globalThis.caches; });
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };

  const shown = await ask('text/html,*/*', env);
  assert.equal(shown.status, 500);
  assert.equal(shown.headers.get('content-type'), 'text/html;charset=utf-8');
  assert.equal(shown.headers.get('cache-control'), 'no-store');
  assert.equal(await shown.text(), '/500');
  assert.equal(logged.mock.calls[0].arguments[0], crash);

  const image = await ask('image/webp,*/*', env);
  assert.equal(image.status, 500);
  assert.equal(await image.text(), 'Something went wrong');

  // Not even the page can be read.
  const nothing = await ask('text/html', { ...env, ASSETS: { fetch: async () => { throw new Error('Assets are down'); } } });
  assert.equal(nothing.status, 500);
  assert.equal(await nothing.text(), 'Something went wrong');
  assert.equal(logged.mock.callCount(), 4);
});

test('Worker rejects bad options and malformed images and still serves the next image', async () => {
  assert.equal((await post('quality=80.5')).status, 400);
  assert.equal((await post('', open, new Uint8Array([1, 2]))).status, 422);
  const response = await post('width=80&height=60&format=webp');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.equal(Number(response.headers.get('x-input-bytes')), body.length);
  assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
});

test('Worker keeps authorization, rate limits and sample handling separate', async () => {
  const locked = { MICROGRAPH_KEY: 'fixture-key' };
  assert.equal((await post('', locked)).status, 401);
  assert.equal((await post('', locked, body, { authorization: 'Bearer fixture-key' })).status, 200);
  assert.equal((await post('', { ...open, LIMITER: { limit: async () => ({ success: false }) } })).status, 429);
  assert.equal((await post('example=unknown')).status, 404);
  const sample = await post('example=redlight', { ...open, ASSETS: { fetch: async () => new Response(body) } }, null);
  assert.equal(sample.status, 200);
  assert.equal(sample.headers.get('content-type'), 'image/jpeg');
  assert.match(sample.headers.get('server-timing'), /^image;dur=\d+$/);
});

test('an image in the bucket is resized by address, and only once', async (t) => {
  const cached = new Map(), waiting = [];
  globalThis.caches = { default: {
    match: async (key) => cached.get(key)?.clone(),
    put: async (key, response) => { cached.set(key, response); },
  } };
  t.after(() => { delete globalThis.caches; });
  let reads = 0, allow = true, cancelled = false;
  const stored = { 'trip/a b.jpg': body, 'notes.txt': Buffer.from('hello') };
  const env = { // no OPEN_FOR_TESTING: these addresses never need a key
    IMAGE_LIMITER: { limit: async () => ({ success: allow }) },
    IMAGES: { get: async (name) => {
      reads++;
      if (name === 'huge.jpg') return { size: 25 * 1024 * 1024 + 1, body: { cancel() { cancelled = true; } } };
      return Object.hasOwn(stored, name) ? { size: stored[name].length, body: new Response(stored[name]).body } : null;
    } },
  };
  const get = async (path, method = 'GET', host = 'micrograph.dev') => {
    const response = await worker.fetch(new Request(`https://${host}/img/${path}`, { method }), env, { waitUntil: (p) => waiting.push(p) });
    await Promise.all(waiting);
    return response;
  };

  const first = await get('trip/a%20b.jpg?width=80&height=60&format=webp');
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'image/webp');
  assert.match(first.headers.get('cache-control'), /^public, max-age=\d+$/);
  const bytes = Buffer.from(await first.arrayBuffer());
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');

  allow = false; // cached results are not limited
  const again = await get('trip/a%20b.jpg?format=webp&height=60&junk=1&width=80');
  assert.deepEqual(Buffer.from(await again.arrayBuffer()), bytes);
  const head = await get('trip/a%20b.jpg?width=80&height=60&format=webp', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal(reads, 1);
  assert.equal((await get('trip/a%20b.jpg?width=90')).status, 429);
  allow = true;

  assert.equal((await get('missing.jpg')).status, 404);
  assert.equal((await get('')).status, 404);
  assert.equal((await get('%ff')).status, 400);
  assert.equal((await get('trip/a%20b.jpg?width=1.5')).status, 400);
  assert.equal((await get('notes.txt')).status, 422);
  assert.equal((await get('huge.jpg')).status, 413);
  assert.ok(cancelled);
  assert.equal([...cached.keys()].filter((key) => !key.includes('?original')).length, 1); // failures are not kept
  stored['notes.txt'] = body;
  assert.equal((await get('notes.txt')).status, 200); // a broken upload that is replaced works at once
  const original = await get('trip/a%20b.jpg?size=800');
  assert.equal(original.status, 200);
  allow = false;
  for (const query of ['size=400&dpr=2', 'width=800&height=800&fit=inside', 'size=320&dpr=2.5',
    'width=80&height=60&position=center&format=webp']) {
    assert.equal((await get('trip/a%20b.jpg?' + query)).status, 200);
  }
  for (const query of ['width=800&height=800', 'size=800&quality=81', 'width=80&height=60&position=top&format=webp']) {
    assert.equal((await get('trip/a%20b.jpg?' + query)).status, 429);
  }
  const moved = await get('trip/a%20b.jpg?width=80', 'GET', 'micrograph.example.workers.dev');
  assert.equal(moved.headers.get('location'), 'https://micrograph.dev/img/trip/a%20b.jpg?width=80');
});

test('the package\'s image route takes its own path and binding names', async (t) => {
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  t.after(() => { delete globalThis.caches; });
  const asked = [];
  const route = createImages(async () => ({ result: new Uint8Array([1]) }), { path: '/p/', bucket: 'MINE', browserTtl: 60, edgeTtl: 60, originalTtl: 60 });
  const get = (path, env, init) => route.fetch(new Request('https://me.workers.dev' + path, init), env, { waitUntil() {} });
  const env = { MINE: { get: async (name) => { asked.push(name); return { size: 1, body: new Response('x').body }; } } };
  const found = await get('/p/a.jpg', env);
  assert.equal(found.status, 200); // no redirect without a host
  assert.equal(found.headers.get('cache-control'), 'public, max-age=60');
  assert.deepEqual(asked, ['a.jpg']);
  assert.equal((await get('/img/a.jpg', env)).status, 404);
  assert.equal((await get('/p/a.jpg', env, { method: 'POST' })).status, 405);
  const unbound = await get('/p/a.jpg', {});
  assert.equal(unbound.status, 500);
  assert.match(await unbound.text(), /MINE/);
});

test('the R2 examples are read once, kept near the visitor, and resized every time', async (t) => {
  const cached = new Map(), kept = [];
  globalThis.caches = { default: { match: async (key) => cached.get(key)?.clone(), put: async (key, response) => { cached.set(key, response); } } };
  t.after(() => { delete globalThis.caches; });
  let reads = 0;
  const env = { ...open, IMAGES: { get: async (name) => name === '1.jpg' ? (reads++, new Response(body)) : null } };
  const ctx = { waitUntil: (promise) => kept.push(promise) };
  const ask = (path, method) => worker.fetch(new Request('https://example.test/' + path, { method }), env, ctx);
  for (let i = 0; i < 2; i++) {
    const response = await ask('?size=80&example=1', 'POST');
    assert.equal(response.status, 200);
    assert.equal(Number(response.headers.get('x-input-bytes')), body.length);
    assert.match(response.headers.get('server-timing'), /^image;dur=\d+$/);
    await Promise.all(kept);
  }
  const original = await ask('examples/1.jpg', 'GET');
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), body);
  assert.equal(reads, 1);
  assert.deepEqual([...cached.keys()], ['https://example.test/examples/1.jpg']); // the original, and no result
  assert.equal((await ask('?example=2', 'POST')).status, 404); // named on the page, but gone from the bucket
  assert.equal((await ask('examples/2.jpg', 'GET')).status, 404);
});

test('Worker accepts large images that need the whole raster', async () => {
  const interlaced = png(4000, 3000, 0, 1, () => [0], { interlace: 1 });
  assert.equal((await post('size=200', open, interlaced)).status, 200);
});

test('Worker takes a large image at its largest size, though a memory estimate would refuse it', async () => {
  const interlaced = png(5000, 3700, 0, 1, () => [0], { interlace: 1 });
  assert.equal((await post('size=2000&format=webp', open, interlaced)).status, 200);
});

test('demo and Worker accept GIF input and return still WebP', async () => {
  const page = await worker.fetch(new Request('https://example.test/'), {});
  assert.match(await page.text(), /accept="[^"]*image\/gif/);
  const response = await post('size=70&format=webp', open, readFileSync('test/fixtures/interlaced.gif'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.equal(Buffer.from(await response.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
});

test('Worker returns PNG thumbnails with the PNG media type', async () => {
  const response = await post('size=100&format=png');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('the schedule warms all public demo variants and repeat runs skip R2', async (t) => {
  const cache = new Map();
  globalThis.caches = { default: {
    match: async key => cache.get(key)?.clone(),
    put: async (key, response) => cache.set(key, response),
  } };
  t.after(() => { delete globalThis.caches; });
  const reads = [];
  const env = { IMAGES: { get: async name => { reads.push(name); return new Response(body); } } };
  const ctx = { waitUntil() {} };
  await worker.scheduled({}, env, ctx);
  assert.equal([...cache.keys()].filter(key => !key.includes('?original')).length, 12);
  await worker.scheduled({}, env, ctx);
  assert.deepEqual(reads, ['1.jpg', '2.jpg', '3.jpg', '4.jpg']);
  for (let i = 1; i <= 4; i++) {
    const url = `https://micrograph.dev/img/${i}.jpg?size=512&quality=80&format=jpeg&demo=1`;
    const response = await worker.fetch(new Request(url), env, ctx);
    assert.equal(response.headers.get('x-result-cache'), 'HIT');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('public samples reuse memory, then local originals across isolates, and omit stale diagnostics', async t => {
  const cache = new Map();
  globalThis.caches = { default: {
    match: async key => cache.get(key)?.clone(),
    put: async (key, response) => cache.set(key, response),
  } };
  t.after(() => { delete globalThis.caches; });
  let reads = 0;
  const env = { IMAGES: { get: async () => { reads++; return new Response(body); } } };
  function isolate() {
    const handler = createHandler(new WebAssembly.Module(readFileSync('micrograph.wasm')), new WebAssembly.Module(readFileSync('worker/public/cells.wasm')));
    const ctx = { waitUntil() {}, exports: { Images: { fetch: req => handler.images.fetch(req, env, ctx) } } };
    return size => handler.fetch(new Request('https://micrograph.dev/img/1.jpg?demo=1&format=jpeg&size=' + size), env, ctx);
  }
  const ask = isolate();
  const first = await ask(81);
  assert.equal(first.headers.get('x-original-tier'), 'bucket');
  assert.match(first.headers.get('server-timing'), /limiter;dur=/);
  assert.equal((await ask(82)).headers.get('x-original-tier'), 'memory');
  const crop = '84&crop=0,0,1,1';
  const fresh = await ask(crop);
  assert.equal(fresh.headers.get('x-result-cache'), 'MISS');
  assert.equal(fresh.headers.get('x-decode-cache'), null);
  const bytes = await fresh.arrayBuffer();
  const next = isolate();
  const cached = await next(crop);
  assert.equal(cached.headers.get('x-result-cache'), 'HIT');
  assert.deepEqual(await cached.arrayBuffer(), bytes);
  assert.equal((await next(83)).headers.get('x-original-tier'), 'edge');
  const repeat = await next(81);
  assert.equal(repeat.headers.get('x-result-cache'), 'HIT');
  assert.equal(repeat.headers.get('x-result-tier'), 'edge');
  assert.equal(repeat.headers.get('x-original-tier'), null);
  assert.match(repeat.headers.get('server-timing'), /^lookup;dur=\d+$/);
  assert.deepEqual(await repeat.arrayBuffer(), await first.arrayBuffer());
  assert.equal(reads, 1);
  assert.equal((await next('81&v=new')).headers.get('x-original-tier'), null);
  assert.equal(reads, 2);
});

test('a sample preview warms only its own original without blocking delivery', async t => {
  const { sampleCache } = await import('../worker/src/sample-cache.js');
  const samples = sampleCache([['1']]);
  const asked = { name: '1.jpg', originalKey: 'https://micrograph.dev/img/1.jpg?original',
    options: { width: 160, height: 120, format: 'webp' } };
  const jobs = [];
  const ctx = { waitUntil: job => jobs.push(job) };
  const request = new Request('https://micrograph.dev/img/1.jpg');
  let reads = 0;
  globalThis.caches = { default: { match: async () => {
    reads++;
    return new Response(body, { headers: { 'x-read-at': String(Date.now()) } });
  } } };
  t.after(() => { delete globalThis.caches; });
  samples.prefetch({ ...asked, options: { width: 224, height: 224 } }, request, ctx);
  assert.equal(jobs.length, 0);
  samples.prefetch(asked, request, ctx);
  samples.prefetch(asked, request, ctx);
  assert.equal(jobs.length, 1);
  await jobs[0];
  const value = await samples.original(asked, ctx);
  assert.equal(value.tier, 'memory');
  assert.equal(reads, 1);
  assert.deepEqual(Buffer.from(value.input), body);
});

test('a stalled local read can finish via shared cache and a failed backup preserves a late hit', async t => {
  const { sampleCache } = await import('../worker/src/sample-cache.js');
  const asked = { name: '1.jpg', originalKey: 'https://micrograph.dev/img/1.jpg?original' };
  const ctx = { waitUntil() {} };
  let release;
  globalThis.caches = { default: {
    match: () => new Promise(resolve => { release = resolve; }), put: async () => {},
  } };
  t.after(() => { delete globalThis.caches; });
  const shared = await sampleCache([['1']]).original(asked, ctx, async () =>
    ({ input: body, hit: true, readAt: Date.now() }));
  assert.equal(shared.tier, 'shared');
  release(null);
  const late = await sampleCache([['1']]).original(asked, ctx, async () => {
    release(new Response(body, { headers: { 'x-read-at': String(Date.now()) } }));
    throw Error('shared unavailable');
  });
  assert.equal(late.tier, 'edge');
  assert.deepEqual(Buffer.from(late.input), body);
});

test('scheduled shared hits skip visitor prefetch and engine priming', async () => {
  let calls = 0;
  const jobs = [];
  const ctx = {
    waitUntil: job => jobs.push(job),
    exports: { Images: { async fetch() {
      calls++;
      return new Response('cached', { headers: { 'cf-cache-status': 'HIT' } });
    } } },
  };
  await worker.scheduled({}, { IMAGES: {} }, ctx);
  await Promise.all(jobs);
  assert.equal(calls, 12);
  assert.equal(jobs.length, 0);
});

test('expired local originals are replaced from the shared cache', async t => {
  const { sampleCache } = await import('../worker/src/sample-cache.js');
  const samples = sampleCache([['1']]);
  const asked = { name: '1.jpg', originalKey: 'https://micrograph.dev/img/1.jpg?original' };
  globalThis.caches = { default: {
    match: async () => new Response('expired', { headers: { 'x-read-at': String(Date.now() - 86400001) } }),
    put: async () => {},
  } };
  t.after(() => { delete globalThis.caches; });
  const ctx = { waitUntil() {} };
  const fresh = await samples.original(asked, ctx, async () => ({ input: body, hit: true, readAt: Date.now() }));
  assert.equal(fresh.tier, 'shared');
  assert.equal((await samples.original(asked, ctx)).tier, 'memory');
});

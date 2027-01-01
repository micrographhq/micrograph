import { sampleCache } from './sample-cache.js';
import { load } from '../../micrograph.mjs';
import { readBody } from '../../packages/cloudflare/body.mjs';
import { readOptions } from '../../responsive/address.mjs';
import { createImages } from '../../packages/cloudflare/images.mjs';
import { createResizer } from '../../packages/cloudflare/resizer.mjs';
import { createAlphabet } from './alphabet.js';
import { examples, page, samplePaths, stored } from './page.js';

const MAX_BYTES = 25 * 1024 * 1024;
const exampleHeaders = { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' };
const isStored = (name) => stored.some(([example]) => example === name);

// Compares digests, so timing reveals nothing about the key or its length.
async function allowed(request, key) {
  if (!key) return false; // no secret configured means closed, not open
  const sent = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  const digest = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a, b] = (await Promise.all([digest(sent), digest(key)])).map((d) => new Uint8Array(d));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function original(name, request, env) {
  const image = await env.ASSETS.fetch(new URL(`/examples/${name}.jpg`, request.url));
  if (!image.ok) throw new Error(`Missing example ${name}`);
  return new Uint8Array(await image.arrayBuffer());
}

// An example from R2, or null. Cloudflare keeps the original near the visitor for a day. Results are never kept,
// because the demo shows how long a resize takes.
async function fromBucket(name, request, env, ctx, diagnostics = {}) {
  const key = new URL(`/examples/${name}.jpg`, request.url).href;
  const kept = await caches.default.match(key);
  diagnostics.original = kept ? 'HIT' : 'MISS';
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  const image = await env.IMAGES.get(`${name}.jpg`);
  if (!image) return null;
  const bytes = new Uint8Array(await image.arrayBuffer());
  ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers: exampleHeaders })));
  return bytes;
}

export function createHandler(wasm, cells) {
  const alphabet = createAlphabet(cells);
  const resize = createResizer(load, wasm);
  const images = createImages(resize, { host: 'micrograph.dev', entrypoint: 'Images' }, undefined, sampleCache(stored, resize.prime));
  return { fetch, images: images.cached, scheduled };

  async function scheduled(_event, env, ctx) {
    // Drain one response at a time so cold variants can share the original.
    const failures = [];
    for (const [name, , position] of stored) {
      for (const path of samplePaths(name, position)) {
        try {
          const response = await images.fetch(new Request('https://micrograph.dev' + path), env, ctx, { prefetch: false });
          await response.arrayBuffer();
          if (!response.ok) failures.push(path + ' HTTP ' + response.status);
        } catch (error) {
          failures.push(path + ' ' + error.message);
        }
      }
    }
    if (failures.length) throw new Error('Sample warming failed for ' + failures.join(', '));
  }

  // Answers with site/src/pages/500.astro if anything here throws, or with a line of text for a program.
  // Cloudflare's own page still shows when the Worker runs out of time or memory, because nothing here runs by then.
  async function fetch(request, env, ctx) {
    try {
      return await answer(request, env, ctx);
    } catch (e) {
      console.error(e); // keeps the crash and its stack in the Worker's logs
      const headers = { 'content-type': 'text/plain;charset=utf-8', 'cache-control': 'no-store' };
      const reading = request.method === 'GET' || request.method === 'HEAD';
      if (reading && request.headers.get('accept')?.includes('text/html')) {
        try {
          const broken = await env.ASSETS.fetch(new Request(new URL('/500', request.url), { method: request.method }));
          if (broken.ok) return new Response(broken.body, { status: 500, headers: { ...headers, 'content-type': 'text/html;charset=utf-8' } });
        } catch (e) {
          console.error(e);
        }
      }
      return new Response('Something went wrong', { status: 500, headers });
    }
  }

  // POST a JPEG, WebP, PNG or GIF with `Authorization: Bearer <MICROGRAPH_KEY>`, get a thumbnail. ?size=800&dpr=2&quality=80&format=webp
  // ?width=400&height=400 crops to fill instead. Add &position=top to choose the part it keeps, or &fit=inside to keep the whole image.
  // ?crop=0.2,0.1,0.4,0.4 cuts out a part first: left, top, width and height, from 0 to 1. &enlarge=1 lets a small one grow.
  // ?example=<name> resizes one of the page's samples, with no body.
  // GET /examples/<name>.jpg is one of the samples in R2. The others are static files.
  // The key is not needed while OPEN_FOR_TESTING is 'yes' in wrangler.jsonc.
  // GET / serves a page for trying it from a browser, with static previews built by prepare.mjs.
  // Static Astro pages (/compare, /docs/*, /sitemap-index.xml, /robots.txt, /llms.txt) are served from ASSETS.
  // GET /alphabet is one of those too, with a preview for its ?text=. GET /alphabet.png is the image in that preview.
  // Any other GET is answered with site/src/pages/404.astro.
  // GET /img/<name> resizes an image from the IMAGES bucket, see packages/cloudflare/images.mjs.
  async function answer(request, env, ctx) {
    const { pathname, searchParams } = new URL(request.url);
    // Docs pages that have moved. The first version of a package on npm links to /docs/core.
    const reading = request.method === 'GET' || request.method === 'HEAD';
    const [, moved, end] = reading && /^\/docs\/(core|heic|rust|go|other-languages)(\.md|\/?)$/.exec(pathname) || [];
    if (moved) {
      const destination = { core: 'responsive', heic: 'heic-raw', rust: 'cli', go: 'cli', 'other-languages': 'cli' };
      return Response.redirect(new URL(`/docs/${destination[moved]}${end || '/'}`, request.url), 301);
    }
    if (reading && /^(\/docs)?\/install\/?$/.test(pathname)) return Response.redirect(new URL('/docs', request.url), 301);
    if (reading && pathname === '/') {
      const nonce = crypto.randomUUID();
      return new Response(page(nonce, env.OPEN_FOR_TESTING === 'yes'), {
        headers: {
          'content-type': 'text/html;charset=utf-8',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src 'nonce-${nonce}'; worker-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
        },
      });
    }
    if (reading && /^\/alphabet\/?$/.test(pathname)) return alphabet.page(request, env);
    if (reading && pathname === '/alphabet.png') return alphabet.image(request, env);
    if (reading && pathname.startsWith('/img/')) {
      const response = await images.fetch(request, env, ctx);
      // Recheck the edge on each demo run without changing the shared variant or browser caching for regular URLs.
      if (response.ok && searchParams.get('demo') === '1' && isStored(pathname.slice(5, -4)) && pathname.endsWith('.jpg')) {
        response.headers.set('cache-control', 'no-store');
      }
      return response;
    }
    const asked = reading && pathname.match(/^\/examples\/(\w+)\.jpg$/)?.[1];
    if (asked && isStored(asked)) {
      const image = await fromBucket(asked, request, env, ctx);
      return image ? new Response(image, { headers: exampleHeaders }) : new Response('No such example', { status: 404 });
    }
    if (reading) {
      const missing = await env.ASSETS.fetch(new Request(new URL('/404', request.url), { method: request.method }));
      return new Response(missing.body, { status: 404, headers: missing.headers });
    }
    if (env.OPEN_FOR_TESTING !== 'yes' && !(await allowed(request, env.MICROGRAPH_KEY))) return new Response('Unauthorized', { status: 401 });
    if (env.LIMITER) {
      const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
      if (!success) return new Response('Too many requests. Wait a minute and try again.', { status: 429 });
    }
    if (request.method !== 'POST') return new Response('POST a JPEG, WebP, PNG or GIF', { status: 405 });
    const expected = Number(request.headers.get('content-length'));
    if (expected > MAX_BYTES) return new Response('Too large', { status: 413 });
    const options = readOptions(searchParams);
    if (!options) return new Response('Expected whole numbers for quality and for either size or width and height, a number for dpr, jpeg, webp or png for format, cover (with both width and height) or inside for fit, and for a crop a position such as top, bottom-left or 0.5,0.2. crop is left,top,width,height from 0 to 1 inside the image, without position=smart, and enlarge is 1 or 0', { status: 400 });
    const sample = searchParams.get('example');
    if (sample !== null && !isStored(sample) && !examples.some(([example]) => example === sample)) return new Response('No such example', { status: 404 });
    const diagnostics = {};
    const began = Date.now();
    const input = sample === null ? await readBody(request.body, MAX_BYTES, expected)
      : isStored(sample) ? await fromBucket(sample, request, env, ctx, diagnostics) : await original(sample, request, env);
    if (input === null) return sample === null ? new Response('Too large', { status: 413 }) : new Response('No such example', { status: 404 });
    const size = input.length, ready = Date.now();
    try {
      const { result, memory, reused } = await resize(input, options);
      const headers = { 'content-type': `image/${options.format}`, 'x-input-bytes': String(size), 'x-wasm-mb': String(memory) };
      headers['x-engine'] = reused ? 'WARM' : 'COLD';
      headers['x-result-cache'] = 'BYPASS';
      if (request.cf?.colo) headers['x-edge'] = request.cf.colo;
      if (diagnostics.original) headers['x-original-cache'] = diagnostics.original;
      // The resize itself can't be timed here: Cloudflare leaves computation out of its clock, even after later I/O.
      if (sample !== null) headers['server-timing'] = `image;dur=${ready - began}`;
      return new Response(result, { headers });
    } catch (e) {
      return new Response(e.message, { status: 422 });
    }
  }
}

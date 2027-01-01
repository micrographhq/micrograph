import { readBody } from './body.mjs';
import { invalidate, persistent, state } from './management.mjs';
import { lifetime, linkAllowed, acceptsWebp, checkWidths, readOptions, validImageName, variantKey } from '@micrograph/core/internal/address';

const MAX_BYTES = 25 * 1024 * 1024;
const DAY = 86400;
const YEAR = 365 * DAY;
const ORIGINAL = 'x-original-name'; // asks `cached` for an original, and never comes from a visitor
const RESIZE_HEADERS = ['server-timing', 'x-decode-cache', 'x-original-tier', 'x-original-cache', 'x-engine', 'x-wasm-mb']; // about one resize, so left out of cached results

/**
 * GET /img/<name>?width=800&format=webp: an image from an R2 or S3 bucket, resized, for use as an <img> src.
 * It needs no key, because it can only read that bucket. A replaced image can stay cached unless its
 * addresses get a new version, as in &v=2. With `signingKeyBinding`, only addresses signed with it work.
 * Originals are cached too, so another size of the same image skips the bucket.
 * `cached` does the resizing. Export it from the Worker with caching on and name that export in `entrypoint`, and
 * Cloudflare's locations then share results, and simultaneous requests for a new one wait for a single resize.
 */
export function createImages(resize, options = {}, source, samples) {
  // Left alone, these would let unsigned addresses work.
  for (const name of ['secret', 'signingKey']) {
    if (name in options) throw new TypeError(`${name} is not a setting here: use signingKeyBinding, the name of the Worker secret that holds the key`);
  }
  const {
    bucket = 'IMAGES', s3, limiter = 'IMAGE_LIMITER', path = '/img', host,
    browserTtl, edgeTtl, originalTtl = DAY, widths: askedWidths, signingKeyBinding, entrypoint,
  } = options;
  if (signingKeyBinding !== undefined && !(typeof signingKeyBinding === 'string' && signingKeyBinding)) {
    throw new TypeError('signingKeyBinding must be the name of a Worker secret');
  }
  for (const [name, value] of Object.entries({ browserTtl, edgeTtl, originalTtl })) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new RangeError(`${name} must be a whole number of seconds from 0`);
    }
  }
  if ('maxAge' in options) throw new TypeError('Replace maxAge with browserTtl, edgeTtl and originalTtl');
  const cacheResults = edgeTtl !== 0;
  function policy(ttl, version, readAt) {
    if (ttl === 0) return 'no-store';
    if (version) return `public, max-age=${ttl ?? YEAR}, immutable`;
    // Default lifetimes count from the original read. Overrides apply per layer.
    const age = Math.floor((Date.now() - readAt) / 1000);
    return `public, max-age=${ttl ?? Math.max(0, DAY - age)}`;
  }
  if (s3 !== undefined && options.bucket !== undefined) throw new TypeError('resizer needs either bucket or s3');
  if (s3 !== undefined && !source) throw new TypeError('s3 needs a storage source');
  // The demo imports this file directly for R2 and does not need the S3 SDK.
  source ??= {
    check: env => env[bucket] ? undefined : `No R2 bucket is bound as ${bucket}`,
    key: () => '',
    get: (name, env) => env[bucket].get(name),
  };
  const { private: restricted = false, maxUrlLifetime, management, persist = false } = options;
  const maximum = maxUrlLifetime === undefined ? undefined : lifetime(maxUrlLifetime);
  if ((restricted || maximum) && !signingKeyBinding) throw new TypeError('Private links require signingKeyBinding');
  if (management !== undefined && (typeof management !== 'string' || !management || management === bucket)) {
    throw new TypeError('management needs a separate R2 binding');
  }
  if (persist && (!management || !cacheResults || !signingKeyBinding)) throw new TypeError('persist requires management, signed URLs and caching');

  function store(env) {
    if (!management || !env[management] || env[management] === env[bucket]) throw Error('Missing dedicated management bucket');
    return env[management];
  }

  async function update(name, env, purge, revoke) {
    if (!validImageName(name)) throw new TypeError('Invalid image name');
    if (revoke && !signingKeyBinding) throw new TypeError('Revocation requires signed URLs');
    await invalidate(store(env), name, purge, revoke);
  }

  const widths = checkWidths(askedWidths);
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) end--;
  const base = path.slice(0, end) + '/';
  return {
    fetch, cached: { fetch: produce },
    purge: (name, env, { revoke = false } = {}) => update(name, env, true, revoke),
    revoke: (name, env) => update(name, env, false, true),
  };

  async function fetch(request, env, ctx, { prefetch = true } = {}) {
    const asked = await read(request, env);
    if (asked instanceof Response) return asked;
    const shared = cacheResults && entrypoint && ctx.exports?.[entrypoint];
    const sample = shared && samples?.accepts(asked);
    const local = sample && samples.localResult(asked, request);
    let response, hit, lookup;
    const started = Date.now();
    if (shared && !local) {
      response = await shared.fetch(sharedRequest(request), { cf: { cacheKey: asked.key } });
      hit = response.headers.get('cf-cache-status') === 'HIT';
    } else {
      const key = local ? asked.key + '&demo-result=1' : asked.key;
      response = cacheResults ? await caches.default.match(key) : undefined;
      lookup = Date.now() - started;
      hit = !!response;
      if (!hit) {
        response = await make(asked, request, env, ctx);
        if (cacheResults && response.ok) ctx.waitUntil(caches.default.put(key, response.clone()));
      }
    }
    if (!response.ok) {
      response = new Response(response.body, response);
      response.headers.set('cache-control', 'no-store');
      return response;
    }
    response = new Response(request.method === 'HEAD' ? null : response.body, response);
    const readAt = response.headers.get('x-read-at');
    response.headers.delete('x-read-at');
    if (asked.private) response.headers.set('cache-control', 'private, no-store');
    else if (browserTtl !== undefined || edgeTtl !== undefined) {
      response.headers.set('cache-control', policy(browserTtl, asked.version, readAt));
    }
    // Added after caching, where each format already has its own key.
    response.headers.set('x-result-cache', hit ? 'HIT' : 'MISS');
    if (hit) for (const name of RESIZE_HEADERS) response.headers.delete(name);
    if (sample) {
      if (prefetch && !local && request.method === 'GET') {
        samples.prefetch(asked, request, ctx, () => load(asked, env, ctx));
      }
      response.headers.set('x-result-tier', local ? 'edge' : 'shared');
      const timing = local ? 'lookup;dur=' + lookup : 'delivery;dur=' + (Date.now() - started);
      response.headers.set('server-timing', [response.headers.get('server-timing'), timing].filter(Boolean).join(', '));
    }
    if (request.cf?.colo) response.headers.set('x-edge', request.cf.colo);
    if (asked.negotiated) response.headers.set('vary', 'Accept');
    return response;
  }

  async function produce(request, env, ctx) {
    if (request.headers.has(ORIGINAL)) return fromStorage(decodeURIComponent(request.headers.get(ORIGINAL)), env);
    const asked = await read(request, env);
    const response = asked instanceof Response ? asked : await make(asked, request, env, ctx);
    if (!response.ok) response.headers.set('cache-control', 'no-store');
    return response;
  }

  // What the address asks for, or a response that says what is wrong with it.
  async function read(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(base)) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Use GET', { status: 405 });
    const problem = source.check(env);
    if (problem) return new Response(problem, { status: 500 });
    // Without its value every address would work, so a missing secret stops them all.
    // It doesn't repeat the name, in case that is the key itself.
    if (signingKeyBinding && !env[signingKeyBinding]) return new Response('No Worker secret has the name in signingKeyBinding', { status: 500 });
    // Cloudflare's cache does nothing on workers.dev, so every view there would be a new resize.
    if (host && url.hostname.endsWith('.workers.dev')) {
      url.hostname = host;
      return Response.redirect(url.href, 301);
    }
    if (signingKeyBinding && !await isSigned(url, env[signingKeyBinding])) return new Response('Bad signature', { status: 403, headers: { 'cache-control': 'no-store' } });
    let name;
    try {
      name = decodeURIComponent(url.pathname.slice(base.length));
    } catch {
      return new Response('Bad image name', { status: 400 });
    }
    if ((s3 || management) && !validImageName(name)) return new Response('No such image', { status: 404 });
    const denied = () => new Response('Invalid or expired link', { status: 403, headers: { 'cache-control': 'no-store' } });
    if (signingKeyBinding && !linkAllowed(url.searchParams, restricted, maximum)) return denied();
    const options = readOptions(url.searchParams, { widths, auto: true });
    if (!options) return new Response('Bad size, dpr, quality, format, fit, position, crop or enlarge', { status: 400 });
    const version = url.searchParams.get('v') ?? '';
    if (version.length > 100) return new Response('The version is too long', { status: 400 });
    const negotiated = options.format === 'auto';
    if (negotiated && acceptsWebp(request.headers.get('accept'))) options.format = 'webp';

    // Built from what the options mean, so extra parameters or another order can't force a new resize.
    const variant = variantKey(options);
    if (version) variant.set('v', version);
    let current;
    if (management) {
      try {
        current = await state(store(env), name);
      } catch {
        return new Response('Image state unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
      }
      if (current.revoked && (!signingKeyBinding || !linkAllowed(url.searchParams, true, maximum, current.revoked))) return denied();
      variant.set('generation', current.generation);
    }
    const origin = source.key(env);
    if (origin) variant.set('storage', origin);
    const address = `${url.origin}${base}${encodeURIComponent(name)}`;
    // An original is kept under its version, so that a new version reads the new image.
    let originalKey = `${address}?original${version && '&v=' + encodeURIComponent(version)}${origin && '&storage=' + encodeURIComponent(origin)}`;
    if (current) originalKey += '&generation=' + current.generation;
    const noStore = signingKeyBinding && (management || url.searchParams.has('exp'));
    return { name, options, version, negotiated, private: noStore, state: current, key: `${address}?${variant}`, originalKey };
  }

  // The original's bytes and when they left the bucket, or a response that says why there are none.
  async function load({ name, originalKey }, env, ctx, again) {
    const start = Date.now();
    const shared = originalTtl && entrypoint && ctx.exports?.[entrypoint];
    let response, hit;
    if (again) {
      response = await fromStorage(name, env);
    } else if (shared) {
      response = await shared.fetch(new Request(originalKey, { headers: { [ORIGINAL]: encodeURIComponent(name) } }), { cf: { cacheKey: originalKey } });
      hit = response.headers.get('cf-cache-status') === 'HIT';
    } else {
      response = originalTtl ? await caches.default.match(originalKey) : undefined;
      hit = !!response;
      response ??= await fromStorage(name, env);
    }
    if (!response.ok) return new Response(response.body, { status: response.status });
    const { headers } = response;
    const found = Date.now();
    const expected = headers.has('x-size') ? Number(headers.get('x-size')) : undefined;
    let input;
    try {
      input = await readBody(response.body, MAX_BYTES, expected);
    } catch (error) {
      if (!s3) throw error;
      return new Response('The image could not be read from storage', { status: 502 });
    }
    if (input === null) return new Response('Too large', { status: 413 });
    if (expected !== undefined && input.length !== expected) return new Response('The image could not be read from storage', { status: 502 });
    if (originalTtl && !shared && !hit && !again) ctx.waitUntil(caches.default.put(originalKey, new Response(input, { headers })));
    return { input, hit, readAt: Number(headers.get('x-read-at')), findMs: found - start, bodyMs: Date.now() - found };
  }

  async function fromStorage(name, env) {
    const refuse = (text, status) => new Response(text, { status, headers: { 'cache-control': 'no-store' } });
    let stored;
    try {
      const problem = source.check(env);
      if (problem) return refuse(problem, 500);
      stored = name && await source.get(name, env);
    } catch (error) {
      if (!s3) throw error;
      return refuse('The image could not be read from storage', 502);
    }
    if (!stored) return refuse('No such image', 404);
    if (stored.size > MAX_BYTES) {
      await stored.body.cancel();
      return refuse('Too large', 413);
    }
    const headers = { 'cache-control': originalTtl ? `public, max-age=${originalTtl}` : 'no-store', 'x-read-at': String(Date.now()) };
    if (stored.size !== undefined) headers['x-size'] = String(stored.size);
    return new Response(stored.body, { headers });
  }

  async function make(asked, request, env, ctx) {
    if (persist && asked.version) {
      const response = await persistent(store(env), asked, () => generate(asked, request, env, ctx));
      if (response.ok) response.headers.set('cache-control', policy(edgeTtl, asked.version));
      return response;
    }
    return generate(asked, request, env, ctx);
  }

  async function generate(asked, request, env, ctx) {
    const start = Date.now();
    if (env[limiter]) {
      const { success } = await env[limiter].limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
      if (!success) return new Response('Too many new sizes. Wait a minute and try again.', { status: 429 });
    }
    return convert(asked, env, ctx, false, Date.now() - start);
  }

  async function convert(asked, env, ctx, again, limitMs) {
    const options = { ...asked.options };
    const began = Date.now();
    const readOriginal = () => load(asked, env, ctx, again);
    const original = !again && samples?.accepts(asked) && ctx.exports?.[entrypoint]
      ? await samples.original(asked, ctx, readOriginal) : await readOriginal();
    if (original instanceof Response) return original;
    const { input, hit, readAt } = original;
    const loadMs = Date.now() - began;
    try {
      let inspected;
      // The best format for a browser without WebP depends on the image, so it is chosen only now.
      if (options.format === 'auto') {
        inspected = await resize(input, undefined, 'inspect');
        options.format = inspected.result.hasAlpha ? 'png' : 'jpeg';
      }
      const sample = original.tier && samples.canReuse(input, options);
      const { result, reused, memory, decoded } = await resize(input, options, sample ? 'sample' : undefined);
      const headers = {
        'x-input-bytes': String(input.length),
        'content-type': `image/${options.format}`,
        'x-read-at': String(readAt),
        'cache-control': policy(edgeTtl, asked.version, readAt),
        'access-control-allow-origin': '*', // lets other sites draw it on a canvas
        'server-timing': 'image;dur=' + loadMs,
        'x-original-cache': hit ? 'HIT' : 'MISS',
      };
      if (decoded !== undefined) headers['x-decode-cache'] = decoded ? 'HIT' : 'MISS';
      if (original.tier) {
        headers['x-original-tier'] = original.tier;
        headers['server-timing'] += ', limiter;dur=' + limitMs;
        if (original.findMs !== undefined) {
          headers['server-timing'] += `, originalLookup;dur=${original.findMs}, originalBody;dur=${original.bodyMs}`;
        }
      }
      if (reused !== undefined) headers['x-engine'] = reused && inspected?.reused !== false ? 'WARM' : 'COLD';
      if (memory !== undefined) headers['x-wasm-mb'] = String(memory);
      return new Response(result, { headers });
    } catch (e) {
      // The kept original may be a broken upload that has been replaced since.
      if (hit) return convert(asked, env, ctx, true, limitMs);
      return new Response(e.message, { status: 422 });
    }
  }
}

// Always a GET, so that a HEAD can't leave an empty result behind, with only the headers that `cached` reads.
// Others, such as Authorization, would turn the cache off.
function sharedRequest(request) {
  const headers = new Headers();
  for (const name of ['accept', 'cf-connecting-ip']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Request(request.url, { headers });
}

// signedUrls puts s last, over everything between the host and itself.
async function isSigned({ pathname, search }, secret) {
  const [, query, signature] = search.match(/^(.*)&s=([\w-]{43})$/) ?? [];
  if (!signature) return false;
  const encode = text => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(atob(signature.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  return crypto.subtle.verify('HMAC', key, bytes, encode(pathname + query));
}

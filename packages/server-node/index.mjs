import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { lifetime, linkAllowed, acceptsWebp, checkWidths, readOptions, validImageName, variantKey } from '@micrograph/core/internal/address';
import { openCache } from './cache.mjs';
import { openEngine, TOO_LARGE } from './engine.mjs';
import { bucket, folder } from './storage.mjs';
import { createTurns } from './turns.mjs';

const MAX_BYTES = 25 * 2 ** 20;
const MAX_WAIT = 10_000; // ms for a turn, when the server is busy
const MAX_CHECKS = 64; // how many kept results are compared with storage at once
const YEAR = 365 * 24 * 60 * 60;

/** An answer other than an image. */
class Refusal extends Error {
  constructor(status, text, headers) {
    super(text);
    Object.assign(this, { status, headers });
  }
}

/** Resizes images from a folder or a bucket by address: `createServer((await createImageServer({ root: 'images', public: true })).handler)`. */
export async function createImageServer({
  root, s3, signingKey, private: restricted = false, maxUrlLifetime, public: isPublic = false, path = '/img', widths, maxAge = 24 * 60 * 60,
  cache: cachePath, maxCacheBytes = 2 ** 30, threads = availableParallelism(), engine: engineName = 'auto', onError = console.error,
} = {}) {
  if (!root === !s3) throw new TypeError('createImageServer needs either root or s3');
  // Said aloud, so that a missing key can't open the server to everyone.
  const maximum = maxUrlLifetime === undefined ? undefined : lifetime(maxUrlLifetime);
  if ((restricted || maximum) && !signingKey) throw new TypeError('Private links require signingKey');
  if (!signingKey === !isPublic) throw new TypeError('createImageServer needs either a signingKey, or public: true to serve anyone');
  if (signingKey && Buffer.byteLength(signingKey) < 32) throw new RangeError('signingKey must be at least 32 bytes');
  if (!Number.isSafeInteger(maxAge) || maxAge < 0) throw new RangeError('maxAge must be a whole number of seconds from 0');
  if (!Number.isSafeInteger(maxCacheBytes) || maxCacheBytes < 1) throw new RangeError('maxCacheBytes must be a whole number from 1');
  if (!Number.isInteger(threads) || threads < 1) throw new RangeError('threads must be a whole number from 1');
  widths = checkWidths(widths);
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) end--;
  const base = path.slice(0, end) + '/';

  const storage = root ? await folder(root) : await bucket(s3);
  const cache = cachePath && await openCache(cachePath, maxCacheBytes, storage.root);
  // Part of every key in the cache, so that a new engine (the native one gives the same bytes) or another bucket doesn't get old results.
  const origin = cache && createHash('sha256').update(await readFile(fileURLToPath(import.meta.resolve('@micrograph/core/micrograph.wasm'))))
    .update(JSON.stringify(storage.id)).digest('hex');

  const engine = openEngine(threads, engineName);
  // Twice the threads, so that the next images are read while these are resized.
  const takeTurn = createTurns(threads * 2, MAX_WAIT, busy);
  const takeCheck = createTurns(MAX_CHECKS, MAX_WAIT, busy);
  const making = new Map(); // by key, so that requests for the same result wait for one resize
  return { handler, close, [Symbol.asyncDispose]: close, engine: engine.kind, nativeError: engine.nativeError };

  async function close() {
    await Promise.allSettled([...making.values()].map(({ result }) => result));
    await engine.close();
    storage.close();
  }

  /** Answers a request. `next` is Express's, and gets addresses outside `path`. */
  async function handler(request, response, next) {
    // Express takes away the start of `url` where a handler is mounted.
    const url = request.originalUrl ?? request.url;
    if (next && !url.startsWith(base)) return next();
    response.setHeader('x-content-type-options', 'nosniff');
    try {
      const { name, options, version, timed } = read(request, url);
      if (options.format === 'auto') {
        response.setHeader('vary', 'Accept');
        if (acceptsWebp(request.headers.accept)) options.format = 'webp';
      }
      const id = idOf(name, options);
      let job;
      response.once('close', () => { job.waiting--; });
      for (;;) {
        job = share(id, name, options);
        const { format, image } = await job.result;
        if (response.destroyed) return;
        const kept = image ? undefined : await cache.read(id);
        if (!image && !kept) continue; // deleted since, to make room
        response.writeHead(200, {
          'content-type': 'image/' + (kept?.format ?? format),
          'content-length': kept?.size ?? image.length,
          // A new version has a new address, so this one never changes.
          'cache-control': timed ? 'private, no-store' : !maxAge ? 'no-store' : version ? `public, max-age=${YEAR}, immutable` : `public, max-age=${maxAge}`,
          'access-control-allow-origin': '*', // lets other sites draw it on a canvas
        });
        if (image) return void response.end(image); // Node leaves the body out for a HEAD
        if (request.method === 'HEAD') await kept.file.close();
        else return await pipeline(kept.file.createReadStream({ start: kept.start }), response);
        return void response.end();
      }
    } catch (error) {
      if (response.destroyed && !(error instanceof Refusal) && error.code === 'ERR_STREAM_PREMATURE_CLOSE') return; // the visitor left
      const refusal = error instanceof Refusal ? error : new Refusal(500, 'Something went wrong');
      if (refusal !== error) onError(error);
      if (response.headersSent) return response.destroy();
      response.writeHead(refusal.status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...refusal.headers });
      response.end(refusal.message);
    }
  }

  /** What an address asks for. */
  function read({ method }, url) {
    if (!url.startsWith(base)) throw new Refusal(404, 'Not found');
    if (method !== 'GET' && method !== 'HEAD') throw new Refusal(405, 'Use GET', { allow: 'GET, HEAD' });
    if (signingKey && !isSigned(url, signingKey)) throw new Refusal(403, 'Bad signature');
    // Not read with URL, which would resolve the dots in a path before they are refused.
    const [start, ...rest] = url.split('?');
    let name;
    try {
      name = decodeURIComponent(start.slice(base.length));
    } catch {
      throw new Refusal(400, 'Bad image name');
    }
    if (!validImageName(name)) throw new Refusal(404, 'No such image');
    const query = new URLSearchParams(rest.join('?'));
    if (signingKey && !linkAllowed(query, restricted, maximum)) throw new Refusal(403, 'Invalid link lifetime');
    const options = readOptions(query, { widths, auto: true });
    if (!options) throw new Refusal(400, 'Bad size, dpr, quality, format, fit, position, crop or enlarge');
    return { name, options, version: query.get('v'), timed: signingKey && query.has('exp') };
  }

  // From what the options mean, so that extra parameters or another order can't force a new resize.
  function idOf(name, options) {
    return createHash('sha256').update(JSON.stringify([origin, name, String(variantKey(options))])).digest('hex');
  }

  /** The work for a result, shared by everyone who asks for it meanwhile. */
  function share(id, name, options) {
    let job = making.get(id);
    if (!job) {
      job = { waiting: 0 };
      making.set(id, job);
      job.result = make(id, name, options, job).finally(() => making.delete(id));
      job.result.catch(() => {});
    }
    job.waiting++;
    return job;
  }

  /** `{ format, image }`, or nothing in it when the kept result is still right. */
  async function make(id, name, options, job) {
    const tag = await cache?.tagOf(id);
    // Comparing a kept result with storage is quick, so it only waits for a resize's turn if the image was replaced.
    let done = await turn(job, tag ? takeCheck : takeTurn);
    let original;
    try {
      original = await fromStorage(() => storage.find(name, tag));
      if (!original) throw new Refusal(404, 'No such image');
      if (original.unchanged) return {};
      if (original.size > MAX_BYTES) throw new Refusal(413, 'Too large');
      if (tag) {
        done();
        done = undefined;
        done = await turn(job, takeTurn);
      }
      const result = await convert(await fromStorage(original.read), options);
      if (cache && original.tag) await cache.put(id, { tag: original.tag, ...result }).catch(onError);
      return result;
    } finally {
      original?.close?.();
      done?.();
    }
  }

  async function turn(job, take) {
    const done = await take();
    if (job.waiting) return done;
    done();
    throw new Refusal(503, 'Nobody is waiting for this image'); // they all left, as when a page is scrolled past
  }

  async function fromStorage(work) {
    try {
      return await work();
    } catch (error) {
      onError(error);
      throw new Refusal(502, 'The image could not be read from storage');
    }
  }

  async function convert(input, options) {
    try {
      return await engine.resize(input, options);
    } catch (error) {
      if (error.code) throw error; // the system's, so the image is not to blame
      throw new Refusal(error.message === TOO_LARGE ? 413 : 422, error.message);
    }
  }
}

const busy = () => new Refusal(503, 'Busy', { 'retry-after': '1' });

// signedUrls puts s last, over everything between the host and itself.
function isSigned(url, signingKey) {
  const at = url.lastIndexOf('&s=');
  const q = url.indexOf('?');
  if (at < 0 || q < 0 || q > at) return false;
  const signature = url.slice(at + 3);
  if (!/^[\w-]{43}$/.test(signature)) return false;
  const signed = url.slice(0, at);
  const wanted = createHmac('sha256', signingKey).update(signed).digest('base64url');
  return timingSafeEqual(Buffer.from(signature), Buffer.from(wanted));
}

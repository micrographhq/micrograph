const MAX_SAMPLE_BYTES = 4 * 1024 * 1024;

// Only the four public, unversioned demo originals may live in isolate memory.
// Never extend the source's one-day freshness window when filling a nearer cache.
export function sampleCache(stored, prime) {
  const names = new Set(stored.map(([name]) => name + '.jpg'));
  const memory = new Map();
  const remaining = readAt => Math.min(86400, Math.floor((Number(readAt) + 86400000 - Date.now()) / 1000));
  const localKey = key => key + '&demo-local=1';

  function keep(ctx, key, response, ttl) {
    if (!(ttl > 0)) return;
    const copy = new Response(response.body, response);
    copy.headers.set('cache-control', 'public, max-age=' + ttl);
    copy.headers.delete('age');
    ctx.waitUntil(caches.default.put(localKey(key), copy).catch(error => console.warn('Sample cache write', error.message)));
  }

  const pending = new Set();
  let primed = false;
  async function edge(key) {
    const start = Date.now();
    const local = await caches.default.match(localKey(key));
    if (!local) return null;
    const found = Date.now();
    const readAt = Number(local.headers.get('x-read-at'));
    if (!(remaining(readAt) > 0)) return null;
    const input = new Uint8Array(await local.arrayBuffer());
    return { input, readAt, hit: true,
      findMs: found - start, bodyMs: Date.now() - found, tier: 'edge' };
  }

  async function original(asked, ctx, fallback, background = false) {
    const key = asked.originalKey;
    const saved = memory.get(asked.name);
    if (saved?.key === key && remaining(saved.readAt) > 0) return { ...saved, hit: true, tier: 'memory' };

    // Only pay for a second read when the local cache stalls. Keep request-bound
    // streams in this invocation and share only completed bytes across requests.
    const local = edge(key).catch(() => null);
    let timer, value;
    try {
      value = background ? await local : await Promise.race([
        local, new Promise(resolve => { timer = setTimeout(resolve, 25); }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!value) {
      const remote = fallback().then(result => result instanceof Response ? result
        : { ...result, tier: result.hit ? 'shared' : 'bucket' });
      if (value === undefined) {
        // Timeout. A failed fallback must not discard a late local hit.
        const first = await Promise.race([local, remote.catch(() => null)]);
        value = first && !(first instanceof Response) ? first : (await local ?? await remote);
      } else {
        value = await remote;
      }
    }
    if (value instanceof Response) return value;
    const { input, readAt } = value;
    if (input.length <= MAX_SAMPLE_BYTES && remaining(readAt) > 0) {
      memory.set(asked.name, { key, input, readAt });
      if (value.tier !== 'edge') keep(ctx, key, new Response(input, { headers: { 'x-read-at': String(readAt) } }), remaining(readAt));
    }
    return value;
  }

  return {
    accepts: asked => !asked.version && names.has(asked.name),
    canReuse: (input, options) => input.length <= MAX_SAMPLE_BYTES && options.size && options.format === 'jpeg' && !options.crop,
    original,
    prefetch(asked, request, ctx, fallback) {
      const { width, height, format, size } = asked.options;
      const preview = width === 160 && height === 120 && format === 'webp';
      const demo = size === 512 && new URL(request.url).searchParams.get('demo') === '1';
      if (!(preview || demo) || pending.has(asked.name)) return;
      pending.add(asked.name);
      ctx.waitUntil(original(asked, ctx, fallback, true)
        .then(value => {
          if (primed || !prime || !value.input || value.input.length > MAX_SAMPLE_BYTES) return;
          primed = true;
          return prime(value.input);
        })
        .catch(error => console.warn('Sample prefetch', error.message))
        .finally(() => pending.delete(asked.name)));
    },
    localResult({ options }, request) {
      // The scheduled default and previews already have globally shared results.
      return options.size && new URL(request.url).searchParams.get('demo') === '1'
        && !(options.size === 512 && options.quality === 80 && options.format === 'jpeg');
    },
  };
}

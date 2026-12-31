// A dedicated R2 bucket holds one durable marker per managed name and optional
// versioned derivatives. No source bucket capability is passed to this module.
async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

export async function state(store, name) {
  const prefix = 'micrograph/' + await digest(name) + '/';
  const marker = prefix + 'state';
  const object = await store.get(marker);
  const { generation, revoked } = object ? await object.json() : { generation: 0, revoked: 0 };
  if (![generation, revoked].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid image state');
  return { prefix, marker, generation, revoked, etag: object?.etag };
}

export async function invalidate(store, name, purge, revoke) {
  // Conditional writes prevent simultaneous purges from undoing a revocation.
  for (let attempt = 0; attempt < 8; attempt++) {
    const old = await state(store, name);
    const generation = old.generation + Number(purge);
    const revoked = revoke ? Math.max(old.revoked, Math.floor(Date.now() / 1000)) : old.revoked;
    const onlyIf = old.etag ? { etagMatches: old.etag } : { etagDoesNotMatch: '*' };
    if (!await store.put(old.marker, JSON.stringify({ generation, revoked }), { onlyIf })) continue;
    if (purge) await clean(store, old.prefix + 'files/', generation);
    return;
  }
  throw Error('Concurrent image updates. Retry the operation.');
}

async function clean(store, prefix, generation) {
  let cursor;
  do {
    const page = await store.list({ prefix, cursor });
    const keys = page.objects.map(o => o.key).filter(key => Number(key.slice(prefix.length).split('/')[0]) < generation);
    if (keys.length) await store.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

// Only explicit versions are immutable. Unversioned updates retain normal cache freshness.
export async function persistent(store, asked, make) {
  const { prefix, generation } = asked.state;
  const key = prefix + 'files/' + generation + '/' + await digest(asked.key);
  const saved = await store.get(key);
  if (saved) return new Response(saved.body, { headers: JSON.parse(saved.customMetadata.headers) });
  const response = await make();
  if (!response.ok) return response;
  const headers = {};
  for (const field of ['content-type', 'cache-control', 'access-control-allow-origin', 'x-input-bytes']) {
    headers[field] = response.headers.get(field);
  }
  await store.put(key, await response.clone().arrayBuffer(), { customMetadata: { headers: JSON.stringify(headers) } });
  // A concurrent purge may have finished listing before this write.
  if ((await state(store, asked.name)).generation !== generation) await store.delete(key);
  return response;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandler } from '../worker/src/handler.js';

const wasm = new WebAssembly.Module(readFileSync('micrograph.wasm'));
const input = readFileSync('test/fixtures/scans-progressive.jpg');

function fixture(t) {
  const handler = createHandler(wasm);
  const cache = new Map();
  const pending = [];
  let reads = 0;
  globalThis.caches = { default: {
    match: async key => cache.get(key)?.clone(),
    put: async (key, response) => cache.set(key, response),
  } };
  t.after(() => { delete globalThis.caches; });
  const env = { OPEN_FOR_TESTING: 'yes', IMAGES: { async get() {
    reads++;
    const image = new Response(input);
    image.size = input.length;
    return image;
  } } };
  async function ask(path, method = 'GET', colo = 'LHR') {
    const request = new Request('https://micrograph.dev' + path, { method });
    request.cf = { colo };
    const response = await handler.fetch(request, env, { waitUntil: p => pending.push(p) });
    await Promise.all(pending.splice(0));
    return response;
  }
  return { ask, env, reads: () => reads };
}

test('fresh samples report original cache and instance reuse separately', async t => {
  const { ask, reads } = fixture(t);
  for (const [source, engine] of [['MISS', 'COLD'], ['HIT', 'WARM']]) {
    const { headers } = await ask('/?example=1', 'POST');
    assert.equal(headers.get('x-original-cache'), source);
    assert.equal(headers.get('x-engine'), engine);
    assert.equal(headers.get('x-result-cache'), 'BYPASS');
    assert.ok(Number(headers.get('x-wasm-mb')) > 0);
  }
  assert.equal(reads(), 1);
});

test('a cached result retains input size but never replays the initial engine or edge', async t => {
  const { ask, reads } = fixture(t);
  const first = await ask('/img/1.jpg');
  assert.equal(first.headers.get('x-result-cache'), 'MISS');
  assert.equal(first.headers.get('x-engine'), 'COLD');
  const hit = await ask('/img/1.jpg', 'HEAD', 'SYD');
  assert.equal(hit.headers.get('x-edge'), 'SYD');
  assert.equal(hit.headers.get('x-result-cache'), 'HIT');
  assert.equal(Number(hit.headers.get('x-input-bytes')), input.length);
  for (const name of ['x-engine', 'x-wasm-mb', 'server-timing']) assert.equal(hit.headers.get(name), null);
  assert.equal(reads(), 1);
});

test('CDN demo reaches the edge again and shares the normal public variant', async t => {
  const { ask, reads } = fixture(t);
  const page = await (await ask('/')).text();
  assert.match(page, /name="mode" value="cdn"/);
  const url = '/img/1.jpg?size=80';
  const first = await ask(url + '&demo=1');
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.headers.get('x-result-cache'), 'MISS');
  const second = await ask(url + '&demo=1');
  assert.equal(second.headers.get('x-result-cache'), 'HIT');
  assert.deepEqual(await first.arrayBuffer(), await second.arrayBuffer());
  const regular = await ask(url);
  assert.match(regular.headers.get('cache-control'), /public/);
  assert.equal(regular.headers.get('x-result-cache'), 'HIT');
  assert.equal(reads(), 1);
});

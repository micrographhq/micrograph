import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { chromium, firefox, webkit } from 'playwright';
import { load } from '../../index.mjs';

const input = readFileSync('test/fixtures/coded.jpg');
const wasm = readFileSync('micrograph.wasm');
const expected = Buffer.from((await load(wasm)).thumbnail(input, { size: 64, format: 'webp' }));

// Use the same compiled Wasm import and resizer as the Cloudflare integration.
const worker = new Miniflare({
  compatibilityDate: '2026-07-30',
  modules: [
    { type: 'ESModule', path: 'entry.mjs', contents: `
      import wasm from './micrograph.wasm';
      import { load } from './micrograph.mjs';
      import { createResizer } from './packages/cloudflare/resizer.mjs';
      const resize = createResizer(load, wasm);
      export default { async fetch(request) {
        const input = new Uint8Array(await request.arrayBuffer());
        const { result, reused } = await resize(input, { size: 64, format: 'webp' });
        return new Response(result, { headers: { 'x-reused': String(reused) } });
      } };
    ` },
    { type: 'ESModule', path: 'micrograph.mjs' },
    { type: 'ESModule', path: 'packages/cloudflare/resizer.mjs' },
    { type: 'CompiledWasm', path: 'micrograph.wasm' },
  ],
});
try {
  for (const reused of [false, true]) {
    const response = await worker.dispatchFetch('https://worker.test/', { method: 'POST', body: input });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-reused'), String(reused));
    assert(expected.equals(Buffer.from(await response.arrayBuffer())));
  }
} finally {
  await worker.dispose();
}

for (const name of process.argv.slice(2)) {
  const browser = await ({ chromium, firefox, webkit })[name].launch();
  try {
    const page = await browser.newPage();
    const files = new Map([
      ['/', ['text/html', '<!doctype html>']], ['/input', ['image/jpeg', input]],
      ['/index.mjs', ['text/javascript', readFileSync('index.mjs')]],
      ['/micrograph.mjs', ['text/javascript', readFileSync('micrograph.mjs')]],
      ['/micrograph.wasm', ['application/wasm', wasm]],
    ]);
    await page.route('**/*', route => {
      const file = files.get(new URL(route.request().url()).pathname);
      return file ? route.fulfill({ contentType: file[0], body: file[1] }) : route.abort();
    });
    await page.goto('https://micrograph.test/');
    const output = await page.evaluate(async () => {
      const { load } = await import('/index.mjs');
      const engine = await load(await WebAssembly.compileStreaming(fetch('/micrograph.wasm')));
      const bytes = new Uint8Array(await (await fetch('/input')).arrayBuffer());
      return Array.from(engine.thumbnail(bytes, { size: 64, format: 'webp' }));
    });
    assert(expected.equals(Buffer.from(output)), name);
  } finally {
    await browser.close();
  }
}

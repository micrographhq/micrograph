// Copied outside the workspace. All imports must resolve from the tarballs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { load } from '@micrograph/core';
import { thumbnail } from '@micrograph/core/node';
import { loadModerator } from '@micrograph/moderation';
import { createImageServer } from '@micrograph/server-node';

// The Cloudflare entry imports compiled Wasm, which needs a Workers loader.
import.meta.resolve('@micrograph/cloudflare');
for (const name of ['react', 'vue', 'vite']) await import('@micrograph/' + name);
const engine = await load(await readFile(new URL(import.meta.resolve('@micrograph/core/micrograph.wasm'))));
await loadModerator({
  engine,
  wasm: await readFile(new URL(import.meta.resolve('@micrograph/moderation/moderation.wasm'))),
  model: await readFile(new URL(import.meta.resolve('@micrograph/moderation/model.bin'))),
});
const input = await readFile('coded.jpg');
const options = { size: 64, format: 'webp' };
const expected = engine.thumbnail(input, options);
assert.equal(engine.inspect(expected).format, 'webp');
assert.deepEqual(await thumbnail(input, options), expected);
// Force native loading on both supported runner architectures. Auto would hide a broken addon.
const server = await createImageServer({
  root: process.cwd(), public: true, threads: 1, engine: process.platform === 'linux' ? 'native' : 'wasm',
});
await server.close();

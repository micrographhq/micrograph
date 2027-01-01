import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { load } from '../../index.mjs';
import { openEngine } from '../../packages/server-node/engine.mjs';

// Clang versions can change the binary layout. Compare observable results.
const bytes = readFileSync(process.argv[2]);
const size = brotliCompressSync(bytes).length;
console.log('Shipped Wasm, Brotli bytes', size);
assert(size < 210000, 'Wasm exceeds the 210 kB budget');
const shipped = await load(bytes);
const built = await load(readFileSync('micrograph.wasm'));
const native = openEngine(1, 'native');
try {
  for (const path of ['worker/public/examples/glasses.jpg', 'test/fixtures/scans-progressive.jpg',
    'test/fixtures/clear.webp', 'test/fixtures/clear-lossless.webp', 'test/fixtures/interlaced.gif']) {
    const input = readFileSync(path);
    for (const format of ['jpeg', 'png', 'webp']) {
      const options = { width: 320, height: 180, position: 'smart', fit: 'cover', quality: 80, format };
      const expected = Buffer.from(built.thumbnail(input, options));
      assert(expected.equals(shipped.thumbnail(input, options)), 'Stale Wasm for ' + path + ' → ' + format);
      const { image } = await native.resize({ path }, options);
      assert(expected.equals(Buffer.from(image)), 'Stale addon for ' + path + ' → ' + format);
    }
  }
} finally {
  await native.close();
}

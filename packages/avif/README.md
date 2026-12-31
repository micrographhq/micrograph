# @micrograph/avif

**Alpha.** AVIF output for [`@micrograph/core`](../../README.md), in Node, Workers and browsers. The API and the files it makes can change in any version.

It is a separate 64 KB download, so nothing changes if you don't use it.

## Use it

This package isn't on npm yet. Run this from the repository root, in Node 24.

```js
import { readFile, writeFile } from 'node:fs/promises';
import { load } from './index.mjs';
import { loadAvif } from './packages/avif/index.mjs';

const engine = await load(await readFile('./micrograph.wasm'));
const avif = await loadAvif({ engine, wasm: await readFile('./packages/avif/avif.wasm') });

await writeFile('small.avif', await avif.thumbnail(await readFile('photo.jpg'), { size: 800, quality: 60 }));
```

`thumbnail` takes the same options as the engine's, apart from `format`. Keep `avif` and use it again.

If you already have pixels, such as an `ImageData` from a canvas, encode them without the engine:

```js
const file = avif.encode({ data, width, height }, { quality: 60 });
```

## Size and speed

Measured on the 50 benchmark images at 800 px, against Micrograph's own WebP at the same `quality`:

| Quality | File size | SSIMULACRA2 score, AVIF | WebP |
| :--- | ---: | ---: | ---: |
| 60 | **25% smaller** | 64.7 | 64.3 |
| 80 | **27% smaller** | 74.3 | 74.4 |
| 92 | **26% smaller** | 84.2 | 84.2 |

Encoding takes much longer than WebP: about 0.3 seconds for an 800 px image on one thread, against 0.03 to 0.04. Do it once and keep the result.
Transparency adds a second, simpler picture to encode.

Sharp's default AVIF setting makes files 31 to 34% smaller than our WebP and takes about 1.3 seconds.

## Limits

- 8-bit colour, with colour at half size, as in JPEG and lossy WebP. No lossless mode, HDR or animation.
- At most 16384 pixels each way. A 15 megapixel image took about 10 seconds with transparency, and 90 MB.
- `encode` blocks its thread. Use a worker in a browser.
- Checked in Sharp and Chromium. Safari and Firefox haven't been tried.

## Build

`npm run build` in this folder rebuilds `avif.wasm` from `engine/`. See [Working on Micrograph](../../CONTRIBUTING.md).

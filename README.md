# Micrograph

Resize images in Node, browsers and Cloudflare Workers with one WebAssembly file.

| 2048 px JPEG | Mean time | Peak memory | Mean file size | Quality¹ |
| :--- | ---: | ---: | ---: | ---: |
| **Micrograph (native)** | **86.1 ms** |** 7.6 MiB** | **390.7 KB** | **77.3** |
| **Micrograph (wasm)** | **119.6 ms** | **37.8 MiB** | **390.7 KB** | **77.3** |
| Sharp | 186.6 ms | 62.3 MiB | 444.7 KB | 77.3 |
| Sharp + MozJPEG | 476.3 ms | 63.2 MiB | 386.6 KB | 77.2 |
| wasm-vips | 321.5 ms | 138.3 MiB | 454.1 KB | 77.3 |
| jSquash | 1,336 ms | 362.6 MiB | 418.0 KB | 78.1 |


¹ Mean SSIMULACRA2 score across 50 camera photos, higher is better. Single-threaded on Linux with Node 22.
Memory includes loading the library and resizing one photo in a fresh process.

[Full results and methodology](bench/results.md) · [Compare images](https://micrograph.dev/compare/) · [Documentation](https://micrograph.dev/docs/)

## Quick start

```sh
npm install @micrograph/core
```

In Node, `thumbnail` runs on a worker thread.

```js
import { readFile, writeFile } from 'node:fs/promises';
import { thumbnail } from '@micrograph/core/node';

const image = await readFile('photo.jpg');
const small = await thumbnail(image, { size: 800, format: 'webp', quality: 80 });
await writeFile('small.webp', small);
```

In a browser, serve `micrograph.wasm` with your site. Here `file` is a File from an upload field. Run large jobs in a Web Worker because `engine.thumbnail` is synchronous.

```js
import { load } from '@micrograph/core';

const wasm = await fetch('/micrograph.wasm').then(response => response.arrayBuffer());
const engine = await load(wasm);
const small = engine.thumbnail(new Uint8Array(await file.arrayBuffer()), { size: 800 });
```

## Guides

| Task | Documentation |
| :--- | :--- |
| Resize and crop | [Options](https://micrograph.dev/docs/options/) · [Smart cropping](https://micrograph.dev/docs/cropping/) · [BlurHash](https://micrograph.dev/docs/blurhash/) |
| Process uploads | [Uploads](https://micrograph.dev/docs/uploads/) · [Inspect images](https://micrograph.dev/docs/inspect/) · [Batches](https://micrograph.dev/docs/batches/) |
| Serve images | [Cloudflare](https://micrograph.dev/docs/cloudflare/) · [Node server](https://micrograph.dev/docs/server-node/) · [Responsive images](https://micrograph.dev/docs/responsive/) |
| Build a site | [Vite](https://micrograph.dev/docs/vite/) · [React](https://micrograph.dev/docs/react/) · [Vue](https://micrograph.dev/docs/vue/) |
| Explore other formats | [HEIC and RAW](https://micrograph.dev/docs/heic-raw/) |

## Limits

- **Input** — JPEG, WebP, PNG or GIF. **Output** — JPEG, lossy WebP or PNG. Each output side is limited to 4096 px after scaling.
- Transparent or lossless WebP and interlaced PNG need the full raster in memory. The 32 MP limit can still exceed a Worker’s memory budget.
- Damaged or unsupported images throw. After a `WebAssembly.RuntimeError`, discard the engine and load a new one.

[API reference](https://micrograph.dev/docs/api/) · [How it works](https://micrograph.dev/docs/how-it-works/) · [Contributing](CONTRIBUTING.md)

## Licence

Micrograph uses the experimental [Blood](https://blood-lang.org) compiler, pinned in [workspace.blood](workspace.blood). Micrograph will stay on 0.x until Blood has a stable release and Micrograph has passed its own readiness checks.

Micrograph is MIT licensed; see `LICENSE`. `engine/image` is MIT licensed by Anomaly; see `LICENSE-blood` and `THIRD-PARTY-NOTICES.md`.

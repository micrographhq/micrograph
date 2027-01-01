---
title: Get started
nav: Get started
description: Micrograph makes small copies of large images, quickly and in little memory. It is written in Blood (pre-alpha), as native code on most Linux servers and as one WebAssembly file in Node, browsers and Cloudflare Workers. While the internals evolve, we aim to keep the JavaScript APIs consistent across releases.
group: Start
order: 1
---

## Install

```sh
npm install @micrograph/core
```

It reads JPEG, WebP, PNG and GIF, and writes JPEG, WebP and PNG.

## Blood

Micrograph is written in [Blood](https://blood-lang.org), which is still early pre-alpha. The JavaScript and package APIs stay the same between updates.

The [Node image server](/docs/server-node/) and [Cloudflare Worker](/docs/cloudflare/) use Node and Workers for HTTPS, cryptography, and signed addresses. They leave Blood’s TLS and cryptography unused until Blood has a stable release.

## Node

```js
import { readFile, writeFile } from 'node:fs/promises';
import { thumbnail } from '@micrograph/core/node';

const image = await readFile('image.jpg');
await writeFile('small.jpg', await thumbnail(image, { size: 800 }));
```

This fits the image inside 800 x 800 pixels. It works on other threads, one for each core, so your program can carry on. Pass in many images at once and they wait their turn.

Next, see [sizes, crops and formats](/docs/options/), or [thread pools](/docs/batches/) to choose how many threads run.

## Choose a package

`@micrograph/core` holds the engine. Pick the package for what you are building:

| Package | Use it to |
| --- | --- |
| @micrograph/core | Resize images in Node, browsers or Workers (this page), [open RAW and HEIC](/docs/heic-raw/), and [show responsive images](/docs/responsive/) in any page |
| [@micrograph/vite](/docs/vite/) | Resize the images you import when your site is built |
| [@micrograph/cloudflare](/docs/cloudflare/) | Resize and sign images from R2 or S3-compatible buckets by URL |
| [@micrograph/server-node](/docs/server-node/) | Resize and sign images from a folder, S3 or R2 by URL, on your own Node server, with the native engine on most Linux machines |
| [@micrograph/react](/docs/react/) | Show responsive images in React |
| [@micrograph/vue](/docs/vue/) | Show responsive images in Vue |
| [@micrograph/moderation](/docs/moderation/) (Alpha) | Detect nudity and sexual content locally in images |

For a website, start with [how those fit together](/docs/websites/).

All are ES modules and include TypeScript types.

## Browser

Shrink an image before uploading it, so there is much less to send. With Vite:

```js
import { load } from '@micrograph/core';
import url from '@micrograph/core/micrograph.wasm?url';

const wasm = await fetch(url);
const engine = await load(await wasm.arrayBuffer());

// picker is an <input type="file">
picker.onchange = async () => {
  const image = new Uint8Array(await picker.files[0].arrayBuffer());
  const small = new Blob([engine.thumbnail(image, { size: 800 })], { type: 'image/jpeg' });
  await fetch('/upload', { method: 'POST', body: small });
};
```

- Load the engine once and reuse it. The file is about 200 KB with Brotli, or 240 KB with gzip.
- `engine.thumbnail` holds up the page while it runs. For large images, use [a Web Worker](#in-a-web-worker).
- Without a bundler, copy `micrograph.mjs` and `micrograph.wasm` from `node_modules/@micrograph/core` to your site, then import and fetch them from there.
- To accept images straight from an iPhone or a camera, add [RAW and HEIC](/docs/heic-raw/).
- The browser needs WebAssembly SIMD: Chrome 91, Firefox 89, Safari 16.4 or later.

### In a Web Worker

The page stays responsive, because the work happens on another thread:

```js
// resize-worker.js
import { load } from '@micrograph/core';
import url from '@micrograph/core/micrograph.wasm?url';

const loading = fetch(url).then(wasm => wasm.arrayBuffer()).then(wasm => load(wasm));

onmessage = async ({ data: file }) => {
  try {
    const engine = await loading;
    const image = new Uint8Array(await file.arrayBuffer());
    postMessage({ small: engine.thumbnail(image, { size: 800 }) });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
```

```js
// In the page
const worker = new Worker(new URL('./resize-worker.js', import.meta.url), { type: 'module' });

picker.onchange = () => worker.postMessage(picker.files[0]);
worker.onmessage = async ({ data: { small, error } }) => {
  if (error) return console.error(error);
  await fetch('/upload', { method: 'POST', body: new Blob([small], { type: 'image/jpeg' }) });
};
```

## Cloudflare Workers

This Worker answers a posted image with a smaller copy:

```js
import wasm from '@micrograph/core/micrograph.wasm';
import { load } from '@micrograph/core';

let engine;
export default {
  async fetch(request) {
    engine ??= await load(wasm);
    const image = new Uint8Array(await request.arrayBuffer());
    try {
      const small = engine.thumbnail(image, { size: 800 });
      return new Response(small, { headers: { 'content-type': 'image/jpeg' } });
    } catch (error) {
      // The engine stopped, so load a new one next time.
      if (error instanceof WebAssembly.RuntimeError) engine = undefined;
      return new Response('Could not resize that image', { status: 422 });
    }
  },
};
```

Resizing takes more CPU than the free plan allows, so it needs Workers Paid. To resize images stored in R2 or S3-compatible buckets by URL, use the ready-made [Cloudflare Worker](/docs/cloudflare/).

## For AI agents

[/llms.txt](/llms.txt) lists every page, and [/llms-full.txt](/llms-full.txt) holds them all in one file. Each page is also available as Markdown, such as [/docs/options.md](/docs/options.md).

---
title: API reference
nav: API reference
description: Every function in @micrograph/core, what it returns and the errors it throws.
group: Internals
order: 15
---

## @micrograph/core/node

For Node. Each function works on other threads and returns a promise.

| Function | Result |
| --- | --- |
| thumbnail(image, options) | The resized image, as a `Uint8Array` |
| variants(image, list) | An array with one result for each entry: a resized image for [options](/docs/options/), or a [BlurHash](/docs/blurhash/) for `{ format: 'blurhash' }` |
| blurhash(image, options) | A [BlurHash](/docs/blurhash/) string |
| inspect(image) | The image's [size and type](/docs/inspect/) |
| createPool(settings) | A pool with its own threads and [settings](/docs/batches/) |
| release(...images) | Nothing. [Frees images](/docs/batches/) you have finished with, at once |

A pool has the same `thumbnail`, `variants`, `blurhash` and `inspect`, and two more:

| Method | Result |
| --- | --- |
| pool.thumbnails(images, options) | An async iterator of resized images, in order |
| pool.close() | A promise that resolves once the images passed in are done and the threads have stopped |

## @micrograph/core

For browsers, Workers and anywhere else with WebAssembly. Load the engine once and keep it:

```js
import { load } from '@micrograph/core';

// The limits are optional.
const engine = await load(wasm, { maxEstimatedBytes, maxRasterPixels });
```

`wasm` is the contents of `@micrograph/core/micrograph.wasm`, or a compiled `WebAssembly.Module`. [Get started](/docs/) shows how to get it in a browser and in a Worker, and [Memory & limits](/docs/inspect/) explains the limits.

The engine's methods return their results directly, and nothing else runs on that thread until they finish:

| Method | Result |
| --- | --- |
| engine.thumbnail(image, options) | The resized image, as a `Uint8Array` |
| engine.variants(image, list) | An array with one result for each entry, as in Node |
| engine.blurhash(image, options) | A BlurHash string |
| engine.inspect(image) | The image's [size and type](/docs/inspect/) |
| engine.memoryBytes | What the engine's memory takes now, in bytes. It grows for large images and never shrinks |

`@micrograph/core` also exports `release`, which works as in Node.

`image` is the bytes of an image file as a `Uint8Array`. A Node `Buffer` is one. Your bytes are not changed. In `@micrograph/core/node` it can also be `{ path }` or `{ bytes, transfer: true }`, which [use less memory](/docs/batches/). Only `transfer` empties your bytes.

## Errors

| Error | Cause and what to do |
| --- | --- |
| TypeError | The image is not a `Uint8Array` (or `{ path }` / `{ bytes }` in Node). Wrap an `ArrayBuffer` with `new Uint8Array(buffer)` |
| Error with a `code`, such as `ENOENT` | The file at `path` could not be read |
| RangeError | An option is not valid, the image is over a memory limit you set, or the pool's queue is full |
| Error: unsupported image | Not a JPEG, WebP, PNG or GIF, or a kind of one that can't be read |
| Error: malformed image | The file is damaged or cut short |
| Error: image too large | Over the [size limits](/docs/how-it-works/) |
| Error: out of memory | There was no room for the image. Resize fewer at once |
| Error: the pool is closed | An image was passed in after `close()` |
| WebAssembly.RuntimeError | The engine stopped. Throw it away and call `load` again. A pool does this for you |

After any other error, the engine is ready for the next image.

---
title: Batching & pools
nav: Batching & pools
description: Make several sizes of one image in one call, or run Micrograph across worker threads in Node with queue and memory limits.
group: Start
order: 6
---

## Multiple variants from one image

`variants` takes a list of [options](/docs/options/) and gives the results in the same order:

```js
import { variants } from '@micrograph/core/node';

const [small, medium, large] = await variants(image, [
  { size: 400 },
  { size: 800 },
  { size: 1600 },
]);
```

This is faster than one call for each, because the image is read only once. The sizes, crops, formats and qualities can all differ. The files are the same as from separate calls.

## Worker pools in Node

Create one pool when your app starts and reuse it across requests or jobs. Each worker thread runs Micrograph’s WebAssembly engine, keeping image processing off the main thread. For a URL image server on Linux, the [Node image server](/docs/server-node/) uses the native engine instead.

Pass image bytes as a `Buffer` or `Uint8Array`. This example checks headers first, then produces a WebP preview, a smart-cropped square thumbnail, and a [BlurHash](/docs/blurhash/) in a single decode:

```js
import { createPool } from '@micrograph/core/node';

const pool = createPool({
  threads: 2,
  maxQueuedImages: 32,
  maxQueuedBytes: 64 * 2 ** 20,
  maxEstimatedBytes: 128 * 2 ** 20,
});

async function processImage(bytes) {
  const { width, height } = await pool.inspect(bytes);
  if (Math.min(width, height) < 400) {
    throw new Error('Both sides must be at least 400 pixels');
  }

  const [preview, thumbnail, hash] = await pool.variants(bytes, [
    { size: 1600, format: 'webp' },
    { width: 400, height: 400, position: 'smart', format: 'webp' },
    { format: 'blurhash' },
  ]);
  return { preview, thumbnail, hash };
}
```

The preview keeps the original proportions and fits within 1600 × 1600 pixels, the thumbnail uses a [smart crop](/docs/cropping/), and `hash` is a compact BlurHash placeholder. All three share one decode of the input image.

- **`pool.inspect(bytes)`** — Read dimensions, format and orientation from the headers without decoding. See [Inspect images](/docs/inspect/).
- **`pool.thumbnail(input, options)`** — Resize, crop or convert a single image.
- **`pool.variants(input, list)`** — Make several sizes, crops, formats and a BlurHash from one image in a single pass.
- **`pool.blurhash(input, options)`** — Generate a [BlurHash](/docs/blurhash/) string on its own.
- **`pool.thumbnails(images, options)`** — Stream through a list or iterator of images while bounding concurrency and memory.

Call `await pool.close()` when your app shuts down, or declare the pool with `await using`. To resize images on demand instead of ahead of time, use the [Node.js image server](/docs/server-node/).

## Processing many images

`pool.thumbnails` takes any list, iterator or stream of images, reads only a few at a time, and gives the results in order:

```js
import { writeFile } from 'node:fs/promises';
import { createPool } from '@micrograph/core/node';

const names = ['beach', 'forest', 'city'];
const images = names.map(name => ({ path: `${name}.jpg` }));

const pool = createPool({ threads: 2 });
try {
  let i = 0;
  for await (const small of pool.thumbnails(images, { size: 800 })) {
    await writeFile(`${names[i++]}-small.jpg`, small);
  }
} finally {
  await pool.close(); // finishes the images already passed in
}
```

One bad image stops the loop with its error. To carry on past bad images, call `pool.thumbnail` for each and catch its error.

## Pool settings

| Setting | Purpose |
| --- | --- |
| threads | How many images to resize at once. Default one for each core. Fewer use less memory |
| maxQueuedImages | How many images can wait. Default no limit. 0 accepts only what can start now |
| maxQueuedBytes | Total size of the waiting images, in bytes. A `path` counts as nothing. Default no limit |
| maxRetainedBytes | A thread above this many bytes after an image starts again with fresh memory. Default 160 MiB |
| maxEstimatedBytes | Refuses an image [expected to need more memory](/docs/inspect/#limit-memory) than this. Default no limit |
| maxRasterPixels | Refuses an image with more pixels than this if it has to be held whole. Default no limit |

In a busy server, set the queue limits so that waiting images can't fill memory. With `maxQueuedImages: 32` and `maxQueuedBytes: 64 * 2 ** 20`, work is refused once 32 images or 64 MiB are waiting, whichever comes first (about 16 four-megabyte images). The 128 MiB estimate applies to each resize. Total memory use also depends on concurrent work, queued files and results.

`thumbnail`, `variants`, `blurhash` and `inspect` from `@micrograph/core/node` share one pool with the default settings. Its threads let Node exit when your program is done, so you don't need to call `close()`.

## Queue limits and errors

Decoding can still fail after `inspect` passes, so handle errors from both calls:

| Error | Meaning |
| --- | --- |
| RangeError: resize queue is full | Queue limit reached — apply backpressure and retry later |
| Any other RangeError | The image exceeds a memory or pixel limit |
| Error: unsupported image | Not a supported JPEG, WebP, PNG or GIF |
| Error: malformed image | The file is damaged or truncated |

The [API reference](/docs/api/#errors) lists the rest.

## Reducing memory usage

Node keeps finished images in memory until it next collects garbage. To free them at once, call `release` when you have sent or saved them. They are empty afterwards:

```js
import { release, thumbnail } from '@micrograph/core/node';

const small = await thumbnail(image, { size: 800 });
release(image); // if you don't need the original again
response.end(small, () => release(small));
```

Each image is copied to its thread. Two other ways to pass one in avoid that, and work wherever a pool takes an image:

```js
import { thumbnail } from '@micrograph/core/node';

// A file on disk: the thread reads it itself
const small = await thumbnail({ path: 'beach.jpg' }, { size: 800 });

// An upload or download: hand its bytes over
const other = await thumbnail({ bytes: upload, transfer: true }, { size: 800 });
```

| Input | Peak memory |
| --- | --- |
| Bytes | about 250 MiB |
| Bytes with transfer | about 205 MiB |
| Path | about 185 MiB |

This is for 2,500 mixed images, two at a time, on 2 CPUs. The speed was the same.

- `path` is a string or a `file:` URL. Never pass one that a user wrote, because it can open any file your program can.
- After `transfer`, your bytes are empty, so don't use them again. Bytes that share a larger buffer are still copied.
- An image already in a `SharedArrayBuffer` is not copied. Don't move images into new ones to save memory: Node frees them late, and the peak nearly doubled.
- On Linux with glibc, such as Debian or Ubuntu, start Node with `MALLOC_ARENA_MAX=1` to save up to 50 MiB more.

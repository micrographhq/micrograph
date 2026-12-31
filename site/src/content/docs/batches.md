---
title: Image batching
nav: Image batching
description: Make several sizes of one image in one call, or work through a large collection without running out of memory.
group: Start
order: 5
---

## Several sizes of one image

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

## Many images in Node

A pool controls how many threads run. `pool.thumbnails` takes any list, iterator or stream of images, reads only a few at a time, and gives the results in order:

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

In a busy server, set the queue limits so that waiting images can't fill memory. When the queue is full, the call rejects with a `RangeError`, and you can answer "try again later".

Node keeps finished images in memory until it next collects garbage. To free them at once, call `release` when you have sent or saved them. They are empty afterwards:

```js
import { release, thumbnail } from '@micrograph/core/node';

const small = await thumbnail(image, { size: 800 });
release(image); // if you don't need the original again
response.end(small, () => release(small));
```

`thumbnail`, `variants`, `blurhash` and `inspect` from `@micrograph/core/node` share one pool with the default settings. Its threads let Node exit when your program is done, so you don't need to call `close()`.

## Use less memory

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

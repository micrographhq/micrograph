---
title: Inspect & limit memory
nav: Inspect & limit memory
description: Read an image's size and type without decoding it, and refuse images that need too much memory.
group: Internals
order: 13
---

## Read an image's details

`inspect` reads only the headers of the file, so it is quick:

```js
import { inspect } from '@micrograph/core/node';

const info = await inspect(image);
```

Outside Node, use `engine.inspect(image)`, which gives the result at once, on the engine you [load yourself](/docs/api).

| Field | Meaning |
| --- | --- |
| format | `'jpeg'`, `'webp'`, `'png'` or `'gif'` |
| width, height | Size as stored, before the image is turned upright |
| orientation | EXIF orientation, 1 to 8. From 5 up, width and height swap when upright |
| hasAlpha | Whether it can have transparent parts |
| progressive | Whether it is a progressive JPEG |
| fullRaster | Whether resizing has to hold the whole image in memory |

A damaged image can still pass `inspect`, and then fail when it is resized.

## Limit memory

Most images need only a few rows in memory at a time. Lossless and transparent WebP and interlaced images are held whole. When images come from other people, refuse the ones that would need too much:

```js
import { createPool } from '@micrograph/core/node';

const pool = createPool({
  maxEstimatedBytes: 64 * 2 ** 20, // any image expected to need over 64 MiB
  maxRasterPixels: 8_000_000,      // images over 8 megapixels that are held whole
});
```

Both throw a `RangeError` before any decoding. The estimate is cautious, so some images that would fit are refused. It is not a hard cap on memory. `load` takes the same two limits.

[How it works](/docs/how-it-works) lists how much memory each kind of image needs.

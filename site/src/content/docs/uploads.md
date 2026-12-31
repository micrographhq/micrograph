---
title: Processing uploads
nav: Processing uploads
description: Check an uploaded image’s dimensions and create two WebP sizes in Node with Micrograph.
group: Start
order: 1.5
---

Once your app has received a file, pass its bytes to Micrograph as a `Buffer` or `Uint8Array`. For multipart forms, use the file field’s bytes.

## Make a preview and a thumbnail

Create one pool when your app starts and reuse it across uploads. This example requires at least 400 pixels on each side so the square thumbnail can fill its frame without enlarging the image.

```js
import { createPool } from '@micrograph/core/node';

const pool = createPool({
  threads: 2,
  maxQueuedImages: 32,
  maxQueuedBytes: 64 * 2 ** 20,
  maxEstimatedBytes: 128 * 2 ** 20,
});

async function processUpload(bytes) {
  const { width, height } = await pool.inspect(bytes);
  if (Math.min(width, height) < 400) {
    throw new Error('Both sides must be at least 400 pixels');
  }

  const [preview, thumbnail] = await pool.variants(bytes, [
    { size: 1600, format: 'webp' },
    { width: 400, height: 400, position: 'smart', format: 'webp' },
  ]);
  return { preview, thumbnail };
}
```

The preview keeps the original proportions and fits within 1600 × 1600 pixels. The thumbnail uses a smart crop. Both results are WebP bytes ready for your app to store.

[Inspect](/docs/inspect/) reads the headers. You can also check `format` there if you accept only certain image types. Decoding can still fail, so handle errors from both calls:

| Error | What to tell the visitor |
| --- | --- |
| RangeError: resize queue is full | Busy, try again in a moment |
| Any other RangeError | The image is too large |
| Error: unsupported image | Use a JPEG, WebP, PNG or GIF |
| Error: malformed image | The file is damaged |

The [API reference](/docs/api/#errors) lists the rest.

Adjust the [pool settings](/docs/batches/#pool-settings) to suit your server. Uploads are refused once 32 images or 64 MiB are waiting, whichever comes first. With 4 MB images, that is about 16. The 128 MiB estimate applies to each resize. Total memory use also depends on concurrent work, queued files and results. Call `await pool.close()` when your app shuts down.

## Upload recommendations

- Check who can upload and limit incoming bytes as they arrive, before buffering the whole file.
- To reduce transfer time, [resize in the browser](/docs/#browser) first. Keep server-side checks in place.
- Convert HEIC images from iPhones [in the browser](/docs/heic-raw/#shrink-an-upload), because Node can't read them. RAW images can be [turned into JPEGs](/docs/heic-raw/#raw) in Node.
- Choose storage names in your app. Never use an uploaded filename as a filesystem path.
- If you only need the resized images, store those and discard the original. The WebP copies omit the original’s EXIF metadata, including GPS coordinates.
- To make other sizes later, when a page asks for them, use the [Node.js image server](/docs/server-node/).

See [local image moderation](/docs/moderation/) to evaluate the experimental explicit content check on uploads.

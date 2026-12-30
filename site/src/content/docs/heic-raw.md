---
title: RAW & HEIC images
nav: RAW & HEIC
description: Turn RAW images from a camera and HEIC images from an iPhone into JPEGs.
group: Start
order: 5.5
---

## Choose what to import

The engine doesn't read RAW or HEIC itself. Both come with `@micrograph/core`, and neither is loaded unless you import it:

| Import | Opens | Works in | Size |
| --- | --- | --- | --- |
| [@micrograph/core/raw](#raw) | RAW, such as DNG, CR2 and ARW | Node, browsers and Workers | 1.5 KB |
| [@micrograph/core/heic](#heic) | HEIC, as iPhones save by default | Most browsers, but not Firefox | 6 KB |

```sh
npm install @micrograph/core
```

Both turn the image into a JPEG, which you can then [resize as usual](/docs/options).

## RAW

```js
import { isRaw, rawToJpeg } from '@micrograph/core/raw';

if (isRaw(image)) image = rawToJpeg(image);
```

Cameras put a finished JPEG in their RAW files, and this finds the largest one. You get the camera's colours, without edits made since in other programs.

- It is tested with DNG files from an iPhone and a Canon, and a Canon CRW. For CR2, ARW and PEF, only the first part of real files is tested.
- It is made to read NEF, CR3, RAF, ORF and RW2 too, but is not yet tested with a camera's own JPEG from those.
- An ordinary TIFF is not RAW, and JPEG XL inside a DNG can't be read.
- Some cameras store a JPEG smaller than the image. `engine.inspect` [gives its size](/docs/inspect).

## HEIC

```js
import { heicToJpeg, isHeic } from '@micrograph/core/heic';

if (isHeic(image)) image = await heicToJpeg(image, engine);
```

HEIC files have no JPEG in them, so the engine makes one. It is up to 4096 pixels a side. For a smaller one, add the size, which is faster than resizing after:

```js
const small = await heicToJpeg(image, engine, { size: 800 });
```

- It works in Safari, and in Chrome and Edge on most devices, but not in Node or Workers. Elsewhere it throws `no HEIC decoder`. To ask for a JPEG instead, check `await canDecode(image)` first, as [below](#shrink-an-upload).
- It reads the usual iPhone images, but not 10-bit or HDR ones.
- For WebP, PNG or several sizes at once, use `await heicToPng(image)` and give the engine the result. It is large, so don't save it.

## Shrink an upload

This is the [browser example](/docs#browser) with both added:

```js
import { load } from '@micrograph/core';
import url from '@micrograph/core/micrograph.wasm?url';
import { isRaw, rawToJpeg } from '@micrograph/core/raw';
import { canDecode, heicToJpeg, isHeic } from '@micrograph/core/heic';

const wasm = await fetch(url);
const engine = await load(await wasm.arrayBuffer());

// picker is an <input type="file">
picker.onchange = async () => {
  let image = new Uint8Array(await picker.files[0].arrayBuffer());
  if (isRaw(image)) image = rawToJpeg(image);
  if (isHeic(image)) {
    if (!await canDecode(image)) return alert('This browser can’t open that image. Try a JPEG.');
    image = await heicToJpeg(image, engine);
  }
  const small = engine.thumbnail(image, { size: 800 });
  await fetch('/upload', { method: 'POST', body: new Blob([small], { type: 'image/jpeg' }) });
};
```

## Errors

| Error | Meaning |
| --- | --- |
| Error: no JPEG in the RAW file | The camera didn't store one, or the file is damaged |
| Error: no HEIC decoder | The browser or device can't decode HEIC |
| Error: unsupported image | It isn't RAW or HEIC, or is a kind that isn't read |
| Error: malformed image | The HEIC file is damaged |
| Error: image too large | The HEIC image has more than 100 megapixels |
| TypeError | The image is not a `Uint8Array`, or `heicToJpeg` has no engine |

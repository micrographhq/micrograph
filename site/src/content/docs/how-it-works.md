---
title: How it works
nav: How it works
description: Why Micrograph is fast and needs little memory, and where its limits are.
group: Internals
order: 13
---

## Streaming decode and resize

Most tools decode a whole image, then shrink it. They hold the photo in memory more than once, and a 24-megapixel image takes about 72 MB for the decoded pixels alone. Micrograph shrinks while it decodes, and holds only a few rows at a time where the format allows it.

<div class="decode-slot"></div>

It is written in [Blood](https://blood-lang.org) and compiled to native code and to WebAssembly. On most Linux servers the [Node image server](/docs/server-node/) runs the native build. See [how it compares](/compare) with other libraries.

## How each format is decoded

- **Baseline JPEG** picks the smallest decode resolution that covers the target size (1/8, 1/4, 1/2 or full), shrinks with Lanczos3 as it decodes, and writes out again without converting to RGB. Detail too fine for the result is skipped.
- **Progressive JPEG** arrives as several passes over the whole image. Only the detail the result needs is kept between passes. When shrinking to a quarter or less, final passes that add almost nothing are skipped.
- **Lossy WebP** is decoded 16 rows at a time and shrunk straight away.
- **PNG** is read and unpacked in small pieces and shrunk 8 rows at a time. **GIF** is read row by row.
- **Lossless and transparent WebP**, and **interlaced PNG**, have to be put together whole first.

JPEG output uses compression tables fitted to each image, so files are smaller at the same quality.

## Memory usage by format

The file itself is always in memory, plus a few rows. A PNG is read from it in small pieces, and other files are copied into the engine first. Some kinds need more:

| Input | Extra memory for each pixel of the original |
| --- | --- |
| Progressive JPEG | About 0.4 bytes when shrinking 4 times or more, up to 3 near full size |
| Lossless or transparent WebP | 4 to 6 bytes |
| Interlaced PNG | 4 bytes |
| Interlaced GIF | 1 byte |

CMYK, RGB and other unusual JPEGs also need more. To refuse images that need too much, [set a limit](/docs/inspect/).

## Limits

- Results are at most 4096 pixels on a side, or 2000 from the [Cloudflare Worker](/docs/cloudflare/) and [Node.js image server](/docs/server-node/).
- Lossless or transparent WebP and interlaced PNG can be up to 32 megapixels.
- A PNG can be up to 65,535 pixels on a side.
- Animated images give a still of their first frame.
- WebP output is always lossy, and GIF can't be written.
- AVIF and SVG can't be read. HEIC and camera RAW need [another import](/docs/heic-raw/).

## Using the Blood engine directly

The [source code](https://github.com/micrographhq/micrograph) is on GitHub. A program written in Blood can use the engine directly:

```sh
blood pkg add github:micrographhq/micrograph --branch main --path engine/image --name image
blood pkg add github:micrographhq/micrograph --branch main --path engine/thumb --name thumb --allow-ffi \
  --allow-callback thumb_close --allow-callback thumb_feed --allow-callback thumb_finish \
  --allow-callback thumb_inspect --allow-callback thumb_make --allow-callback thumb_open \
  --allow-callback thumb_pixels --allow-callback thumb_samples
```

Blood records the exact commit in `package.lock`, so later changes to `main` don't reach your program until you update.

This makes a WebP that fits inside 800 x 800 pixels:

```blood
pub fn small(bytes: [u8]) -> Option<Vec<Vec<u8>>> fails { image.Error } {
    thumb.make(bytes, [thumb.Request {
        width: 800, height: 800, cover: false, x: 0.5, y: 0.5, smart: false,
        area: image.jpeg.WHOLE, enlarge: false, quality: 80, margin: 100, format: .Some(.Webp),
    }])?
}
```

The result has one file for each request in the list. These functions can change between releases.

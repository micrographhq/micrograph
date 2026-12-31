---
title: Sizes & formats
nav: Sizes & formats
description: Choose the size, shape, format and quality of the result. Every way of resizing takes the same options.
group: Start
order: 2
---

## Choose a size

The examples use `thumbnail` from `@micrograph/core/node`. `engine.thumbnail` and `pool.thumbnail` take the same options.

```js
// Fits inside 800 x 800
await thumbnail(image, { size: 800 });

// 400 wide, and the height follows
await thumbnail(image, { width: 400 });

// Fills the box, cropped from the centre
await thumbnail(image, { width: 400, height: 400 });

// Keeps the top instead
await thumbnail(image, { width: 400, height: 400, position: 'top' });

// The whole image, inside the box
await thumbnail(image, { width: 400, height: 400, fit: 'inside' });

// 800 x 800 pixels, for dense screens
await thumbnail(image, { width: 400, height: 400, dpr: 2 });
```

One tall image, with the same `width` and `height`:

| `fit: 'cover'` | `position: 'top'` | `fit: 'inside'` |
| --- | --- | --- |
| ![Cropped to a square from the centre](/examples/crops/redlight-cover.webp) | ![Cropped to a square from the top](/examples/crops/redlight-top.webp) | ![The whole image, narrower than the square](/examples/crops/redlight-inside.webp) |

- Images are not enlarged unless you pass `enlarge: true`. A 300 x 200 image cropped to 400 x 400 gives 200 x 200.
- Images are turned upright first, so width and height are as you see them.

## Choose a format

```js
await thumbnail(image, { size: 800, format: 'webp', quality: 75 });
await thumbnail(image, { width: 96, height: 96, format: 'png' });
```

| Format | When to use it |
| --- | --- |
| jpeg | The default. Works everywhere. Transparent areas become white |
| webp | Websites and apps. Keeps transparency. Always lossy |
| png | Logos, icons and exact pixels. Keeps transparency, but files are larger |

## All options

| Option | Purpose |
| --- | --- |
| size | Fits the image inside a square. 1 to 4096, default 800 |
| width, height | Use in place of `size`. 1 to 4096. Both together crop to that shape |
| fit | `'cover'` (default with both sides) crops. `'inside'` keeps the whole image |
| position | The part a crop keeps: `'center'` (default), [`'smart'`](/docs/cropping/), `'top'`, `'bottom'`, `'left'`, `'right'`, a corner such as `'top-left'`, or `[x, y]` from 0 to 1 |
| crop | [A part to cut out first](/docs/cropping/), as `{ left, top, width, height }` from 0 to 1. Not with `position: 'smart'` |
| enlarge | `true` makes a small image as large as you asked. Default `false` |
| dpr | Multiplies the size for dense screens. Default 1, fractions allowed. The result is still at most 4096 |
| format | `'jpeg'` (default), `'webp'` or `'png'` |
| quality | 1 to 100, default 80. PNG ignores it |
| margin | JPEG input only. How much detail to read before shrinking, from 100 to 200. 100 (default) is fastest, and 200 keeps slightly more fine detail |

Numeric options must be whole numbers, except `dpr`, `crop` and `[x, y]` in `position`. Options that don't go together, such as `size` with `width`, throw a `RangeError` that says what to change.

## Speed or detail

A JPEG can be read at a half, a quarter or an eighth of its size, which is much quicker than reading all of it. Micrograph uses the smallest of those that is still at least as large as your result.

`margin` asks for more than that. With `margin: 200`, it reads at least twice the pixels you need across and down. Try it if fine texture, such as hair or fabric, looks soft. [How it works](/docs/how-it-works/) has the details, and [Compare](/compare/) the timings.

## What it reads

| Input | Details |
| --- | --- |
| JPEG | Baseline and progressive, including greyscale and CMYK |
| WebP | Lossy, lossless and animated (first frame) |
| PNG | Every colour type, bit depth and interlacing. 16-bit is reduced to 8 |
| GIF | First frame. GIF can't be written |
| HEIC | In browsers only, with [another import](/docs/heic-raw/#heic) |
| RAW | The JPEG the camera stored, with [another import](/docs/heic-raw/#raw) |

The format is found from the file's contents, not its name.

A colour profile other than sRGB is kept in WebP, colour PNG and colour JPEG. Greyscale and CMYK profiles are dropped. Other metadata, such as the camera and location, is not copied.

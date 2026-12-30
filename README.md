# micrograph

Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF images, as one WebAssembly file with no
imports, written in [Blood](https://blood-lang.org). It runs in Node, browsers and Cloudflare Workers.
The full documentation is at [micrograph.dev/docs](https://micrograph.dev/docs/).

Experimental: Blood is pre-alpha, so the compiler version is pinned to 0.0.24.

```sh
npm install @micrograph/core
```

In Node:

```js
import { readFile, writeFile } from 'node:fs/promises';
import { thumbnail } from '@micrograph/core/node';

const image = await readFile('image.jpg');
await writeFile('small.jpg', await thumbnail(image, { size: 800 }));
await writeFile('small.webp', await thumbnail(image, { size: 800, quality: 80, format: 'webp' }));
```

This resizes on other threads, one for each core, so the program can carry on. Pass in as many images as you like, and
they wait their turn when every thread is busy. Threads start when they are first needed, and do not keep the program
running. To choose how many there are, or to stop them, make a pool:

```js
import { createPool } from '@micrograph/core/node';

const pool = createPool({ threads: 2 });
const small = await pool.thumbnail(image, { size: 800 });
await pool.close(); // finishes the images already passed in
```

On a busy server, call `release` on a result once it is sent or saved, and on the original if you don't need it again.
Node otherwise keeps finished images until it next collects garbage:

```js
import { release, thumbnail } from '@micrograph/core/node';

const small = await thumbnail(image, { size: 800 });
release(image);
response.end(small, () => release(small)); // small is empty from here on
```

Fewer threads also take less memory. Each image is copied to its thread, so two other inputs save memory:

```js
await thumbnail({ path: 'image.jpg' }, { size: 800 }); // the thread reads the file itself
await thumbnail({ bytes: image, transfer: true }, { size: 800 }); // no copy, and image is empty afterwards
```

Use `path` for files on disk and `transfer` for uploads and downloads. Over 2,500 mixed images on 2 CPUs, `path` lowered the
peak from about 250 MiB to 185, and `transfer` to 205, at the same speed. Never pass a `path` that a user wrote. Bytes that share a larger
buffer are copied even with `transfer`. An image already in a `SharedArrayBuffer` is not copied either, but don't move
images into new ones to save memory: Node frees those late, and the peak nearly doubled.

On Linux with glibc (Debian or Ubuntu, not Alpine), starting Node with `MALLOC_ARENA_MAX=1` lowered the peak further, by up to 50 MiB.

For a busy service, bound the waiting queue and handle a rejected submission by slowing the producer:

```js
const limited = createPool({ threads: 2, maxQueuedImages: 32, maxQueuedBytes: 128 * 2 ** 20 });
```

Both queue limits default to Infinity. They exclude running jobs and count each waiting input's entire backing
buffer, even for a small view, and nothing for a `path`. A full queue rejects with a RangeError. Set `maxQueuedImages: 0` to accept only jobs
that can start immediately. After each job, a thread discards its Wasm instance above `maxRetainedBytes`
(default 160 MiB per thread). This controls retained memory, not peak usage.

Everywhere else, load the engine yourself. It takes the same options and gives the same bytes, but runs on the calling
thread, so nothing else happens there until the image is done:

```js
import { load } from '@micrograph/core';

const engine = await load(wasm); // the bytes of micrograph.wasm, or a compiled module
const small = engine.thumbnail(image, { size: 800 });
```

In a Cloudflare Worker, import the compiled module with `import wasm from '@micrograph/core/micrograph.wasm'` and
call `load(wasm)`. In a browser, serve `micrograph.wasm` with your site and pass its bytes:
`load(await (await fetch('/micrograph.wasm')).arrayBuffer())`.

### Resizing uploads

Shrink an image in the browser before uploading it, so there is much less to send. With Vite:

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

Use a Cloudflare Worker instead when images come from an app or another server, or when you must enforce the size
yourself. This one answers a posted image with a small copy:

```js
import wasm from '@micrograph/core/micrograph.wasm';
import { load } from '@micrograph/core';

let engine;
export default {
  async fetch(request) {
    engine ??= await load(wasm);
    const image = new Uint8Array(await request.arrayBuffer());
    const small = engine.thumbnail(image, { size: 800 });
    return new Response(small, { headers: { 'content-type': 'image/jpeg' } });
  },
};
```

### Multiple sizes and batches

For one source image, `variants` returns an independent byte array for each request, in request order.
Use `engine.variants(image, requests)` synchronously or submit one job to a Node pool:

```js
import { variants } from '@micrograph/core/node';

const requests = [160, 400, 800, 1600].map(size => ({ size }));
const [tiny, small, medium, large] = await variants(image, requests);
```

The image is decoded once for all of them, whatever their sizes, crops, formats and qualities, and for every input
type. Results that show the same pixels, such as a JPEG and a WebP of one size, also share most of the resizing. Each
output has the same bytes as a `thumbnail` call with the same options. All results stay in memory until the
call returns, so a long list of large sizes is split over several decodes to keep memory bounded. Requests for the
same file, such as one PNG at two qualities, are made once and copied. Engines with a finite
`maxEstimatedBytes` or `maxRasterPixels` decode once for each result. Run `node bench/series.mjs` to compare with separate calls.

For many sources, `pool.thumbnails` consumes a sync or async iterable in input order, one group of up
to `threads` images at a time. Close the pool after consuming the iterator.

```js
const pool = createPool({ threads: 2 });
try {
  for await (const bytes of pool.thumbnails(images, { size: 800 })) await save(bytes);
} finally {
  await pool.close();
}
```

### Resizing by address on Cloudflare

[`@micrograph/cloudflare`](https://micrograph.dev/docs/cloudflare/) is a Worker that resizes images from R2 or S3-compatible buckets, so a page can use them at any
size. Its README covers setting it up, choosing the format for each browser, limiting sizes and signing addresses.

```js
import { resizer } from '@micrograph/cloudflare';

export default resizer();
```

```html
<img src="https://images.example.com/img/holiday/beach.jpg?width=800&format=auto" alt="">
```

### Resizing by address on your own server

[`@micrograph/server-node`](https://micrograph.dev/docs/server-node/) does the same on Node, with images from a folder, S3 or R2:

```sh
npx @micrograph/server-node --root images --public
```

### Showing images on a page

Three smaller parts of the package never load the engine:

- `@micrograph/core/responsive` works out the `srcset`, `sizes` and other attributes of an image, for any framework or plain HTML
  ([docs](https://micrograph.dev/docs/responsive/)). The React and Vue components are built on it. It adds about 2 KB to a page.
- `@micrograph/core/blurhash` draws a BlurHash as a small blurred image, in 0.6 KB.
- `@micrograph/core/sign` signs image addresses, so that only those your site made will work. It needs Node's crypto and your key, so
  use it on a server only.

```js
import { createMicrograph } from '@micrograph/core/responsive';

const images = createMicrograph({ endpoint: 'https://images.example.com/img' });
const { sources, img } = images.getImageProps({ src: 'posts/cover.jpg', alt: 'Mountains', width: 800 });
```

### RAW and HEIC

`@micrograph/core/raw` finds the JPEG inside a camera's RAW file, in Node, browsers and Workers. `@micrograph/core/heic` turns
HEIC into JPEG with the browser's own decoder, in Safari and in Chrome and Edge on most devices. Neither is loaded unless you import it. See
[the docs](https://micrograph.dev/docs/heic-raw/).

### Sizes, shapes and formats

For high-density screens, pass `dpr` (device pixel ratio, default 1, fractions allowed):
`{ size: 400, dpr: 2 }` gives up to 800 x 800 pixels, to be shown at 400 x 400 CSS pixels.
Images are never enlarged, so a small one can come out below the requested density.

For an exact shape, pass `width` and `height` in place of `size`:

```js
engine.thumbnail(inputBytes, { width: 400, height: 400 });                  // fills the box, cropped evenly from the centre
engine.thumbnail(inputBytes, { width: 400, height: 400, position: 'top' }); // keeps the top of the image instead
engine.thumbnail(inputBytes, { width: 400, height: 400, fit: 'inside' });   // whole image, inside the box
engine.thumbnail(inputBytes, { width: 400 });                               // height follows the image's shape
```

`fit` is `'cover'` (the default when both are given) or `'inside'`. `dpr` multiplies both. An image smaller than
the box is still cropped to the box's shape, but not enlarged: 400 x 400 from a 300 x 200 image gives 200 x 200.
Width and height refer to the upright image.

`position` chooses which part a crop keeps: `'center'` (the default), `'top'`, `'bottom'`, `'left'`, `'right'` or a corner
such as `'top-left'`. For a face or another subject, give its place in the upright image as `[x, y]`, from 0 to 1 across and
down. `[0.5, 0.2]` centres the crop there, or as near as the image's edges allow. In an address, write `position=top` or
`position=0.5,0.2`.

To cut out a part you already know, such as a face box from a detector, pass `crop`. It is in fractions of the upright image, and
every other option then works as if that part were the whole image:

```js
engine.thumbnail(inputBytes, { crop: { left: 0.4, top: 0.1, width: 0.2, height: 0.3 }, width: 160, height: 160 });
```

A small box gives a small result, since images are never enlarged by default. Pass `enlarge: true` when the result has to be the size
you asked for, such as for a service with a minimum size. It adds pixels, not detail.

### Shared placeholders

Put `{ format: 'blurhash' }` in the list for `variants` to get a BlurHash of the whole source in that place, as a string:
`const [small, hash] = engine.variants(image, [{ size: 400 }, { format: 'blurhash' }])`. It takes `componentsX` and
`componentsY` too, but no size or crop. The preview shares a decode
when the batch fits. Explicit memory budgets still process each output separately.
For a cropped placeholder, use `blurhash` on the cropped result. Vite offers `placeholder: "source-blurhash"` for uncropped images and retains output-based placeholders by default. Run `node bench/shared-preview.mjs` to compare two ways to hash the source.

### Smart cropping and BlurHash

```js
import { thumbnail, blurhash } from '@micrograph/core/node';

const square = await thumbnail(inputBytes, { width: 400, height: 400, position: 'smart' });
const placeholder = await blurhash(square); // hash the actual crop
```

Use `position=smart` on a cover URL, or pass the same option to the engine or pool.
Smart cropping keeps faces in view, and otherwise favors color and detail, which can pick a busy background.
It finds most faces that look towards the camera and are at least a tenth of the image's longest side, but not
profiles. It compares patches of light and dark, with no neural network. The search takes some extra
time and memory, shared among smart crops in one variants call. The image is usually decoded only once. The default crop stays centered.

`engine.blurhash(inputBytes)` returns a string synchronously. Node and pool methods return promises.
The default 4 by 3 components produce 28 characters. Pass `{ componentsX: 3, componentsY: 3 }`
to change them (1–9 each). The hash represents the whole upright image sampled at up to 64px,
with transparency composited on white. Use a BlurHash decoder to display it.

The result fits inside `size` x `size` (times `dpr`), or the box above, is turned upright from its EXIF orientation, and keeps
a non-sRGB colour profile on WebP, colour PNG and three-channel JPEG files. Greyscale and CMYK profiles are omitted, since
the output has three channels. `margin` goes from 100 (the default) to 200 (keeps more detail before
the final resize), and only affects JPEG input.

JPEGs decode at the smallest of 1/8, 1/4, 1/2 or full resolution that covers the requested size, before the
final Lanczos3 resize.

WebP input can be lossy, lossless or animated, which gives the first frame.

GIF87a and GIF89a input produces a still of the first image on its logical canvas. The decoder stops
after the first frame, including for animated GIFs. WebP keeps transparency and JPEG composites it
on white. Ordinary GIFs stream by row. Interlaced frames need one palette index per frame pixel
and report `fullRaster: true`. GIF is input only.

PNG input can be of any colour type, bit depth or interlacing. 16-bit samples are cut to 8, an animated PNG gives
its still image, and a `gAMA` chunk is ignored.

`format` is `'jpeg'` (the default), `'webp'` or `'png'`. WebP and PNG preserve transparency.
JPEG composites transparent areas on white. PNG losslessly encodes the resampled 8-bit RGB
or RGBA pixels. It ignores quality and can use more memory and produce larger files than JPEG.
PNG, GIF and lossless WebP sources stay in RGB for PNG output. The encoder writes a still image
and does not preserve arbitrary source metadata.

```js
const icon = engine.thumbnail(inputBytes, { width: 96, height: 96, format: 'png' });
```

## Inspecting an image and limiting memory

```js
const info = engine.inspect(inputBytes);
```

`inspect` reads headers without decoding the image. It returns `format`, stored `width` and `height`,
EXIF `orientation`, `hasAlpha`, `progressive` (JPEG) and `fullRaster` (a full raster or alpha plane is needed).
Header inspection does not guarantee the entire image will decode. Node and pools have `inspect` too, as a promise.

Pass `{ maxRasterPixels: 8_000_000 }` to `load` or `createPool` to limit full-raster paths.
The library defaults to the codec limits. This is a pixel guard, not a hard memory ceiling.
Streaming paths, progressive coefficients, input buffers and concurrent requests also consume memory.
Both `load` and `createPool` accept `maxEstimatedBytes` (default Infinity). Before decoding, the engine
estimates input copies, output space, codec scratch and full-raster or progressive storage. A request above
the estimate limit fails with a RangeError. The estimate is cautious: large progressive JPEGs and big WebP outputs often need
much less, so the Cloudflare Worker sets no limit. It recycles instances above 64 MiB. Actual peak memory varies with the
codec, allocator and concurrent work. `engine.memoryBytes` is what an engine's memory takes now. It never shrinks.
TypeScript declarations are included in `index.d.mts`.

## Results

These 50-image results were measured on 28 December 2026 on a 4-core Intel Xeon Linux server (2.8 GHz) with Node 22 and Sharp 0.35.6. The sample contains 50 distinct camera models, 6 to 24 MP, from the public [metadata-extractor image collection](https://github.com/drewnoakes/metadata-extractor-images). The original local corpus was unavailable; this run reconstructs the selection and records source file hashes in `bench/photo-corpus.json` in the repository.

Resized to 2048 px, the native build is over 5x faster than Sharp with MozJPEG and uses over 85% less memory, at the same quality. Wasm, which is what `npm install` gives you, is 4x faster with 40% less memory. The native build is not on npm:

| Library | Mean per image | Peak memory | Mean JPEG | Mean score |
| --- | --- | --- | --- | --- |
| micrograph, native build | 86.1 ms | 7.6 MiB | 390.7 KB | 77.3 |
| micrograph, Wasm | 119.6 ms | 37.8 MiB | 390.7 KB | 77.3 |
| sharp | 186.6 ms | 62.3 MiB | 444.7 KB | 77.3 |
| sharp, `mozjpeg: true` | 476.3 ms | 63.2 MiB | 386.6 KB | 77.2 |
| wasm-vips | 321.5 ms | 138.3 MiB | 454.1 KB | 77.3 |
| jSquash | 1,336 ms | 362.6 MiB | 418.0 KB | 78.1 |

Sharp with MozJPEG was set to quality 80. The others were adjusted for each image until their [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2) score came within 0.25 points of it or passed it, and all 50 matched. Each library used one thread, and they took turns, for three timings of each image. Giving Sharp a thread for each core did not change its time. The lead over MozJPEG is smaller for smaller results: 3.1x native and 2.5x Wasm at 512 px.

Memory is how much a new Node process grows at its peak to load the library and resize one image. When one process resizes all 50 images, native grows 32 MiB, Wasm 74 MiB and Sharp with MozJPEG 254 MiB, or 216 MiB with the jemalloc allocator and 81 MiB when limited to one libuv thread and one memory pool.

Each image was also resized to fit within 512 × 512 at quality 80:

| Library | Mean per image | Peak memory |
| --- | --- | --- |
| micrograph, native build | 31.7 ms | 2.3 MiB |
| micrograph, Wasm | 39.2 ms | 28.8 MiB |
| micrograph, Wasm, `margin: 200` | 52.8 ms | 28.5 MiB |
| sharp (native, one thread) | 73.5 ms | 31.8 MiB |
| sharp, `mozjpeg: true` | 96.1 ms | 31.7 MiB |
| wasm-vips (one thread) | 125.4 ms | 126.7 MiB |
| jSquash (Lanczos) | 540.7 ms | 226.6 MiB |

At quality 80, the native and Wasm builds averaged 77.5 SSIMULACRA2 quality points and 37.3 KB, compared with 75.7 points and 39.1 KB for Sharp. At four concurrent workers, native Micrograph processed 113 images/s, Wasm 94 images/s and Sharp 46 images/s.

JPEG files were also compared at equal quality. The encoder quality was adjusted for each of the 50 photos until it met the [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2) score of Sharp's quality-80 output within 0.25 points or higher. All 50 photos matched.

| Library | Mean JPEG | Mean score |
| --- | --- | --- |
| micrograph, native and Wasm | 34.2 KB | 75.8 |
| sharp, `mozjpeg: true` | 35.5 KB | 75.8 |
| jSquash, default settings | 34.8 KB | 76.1 |
| sharp | 39.1 KB | 75.7 |
| wasm-vips | 38.7 KB | 75.7 |

The [comparison page](https://micrograph.dev/compare/) includes the 512 px crop, WebP and progressive JPEG results. The following synthetic-input tables are earlier measurements using an 800 px target.

Progressive JPEG was timed on synthetic images too: a 24 MP file takes ~49 ms and 17 MB of Wasm memory, against
~53 ms for the same picture as baseline.

WebP was timed less thoroughly: one synthetic image per row, resized to 800 px at quality 80. Times
for sharp are CPU time, because it decodes lossy WebP on two threads.

| Input | Output | micrograph | Wasm memory | sharp |
| --- | --- | --- | --- | --- |
| JPEG, 24 MP | JPEG | ~39 ms | 13 MB | ~65 ms |
| JPEG, 24 MP | WebP | ~85 ms | 16 MB | ~100 ms |
| Lossy WebP, 24 MP | JPEG | ~191 ms | 8 MB | ~221 ms (134 ms elapsed) |
| Lossy WebP, 24 MP | WebP | ~236 ms | 11 MB | ~255 ms (169 ms elapsed) |
| Lossless WebP, 12 MP | JPEG | ~192 ms | 72 MB | ~268 ms |
| Lossless WebP, 12 MP | WebP | ~238 ms | 72 MB | ~308 ms |

WebP is slower to read than JPEG because every pixel has to be decoded before it can be shrunk.

PNG was timed the same way, one image per row:

| Input | Output | micrograph | Wasm memory | sharp |
| --- | --- | --- | --- | --- |
| Photo, 24 MP | JPEG | ~350 ms | 4 MB (40 MB file) | ~310 ms |
| Cut-out with transparency, 12 MP | JPEG | ~125 ms | 4 MB (21 MB file) | ~210 ms |
| Interlaced photo, 12 MP | JPEG | ~210 ms | 52 MB (19 MB file) | ~280 ms |
| Screenshot, 5 MP | JPEG | ~35 ms | 4 MB (1 MB file) | ~35 ms |
| Screenshot, 5 MP | WebP | ~105 ms | 6 MB (1 MB file) | ~70 ms |

Wasm memory includes the file itself, except for PNG, which is read from your copy in small pieces. The memory was measured
again on similar images when that changed.

On nine real photos up to 800 px, WebP output was 6% smaller than sharp's at equal PSNR and 4%
larger at equal SSIM, so treat the two as equal in size (`bench/webp.mjs`).

## How it works

The common baseline JPEG path avoids a full-size raster. Each colour channel is entropy decoded, shrunk inside
the inverse DCT, resampled through a small ring of rows and re-encoded, all in YCbCr.
Coefficients the thumbnail cannot use are stepped over without being decoded.

Progressive JPEG is read scan by scan. Only the coefficients the thumbnail uses are stored, with one bit for each
of the others to say whether it is zero, which is all that stepping over them takes. When the image shrinks to a
quarter or less, the last refinement scans are skipped while what they add is under about 1.5 grey levels.

Lossy WebP is YCbCr too. Its rows are decoded 16 at a time, averaged down to at least twice the
output size and passed to the same resampler. The deblocking filter is skipped when the image shrinks
to a third or less, where it makes no measurable difference.

PNG files are copied into Wasm memory 64 KB at a time, and never whole. Non-interlaced PNG is inflated 128 KB at a time. Each batch of eight rows has its filters undone, is averaged down to at least twice
the output size and goes to the same resampler, so memory does not grow with the picture's height.

WebP output takes the same resampled planes, so nothing is converted to RGB in between.

JPEG output uses quantization tables like jpegli's in place of the 1992 standard's, and drops coefficients that cost more bits
than they are worth. Its Huffman codes are fitted to each image. Counting every block would mean coding it twice, so larger
images count one macroblock in eight, which gets most of the saving.

## Limits

- JPEG, WebP, PNG or GIF in and JPEG, WebP or PNG out, as Uint8Array. There is no lossless WebP output. Use integer size, width and height 1–4096 (also the limit after `dpr`, and for a side left out), quality 1–100 and margin 100–200.
- Progressive files hold the coefficients the thumbnail needs, about 0.4 bytes per pixel when shrunk 4 times or more
  and about 3 bytes per pixel near full size.
- CMYK, RGB-coded and split-scan files take a general path that needs more memory.
- Lossless and transparent WebP is decoded whole, at 4 to 6 bytes per pixel and at most 32 MP. Large
  files can exceed a Worker's 128 MB.
- PNG files need only a few rows. Interlaced ones are put together whole first, at 4 bytes per pixel and
  at most 32 MP. No side can be over 65,535 pixels.
- `thumbnail` throws on unsupported or damaged files. If it throws a
  `WebAssembly.RuntimeError`, discard the engine and load a new one.

## Working on Micrograph

[CONTRIBUTING.md](https://github.com/micrographhq/micrograph/blob/main/CONTRIBUTING.md) covers the repository's layout, the demo site, the command line, building and testing.

## Licences

Micrograph is MIT licensed; see `LICENSE`. `engine/image` is MIT licensed by Anomaly; see `LICENSE-blood` and `THIRD-PARTY-NOTICES.md`.

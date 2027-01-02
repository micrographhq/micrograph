# Thumbnail benchmarks

These 50-image results were measured on 2 January 2027 on a 4-core Intel Xeon Linux server (2.1 GHz) with Node 24 and Sharp 0.35.6. The sample contains 50 distinct camera models, 6 to 24 MP, from the public [metadata-extractor image collection](https://github.com/drewnoakes/metadata-extractor-images). Source file hashes are recorded in `bench/photo-corpus.json` in the repository.

Resized to 2048 px, the native build is over 5x faster than Sharp with MozJPEG and uses over 85% less memory, at the same quality. Wasm, which is what `npm install` gives you, is 4x faster with 60% less memory. The native build is not on npm:

| Library | Mean per image | Peak memory | Mean JPEG | Mean score |
| --- | --- | --- | --- | --- |
| micrograph, native build | 82.0 ms | 8.3 MiB | 390.7 KB | 77.3 |
| micrograph, Wasm | 103.6 ms | 23.1 MiB | 390.7 KB | 77.3 |
| sharp | 150.3 ms | 58.0 MiB | 444.7 KB | 77.3 |
| sharp, `mozjpeg: true` | 416.0 ms | 58.9 MiB | 386.6 KB | 77.2 |
| wasm-vips | 302.1 ms | 148.4 MiB | 454.1 KB | 77.3 |
| jSquash | 1,155 ms | 364.5 MiB | 418.0 KB | 78.1 |

Sharp with MozJPEG was set to quality 80. The others were adjusted for each image until their [SSIMULACRA2](https://github.com/cloudinary/ssimulacra2) score came within 0.25 points of it or passed it, and all 50 matched. Those qualities were found on 28 December 2026 and reused, because every library still writes files of the same size. Each library used one thread, and they took turns, for three to five timings of each image. Giving Sharp a thread for each core did not change its time. The lead over MozJPEG is smaller for smaller results: 3.4x native and 2.3x Wasm at 512 px.

Memory is how much a new Node process grows at its peak to load the library and resize one image. When one process resizes all 50 images, native grows 40 MiB, Wasm 69 MiB and Sharp with MozJPEG 244 MiB, or 197 MiB with the jemalloc allocator and 101 MiB when limited to one libuv thread and one memory pool.

Each image was also resized to fit within 512 × 512 at quality 80:

| Library | Mean per image | Peak memory |
| --- | --- | --- |
| micrograph, native build | 30.5 ms | 2.9 MiB |
| micrograph, Wasm | 39.5 ms | 17.9 MiB |
| micrograph, Wasm, `margin: 200` | 55.4 ms | 17.8 MiB |
| sharp (native, one thread) | 66.0 ms | 27.6 MiB |
| sharp, `mozjpeg: true` | 87.2 ms | 27.6 MiB |
| wasm-vips (one thread) | 120.4 ms | 134.8 MiB |
| jSquash (Lanczos) | 493.2 ms | 229.7 MiB |

At quality 80, the native and Wasm builds averaged 77.5 SSIMULACRA2 quality points and 37.3 KB, compared with 75.7 points and 39.1 KB for Sharp. At four concurrent workers, native Micrograph processed 108 images/s, Wasm 94 images/s and Sharp 53 images/s.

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

---
title: Command line & Blood
nav: Command line & Blood
description: Build Micrograph as a Linux program, or use the engine from a Blood project. Most people don't need either.
group: Internals
order: 15
---

Both need the source code, which isn't public yet. These steps are for when it is.

## Linux program

Build it from a copy of the repository. You need Linux, Blood 0.0.24, Clang 16 or later and a C11 compiler.

```sh
npm run build:native
out/micrograph input.jpg result.webp --size 800 --quality 80
out/micrograph input.jpg --sizes 160,400,800,1600
```

| Option | Purpose |
| --- | --- |
| `--size` | Fits the image inside a square. 1 to 4096, default 800 |
| `--sizes` | Up to eight sizes in one run, in place of `--size` |
| `--quality` | 1 to 100, default 80 |

- The output's extension chooses the format: `.jpg`, `.jpeg`, `.webp` or `.png`.
- `--sizes` adds each size to the name, as in `input-160.jpg`. Give an output name too to change the name and format.
- Existing files are never overwritten.
- Keep `libmicrograph.so` in the same folder as the program.

## From Blood

Blood has no package registry, so add the engine from a Git tag of the repository. Put the tag in place of `<tag>`:

```sh
blood pkg add github:micrographhq/micrograph@<tag> --path engine/thumb --name thumb --allow-ffi \
  --allow-callback thumb_inspect --allow-callback thumb_make --allow-callback thumb_pixels
blood pkg lock
```

Then resize the bytes of an image:

```blood
thumb.make(mut bytes.slice_mut(0, bytes.len()),
  image.jpeg.Fit { width: 800, height: 800, cover: false, x: 0.5, y: 0.5 }, 80, 100, true)
```

The last three values are the quality, the margin, and `true` for WebP or `false` for JPEG.

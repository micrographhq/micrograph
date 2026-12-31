---
title: CLI
nav: CLI
description: Build Micrograph as a native command-line program for Linux or macOS.
group: Internals
order: 16
---

## Build it

Build it from the [source code](https://github.com/micrographhq/micrograph), on Linux or macOS. You need Node, [Blood](https://blood-lang.org) 0.0.28, Clang 16 or later and a C11 compiler.

```sh
git clone https://github.com/micrographhq/micrograph
cd micrograph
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
- Keep `libmicrograph.so`, or `libmicrograph.dylib` on macOS, in the same folder as the program.

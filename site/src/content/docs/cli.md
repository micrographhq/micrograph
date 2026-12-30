---
title: CLI
nav: CLI
description: Build Micrograph as a native Linux command-line program from source.
group: Internals
order: 16
---

Building the CLI requires the source code, which isn't public yet. These steps are for when it is.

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

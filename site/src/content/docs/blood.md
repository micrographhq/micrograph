---
title: Building with Blood
nav: Blood
description: Build the native CLI and shared library from the Micrograph source.
group: Internals
order: 15
---

Micrograph’s image engine is written in [Blood](https://blood-lang.org/). The [CLI](/docs/cli) is a small C program that calls the engine through its C interface.

## Build the CLI

Building requires access to the [source repository](https://github.com/micrographhq/micrograph). On Linux or macOS, install Blood 0.0.24, Clang 16 or later and a C11 compiler. From the repository root, run

```sh
sh native/build.sh
out/micrograph input.jpg result.webp --size 800
```

The script builds the engine with `blood build thumb --emit cdylib --opt 3` and links the CLI against it. Keep `out/micrograph` beside `libmicrograph.so` on Linux or `libmicrograph.dylib` on macOS.

## Check the build

With Node installed, run `node native/parity.mjs` from the repository root to compare native output with the bundled WebAssembly engine.

## Engine interface

The native entry points live in `engine/thumb/thumb.blood`. See `native/micrograph.c` for how the CLI calls `thumb_pixels` and `thumb_make`. These interfaces are internal and can change between releases. Keep the caller and engine on the same revision.

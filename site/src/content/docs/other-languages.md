---
title: Other languages
nav: Other languages
description: Using the native command line or WebAssembly from Rust, Go and other languages.
group: Other languages
order: 12.3
---

For server-side jobs, you can call the native Micrograph CLI from any language that can run a process. The [native build script](https://github.com/micrographhq/micrograph/blob/main/native/build.sh) builds `out/micrograph` and its shared library from source. Keep them together when you deploy.

If your environment doesn’t support native binaries, the `@micrograph/core` package includes `micrograph.wasm`, a standalone WebAssembly module with no imports. You can run it in any compatible runtime with WebAssembly SIMD support. Examples include [Wasmtime](https://wasmtime.dev/) for Rust and [wazero](https://wazero.io/) for Go.

Micrograph has no official Rust or Go bindings yet. The module’s internal functions can change between releases. If you call them directly, pin the package version and test your integration before upgrading.

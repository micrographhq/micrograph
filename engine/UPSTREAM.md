# Maintaining the Blood image package

The image library started with Anomaly's Blood package at v0.0.22. It was imported without the upstream
tests and with JPEG parser changes, before this repository's first commit, so the import is not in its history.

The code follows v0.0.23 (upstream commit f3fc22c). The whole upstream change to `pkg/image` between the
two releases was applied, apart from tests and the package README.

The pinned compiler is v0.0.24 (upstream commit 41b020d). Nothing in its `pkg/image` needed porting: it fixes BMP, a
PNG buffer hint and 4:4:4 JPEG rounding in code that is not here, and otherwise only merges duplicated helpers.

`engine/image` then dropped everything that Micrograph does not call: the other formats, the general encoders and
resamplers, and Blood's own API for them. Keep it that way: `blood lint --dead` must report nothing.

## Local changes to preserve

- JPEG parser tolerances for two kinds of slightly invalid file, thumbnail transforms and progressive scan handling
- PNG streaming inflation, row filtering, transparency and resampling
- WebP thumbnail decoding, VP8 output, and accepting WebP files whose alpha flag disagrees with their contents
- One resampler and one JPEG encoder, in `jpeg/thumb.blood`, for every input
- JPEG quantization tables and dead zone, and Huffman codes fitted to each picture, in `jpeg/encode.blood` and `jpeg/encode/`
- The separate thumb package's C exports, EXIF orientation and ICC handling

## Updating

1. Check out the upstream release in a separate directory. Record its exact commit, compiler
   version and notice changes. Compare the upstream image package between releases.
2. Review the local delta by comparing `engine/image` with `pkg/image` in the upstream release named above. Upstream patches do not apply cleanly,
   so port the fixes to code that is still here by hand.
   Preserve the original license and update third-party notices with the imports.
3. Build both Wasm artifacts using the same compiler. Run `npm run verify` and compare native
   and Wasm output with `npm run build:native && npm run test:native` on Linux.
4. Run the quality, variant and fuzz suites with the external inputs documented in the README.
   Compare warm latency and memory on the same machine with the same input hashes.
5. Commit source and the corresponding binaries together. Record any changed tolerances, compiler
   version or benchmark configuration in the review.

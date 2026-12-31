# Maintaining the Blood image package

The image library started with Anomaly's Blood package at v0.0.22. It was imported without the upstream
tests and with JPEG parser changes, before this repository's first commit, so the import is not in its history.

The code follows v0.0.23 (upstream commit f3fc22c). The whole upstream change to `pkg/image` between the
two releases was applied, apart from tests and the package README.

The compiler and server dependencies are pinned to [v0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28)
(source tag `c3b7430d145ebedb7248e0b92a86780d14c8c211`). The vendored image library has a separate history.
The 0.0.24–0.0.28 comparison includes new TIFF and TGA codecs, PNG changes and JPEG and VP8
optimizations. This compiler update does not import those codecs or replace the local streaming paths.
Blood's MIT licence is unchanged. The FDLIBM notices follow 0.0.28.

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
3. Build all three Wasm artifacts using the same compiler. Run `npm run verify` and compare native
   and Wasm output with `npm run build:native && npm run test:native` on Linux.
4. Run the quality, variant and fuzz suites with the external inputs documented in CONTRIBUTING.md.
   Compare warm latency and memory on the same machine with the same input hashes.
5. Commit source and the corresponding binaries together. Record any changed tolerances, compiler
   version or benchmark configuration in the review.

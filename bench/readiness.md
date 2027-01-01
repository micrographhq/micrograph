# Readiness while Micrograph stays on 0.x

A stable Blood release is a prerequisite for Micrograph 1.0, including a 1.0 release candidate. It does not trigger an automatic release. Confirm an explicit upstream stability statement for the pinned compiler, record the evidence in `scripts/release-policy.mjs`, rebuild every target and repeat the checks below. The empty approval set currently blocks 1.x in CI and the core prepublish check. Continue shipping improvements as 0.x.

## JPEG baseline

Run `npm run baseline` with the native benchmark prerequisites in [CONTRIBUTING.md](../CONTRIBUTING.md). The first run downloads the pinned 50-camera corpus. All inputs are hash checked. Open `out/bench/baseline.html` and save the adjacent JSON before changing the engine. Repeat on the same idle machine and run

```sh
node bench/budgets.mjs before.json out/bench/baseline.json
```

The initial comparison flags over 5% growth in median latency, p95 or peak RSS increase, over 1% growth in gzip Wasm or mean JPEG bytes, and individual losses above 0.2 SSIMULACRA2 points or 0.01 detail. Any byte mismatch between native and Wasm stops the run. Repeat timing failures to distinguish noise. This comparison is opt-in. Keep the existing quick, quality and equal-quality comparisons for engine changes.

On 642cc78, Node 24.22.3, Linux x64, Xeon Platinum 8573C, Sharp 0.35.6, quality 80, the 100 cases matched byte for byte. Wasm compressed to 247,031 bytes with gzip level 9.

| Edge | Native median / p95 ms | Wasm median / p95 ms | Mean bytes | Mean SSIMULACRA2 | Mean PSNR dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 512 | 40.1 / 69.6 | 50.1 / 89.4 | 37,325 | 77.25 | 34.64 |
| 2048 | 92.6 / 133.9 | 137.1 / 189.0 | 422,849 | 79.40 | 37.75 |

Each photo has three warm timings per runtime. Percentiles use each photo's median. Peak RSS growth is measured after loading inputs. Sharp's full-resolution decode and resize supplies the reference. The larger comparison samples four patches where dimensions permit. Scores at fixed quality do not establish equivalent-quality file size across codecs.

Investigate 16.jpg at 512 px and 19.jpg at 2048 px first. These had the lowest perceptual scores at their sizes. Check the reference and crops visually before changing the encoder. Extend coverage to transparency, text, colour profiles, phone images, cold starts and concurrency. Measure ARM64 independently.

## HEIC feasibility

The existing browser path uses WebCodecs and already has a tile-row writer in `heic/index.mjs`. The optional Node probe tests a full-frame Wasm decoder with a diagnostic Sharp PNG bridge. It adds no dependency to Micrograph. Run on trusted test files only.

```sh
npm install --prefix out/heic-probe --ignore-scripts libheif-js@1.23.7
node bench/heic-probe.mjs out/heic-probe/node_modules/libheif-js test/fixtures/heic/lookout.heic
```

For the 12 MP samples, use the same command once per file from [the pinned HEIC directory](https://github.com/drewnoakes/metadata-extractor-images/tree/4d16baa6cd26d20be0df1a8617550df566c39bd1/heic). Each has 48 tiles. The decoder bundle alone is 718,710 bytes gzipped.

| Input | Decode ms | Decode RSS growth MiB | Full probe RSS growth MiB | JPEG dimensions |
| --- | ---: | ---: | ---: | --- |
| IMG_1034.heic | 1354 | 140 | 202 | 512 × 384 |
| IMG_2927.HEIC | 1004 | 133 | 195 | 384 × 512 |
| IMG_2928.HEIC | 2007 | 142 | 203 | 384 × 512 |
| IMG_2929.HEIC | 1487 | 136 | 199 | 384 × 512 |

These are single-process feasibility observations per file. The decode column includes display into RGBA and excludes module startup. The full probe includes PNG conversion, engine loading and resizing. Node RSS does not predict exact Worker memory. The output dimensions passed a smoke check. Colour accuracy, orientation transforms, HDR and device coverage remain open.

Keep the browser path. Do not ship the full-frame bridge. Prototype bounded tile decoding into the existing writer and compare pixels against a trusted reference before deciding whether a Blood implementation is worthwhile. Test in an actual Worker with memory headroom. Review [libheif-js](https://github.com/catdad-experiments/libheif-js) LGPL-3.0 distribution obligations, bundled dependencies and HEVC patent licensing separately before distributing any decoder.

## Production checks

Before declaring readiness, validate private delivery against live R2 with simultaneous revocation and cache fills, measure concurrent workloads, repeat malformed-image tests, review dependencies and licences, and document API compatibility. Keep new format and integration work outside this scope.

## WebP regression check

Save the current engine before rebuilding, then run both modules in one process on an idle machine.

```sh
mkdir -p out
git show origin/main:micrograph.wasm > out/before.wasm
npm run build
node bench/webp-speed.mjs out/before.wasm micrograph.wasm 7
```

The inputs come from the bundled photos. Sharp prepares them outside the timed section. Each row uses fresh engine instances, warms both, alternates their order and reports median elapsed and process CPU milliseconds. Memory is the final size of each Wasm linear memory in MiB, including the input and allocator overhead. It does not measure total Node RSS.

The check requires identical output bytes and a candidate below 210,000 Brotli bytes. Repeat warnings above 5% on an idle machine before treating them as regressions. The JPEG control helps identify machine noise. For stage timings, run `npm run stages -- lossy.webp` with the pinned compiler. That profiling build retains symbols and may have different inlining from the shipped binary.

---
title: Changelog
nav: Changelog
description: What changed in each release, and what to update in your code.
group: Internals
order: 17
---

While versions start with 0, a new middle number, such as 0.5 to 0.6, can break existing code.

## 0.7.2: crop and enlarge in addresses

`@micrograph/core` 0.7.2, `cloudflare` 0.5.1 and `server-node` 0.2.3.

- Image addresses take [`crop` and `enlarge`](/docs/cloudflare/#address-options), as in `?crop=0.2,0.1,0.4,0.4&width=400&height=400&enlarge=1`. Both were ignored before.
- `micrographProvider` and `signedUrls` write them, from the same `crop` and `enlarge` as `thumbnail`.

## 0.7.1: S3 on Cloudflare

`@micrograph/cloudflare` 0.5.0, `core` 0.7.1 and `server-node` 0.2.2.

- The Cloudflare Worker can read images from Amazon S3 and other S3-compatible buckets, with [`resizer({ s3 })`](/docs/cloudflare/#amazon-s3-and-other-s3-compatible-buckets). R2 works as before.
- In `@micrograph/cloudflare`, `maxAge: 0` now turns off all caching, including for originals and addresses with a version. A `maxAge` that isn't a whole number from 0 is now an error.
- `core` and `server-node` only changed inside, to share the S3 code.

## 0.7.0: one main package

`@micrograph/core` 0.7.0, `cloudflare` 0.4.0, and 0.2.1 of `react`, `vue`, `vite` and `server-node`.

`@micrograph/image` is now `@micrograph/core`, and it includes what `@micrograph/responsive`, `raw` and `heic` did. You still load only what you import.

**Change in your code**

| Before | Now |
| --- | --- |
| `@micrograph/image` | `@micrograph/core` |
| `@micrograph/image/node` | `@micrograph/core/node` |
| `@micrograph/image/micrograph.wasm` | `@micrograph/core/micrograph.wasm` |
| `@micrograph/responsive` | `@micrograph/core/responsive` |
| `@micrograph/responsive/blurhash` | `@micrograph/core/blurhash` |
| `@micrograph/raw` | `@micrograph/core/raw` |
| `@micrograph/heic` | `@micrograph/core/heic` |
| `signedProvider` from `@micrograph/responsive/sign` | `signedUrls` from `@micrograph/core/sign` |
| `resizer({ secret })` in `@micrograph/cloudflare` | `resizer({ signingKeyBinding })`. The old name is now an error |

Then run `npm uninstall @micrograph/image @micrograph/responsive @micrograph/raw @micrograph/heic`. Addresses that are already signed still work.

## 30 December 2026: Node image server

`@micrograph/server-node` 0.2.0, `cloudflare` 0.3.0 and `responsive` 0.2.1.

- First release of [`@micrograph/server-node`](/docs/server-node/), an image server for Node, with the engine as native code for Linux.
- `signedProvider` moved from `@micrograph/cloudflare/sign` to `@micrograph/responsive/sign`, and its `key` is now `signingKey`. Addresses that are already signed still work.
- In `@micrograph/cloudflare`, `maxAge: 0` now also applies to addresses with a version.

## 30 December 2026: 0.6.0

`@micrograph/image` 0.6.0, `raw` 0.1.1, and 0.2.0 of every other package.

**Change in your code**

| Before | Now |
| --- | --- |
| `variantsWithBlurhash(image, list)` | `variants(image, [...list, { format: 'blurhash' }])` |
| `engine.memory` | `engine.memoryBytes` |
| `maxQueue` | `maxQueuedImages` |
| `maxWorkerMemory` | `maxRetainedBytes` |

- `cropPoint` is no longer exported.
- `widths` in the React, Vue and responsive packages now lists the only widths to ask for. Add the sizes of small images, such as 80 and 160 for an avatar.

**New**

- `inspect` works from `@micrograph/image/node` and on pools.
- `heicToJpeg` turns a HEIC image into a JPEG in one step.
- Pools take `maxRasterPixels`.

**Better**

- The engine is a quarter smaller to download, about 200 KB with Brotli.
- Large smart crops need less memory.
- `rawToJpeg` no longer keeps the whole RAW file in memory in Node.

## 29 December 2026

- `@micrograph/image` 0.5.1 added [`crop`](/docs/cropping/) and `enlarge`, and 0.5.2 lets the HEIC package pass images straight to the engine.
- First releases of `@micrograph/raw` and `@micrograph/heic`.
- `@micrograph/image` 0.5.0 replaced `micrograph-image`. It added GIF input, PNG output, smart crops, BlurHash, `variants` and pools that read files themselves.
- First releases of `@micrograph/vite`, `react`, `vue`, `cloudflare` and `responsive`.

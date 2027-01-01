# @micrograph/moderation

**Alpha.** Local detection of nudity and sexual content in images. It works well as a first pass, but needs more testing. The API, the model and its scores can change in any version.

| Metric | Initial PR | Optimized |
| :--- | ---: | ---: |
| Model | 1.98 MB | 1.98 MB |
| Moderation Wasm | 85.9 KB | **42.7 KB** |
| Core + moderation Wasm | 687.1 KB | **681.0 KB** |

The optimized build passes raw pixels directly to the model and reuses inference buffers.

> [!WARNING]
> **Explicit content recall is unknown.** Keep existing review in place until you measure missed images on labelled data.

## Install and use

This **Alpha** package requires a matching `@micrograph/core` build and Web Crypto (Node 24+ or a modern browser).

```sh
npm install @micrograph/core @micrograph/moderation@alpha
```

```js
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { load } from '@micrograph/core';
import { loadModerator } from '@micrograph/moderation';

const require = createRequire(import.meta.url);

const moderator = await loadModerator({
  engine: await load(await readFile(require.resolve('@micrograph/core/micrograph.wasm'))),
  wasm: await readFile(require.resolve('@micrograph/moderation/moderation.wasm')),
  model: await readFile(require.resolve('@micrograph/moderation/model.bin')),
});

console.log(moderator.check(await readFile('upload.jpg')));
```

| Score | Default verdict |
| :--- | :--- |
| Below 0.2 | `clear` |
| 0.2 through 0.8 | `unsure` |
| Above 0.8 | `explicit` |

Detected animations return `unsure` because only the first frame is scored. Treat errors as uncertain and enforce review on the server.

## Accuracy

Only ordinary images have been tested, 1,000 of them from ImageNet. This version is compared with
[Marqo's original](https://huggingface.co/Marqo/nsfw-image-detection-384):

| Metric | Original | This version |
| :--- | ---: | ---: |
| Model | 22.4 MB | **2.0 MB** |
| Ordinary images scored over 0.5 | 7 | 8, of which 6 are the same |

With the default limits, 970 were `clear`, 28 `unsure` and 2 `explicit`. The two versions' scores differ by 0.013 on average.

Marqo says the original is right 98.56% of the time on its own 220,000 images. That figure isn't ours, and it isn't for this version.

Some ordinary images will be flagged, so don't delete images or ban people on the score alone. The model looks for nudity
and sexual content only, not violence, hate or anything illegal.

## Evaluate

```sh
node packages/moderation/bench.mjs /path/to/labels.json
```

Compare miss rate and latency across merge settings. Without a manifest, the benchmark checks five ordinary images only.

Use a JSON array such as `[{"file":"a.jpg","label":"ordinary"},{"file":"b.jpg","label":"explicit"}]`. Paths are relative to the manifest.

[Browser worker](worker.mjs) · [Original Marqo model](https://huggingface.co/Marqo/nsfw-image-detection-384)

## Build

From the repository root with the pinned Blood compiler and Clang 16 or later, run `npm install && npm run build && npm --prefix packages/moderation run build`. The model conversion scripts are unavailable.

## Licence

The code is MIT. The model is Marqo's, changed, under the [Apache License 2.0](LICENSE-APACHE). See the
[third-party notices](THIRD-PARTY-NOTICES.md).

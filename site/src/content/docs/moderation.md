---
title: Image moderation (Alpha)
nav: Moderation
description: Alpha package for local detection of nudity and sexual content in images using WebAssembly. The API, model and scores can change in any version.
group: Integrations
order: 12.5
hidden: true
---

**Alpha.** `@micrograph/moderation` detects nudity and sexual content only (not violence, hate or other categories) locally in Node and browsers. It works well as a first pass, but needs more testing. Because it is in alpha, the API, the model and its scores can change in any version.

> **Explicit content recall is unknown.** Keep existing review in place until you measure missed images on labelled data.

## Install

Requires a matching `@micrograph/core` build and Web Crypto (Node 24+ or a modern browser).

```sh
npm install @micrograph/core @micrograph/moderation@alpha
```

## Node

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

| Metric | Size |
| --- | ---: |
| Model (`model.bin`) | 1.98 MB |
| Moderation Wasm (`moderation.wasm`) | 42.7 KB |
| Core + moderation Wasm | 681.0 KB |

## Browser

Serve `micrograph.wasm`, `moderation.wasm` and `model.bin` from your site, then load them with WebAssembly streaming:

```js
import { load } from '@micrograph/core';
import { loadModerator } from '@micrograph/moderation';

const [engineWasm, modWasm, model] = await Promise.all([
  fetch('/micrograph.wasm').then((r) => WebAssembly.compileStreaming(r)),
  fetch('/moderation.wasm').then((r) => WebAssembly.compileStreaming(r)),
  fetch('/model.bin').then((r) => r.arrayBuffer()),
]);

const moderator = await loadModerator({
  engine: await load(engineWasm),
  wasm: modWasm,
  model,
});

// input is a Uint8Array, e.g. from a file picker
const result = moderator.check(input);
```

## Verdicts

| Score | Default verdict |
| --- | --- |
| Below 0.2 | `clear` |
| 0.2 through 0.8 | `unsure` |
| Above 0.8 | `explicit` |

Detected animations return `unsure` because only the first frame is scored. Treat errors as uncertain and enforce review on the server.

You can pass `{ clear, explicit, merges, retry }` to `moderator.check(input, options)`. Setting `retry: true` rechecks uncertain still images without token merging.

## Accuracy and limits

Only ordinary images have been tested, 1,000 of them from ImageNet, compared with [Marqo's original](https://huggingface.co/Marqo/nsfw-image-detection-384):

| Metric | Original | This version |
| --- | ---: | ---: |
| Model | 22.4 MB | **2.0 MB** |
| Ordinary images scored over 0.5 | 7 | 8, of which 6 are the same |

With the default limits, 970 were `clear`, 28 `unsure` and 2 `explicit`. The two versions' scores differ by 0.013 on average.

Marqo says the original is right 98.56% of the time on its own 220,000 images. That figure isn't ours, and it isn't for this version.

Some ordinary images will be flagged, so don't delete images or ban people on the score alone. The model looks for nudity and sexual content only, not violence, hate or anything illegal.

## Licence

The code is MIT. The model is Marqo's, changed, under the Apache License 2.0. See `THIRD-PARTY-NOTICES.md` in the package.

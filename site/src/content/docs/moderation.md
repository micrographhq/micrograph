---
title: Local image moderation
nav: Moderation (experimental)
description: Check an image for nudity or sexual content on your device and measure how often the model misses explicit images.
group: Start
order: 5.6
---

Micrograph can score a JPEG, PNG, WebP or GIF without sending it to a service. The experimental package is private. Use the JavaScript, WebAssembly files and model from the same checkout.

**The model has only been tested on ordinary images.** We don’t know how often it clears explicit images. Keep your existing review process in place while you evaluate it.

## Check an image in Node

Save this as `check.mjs` in the repository root and run `node check.mjs photo.jpg` with Node 24. Load the moderator once and reuse it across [uploads](/docs/uploads/).

```js
import { readFile } from 'node:fs/promises';
import { load } from './index.mjs';
import { loadModerator } from './packages/moderation/index.mjs';

const moderator = await loadModerator({
  engine: await load(await readFile('./micrograph.wasm')),
  wasm: await readFile('./packages/moderation/moderation.wasm'),
  model: await readFile('./packages/moderation/model.bin'),
});

const image = await readFile(process.argv[2]);
console.log(moderator.check(image));
```

## Read the result

The score runs from 0 to 1. Higher scores indicate stronger evidence of explicit content. A score of 0.8 doesn’t mean an 80% probability.

| Default score | Verdict |
| --- | --- |
| Below 0.2 | `clear` |
| 0.2 through 0.8 | `unsure` |
| Above 0.8 | `explicit` |

Detected animations return `unsure` because the score covers only the first frame. If loading or decoding fails, send the image for review. Avoid deleting images or banning people based on a score alone.

## Adjust speed and review volume

```js
moderator.check(image, { clear: 0.1, explicit: 0.9, merges: 32, retry: true });
```

Lowering `clear` and raising `explicit` sends more images to review. Each intermediate block merges up to 44 pairs of similar image regions by default. Set `merges` from 0 to 44. Fewer merges keep more detail and usually take longer.

With `retry: true`, an uncertain still image gets a second pass with merging disabled. This reuses the same 1.98 MB model. It can change the verdict in either direction and won’t recheck an image already marked clear. Retry is off by default.

## Run in a browser

The check blocks its thread. Serve the checkout over HTTPS or localhost and use the included module worker. It loads the model once and verifies its SHA-256 digest with Web Crypto.

```js
const worker = new Worker('/packages/moderation/worker.mjs', { type: 'module' });
worker.onmessage = ({ data }) => console.log(data.id, data.verdict, data.score, data.error);

// file is a File from an upload field.
worker.postMessage({ id: 1, input: new Uint8Array(await file.arrayBuffer()) });
```

Use a different ID for each image. Treat a missing reply as uncertain. Anyone uploading an image can bypass a browser check, so enforce your policy on the server.

## Measure missed images

Keep a private JSON file with paths relative to that file. Include both classes and reserve examples you didn’t use to tune the thresholds.

```json
[
  { "file": "photos/a.jpg", "label": "ordinary" },
  { "file": "photos/b.jpg", "label": "explicit" }
]
```

From the repository root, run `node packages/moderation/bench.mjs /path/to/labels.json`. Compare `missRate`, the fraction of explicit images marked clear, with `ordinaryClearRate` and the median and 95th-percentile times. The benchmark uses the default thresholds. Without a manifest it checks five ordinary images and reports a null miss rate.

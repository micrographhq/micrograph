# @micrograph/moderation

Experimental, local detection of nudity and sexual content in images.

| Metric | Initial PR | Optimized |
| :--- | ---: | ---: |
| Model | 1.98 MB | 1.98 MB |
| Moderation Wasm | 85.9 KB | **38.3 KB** |
| Core + moderation Wasm | 687.1 KB | **641.4 KB** |

The optimized build passes raw pixels directly to the model and reuses inference buffers.

> [!WARNING]
> **Explicit content recall is unknown.** Keep existing review in place until you measure missed images on labelled data.

## Try it locally

This private package requires matching core and moderation builds plus Web Crypto. Run from the repository root in Node 24.

```js
import { readFile } from 'node:fs/promises';
import { load } from './index.mjs';
import { loadModerator } from './packages/moderation/index.mjs';

const moderator = await loadModerator({
  engine: await load(await readFile('./micrograph.wasm')),
  wasm: await readFile('./packages/moderation/moderation.wasm'),
  model: await readFile('./packages/moderation/model.bin'),
});

console.log(moderator.check(await readFile('upload.jpg')));
```

| Score | Default verdict |
| :--- | :--- |
| Below 0.2 | `clear` |
| 0.2 through 0.8 | `unsure` |
| Above 0.8 | `explicit` |

Detected animations return `unsure` because only the first frame is scored. Treat errors as uncertain and enforce review on the server.

## Evaluate

```sh
node packages/moderation/bench.mjs /path/to/labels.json
```

Compare miss rate and latency across merge settings. Without a manifest, the benchmark checks five ordinary images only.

Use a JSON array such as `[{"file":"a.jpg","label":"ordinary"},{"file":"b.jpg","label":"explicit"}]`. Paths are relative to the manifest.

[Browser worker](worker.mjs) · [Original Marqo model](https://huggingface.co/Marqo/nsfw-image-detection-384)

## Build

From the repository root with Blood 0.0.24 and Clang 16 or later, run `npm install && npm run build && npm --prefix packages/moderation run build`. The model conversion scripts are unavailable.

## Licence

The code is MIT. The model is Marqo's, changed, under the [Apache License 2.0](LICENSE-APACHE). See the
[third-party notices](THIRD-PARTY-NOTICES.md).

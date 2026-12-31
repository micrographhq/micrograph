# @micrograph/moderation

An experimental check for explicit images. It runs on one thread, in a browser or on a server, and the image goes nowhere.
Use it for offline evaluation. It is private and requires the matching core JS and WASM from this branch, plus Web Crypto.

> [!WARNING]
> How well it catches explicit images has **not been tested**. It has only been tested on ordinary images. Try it on
> your own labelled images before you rely on it.

```js
import { readFile } from 'node:fs/promises';
import { load } from '@micrograph/core';
import { loadModerator } from '@micrograph/moderation';

const file = name => readFile(new URL(import.meta.resolve(name)));

const engine = await load(await file('@micrograph/core/micrograph.wasm'));
const moderator = await loadModerator({
  engine,
  wasm: await file('@micrograph/moderation/moderation.wasm'),
  model: await file('@micrograph/moderation/model.bin'),
});

const { score, verdict } = moderator.check(await readFile('upload.jpg'));
```

`score` goes from 0, fine, to 1, explicit. `verdict` is one of:

| Verdict | Score | What to do |
| --- | --- | --- |
| `clear` | under 0.2 | Candidate for automatic clearance after validation |
| `unsure` | 0.2 to 0.8 | Ask a person or an AI service |
| `explicit` | over 0.8 | Hold it, and let the sender ask for a review |

Change the limits with `check(image, { clear: 0.1, explicit: 0.9 })`. `check` throws if the image can't be read, so treat
that as `unsure`. It reads the formats `@micrograph/core` reads. A detected animation always returns `unsure` when decoded.
The score describes its first frame only. Unsupported animations can throw.

## Limits

- It looks for nudity and sexual content only, not violence, hate or anything illegal.
- It gets some ordinary images wrong, so don't delete images or ban people on its score alone.
- A check in a browser can be skipped by whoever is sending the image. Check again on your server.
- `check` blocks its thread for about 0.2 seconds. In a browser, run it in a worker.

## Browser worker

Serve this checkout over HTTPS or localhost. The example worker loads the engine and weights once.
Send a Uint8Array and use a unique ID per request. Handle worker failures and missing replies as uncertain.

```js
const worker = new Worker('/packages/moderation/worker.mjs', { type: 'module' });
worker.onmessage = ({ data }) => console.log(data.id, data.verdict, data.score, data.error);
worker.postMessage({ id: 1, input: new Uint8Array(await file.arrayBuffer()) });
```

## Local evaluation

Run `node packages/moderation/bench.mjs` from the repository root for a five-image smoke test.
Pass a private JSON manifest as the last argument for a labelled evaluation. Paths are relative to the manifest.

```json
[
  { "file": "a.jpg", "label": "ordinary" },
  { "file": "b.png", "label": "explicit" }
]
```

Keep images and labels outside the repository. Use representative held-out data, separate from any threshold tuning.
The benchmark reports warm latency including preprocessing, WASM memory, ordinary clearance and false holds.
The miss rate counts explicit images returned as clear divided by all explicit examples. A missing class gives a
null rate. The benchmark stops on decoding errors. Report those separately when evaluating unsupported formats.

`check(image, { merges: 32 })` changes how many patch pairs to merge per intermediate block (0–44, default 44).
Zero disables merging but still uses the compressed weights. With `retry: true`, uncertain still images get a
second pass with zero merges on the same pixels. This can change a verdict in either direction and cannot catch
confident misses. It is off by default. No setting has demonstrated higher recall yet.

## Original PR results before the raw pixel changes

It is a smaller version of [Marqo's nsfw-image-detection-384](https://huggingface.co/Marqo/nsfw-image-detection-384).
Marqo says the original is right 98.56% of the time on its own 220,000 images. That figure is not ours, and it is not for
this version.

We compared both on 1,000 ordinary images from ImageNet:

| | Original | This version |
| --- | --- | --- |
| Model | 22.4 MB | 2.0 MB |
| Time for each image, one thread | about 420 ms, in ONNX Runtime Web | about 190 ms, with the resize |
| Ordinary images scored over 0.5 | 7 | 8, of which 6 are the same |

With the usual limits, 970 of the 1,000 were `clear`, 28 `unsure` and 2 `explicit`. The two versions' scores differ by
0.013 on average. Of the 60 images the original was least sure about, 3 changed sides of 0.5.

Those measurements used an 86 KB moderation binary. Rerun the benchmark on target devices for the current build.

## How it works

`engine/` is the whole network in Blood, with no libraries. Two things make it small and fast:

- **Rounding by importance.** Each weight is rounded as coarsely as its effect on the answer allows. The two smoothest
  tables are stored as cosine waves, as JPEG does with pixels. Then everything is packed with an arithmetic coder.
- **Merging.** By default each of the first 11 blocks merges the 44 pairs of image parts that look most alike, which halves the work. This
  is [Token Merging](https://arxiv.org/abs/2210.09461).

Core gives moderation an upright RGB image up to 448 pixels per side, composited on white. The model resizes
directly into rows of 16 × 16 patches. The last block attends to all keys and values for the classification token
only. The loader verifies the exact model bytes with SHA-256 before unpacking.

## Build

```sh
npm install && npm run build   # at the top of the repository
npm run build # in this folder; needs Blood 0.0.24
```

This builds `moderation.wasm`. `model.bin` is made ahead of time, and the scripts that make it aren't in this repository.

## Licence

The code is MIT. The model is Marqo's, changed, under the [Apache License 2.0](LICENSE-APACHE). See the
[third-party notices](THIRD-PARTY-NOTICES.md).

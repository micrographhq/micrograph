# @micrograph/moderation

An experimental check for explicit images. It runs on one thread, in a browser or on a server, and the image goes nowhere.
Use it to skip an AI moderation service for images that are clearly fine. It is not on npm yet.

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
| `clear` | under 0.2 | Accept it |
| `unsure` | 0.2 to 0.8 | Ask a person or an AI service |
| `explicit` | over 0.8 | Hold it, and let the sender ask for a review |

Change the limits with `check(image, { clear: 0.1, explicit: 0.9 })`. `check` throws if the image can't be read, so treat
that as `unsure`. It reads the formats `@micrograph/core` reads, and only the first frame of an animation.

## Limits

- It looks for nudity and sexual content only, not violence, hate or anything illegal.
- It gets some ordinary images wrong, so don't delete images or ban people on its score alone.
- A check in a browser can be skipped by whoever is sending the image. Check again on your server.
- `check` blocks its thread for about 0.2 seconds. In a browser, run it in a worker.

## Results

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

The code is another 86 KB (38 KB gzipped). Loading takes about 0.3 seconds, and it uses about 30 MB of memory.

## How it works

`engine/` is the whole network in Blood, with no libraries. Two things make it small and fast:

- **Rounding by importance.** Each weight is rounded as coarsely as its effect on the answer allows. The two smoothest
  tables are stored as cosine waves, as JPEG does with pixels. Then everything is packed with an arithmetic coder.
- **Merging.** Each of the 12 layers merges the 44 pairs of image parts that look most alike, which halves the work. This
  is [Token Merging](https://arxiv.org/abs/2210.09461).

The engine first makes a copy at most 448 px on a side, as a PNG, because its raw previews stop at 255 px. At that size the
model gave more false alarms.

## Build

```sh
npm install   # at the top of the repository
npm run build # in this folder; needs Blood 0.0.24
```

This builds `moderation.wasm`. `model.bin` is made ahead of time, and the scripts that make it aren't in this repository.

## Licence

The code is MIT. The model is Marqo's, changed, under the [Apache License 2.0](LICENSE-APACHE). See the
[third-party notices](THIRD-PARTY-NOTICES.md).

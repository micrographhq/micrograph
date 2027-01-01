---
title: BlurHash
nav: BlurHash
description: Generate tiny blurred placeholders to store with your images and show while they load.
group: Start
order: 4
---

## Generate a BlurHash

A [BlurHash](https://blurha.sh) is a short text string that represents a blurred version of an image. Because Micrograph runs in both Node and browsers via WebAssembly, you can generate the 28-character string when an image is saved (client-side or server-side), store it in your database alongside the image URL, and display it until the real image loads.

![Red-lit portrait cropped to a square](/examples/crops/redlight-cover.webp) ![Blurred placeholder decoded from the BlurHash](/examples/crops/redlight-blurhash.webp)

```js
import { blurhash } from '@micrograph/core/node';

const hash = await blurhash(image); // 'LE8.%mr?2Ynl}XjYAYn+sms.WCNw'
```

To make several sizes as well, ask for both at once. The image is usually read only once, which is faster than two calls:

```js
import { variants } from '@micrograph/core/node';

const [small, large, hash] = await variants(image, [{ size: 400 }, { size: 800 }, { format: 'blurhash' }]);
```

- In `variants`, the BlurHash is always of the whole image, so it takes no size or crop.
- If you display a cropped image, hash the cropped copy so the placeholder lines up with it.
- The default is 4 by 3 components (28 characters). Adjust detail with `{ componentsX: 3, componentsY: 3 }`, from 1 to 9 each.
- Transparent areas count as white. Skip BlurHash behind transparent images so it doesn't show through.

## Display a BlurHash

The [React](/docs/react/) and [Vue](/docs/vue/) components show a BlurHash's average colour by default, or the full blurred image when you pass `decodeBlurhash` to `createImage`. The [Vite plugin](/docs/vite/) generates BlurHashes automatically for imported images.

Elsewhere, turn a BlurHash into a data URL with `decodeBlurhash` (0.6 KB):

```js
import { decodeBlurhash } from '@micrograph/core/blurhash';

element.style.background = `url("${decodeBlurhash(hash)}") 0 0 / 100% 100%`;
```

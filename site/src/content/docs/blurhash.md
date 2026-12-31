---
title: BlurHash
nav: BlurHash
description: Generate tiny blurred placeholders to store with your images and show while they load.
group: Start
order: 4
---

## Generate a BlurHash

A [BlurHash](https://blurha.sh) is a short text string that represents a blurred version of an image. Store it alongside the image and display it until the real image finishes loading:

```js
import { blurhash } from '@micrograph/core/node';

const hash = await blurhash(image); // 'LC6b45t78_M{_Nt7DiRP%#ogMxV@'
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

## Show it in a page

The [React](/docs/react/) and [Vue](/docs/vue/) components show a BlurHash's average colour by default, or the full blurred image when you pass `decodeBlurhash` to `createImage`. The [Vite plugin](/docs/vite/) generates BlurHashes automatically for imported images.

Elsewhere, turn a BlurHash into a data URL with `decodeBlurhash` (0.6 KB):

```js
import { decodeBlurhash } from '@micrograph/core/blurhash';

element.style.background = `url("${decodeBlurhash(hash)}") 0 0 / 100% 100%`;
```

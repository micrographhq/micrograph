---
title: Vite plugin
nav: Vite
description: Makes responsive copies of the images you import while your site is built. For Vite 6, 7 and 8, on Node 22 or later.
group: Integrations
order: 8
---

## Set it up

```sh
npm install -D @micrograph/vite
```

```js
// vite.config.js
import micrograph from '@micrograph/vite';

export default {
  plugins: [micrograph()],
};
```

## Import an image

Add `?micrograph` to the import of a JPEG, WebP, PNG or GIF, and pass the result to a component as `src`:

```jsx
import { Image } from '@micrograph/react';
import hero from './hero.jpg?micrograph';

<Image src={hero} alt="Mountains" />
```

It works the same way with [Vue](/docs/vue/), and with `getImageProps` from [@micrograph/core/responsive](/docs/responsive/). It also works in the development server.

The import is an object that describes the image and its copies:

```js
{
  src: '/assets/hero-1600-i35TGk2L.webp', // the largest copy
  width: 1600,
  height: 900,
  sources: {
    webp: [{ src: '/assets/hero-400-xNhg8bxv.webp', width: 400 }, /* ... */],
    jpeg: [/* ... */],
  },
  blurhash: 'LC6b45t78_M{_Nt7DiRP%#ogMxV@',
}
```

Images are turned upright and never enlarged at build time (use `@micrograph/core` with `enlarge: true` if you need upscaling). An animated image gives its first frame. One with transparency gets no BlurHash, which would show through it.

## Settings

These are the defaults for every image:

```js
micrograph({
  widths: [400, 800, 1200, 1600],
  quality: 80,
  formats: ['webp', 'jpeg'],
  placeholder: 'blurhash',
})
```

To change them for one image, write them in its import, before `micrograph`:

```js
import avatar from './me.jpg?widths=80,160&aspect=1:1&position=smart&micrograph';
import logo from './logo.png?formats=webp,png&micrograph'; // JPEG would make transparency white
```

| Option | Purpose |
| --- | --- |
| widths | Widths to make, in pixels. 1 to 4096 |
| quality | 1 to 100, default 80. PNG ignores it |
| formats | `webp`, `jpeg` or `png`, best first. The last is for browsers that read none of the others |
| placeholder | `blurhash` (default), `source-blurhash` or `none` |
| aspect | In an import only. Crops to a shape, such as `16:9` |
| position | In an import only, with `aspect`. The part a crop keeps: `smart`, `center`, an edge, a corner, or `0.5,0.2` |
| cacheDir | In the config only. Where finished images are kept |

### Which placeholder to use

- **`blurhash`** is made from the smallest copy. It can change a little when you change `widths`, `quality` or `formats`.
- **`source-blurhash`** is made from your original image, so it stays the same whatever copies you make. With `aspect` it is made from the crop, so that the two line up.
- **`none`** leaves it out.

## TypeScript

Add this line to a file such as `src/vite-env.d.ts`. The types need `micrograph` to come last in the import.

```ts
/// <reference types="@micrograph/vite/client" />
```

## Faster builds

Finished images are kept in `node_modules/.vite/micrograph`, so the next build makes only what changed. Keep that folder between builds on your build server too. It is safe to delete.

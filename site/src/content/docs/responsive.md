---
title: Responsive images
nav: Responsive
description: Works out the HTML attributes of a responsive image, for any framework or plain HTML. The React and Vue components are built on it.
group: Start
order: 5
---

## Basic usage

```sh
npm install @micrograph/core
```

It is part of the main package, but adds only about 2 KB to a page and never loads the image engine.

```js
import { createMicrograph } from '@micrograph/core/responsive';

const images = createMicrograph({ endpoint: 'https://images.example.com/img' });

const { sources, img } = images.getImageProps({ src: 'posts/cover.jpg', alt: 'Mountains', width: 800 });
```

`src` is the name of an image behind a [Cloudflare Worker](/docs/cloudflare/) or [Node server](/docs/server-node/), or one imported with the [Vite plugin](/docs/vite/). The result describes a `<picture>`:

```js
{
  sources: [
    { type: 'image/webp', srcset: 'https://…?width=800&quality=80&format=webp 800w, …', sizes: '800px' },
  ],
  img: {
    alt: 'Mountains', width: 800, loading: 'lazy', decoding: 'async', style: {},
    sizes: '800px', srcset: '…', src: 'https://…?width=1600&quality=80&format=jpeg',
  },
}
```

Write each entry of `sources` as a `<source>`, then `img` as the `<img>`. The names are HTML attributes, except `style`, which is an object of CSS properties such as `backgroundColor`.

## Single-format img

Ask for one format, and `sources` is empty:

```js
const { img } = images.getImageProps({ src: 'posts/cover.jpg', alt: 'Mountains', format: 'webp' });
const { style, ...attributes } = img;

const element = document.createElement('img');
for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
Object.assign(element.style, style);
```

Or create it with `formats: ['auto']`, and the Worker or Node server chooses the format from what each browser reads. Any other cache in front of it then has to respect the `Vary` header.

## Options

For `getImageProps`, and the props of the [React](/docs/react/) and [Vue](/docs/vue/) components. A *dynamic* image is one given by name.

| Option | Purpose |
| --- | --- |
| src | An imported image, or the name of a dynamic one. A full address on another site is used as it is |
| alt | What the image shows, or `''` for decoration |
| width, height | CSS pixels. Both together crop to that shape |
| sizes | How wide the image is shown, as in HTML. Default the given `width`, or the whole window |
| quality | 1 to 100, default 80. Dynamic images only |
| format | `'auto'` (default) offers every format in your settings as `<source>` elements. Or `'webp'`, `'jpeg'` or `'png'` for a single format |
| fit | `'cover'` (default) crops. `'inside'` keeps the whole image |
| position | The part a crop keeps: `'center'` (default), `'smart'`, an edge, a corner, or `[x, y]` from 0 to 1. For an imported image, `'smart'` falls back to `'center'` (pass `position=smart` in the Vite import instead) |
| placeholder | `'blurhash'` (default, if the image has one), a CSS colour, or `'none'` |
| blurhash | A dynamic image's stored [BlurHash](/docs/blurhash/) |
| version | Anything that changes when a dynamic image does, such as its upload time |
| loading | `'lazy'` (default) or `'eager'` |
| priority | `true` for the main image at the top of a page. Loads it at once, before others |
| unoptimized | `true` uses `src` as it is |
| provider | Another image service, for this image only |

## Settings

For `createMicrograph`, and `createImage` in React and Vue:

| Setting | Purpose |
| --- | --- |
| endpoint | Where the Worker or Node server serves images, with its path. Default `/img`, on the same site |
| widths | The only widths to ask for, in device pixels, matching your Worker's or server's [own setting](/docs/cloudflare/#settings). Others are rounded up to the next one. Default any for an image with a `width`, and 400, 800, 1200 and 1600 for the rest |
| quality | Default 80 |
| formats | Formats offered for dynamic images, best first. Default `['webp', 'jpeg']`. `'auto'` has to be the only one |
| maxEdge | Longest side to ask for, in device pixels. Default 2000, the Worker and Node server limit |
| decodeBlurhash | Shows a BlurHash as a blurred image. Without it, you get its average colour |
| provider | Another image service |

For the blurred placeholder, add the decoder (0.6 KB):

```js
import { decodeBlurhash } from '@micrograph/core/blurhash';

const images = createMicrograph({ decodeBlurhash });
```

## Custom image providers

A provider turns one size of an image into an address. It gets `src`, `width`, `height`, `fit`, `position`, `quality`, `format` and `version`, and some can be undefined. Return `null` to use an image as it is.

```js
const images = createMicrograph({
  provider: ({ src, width, quality }) => `https://cdn.example.com/${src}?w=${width}&q=${quality}`,
  formats: ['webp'],
  maxEdge: 4000,
});
```

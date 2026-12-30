---
title: React
nav: React
description: An image component for React 18 and 19. The browser downloads the size and format that suit its screen, and no image work happens in the page.
group: Integrations
order: 9
---

## Install

```sh
npm install @micrograph/react
```

## Use it

```jsx
import { Image } from '@micrograph/react';
import hero from './hero.jpg?micrograph';

<Image src={hero} alt="Mountains" priority />
<Image src={article.coverImage} alt={article.title} />
<Image src={user.avatar} width={80} height={80} position="smart" alt="Avatar" />
```

`src` can be:

- **An imported image**, which uses the copies made by the [Vite plugin](/docs/vite). Install that separately.
- **A name**, such as `posts/cover.jpg`. The browser asks your [Cloudflare Worker](/docs/cloudflare) for the size it needs, at `/img` on the same site.
- **A full address** on another site, which is shown as it is, not resized.

It renders ordinary `<picture>`, `<source>` and `<img>` elements. It has no state, so it works as a server component and adds about 2 KB otherwise.

## Your own settings

If your Worker is on another domain, or you want other widths, make the component once and import it from there:

```js
// image.js
import { createImage } from '@micrograph/react';
import { decodeBlurhash } from '@micrograph/core/blurhash';

export const Image = createImage({
  endpoint: 'https://images.example.com/img',
  widths: [80, 160, 400, 800, 1200, 1600], // optional: the only ones to ask for, the same as in your Worker
  decodeBlurhash, // optional, 0.6 KB: a blurred placeholder instead of a plain colour
});
```

`decodeBlurhash` is in the main package, so run `npm install @micrograph/core` as well if you use it.

See [all the settings](/docs/responsive#settings).

## Props

`alt` is required. Use `alt=""` for decoration. The rest are optional, and [described in Responsive images](/docs/responsive#options): `src`, `width`, `height`, `sizes`, `quality`, `format`, `fit`, `position`, `placeholder`, `blurhash`, `version`, `loading`, `priority`, `unoptimized` and `provider`.

Anything else, such as `className`, `style`, `onLoad` or a `ref`, goes on the `<img>`.

[Images on a website](/docs/websites) covers choosing sizes, the CSS to add and storing placeholders.

---
title: Vue
nav: Vue
description: An image component for Vue 3.3 and later. The browser downloads the size and format that suit its screen, and no image work happens in the page.
group: Integrations
order: 10
---

## Install

```sh
npm install @micrograph/vue
```

## Use it

```vue
<script setup>
import { Image } from '@micrograph/vue';
import hero from './hero.jpg?micrograph';
</script>

<template>
  <Image :src="hero" alt="Mountains" priority />
  <Image :src="article.coverImage" :alt="article.title" />
  <Image :src="user.avatar" width="80" height="80" position="smart" alt="Avatar" />
</template>
```

`src` can be:

- **An imported image**, which uses the copies made by the [Vite plugin](/docs/vite). Install that separately.
- **A name**, such as `posts/cover.jpg`. The browser asks your [Cloudflare Worker](/docs/cloudflare) for the size it needs, at `/img` on the same site.
- **A full address** on another site, which is shown as it is, not resized.

It renders ordinary `<picture>`, `<source>` and `<img>` elements, on the server too, and adds about 2 KB.

## Your own settings

If your Worker is on another domain, or you want other widths, make the component once and import it from there:

```js
// image.js
import { createImage } from '@micrograph/vue';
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

Anything else, such as `class`, `style` or `@load`, goes on the `<img>`.

[Images on a website](/docs/websites) covers choosing sizes, the CSS to add and storing placeholders.

---
title: Images on a website
nav: Overview
description: How the website packages fit together, and which ones you need.
group: Integrations
order: 7
---

## Choosing an integration

- **In your project, next to the code**: [`@micrograph/vite`](/docs/vite/) resizes them when you build.
- **Uploaded later, or from a content system**: [`@micrograph/cloudflare`](/docs/cloudflare/) resizes them from R2 or S3-compatible buckets when a page asks. On your own server, [`@micrograph/server-node`](/docs/server-node/) does the same from a folder, S3 or R2, with the native engine on most Linux servers.

Many sites use both. Either way, [React](/docs/react/) and [Vue](/docs/vue/) have an `<Image>` component that takes both kinds. For anything else, [`@micrograph/core/responsive`](/docs/responsive/) gives you the HTML attributes.

```jsx
import { Image } from '@micrograph/react';
import hero from './hero.jpg?micrograph'; // @micrograph/vite resizes this at build time

{/* From your project */}
<Image src={hero} alt="Mountains" priority />

{/* From the bucket */}
<Image src="posts/cover.jpg" alt="A quiet beach" />
```

The component offers each image in several widths and formats, and the browser downloads the one that suits its screen. Bucket paths request `/img` on the same site by default, or your Worker's or server's address via `createImage({ endpoint })`. No WebAssembly is sent to the browser.

## Choosing image widths

- **A fixed size**, such as an avatar: give `width` and `height`. The image is offered at one and two times that size.
- **As wide as the window**: give neither.
- **Part of the page**: describe it with `sizes`, such as `sizes="(max-width: 700px) 100vw, 700px"`. Otherwise the browser assumes the whole window and downloads too much.

Add this to your CSS, unless your framework already does, so that images shrink with the page and keep their shape:

```css
img { max-width: 100%; height: auto }
```

An imported image knows its size, so the page doesn't jump as it loads. For an image from a bucket, give `width` and `height` in its own proportions, or set its shape in CSS.

Give the main image at the top of a page `priority`. The others load as the visitor scrolls to them.

## Storing image metadata

When you save an image to the bucket, keep three things in your database:

| Prop | What to keep |
| --- | --- |
| src | Its name in the bucket, such as `posts/cover.jpg` |
| blurhash | Its [BlurHash](/docs/blurhash/), to show a placeholder. Leave it out for a transparent image |
| version | Any value that changes when the image is replaced, such as its upload time. A replaced image then shows at once, and each one can be cached for a year |

```jsx
<Image src={post.cover} blurhash={post.coverHash} version={post.coverUpdatedAt} alt={post.title} />
```

The Vite plugin does all of this itself for imported images.

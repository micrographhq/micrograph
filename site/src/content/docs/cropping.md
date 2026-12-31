---
title: Cropping
nav: Cropping
description: Keep faces and subjects in frame with built-in face-aware smart cropping, or choose an exact focal point.
group: Start
order: 3
---

## Choose what a crop keeps

Give both `width` and `height` to crop. The centre is kept unless you say otherwise:

```js
import { thumbnail } from '@micrograph/core/node';

await thumbnail(image, { width: 400, height: 400, position: 'top' });      // an edge or corner
await thumbnail(image, { width: 400, height: 400, position: [0.3, 0.2] }); // a known point
await thumbnail(image, { width: 400, height: 400, position: 'smart' });    // found for you
```

A point is `[x, y]`, from 0 to 1 across and down the upright image. The crop is centred there, or as near as the edges allow. Use it when you know where a face or subject is.

## Cut out a part

`crop` cuts out a box first, and the other options then work as if that were the whole image. Use it to zoom in on a face that a detector has found:

```js
await thumbnail(image, { crop: { left: 0.4, top: 0.1, width: 0.2, height: 0.3 }, width: 160, height: 160 });
```

The numbers go from 0 to 1 across and down the upright image, and the box must be inside it. A small box gives a small result, unless you also pass `enlarge: true`. It doesn't go with `position: 'smart'`.

In an [image address](/docs/cloudflare/#address-options), the numbers are left, top, width and height:

```html
<img src="https://images.example.com/img/team/ana.jpg?crop=0.4,0.1,0.2,0.3&width=160&height=160&enlarge=1" alt="Ana">
```

## Face-aware smart crops

`position: 'smart'` has face detection built into the same WebAssembly engine, with no separate models, extra packages or external APIs. It runs locally in Node, browsers and Cloudflare Workers, framing faces first and falling back to colour and detail when there are none.

This banner is cut from a tall portrait, with `'center'` on the left and `'smart'` on the right:

![The centre crop cuts off the eyes](/examples/crops/redlight-center.webp) ![The smart crop shows the whole face](/examples/crops/redlight-smart.webp)

```js
const banner = await thumbnail(portrait, { width: 960, height: 360, position: 'smart' });
const avatar = await thumbnail(portrait, { width: 160, height: 160, position: 'smart' });
```

In an address on [Cloudflare](/docs/cloudflare/):

```html
<img src="https://images.example.com/img/team/ana.jpg?width=960&height=360&position=smart" alt="Ana">
```

In [React](/docs/react/), with an image from your Worker. [Vue](/docs/vue/) takes the same, with `width="160"`:

```jsx
<Image src="team/ana.jpg" width={160} height={160} position="smart" alt="Ana" />
```

In an import with [Vite](/docs/vite/):

```js
import ana from './ana.jpg?widths=160,320&aspect=1:1&position=smart&micrograph';
```

### What it finds

- **Faces towards the camera**, from about a tenth of the image's longest side. It misses profiles, and can miss faces that are tilted, covered or small.
- **Several faces:** it keeps as many as fit, and larger ones count for more.
- **No face:** it keeps the part with the most colour and detail, which can be a busy background. Give a point instead when you know where the subject is.

It runs a small local detector that compares patches of light and dark, such as eyes and cheeks. There is no neural network to load, and no image ever leaves your server or browser. It only locates faces to frame the crop, and cannot tell who someone is.

The search takes some extra time and memory, which several smart crops in one [`variants`](/docs/batches/) call share. The image is usually read only once. Very large results, and engines with a memory or pixel limit, read it a second time.

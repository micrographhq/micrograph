---
title: Cloudflare Worker
nav: Cloudflare Worker
description: A Cloudflare Worker that resizes images from R2 or S3-compatible buckets when a page asks for them, caches the results, and supports signed URLs.
group: Integrations
order: 11
---

## Set it up with R2

```sh
npm install @micrograph/cloudflare
npx wrangler r2 bucket create my-images
```

```js
// src/index.js
import { resizer } from '@micrograph/cloudflare';

export default resizer();
```

```jsonc
// wrangler.jsonc
{
  "name": "images",
  "main": "src/index.js",
  "compatibility_date": "2026-12-01",
  "routes": [{ "pattern": "images.example.com", "custom_domain": true }],
  "r2_buckets": [{ "binding": "IMAGES", "bucket_name": "my-images" }]
}
```

Add an image, put the Worker online, and ask for any size:

```sh
npx wrangler r2 object put my-images/holiday/beach.jpg --file beach.jpg --remote
npx wrangler deploy
```

```html
<img src="https://images.example.com/img/holiday/beach.jpg?width=800&format=auto" alt="">
```

- Use a custom domain, because Cloudflare does not cache on `workers.dev`.
- Resizing takes more CPU than the free plan allows, so it needs Workers Paid.
- Images in the bucket can be up to 25 MiB.

The [React](/docs/react/) and [Vue](/docs/vue/) components write these addresses for you.

To do the same on a server of your own, use the [Node.js image server](/docs/server-node/).

## Amazon S3 and other S3-compatible buckets

You can use Amazon S3, R2's S3 API, or another S3-compatible store such as Backblaze B2, DigitalOcean Spaces or MinIO. Use the same `s3` settings as the [Node.js image server](/docs/server-node/).

```js
import { resizer } from '@micrograph/cloudflare';

export default resizer({
  s3: { bucket: 'my-images', region: 'us-east-1', prefix: 'originals/' },
  signingKeyBinding: 'SIGNING_KEY',
});
```

Give the Worker credentials that can read the originals, and a separate key for signing image addresses:

```sh
npx wrangler secret put AWS_ACCESS_KEY_ID
npx wrangler secret put AWS_SECRET_ACCESS_KEY
npx wrangler secret put SIGNING_KEY
```

For temporary AWS credentials, also set `AWS_SESSION_TOKEN` as a secret. You can set the region as an `AWS_REGION` Worker variable instead of in `s3.region`.

For other providers, set their S3 endpoint and region. For example, to use the R2 S3 API:

```js
export default resizer({
  s3: {
    bucket: 'my-images',
    region: 'auto',
    endpoint: 'https://ACCOUNT_ID.r2.cloudflarestorage.com',
  },
  signingKeyBinding: 'SIGNING_KEY',
});
```

Some stores, such as MinIO, also need `pathStyle: true`. The endpoint must be reachable from Workers. For a bucket in your Cloudflare account, the native R2 binding is simpler and needs no S3 credentials.

Micrograph signs S3 requests automatically. The Worker uses the same image addresses, caching, resize parameters and image URL signing with either source. It needs no `nodejs_compat` flag for reading S3 or R2 and resizing images.

## Address options

| Option | Purpose |
| --- | --- |
| width, height | Pixels. Both together crop to that shape |
| size | Fits the image in a square instead. Default 800 |
| fit | `cover` (default with both sides) or `inside` |
| position | The part a crop keeps: `smart`, `center`, an edge, a corner such as `top-left`, or `0.5,0.2` |
| crop | Cuts out a part first: `left,top,width,height`, from 0 to 1 across and down the upright image |
| enlarge | `1` lets a small image or part grow to the size you ask for. Default `0` |
| dpr | Multiplies the size for dense screens. 1 to 4 |
| quality | 1 to 100, default 80 |
| format | `jpeg` (default), `webp`, `png` or `auto` |
| v | The image's version |

Sides go from 16 to 2000 pixels, also with `enlarge`.

To zoom in on a part, such as a face, cut it out and give the size you want:

```html
<img src="https://images.example.com/img/photo.jpg?crop=0.2,0.1,0.4,0.4&width=400&height=400&enlarge=1" alt="">
```

This part starts 20% from the left and 10% from the top, and is 40% of the image each way. It must be inside the image, and doesn't go with `position=smart`. Without `enlarge=1`, a part smaller than 400 x 400 gives a smaller result.

`format=auto` gives WebP to browsers that read it. Others get PNG if the image can have transparency, or JPEG.

## Caching

Browsers and Cloudflare keep a result for a day. With a version, such as `&v=2`, they keep it for a year. To replace an image, upload the new one first, then change its version. It shows at once. Cloudflare also keeps originals for a day, so another size of the same image is quicker to make.

## Settings

```js
export default resizer({
  widths: [400, 800, 1200, 1600],
  signingKeyBinding: 'SIGNING_KEY',
});
```

| Setting | Purpose |
| --- | --- |
| widths | The only sizes to make. Others are rounded up to the next one, and the height of a crop follows |
| signingKeyBinding | Name of the Worker secret that holds the key. Only addresses signed with that key work |
| bucket | Name of the R2 binding. Default `IMAGES` |
| s3.bucket | Name of the S3-compatible bucket, in place of `bucket` |
| s3.region | The bucket's region, `auto` for R2. Default `AWS_REGION` |
| s3.endpoint | The address of storage that isn't Amazon's |
| s3.prefix | Where names start in the bucket, such as `originals/` |
| s3.pathStyle | Puts the bucket's name in the path |
| s3.credentials | Optional `{ accessKeyId, secretAccessKey, sessionToken? }`. Defaults to AWS secrets in the Worker. Prefer secrets |
| limiter | Name of a rate limit binding, used if it exists. Default `IMAGE_LIMITER` |
| path | Where addresses start. Default `/img` |
| host | Your domain. Image addresses on `workers.dev` then redirect to it |
| maxAge | Seconds to keep a result without a version. Default 86400, one day. 0 keeps nothing |

## Signed URLs & access limits

The Worker reads only its configured bucket, but anyone who knows an image's name can ask for it at any size. You can:

- Use signed URLs, so that only URLs generated by your server will work.
- Set `widths` to the sizes your pages use. For an image shown at a fixed width, include that width and twice it.
  Give `createImage` or `createMicrograph` the same `widths`, so that browsers are told the size they get.
- Add a [rate limit](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) named `IMAGE_LIMITER`. Cached results don't count.

To sign, set `signingKeyBinding` as above, and give the same long random value to the Worker and to your site. `signedUrls` is in `@micrograph/core/sign`, and works with [`createMicrograph`](/docs/responsive/) and with `createImage` in React or Vue:

```sh
npx wrangler secret put SIGNING_KEY
npm install @micrograph/core
```

```js
import { createImage } from '@micrograph/react';
import { signedUrls } from '@micrograph/core/sign';

export const Image = createImage({
  provider: signedUrls({
    endpoint: 'https://images.example.com/img',
    signingKey: process.env.SIGNING_KEY,
  }),
});
```

Sign only on a server, in pages or server components that are not rendered again in the browser. The key must never reach the browser. If your site is itself a Worker, signing needs the `nodejs_compat` flag.

## In a Worker you already have

```js
import { resizer } from '@micrograph/cloudflare';

const images = resizer();

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/img/')) return images.fetch(request, env, ctx);
    return new Response('The rest of your site');
  },
};
```

## When an image doesn't load

Open its address in a browser. The response says what is wrong:

| Status | Cause |
| --- | --- |
| 400 | An option in the address is not valid, or two don't go together |
| 403 | The address is not signed, or was changed after signing |
| 404 | No image has that name in the bucket. Names are case-sensitive |
| 405 | The request was not a GET or HEAD |
| 413 | The image is over 25 MiB |
| 422 | The file is damaged, or not a JPEG, WebP, PNG or GIF |
| 429 | The visitor reached your rate limit |
| 500 | The storage or signing key is not set up. The message says which |
| 502 | The storage refused or did not answer |

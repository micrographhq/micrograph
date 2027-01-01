---
title: Cloudflare Worker
nav: Cloudflare Worker
description: A Cloudflare Worker that resizes images from R2 or S3-compatible buckets when a page asks for them, caches the results, and supports signed URLs.
group: Integrations
order: 11
---

## Setup with R2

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

## Setup with S3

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

## URL parameters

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

For example, `resizer({ browserTtl: 60, edgeTtl: 600, originalTtl: 120 })` lets browsers reuse a result for a minute,
Cloudflare reuse it for ten minutes and different sizes share an original for two minutes. These lifetimes can add up.
Change the version when replacing an image. Timed and managed links still send `private, no-store`.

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
| `private` | Require expiring signatures and prevent browser caching. See [private photos](#private-images-and-expiring-urls) |
| `maxUrlLifetime` | Longest accepted signed lifetime, for example `48h` |
| `management` | Dedicated R2 binding for purge and revocation state |
| `persist` | Store signed, versioned results in the management bucket |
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
| `maxAge` | Default lifetime in seconds. One day for originals and unversioned results, one year for versioned results. 0 disables all layers unless overridden |
| `browserTtl` | Browser lifetime in seconds for all public results, including versioned URLs. 0 sends no-store |
| `edgeTtl` | Cloudflare lifetime in seconds for all resized results, including versioned URLs. 0 bypasses the result cache |
| `originalTtl` | Cloudflare lifetime in seconds for originals. Defaults to maxAge. 0 reads storage on each resize |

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

## Adding to an existing Worker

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

## Troubleshooting

Open its address in a browser. The response says what is wrong:

| Status | Cause |
| --- | --- |
| 400 | An option in the address is not valid, or two don't go together |
| 403 | The signature is missing or invalid, the lifetime is invalid, or the link expired or was revoked |
| 404 | No image has that name in the bucket. Names are case-sensitive |
| 405 | The request was not a GET or HEAD |
| 413 | The image is over 25 MiB |
| 422 | The file is damaged, or not a JPEG, WebP, PNG or GIF |
| 429 | The visitor reached your rate limit |
| 500 | The storage or signing key is not set up. The message says which |
| 502 | The storage refused or did not answer |
| 503 | The Worker could not read management state. Check the R2 binding before retrying |

## Private images and expiring URLs

Generate addresses on your application server after checking the visitor's access.

```js
import { signedUrls } from '@micrograph/core/sign';

const image = signedUrls({
  endpoint: 'https://images.example.com/img',
  signingKey: process.env.SIGNING_KEY,
  expiresIn: '24h',
});
const url = image({ src: 'family/photo.jpg', width: 400, version: '2' });
```

Give the Worker the same secret. Use a dedicated, private R2 bucket for management data, separate from the read-only original store. For example, create the state bucket with `npx wrangler r2 bucket create my-image-state` and configure both bindings in `wrangler.jsonc`.

```jsonc
{
  "r2_buckets": [
    { "binding": "IMAGES", "bucket_name": "my-images" },
    { "binding": "IMAGE_STATE", "bucket_name": "my-image-state" }
  ]
}
```

For S3 or Backblaze originals, keep your existing `s3` configuration in place of `bucket` and bind only `IMAGE_STATE` in R2. Deploy the Worker with expiry support before issuing timed links. Use a separate signing key for each service.

```js
import { resizer } from '@micrograph/cloudflare';

const images = resizer({
  bucket: 'IMAGES',
  signingKeyBinding: 'SIGNING_KEY',
  private: true,
  maxUrlLifetime: '48h',
  management: 'IMAGE_STATE',
  persist: true,
});
export default images;
```

- `expiresIn` and `maxUrlLifetime` accept positive whole seconds or durations such as `30m`, `24h` and `2d`. Keep clocks in sync. Either `private: true` or a lifetime limit requires an expiring signature.
- The signature covers the issue and expiry times. The public handler checks them before cache lookup and returns `403` at expiry. Timed responses use `Cache-Control: private, no-store`. The internal cache can still share identical variants. Keep the cached entrypoint internal and disable external caching in front of the public handler.
- For expiry alone, omit `management` and `persist`. With management, each request reads R2 state before cache lookup. State read failures return `503`. Never expire or delete state markers. Use one management bucket per source and deployment.
- `persist: true` saves only explicitly versioned results in R2. Change the version when replacing a source or changing the rendering pipeline. Unversioned results use the normal cache. Persistence requires signed URLs and caching so that visitors cannot create arbitrary permanent files.

### Purge and revoke

Call these methods from trusted application code with the Worker bindings. They have no public HTTP route. Pass the decoded storage key without the image path or query string.

```js
await images.purge('family/photo.jpg', env);
await images.revoke('family/photo.jpg', env);
await images.purge('family/photo.jpg', env, { revoke: true });
```

**Purge** changes the cache generation for every size, format and version, including cached originals. Old edge entries become unreachable and expire normally. It deletes earlier persistent derivatives from the management bucket. Retry a failed purge to finish cleanup. A valid link can regenerate the result if the original still exists.

**Revoke** blocks earlier signatures, including legacy links without an issue time and links issued during the revocation second. Issue fresh timed links from the next second. Revocation alone keeps derivatives available to new links.

For deletion, your application removes the original from its own storage and calls the combined operation. Micrograph never writes to or deletes from the source. Requests already in progress may finish. Previously downloaded files and public browser caches cannot be recalled. When switching an existing public deployment to private delivery, retire old public routes and clear upstream caches.

# @micrograph/cloudflare

A Cloudflare Worker that resizes images from R2 or S3-compatible buckets when a page asks for them, and caches the results. Part of
[Micrograph](https://micrograph.dev).

```sh
npm install @micrograph/cloudflare
```

```js
import { resizer } from '@micrograph/cloudflare';

export default resizer();
```

Bind the bucket as `IMAGES` in `wrangler.jsonc`:

```jsonc
"r2_buckets": [{ "binding": "IMAGES", "bucket_name": "my-images" }]
```

```sh
npx wrangler r2 bucket create my-images --location oc   # oc is Oceania, pick the region nearest you
npx wrangler r2 object put my-images/holiday/beach.jpg --file beach.jpg --remote
```

```html
<img src="https://images.example.com/img/holiday/beach.jpg?width=800&format=auto" alt="">
```

- Use a custom domain, because Cloudflare does not cache on workers.dev.
- Resizing takes more CPU than the free plan allows, so it needs Workers Paid.
- Images can be up to 25 MiB.

The components for [React](https://micrograph.dev/docs/react/) and
[Vue](https://micrograph.dev/docs/vue/) write these addresses for you.

## Amazon S3 and other S3-compatible buckets

You can use Amazon S3, R2's S3 API, or another S3-compatible store such as Backblaze B2, DigitalOcean Spaces or MinIO. Use the same `s3` settings as the [Node.js image server](https://micrograph.dev/docs/server-node/).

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

## Addresses

| Option | Purpose |
| --- | --- |
| `width`, `height` | Pixels. Both together crop to that shape |
| `size` | Fits the image in a square instead. Default 800 |
| `fit` | `cover` (default with both sides) or `inside` |
| `position` | `smart`, `center`, an edge, a corner such as `top-left`, or `0.5,0.2` |
| `crop` | Cuts out a part first: `left,top,width,height` from 0 to 1, such as `0.2,0.1,0.4,0.4` |
| `enlarge` | `1` lets a small image or part grow to the size asked for |
| `dpr` | Multiplies the size for dense screens |
| `quality` | 1 to 100, default 80 |
| `format` | `jpeg` (default), `webp`, `png` or `auto` |
| `v` | The image's version |

No side goes over 2000 pixels.

`format=auto` gives WebP to browsers that say they read it. Others get PNG if the image has transparency, or JPEG.

A result is kept for a day, by browsers and by Cloudflare. An address with a version, such as `&v=2`, is kept for a year. To
show a replaced image at once, upload it first and then change its version. Originals are kept for a day as well, so another
size of the same image does not read the bucket again.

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
| `widths` | The only sizes to make. Others are rounded up to the next one, and the height of a crop follows |
| `signingKeyBinding` | Name of the Worker secret that holds the key. Only addresses signed with that key work |
| `private` | Require expiring signatures and prevent browser caching. See [private photos](#private-photos-and-expiry) |
| `maxUrlLifetime` | Longest accepted signed lifetime, for example `48h` |
| `management` | Dedicated R2 binding for purge and revocation state |
| `persist` | Store signed, versioned results in the management bucket |
| `bucket` | Name of the R2 binding. Default `IMAGES` |
| `s3.bucket` | Name of the S3-compatible bucket, in place of `bucket` |
| `s3.region` | The bucket's region, `auto` for R2. Default `AWS_REGION` |
| `s3.endpoint` | The address of storage that isn't Amazon's |
| `s3.prefix` | Where names start in the bucket, such as `originals/` |
| `s3.pathStyle` | Puts the bucket's name in the path |
| `s3.credentials` | Optional `{ accessKeyId, secretAccessKey, sessionToken? }`. Defaults to AWS secrets in the Worker. Prefer secrets |
| `limiter` | Name of a rate limit's binding. Default `IMAGE_LIMITER`, used if it exists |
| `path` | Where addresses start. Default `/img` |
| `host` | Your domain. Addresses on workers.dev then redirect to it |
| `maxAge` | Default lifetime in seconds. One day for originals and unversioned results, one year for versioned results. 0 disables all layers unless overridden |
| `browserTtl` | Browser lifetime in seconds for all public results, including versioned URLs. 0 sends no-store |
| `edgeTtl` | Cloudflare lifetime in seconds for all resized results, including versioned URLs. 0 bypasses the result cache |
| `originalTtl` | Cloudflare lifetime in seconds for originals. Defaults to maxAge. 0 reads storage on each resize |
| `entrypoint` | Name of the export that makes results, to share them between Cloudflare's locations |

### Share results between locations

By default each Cloudflare location keeps its own results. With
[Workers Cache](https://developers.cloudflare.com/workers/cache/) they share them, and visitors who ask for the same new
result at once wait for a single resize. It needs Wrangler 4.107 or later:

```js
const images = resizer({ entrypoint: 'Images' });
export default images;
export const Images = images.cached;
```

```jsonc
"cache": { "enabled": false, "cross_version_cache": true },
"exports": { "Images": { "type": "worker", "cache": { "enabled": true } } }
```

### Who can use it

It only reads its configured bucket. Anyone who knows an image's name can see it, at any size. To limit the work others can cause:

- Set `widths` to the sizes your pages use. For an image shown at a fixed width, include that width and twice it.
  Give `createImage` or `createMicrograph` the same `widths`, so that browsers are told the size they get.
- Add a [rate limit](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) named `IMAGE_LIMITER`. It counts
  each visitor's new results, not cached ones.
- Sign the addresses, so that only those your site made will work:

```sh
npx wrangler secret put SIGNING_KEY   # paste a long random value
npm install @micrograph/core
```

```js
import { createImage } from '@micrograph/react';
import { signedUrls } from '@micrograph/core/sign';

export const Image = createImage({
  provider: signedUrls({ endpoint: 'https://images.example.com/img', signingKey: process.env.SIGNING_KEY }),
});
```

Sign only on a server, in pages or server components that are not rendered again in the browser. The key must never reach the
browser. In a Worker, signing needs the `nodejs_compat` flag.

## In a Worker you already have

```js
const images = resizer();
export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/img/')) return images.fetch(request, env, ctx);
    return new Response('The rest of your site');
  },
};
```

## Private photos and expiry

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

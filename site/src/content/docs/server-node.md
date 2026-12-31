---
title: Node.js image server
nav: Node server
description: An image server for Node that resizes images from a folder, S3 or R2 when a page asks for them, with signed URLs and a disk cache.
group: Integrations
order: 11.2
---

It does what the [Cloudflare Worker](/docs/cloudflare/) does, with the same addresses, on a server of your own. It needs Node 24 or later, on Linux, macOS or Windows. On most Linux servers it runs the native engine, which is [faster and takes less memory](#speed-and-memory).

## Try it

Run this next to a folder named `images`:

```sh
npx @micrograph/server-node --root images --public
```

Then ask for any image in it, at any size:

```html
<img src="http://localhost:8080/img/beach.jpg?width=800&format=auto" alt="">
```

`--public` lets anyone ask for any size. Leave it out on a real site, and [use signed URLs](#signed-urls).

Addresses take the same [options as the Worker](/docs/cloudflare/#address-options). The [React](/docs/react/) and [Vue](/docs/vue/) components write them for you.

## Images in a bucket

For Amazon S3:

```sh
npm install @micrograph/server-node
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... SIGNING_KEY=...

npx micrograph-server --s3-bucket my-images --s3-region us-east-1 --cache cache
```

On AWS, a role that can read the bucket can take the place of the keys.

For Cloudflare R2, create an API token that can only read the bucket, and add its endpoint:

```sh
npx micrograph-server --s3-bucket my-images --s3-region auto \
  --s3-endpoint https://ACCOUNT_ID.r2.cloudflarestorage.com --cache cache
```

Other stores that work like S3 do too. Some, such as MinIO, also need `--s3-path-style`. The [Cloudflare Worker](/docs/cloudflare/#amazon-s3-and-other-s3-compatible-buckets) supports the same S3 settings.

## Signed URLs

Without `--public`, only addresses signed with your key work. Make a key, and give the same one to the server and to your site as `SIGNING_KEY`. It must be at least 32 bytes long:

```sh
openssl rand -hex 32
```

Your site makes the addresses with `@micrograph/core`, which doesn't include the server:

```js
import { signedUrls } from '@micrograph/core/sign';

const image = signedUrls({
  endpoint: 'https://images.example.com/img',
  signingKey: process.env.SIGNING_KEY,
});

const url = image({ src: 'holiday/beach.jpg', width: 800, format: 'webp' });
const face = image({ src: 'team/ana.jpg', crop: { left: 0.4, top: 0.1, width: 0.2, height: 0.3 }, width: 160, height: 160, enlarge: true, format: 'webp' });
const html = `<img src="${url.replaceAll('&', '&amp;')}" alt="A beach">`;
```

For several sizes of each image, give it to `createImage` in [React](/docs/react/) or [Vue](/docs/vue/), or to [`createMicrograph`](/docs/responsive/), as `provider`:

```js
import { createImage } from '@micrograph/react';

export const Image = createImage({ provider: image });
```

Sign only on a server, in pages or server components that are not rendered again in the browser. Anyone with the key can sign any address.

Signing stops people from asking for other sizes or images. It doesn't make an image private: a signed address works for anyone who has it, and doesn't expire. For private images, check who is asking in your own app before you pass the request to the server, and set `maxAge` to 0.

With a new key, the server refuses the old addresses. Browsers and CDNs can still show the copies they have until those expire, so clear your CDN's cache too.

## In an app you already have

```js
import { createServer } from 'node:http';
import { createImageServer } from '@micrograph/server-node';

const images = await createImageServer({
  root: 'images', // or s3: { bucket: 'my-images', region: 'us-east-1' }
  signingKey: process.env.SIGNING_KEY,
  cache: 'cache',
});

createServer(images.handler).listen(8080);
```

In Express, use `app.use(images.handler)`. Addresses that don't start with `/img` go on to the rest of your app. To stop, close your server and then call `await images.close()`.

## Caching

With `cache`, results stay on disk, up to 1 GiB, and the ones used longest ago make room for new ones. The server still checks each time whether the original changed, so a replaced image is never served from the old result. For a bucket, that is one small request. Give each server a cache folder of its own, outside `root`.

Browsers and CDNs keep an image for a day. With a version, such as `&v=2`, they keep it for a year. Change the version when you replace an image. Set `maxAge` to 0 to have them keep nothing, with or without a version.

## Deployment

- Put HTTPS in front with a proxy, such as Caddy or nginx, or a CDN. It must pass the address on unchanged, or signatures fail. The command can also serve HTTPS itself, with `--tls-cert` and `--tls-key`.
- The command only answers its own machine. To answer others, as in a container, add `--host 0.0.0.0`.
- Without signing, set `widths` to the sizes your pages use, and add a rate limit in your proxy.

### Docker

```dockerfile
FROM node:24-slim
WORKDIR /app
RUN npm install @micrograph/server-node && mkdir /cache && chown node /cache
USER node
EXPOSE 8080
ENTRYPOINT ["node_modules/.bin/micrograph-server", "--host", "0.0.0.0"]
```

```sh
docker build -t images .
docker run -d -p 127.0.0.1:8080:8080 -e SIGNING_KEY \
  -v "$PWD/images:/images:ro" -v images-cache:/cache \
  images --root /images --cache /cache
```

For a bucket, give the `--s3` options in place of `--root`, and pass the AWS keys with `-e` too. Use a `slim` image and not an `alpine` one, so that the native engine can run.

## Speed and memory

The server comes with the engine as native code for Linux on Intel, AMD and ARM, and WebAssembly for everywhere else. Both give the same images, byte for byte. It picks one when it starts, and prints which one, and why if it isn't native. It doesn't switch later: an image that can't be resized is an error with either.

To be sure of native speed, set `engine` to `native`. The server then refuses to start where native can't run.

| Resized to | Native | WebAssembly |
| --- | --- | --- |
| 800 px JPEG | 129 a second, 110 MB | 90 a second, 187 MB |
| 800 px WebP | 82 a second, 102 MB | 63 a second, 187 MB |
| 2000 px JPEG | 38 a second, 271 MB | 28 a second, 319 MB |

We measured this on 30 December 2026 with five progressive JPEGs of 11 to 24 megapixels, 8 requests at a time, on 4 CPUs of a shared cloud machine, without a cache. Memory is the most the whole server used.

The native engine needs glibc 2.34 or later, as in Debian 12, Ubuntu 22.04 and Amazon Linux 2023. Alpine Linux gets WebAssembly. So do Intel and AMD processors without AVX2 and older ARM ones, such as the Raspberry Pi 4's.

## Settings

| Setting | Command | Purpose |
| --- | --- | --- |
| root | `--root` | The folder of originals |
| s3.bucket | `--s3-bucket` | The bucket of originals, in place of `root` |
| s3.region | `--s3-region` | Its region, `auto` for R2. Default `AWS_REGION` |
| s3.endpoint | `--s3-endpoint` | The address of storage that isn't Amazon's |
| s3.prefix | `--s3-prefix` | Where names start in the bucket, such as `originals/` |
| s3.pathStyle | `--s3-path-style` | Puts the bucket's name in the path |
| s3.credentials | | `{ accessKeyId, secretAccessKey }`. Default the AWS settings of the machine |
| signingKey | `SIGNING_KEY` | At least 32 bytes. Only addresses signed with it work |
| private | API only | Require [expiring private links](#expiring-private-links) |
| maxUrlLifetime | API only | Longest accepted signed lifetime, for example `48h` |
| public | `--public` | Lets unsigned addresses work, in place of `signingKey` |
| cache | `--cache` | A folder for results. Off by default |
| maxCacheBytes | `--cache-size` | How much to keep there. The command takes MB. Default 1 GiB |
| widths | `--widths` | The only sizes to make, such as `400,800`. Others are rounded up to the next one |
| maxAge | `--max-age` | Seconds that browsers keep an image without a version. Default 86400, one day. 0 keeps nothing |
| path | `--path` | Where addresses start. Default `/img` |
| threads | `--threads` | How many images to resize at once. Default one for each core |
| engine | `--engine` | `auto` (default), `native` or `wasm` |
| onError | | A function for errors of the server or its storage. Default `console.error` |

The command also takes `--host`, `--port`, `--tls-cert` and `--tls-key`. It listens on `PORT`, or 8080.

## When an image doesn't load

| Status | Cause |
| --- | --- |
| 400 | An option in the address is not valid, or two don't go together |
| 403 | The signature is missing or invalid, the lifetime is invalid, or the link expired |
| 404 | No image has that name. Names are case-sensitive in a bucket |
| 413 | The image is over 25 MiB or 100 megapixels |
| 422 | The file is damaged, or not a JPEG, WebP, PNG or GIF |
| 502 | The storage refused or didn't answer. The server's log says why |
| 503 | The server was busy for 10 seconds. Give it more CPUs, or put a CDN in front |

## Expiring private links

```js
import { createImageServer } from '@micrograph/server-node';
import { signedUrls } from '@micrograph/core/sign';

const signingKey = process.env.SIGNING_KEY;
const images = await createImageServer({
  root: 'images', signingKey, private: true, maxUrlLifetime: '48h',
});
const image = signedUrls({ signingKey, expiresIn: '24h' });
const url = image({ src: 'family/photo.jpg', width: 400 });
```

Sign only on a trusted server. Durations take positive whole seconds or a suffix of `s`, `m`, `h` or `d`.
Either private mode or a maximum lifetime requires timed links. The server checks the signed issue and expiry times before disk cache access, including HEAD requests. Timed responses use `private, no-store`. Keep clocks in sync and disable any upstream cache that overrides these headers. Older servers may ignore expiry, so upgrade the serving endpoint before issuing timed links. Use separate keys for other services.

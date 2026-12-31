# @micrograph/server-node

An image server for Node. It resizes images from a folder, S3 or Cloudflare R2 when a page asks for them. Part of
[Micrograph](https://micrograph.dev).

```sh
npx @micrograph/server-node --root images --public
```

```html
<img src="http://localhost:8080/img/beach.jpg?width=800&format=auto" alt="">
```

It needs Node 22 or later. `--public` lets anyone ask for any size. On a real site, set `SIGNING_KEY` instead, so that only
addresses your site signed will work:

```sh
export SIGNING_KEY=...   # at least 32 bytes, as from openssl rand -hex 32
npx micrograph-server --s3-bucket my-images --s3-region us-east-1 --cache cache
```

```js
import { signedUrls } from '@micrograph/core/sign';

const image = signedUrls({ endpoint: 'https://images.example.com/img', signingKey: process.env.SIGNING_KEY });
image({ src: 'holiday/beach.jpg', width: 800, format: 'webp' });
```

Or use it in an app you already have, with `node:http` or Express:

```js
import { createServer } from 'node:http';
import { createImageServer } from '@micrograph/server-node';

const images = await createImageServer({ root: 'images', signingKey: process.env.SIGNING_KEY, cache: 'cache' });
createServer(images.handler).listen(8080);
```

- Addresses are the same as for [`@micrograph/cloudflare`](https://micrograph.dev/docs/cloudflare/#address-options).
- With a cache, results stay on disk until the original changes or newer ones need the room.
- Most Linux servers run the native engine. Everything else uses WebAssembly, and the images are the same.
- Originals can be up to 25 MiB.

`npx micrograph-server --help` lists the settings, and the [docs](https://micrograph.dev/docs/server-node/) explain R2, caching and
putting it online.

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

# A dynamic blog

A blog whose cover images come from a content system, in one Cloudflare Worker. The content system gives an image's name in an
R2 bucket. The page asks for the sizes it needs, and the Worker makes each one the first time it is wanted. The pages
send no JavaScript.

To run it here, from the root of the repository:

```sh
npm install
cd examples/dynamic-blog
npm run seed   # puts three images in a local bucket
npm run dev
```

To put it on Cloudflare, which needs the Workers Paid plan for the CPU that resizing takes:

```sh
npx wrangler r2 bucket create dynamic-blog-images
npm run seed -- --remote
npm run deploy
```

Then give the Worker a custom domain, because Cloudflare does not cache on workers.dev.

- `src/content.js` stands in for the content system. Replace it with calls to yours.
- `src/image.js` holds the image settings for the whole site. `widths` there lists every size that may be made.
- `src/index.jsx` serves the pages, and the images at `/img/`, with the same `widths`.

Each image passes the article's `updatedAt` as its `version`. A changed image gets a new address with it, so it shows at once,
and everything else can be cached for a year.

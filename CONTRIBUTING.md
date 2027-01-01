# Working on Micrograph

See the [0.x readiness plan and benchmark results](bench/readiness.md) for the stable Blood prerequisite and HEIC experiments.

## Keeping Blood in sync

The root [workspace.blood](workspace.blood) selects the compiler. With Node and Blood installed, run

```sh
blood toolchain install "$(node native/check-blood.mjs --version)"
npm run check:blood
```

Blood automatically selects the pinned version. Unset `BLOOD_TOOLCHAIN` if an override selects a different compiler.
`npm run verify` checks the workspace pins and server lockfile even on machines without Blood.
CI also downloads the pinned Linux compiler, verifies its SHA-256 and runs the Blood tests.

For an upgrade, update the root pin and the pins in `packages/moderation/engine` and `server-blood`.
Stage the engine and server as in `server-blood/build.sh`, run `blood pkg update` in the staged workspace
and copy its regenerated `package.lock` back to `server-blood/`. Update the release checksum in
`.github/workflows/verify.yml` and record the source tag in `engine/UPSTREAM.md`. Run the checks above,
rebuild the Wasm and native artifacts and run `npm run verify` before committing them together.

## Building and testing

Install the pinned Blood compiler and Clang 16 or later, run `npm install` or `pnpm install`, then `npm run build`. The build ends with Binaryen's `wasm-opt`,
which makes the file about 6% smaller to download and changes no output. It leaves functions with one caller alone,
because the huge ones that inlining makes take V8 about 50 MiB more to compile.

The Wasm is built for size (`--opt s`), a quarter smaller to download than `--opt 3`. The native library still uses `--opt 3`.
Building for size does not unroll short loops or tidy lanes that go through `to_array()` and `from_array()`, so in code that runs
for every pixel or block, write out loops of up to eight steps, move lanes with `swizzle`, and use `@inline(always)`.
`@inline` alone is only a hint.

Check the Blood sources from the repository root with the pinned compiler. The standalone server
has its own dependency lock and grants. Run its build on Linux before testing the staged copy.

```sh
blood check && blood lint --dead && blood test
(cd packages/moderation/engine && blood check && blood lint --dead && blood test)
sh server-blood/build.sh
(cd out/server-blood && blood lint --dead && blood test)
node server-blood/check.mjs
```

Rebuild the three Wasm files with `npm run build`, `npm run build:cells` and
`npm --prefix packages/moderation run build`. See [the upstream notes](engine/UPSTREAM.md) for compiler upgrades.

### Choosing tests

| Command | When to use it |
| --- | --- |
| `npm run test:fast` | Check the Node pool, fixture decoding, GIF handling, responsive URLs, edge requests, compiler pins and CI selection. No site build or compiler needed. |
| `npm run test:changed` | Run Node suites affected by tracked and untracked changes since the merge base with `origin/main`. Pass a different base with `-- <ref>`. Builds site assets when needed. |
| `npm run verify` | Check all packages, generated site, types and tests before releasing. |

The PR workflow reads the complete merge diff. It combines the rules in
[`.github/ci/plan.mjs`](.github/ci/plan.mjs). Keep these rules and `test/ci.test.mjs` in sync when adding dependencies.
Unknown paths and shared engine changes run the broad checks. The slow orientation, quality and variant sweeps
run on Node 24 for those PRs. Node 26 repeats the Node-specific integration suites. The site builds once. The orientation reference uses its generated module, so it runs in that job when selected.
The local changed command covers Node tests only. CI also checks packed installations, browser and Workers
execution, and representative output parity with a fresh engine build when relevant.

Main, version tags and manual runs repeat the non-site suites on both Node versions and add ARM64, Firefox
and WebKit. Scheduled and manual runs also compare the 50-photo corpus against the previous Wasm revision and
exercise the worker pool. No CI job publishes packages.

Run `npm test` with Node 24+ to exercise the committed Wasm, the bundled fixtures and every package in `packages/`.
`npm run verify` is the full check. It also builds the static assets, checks types and the demo scripts, and does a dry run
of npm packaging with a smoke test of the JavaScript and Wasm pair. It takes about a minute. Rebuild the
background simulation separately with `npm run build:cells` after editing `engine/cells`.

To publish, sign in with `npm login`, then run `pnpm release` for every package, or name the ones you want, as in
`pnpm release core` or `pnpm release react vue`. Names are `core`, `vite`, `react`, `vue`, `cloudflare` and `server-node`. Packages
that others need go first. It looks up every version on npm, runs `npm run verify` and prepares every
package before it uploads the first one, so a problem found by then publishes nothing. npm may ask you to approve each package in the browser, and stops
waiting after about five minutes. If a release stops partway, run it again: versions already on npm are skipped.
Add `--dry-run` to do everything except upload.

For a quick benchmark with no extra downloads, run:

```sh
node bench/bench.mjs micrograph 3 worker/public/examples > results.json
python3 bench/sum.py < results.json
```

This five-image smoke test differs from the 50-photo benchmark. Each JSON report records
the platform, input hashes, output sizes, time to load the library, first call, warm samples,
p95/p99, and RSS in MiB. The process peak includes the input set. Warm peak growth is the
increase in the lifetime high-water mark after warm-up. Use a fresh process per library.

The benchmark scripts run from the repository root and need inputs that are not committed:

- `photos/`: JPEGs named `00.jpg`, `01.jpg` and so on. `02.jpg` seeds the variants. The 512 px comparison corpus is pinned in `bench/photo-corpus.json` with source paths and hashes.
- `exif/`: the images from [exif-orientation-examples](https://github.com/recurser/exif-orientation-examples).
- `var/`: `mkdir var && python3 bench/mkvar.py` (needs OpenCV and Pillow).

Then `npm run check`, `npm run variants`, `npm run fuzz`, `node bench/pool.mjs micrograph` (or `sharp`) for every core, or time one library with
`node bench/bench.mjs micrograph 3 | python3 bench/sum.py`. `node bench/webp.mjs <photos>` compares
WebP output with sharp's. `node bench/rd.mjs && python3 bench/rd.py` compares JPEG quality at equal file size across
libraries (needs NumPy, Pillow and scikit-image).

After every engine change, run `npm run quick`, or `npm run quick -- <ref>`. In about two minutes it compares the native and Wasm
builds here with those at `origin/main`, or another ref, on the 50 benchmark images at 512 and 2048 px: time, peak memory with all 50 in one process, and
whether the output is the same. Images that changed get the quality check below. It needs Blood and a C compiler, and
downloads the images to `photos/` the first time. Leave the computer otherwise idle.

Three more need no downloads, and make their inputs from the bundled images:

- `npm run stages` shows how long each stage takes, from reading the file to writing the result, for every input type.
- `npm run quality` compares how images look with the engine you have built and the one on `origin/main`, or another ref with
  `npm run quality -- <ref>`. It covers 12, 24 and 48 MP JPEGs on both sides of the 1/8, 1/4 and 1/2 decode sizes,
  JPEG, WebP and PNG output, and crops. The score is SSIMULACRA2, where 100 is the same as a careful resize by sharp, and
  detail is the share of the finest detail kept. It fails if any case loses over 0.2 points or 0.01 of the detail, comes out over 1% bigger, takes over 5%
  more memory, or moves a smart crop by over 5%. Pictures of what got worse go to `out/bench/quality/`: the careful resize, before
  and now, side by side.
- `npm run regress` runs that after comparing time, memory, output size and download size with the same ref. It fails if a case got over 10% slower or takes over 5% more
  memory, a new process peaks over 15% higher, or the download grew over 3%. Run it before opening a pull request that touches the engine. It takes about two minutes, so leave
  the computer otherwise idle.

`node bench/jpeg.mjs` measures JPEG resizing performance and quality for `/compare` and the docs.
Run `npm run build:native -- --bench` and `JPEG_BENCH_NATIVE=1 node bench/jpeg.mjs`
for an in-process comparison of native Blood, Wasm and Sharp.

For the full 512 px JPEG comparison, run each library in a separate process after building the native benchmark binding:

```sh
node bench/bench.mjs native 3 photos '{"width":512,"height":512}'
node bench/bench.mjs micrograph 3 photos '{"width":512,"height":512}'
node bench/bench.mjs sharp 3 photos '{"width":512,"height":512}'
node bench/throughput.mjs native 4 3 photos 512
node bench/equal-quality.mjs photos 3 512
```

Use `sharp-mozjpeg`, `wasm` and `jsquash` for the other library rows. Change the input path to `worker/public/examples/glasses.jpg` and use nine rounds for the single-photo charts. Pass `"fit":"cover"` for the square crop and `"format":"webp"` for WebP. The equal-quality program uses three workers and evaluates all 50 images against Sharp's quality-80 score.

For the comparisons at the same quality across output sizes, which lead `/compare`:

```sh
node bench/size-sweep.mjs                       # match each photo's quality at six sizes, --webp for WebP
node bench/confirm-sweep.mjs 2048               # score whole images at the size in the headline
node bench/retime.mjs 2048                      # time the libraries in turns at those qualities
node bench/memory.mjs 2048                      # peak memory for one image, in a new process each time
```

`SHARP_THREADS=0` gives sharp a thread for each core.

To see time and memory over a long run on a small server, on Linux as root:

```sh
npm run build:native -- --bench
node bench/long-images.mjs                      # 5,000 different images, about 4 GB, in out/bench/long/
sh bench/long-server.sh native-path out/bench/long/results/native.json # 2 CPU cores, 2 GB, two images at a time, nothing cached
```

The images are random crops of the 50 in `photos/`, at random sizes in JPEG, WebP, PNG and GIF, each with a random size,
crop and output format to make. Every library gets the same images in the same order. Run it again with `micrograph-path`,
`sharp-path` and `sharp-mozjpeg-path`, one at a time, each into its own file without `-path`. Leave `-path` off a library's name to
read the files on the main thread and pass their bytes. `none` only reads the files, which shows how much of the memory is Node's own. Each run
writes the time and peak memory of every image to `out/bench/long/results/`. For the allocator Sharp recommends on Linux,
set `ALLOCATOR` to jemalloc's library and write to `out/bench/long/results/sharp-jemalloc.json`, and so on for each library.
Speed settles within 1,000 images, but Sharp's memory was still climbing at 3,000.
`node bench/long-run.mjs native` does the same without limits, one image after another.

`node bench/long-sum.mjs` turns those results into the time series on `/compare`, in `worker/src/long-run.js`.

The 1200 × 630 share card is rendered from the homepage's cell engine and bundled Geist Pixel font with `node scripts/share-card.mjs` (Python fontTools and Brotli are needed for glyph outlines).


## Layout

- `index.mjs`: what `@micrograph/core` exports. `micrograph.mjs`, `micrograph.wasm`: the library behind it. The other packages
  import `micrograph.mjs` as `@micrograph/core/internal`, which is not documented and can change in any release.
- `node/`: resizing on every core in Node.
- `engine/thumb`: orientation, colour profile and exported entry point.
- `engine/thumb/crop.blood`: picks where a smart crop goes, from two small previews made in the same decode.
- `engine/thumb/faces.blood`: finds faces for smart crops. `faces.py` makes its table, `faces_table.blood`, from OpenCV's.
- `engine/image/jpeg/thumb.blood`: the streaming engine.
- `engine/image/jpeg/thumb_progressive.blood`: the same for progressive files.
- `engine/image/jpeg/encode/codes.blood`: fits the JPEG Huffman codes.
- `engine/image/webp/thumb.blood`: feeds WebP rows to it.
- `engine/image/gif.blood`: streams the first GIF frame into the shared resampler.
- `engine/image/png/thumb.blood`: takes a PNG's image data in pieces and feeds its rows to it. `thumb_open`, `thumb_feed` and
  `thumb_finish` give the wrapper the same, so that it need not copy the whole file into Wasm memory.
- `engine/image/png/stream.blood`: inflates a piece at a time.
- `engine/image/vp8/encode.blood`: the lossy WebP encoder.
- `engine/image`: the rest is what the engine uses of Blood's own `pkg/image`, from v0.0.23. `engine/UPSTREAM.md` lists what differs.
- `engine/cells`: the blood cells behind the Worker's pages, the membrane that keeps them off the form, and the form's
  own parts. `npm run build:cells` writes `worker/public/cells.wasm`.
- `worker/public/field.js`: draws them. `cells.js` moves them on the front page, `smear.js` animates the cells, strands and
  dividers on `/compare` and `/docs`, and `parts.js` makes the pages' buttons, links and fields look like parts of a cell.
- `worker/src/charts.js`: the numbers in the comparison charts, rendered by Astro at `/compare`.
- `site/`: Astro static site for `/docs/*` (Markdown content collections) and `/compare`, with sitemap and SEO metadata. For AI agents it also writes `/llms.txt`, `/llms-full.txt` and each docs page as Markdown, from the same files. `worker/prepare.mjs` builds it into `worker/public/` for Workers Static Assets (`/install` redirects to `/docs`). A test runs the Install page's Node example.
- `heic/`: `@micrograph/core/heic`, HEIC input for the engine in browsers, with the device's own HEVC decoder. It takes the engine from its caller.
- `raw/`: `@micrograph/core/raw`, camera RAW input for the engine, from the JPEG that the camera stored in the file. It does not use the engine.
- `responsive/`: `@micrograph/core/responsive`, `/blurhash` and `/sign`: responsive image attributes for websites, the BlurHash decoder and signed addresses. None of it loads the engine, and only `sign.mjs` needs Node. `address.mjs` reads the addresses, for the two servers.
- `packages/vite`: `@micrograph/vite`, which resizes imported images while a site is built. Its tests need `npm install`.
- `packages/react`, `packages/vue`: `@micrograph/react` and `@micrograph/vue`, the same image component for each.
- `packages/cloudflare`: `@micrograph/cloudflare`, resizing by address. The Worker below uses its files directly, so
  it needs no install.
- `packages/server-node`: `@micrograph/server-node`, the same resizing by address on a Node server. It reads addresses with `responsive/address.mjs`, as `packages/cloudflare` does.
  `native/node.c` is its native engine, built by `npm run build:node` into `packages/server-node/native`. Rebuild and commit both files after every engine change, as with `micrograph.wasm`. A test compares the two.
- `examples/dynamic-blog`: a blog in one Worker, with images from a content system.
- `worker/`: a Cloudflare Worker, described below.
- `bench/`: comparison, variant and fuzzing scripts.

## Cloudflare Worker

From `worker/`:

```sh
npx wrangler deploy
npx wrangler secret put MICROGRAPH_KEY   # paste a long random value
curl --data-binary @image.jpg -H "Authorization: Bearer $MICROGRAPH_KEY" \
  "https://micrograph.<your-subdomain>.workers.dev/?size=800" -o thumb.jpg
```

Add `dpr`, as in `?size=400&dpr=2`, for high-density screens. It is clamped to 1–4 and then lowered
if needed to keep the longest edge within 2000 pixels.

Replace `size` with `width=400&height=400` to crop to a shape. Add `position=top` to choose the part it keeps, or
`fit=inside` to keep the whole image.
Either one alone keeps the image's shape. No side goes over 2000 pixels.

Add `format=webp` or `format=png` to choose the output format.

It also serves [images by address](https://micrograph.dev/docs/cloudflare/) from the `micrograph-images` bucket, at
`https://micrograph.dev/img/<name>`. The same addresses on workers.dev redirect there. Change `host` in
`worker/src/handler.js` and `bucket_name` in `wrangler.jsonc` when deploying a copy.

### The demo

The demo starts in **In browser** mode. A dedicated Web Worker processes your file locally.
Open the line under the samples to switch to **Cloudflare** or to change the format, size and quality. Every change
resizes again by itself, except that your own image is uploaded only once you press **Send to Cloudflare**.
Picking a new image with Cloudflare selected starts an upload. Open the line under the result for its timings. Local errors never trigger cloud processing.
The total excludes fetching example images and displaying the result.

Wrangler runs `node prepare.mjs` from `worker/` before dev and deployment. It copies the engine and
notices to the static asset directory and generates small WebP previews of the examples, and of their close-ups in
`worker/bubbles`. The engine and wrapper
are public downloads for local processing, including when the resize API needs a key.

The API limits uploads to 25 MiB and returns 413 above that. Instances above 64 MiB of linear
memory are retired after the request.

The demo accepts your image or an example. **In browser** offers the ones in `worker/public/examples`. **Cloudflare** offers
`1.jpg` to `4.jpg` from the `micrograph-images` bucket on R2, and Cloudflare caches those originals for a day, but never a resized
result of the demo. `wrangler dev` starts with an empty bucket, so add them first, from `worker/`:
`npx wrangler r2 object put micrograph-images/1.jpg --file 1.jpg --local`.
Every cloud resize is refused until the secret is set, unless `OPEN_FOR_TESTING` is `yes` in
`wrangler.jsonc`, as it is now. Each visitor gets about 60 resizes a minute. Resizing takes more CPU than the 10 ms the
free plan allows, so it needs Workers Paid.

## Native CLI

With Node, the pinned Blood compiler and Clang 16+ on Linux or macOS, run from the repository root:

```sh
npm run build:native
out/micrograph input.jpg result.webp --size 800 --quality 80
out/micrograph input.gif result.png --size 400
out/micrograph input.jpg --sizes 160,400,800,1600
out/micrograph input.jpg result.webp --sizes 320,640 --quality 75
npm run test:native
```

`--sizes` takes up to eight distinct edges (1–4096), written as `input-160.jpg`, etc. An explicit
output path selects the prefix and format, e.g. `result-320.webp`. The image is
decoded once for all of them. If a later output already exists, earlier files remain.

The Blood CLI runs independently of the shared library. The extension selects JPEG, WebP or PNG. The CLI
preserves existing files and only creates new output paths. The parity check compares native
and Wasm output on bundled fixtures. Append input paths with `npm run test:native -- image.png`.

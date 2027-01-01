// Wrangler runs this before dev and deploy. Both environments use the same binary.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { load } from '../micrograph.mjs';
import { decodeBlurhash } from '../responsive/blurhash.mjs';
import { examples } from './src/page.js';

function blurhashToPng(hash) {
  const bmp = Buffer.from(decodeBlurhash(hash).split(',')[1], 'base64');
  const side = 16;
  const raw = Buffer.alloc(side * (1 + side * 3));
  for (let y = 0; y < side; y++) {
    const srcRow = 54 + (side - 1 - y) * side * 3;
    for (let x = 0; x < side; x++) {
      const dst = y * (1 + side * 3) + 1 + x * 3;
      raw[dst] = bmp[srcRow + x * 3 + 2];
      raw[dst + 1] = bmp[srcRow + x * 3 + 1];
      raw[dst + 2] = bmp[srcRow + x * 3];
    }
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const head = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(head));
    return Buffer.concat([len, head, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Wrangler can fire multiple custom builds at once on rapid saves; serialize them so
// concurrent Astro builds never race on site/node_modules/.astro or site/dist.
const lockDir = new URL('../.prepare.lock', import.meta.url);
async function acquireLock() {
  const deadline = Date.now() + 60_000;
  while (true) {
    try {
      await mkdir(lockDir);
      return;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const info = await stat(lockDir);
        if (Date.now() - info.mtimeMs > 60_000) {
          await rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {}
      if (Date.now() > deadline) {
        await rm(lockDir, { recursive: true, force: true });
        continue;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

await acquireLock();
try {
  const assets = new URL('./public/engine/', import.meta.url);
  await mkdir(assets, { recursive: true });
  for (const file of ['micrograph.wasm', 'micrograph.mjs', 'LICENSE-blood', 'THIRD-PARTY-NOTICES.md']) {
    await copyFile(new URL('../' + file, import.meta.url), new URL(file, assets));
  }

  // Render fixed previews once per build instead of on each isolate's first visit.
  const engine = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
  for (const [name] of examples) {
    const input = await readFile(new URL('./public/examples/' + name + '.jpg', import.meta.url));
    const preview = engine.thumbnail(input, { width: 80, height: 60, dpr: 2, format: 'webp' });
    await writeFile(new URL('./public/examples/' + name + '.webp', import.meta.url), preview);
  }
  // What the demo runs through its engine to warm it up, see public/local.js.
  const warm = engine.thumbnail(await readFile(new URL('./public/examples/glasses.jpg', import.meta.url)), { size: 2048 });
  await writeFile(new URL('warm.jpg', assets), warm);
  // Banners for the cropping docs.
  const crops = new URL('./public/examples/crops/', import.meta.url);
  await mkdir(crops, { recursive: true });
  for (const name of ['redlight', 'glasses']) {
    const input = await readFile(new URL('./public/examples/' + name + '.jpg', import.meta.url));
    for (const position of ['center', 'smart']) {
      const banner = engine.thumbnail(input, { width: 400, height: 150, dpr: 2, position, format: 'webp' });
      await writeFile(new URL(`${name}-${position}.webp`, crops), banner);
    }
  }
  // What `fit` and `position` do, for the sizes docs.
  const portrait = await readFile(new URL('./public/examples/redlight.jpg', import.meta.url));
  for (const [name, options] of [['cover', {}], ['top-right', { position: 'top-right' }], ['inside', { fit: 'inside' }]]) {
    const square = engine.thumbnail(portrait, { width: 240, height: 240, dpr: 2, format: 'webp', ...options });
    await writeFile(new URL(`redlight-${name}.webp`, crops), square);
    if (name === 'cover') {
      const blurPng = blurhashToPng(engine.blurhash(square));
      await writeFile(new URL('redlight-blurhash.webp', crops), engine.thumbnail(blurPng, { width: 480, height: 480, enlarge: true, format: 'webp' }));
    }
  }
  await writeFile(new URL('redlight-region.webp', crops), engine.thumbnail(portrait, {
    crop: { left: 0.3, top: 0.15, width: 0.4, height: 0.3 }, width: 160, height: 160, dpr: 2, format: 'webp',
  }));
  // Margin comparison for the sizes & formats docs: 4000 x 2667 resized to 500 x 333, zoomed 3x on the tracks.
  const railway = await readFile(new URL('./public/examples/railway.jpg', import.meta.url));
  for (const margin of [100, 200]) {
    const full = engine.thumbnail(railway, { size: 500, format: 'png', margin });
    const zoom = engine.thumbnail(full, {
      crop: { left: 0.34, top: 0.46, width: 0.32, height: 0.48 },
      width: 480, height: 480, enlarge: true, format: 'webp', quality: 92,
    });
    await writeFile(new URL(`railway-margin-${margin}.webp`, crops), zoom);
  }
  // Close-ups for the round buttons.
  const bubbles = new URL('./public/examples/bubbles/', import.meta.url);
  await mkdir(bubbles, { recursive: true });
  for (const file of await readdir(new URL('./bubbles/', import.meta.url))) {
    const input = await readFile(new URL('./bubbles/' + file, import.meta.url));
    await writeFile(new URL(file, bubbles), engine.thumbnail(input, { size: 112, dpr: 2, format: 'jpeg' }));
  }

  // Build the Astro docs and comparison pages into worker/public for Workers Static Assets.
  const siteDir = join(import.meta.dirname, '..', 'site');
  const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' };
  if (!existsSync(new URL('../site/node_modules', import.meta.url))) {
    execFileSync('npm', ['--prefix', siteDir, 'ci'], { stdio: 'inherit', env });
  }
  execFileSync('npm', ['--prefix', siteDir, 'run', 'build'], { stdio: 'inherit', env });
  const distDir = new URL('../site/dist/', import.meta.url);
  const pubDir = new URL('./public/', import.meta.url);
  for (const stale of ['404.html', '500.html', '_astro', 'compare', 'quality', 'alphabet', 'docs', 'docs.md', 'benchmark-corpus.json', 'llms.txt', 'llms-full.txt', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml']) {
    await rm(new URL(stale, pubDir), { recursive: true, force: true });
  }
  await cp(distDir, pubDir, { recursive: true });
} finally {
  await rm(lockDir, { recursive: true, force: true });
}

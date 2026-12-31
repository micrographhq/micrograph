// Wrangler runs this before dev and deploy. Both environments use the same binary.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { load } from '../micrograph.mjs';
import { examples } from './src/page.js';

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
  for (const [name, options] of [['cover', {}], ['top', { position: 'top' }], ['inside', { fit: 'inside' }]]) {
    const square = engine.thumbnail(portrait, { width: 240, height: 240, dpr: 2, format: 'webp', ...options });
    await writeFile(new URL(`redlight-${name}.webp`, crops), square);
  }
  // Close-ups for the round buttons.
  const bubbles = new URL('./public/examples/bubbles/', import.meta.url);
  await mkdir(bubbles, { recursive: true });
  for (const file of await readdir(new URL('./bubbles/', import.meta.url))) {
    const input = await readFile(new URL('./bubbles/' + file, import.meta.url));
    await writeFile(new URL(file, bubbles), engine.thumbnail(input, { size: 112, dpr: 2, format: 'jpeg' }));
  }

  // Build the Astro docs and comparison pages into worker/public for Workers Static Assets.
  const siteDir = fileURLToPath(new URL('../site', import.meta.url));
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

import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { load } from '@micrograph/core';
import { build, createServer } from 'vite';
import micrograph, { cleanCache } from '../index.mjs';

const root = new URL('../../../', import.meta.url);
const engine = await load(await readFile(new URL('micrograph.wasm', root)));
const folders = [];
after(() => Promise.all(folders.map(folder => rm(folder, { recursive: true, force: true }))));

/** A site whose only module exports `imports`, by name. */
async function site(imports, options = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'micrograph-vite-'));
  folders.push(folder);
  await cp(new URL('worker/public/examples/glasses.jpg', root), join(folder, 'big hero, one.jpg'));
  for (const name of ['clear.webp', 'turn6.webp', 'grey.jpg']) await cp(new URL('test/fixtures/' + name, root), join(folder, name));
  const lines = Object.entries(imports).map(([name, from]) => `export { default as ${name} } from ${JSON.stringify(from)};`);
  await writeFile(join(folder, 'main.js'), lines.join('\n'));
  await writeFile(join(folder, 'index.html'), '<script type="module" src="/main.js"></script>');
  const config = {
    root: folder, configFile: false, logLevel: 'silent', cacheDir: join(folder, 'cache'),
    plugins: [micrograph(options)],
  };
  return { folder, config };
}

/** Builds, and gives the exports with the files. */
async function built(imports, options, extra = {}) {
  const made = await site(imports, options);
  const outDir = join(made.folder, 'dist');
  await build({ ...made.config, ...extra, build: { outDir, emptyOutDir: true, rollupOptions: { input: join(made.folder, 'main.js'), preserveEntrySignatures: 'strict', output: { entryFileNames: 'main.mjs' } }, ...extra.build } });
  return { ...made, outDir, images: await import(pathToFileURL(join(outDir, 'main.mjs'))) };
}

test('a build writes every size and format under hashed names', async () => {
  const { images: { hero }, outDir } = await built({ hero: './big hero, one.jpg?micrograph' }, { widths: [800, 300] });
  const original = engine.inspect(await readFile(new URL('worker/public/examples/glasses.jpg', root)));
  assert.equal(hero.width, 800);
  assert.equal(hero.height, Math.round(800 * original.height / original.width));
  assert.equal(hero.blurhash.length, 28);
  assert.deepEqual(Object.keys(hero.sources), ['webp', 'jpeg']);
  assert.equal(hero.src, hero.sources.webp[1].src);
  for (const [format, copies] of Object.entries(hero.sources)) {
    assert.deepEqual(copies.map(({ width }) => width), [300, 800]);
    for (const { src, width } of copies) {
      assert.match(src, /^\/assets\/big-hero-one-\d+-[\w-]{8}\.(webp|jpg)$/);
      const info = engine.inspect(await readFile(join(outDir, src)));
      assert.deepEqual([info.format, info.width], [format, width]);
    }
  }
  assert.equal((await readdir(join(outDir, 'assets'))).length, 4); // and not the original
});

test('images are not enlarged, are turned upright, and keep their transparency', async () => {
  const { images: { turned, clear }, outDir } = await built({
    turned: './turn6.webp?micrograph', clear: './clear.webp?formats=webp,png&micrograph',
  });
  assert.deepEqual([turned.width, turned.height], [150, 300]);
  assert.equal(turned.sources.webp.length, 1);
  assert.equal(clear.blurhash, undefined);
  assert.deepEqual(Object.keys(clear.sources), ['webp', 'png']);
  assert.equal(engine.inspect(await readFile(join(outDir, clear.sources.png[0].src))).hasAlpha, true);
});

test('source placeholders match the original and leave image bytes unchanged', async () => {
  const { images: { hero, defaultHero } } = await built({
    hero: './big hero, one.jpg?widths=160&placeholder=source-blurhash&micrograph',
    defaultHero: './big hero, one.jpg?widths=160&micrograph',
  });
  assert.equal(hero.blurhash, engine.blurhash(await readFile(new URL('worker/public/examples/glasses.jpg', root))));
  assert.deepEqual(hero.sources, defaultHero.sources);
});

test('an import can have its own options', async () => {
  const { images: { hero, plain } } = await built({
    hero: './big hero, one.jpg?widths=80,160&aspect=1:1&position=smart&formats=jpeg&placeholder=none&micrograph',
    plain: './grey.jpg?url',
  });
  assert.deepEqual([hero.width, hero.height, hero.blurhash], [160, 160, undefined]);
  assert.deepEqual(hero.sources.jpeg.map(({ width }) => width), [80, 160]);
  assert.equal(typeof plain, 'string'); // Vite's own
});

test('a tall crop stops at the highest image the engine writes', async () => {
  const { images: { tall, thin }, outDir } = await built({
    tall: './big hero, one.jpg?widths=400,1600&aspect=1:4&formats=jpeg&placeholder=none&micrograph', // 1600 would be 6400 high
    thin: './big hero, one.jpg?widths=400&aspect=1:6000&formats=jpeg&placeholder=none&micrograph',
  });
  assert.deepEqual([tall.width, tall.height, thin.width, thin.height], [1024, 4096, 1, 4096]);
  assert.deepEqual(tall.sources.jpeg.map(({ width }) => width), [400, 1024]);
  assert.equal(engine.inspect(await readFile(join(outDir, tall.src))).height, 4096);
});

test('a second build uses the cache, and a changed image or option does not', async () => {
  const { config, folder } = await site({ hero: './big hero, one.jpg?micrograph' });
  const cache = join(folder, 'cache/micrograph');
  const run = options => build({ ...config, plugins: [micrograph({ widths: [200], ...options })] });
  await run();
  const [key] = await readdir(cache);
  const { mtimeMs } = await stat(join(cache, key, '200.webp'));
  await run();
  assert.deepEqual(await readdir(cache), [key]);
  assert.equal((await stat(join(cache, key, '200.webp'))).mtimeMs, mtimeMs);
  await run({ quality: 50 });
  assert.equal((await readdir(cache)).length, 2);
  await cp(join(folder, 'grey.jpg'), join(folder, 'big hero, one.jpg'));
  await run();
  assert.equal((await readdir(cache)).length, 3);
});

test('addresses follow base, and server builds agree with client ones', async () => {
  const imports = { hero: './big hero, one.jpg?widths=200&micrograph' };
  const client = await built(imports, {}, { base: '/shop/' });
  const server = await built(imports, {}, { base: '/shop/', build: { ssr: join(client.folder, 'main.js') } });
  assert.match(client.images.hero.src, /^\/shop\/assets\//);
  assert.deepEqual({ ...server.images.hero }, { ...client.images.hero });
  await assert.rejects(readdir(join(server.outDir, 'assets')), { code: 'ENOENT' });
});

test('the development server serves images and follows changes', async () => {
  const { config, folder } = await site({ hero: './big hero, one.jpg?micrograph' }, { widths: [200] });
  const server = await createServer({ ...config, base: '/shop/', server: { port: 0, host: '127.0.0.1' } });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const { hero } = await server.ssrLoadModule('/main.js');
    assert.match(hero.src, /^\/shop\/@micrograph\/[\da-f]{32}\/200\.webp$/);
    const response = await fetch(origin + hero.src);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(engine.inspect(new Uint8Array(await response.arrayBuffer())).width, 200);
    // As a browser imports it.
    const code = await (await fetch(origin + '/shop/big%20hero,%20one.jpg?import&micrograph')).text();
    assert.match(code, /export default \{/);
    assert.equal((await fetch(origin + hero.src.replace('200', '201'))).status, 404);
    await fetch(origin + '/shop/@micrograph/' + '../'.repeat(4) + 'main.js'); // must not end the server

    const changed = new Promise(resolve => server.watcher.once('change', resolve));
    await cp(join(folder, 'grey.jpg'), join(folder, 'big hero, one.jpg'));
    await changed;
    await new Promise(resolve => setTimeout(resolve, 200));
    const next = await server.ssrLoadModule('/main.js');
    assert.notEqual(next.hero.src, hero.src);
  } finally {
    await server.close();
  }
});

test('mistakes are explained', async () => {
  assert.throws(() => micrograph({ formats: ['avif'] }), /formats must be/);
  assert.throws(() => micrograph({ widths: [] }), /widths must be/);
  await assert.rejects(built({ a: './grey.jpg?widths=wide&micrograph' }), /grey\.jpg.*widths must be/s);
  await assert.rejects(built({ a: './grey.jpg?position=smart&micrograph' }), /position needs aspect/);
  const { config, folder } = await site({ a: './drawing.svg?micrograph' });
  await writeFile(join(folder, 'drawing.svg'), '<svg/>');
  await assert.rejects(build(config), /drawing\.svg.*unsupported image/s);
});

test('builds repair missing, corrupt and malformed cache entries and report hits', async () => {
  const { config, folder } = await site({ hero: './big hero, one.jpg?micrograph' });
  const messages = [];
  const run = (report = true) => {
    const plugin = micrograph({ widths: [200], report });
    return build({ ...config, plugins: [plugin, {
      name: 'capture-summary',
      configResolved({ logger }) {
        const info = logger.info.bind(logger);
        logger.info = (line, ...args) => line.startsWith('[micrograph]') ? messages.push(line) : info(line, ...args);
      },
    }] });
  };
  const cache = join(folder, 'cache/micrograph');
  await run();
  assert.match(messages.pop(), /1 image set, 2 generated files, 0 cached files/);
  const directory = join(cache, (await readdir(cache))[0]);
  const file = join(directory, '200.webp');
  const expected = await readFile(file);
  await run();
  assert.match(messages.pop(), /0 generated files, 2 cached files/);
  for (const damage of [
    () => rm(file),
    () => writeFile(file, Buffer.alloc(expected.length)),
    () => writeFile(join(directory, 'image.json'), '{'),
  ]) {
    await damage();
    await run();
    assert.match(messages.pop(), /2 generated files/);
    assert.deepEqual(await readFile(file), expected);
  }
  await run(false);
  assert.equal(messages.length, 0);
});

test('cleanup respects age and dry runs and preserves unrelated data', async () => {
  const { folder } = await built({ hero: './grey.jpg?micrograph' });
  const directory = join(folder, 'cache/micrograph');
  const other = join(directory, 'a'.repeat(32));
  await mkdir(other);
  await writeFile(join(other, 'image.json'), '{}');
  assert.equal(await cleanCache(directory), 0);
  assert.equal(await cleanCache(directory, { olderThanDays: 0, dryRun: true }), 1);
  assert.equal(await cleanCache(directory, { olderThanDays: 0 }), 1);
  assert.deepEqual(await readdir(directory), ['a'.repeat(32)]);
  await assert.rejects(cleanCache(directory, { olderThanDays: -1 }), RangeError);
});

test('two independent builds can repair the same entry', async () => {
  const { config, folder } = await site({ hero: './grey.jpg?micrograph' });
  const run = () => build({ ...config, plugins: [micrograph()], build: { write: false } });
  await run();
  const cache = join(folder, 'cache/micrograph');
  const directory = join(cache, (await readdir(cache))[0]);
  const manifest = join(directory, 'image.json');
  const expected = await readFile(manifest);
  await writeFile(manifest, '{}');
  await Promise.all([run(), run()]);
  assert.deepEqual(await readFile(manifest), expected);
  assert.equal(await cleanCache(cache, { olderThanDays: 0, dryRun: true }), 1);
});

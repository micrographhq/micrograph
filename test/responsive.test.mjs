import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { load } from '../micrograph.mjs';
import { createImages } from '../packages/cloudflare/images.mjs';
import { cropPoint } from '@micrograph/core/internal';
import { readOptions } from '../responsive/address.mjs';
import { png } from './png.mjs';
import { createMicrograph, getImageProps, micrographProvider } from '../responsive/index.mjs';
import { decodeBlurhash } from '../responsive/blurhash.mjs';

const hero = {
  src: '/assets/hero-1600.webp', width: 1600, height: 900,
  sources: {
    webp: [{ src: '/assets/hero-400.webp', width: 400 }, { src: '/assets/hero-1600.webp', width: 1600 }],
    jpeg: [{ src: '/assets/hero-400.jpg', width: 400 }, { src: '/assets/hero-1600.jpg', width: 1600 }],
  },
  blurhash: 'LC6b45t78_M{_Nt7DiRP%#ogMxV@',
};
const addresses = srcset => srcset.split(', ').map(entry => entry.split(' '));

test('what a page imports never loads the engine or Node', async () => {
  const { exports } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  const waiting = ['./responsive', './blurhash', './raw', './heic'].map(entry => new URL('.' + exports[entry].default, import.meta.url).href);
  const seen = new Set();
  for (const file of waiting) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, name] of (await readFile(new URL(file), 'utf8')).matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
      assert.match(name, /^\.\//, `${file} imports ${name}`);
      waiting.push(new URL(name, file).href);
    }
  }
  assert.ok(seen.size >= 8);
});

test('a static image offers every copy and keeps its shape', () => {
  assert.deepEqual(getImageProps({ src: hero, alt: 'Mountains' }), {
    sources: [{
      type: 'image/webp',
      srcset: '/assets/hero-400.webp 400w, /assets/hero-1600.webp 1600w',
      sizes: '(max-width: 1600px) 100vw, 1600px',
    }],
    img: {
      src: '/assets/hero-1600.jpg',
      srcset: '/assets/hero-400.jpg 400w, /assets/hero-1600.jpg 1600w',
      sizes: '(max-width: 1600px) 100vw, 1600px',
      alt: 'Mountains', width: 1600, height: 900, loading: 'lazy', decoding: 'async',
      style: { backgroundColor: '#383e40' },
    },
  });
});

test('src comes last, so that lazy loading is set before it', () => {
  assert.deepEqual(Object.keys(getImageProps({ src: hero }).img).slice(-3), ['sizes', 'srcset', 'src']);
});

test('a static image given one side works out the other', () => {
  const { img } = getImageProps({ src: hero, width: 800 });
  assert.deepEqual([img.width, img.height, img.sizes], [800, 450, '800px']);
  const tall = getImageProps({ src: hero, height: 90 }).img;
  assert.deepEqual([tall.width, tall.height, tall.sizes], [160, 90, '160px']);
});

test('the browser crops a static image, and loads enough pixels for it', () => {
  const { img } = getImageProps({ src: hero, width: 90, height: 90, position: 'top-left' });
  assert.equal(img.sizes, '160px');
  assert.equal(img.style.objectFit, 'cover');
  assert.equal(img.style.objectPosition, 'top left');
  assert.equal(getImageProps({ src: hero, width: 90, height: 90, position: [0.25, 1] }).img.style.objectPosition, '25% 100%');
  assert.equal(getImageProps({ src: hero, width: 90, height: 90, position: 'smart' }).img.style.objectPosition, undefined);
  const inside = getImageProps({ src: hero, width: 90, height: 90, fit: 'inside' }).img;
  assert.equal(inside.sizes, '90px');
  assert.deepEqual(inside.style, { objectFit: 'contain' }); // no placeholder in the empty part of the box
});

test('a dynamic image fills the window from the configured widths', () => {
  const { sources, img } = createMicrograph({ endpoint: 'https://images.example.com/', widths: [800, 400] })
    .getImageProps({ src: 'posts/cover.jpg' });
  assert.deepEqual(sources, [{
    type: 'image/webp', sizes: '100vw',
    srcset: 'https://images.example.com/posts/cover.jpg?width=400&quality=80&format=webp 400w, '
      + 'https://images.example.com/posts/cover.jpg?width=800&quality=80&format=webp 800w',
  }]);
  assert.equal(img.src, 'https://images.example.com/posts/cover.jpg?width=800&quality=80&format=jpeg');
  assert.equal('width' in img, false);
});

test('a dynamic image at a known width asks for one and two times the pixels', () => {
  const { sources, img } = getImageProps({ src: 'me.jpg', width: '80', height: 60, fit: 'cover', position: 'smart' });
  assert.equal(sources[0].sizes, '80px');
  assert.deepEqual(addresses(sources[0].srcset), [
    ['/img/me.jpg?width=80&height=60&fit=cover&position=smart&quality=80&format=webp', '80w'],
    ['/img/me.jpg?width=160&height=120&fit=cover&position=smart&quality=80&format=webp', '160w'],
  ]);
  assert.deepEqual([img.width, img.height, img.style], [80, 60, {}]);
});

test('a width with sizes uses the configured widths up to twice that width, or the next one up', () => {
  const widths = props => addresses(getImageProps({ src: 'a.jpg', sizes: '50vw', ...props }).img.srcset).map(([, at]) => at);
  assert.deepEqual(widths({ width: 600 }), ['400w', '800w', '1200w']);
  assert.deepEqual(widths({ width: 400 }), ['400w', '800w']);
  assert.deepEqual(widths({ width: 399 }), ['400w', '800w']);
  assert.deepEqual(widths({ width: 401 }), ['400w', '800w', '1200w']);
  assert.deepEqual(widths({ width: 900 }), ['400w', '800w', '1200w', '1600w']); // no width is large enough
  assert.deepEqual(widths({ width: 100 }), ['100w', '200w']);
  const unordered = createMicrograph({ widths: [1600, 400, 1200, 800] }).getImageProps({ src: 'a.jpg', sizes: '50vw', width: 399 });
  assert.deepEqual(addresses(unordered.img.srcset).map(([, at]) => at), ['400w', '800w']);
});

test('with only a height, the browser chooses by density', () => {
  const { img } = getImageProps({ src: 'a.jpg', height: 50, format: 'png' });
  assert.equal(img.srcset, '/img/a.jpg?height=50&format=png 1x, /img/a.jpg?height=100&format=png 2x');
  assert.equal(img.sizes, undefined);
});

test('large sizes stop at the longest side without changing shape', () => {
  const sizes = props => addresses(getImageProps({ src: 'a.jpg', format: 'webp', ...props }).img.srcset)
    .map(([src]) => new URL(src, 'https://x').searchParams).map(q => [q.get('width'), q.get('height')]);
  assert.deepEqual(sizes({ width: 1500 }), [['1500', null], ['2000', null]]);
  assert.deepEqual(sizes({ width: 800, height: 1600 }), [['800', '1600'], ['1000', '2000']]);
  assert.deepEqual(sizes({ width: 3000, height: 1500 }), [['2000', '1000']]);
  assert.deepEqual(sizes({ height: 3000 }), [[null, '2000']]);
});

test('names are escaped, and addresses of the Worker are read back', () => {
  const at = (src, endpoint) => micrographProvider({ endpoint })({ src, width: 400, format: 'webp' });
  assert.equal(at('/été/a b,c?.jpg'), '/img/%C3%A9t%C3%A9/a%20b%2Cc%3F.jpg?width=400&format=webp');
  assert.equal(at('/img/a%20b.jpg?width=9'), '/img/a%20b.jpg?width=400&format=webp');
  assert.equal(at('https://i.example.com/img/a.jpg', 'https://i.example.com/img'), 'https://i.example.com/img/a.jpg?width=400&format=webp');
  assert.equal(at('/img/a.jpg?width=9&v=2'), '/img/a.jpg?width=400&format=webp&v=2');
  for (const other of ['https://example.com/a.jpg', '//example.com/a.jpg', 'data:image/gif;base64,AA', 'blob:x']) assert.equal(at(other), null);
});

test('images the Worker cannot serve are left as they are', () => {
  const { sources, img } = getImageProps({ src: 'https://example.com/a.jpg', width: 40, height: 40 });
  assert.deepEqual(sources, []);
  assert.deepEqual([img.src, img.srcset, img.sizes, img.style], ['https://example.com/a.jpg', undefined, undefined, { objectFit: 'cover' }]);
  assert.equal(getImageProps({ src: 'a.jpg', unoptimized: true }).img.src, 'a.jpg');
  assert.equal(getImageProps({ src: hero, unoptimized: true }).img.src, hero.src);
  for (const src of [undefined, null, '']) assert.equal('src' in getImageProps({ src, alt: 'None' }).img, false);
});

test('one format needs no <source>', () => {
  assert.deepEqual(getImageProps({ src: hero, format: 'webp' }).sources, []);
  assert.match(getImageProps({ src: hero, format: 'webp' }).img.src, /1600\.webp$/);
  assert.match(getImageProps({ src: hero, format: 'png' }).img.src, /1600\.jpg$/); // not built, so every copy is offered
});

test('a version goes in the address', () => {
  const src = props => getImageProps({ src: '/img/a.jpg?v=1', width: 80, format: 'webp', ...props }).img.src;
  assert.equal(src({ version: '2 b' }), '/img/a.jpg?width=160&quality=80&format=webp&v=2+b');
  assert.match(src({ version: 0 }), /&v=0$/);
});

test('configured widths are the only ones asked for, once each', () => {
  const srcset = props => createMicrograph({ widths: [1600, 400, 800, 1200], formats: ['webp'] })
    .getImageProps({ src: 'a.jpg', ...props }).img.srcset;
  const sizes = props => addresses(srcset(props)).map(([src, at]) => {
    const query = new URL(src, 'https://x').searchParams;
    return [query.get('width'), query.get('height'), at];
  });
  assert.deepEqual(sizes({ width: 300, height: 900 }), [['400', '1200', '400w']]);
  assert.deepEqual(sizes({ width: 300 }), [['400', null, '400w'], ['800', null, '800w']]);
  assert.deepEqual(sizes({ height: 320 }), [[null, '400', '1.25x'], [null, '800', '2.5x']]);
  assert.deepEqual(sizes({ width: 20, height: 1000 }), [['40', '2000', '40w']]); // none fits
  assert.deepEqual(sizes({}).map(([, , at]) => at), ['400w', '800w', '1200w', '1600w']);
});

test('settings that would give broken attributes are refused', () => {
  assert.throws(() => createMicrograph({ widths: [] }), /^RangeError: widths must be/);
  assert.throws(() => createMicrograph({ widths: [400, NaN] }), /^RangeError: widths must be/);
  assert.throws(() => createMicrograph({ formats: [] }), /at least one format/);
  assert.throws(() => createMicrograph({ formats: ['auto', 'jpeg'] }), /'auto' must be the only format/);
});

test('a provider replaces the Worker', () => {
  const provider = ({ src, width, format }) => `https://cdn.example/${width}/${format}/${src}`;
  assert.equal(createMicrograph({ provider, formats: ['webp'], widths: [300] }).getImageProps({ src: 'a' }).img.srcset, 'https://cdn.example/300/webp/a 300w');
  assert.match(getImageProps({ src: 'a', provider }).img.src, /^https:\/\/cdn\.example\/1600\/jpeg/);
});

test('priority images load first', () => {
  const { img } = getImageProps({ src: hero, priority: true });
  assert.deepEqual([img.loading, img.fetchpriority], ['eager', 'high']);
});

test('placeholders', () => {
  const style = props => getImageProps({ src: 'a.jpg', ...props }).img.style;
  assert.deepEqual(style({}), {});
  assert.deepEqual(style({ placeholder: 'tomato' }), { backgroundColor: 'tomato' });
  assert.deepEqual(getImageProps({ src: hero, placeholder: 'none' }).img.style, {});
  const { getImageProps: decoded } = createMicrograph({ decodeBlurhash });
  assert.match(decoded({ src: 'a.jpg', blurhash: hero.blurhash }).img.style.backgroundImage, /^url\("data:image\/bmp;base64,[\w+/=]+"\)$/);
  assert.equal(decodeBlurhash('LC6b'), null);
});

test('a decoded BlurHash has the colours of the image in their places', async () => {
  const engine = await load(await readFile(new URL('../micrograph.wasm', import.meta.url)));
  const color = (x, y) => y < 32 ? (x < 32 ? [255, 0, 0] : [0, 255, 0]) : (x < 32 ? [0, 0, 255] : [255, 255, 255]);
  const image = png(64, 64, 2, 8, color);
  const bmp = Buffer.from(decodeBlurhash(engine.blurhash(image, { componentsX: 5, componentsY: 5 })).split(',')[1], 'base64');
  assert.equal(bmp.toString('latin1', 0, 2), 'BM');
  assert.equal(bmp.readUInt32LE(2), bmp.length);
  assert.deepEqual([bmp.readInt32LE(18), bmp.readInt32LE(22), bmp.readUInt16LE(28)], [16, 16, 24]);
  for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) {
    const at = 54 + ((15 - y) * 16 + x) * 3;
    const [b, g, r] = bmp.subarray(at, at + 3);
    color(x * 4, y * 4).forEach((v, i) => assert.ok(Math.abs(v - [r, g, b][i]) < 128, `${x},${y}: ${[r, g, b]}`));
  }
});

test('the Worker accepts every address made here', async () => {
  const asked = [];
  const resize = async (input, options) => (asked.push(options), { result: new Uint8Array(1) });
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  const names = [];
  const env = { IMAGES: { get: async name => (names.push(name), { size: 1, body: new Blob(['x']).stream() }) } };
  const worker = createImages(resize);
  const cases = [
    {}, { width: 80 }, { height: 80 }, { width: 80, height: 60 }, { width: 33.4, height: 1700, position: 'top-left' },
    { width: 80, height: 60, position: [0.5, 0.2] }, { width: 80, height: 60, fit: 'inside', position: 'top' },
    { width: 300, height: 200, position: 'smart', sizes: '50vw' }, { format: 'png' },
  ];
  for (const props of cases) {
    const { sources, img } = getImageProps({ src: 'posts/a b?.jpg', ...props });
    for (const [src, at] of [...sources, img].flatMap(({ srcset }) => addresses(srcset))) {
      const url = new URL(src, 'https://example.com');
      const response = await worker.fetch(new Request(url), env, { waitUntil() {} });
      assert.equal(response.status, 200, src);
      // Nothing was clamped, so the width in srcset is true and crops keep their shape.
      const { width, height, dpr } = readOptions(url.searchParams);
      assert.equal(dpr, 1);
      if (at.endsWith('w')) assert.equal(width + 'w', at);
      if (url.searchParams.has('height')) assert.equal(String(height), url.searchParams.get('height'));
    }
  }
  assert.deepEqual([...new Set(names)], ['posts/a b?.jpg']);
  assert.ok(asked.some(options => options.position === 'smart'));
});

test('the servers read a position as the engine does', () => {
  const names = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
  for (const text of [...names, '0,1', '0.25,0.5', '1.5,0', '.,1', '0,0,0', 'middle', 'constructor']) {
    const wanted = cropPoint(/\d/.test(text) ? text.split(',').map(Number) : text);
    assert.deepEqual(readOptions(new URLSearchParams({ width: 80, height: 80, position: text }))?.position ?? null, wanted, text);
  }
});

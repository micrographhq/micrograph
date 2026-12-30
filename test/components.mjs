// The checks every framework's component passes, so that they all behave alike.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createMicrograph } from '../responsive/index.mjs';
import { decodeBlurhash } from '../responsive/blurhash.mjs';

const copies = extension => [400, 1600].map(width => ({ src: `/assets/hero-${width}.${extension}`, width }));
export const hero = {
  src: '/assets/hero-1600.webp', width: 1600, height: 900,
  sources: { webp: copies('webp'), jpeg: copies('jpg') }, blurhash: 'LC6b45t78_M{_Nt7DiRP%#ogMxV@',
};
const config = { endpoint: 'https://images.example.com/img', widths: [300, 600], decodeBlurhash };
const cases = {
  static: { src: hero, alt: 'Mountains' },
  dynamic: { src: 'posts/cover.jpg', alt: 'A "cover" & more' },
  'smart crop': { src: 'me.jpg', width: 80, height: 80, fit: 'cover', position: 'smart', alt: 'Avatar' },
  'static crop': { src: hero, width: 80, height: 80, position: [0.5, 0.2], alt: '' },
  version: { src: 'a.jpg', version: 7, width: 200, alt: '' },
  priority: { src: hero, priority: true, sizes: '50vw', alt: '' },
  'one format': { src: 'a.jpg', format: 'png', height: 40, alt: '' },
  colour: { src: 'a.jpg', placeholder: 'tomato', quality: 50, loading: 'eager', alt: '' },
  'other site': { src: 'https://example.com/a.jpg', alt: '' },
  provider: { src: 'a', provider: ({ src, width }) => `https://cdn.example/${width}/${src}`, alt: '' },
  unoptimized: { src: hero, unoptimized: true, placeholder: 'none', alt: '' },
  missing: { src: null, alt: 'No cover' },
};

/**
 * `render(settings, props)` gives HTML from a server, with the default component when there are no settings.
 * `hydrate(settings, props, container)` takes that HTML over in a browser, and gives a promise.
 */
export function checkComponent({ render, hydrate }) {
  for (const [name, props] of Object.entries(cases)) for (const settings of [undefined, config]) {
    test(`${name}, ${settings ? 'configured' : 'default'}`, async () => {
      const { window } = new JSDOM(`<div>${await render(settings, props)}</div>`);
      const container = window.document.querySelector('div');
      const expected = createMicrograph(settings).getImageProps(props);
      check(container, expected);

      const complaints = [];
      const { error, warn } = console;
      const globals = { window, document: window.document };
      for (const kind of ['Element', 'HTMLElement', 'SVGElement', 'MathMLElement', 'Node', 'HTMLIFrameElement', 'CSSStyleDeclaration']) globals[kind] = window[kind];
      const before = Object.keys(globals).map(key => [key, globalThis[key]]);
      Object.assign(globalThis, globals);
      console.error = console.warn = (...message) => complaints.push(message.join(' '));
      try {
        const image = container.querySelector('img');
        await hydrate(settings, props, container);
        assert.equal(container.querySelector('img'), image, 'the image was made again');
      } finally {
        Object.assign(console, { error, warn });
        for (const [key, value] of before) globalThis[key] = value;
      }
      assert.deepEqual(complaints, []);
      check(container, expected);
    });
  }

  test('other attributes go on the image, and styles are added to', async () => {
    const { window } = new JSDOM(await render(undefined, { ...cases.static, class: 'wide', id: 'hero', style: { color: 'red' } }));
    const image = window.document.querySelector('picture > img');
    assert.deepEqual([image.className, image.id, image.style.color, image.style.backgroundColor], ['wide', 'hero', 'red', 'rgb(56, 62, 64)']);
  });
}

function check(container, { sources, img: { style, ...img } }) {
  const attributes = element => Object.fromEntries([...element.attributes].filter(({ name }) => name !== 'style').map(({ name, value }) => [name, value]));
  const text = props => Object.fromEntries(Object.entries(props).map(([name, value]) => [name, String(value)]));
  assert.equal(container.children.length, 1);
  assert.equal(container.firstElementChild.localName, sources.length ? 'picture' : 'img');
  assert.deepEqual([...container.querySelectorAll('source')].map(attributes), sources.map(text));
  const image = container.querySelector('img');
  assert.deepEqual(attributes(image), text(img));
  const wanted = Object.assign(container.ownerDocument.createElement('img').style, style);
  assert.equal(image.style.cssText, wanted.cssText);
}

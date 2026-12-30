import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { checkComponent } from '../../../test/components.mjs';
import { createImage, Image } from '../index.mjs';

const app = (settings, props) => createSSRApp(() => h(settings ? createImage(settings) : Image, props));

checkComponent({
  render: (settings, props) => renderToString(app(settings, props)),
  hydrate: async (settings, props, container) => { app(settings, props).mount(container); },
});

test('sizes can be written as text in a template', async () => {
  assert.match(await renderToString(app(undefined, { src: 'a.jpg', width: '80', alt: '' })), /width=160&amp;quality/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { checkComponent, hero } from '../../../test/components.mjs';
import { createImage, Image } from '../index.mjs';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const element = (settings, { class: className, ...props }) => createElement(settings ? createImage(settings) : Image, { ...props, className });

checkComponent({
  render: (settings, props) => renderToString(element(settings, props)),
  hydrate: (settings, props, container) => act(() => hydrateRoot(container, element(settings, props), {
    onRecoverableError: error => console.error(error.message),
  })),
});

test('a ref gives the image', () => {
  const ref = { current: null };
  const image = Image.render({ src: hero, alt: '' }, ref).props.children.at(-1);
  assert.equal(image.type, 'img');
  assert.equal(image.props.ref, ref);
});

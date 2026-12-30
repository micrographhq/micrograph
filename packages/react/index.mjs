import * as React from 'react';
import { createMicrograph } from '@micrograph/core/responsive';

const { createElement, forwardRef } = React;
// React 19 knows this attribute by its DOM name. Earlier versions pass on only the HTML one.
const PRIORITY = 'use' in React ? 'fetchPriority' : 'fetchpriority';

/** An image component with its own settings, such as where the Worker is. */
export function createImage(config) {
  const { getImageProps } = createMicrograph(config);
  return forwardRef(function Image({
    src, alt, width, height, sizes, quality, format, fit, position, placeholder, blurhash, version,
    loading, priority, unoptimized, provider, style, ...rest
  }, ref) {
    const { sources, img: { srcset, src: address, fetchpriority, ...img } } = getImageProps({
      src, alt, width, height, sizes, quality, format, fit, position, placeholder, blurhash, version,
      loading, priority, unoptimized, provider,
    });
    const image = createElement('img', {
      ref, ...rest, ...img, [PRIORITY]: fetchpriority, style: { ...img.style, ...style }, srcSet: srcset, src: address,
    });
    if (!sources.length) return image;
    // The <picture> takes no part in layout, so the image can be styled as if it were alone.
    return createElement('picture', { style: { display: 'contents' } },
      ...sources.map(({ type, srcset, sizes }) => createElement('source', { type, srcSet: srcset, sizes })),
      image);
  });
}

/** An imported image, or one from a Worker at '/img' on the same site. */
export const Image = /* @__PURE__ */ createImage();

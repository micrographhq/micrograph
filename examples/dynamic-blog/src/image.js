import { decodeBlurhash } from '@micrograph/core/blurhash';
import { createImage } from '@micrograph/react';

// Every width the pages ask for, so nobody can have others made: the article widths, and one and two times the square.
export const widths = [160, 320, 400, 800, 1200, 1600];

/** The site's image component. `endpoint` is left out, because the same Worker serves images at /img. */
export const Image = createImage({
  widths,
  formats: ['auto'], // the Worker answers with WebP where the browser reads it
  decodeBlurhash,
});

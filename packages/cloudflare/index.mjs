import wasm from '@micrograph/core/micrograph.wasm';
import { load } from '@micrograph/core';
import { createImages } from './images.mjs';
import { createResizer } from './resizer.mjs';
import { s3Storage } from './storage.mjs';

/** A Worker that resizes images from R2 or S3-compatible storage by address: `export default resizer();` */
export function resizer(options = {}) {
  const source = options.s3 === undefined ? undefined : s3Storage(options.s3);
  return createImages(createResizer(load, wasm), options, source);
}

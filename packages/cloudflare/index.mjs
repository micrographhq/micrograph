import wasm from '@micrograph/core/micrograph.wasm';
import { load } from '@micrograph/core';
import { createImages } from './images.mjs';
import { createResizer } from './resizer.mjs';

/** A Worker that resizes images from an R2 bucket by address: `export default resizer();` */
export const resizer = (options) => createImages(createResizer(load, wasm), options);

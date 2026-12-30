import wasm from '../../micrograph.wasm';
import { createHandler } from './handler.js';

const { fetch, images } = createHandler(wasm);

export default { fetch };
// Resizes for /img/, behind Cloudflare's shared cache, which wrangler.jsonc turns on for this export alone.
export const Images = images;

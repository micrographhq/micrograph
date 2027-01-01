import wasm from '../../micrograph.wasm';
import cells from '../public/cells.wasm';
import { createHandler } from './handler.js';

const { fetch, images, scheduled } = createHandler(wasm, cells);

export default { fetch, scheduled };
// Resizes for /img/, behind Cloudflare's shared cache, which wrangler.jsonc turns on for this export alone.
export const Images = images;

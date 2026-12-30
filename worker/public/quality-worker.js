// Makes both sides of /quality away from the page: the engine's result, and the original at the same size.
import { load } from './engine/micrograph.mjs';
import { distance, place, shrink, smartPoints } from './reference.js';

let engine;
const ready = () => engine ??= fetch('/engine/micrograph.wasm').then(async (response) => {
  if (!response.ok) throw new Error('Could not load the engine.');
  return load(await WebAssembly.compileStreaming(response));
}).catch((error) => { engine = undefined; throw error; });

let image; // the one in use: its bytes, its pixels as the browser reads them, and what the engine says about it
let made = ''; // which reference the page already has

const canvas = (width, height) => new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });

async function open(file) {
  image?.bitmap.close();
  image = undefined;
  made = '';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { orientation, hasAlpha } = (await ready()).inspect(bytes);
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This browser can’t show the original.'); });
  image = { bytes, bitmap, orientation, hasAlpha, width: bitmap.width, height: bitmap.height };
}

/** Where the engine put a smart crop: the possible one that looks most like the result. */
function find(result, options) {
  const scale = Math.min(1, 160 / Math.max(result.width, result.height));
  const w = Math.max(1, Math.round(result.width * scale)), h = Math.max(1, Math.round(result.height * scale));
  const context = canvas(w, h);
  context.imageSmoothingQuality = 'high';
  const look = (...from) => {
    context.fillStyle = 'white';
    context.fillRect(0, 0, w, h);
    context.drawImage(...from, 0, 0, w, h);
    return context.getImageData(0, 0, w, h).data;
  };
  const wanted = look(result, 0, 0, result.width, result.height);
  let best, least = Infinity;
  for (const point of smartPoints(image, options)) {
    const at = place(image, { w: result.width, h: result.height }, options, point);
    const far = distance(wanted, look(image.bitmap, at.left, at.top, at.w * at.across, at.h * at.down));
    if (far < least) [best, least] = [point, far];
  }
  return best;
}

function reference(at, white) {
  let context;
  const read = (x, y, width, height) => {
    context ??= canvas(width, height);
    context.globalCompositeOperation = 'copy';
    context.drawImage(image.bitmap, x, y, width, height, 0, 0, width, height);
    if (white) {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = 'white';
      context.fillRect(0, 0, width, height);
    }
    return context.getImageData(0, 0, width, height).data;
  };
  return createImageBitmap(new ImageData(shrink(read, image, at), at.w, at.h));
}

self.onmessage = async ({ data: { id, file, options } }) => {
  try {
    if (file) await open(file);
    if (!image) throw new Error('Choose another image.');
    const { bytes, bloodMs } = (await ready())[Symbol.for('micrograph.internal')].measure(image.bytes, options);
    const blob = new Blob([bytes], { type: 'image/' + options.format });
    const ours = await createImageBitmap(blob);
    const point = options.position === 'smart' ? find(ours, options) : undefined;
    const at = place(image, { w: ours.width, h: ours.height }, options, point);
    const white = image.hasAlpha && options.format === 'jpeg'; // which the engine fills in, as JPEG can't be transparent
    const key = JSON.stringify([at, white]);
    const original = key === made ? undefined : await reference(at, white);
    made = key;
    const { width, height } = image;
    self.postMessage({ id, ours, original, bloodMs, size: bytes.length, from: { width, height, size: image.bytes.length } },
      [ours, original].filter(Boolean));
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) engine = undefined;
    self.postMessage({ id, error: error.message });
  }
};

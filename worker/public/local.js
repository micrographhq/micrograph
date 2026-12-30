import { load } from './engine/micrograph.mjs';

const INTERNAL = Symbol.for('micrograph.internal'); // where `measure` is, which times the engine alone
let engine;
// Loads the engine once. A failed load is forgotten, so the next image tries again.
const ready = () => engine ??= initialize().catch((error) => {
  engine = undefined;
  throw error;
});
async function initialize() {
  const response = await fetch('/engine/micrograph.wasm');
  if (!response.ok) throw new Error('Could not load the local engine.');
  return load(await WebAssembly.compileStreaming(response));
}
ready().catch(() => {}); // before there is an image

// Exercise downscaling and the selected encoder first. Yield before trying a second format.
let used = false;
async function rehearse(format) {
  if (used) return;
  const [{ [INTERNAL]: { measure } }, response] = await Promise.all([ready(), fetch('/engine/warm.jpg', { priority: 'low' })]);
  if (!response.ok) return;
  const input = new Uint8Array(await response.arrayBuffer());
  if (used) return;
  measure(input, { size: 512, format });
  if (format === 'png') return;
  await new Promise(resolve => setTimeout(resolve, 0));
  if (!used) measure(input, { size: 512, format: format === 'jpeg' ? 'webp' : 'jpeg' });
}

self.onmessage = async ({ data: { warm, file, options } }) => {
  if (warm) return rehearse(warm).catch(() => {});
  used = true;
  try {
    const start = performance.now();
    const { [INTERNAL]: { measure } } = await ready();
    const loaded = performance.now();
    const input = new Uint8Array(await file.arrayBuffer());
    const read = performance.now();
    const { bytes, bloodMs } = measure(input, options);
    const blob = new Blob([bytes], { type: 'image/' + options.format });
    self.postMessage({ blob, started: performance.timeOrigin + start, setup: loaded - start, read: read - loaded, bloodMs });
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) engine = undefined;
    self.postMessage({ error: error.message });
  }
};

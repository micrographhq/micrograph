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

// Browsers run Wasm slowly until each function has been used a few times, and a progressive JPEG (every sample) is
// decoded by different functions than a baseline one (most cameras). So rehearse both, over and over, in the chosen
// format and another. At 256 px these shrink as far as a 4000 px image does at 512. Pauses let a real image go first,
// and let the browser swap in the faster code.
const ROUNDS = 6;
let used = false;
async function rehearse(format) {
  if (used) return;
  const [{ [INTERNAL]: { measure } }, ...inputs] = await Promise.all([ready(), ...['/warm-progressive.jpg', '/engine/warm.jpg'].map(async (path) => {
    const response = await fetch(path, { priority: 'low' });
    if (!response.ok) throw new Error('Could not load ' + path);
    return new Uint8Array(await response.arrayBuffer());
  })]);
  const formats = [format, format === 'jpeg' ? 'webp' : 'jpeg'];
  for (let round = 0; round < ROUNDS; round++) {
    for (const [i, input] of inputs.entries()) {
      if (used) return;
      measure(input, { size: 256, format: formats[(round + i) % 2] });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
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

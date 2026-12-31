// Dedicated module worker. Serve the matching JS, WASM and model from this tree.
import { load } from '../../index.mjs';
import { loadModerator } from './index.mjs';

async function bytes(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + path);
  return response.arrayBuffer();
}

async function open() {
  const [core, wasm, model] = await Promise.all([
    bytes('../../micrograph.wasm'), bytes('moderation.wasm'), bytes('model.bin')
  ]);
  return loadModerator({ engine: await load(core), wasm, model });
}

let ready;
self.onmessage = async ({ data: { id, input, options } }) => {
  try {
    ready ??= open().catch(error => {
      ready = undefined;
      throw error;
    });
    const result = (await ready).check(input, options);
    self.postMessage({ id, ...result });
  } catch (error) {
    self.postMessage({ id, verdict: 'unsure', error: error.message });
  }
};

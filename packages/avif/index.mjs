import { readPng } from './png.mjs';

/**
 * Loads the encoder. `wasm` is this package's avif.wasm. `engine` is one from `load` in @micrograph/core, which reads and
 * resizes images. Only `thumbnail` needs it.
 */
export async function loadAvif({ wasm, engine }) {
  const loaded = await WebAssembly.instantiate(wasm, {});
  const e = (loaded.instance ?? loaded).exports;
  e.__wasm_call_ctors?.();

  function encode({ data, width, height }, { quality = 80, profile = new Uint8Array() } = {}) {
    if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new RangeError('quality must be a whole number from 1 to 100');
    for (const side of [width, height]) {
      if (!Number.isInteger(side) || side < 1 || side > 16384) throw new RangeError('AVIF images can be 1 to 16384 pixels each way');
    }
    const channels = data.length / (width * height);
    if (channels !== 3 && channels !== 4) throw new RangeError('data must have 3 or 4 bytes for each pixel');
    // The file takes the place of the pixels. A tiny image needs a little more than it had.
    const length = data.length + 2 * profile.length + 4096;
    const p = e.blood_alloc(length, 16) >>> 0;
    if (!p) throw new Error('out of memory');
    try {
      const memory = new Uint8Array(e.memory.buffer);
      memory.set(data, p);
      memory.set(profile, p + data.length);
      const size = Number(e.avif_encode(p, length, width, height, channels, quality, profile.length));
      if (!size) throw new Error('image could not be encoded');
      return new Uint8Array(e.memory.buffer, p, size).slice();
    } finally {
      e.blood_free(p, length);
    }
  }

  return {
    encode,
    async thumbnail(input, { quality, ...options } = {}) {
      if (!engine) throw new Error('thumbnail needs an engine from @micrograph/core');
      if (options.format !== undefined) throw new RangeError('format is always AVIF here');
      const image = await readPng(engine.thumbnail(input, { ...options, format: 'png' }));
      return encode(image, { quality, profile: image.profile });
    },
    get memoryBytes() { return e.memory.buffer.byteLength; },
  };
}

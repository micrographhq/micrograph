// How the model saw images when it was tested: no longer than this on either side, then stretched to its own square.
const SIZE = 448;

/**
 * Unpacks the model. `engine` is one from `load` in @micrograph/core, which reads the images. `wasm` and `model` are
 * this package's moderation.wasm and model.bin.
 */
export async function loadModerator({ engine, wasm, model }) {
  const loaded = await WebAssembly.instantiate(wasm, {});
  const e = (loaded.instance ?? loaded).exports;
  e.__wasm_call_ctors?.();

  function allocate(length) {
    const p = e.blood_alloc(length, 16) >>> 0;
    if (!p) throw new Error('out of memory');
    return p;
  }

  /** Copies in some bytes, and sets aside 8 for the answer, for the length of one call. */
  function borrow(source, use) {
    const bytes = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source);
    const p = allocate(bytes.length);
    let out;
    try {
      out = allocate(8);
      new Uint8Array(e.memory.buffer).set(bytes, p);
      return use(p, bytes.length, out);
    } finally {
      e.blood_free(p, bytes.length);
      if (out) e.blood_free(out, 8);
    }
  }

  const handle = borrow(model, (p, length, out) => {
    if (e.moderation_open(p, length, out, 1) < 0) throw new Error('damaged model');
    return new BigUint64Array(e.memory.buffer, out, 1)[0];
  });

  return {
    check(input, { clear = 0.2, explicit = 0.8 } = {}) {
      if (!(clear >= 0 && clear <= explicit && explicit <= 1)) throw new RangeError('clear and explicit must go up from 0 to 1');
      const png = engine.thumbnail(input, { size: SIZE, format: 'png' });
      const score = borrow(png, (p, length, out) => {
        if (e.moderation_check(handle, p, length, out, 1) < 0) throw new Error('image could not be checked');
        return new Float32Array(e.memory.buffer, out, 1)[0];
      });
      return { score, verdict: score < clear ? 'clear' : score > explicit ? 'explicit' : 'unsure' };
    },
    get memoryBytes() { return e.memory.buffer.byteLength; },
  };
}

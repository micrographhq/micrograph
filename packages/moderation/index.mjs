const MODEL_SHA256 = 'd6ae7491e059892c5ab1d587d133501fef96600f5ff770d428155846dadd96a8';
const internal = Symbol.for('micrograph.internal');

// Core decodes only frame one. Never authorize the whole animation from it.
function multipleFrames(bytes) {
  if (bytes[0] === 0x47) {
    const table = flags => flags & 128 ? 6 << (flags & 7) : 0;
    let frames = 0, p = 13 + table(bytes[10]);
    while (p < bytes.length) {
      const tag = bytes[p++];
      if (tag === 0x3b) return false;
      if (tag === 0x21) p++;
      else if (tag === 0x2c) {
        if (++frames > 1) return true;
        p += 10 + table(bytes[p + 8]);
      } else return true;
      while (bytes[p]) p += bytes[p] + 1;
      p++;
    }
    return true;
  }
  if (bytes[0] === 0x52) return bytes[12] === 0x56 && bytes[15] === 0x58 && !!(bytes[20] & 2);
  if (bytes[0] !== 0x89) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = 8; p + 12 <= bytes.length; p += 12 + view.getUint32(p)) {
    const tag = view.getUint32(p + 4);
    if (tag === 0x6163544c) return true; // acTL
    if (tag === 0x49444154) break; // IDAT
  }
  return false;
}

/**
 * Unpacks the model. `engine` is one from `load` in @micrograph/core, which reads the images. `wasm` and `model` are
 * this package's moderation.wasm and model.bin.
 */
export async function loadModerator({ engine, wasm, model }) {
  const pixels = engine[internal]?.moderationPixels;
  if (!pixels) throw new Error('moderation requires matching micrograph core and WASM builds');
  const snapshot = new Uint8Array(ArrayBuffer.isView(model)
    ? new Uint8Array(model.buffer, model.byteOffset, model.byteLength) : new Uint8Array(model));
  const hash = await crypto.subtle.digest('SHA-256', snapshot);
  if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== MODEL_SHA256) {
    throw new Error('damaged model');
  }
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

  const handle = borrow(snapshot, (p, length, out) => {
    if (e.moderation_open(p, length, out, 1) < 0) throw new Error('damaged model');
    return new BigUint64Array(e.memory.buffer, out, 1)[0];
  });

  return {
    check(input, { clear = 0.2, explicit = 0.8, merges = 44, retry = false } = {}) {
      if (!(clear >= 0 && clear <= explicit && explicit <= 1)) throw new RangeError('clear and explicit must go up from 0 to 1');
      if (!Number.isInteger(merges) || merges < 0 || merges > 44) throw new RangeError('merges must be 0 to 44');
      const animated = multipleFrames(input);
      const score = borrow(pixels(input), (p, length, out) => {
        function run(count) {
          if (e.moderation_rgb(handle, p, length, count, out, 1) < 0) throw new Error('image could not be checked');
          const value = new Float32Array(e.memory.buffer, out, 1)[0];
          if (!Number.isFinite(value)) throw new Error('invalid model score');
          return value;
        }
        const first = run(merges);
        return retry && merges && !animated && first >= clear && first <= explicit ? run(0) : first;
      });
      return { score, verdict: animated ? 'unsure' : score < clear ? 'clear' : score > explicit ? 'explicit' : 'unsure' };
    },
    get memoryBytes() { return e.memory.buffer.byteLength; },
  };
}

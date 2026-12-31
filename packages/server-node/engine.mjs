import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { getSystemErrorName } from 'node:util';
import { createPool, release } from '@micrograph/core/node';
import { createTurns } from './turns.mjs';

const MAX_PIXELS = 100_000_000;
export const TOO_LARGE = 'image too large';
const ERRORS = { '-1': 'unsupported image', '-2': 'malformed image', '-3': TOO_LARGE };
const FORMATS = ['jpeg', 'webp', 'png'];

/**
 * Resizes `threads` images at once, natively or with WebAssembly, which give the same bytes. 'auto' is native where that
 * works, which is settled here and not for each image. `nativeError` then says why it didn't. `resize` takes `{ path }` or `{ bytes }`, which are empty afterwards, and gives `{ format, image }`.
 */
export function openEngine(threads, engine = 'auto') {
  if (!['auto', 'native', 'wasm'].includes(engine)) throw new RangeError("engine must be 'auto', 'native' or 'wasm'");
  if (engine === 'wasm') return wasmEngine(threads);
  try {
    return nativeEngine(loadAddon(), threads);
  } catch (error) {
    if (engine === 'native') throw new Error(`the native engine can't run here: ${error.message}`, { cause: error });
    return { ...wasmEngine(threads), nativeError: error };
  }
}

// Fails on too old a glibc, on Alpine's musl, and on a processor without the instructions that it needs.
function loadAddon() {
  const system = `${process.platform}-${process.arch}`;
  const path = fileURLToPath(new URL(`./native/${system}.node`, import.meta.url));
  if (!existsSync(path)) throw new Error(`there is no build for ${system}`);
  return createRequire(import.meta.url)(path);
}

function nativeEngine(addon, threads) {
  const takeTurn = createTurns(threads);
  return {
    kind: 'native',
    async resize({ path, bytes }, { size, width = size, height = size, dpr = 1, fit, position = [0.5, 0.5], crop, enlarge, quality, format }) {
      const [x, y] = position === 'smart' ? [-1, -1] : position;
      const { left, top, width: across, height: down } = crop ?? { left: 0, top: 0, width: 1, height: 1 };
      const request = Float64Array.of(Math.round(width * dpr), Math.round(height * dpr), (fit === 'cover' ? 1 : 0) + (enlarge ? 2 : 0), x, y, quality, 100,
        FORMATS.indexOf(format), left, top, across, down); // -1 for auto
      const done = await takeTurn();
      try {
        const result = await addon.resize(path ?? bytes, request, MAX_PIXELS);
        if (result.status > 0) {
          const code = getSystemErrorName(-result.status);
          throw Object.assign(new Error(`${code} while resizing ${path ?? 'an image'}`), { code });
        }
        if (result.status) throw new Error(ERRORS[result.status] ?? 'the image could not be resized');
        return { format: FORMATS[result.format], image: result.image };
      } finally {
        done();
        if (bytes) release(bytes);
      }
    },
    async close() {},
  };
}

function wasmEngine(threads) {
  const pool = createPool({ threads });
  return {
    kind: 'wasm',
    async resize({ path, bytes }, options) {
      // Reads a file twice. The second time comes from the system's memory, and keeping the bytes in between was no
      // faster and took more memory. Bytes go without `transfer` the first time, as they are needed again.
      const { width, height, hasAlpha } = await pool.inspect(bytes ?? { path });
      if (width * height > MAX_PIXELS) throw new Error(TOO_LARGE);
      const format = options.format === 'auto' ? (hasAlpha ? 'png' : 'jpeg') : options.format;
      return { format, image: await pool.thumbnail(bytes ? { bytes, transfer: true } : { path }, { ...options, format }) };
    },
    close: () => pool.close(),
  };
}

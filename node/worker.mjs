import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { load, release } from '../micrograph.mjs';

const { module, maxRetainedBytes, maxEstimatedBytes, maxRasterPixels } = workerData;
let engine;

// The pool sends one job at a time.
parentPort.on('message', async ({ path, bytes, options, operation }) => {
  try {
    bytes ??= readImage(path);
    engine ??= await load(module, { maxEstimatedBytes, maxRasterPixels });
    const result = engine[operation](bytes, options);
    const transfer = [result].flat().filter(one => one instanceof Uint8Array).map(image => image.buffer);
    parentPort.postMessage({ result }, transfer);
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) engine = undefined;
    parentPort.postMessage({ error, code: error.code }); // a copied error loses its code, such as ENOENT
  }
  if (engine?.memoryBytes > maxRetainedBytes) engine = undefined; // memory never shrinks
  if (bytes) release(bytes);
});

/**
 * Reads a file into a buffer that can be resized, though it never is. V8 takes the memory for one straight from the
 * system and gives it back when released, where the system's allocator would keep it: about 30 MiB less in a long run.
 */
function readImage(path) {
  const file = openSync(path);
  try {
    const { size } = fstatSync(file);
    const bytes = new Uint8Array(new ArrayBuffer(size, { maxByteLength: size }));
    for (let at = 0, read; at < size; at += read) {
      read = readSync(file, bytes, at, size - at, null);
      if (!read) return bytes.subarray(0, at); // the file got shorter meanwhile
    }
    return bytes;
  } finally {
    closeSync(file);
  }
}

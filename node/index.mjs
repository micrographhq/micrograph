import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

export { release } from '../micrograph.mjs';

let wasm, shared;
/** Compiled once, for every thread of every pool. */
const compile = async () => WebAssembly.compile(await readFile(new URL('../micrograph.wasm', import.meta.url)));

/** Resizes an image on a pool shared by the whole process, with a thread for each core. */
export function thumbnail(input, options) {
  shared ??= createPool();
  return shared.thumbnail(input, options);
}

export function blurhash(input, options) {
  shared ??= createPool();
  return shared.blurhash(input, options);
}

export function variants(input, requests) {
  shared ??= createPool();
  return shared.variants(input, requests);
}

export function inspect(input) {
  shared ??= createPool();
  return shared.inspect(input);
}

/** A separate pool, to choose the number of threads or to stop them with close(). */
export function createPool({
  threads = availableParallelism(), maxQueuedImages = Infinity, maxQueuedBytes = Infinity,
  maxRetainedBytes = 160 * 2 ** 20, maxEstimatedBytes = Infinity, maxRasterPixels = Infinity,
} = {}) {
  for (const [name, value] of Object.entries({ maxQueuedImages, maxQueuedBytes, maxRetainedBytes, maxEstimatedBytes })) {
    if (value !== Infinity && (!Number.isSafeInteger(value) || value < 0)) {
      throw new RangeError(name + ' must be a non-negative safe integer or Infinity');
    }
  }
  if (maxRasterPixels !== Infinity && (!Number.isSafeInteger(maxRasterPixels) || maxRasterPixels < 1)) {
    throw new RangeError('maxRasterPixels must be a positive integer or Infinity');
  }
  if (!Number.isInteger(threads) || threads < 1) throw new RangeError('threads must be a whole number from 1');
  const jobs = new Set(), waiting = [], idle = [], workers = new Set();
  let closed = false, starting = 0, queuedBytes = 0;

  function submit(input, options, operation = 'thumbnail') {
    const job = run(input, options, operation);
    const done = () => jobs.delete(settled);
    const settled = job.then(done, done);
    jobs.add(settled);
    return job;
  }

  return {
    thumbnail(input, options) { return submit(input, options); },
    variants(input, requests) { return submit(input, requests, 'variants'); },
    blurhash(input, options) { return submit(input, options, 'blurhash'); },
    inspect(input) { return submit(input, undefined, 'inspect'); },
    async *thumbnails(inputs, options) {
      // Pull only one wave at a time, preserving source order and backpressure.
      let batch = [];
      for await (const input of inputs) {
        batch.push(input);
        if (batch.length === threads) {
          yield* await Promise.all(batch.map(image => submit(image, options)));
          batch = [];
        }
      }
      yield* await Promise.all(batch.map(image => submit(image, options)));
    },
    close,
    [Symbol.asyncDispose]: close,
  };

  async function close() {
    closed = true;
    await Promise.all(jobs);
    await Promise.all([...workers].map(worker => worker.terminate()));
  }

  async function run(input, options, operation) {
    if (closed) throw new Error('the pool is closed');
    const source = open(input);
    return new Promise((resolve, reject) => {
      const job = { ...source, options, operation, resolve, reject };
      if (idle.length) return dispatch(idle.pop(), job);
      // Reserve slots before compilation so a cold burst cannot bypass admission.
      if (workers.size + starting < threads) return launch(job);
      const retained = job.bytes?.buffer.byteLength ?? 0; // a file is read only when its turn comes
      if (waiting.length >= maxQueuedImages || retained > maxQueuedBytes - queuedBytes) {
        return reject(new RangeError('resize queue is full'));
      }
      queuedBytes += retained;
      waiting.push({ ...job, retained });
    });
  }

  function dequeue() {
    const job = waiting.shift();
    if (job) queuedBytes -= job.retained;
    return job;
  }

  async function launch(job) {
    starting++;
    try {
      const module = await (wasm ??= compile());
      dispatch(start(module), job);
    } catch (error) {
      job.reject(error);
      if (waiting.length) launch(dequeue());
    } finally {
      starting--;
    }
  }

  function start(module) {
    // Flags such as --input-type are for the program, and can stop a thread from starting.
    const workerData = { module, maxRetainedBytes, maxEstimatedBytes, maxRasterPixels };
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData, execArgv: [] });
    workers.add(worker);
    worker.on('message', ({ error, code, result }) => {
      const { resolve, reject } = worker.job;
      if (error) reject(typeof code === 'string' ? Object.assign(error, { code }) : error);
      else resolve(result);
      next(worker);
    });
    // A thread that dies takes only its own image with it.
    worker.on('error', error => {
      worker.job?.reject(error);
      worker.job = undefined;
    });
    worker.on('exit', () => {
      workers.delete(worker);
      if (idle.includes(worker)) idle.splice(idle.indexOf(worker), 1);
      worker.job?.reject(new Error('the resizing thread stopped'));
      if (waiting.length) launch(dequeue());
    });
    return worker;
  }

  function next(worker) {
    dispatch(worker, dequeue());
  }

  function dispatch(worker, job) {
    worker.job = job;
    if (!job) {
      idle.push(worker);
      worker.unref(); // an idle pool lets the process end
      return;
    }
    worker.ref();
    try {
      const { path, options, operation } = job;
      let { bytes } = job;
      const isShared = bytes?.buffer instanceof SharedArrayBuffer;
      // Copied only now, so images in the queue take no extra memory. The caller keeps the original, unless it was
      // handed over. An image in shared memory needs no copy.
      const isWhole = bytes?.byteLength === bytes?.buffer.byteLength;
      if (bytes && !isShared && !(job.transfer && isWhole)) bytes = new Uint8Array(bytes);
      worker.postMessage({ path, bytes, options, operation }, bytes && !isShared ? [bytes.buffer] : []);
    } catch (error) {
      job.reject(error);
      queueMicrotask(() => next(worker));
    }
  }
}

/** What the caller passed in, as bytes or the path of a file. A plain string is refused, so that text can't open a file by mistake. */
function open(input) {
  if (input instanceof Uint8Array) return { bytes: input };
  if (input?.bytes instanceof Uint8Array) return { bytes: input.bytes, transfer: input.transfer === true };
  if (typeof input?.path === 'string') return { path: input.path };
  if (input?.path instanceof URL) return { path: fileURLToPath(input.path) };
  throw new TypeError('expected JPEG, WebP, PNG or GIF bytes as Uint8Array, { bytes, transfer } or { path }');
}

// Resizes every image from bench/long-images.mjs in one process and records each image's time and the memory while it ran.
// Linux only, since it reads /proc.
//   node bench/long-run.mjs native|micrograph|sharp|sharp-mozjpeg|none [results.json] [images at once]
// Add -path to a library's name, such as sharp-path, and it reads the files itself. The charts on /compare are made that way.
// With two or more at once, Micrograph uses that many worker threads (the package's own pool for Wasm) and sharp its own
// threads, as each would on a server. bench/long-server.sh runs it with 2 CPUs and 2 GB.
// Nothing is cached: every image is different, each is read from disk when its turn comes and its result is dropped,
// sharp's cache is off, and Node collects garbage when it likes. `none` only reads the files, to show Node's own share.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

const directory = 'out/bench/long/';

function loadNative() {
  const { thumbnail } = createRequire(import.meta.url)('../out/micrograph-bench.node');
  const formats = ['jpeg', 'webp', 'png'];
  return (bytes, { width, height, fit, format, quality }) => thumbnail(bytes, width, height, quality, fit === 'cover', formats.indexOf(format));
}

const libraries = {
  none: () => () => ({ length: 0 }),

  async micrograph(lanes) {
    if (lanes > 1 || process.argv[2].endsWith('-path')) { // only the pool reads files
      const { createPool } = await import('../node/index.mjs');
      return createPool({ threads: lanes }).thumbnail;
    }
    const { load } = await import('../micrograph.mjs');
    const engine = await load(readFileSync('micrograph.wasm'));
    return (bytes, request) => engine.thumbnail(bytes, request);
  },

  native(lanes) {
    const here = loadNative(); // held by this thread too, as unloading the library while its last thread stops can crash
    if (lanes === 1) return (input, request) => here(input.path ? readFileSync(input.path) : input, request);
    const idle = Array.from({ length: lanes }, () => new Worker(import.meta.filename));
    return (input, request) => new Promise((resolve, reject) => {
      const worker = idle.pop();
      worker.once('message', ({ result, error }) => {
        idle.push(worker);
        if (error) reject(new Error(error));
        else resolve(result);
      });
      const own = !input.path && input.byteLength === input.buffer.byteLength; // small files share a buffer, which can't be handed over
      worker.postMessage({ input, request }, own ? [input.buffer] : []);
    });
  },

  async sharp(lanes, mozjpeg = false) {
    const { default: sharp } = await import('sharp');
    sharp.cache(false);
    sharp.concurrency(Number(process.env.SHARP_THREADS ?? 1));
    return (bytes, { width, height, fit, format, quality }) => {
      const image = sharp(bytes, { failOn: 'none' }).rotate().resize(width, height, { fit, withoutEnlargement: true });
      return (format === 'jpeg' ? image.jpeg({ quality, mozjpeg }) : format === 'webp' ? image.webp({ quality }) : image.png()).toBuffer();
    };
  },

  'sharp-mozjpeg': (lanes) => libraries.sharp(lanes, true),
};

if (isMainThread) await main();
else {
  const resize = loadNative();
  parentPort.on('message', ({ input, request }) => {
    try {
      const bytes = input.path ? readFileSync(input.path) : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
      const result = resize(bytes, request);
      parentPort.postMessage({ result }, [result.buffer]);
    } catch (error) {
      parentPort.postMessage({ error: String(error) });
    }
  });
}

async function main() {
  const [, , name, output = `${directory}results/${name}.json`, atOnce = '1'] = process.argv;
  const lanes = Number(atOnce);
  const jobs = JSON.parse(readFileSync(directory + 'jobs.json'));
  const status = key => Number(readFileSync('/proc/self/status', 'latin1').match(new RegExp(key + ':\\s+(\\d+)'))[1]) / 1024;
  const resetPeak = () => writeFileSync('/proc/self/clear_refs', '5');

  const each = { at: [], ms: [], peak: [] }, failed = []; // in the order the images finish
  let next = 0, bytesOut = 0;
  resetPeak();
  const before = status('VmRSS');
  const fromPath = name.endsWith('-path');
  const resize = await libraries[name.replace('-path', '')](lanes);
  const loaded = status('VmHWM') - before;
  const cpu = process.cpuUsage(), started = performance.now();
  resetPeak();
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < jobs.length) {
      const { file, request } = jobs[next++];
      const path = directory + 'images/' + file;
      const input = fromPath ? name.startsWith('sharp') ? path : { path } : lanes === 1 ? readFileSync(path) : await readFile(path);
      const from = performance.now();
      try {
        const { length } = await resize(input, request); // first, as the other lanes add to the total meanwhile
        bytesOut += length;
      } catch (error) {
        failed.push({ file, error: String(error) });
      }
      each.ms.push(performance.now() - from);
      each.at.push((performance.now() - started) / 1000);
      each.peak.push(status('VmHWM') - before); // since the last image finished
      resetPeak();
      await tick();
    }
  }));
  const { user, system } = process.cpuUsage(cpu), seconds = each.at.at(-1);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify({
    name, images: jobs.length, lanes, cores: availableParallelism(), before, loaded, seconds, cpu: (user + system) / 1e6, bytes: bytesOut, failed,
    ...Object.fromEntries(Object.entries(each).map(([key, values]) => [key, values.map(value => Math.round(value * 100) / 100)])),
  }));

  const sorted = each.ms.toSorted((a, b) => a - b), at = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(1);
  console.log(`${name}: ${jobs.length} images, ${lanes} at once on ${availableParallelism()} cores, ${failed.length} failed. ${seconds.toFixed(1)} s, ${(jobs.length / seconds).toFixed(1)} a second.`);
  console.log(`  ms: median ${at(0.5)}, p95 ${at(0.95)}, p99 ${at(0.99)}, most ${at(1)}. Peak ${Math.max(loaded, ...each.peak).toFixed(0)} MiB above an empty Node, CPU ${((user + system) / 1e6).toFixed(1)} s`);
  process.exit(0);
}

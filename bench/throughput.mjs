// Measure sustained JPEG resizing with one or four workers sharing the input corpus.
import { readdirSync, readFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { make } from './libs.mjs';

const peak = () => process.resourceUsage().maxRSS / 1024;
const rss = () => process.memoryUsage.rss() / 1048576;

if (!isMainThread) {
  const resize = await make(workerData.name, { width: workerData.size, height: workerData.size });
  const photos = workerData.photos.map(photo => Buffer.from(photo));
  for (const photo of photos.slice(0, 3)) await resize(photo, 80);
  parentPort.postMessage({ ready: true });
  parentPort.on('message', async passes => {
    for (let i = 0; i < passes; i++) for (const photo of photos) await resize(photo, 80);
    parentPort.postMessage({ done: true });
  });
} else {
  const [, , name, workerCount = '4', passCount = '3', directory = 'photos', edge = '512'] = process.argv;
  const count = Number(workerCount), passes = Number(passCount), size = Number(edge);
  if (!name || !Number.isInteger(count) || count < 1 || !Number.isInteger(passes) || passes < 1 || !Number.isInteger(size) || size < 1 || size > 4096) throw new Error('Usage: node bench/throughput.mjs library [workers] [passes] [directory] [size]');
  const photos = readdirSync(directory).filter(name => /\.jpe?g$/i.test(name)).sort().map(name => {
    const source = readFileSync(`${directory}/${name}`);
    const buffer = new SharedArrayBuffer(source.length);
    new Uint8Array(buffer).set(source);
    return buffer;
  });
  if (!photos.length) throw new Error('No JPEGs found');
  // Collect the transient input copies before establishing the memory baseline.
  globalThis.gc?.();
  const baseline = rss(), baselinePeak = peak();
  const workers = Array.from({ length: count }, (_, index) => new Worker(new URL(import.meta.url), {
    workerData: { name, size, photos: photos.filter((_, i) => i % count === index) },
  }));
  function message(worker) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
      };
      const onMessage = value => { cleanup(); resolve(value); };
      const onError = error => { cleanup(); reject(error); };
      const onExit = code => onError(new Error(`Benchmark worker exited ${code}`));
      worker.once('message', onMessage);
      worker.once('error', onError);
      worker.once('exit', onExit);
    });
  }
  try {
    await Promise.all(workers.map(message));
    const completion = workers.map(message);
    const start = performance.now();
    for (const worker of workers) worker.postMessage(passes);
    await Promise.all(completion);
    const seconds = (performance.now() - start) / 1000;
    const max = peak();
    console.log(JSON.stringify({ name, size, workers: count, passes, photos: photos.length, seconds, perSecond: photos.length * passes / seconds, baseline, baselinePeak, peak: max, peakGrowth: max - baselinePeak }));
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

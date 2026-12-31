// npm run quick [-- ref]. A check for every engine change, in about three minutes: the native and Wasm builds here against the
// ones at a Git ref, origin/main by default, on the 50 benchmark images at 512 and 2048 px. The two take turns, each time in a new process
// that resizes all 50. Any image that comes out different is scored against a careful resize, as in bench/quality.mjs.
// Fails when a build takes over 5% longer or 15% more memory, native and Wasm disagree, or an image goes over a quality limit.
// Needs Blood and a C compiler. Downloads the images to photos/ the first time (about 290 MB).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SIZES = [512, 2048], ROUNDS = 3, SLOWER = 1.05, HUNGRIER = 1.15;
const { source, tree, photos } = JSON.parse(readFileSync('bench/photo-corpus.json'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const run = (command, args, options) => execFileSync(command, args, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28, ...options });

if (process.argv[2] === '--child') await child(...process.argv.slice(3));
else if (process.argv[2] === '--download') await download();
else await compare(process.argv[2] ?? 'origin/main');

/** Resizes every image once with the build in `folder`. */
async function child(folder, build, edge) {
  const size = Number(edge);
  const images = photos.map(({ file }) => readFileSync('photos/' + file)); // before the memory starting point
  const at = path => pathToFileURL(resolve(folder, path));
  const peak = () => process.resourceUsage().maxRSS / 1024;
  const before = peak();
  let resize;
  if (build === 'native') {
    const { createRequire } = await import('node:module');
    const { thumbnail } = createRequire(import.meta.url)(resolve(folder, 'out/micrograph-bench.node'));
    resize = bytes => thumbnail(bytes, size, size, 80);
  } else {
    const { load } = await import(at('micrograph.mjs'));
    const engine = await load(readFileSync(at('micrograph.wasm')));
    resize = bytes => engine.thumbnail(bytes, { size });
  }
  const times = [], hashes = [], lengths = [];
  resize(images[0]); // compiling is not timed
  for (const bytes of images) {
    const start = performance.now();
    const output = resize(bytes);
    times.push(performance.now() - start);
    lengths.push(output.byteLength);
    hashes.push(digest(output));
    output.buffer.transfer(0); // so that uncollected results don't blur the engine's own memory
  }
  console.log(JSON.stringify({ times, hashes, lengths, memory: peak() - before }));
  process.exit(0);
}

async function compare(ref) {
  await download();
  const folders = [prepare(ref), '.'];
  run('sh', ['native/build.sh', '--bench']);
  const { change } = await import('./sides.mjs');
  const rows = {}, changed = new Map(), problems = [];
  for (const size of SIZES) {
    const made = {};
    for (const build of ['native', 'wasm']) {
      const results = [[], []];
      for (let round = 0; round < ROUNDS; round++) {
        for (const side of round % 2 ? [1, 0] : [0, 1]) {
          results[side].push(JSON.parse(run(process.execPath, [import.meta.filename, '--child', folders[side], build, size])));
        }
      }
      // The fastest time for each image, and the middle of the peaks.
      const times = results.map(list => photos.reduce((sum, _, i) => sum + Math.min(...list.map(one => one.times[i])), 0) / photos.length);
      const memory = results.map(list => list.map(one => one.memory).sort((a, b) => a - b)[ROUNDS >> 1]);
      const [old, now] = results.map(([one]) => one.hashes);
      const different = photos.filter((_, i) => old[i] !== now[i]);
      made[build] = now;
      for (const { file } of different) changed.set(`${file} to ${size} px`, { name: `${file} to ${size} px`, path: 'photos/' + file, options: { size } });
      const name = `${build}, ${size} px`;
      if (times[1] > times[0] * SLOWER) problems.push(name + ' is slower');
      if (memory[1] > memory[0] * HUNGRIER) problems.push(name + ' takes more memory');
      rows[name] = {
        'before ms': +times[0].toFixed(1), 'now ms': +times[1].toFixed(1), time: change(...times),
        'before MiB': +memory[0].toFixed(1), 'now MiB': +memory[1].toFixed(1), memory: change(...memory),
        output: different.length ? `${different.length} of ${photos.length} changed` : 'same bytes',
      };
    }
    if (made.native.some((hash, i) => hash !== made.wasm[i])) problems.push(`native and Wasm disagree at ${size} px`);
  }
  console.table(rows);
  if (changed.size) {
    const { quality } = await import('./quality.mjs');
    if (!await quality(ref, [...changed.values()])) problems.push('images went over a quality limit');
  }
  console.log(problems.length ? 'Failed against ' + ref + ': ' + problems.join(', ') : 'Passed against ' + ref);
  if (problems.length) process.exitCode = 1;
}

/** The engine at `ref`, with its own native build, in out/bench/. Kept for the next run. */
function prepare(ref) {
  const commit = String(run('git', ['rev-parse', '--verify', ref + '^{commit}'])).trim();
  const folder = 'out/bench/engine-' + commit.slice(0, 12);
  if (existsSync(folder)) return folder;
  const partial = folder + '.partial';
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  const tar = run('git', ['archive', commit, 'engine', 'native', 'workspace.blood', 'micrograph.mjs', 'micrograph.wasm']);
  execFileSync('tar', ['-x', '-C', partial], { input: tar });
  // An engine from before the benchmark binding was added gets the one here. It changes its input, so that is copied first.
  const old = !existsSync(join(partial, 'native/bench.c'));
  if (old) cpSync('native', join(partial, 'native'), { recursive: true });
  run('sh', ['native/build.sh', '--bench'], { cwd: partial, env: { ...process.env, BENCH_FLAGS: old ? '-DCOPY_INPUT' : '' } });
  renameSync(partial, folder);
  return folder;
}

async function download() {
  mkdirSync('photos', { recursive: true });
  const missing = photos.filter(({ file }) => !existsSync(join('photos', file)));
  if (missing.length) console.log(`Downloading ${missing.length} images from ${source}`);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let photo; (photo = missing.pop());) {
      const response = await fetch(source.replace('github.com', 'raw.githubusercontent.com') + '/' + tree + '/' + encodeURI(photo.source));
      if (!response.ok) throw new Error(`${response.status} for ${photo.source}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (digest(bytes) !== photo.sha256) throw new Error(`${photo.source} is not the image the benchmark used`);
      writeFileSync(join('photos', photo.file), bytes);
    }
  }));
}

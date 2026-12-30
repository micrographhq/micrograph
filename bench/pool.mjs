// node bench/pool.mjs micrograph|engine|sharp [passes]: every photo in photos/ at once, to 800 px JPEGs.
import { readdirSync, readFileSync } from 'node:fs';

const [, , library = 'micrograph', passes = 3] = process.argv;
const photos = readdirSync('photos').sort().map(name => readFileSync('photos/' + name));

let resize;
if (library === 'micrograph') {
  const { thumbnail } = await import('../node/index.mjs');
  resize = photo => thumbnail(photo, { size: 800 });
} else if (library === 'engine') {
  const { load } = await import('../micrograph.mjs');
  const engine = await load(readFileSync('micrograph.wasm'));
  resize = async photo => engine.thumbnail(photo, { size: 800 });
} else {
  const { default: sharp } = await import('sharp');
  sharp.cache(false);
  resize = photo => sharp(photo, { failOn: 'none' }).rotate().resize(800, 800, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
}
const all = passes => Promise.all(Array.from({ length: passes }, () => photos.map(async photo => { await resize(photo); })).flat()); // keeps no results
await all(1); // warm up
// Start sampling before submission, even if all work runs in this turn.
const start = performance.now();
let previous = start, longest = 0;
const timer = setInterval(() => {
  const now = performance.now();
  longest = Math.max(longest, now - previous);
  previous = now;
}, 1);
const firstTurn = new Promise(resolve => setTimeout(() => resolve(performance.now() - start), 0));
await all(+passes);
const seconds = (performance.now() - start) / 1000;
await new Promise(resolve => setTimeout(resolve, 5));
clearInterval(timer);
const first = await firstTurn;
console.log(`${library}: ${(photos.length * +passes / seconds).toFixed(1)} photos a second, first timer ${first.toFixed(1)} ms, longest timer interval ${longest.toFixed(1)} ms, peak process RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MiB`);

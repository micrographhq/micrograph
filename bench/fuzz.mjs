// Damages images at random. Errors are fine, traps are not. Takes another .wasm file as an argument.
import fs from 'node:fs';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';

const module = new WebAssembly.Module(fs.readFileSync(process.argv[2] ?? 'micrograph.wasm'));
let engine = await load(module);

let seed = 1;
const random = (below) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % below;

const small = () => sharp('var/s420-p0-r0.jpg').resize(400);
const png = await small().png().toBuffer();
const sources = [
  ...['s420-p0-r0', 's420-p1-r0', 's444-p0-r37', 's422-p1-r37', 'grey', 'cmyk'].map((name) => fs.readFileSync(`var/${name}.jpg`)),
  fs.readFileSync('exif/Landscape_6.jpg'),
];
for (const options of [{ quality: 80 }, { lossless: true }]) {
  for (const alpha of [1, .5]) sources.push(await small().ensureAlpha(alpha).webp(options).toBuffer());
}
sources.push(png);
for (const options of [{ progressive: true }, { palette: true }, { compressionLevel: 0 }, { adaptiveFiltering: true }]) {
  sources.push(await sharp(png).ensureAlpha(.5).png(options).toBuffer());
}
sources.push(await sharp(png).toColourspace('rgb16').png().toBuffer());

// PNG checks every chunk, so mend the checksums or nothing past them is reached.
function mend(bytes) {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let at = 8; at + 12 <= file.length;) {
    const length = file.readUInt32BE(at);
    if (length > file.length - at - 12) break;
    file.writeUInt32BE(crc32(file.subarray(at + 4, at + 8 + length)), at + 8 + length);
    at += 12 + length;
  }
}

const counts = { ok: 0, error: 0, trap: 0 };
const traps = {};
let slowest = 0;
for (let i = 0; i < 6000; i++) {
  let bytes = new Uint8Array(sources[i % sources.length]);
  const changes = 1 + random(12);
  const reach = random(2) ? 900 : bytes.length - 2; // half the time only the headers
  for (let j = 0; j < changes; j++) bytes[2 + random(reach)] = random(256);
  if (random(5) === 0) bytes = bytes.slice(0, 2 + random(bytes.length - 2));
  if (bytes[0] === 0x89) mend(bytes);
  const box = random(2) ? { size: 200 } : { width: 200, height: 1 + random(300) };
  const start = performance.now();
  try {
    engine.thumbnail(bytes, { ...box, margin: random(2) ? 200 : 100, format: random(2) ? 'webp' : 'jpeg' });
    counts.ok++;
  } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) {
      counts.trap++;
      const where = (e.stack.match(/wasm-function\[\d+\]/g) ?? []).slice(0, 4).join('<');
      traps[where] = (traps[where] ?? 0) + 1;
      engine = await load(module);
    } else counts.error++;
  }
  slowest = Math.max(slowest, performance.now() - start);
}
console.log(counts, traps, `slowest ${slowest.toFixed(0)} ms, memory ${engine.memoryBytes >> 20} MB`);
if (counts.trap) process.exitCode = 1;

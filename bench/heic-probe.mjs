// Optional Node experiment. Supply a separately installed libheif-js directory and a trusted fixture.
// Run one file per process to isolate peak RSS. No decoder dependency in published packages.
import { createRequire } from 'node:module';
import { resolve, join, basename } from 'node:path';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readHeic } from '../heic/container.mjs';
import { load } from '../micrograph.mjs';
import sharp from 'sharp';

const [, , directory, file] = process.argv;
const root = resolve(directory);
const input = readFileSync(file);
const header = readHeic(input);
const peak = () => process.resourceUsage().maxRSS / 1024;
const before = peak();
const start = performance.now();
const heif = await createRequire(import.meta.url)(join(root, 'wasm-bundle.js'));
const ready = performance.now();
const images = new heif.HeifDecoder().decode(input);
try {
  const [image] = images;
  const width = image.get_width(), height = image.get_height();
  const data = new Uint8ClampedArray(width * height * 4);
  await new Promise((ok, fail) => image.display({ data, width, height }, result => result ? ok() : fail(Error('decode failed'))));
  const decoded = performance.now();
  const decodeGrowthMiB = peak() - before;
  // Diagnostic bridge only. A production decoder should feed tiles to the engine directly.
  const png = await sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 0 }).toBuffer();
  const engine = await load(readFileSync('micrograph.wasm'));
  const output = engine.thumbnail(png, { size: 512 });
  const info = engine.inspect(output);
  const end = performance.now();
  console.log(JSON.stringify({ file: basename(file), tiles: header.tiles.length, width, height,
    initMs: ready - start, decodeMs: decoded - ready, decodeGrowthMiB, totalMs: end - start,
    totalGrowthMiB: peak() - before, jpegBytes: output.length, result: [info.width, info.height],
    bundleGzipBytes: gzipSync(readFileSync(join(root, 'libheif-wasm/libheif-bundle.js')), { level: 9 }).length }));
} finally {
  for (const image of images) image.free();
}

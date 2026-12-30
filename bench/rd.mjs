// Writes every third photo at four qualities with each library to out/, for rd.py to measure.
import fs from 'node:fs';
import { make } from './libs.mjs';

const files = fs.readdirSync('photos').sort().filter((_, i) => i % 3 === 0);
for (const name of ['micrograph-200', 'micrograph', 'jsquash', 'wasm-vips', 'sharp']) {
  const resize = await make(name);
  fs.mkdirSync('out/rd/' + name, { recursive: true });
  for (const file of files) {
    const bytes = fs.readFileSync('photos/' + file);
    for (const quality of [60, 70, 80, 90]) fs.writeFileSync(`out/rd/${name}/${file}.${quality}.jpg`, await resize(bytes, quality));
  }
}
process.exit(0); // wasm-vips keeps its threads

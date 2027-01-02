// Render a static social card with the same cell engine and Geist Pixel font as the homepage.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const WIDTH = 1200, HEIGHT = 630, PIXEL = 3, CELL = 12, PART = 14;
const cols = WIDTH / PIXEL, rows = HEIGHT / PIXEL;
const { instance } = await WebAssembly.instantiate(readFileSync('worker/public/cells.wasm'), {});
const wasm = instance.exports;
wasm.__wasm_call_ctors?.();
function allocate(length, Type) {
  const at = wasm.blood_alloc(length * Type.BYTES_PER_ELEMENT, 16) >>> 0;
  new Type(wasm.memory.buffer, at, length).fill(0);
  return { at, length, get view() { return new Type(wasm.memory.buffer, at, length); } };
}
const world = allocate(20, Float32Array);
const cells = allocate(18 * CELL, Float32Array);
const membrane = allocate(480, Float32Array);
const parts = allocate(5 * PART, Float32Array);
const picture = allocate(cols * rows * 4, Uint8Array);
const outline = allocate(96, Float32Array);
world.view.set([WIDTH, HEIGHT, 705, 63, 1125, 568, 960, 550, 0, 0, 0, 3.5, 61, -1, -1, 940, 90, 0, 0, 1e9]);
wasm.cells_seed(cells.at, cells.length, world.at, world.length, 7);
for (let frame = 0; frame < 150; frame++) {
  world.view[11] = frame / 30;
  wasm.cells_step(cells.at, cells.length, membrane.at, membrane.length, world.at, world.length, 1 / 30);
}
const photos = [
  { name: 'lookout', x: 915, y: 260, rx: 138, ry: 132, kind: 0 },
  { name: 'glasses', x: 783, y: 398, rx: 38, ry: 38, kind: 1 },
  { name: 'redlight', x: 862, y: 438, rx: 42, ry: 42, kind: 1 },
  { name: 'railway', x: 956, y: 438, rx: 36, ry: 36, kind: 1 },
  { name: 'pachinko', x: 1039, y: 398, rx: 39, ry: 39, kind: 1 },
];
photos.forEach(({ x, y, rx, ry, kind }, i) => parts.view.set([x, y, 0, 0, rx, ry, x, y, rx, ry, 0, 0, kind, i + 1], i * PART));
wasm.cells_draw(picture.at, picture.length, cells.at, cells.length, membrane.at, membrane.length, parts.at, parts.length, world.at, world.length, cols, rows, PIXEL, 350, 310, 290, 175);
const background = await sharp(Buffer.from(picture.view), { raw: { width: cols, height: rows, channels: 4 } }).resize(WIDTH, HEIGHT, { kernel: 'nearest' }).png().toBuffer();
const layers = [];
for (const [i, { name, x, y, rx, ry, kind }] of photos.entries()) {
  const width = Math.ceil(rx * 2.6), height = Math.ceil(ry * 2.6);
  wasm.cells_outline(outline.at, outline.length, parts.at + i * PART * 4, PART, world.at, world.length, kind === 0 ? 12 : 4);
  const points = [];
  for (let j = 0; j < outline.length; j += 2) points.push(`${width / 2 + outline.view[j]},${height / 2 + outline.view[j + 1]}`);
  const mask = Buffer.from(`<svg width="${width}" height="${height}"><polygon fill="white" points="${points.join(' ')}"/></svg>`);
  const image = sharp(`worker/public/examples/${kind ? 'bubbles/' : ''}${name}.jpg`).autoOrient().resize(width, height, { fit: 'cover' });
  if (kind) image.grayscale().tint('#ff3546');
  const input = await image.ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  layers.push({ input, left: Math.round(x - width / 2), top: Math.round(y - height / 2) });
}

// WOFF2 glyph outlines keep the actual pixel font, with no system font fallback.
const lines = [
  ['Micrograph', 86, 225, 68, '#f5f1eb'],
  ['5× faster than Sharp', 86, 286, 30, '#ff3546'],
  ['with 85% less memory', 86, 322, 30, '#ff3546'],
  ['At the same quality, 2048 px JPEG', 86, 360, 20, '#b9b7b4'],
  ['82 ms · 8 MiB, native', 86, 418, 22, '#f5f1eb'],
  ['416 ms · 59 MiB, Sharp with MozJPEG', 86, 450, 22, '#aaa5a3'],
  ['micrograph.dev', 86, 537, 22, '#aaa5a3'],
];
const paths = execFileSync('python3', ['-c', `
import json,sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
font=TTFont('worker/public/fonts/GeistPixel-Square.woff2'); glyphs=font.getGlyphSet(); cmap=font.getBestCmap(); units=font['head'].unitsPerEm
for text,x,y,size,fill in json.load(sys.stdin):
 scale=size/units
 for char in text:
  name=cmap.get(ord(char),'.notdef'); pen=SVGPathPen(glyphs); glyphs[name].draw(pen)
  print(f'<path fill="{fill}" transform="translate({x:.3f} {y}) scale({scale} {-scale})" d="{pen.getCommands()}"/>')
  x+=glyphs[name].width*scale
`,], { input: JSON.stringify(lines), encoding: 'utf8' });
const lettering = Buffer.from(`<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${paths}</svg>`);
layers.push({ input: lettering, left: 0, top: 0 });
await sharp(background).composite(layers).png().toFile('worker/public/og-2048.png');

import { TONES, light } from '../public/light.js';
import { GAP, LINE, SPACE, address, clean, fit, isCell, look, measure, widthOf } from '../public/letters.js';

// What chat apps show for a link to /alphabet: the page with the text in its tags, and an image of it. The image is drawn as
// the page draws it, with the same letters and with engine/cells for each O.
const WIDTH = 720, HEIGHT = 378, PIXEL = 3; // the page that the image shows, and its dither pixels, in CSS pixels
const SCALE = 5; // pixels of the image across a dither pixel, which makes it 1200 x 630
const COLS = WIDTH / PIXEL, ROWS = HEIGHT / PIXEL;
const LAMP = WIDTH * .62; // as in smear.js
const FAR = 1e5; // where the membrane goes, as this has none

const textOf = (request) => clean(new URL(request.url).searchParams.get('text') ?? '');

export function createAlphabet(module) {
  let engine;
  return { page, image };

  async function page(request, env) {
    const found = await env.ASSETS.fetch(new Request(new URL('/alphabet/', request.url)));
    if (!found.ok) return found;
    const text = textOf(request), { origin } = new URL(request.url), title = text || 'Alphabet';
    const picture = new URL(address(text, '/alphabet.png'), origin).href;
    const tags = {
      'og:title': title,
      'og:description': 'Written in blood cells. Type your own and send it.',
      'og:url': new URL(address(text), origin).href, // or some apps would show the page without the text
      'og:image': picture,
      'og:image:alt': text ? `${text}, written in blood cells` : 'The letters A to Z, written in blood cells',
    };
    for (const name of ['title', 'description', 'image']) tags[`twitter:${name}`] = tags[`og:${name}`];
    const html = (await found.text()).replace(/(<meta (?:property|name)="([\w:]+)" content=")[^"]*/g, (tag, start, name) => {
      return Object.hasOwn(tags, name) ? start + escape(tags[name]) : tag;
    });
    // Not the file's own ETag, which would be the same for every text.
    return new Response(html, { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' } });
  }

  async function image(request, env) {
    if (env.IMAGE_LIMITER) {
      const { success } = await env.IMAGE_LIMITER.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
      if (!success) return new Response('Too many requests. Wait a minute and try again.', { status: 429 });
    }
    engine ??= WebAssembly.instantiate(module, {}).then((instance) => {
      instance.exports.__wasm_call_ctors?.();
      return instance.exports;
    });
    return new Response(await png(draw(textOf(request), await engine)), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
  }
}

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

// The text as RGBA dither pixels.
function draw(text, wasm) {
  const { lines, tall } = fit(text, WIDTH * .92, HEIGHT * .92);
  const cells = [], glyphs = [];
  lines.forEach((line, i) => {
    let left = (WIDTH - measure(line) * tall) / 2;
    const top = (HEIGHT - ((lines.length - 1) * LINE + 1) * tall) / 2 + i * LINE * tall;
    for (const char of line) {
      if (char === ' ') { left += (SPACE - GAP) * tall; continue; }
      const width = widthOf(char) * tall;
      if (isCell(char)) {
        // Each looks its own way, near the middle of how the page's sway.
        const n = cells.length, right = -.56 + .16 * Math.sin(n * 1.7), down = .2 + .16 * Math.cos(n * 1.7);
        cells.push([left + width / 2, top + tall / 2, 0, 0, tall / 2, Math.atan2(Math.hypot(right, down), .8), Math.atan2(down, right), 1, 0, 0, 0, 0]);
      } else {
        const { strokes } = look(char);
        const nodes = strokes.flatMap((stroke) => stroke.nodes.map(([hx, hy]) => ({ hx, hy, x: 0, y: 0 })));
        const limbs = strokes.reduce((sum, { turns }) => sum + turns.length + 1, 0);
        glyphs.push({ strokes, nodes, limbs, left, top, tall, drawn: 1 });
      }
      left += width + GAP * tall;
    }
  });

  const pixels = drawCells(cells.flat(), wasm);
  for (const glyph of glyphs) light(glyph, pixels, COLS, ROWS, PIXEL, LAMP);
  return pixels;
}

function drawCells(cells, wasm) {
  const taken = [];
  const put = (numbers, Type = Float32Array) => {
    const bytes = numbers.length * Type.BYTES_PER_ELEMENT, at = bytes && wasm.blood_alloc(bytes, 16) >>> 0;
    if (bytes && !at) throw new Error('out of memory');
    if (bytes) taken.push([at, bytes]);
    new Type(wasm.memory.buffer, at, numbers.length).set(numbers);
    return [at, numbers.length];
  };
  try {
    const picture = put(new Uint8Array(COLS * ROWS * 4), Uint8Array);
    const membrane = put(new Float32Array(160 * 3)), world = put([WIDTH, HEIGHT, FAR, FAR, FAR + 100, FAR + 100, 0, 0, 0, 0, 0, 0, 60, -1, -1, LAMP, 0, 0, 0, FAR]);
    wasm.cells_draw(...picture, ...put(cells), ...membrane, 0, 0, ...world, COLS, ROWS, PIXEL, 0, 0, 0, 0);
    return new Uint8Array(wasm.memory.buffer, ...picture).slice();
  } finally {
    for (const [at, bytes] of taken) wasm.blood_free(at, bytes);
  }
}

// A PNG of four colours, each dither pixel made SCALE times as large.
async function png(pixels) {
  const width = COLS * SCALE, height = ROWS * SCALE, stride = 1 + width / 4;
  const data = new Uint8Array(stride * height);
  for (let row = 0; row < ROWS; row++) {
    const start = row * SCALE * stride;
    for (let x = 0; x < width; x++) {
      const green = pixels[(row * COLS + Math.floor(x / SCALE)) * 4 + 1]; // which is different in each tone
      data[start + 1 + (x >> 2)] |= TONES.findIndex((tone) => tone[1] === green) << (6 - (x & 3) * 2);
    }
    for (let k = 1; k < SCALE; k++) data.copyWithin(start + k * stride, start, start + stride);
  }
  const packed = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([2, 3], 8); // 2 bits a pixel, from a palette
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('PLTE', new Uint8Array(TONES.flat())), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))]).arrayBuffer();
}

function chunk(name, data) {
  const bytes = new Uint8Array(12 + data.length), view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(name), 4);
  bytes.set(data, 8);
  let crc = -1;
  for (const byte of bytes.subarray(4, -4)) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(8 + data.length, ~crc >>> 0);
  return bytes;
}

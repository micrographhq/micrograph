// What the pages with cells share: the canvas behind everything, and engine/cells, which moves and draws them.
export const canvas = document.getElementById('field');
export const field = canvas.parentElement;
export const CELL = 12, MEMBRANE = 160 * 3; // numbers per cell and in the membrane, as in cells.blood
export const PIXEL = 3; // CSS pixels per dither pixel
export const FRAME = 1000 / 30;
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
// Whether a finger only scrolls. It does where letters fill a page longer than the screen, which alphabet.js marks.
export const yields = (pointerType) => pointerType === 'touch' && 'scrolls' in field.dataset;
const ctx = canvas.getContext('2d');

export let wasm;
let picture, cols = 0, rows = 0;
export const extras = []; // called with the finished pixels, for what only one page draws

// Older iPhones still pinch to zoom without this. The styles in shell.js stop the others.
addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

// Resolves once the cells can be drawn. The controls' sizes depend on the font.
export async function start() {
  const [{ instance }] = await Promise.all([fetch('/cells.wasm').then(async (response) => {
    if (!response.ok) throw new Error('cells.wasm: ' + response.status);
    return WebAssembly.instantiate(await response.arrayBuffer(), {});
  }), document.fonts.ready]);
  wasm = instance.exports;
  wasm.__wasm_call_ctors?.();
}

// Zeroed memory in the module. Views are made anew on each use, because growing the memory detaches old ones.
export function allocate(length, Type) {
  const bytes = length * Type.BYTES_PER_ELEMENT;
  const at = wasm.blood_alloc(bytes, 16) >>> 0;
  if (!at) throw new Error('out of memory');
  new Uint8Array(wasm.memory.buffer, at, bytes).fill(0);
  return { at, length, get view() { return new Type(wasm.memory.buffer, at, length); }, free() { wasm.blood_free(at, bytes); } };
}

// Makes the canvas cover `width` x `height` CSS pixels.
export function cover(width, height) {
  cols = canvas.width = Math.ceil(width / PIXEL);
  rows = canvas.height = Math.ceil(height / PIXEL);
  canvas.style.width = cols * PIXEL + 'px';
  canvas.style.height = rows * PIXEL + 'px';
  picture?.free();
  picture = allocate(cols * rows * 4, Uint8Array);
}

const menu = document.getElementById('menu');
export function paint({ cells, membrane, parts, world }) {
  const origin = canvas.getBoundingClientRect(), { x, y, width, height } = menu.getBoundingClientRect();
  wasm.cells_draw(picture.at, picture.length, cells.at, cells.length, membrane.at, membrane.length, parts.at, parts.length, world.at, world.length, cols, rows, PIXEL,
    x - origin.x + width / 2, y - origin.y + height / 2, width / 2, height / 4);
  for (const draw of extras) draw(picture.view, cols, rows);
  show(ctx, picture, cols, rows);
}

// Puts RGBA pixels from the module's memory on a canvas.
export function show(context, { at, length }, width, height) {
  context.putImageData(new ImageData(new Uint8ClampedArray(wasm.memory.buffer, at, length), width, height), 0, 0);
}

// How the tubes of tubes.js look: lit from the side and dithered like the cells of engine/cells. Nothing here needs a page,
// because worker/src/alphabet.js draws with it too.
export const THICK = .066; // half a tube's width, for a glyph 1 tall
const REACH = 46; // how far a glyph's glow goes, in CSS pixels
// How an 8 x 8 block of pixels lights up, and the four tones, as in shade() of cells.blood.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];
export const TONES = [[9, 9, 9], [122, 18, 32], [255, 53, 70], [255, 176, 166]];

// The straight pieces of a glyph as far as it has been written, as x, y, dx, dy, one over the squared length and the limb.
function pieces({ strokes, nodes, left, top, tall, drawn }) {
  const found = [];
  let first = 0, limb = 0;
  for (const { from, takes, turns, nodes: { length } } of strokes) {
    const reached = Math.max(0, Math.min(1, (drawn - from) / takes)) * (length - 1);
    for (let k = 0; k < length - 1; k++) {
      if (turns.includes(k)) limb++;
      const part = Math.min(1, reached - k);
      if (part <= 0) break;
      const a = nodes[first + k], b = nodes[first + k + 1];
      const x = left + a.hx * tall + a.x, y = top + a.hy * tall + a.y;
      const dx = (left + b.hx * tall + b.x - x) * part, dy = (top + b.hy * tall + b.y - y) * part;
      found.push([x, y, dx, dy, 1 / (dx * dx + dy * dy || 1), limb]);
    }
    first += length;
    limb++;
  }
  return found;
}

// For each pixel around a glyph and each limb: the squared distance, and the way from the limb. Kept between frames.
let near = new Float32Array(0), outX = near, outY = near;

// Draws a glyph into `cols` x `rows` RGBA pixels, each `pixel` CSS pixels wide. The lamp is at the top, where smear.js puts
// the cells'. `pointer` is only needed on a page.
export function light(glyph, pixels, cols, rows, pixel, lampX, pointer) {
  const lines = pieces(glyph), { limbs } = glyph;
  if (!lines.length) return;
  const thick = glyph.tall * THICK, bloom = thick * .95, blend = glyph.tall * .02;
  let left = Infinity, top = Infinity, right = 0, bottom = 0;
  for (const [x, y, dx, dy] of lines) {
    left = Math.min(left, x, x + dx); right = Math.max(right, x, x + dx);
    top = Math.min(top, y, y + dy); bottom = Math.max(bottom, y, y + dy);
  }
  // The haze goes no further than 250 pixels from the pointer.
  const away = pointer?.present ? Math.hypot(Math.max(left - pointer.x, 0, pointer.x - right), Math.max(top - pointer.y, 0, pointer.y - bottom)) : Infinity;
  const reach = thick + (away < 250 + REACH ? REACH : bloom), wide = reach + blend * 4;
  const col0 = Math.max(0, Math.floor((left - reach) / pixel)), col1 = Math.min(cols, Math.ceil((right + reach) / pixel));
  const row0 = Math.max(0, Math.floor((top - reach) / pixel)), row1 = Math.min(rows, Math.ceil((bottom + reach) / pixel));
  const across = col1 - col0, size = Math.max(0, across * (row1 - row0) * limbs);
  if (near.length < size) [near, outX, outY] = [new Float32Array(size), new Float32Array(size), new Float32Array(size)];
  near.fill(Infinity, 0, size);
  // Each piece only goes through the pixels it can reach, which is far quicker than every pixel going through each piece.
  for (const [x0, y0, dx, dy, per, limb] of lines) {
    const from = Math.max(col0, Math.floor((Math.min(x0, x0 + dx) - wide) / pixel)), to = Math.min(col1, Math.ceil((Math.max(x0, x0 + dx) + wide) / pixel));
    const end = Math.min(row1, Math.ceil((Math.max(y0, y0 + dy) + wide) / pixel));
    for (let row = Math.max(row0, Math.floor((Math.min(y0, y0 + dy) - wide) / pixel)); row < end; row++) {
      const py = (row + .5) * pixel - y0;
      for (let col = from, at = ((row - row0) * across + from - col0) * limbs + limb; col < to; col++, at += limbs) {
        const px = (col + .5) * pixel - x0, t = Math.max(0, Math.min(1, (px * dx + py * dy) * per));
        const ox = px - dx * t, oy = py - dy * t, d = ox * ox + oy * oy;
        if (d < near[at]) { near[at] = d; outX[at] = ox; outY[at] = oy; }
      }
    }
  }
  for (let row = row0; row < row1; row++) {
    const y = (row + .5) * pixel;
    for (let col = col0; col < col1; col++) {
      const x = (col + .5) * pixel;
      const first = ((row - row0) * across + col - col0) * limbs;
      let least = Infinity;
      for (let limb = 0; limb < limbs; limb++) least = Math.min(least, near[first + limb]);
      least = Math.sqrt(least);
      if (least > reach) continue;
      // The limbs melt into each other: each one counts by how near it is.
      let sum = 0, gx = 0, gy = 0;
      for (let at = first; at < first + limbs; at++) {
        if (near[at] === Infinity) continue;
        const d = Math.sqrt(near[at]) || .001, weight = Math.exp((least - d) / blend);
        sum += weight;
        gx += outX[at] / d * weight;
        gy += outY[at] / d * weight;
      }
      gx /= sum;
      gy /= sum;
      const off = Math.max(0, least - blend * Math.log(sum));
      let lx = lampX - x, ly = -y;
      const far = Math.hypot(lx, ly) || 1;
      lx /= far;
      ly /= far;
      const power = .85 + .7 / (1 + far * far / 70000);
      let glare = 0;
      if (off < thick) {
        // The direction the surface looks, lit as in light_cell().
        const steep = off / thick, nx = gx * steep, ny = gy * steep, nz = Math.sqrt(1 - nx * nx - ny * ny);
        const facing = nx * lx + ny * ly, side = .5 + .5 * facing, edge = 1 - nz;
        glare = power * (.02 + Math.max(0, facing * .8 + nz * .25 - .12) * .42 + edge * Math.sqrt(edge) * (.22 + 1.5 * side * side));
      } else if (off < thick + bloom) {
        const m = 1 - (off - thick) / bloom, side = .5 + .5 * (gx * lx + gy * ly);
        glare = power * m * m * m * (.02 + .3 * side * side);
      }
      const level = glare < .22 ? glare / .22 : glare < .75 ? 1 + (glare - .22) / .53 : 2 + (glare - .75) / .9;
      const tone = TONES[Math.min(3, Math.floor(Math.min(level, 3) + (BAYER[(row & 7) * 8 + (col & 7)] + .5) / 64))];
      // A smooth red haze near the pointer, as the cells have.
      let haze = 0;
      if (pointer?.present) {
        const close = 1 - ((x - pointer.x) ** 2 + (y - pointer.y) ** 2) / 62500;
        if (close > 0) haze = close * .3 * Math.max(0, 1 - Math.max(0, off - thick) / REACH) ** 2;
      }
      const at = (row * cols + col) * 4;
      pixels[at] = Math.min(255, Math.max(pixels[at], tone[0]) + haze * 190);
      pixels[at + 1] = Math.min(255, Math.max(pixels[at + 1], tone[1]) + haze * 18);
      pixels[at + 2] = Math.min(255, Math.max(pixels[at + 2], tone[2]) + haze * 40);
    }
  }
}

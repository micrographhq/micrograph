// The four and the five on the pages for errors. Each is made of soft tubes, lit from the side and dithered like the
// cells of engine/cells. They write themselves in, sway, lean away from the pointer, and can be pulled out of shape.
import { PIXEL, calm, extras, field } from './field.js';

// The strokes of each digit, in a box 1 tall. `turns` are the nodes where a stroke turns a corner into another limb.
// `from` and `takes` say when it is written, as parts of the time for the whole digit.
const DIGITS = {
  4: [
    { from: 0, takes: .65, turns: [5], nodes: [[.53, .08], [.43, .21], [.33, .34], [.23, .47], [.13, .6], [.1, .675], [.17, .71], [.3, .71], [.42, .71], [.55, .71], [.7, .71]] },
    { from: .55, takes: .45, turns: [], nodes: [[.55, .08], [.555, .22], [.555, .36], [.555, .5], [.555, .64], [.555, .78], [.555, .92]] },
  ],
  5: [
    { from: 0, takes: 1, turns: [3, 6], nodes: [[.57, .09], [.44, .09], [.31, .09], [.17, .09], [.16, .2], [.15, .31], [.14, .415], [.194, .445], [.269, .403], [.352, .39], [.435, .408], [.507, .455], [.56, .525], [.587, .61], [.585, .7], [.555, .783], [.5, .851], [.426, .895], [.343, .91], [.26, .894], [.187, .849], [.133, .78]] },
  ],
};
const LIMBS = 3; // in either digit
const THICK = .066; // half a tube's width, for a digit 1 tall
const REACH = 46; // how far a digit's glow goes, in CSS pixels
// How an 8 x 8 block of pixels lights up, and the digit tones, as in shade() of cells.blood.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];
const TONES = [[9, 9, 9], [122, 18, 32], [255, 53, 70], [255, 176, 166]];

const digits = [...document.querySelectorAll('[data-digit]')].map((el, i) => {
  const strokes = DIGITS[el.dataset.digit];
  const nodes = strokes.flatMap((stroke) => stroke.nodes.map(([hx, hy]) => ({ hx, hy, x: 0, y: 0, vx: 0, vy: 0 })));
  // A node goes along with those near it, on any stroke, so that the strokes stay joined where they meet.
  for (const node of nodes) {
    node.near = nodes.filter((other) => other !== node && Math.hypot(other.hx - node.hx, other.hy - node.hy) < .17);
  }
  return { el, strokes, nodes, phase: i * 2.4, drawn: 0, left: 0, top: 0, tall: 0 };
});
const pointer = { x: 0, y: 0, vx: 0, vy: 0, at: 0, present: false }; // in CSS pixels from the field's corner
let held, last = 0, time = 0;

function measure(digit) {
  digit.left = digit.el.offsetLeft;
  digit.top = digit.el.offsetTop;
  digit.tall = digit.el.offsetHeight;
}

// Moves the nodes, whose x and y are how far each one is from home, in CSS pixels.
function move(digit, dt) {
  const { nodes, tall, left, top, phase } = digit;
  for (const node of nodes) {
    const sway = tall * .011;
    let ax = (sway * Math.sin(time * 1.1 + phase + node.hy * 5) - node.x) * 60;
    let ay = (sway * Math.cos(time * .9 + phase + node.hx * 6) - node.y) * 60;
    let mx = 0, my = 0;
    for (const { x, y } of node.near) { mx += x; my += y; }
    ax += (mx / node.near.length - node.x) * 320;
    ay += (my / node.near.length - node.y) * 320;
    if (held?.node === node) {
      ax += (pointer.x - held.dx - left - node.hx * tall - node.x) * 1500;
      ay += (pointer.y - held.dy - top - node.hy * tall - node.y) * 1500;
    } else if (pointer.present && !held) {
      const dx = left + node.hx * tall + node.x - pointer.x, dy = top + node.hy * tall + node.y - pointer.y;
      const d = Math.hypot(dx, dy) || 1, close = Math.max(0, 1 - d / (tall * .3));
      ax += (dx / d * tall * 14 + pointer.vx * 5) * close * close;
      ay += (dy / d * tall * 14 + pointer.vy * 5) * close * close;
    }
    node.ax = ax;
    node.ay = ay;
  }
  const drag = Math.exp(-dt * 6), most = tall * .5;
  for (const node of nodes) {
    node.vx = (node.vx + node.ax * dt) * drag;
    node.vy = (node.vy + node.ay * dt) * drag;
    node.x = Math.max(-most, Math.min(most, node.x + node.vx * dt));
    node.y = Math.max(-most, Math.min(most, node.y + node.vy * dt));
  }
}

// The straight pieces of a digit as far as it has been written, as x, y, dx, dy, one over the squared length and the limb.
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

function light(digit, pixels, cols, rows) {
  const lines = pieces(digit);
  if (!lines.length) return;
  const thick = digit.tall * THICK, bloom = thick * .95, blend = digit.tall * .02;
  const reach = thick + (pointer.present ? REACH : bloom);
  let left = Infinity, top = Infinity, right = 0, bottom = 0;
  for (const [x, y, dx, dy] of lines) {
    left = Math.min(left, x, x + dx); right = Math.max(right, x, x + dx);
    top = Math.min(top, y, y + dy); bottom = Math.max(bottom, y, y + dy);
  }
  const col0 = Math.max(0, Math.floor((left - reach) / PIXEL)), col1 = Math.min(cols, Math.ceil((right + reach) / PIXEL));
  const row0 = Math.max(0, Math.floor((top - reach) / PIXEL)), row1 = Math.min(rows, Math.ceil((bottom + reach) / PIXEL));
  const flat = new Float64Array(lines.flat()); // every pixel goes through these, and this is quicker than the lists
  const near = new Float64Array(LIMBS), outX = new Float64Array(LIMBS), outY = new Float64Array(LIMBS); // from each limb: the squared distance and the way
  // The lamp is where smear.js puts the cell's.
  const lampX = field.clientWidth * .62, lampY = 0;
  for (let row = row0; row < row1; row++) {
    const y = (row + .5) * PIXEL;
    for (let col = col0; col < col1; col++) {
      const x = (col + .5) * PIXEL;
      near.fill(Infinity);
      for (let at = 0; at < flat.length; at += 6) {
        const px = x - flat[at], py = y - flat[at + 1], dx = flat[at + 2], dy = flat[at + 3], limb = flat[at + 5];
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) * flat[at + 4]));
        const ox = px - dx * t, oy = py - dy * t, d = ox * ox + oy * oy;
        if (d < near[limb]) { near[limb] = d; outX[limb] = ox; outY[limb] = oy; }
      }
      const least = Math.sqrt(Math.min(near[0], near[1], near[2]));
      if (least > reach) continue;
      // The limbs melt into each other: each one counts by how near it is.
      let sum = 0, gx = 0, gy = 0;
      for (let limb = 0; limb < LIMBS; limb++) {
        if (near[limb] === Infinity) continue;
        const d = Math.sqrt(near[limb]) || .001, weight = Math.exp((least - d) / blend);
        sum += weight;
        gx += outX[limb] / d * weight;
        gy += outY[limb] / d * weight;
      }
      gx /= sum;
      gy /= sum;
      const off = Math.max(0, least - blend * Math.log(sum));
      let lx = lampX - x, ly = lampY - y;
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
      if (pointer.present) {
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

extras.push((pixels, cols, rows) => {
  const now = performance.now(), dt = Math.min(.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (now - pointer.at > 40) { pointer.vx *= .7; pointer.vy *= .7; }
  digits.forEach((digit, i) => {
    measure(digit);
    if (calm.matches) {
      digit.drawn = 1;
      for (const node of digit.nodes) node.x = node.y = node.vx = node.vy = 0;
    } else {
      // A second digit follows the first.
      digit.drawn = Math.min(1, Math.max(0, (time - .1 - i * .35) / .9));
      for (let k = 0; k < 4; k++) move(digit, dt / 4);
    }
    light(digit, pixels, cols, rows);
  });
});

function place(e) {
  const origin = field.getBoundingClientRect();
  return [e.clientX - origin.left, e.clientY - origin.top];
}

// The node nearest to a point on a digit, if the point is on one.
function pick(e) {
  if (calm.matches || e.target.closest?.('a')) return;
  const [x, y] = place(e);
  let best, least = Infinity;
  for (const digit of digits) {
    for (const node of digit.nodes) {
      const dx = x - digit.left - node.hx * digit.tall - node.x, dy = y - digit.top - node.hy * digit.tall - node.y, d = Math.hypot(dx, dy);
      if (d < Math.max(22, digit.tall * THICK * 1.5) && d < least) [best, least] = [{ node, dx, dy }, d];
    }
  }
  return best;
}

addEventListener('pointermove', (e) => {
  const [x, y] = place(e), dt = Math.max(8, e.timeStamp - pointer.at) / 1000;
  if (pointer.present && dt < .1) {
    const vx = (x - pointer.x) / dt, vy = (y - pointer.y) / dt, slow = Math.min(1, 1400 / (Math.hypot(vx, vy) || 1));
    pointer.vx += (vx * slow - pointer.vx) * .5;
    pointer.vy += (vy * slow - pointer.vy) * .5;
  }
  Object.assign(pointer, { x, y, at: e.timeStamp, present: true });
  if (held) field.style.cursor = 'grabbing';
  else if (!field.style.cursor && pick(e)) field.style.cursor = 'grab';
}, { passive: true });
field.addEventListener('pointerdown', (e) => {
  if (e.button || !e.isPrimary) return;
  held = pick(e);
  if (!held) return;
  const [x, y] = place(e);
  Object.assign(pointer, { x, y, vx: 0, vy: 0, at: e.timeStamp, present: true });
  field.style.cursor = 'grabbing';
  field.setPointerCapture(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel']) field.addEventListener(type, (e) => {
  held = undefined;
  field.style.cursor = '';
  if (e.pointerType !== 'mouse') pointer.present = false;
});
field.addEventListener('mousedown', (e) => { if (held) e.preventDefault(); }); // no text selection while dragging
// A finger on a digit pulls it. Anywhere else it scrolls the page as usual.
field.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1 && pick(e.touches[0])) e.preventDefault();
}, { passive: false });
document.documentElement.addEventListener('pointerleave', () => { pointer.present = false; });

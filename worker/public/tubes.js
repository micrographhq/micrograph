// Digits and letters made of soft tubes, lit from the side and dithered like the cells of engine/cells. lost.js and
// alphabet.js have the shapes. They write themselves in, sway, lean away from the pointer, and can be pulled out of shape.
import { PIXEL, calm, extras, field, yields } from './field.js';
import { THICK, light } from './light.js';

let glyphs = [], next = .1; // `next` is when the next one may start to be written

// Draws a glyph over each `el`, whose height is the glyph's. New ones are written `apart` seconds after each other. This
// can be called again with other glyphs: those whose `el` was there before stay as they are and spring to their new place.
export function tubes(shapes, apart) {
  glyphs = shapes.map((shape) => glyphs.find(({ el }) => el === shape.el) ?? { ...build(shape), apart });
}

function build({ el, strokes }) {
  const nodes = strokes.flatMap((stroke) => stroke.nodes.map(([hx, hy]) => ({ hx, hy, x: 0, y: 0, vx: 0, vy: 0 })));
  // A node goes along with those near it, on any stroke, so that the strokes stay joined where they meet.
  for (const node of nodes) {
    node.near = nodes.filter((other) => other !== node && Math.hypot(other.hx - node.hx, other.hy - node.hy) < .17);
  }
  const limbs = strokes.reduce((sum, { turns }) => sum + turns.length + 1, 0);
  return { el, strokes, nodes, limbs, phase: made++ * 2.4, begins: undefined, drawn: 0, left: 0, top: 0, tall: 0 };
}
const pointer = { x: 0, y: 0, vx: 0, vy: 0, at: 0, present: false }; // in CSS pixels from the field's corner
let held, last = 0, time = 0, made = 0;

function measure(glyph) {
  const { offsetLeft: left, offsetTop: top, offsetHeight: tall } = glyph.el;
  if (glyph.tall && (left !== glyph.left || top !== glyph.top)) {
    for (const node of glyph.nodes) { node.x += glyph.left - left; node.y += glyph.top - top; }
  }
  Object.assign(glyph, { left, top, tall });
}

// Moves the nodes, whose x and y are how far each one is from home, in CSS pixels.
function move(glyph, dt) {
  const { nodes, tall, left, top, phase } = glyph;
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

extras.push((pixels, cols, rows) => {
  const now = performance.now(), dt = Math.min(.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (now - pointer.at > 40) { pointer.vx *= .7; pointer.vy *= .7; }
  const above = -field.getBoundingClientRect().top; // how far the page is scrolled
  for (const glyph of glyphs) {
    measure(glyph);
    if (calm.matches) {
      glyph.drawn = 1;
      for (const node of glyph.nodes) node.x = node.y = node.vx = node.vy = 0;
    } else {
      if (glyph.begins === undefined) {
        glyph.begins = Math.max(time, next);
        next = glyph.begins + glyph.apart;
      }
      glyph.drawn = Math.min(1, Math.max(0, (time - glyph.begins) / .9));
      for (let k = 0; k < 4; k++) move(glyph, dt / 4);
    }
    const { top, tall } = glyph;
    if (top + tall > above - innerHeight / 2 && top < above + innerHeight * 1.5) light(glyph, pixels, cols, rows, PIXEL, field.clientWidth * .62, pointer);
  }
});

function place(e) {
  const origin = field.getBoundingClientRect();
  return [e.clientX - origin.left, e.clientY - origin.top];
}

// The node nearest to a point on a glyph, if the point is on one.
function pick(e) {
  if (calm.matches || e.target.closest?.('a, button, input')) return;
  const [x, y] = place(e);
  let best, least = Infinity;
  for (const glyph of glyphs) {
    for (const node of glyph.nodes) {
      const dx = x - glyph.left - node.hx * glyph.tall - node.x, dy = y - glyph.top - node.hy * glyph.tall - node.y, d = Math.hypot(dx, dy);
      if (d < Math.max(22, glyph.tall * THICK * 1.5) && d < least) [best, least] = [{ node, dx, dy }, d];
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
  if (e.button || !e.isPrimary || yields(e.pointerType)) return;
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
// A finger on a glyph pulls it. Anywhere else it scrolls the page as usual.
field.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1 && !yields('touch') && pick(e.touches[0])) e.preventDefault();
}, { passive: false });
document.documentElement.addEventListener('pointerleave', () => { pointer.present = false; });

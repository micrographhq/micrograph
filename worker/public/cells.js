// Puts the blood cells behind the form. They are moved and drawn by engine/cells, written in Blood.
import { CELL, FRAME, MEMBRANE, PIXEL, allocate, calm, canvas, cover, field, paint, show, start, wasm } from './field.js';
import { DROPLET, NUCLEUS, PART, STRAND, VESICLE, box as boxIn, control, follow, here, lit, menu, wormMenu, write } from './parts.js';

const panel = document.getElementById('panel');
let world, membrane, parts, outline, cells, width = 0, height = 0, radius;
let paused = calm.matches; // a still picture for those who ask for one
let onScreen = true, frame = 0, last = 0;
const pointer = { x: 0, y: 0, vx: 0, vy: 0, at: 0, present: false };
let held = -1, hovered = -1;
const lamp = { x: 0, y: 0 };
const ripple = { x: 0, y: 0, start: -1e9 };

// The box that the membrane fills, with the form inside. Wider side padding keeps it rounder and more organic.
function membraneBox() {
  const box = panel.getBoundingClientRect(), origin = canvas.getBoundingClientRect();
  const left = box.left - origin.left, right = box.right - origin.left;
  const side = Math.min(104, width * .47 - (right - left) / 2);
  const small = side < 64;
  return [left - side, box.top - origin.top - (small ? 44 : 48), right + side, box.bottom - origin.top + (small ? 40 : 34)];
}

// The parts of the form that are drawn as parts of a cell, and where they are on the page without their floating.
const dish = document.getElementById('dish');
const out = document.getElementById('out');
const plus = document.getElementById('plus');
const clearing = document.getElementById('clear');
const samples = [...document.querySelectorAll('#examples button')];
const box = (el) => boxIn(el, field);
const $ = (selector) => document.querySelector(selector);
const members = [
  { el: dish, kind: NUCLEUS },
  ...samples.map((el) => ({ el, kind: VESICLE })),
  { el: plus, kind: VESICLE },
  { el: clearing, kind: VESICLE },
  // Whichever place is chosen. The strand slides from one to the other.
  { get el() { return $('[name=mode]:checked').parentElement; }, kind: STRAND },
  ...['#again', '#make'].map((name) => ({ el: $(name), kind: DROPLET })),
  ...['#format', '#edge', '#quality', '#key'].map((name) => ({ el: $(name), kind: STRAND })),
  here,
].filter(({ el }) => el);
const found = []; // where each droplet and strand belongs now

// Tells each part where it belongs, how big it is and how brightly it glows.
function writeParts(time) {
  const view = parts.view;
  members.forEach((member, i) => {
    const { el, kind } = member;
    if (kind >= DROPLET) return write(view, i, kind, found[i] = control(member, field, paused));
    const { x, y, w, h } = box(el);
    if (!w) return write(view, i, kind);
    const on = lit(el);
    let rx = w / 2, ry = h / 2, glow = on ? .5 : 0;
    if (el === dish) {
      if (el.classList.contains('over')) { rx += 5; ry += 5; glow = 1; }
      if (el.parentElement.classList.contains('busy')) glow = .5 + .5 * Math.sin(time * 9);
      const beat = Math.max(0, Math.min(1, 1 - (time - pulsed) / .5));
      rx += 9 * beat;
      ry += 9 * beat;
      glow = Math.max(glow, beat);
    } else {
      if (on) rx = ry *= 1.1;
      // The nucleus takes in the chosen sample, and lets it out again when another is chosen.
      if (el.getAttribute('aria-pressed') === 'true') return write(view, i, kind, { ...box(dish), rx: 0, ry: 0, glow: .9, leanX: 0, leanY: 0 });
    }
    write(view, i, kind, { x, y, rx, ry, glow, leanX: 0, leanY: 0 });
  });
  // The plus and the cross are part of the nucleus and go with it.
  for (const part of [plus, clearing]) {
    const at = members.findIndex(({ el }) => el === part) * PART;
    view[at + 6] += view[0] - view[6];
    view[at + 7] += view[1] - view[7];
  }
}

// The form's parts go wherever the page moves the form, instead of springing after it, which would pinch the image.
let origin;
function keepUp() {
  const { x, y, w, h } = box(panel), left = x - w / 2, top = y - h / 2, view = parts.view;
  if (origin) members.forEach(({ el }, i) => {
    if (!panel.contains(el)) return;
    view[i * PART] += left - origin.left;
    view[i * PART + 1] += top - origin.top;
  });
  origin = { left, top };
}

function float(dt, time) {
  keepUp();
  writeParts(time);
  wasm.cells_float(parts.at, parts.length, membrane.at, membrane.length, world.at, world.length, dt);
  // The arrow reaches out from the sample that is pointed at, and draws back afterwards.
  const next = samples.findIndex((el) => lit(el) && el.getAttribute('aria-pressed') !== 'true');
  if (next >= 0 && next !== aim) { aim = next; grown = 0; }
  grown += ((next >= 0 ? 1 : 0) - grown) * Math.min(1, dt * 11);
}

// An arrow from a sample to the middle of the nucleus, where its image goes. It has a canvas of its own, over the image.
const way = document.getElementById('way');
const brush = way.getContext('2d');
const scope = way.parentElement;
let aim = -1, grown = 0, arrow;
function point(time) {
  way.hidden = grown < .05;
  if (way.hidden) return;
  const { x, y, w, h } = box(scope);
  // Its pixels line up with those of the big canvas.
  const left = Math.floor((x - w / 2) / PIXEL) * PIXEL, top = Math.floor((y - h / 2) / PIXEL) * PIXEL;
  const across = Math.ceil(w / PIXEL) + 1, down = Math.ceil(h / PIXEL) + 1;
  if (!arrow || way.width !== across || way.height !== down) {
    arrow?.free();
    arrow = allocate(across * down * 4, Uint8Array);
    way.width = across;
    way.height = down;
    way.style.width = across * PIXEL + 'px';
    way.style.height = down * PIXEL + 'px';
  }
  way.style.left = left - (x - w / 2) + 'px';
  way.style.top = top - (y - h / 2) + 'px';
  const view = parts.view, at = members.findIndex(({ el }) => el === samples[aim]) * PART;
  const mx = view[0] - left, my = view[1] - top;
  const dx = view[at] - left - mx, dy = view[at + 1] - top - my, d = Math.hypot(dx, dy) || 1;
  // It grows out of the sample's rim, which is never quite round.
  wasm.cells_outline(outline.at, outline.length, parts.at + at * 4, PART, world.at, world.length, 0);
  const count = outline.length / 2, turn = Math.round(Math.atan2(-dy, -dx) / (2 * Math.PI) * count + count) % count;
  const from = 1 - Math.hypot(...outline.view.subarray(turn * 2, turn * 2 + 2)) / d, to = view[4] * .6 / d; // it stops short of the words
  wasm.cells_arrow(arrow.at, arrow.length, across, down, PIXEL, mx + dx * from, my + dy * from, mx + dx * to, my + dy * to,
    dx > 9 ? 9 : -9, grown, time);
  show(brush, arrow, across, down);
}

// A resized image sends a ripple out from the nucleus, through the membrane and into the cells. A slow one beats until then.
let pulsed = -1e9, beating;
function pulse() {
  if (!running()) return;
  const { x, y } = box(dish);
  pulsed = performance.now() / 1000;
  Object.assign(ripple, { x, y, start: pulsed });
}
addEventListener('resizing', () => { clearInterval(beating); beating = setInterval(pulse, 900); });
addEventListener('resized', (e) => { clearInterval(beating); if (e.detail) pulse(); });

// Moves the form along with what is drawn, and cuts its images to shape.
function dress() {
  const view = parts.view;
  members.forEach(({ el, kind }, i) => {
    if (kind === DROPLET) follow(view, i, el, found[i]);
    if (kind >= DROPLET) return;
    const [x, y, , , rx, , hx, hy] = view.subarray(i * PART);
    el.style.translate = `${(x - hx).toFixed(1)}px ${(y - hy).toFixed(1)}px`;
    if (el === plus || el === clearing) return;
    const image = el === dish ? out : el.firstElementChild;
    if (image.hidden) return;
    wasm.cells_outline(outline.at, outline.length, parts.at + i * PART * 4, PART, world.at, world.length, el === dish ? 17 : 4);
    const w = image.offsetWidth / 2, h = image.offsetHeight / 2, points = [];
    const line = outline.view;
    for (let k = 0; k < line.length; k += 2) points.push(`${(w + line[k]).toFixed(1)}px ${(h + line[k + 1]).toFixed(1)}px`);
    image.style.clipPath = rx < 6 ? 'circle(0)' : `polygon(${points})`;
  });
  setLive(true);
}

function setLive(on) {
  for (const el of [panel, menu]) el.classList.toggle('live', on);
}

function undress() {
  setLive(false);
  way.hidden = true;
  for (const { el } of members) el.style.translate = '';
  for (const image of [out, ...samples.map((el) => el.firstElementChild)]) image.style.clipPath = '';
}

// While paused, the cells still have to make way when the form grows.
let cleared = 0;
function clear() {
  const h = panel.offsetHeight;
  if (h > cleared) for (let i = 0; i < 90; i++) step(1 / 30, i / 30);
  cleared = h;
}

// While paused, a change to the form is drawn at rest, without the movement to get there.
let settling;
function settle() {
  if (settling || !cells || !paused) return;
  settling = requestAnimationFrame(() => {
    settling = 0;
    if (!paused) return;
    const time = world.view[11];
    clear();
    writeWorld(time);
    for (let i = 0; i < 60; i++) float(1 / 30, 0);
    draw();
  });
}
new MutationObserver(settle).observe(panel, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'aria-pressed'] });
for (const type of ['change', 'pointerover', 'pointerout', 'focusin', 'focusout']) panel.addEventListener(type, settle);

function writeWorld(time) {
  world.view.set([width, height, ...membraneBox(), pointer.x, pointer.y, pointer.vx, pointer.vy, pointer.present ? 1 : 0, time, radius,
    held, hovered, lamp.x, lamp.y, ripple.x, ripple.y, time - ripple.start]);
}

function resize() {
  const w = field.clientWidth, h = field.clientHeight;
  if (!w || !h || (w === width && h === height)) return;
  const sameWidth = w === width;
  if (!width) Object.assign(lamp, { x: w * .2, y: 0 });
  width = w;
  height = h;
  cover(w, h);
  // A result makes the page taller. The cells carry on from where they are.
  if (!cells || !sameWidth) {
    radius = Math.min(74, Math.max(38, w / 20));
    const [left, top, right, bottom] = membraneBox();
    const room = w * h - (Math.min(w, right) - Math.max(0, left)) * (bottom - top);
    const count = Math.min(90, Math.max(12, Math.round(room * .5 / (Math.PI * radius * radius * .55))));
    held = hovered = -1;
    cells?.free();
    cells = allocate(count * CELL, Float32Array);
    membrane.view.fill(0);
    writeWorld(0);
    wasm.cells_seed(cells.at, cells.length, world.at, world.length, 7);
    for (let i = 0; i < 150; i++) step(1 / 30, i / 30);
  }
  setLive(true); // some sizes in the form depend on it
  if (paused) clear();
  carry();
}

let wormed = false;
// Draws the form where the page has just moved it, before the page is shown.
function carry() {
  const time = world.view[11];
  writeWorld(time);
  for (let i = 0; i < (paused ? 60 : 1); i++) float(paused ? 1 / 30 : 0, time);
  if (!wormed) {
    wormed = true;
    wormMenu(parts.view, members.indexOf(here), field, paused);
  }
  draw();
}

function step(dt, time) {
  writeWorld(time);
  wasm.cells_step(cells.at, cells.length, membrane.at, membrane.length, world.at, world.length, dt);
}

function draw() {
  paint({ cells, membrane, parts, world });
  point(world.view[11]);
  dress();
}

function tick(now) {
  frame = requestAnimationFrame(tick);
  if (now - last < FRAME - 2) return;
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  // A pointer that has stopped sends no events, so its speed has to fade here.
  if (now - pointer.at > 40) { pointer.vx *= .7; pointer.vy *= .7; }
  // The lamp follows the pointer, and otherwise circles slowly by itself.
  const goal = pointer.present ? pointer : { x: width * (.5 + .6 * Math.cos(now / 9000 + 3.6)), y: height * (.5 + .6 * Math.sin(now / 9000 + 3.6)) };
  lamp.x += (goal.x - lamp.x) * Math.min(1, dt * 5);
  lamp.y += (goal.y - lamp.y) * Math.min(1, dt * 5);
  if (held < 0) hover();
  step(dt, now / 1000);
  float(dt, now / 1000);
  draw();
}

// Runs only while there is something to see.
function update() {
  cancelAnimationFrame(frame);
  if (!world) return;
  resize();
  if (cells) draw();
  if (paused || !onScreen) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

const running = () => cells && !paused;
const overField = (e) => e.target === field || e.target === canvas;

function place(e) {
  const origin = canvas.getBoundingClientRect();
  return [e.clientX - origin.left, e.clientY - origin.top];
}

function hover() {
  hovered = pointer.present && pointer.free ? wasm.cells_pick(cells.at, cells.length, pointer.x, pointer.y) : -1;
  field.style.cursor = held >= 0 ? 'grabbing' : hovered >= 0 ? 'grab' : '';
}

field.addEventListener('pointermove', (e) => {
  const [x, y] = place(e);
  const dt = Math.max(8, e.timeStamp - pointer.at) / 1000;
  if (pointer.present && dt < .1) {
    const vx = (x - pointer.x) / dt, vy = (y - pointer.y) / dt;
    const slow = Math.min(1, 1400 / (Math.hypot(vx, vy) || 1));
    pointer.vx += (vx * slow - pointer.vx) * .5;
    pointer.vy += (vy * slow - pointer.vy) * .5;
  }
  Object.assign(pointer, { x, y, at: e.timeStamp, present: true, free: overField(e) });
});
// Press a cell to drag and throw it, or empty plasma to send out a ripple.
field.addEventListener('pointerdown', (e) => {
  if (!running() || !overField(e) || e.button || !e.isPrimary) return;
  const [x, y] = place(e);
  Object.assign(pointer, { x, y, vx: 0, vy: 0, at: e.timeStamp, present: true, free: true });
  held = wasm.cells_pick(cells.at, cells.length, x, y);
  hovered = held;
  if (held < 0) return Object.assign(ripple, { x, y, start: performance.now() / 1000 });
  field.style.cursor = 'grabbing';
  field.setPointerCapture(e.pointerId);
});
field.addEventListener('mousedown', (e) => { if (overField(e)) e.preventDefault(); }); // no text selection while dragging
// A finger on a cell drags it. Anywhere else it scrolls the page as usual.
field.addEventListener('touchstart', (e) => {
  if (!running() || !overField(e) || e.touches.length > 1) return;
  if (wasm.cells_pick(cells.at, cells.length, ...place(e.touches[0])) >= 0) e.preventDefault();
}, { passive: false });
function release() {
  held = -1;
  field.style.cursor = '';
}
function leave() {
  release();
  Object.assign(pointer, { present: false, vx: 0, vy: 0 });
}
field.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') release(); else leave(); });
field.addEventListener('pointerleave', leave);
field.addEventListener('pointercancel', leave);
calm.addEventListener('change', () => { release(); paused = calm.matches; update(); });

// Without the cells the page still works, on plain black.
start().then(() => {
  membrane = allocate(MEMBRANE, Float32Array);
  parts = allocate(members.length * PART, Float32Array);
  outline = allocate(48 * 2, Float32Array);
  world = allocate(20, Float32Array);
  update();
  const sizes = new ResizeObserver(() => {
    resize();
    if (running()) carry();
  });
  for (const el of [field, panel]) sizes.observe(el);
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); }).observe(field);
}).catch((e) => { undress(); console.warn(e); });

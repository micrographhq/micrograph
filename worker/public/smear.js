// Two blood cells in the empty corners of the pages behind the resizer, drawn by the same engine/cells as the front page's.
// They stay where they are and turn slowly until they are dragged, then spin on and slow down. Light near the mouse glows.
import { CELL, FRAME, MEMBRANE, PIXEL, allocate, calm, cover, field, paint, start, wasm, yields } from './field.js';
import { DROPLET, PART, STRAND, control, follow, here, menu, wormMenu, write } from './parts.js';

const homes = [...document.querySelectorAll('.cell')]; // which the stylesheet puts clear of the text
// Drawn as parts of a cell, like the front page's buttons.
const gather = () => [
  here,
  ...[...field.querySelectorAll('.copy')].map((el) => ({ el, kind: DROPLET })),
  ...[...field.querySelectorAll('.quiet, .doc-header, .organic-rule')].map((el) => ({ el, kind: STRAND })),
  ...[...field.querySelectorAll('.charts thead')].map((el) => ({ el, kind: STRAND, thin: true })),
  ...[...field.querySelectorAll('.tabs')].map((tabs) => ({ get el() { return tabs.querySelector(':checked').parentElement; }, kind: STRAND })),
];
let members = gather();
const FAR = 1e5; // where the membrane goes, as this page has none
const mouse = { x: 0, y: 0, present: false }; // in the window
const glow = { x: 0, y: 0 }; // follows the mouse, in CSS pixels from the field's corner
const axes = homes.map((_, i) => i % 2 ? [-.5, -.6, .62] : [.4, -.3, .87]); // which way each cell's flat side looks: right, down and out of the page
const spins = homes.map((_, i) => i % 2 ? [-26, 20] : [34, 14]); // how fast each cell's near side goes right and down, in CSS pixels a second
const seen = homes.map(() => false); // whether each one is on the screen
let held = -1, heldAt = 0;
let parts, cells, world, membrane, width = 0, height = 0, frame = 0, last = 0, elapsed = 0;

const home = (i) => {
  const { offsetLeft, offsetTop, offsetWidth } = homes[i], r = offsetWidth / 2;
  return [offsetLeft + r, offsetTop + r, r];
};

function place({ x, y }) {
  const origin = field.getBoundingClientRect();
  return { x: x - origin.left, y: y - origin.top };
}

// Advances time so organic strands, dividers and button droplets ripple continuously.
function writeWorld() {
  const w = field.clientWidth, h = field.clientHeight;
  world.view.set([w, h, FAR, FAR, FAR + 100, FAR + 100, glow.x, glow.y, 0, 0, mouse.present ? 1 : 0, elapsed, 60, held, -1, w * .62, 0, 0, 0, FAR]);
}

function pose() {
  const view = cells.view;
  homes.forEach((_, i) => {
    const [x, y, r] = home(i), [right, down, out] = axes[i], at = r ? [x, y] : [-FAR, -FAR]; // small screens hide one
    view.set([...at, 0, 0, r || 1, Math.acos(Math.max(-1, Math.min(1, out))), Math.atan2(down, right), 1, 0, 0, 0, 0], i * CELL);
  });
}

// Rolls a cell under the mouse, as if it were a ball of its size.
function roll(i, dx, dy) {
  const far = Math.hypot(dx, dy);
  if (!far) return;
  const [right, down, out] = axes[i], angle = far / home(i)[2], ux = dx / far, uy = dy / far;
  const along = right * ux + down * uy, turned = along * Math.cos(angle) + out * Math.sin(angle);
  axes[i] = [right + (turned - along) * ux, down + (turned - along) * uy, out * Math.cos(angle) - along * Math.sin(angle)];
}

// A cell with data-facing sways about one pose, and comes back to it after a throw. It is a zero on the pages for errors.
function face(i, dt) {
  const [right, down, out] = axes[i], side = out < 0 ? -1 : 1; // both sides look the same, so take the nearer one
  const goal = [(-.56 + .16 * Math.sin(elapsed * .7 + i * 1.7)) * side, (.2 + .16 * Math.cos(elapsed * .53 + i * 1.7)) * side, .8 * side];
  const k = calm.matches ? 1 : 1 - Math.exp(-dt * 2.2);
  const next = [right, down, out].map((v, j) => v + (goal[j] - v) * k), size = Math.hypot(...next) || 1;
  axes[i] = next.map((v) => v / size);
}

// Keeps the cells turning. One that was let go slows down fast at first, then gently to a stop.
const thrown = homes.map(() => false);
function spin(dt) {
  spins.forEach((speed, i) => {
    if (i === held || !seen[i]) return;
    if ('facing' in homes[i].dataset && (!thrown[i] || Math.hypot(...speed) < 60)) return face(i, dt);
    roll(i, speed[0] * dt, speed[1] * dt);
    if (!thrown[i]) return;
    const fast = Math.hypot(...speed), left = Math.max(0, fast * Math.exp(-dt * .65) - 7 * dt);
    spins[i] = fast ? speed.map((v) => v * left / fast) : [0, 0];
  });
}
const spinning = () => spins.some((speed, i) => i !== held && seen[i] && Math.hypot(...speed) > 0);

let wormed = false;
function resize() {
  const w = field.clientWidth, h = field.clientHeight;
  if (!w || !h || (w === width && h === height)) return;
  width = w;
  height = h;
  cover(w, h);
  for (const el of [field, menu]) el.classList.add('live');
  settle();
  if (!wormed) {
    wormed = true;
    if (wormMenu(parts.view, 0, field, calm.matches)) { draw(); wake(); }
  }
}

// Draws everything where it belongs at once.
function settle() {
  Object.assign(glow, place(mouse));
  homes.forEach((el, i) => { if ('facing' in el.dataset) face(i, 1); });
  writeWorld();
  for (let i = 0; i < 60; i++) float(1 / 30);
  draw();
}

// Moves the parts to where they belong, and their words along with them.
function float(dt) {
  const found = members.map((member) => control(member, field, true));
  members.forEach(({ kind }, i) => write(parts.view, i, kind, found[i]));
  wasm.cells_float(parts.at, parts.length, membrane.at, membrane.length, world.at, world.length, dt);
  members.forEach(({ el, kind }, i) => { if (kind === DROPLET) follow(parts.view, i, el, found[i]); });
}

function draw() {
  pose();
  paint({ cells, membrane, parts, world });
}

// Runs continuously while the tab is visible and reduced motion is off.
function tick(now) {
  frame = !document.hidden && !calm.matches ? requestAnimationFrame(tick) : 0;
  if (now - last < FRAME - 2) return;
  const dt = Math.min(.05, (now - last) / 1000), { x, y } = place(mouse), k = 1 - Math.exp(-dt * 9);
  last = now;
  elapsed += dt;
  glow.x += (x - glow.x) * k;
  glow.y += (y - glow.y) * k;
  spin(dt);
  writeWorld();
  float(dt);
  draw();
}

function wake() {
  if (!width) return;
  if (calm.matches) return settle();
  if (frame || document.hidden) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

function update() {
  cancelAnimationFrame(frame);
  frame = 0;
  if (!world) return;
  resize();
  wake();
}

// Which cell is under the mouse, or -1.
function pick(e) {
  if (!width || e.target.closest?.('a, button, input, label, pre')) return -1;
  const { x, y } = place(e);
  return homes.findIndex((_, i) => { const [cx, cy, r] = home(i); return Math.hypot(x - cx, y - cy) < r; });
}
addEventListener('pointermove', (e) => {
  const at = { x: e.clientX, y: e.clientY };
  if (!mouse.present) Object.assign(glow, place(at));
  if (held >= 0) {
    const dx = at.x - mouse.x, dy = at.y - mouse.y, dt = Math.max(8, e.timeStamp - heldAt) / 1000;
    roll(held, dx, dy);
    heldAt = e.timeStamp;
    const slow = Math.min(1, 1800 / (Math.hypot(dx, dy) / dt || 1));
    spins[held] = spins[held].map((v, k) => v + ([dx, dy][k] / dt * slow - v) * .5);
  }
  Object.assign(mouse, at, { present: true });
  field.style.cursor = held >= 0 ? 'grabbing' : pick(e) >= 0 ? 'grab' : '';
  wake();
}, { passive: true });
field.addEventListener('pointerdown', (e) => {
  if (e.button || !e.isPrimary || yields(e.pointerType)) return;
  held = pick(e);
  if (held < 0) return;
  thrown[held] = true;
  spins[held] = [0, 0];
  heldAt = e.timeStamp;
  Object.assign(mouse, { x: e.clientX, y: e.clientY, present: true });
  field.style.cursor = 'grabbing';
  field.setPointerCapture(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel']) field.addEventListener(type, (e) => {
  if (held >= 0 && e.timeStamp - heldAt > 80) spins[held] = [0, 0]; // it was held still before it was let go
  held = -1;
  field.style.cursor = '';
});
field.addEventListener('mousedown', (e) => { if (held >= 0) e.preventDefault(); }); // no text selection while dragging
// A finger on a cell turns it. Anywhere else it scrolls the page as usual.
field.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1 && !yields('touch') && pick(e.touches[0]) >= 0) e.preventDefault();
}, { passive: false });
document.documentElement.addEventListener('pointerleave', () => { mouse.present = false; wake(); });
for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'focusin', 'focusout', 'scroll']) addEventListener(type, wake, { passive: true });
field.addEventListener('change', () => { if (width) settle(); }); // another tab

calm.addEventListener('change', update);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
  else wake();
});
addEventListener('docs:page', () => {
  members = gather();
  if (!wasm) return;
  parts?.free();
  parts = allocate(members.length * PART, Float32Array);
  resize();
  settle();
  wake();
});
// Without the cells the page still works.
start().then(() => {
  cells = homes.length ? allocate(homes.length * CELL, Float32Array) : { at: 0, length: 0 };
  membrane = allocate(MEMBRANE, Float32Array);
  parts = allocate(members.length * PART, Float32Array);
  world = allocate(20, Float32Array);
  update();
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) seen[homes.indexOf(target)] = isIntersecting;
    wake();
  });
  for (const el of homes) watch.observe(el);
  new ResizeObserver(resize).observe(field);
}).catch((e) => console.warn(e));

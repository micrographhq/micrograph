// The buttons, links and fields that are drawn as parts of a cell, on both pages: where each one is, and how it gives
// when it is pointed at or pressed. engine/cells moves and draws them.
export const PART = 14; // numbers per part, as in cells.blood
export const NUCLEUS = 0, VESICLE = 1, DROPLET = 2, STRAND = 3;

const mouse = { x: 0, y: 0, present: false };
let pressed, released, releasedAt = -1e9;
addEventListener('pointermove', (e) => Object.assign(mouse, { x: e.clientX, y: e.clientY, present: e.pointerType === 'mouse' }), { passive: true });
document.documentElement.addEventListener('pointerleave', () => { mouse.present = false; });
addEventListener('pointerdown', (e) => { pressed = e.target; }, { passive: true });
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, () => {
    [released, pressed] = [pressed, undefined];
    releasedAt = performance.now();
  }, { passive: true });
}

// An element's middle and size within the canvas's parent, without its floating.
export function box(el, field) {
  const w = el.offsetWidth, h = el.offsetHeight;
  let x = w / 2, y = h / 2;
  for (let at = el; at && at !== field; at = at.offsetParent) {
    x += at.offsetLeft + (at !== el ? at.clientLeft : 0);
    y += at.offsetTop + (at !== el ? at.clientTop : 0);
  }
  return { x, y, w, h };
}

export const lit = (el) => el.matches(':hover, :focus-visible') || !!el.querySelector(':focus-visible');

// A droplet round an element, or a strand under it.
// Gives nothing for a hidden one, or its middle, half its size, its glow and how far it leans to the pointer.
export function control({ el, kind, thin }, field, still) {
  if (!el) return; // a page that isn't in the menu
  const { x, y, w, h } = box(el, field);
  if (!w || !el.checkVisibility()) return;
  const on = lit(el);
  const down = !!pressed && el.contains(pressed);
  const sprung = !!released && el.contains(released) && performance.now() - releasedAt < 180;
  const size = still ? 1 : down ? .9 : sprung ? 1.12 : on ? 1.04 : 1;
  const glow = down || sprung || el.matches('input:focus, select:focus') ? 1 : on ? .6 : 0;
  if (kind === STRAND) return { x, y: y + h / 2 - 2, rx: w / 2 * size, ry: 4, glow: thin ? -1.25 : glow, leanX: 0, leanY: 0 };
  let leanX = 0, leanY = 0;
  if (on && mouse.present && !still) {
    const origin = field.getBoundingClientRect();
    leanX = Math.max(-6, Math.min(6, (mouse.x - origin.left - x) * .12));
    leanY = Math.max(-4, Math.min(4, (mouse.y - origin.top - y) * .2));
  }
  return { x, y, rx: w / 2 * size, ry: Math.min(20, h / 2) * size, glow: thin ? glow - 1.05 : glow + .15, leanX, leanY };
}

// Fills in one part for control().
export function write(view, i, kind, found) {
  const at = i * PART;
  view[at + 12] = kind;
  view[at + 13] = i + 1;
  view[at + 8] = view[at + 9] = view[at + 11] = 0;
  if (!found) return; // hidden, so it shrinks away where it was
  view.set([found.x + found.leanX, found.y + found.leanY, found.rx, found.ry], at + 6);
  view[at + 11] = found.glow;
}

// Moves a droplet's words along with it.
export function follow(view, i, el, found) {
  if (!found) return;
  el.style.translate = `${(view[i * PART] - found.x).toFixed(1)}px ${(view[i * PART + 1] - found.y).toFixed(1)}px`;
}

// The menu is outside the canvas's parent, which starts at the same corner of the page.
export const menu = document.getElementById('menu');
export const here = { el: menu.querySelector('[aria-current]'), kind: STRAND };

// Remembers where the active menu strand sat so it can worm across from the previous page's link.
export function wormMenu(view, index, field, still) {
  if (!here.el || index < 0) return false;
  const cur = box(here.el, field);
  let prev = null;
  try {
    prev = JSON.parse(sessionStorage.getItem('micrograph:menu') || 'null');
    sessionStorage.setItem('micrograph:menu', JSON.stringify({ x: cur.x, rx: cur.w / 2 }));
  } catch {}
  if (still || !prev || Math.abs(prev.x - cur.x) <= 1) return false;
  view.set([prev.x, cur.y + cur.h / 2 - 2, 0, 0, prev.rx, 4], index * PART);
  return true;
}

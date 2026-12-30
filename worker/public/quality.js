// The hidden /quality page: the original next to the engine's result, at the same size, with every option to try.
const $ = (id) => document.getElementById(id);
const stage = $('stage'), layers = $('layers'), split = $('split'), message = $('message'), form = $('dials');
const canvases = { original: $('original'), ours: $('ours') };
const chosen = (name) => document.querySelector(`[name=${name}]:checked`).value;
const kilobytes = (n) => n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(2)} MB`;

// What is on the stage. The middle of the view is `x`, `y` of the image, from 0 to 1.
const view = { width: 0, height: 0, x: 0.5, y: 0.5, scale: 1 };

function draw() {
  const { clientWidth: w, clientHeight: h } = stage, zoom = chosen('zoom'), show = chosen('show');
  stage.dataset.show = show;
  if (!view.width) return;
  const one = 1 / devicePixelRatio; // an image pixel for each of the screen's
  view.scale = zoom === 'fit' ? Math.min(one, w / view.width, h / view.height) : zoom * one;
  const wide = view.width * view.scale, high = view.height * view.scale;
  stage.classList.toggle('zoomed', wide > w + 1 || high > h + 1);
  stage.classList.toggle('enlarged', view.scale > one);
  // Keep the edges of a larger image out of the view, and a smaller one in the middle.
  const inside = (at, length, room) => length <= room ? 0.5 : Math.min(Math.max(at, room / 2 / length), 1 - room / 2 / length);
  view.x = inside(view.x, wide, w);
  view.y = inside(view.y, high, h);
  // On whole screen pixels, or everything blurs.
  const snap = (n) => Math.round(n * devicePixelRatio) / devicePixelRatio;
  const left = snap(w / 2 - view.x * wide), top = snap(h / 2 - view.y * high);
  Object.assign(layers.style, { width: `${wide}px`, height: `${high}px`, transform: `translate(${left}px,${top}px)` });
  const at = w * split.value / 100;
  $('divider').style.left = `${at}px`;
  canvases.ours.style.clipPath = show === 'split' ? `inset(0 0 0 ${Math.min(Math.max(at - left, 0), wide)}px)` : '';
}
new ResizeObserver(draw).observe(stage);
split.addEventListener('input', draw);
for (const input of document.querySelectorAll('[name=show],[name=zoom]')) input.addEventListener('change', draw);

// Dragging moves the divider when the whole image is in view, and the image when it isn't. The divider always moves.
let drag;
stage.addEventListener('pointerdown', (e) => {
  if (e.button || !e.isPrimary) return;
  const divides = !!e.target.closest('#divider') || (!stage.classList.contains('zoomed') && chosen('show') === 'split');
  drag = { divides, x: e.clientX, y: e.clientY };
  stage.setPointerCapture(e.pointerId);
  if (divides) slide(e);
});
stage.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary) return;
  if (drag.divides) return slide(e);
  view.x -= (e.clientX - drag.x) / (view.width * view.scale);
  view.y -= (e.clientY - drag.y) / (view.height * view.scale);
  Object.assign(drag, { x: e.clientX, y: e.clientY });
  draw();
});
for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, () => { drag = undefined; });
function slide(e) {
  const { left, width } = stage.getBoundingClientRect();
  split.value = (e.clientX - left) / width * 100;
  draw();
}
// A double click looks closer at that spot, and another goes back.
stage.addEventListener('dblclick', (e) => {
  if (e.target.closest('#divider') || !view.width) return;
  const box = layers.getBoundingClientRect();
  const closer = chosen('zoom') === 'fit';
  if (closer) Object.assign(view, { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
  document.querySelector(`[name=zoom][value="${closer ? 2 : 'fit'}"]`).checked = true;
  draw();
});

/** The options as set, without the ones left at their defaults. */
function options() {
  const shape = chosen('shape'), format = chosen('format'), value = (id) => $(id).valueAsNumber;
  const set = shape === 'whole' ? { size: value('size') } : { width: value('width'), height: value('height') };
  if (shape === 'inside') set.fit = 'inside';
  if (shape === 'cover' && $('position').value !== 'center') set.position = $('position').value;
  if (value('dpr') !== 1) set.dpr = value('dpr');
  if (format !== 'png') set.quality = value('quality');
  if (value('margin') !== 100) set.margin = value('margin');
  set.format = format;
  return set;
}

// One request at a time. Changes made meanwhile wait, and only the last of them counts.
const worker = new Worker('/quality-worker.js', { type: 'module' });
let busy = false, waiting = false, picked, id = 0, slow;
function make() {
  const shape = chosen('shape');
  for (const dial of form.querySelectorAll('[data-on]')) {
    dial.hidden = !(dial.dataset.on === shape || (dial.dataset.on === 'box' && shape !== 'whole'));
    for (const input of dial.querySelectorAll('input')) input.disabled = dial.hidden;
  }
  for (const input of $('quality').parentElement.querySelectorAll('input')) input.disabled = chosen('format') === 'png';
  const wrong = [...form.elements].find((input) => !input.checkValidity());
  if (wrong) {
    message.textContent = `${wrong.labels[0].textContent}: ${wrong.min} to ${wrong.max}${wrong.step === '1' ? ', whole numbers' : ''}`;
    return;
  }
  message.textContent = '';
  const set = options();
  $('code').firstElementChild.textContent = `await thumbnail(image, {\n${Object.entries(set).map(([k, v]) => `  ${k}: ${typeof v === 'string' ? `'${v}'` : v},\n`).join('')}});`;
  if (busy) { waiting = true; return; }
  busy = true;
  waiting = false;
  clearTimeout(slow);
  slow = setTimeout(() => { message.textContent = 'Working'; }, 400);
  worker.postMessage({ id: ++id, file: picked, options: set });
  picked = undefined;
}
function put(canvas, bitmap) {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
}
worker.onmessage = ({ data: { error, ours, original, bloodMs, size, from } }) => {
  busy = false;
  clearTimeout(slow);
  message.textContent = error ?? '';
  if (ours) {
    const { width, height } = ours;
    put(canvases.ours, ours);
    if (original) put(canvases.original, original);
    Object.assign(view, { width, height });
    $('from').textContent = `${from.width} × ${from.height}, ${kilobytes(from.size)}`;
    $('to').textContent = `${width} × ${height}, ${kilobytes(size)}`;
    $('time').textContent = `${Math.round(bloodMs)} ms`;
    draw();
  }
  if (waiting) make();
};
worker.onerror = () => { busy = false; message.textContent = 'This browser can’t run the comparison.'; };

form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', (e) => {
  if (e.target.id === 'file') return;
  const { for: name } = e.target.dataset;
  if (name) $(name).value = e.target.value;
  else if (e.target.type === 'number') form.querySelector(`[data-for=${e.target.id}]`).value = e.target.value;
  make();
});

const samples = [...form.querySelectorAll('[data-name]')];
let asked = 0; // the last image asked for, so that a slow download can't replace a newer choice
function use(file, button) {
  if (!file) return;
  asked++;
  for (const each of samples) each.setAttribute('aria-pressed', each === button);
  $('upload').classList.toggle('picked', !button);
  picked = file;
  Object.assign(view, { x: 0.5, y: 0.5 });
  make();
}
async function sample(button) {
  const mine = ++asked;
  message.textContent = 'Loading';
  try {
    const response = await fetch(`/examples/${button.dataset.name}.jpg`);
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (mine === asked) use(file, button);
  } catch {
    if (mine === asked) message.textContent = 'Could not load that image.';
  }
}
for (const button of samples) button.addEventListener('click', () => sample(button));
$('file').addEventListener('change', ({ target }) => { use(target.files[0]); target.value = ''; });
addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) stage.classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('over');
  use(e.dataTransfer.files[0]);
});
$('code').addEventListener('click', async () => {
  const [code, said] = $('code').children;
  await navigator.clipboard.writeText(code.textContent).then(() => { said.textContent = 'Copied'; }, () => getSelection().selectAllChildren(code));
  setTimeout(() => { said.textContent = 'Copy'; }, 1500);
});
sample(samples[0]);

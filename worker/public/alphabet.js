// The letters of /alphabet, made of the same tubes as the numbers on the pages for errors. They show A to Z, or what is
// typed or in the address, as in /alphabet?text=james. Each O and zero is a blood cell, which smear.js draws.
import { calm, field } from './field.js';
import { MOST, address, clean, fit, isCell, look, widthOf } from './letters.js';
import { tubes } from './tubes.js';

const stage = document.getElementById('letters'), input = document.getElementById('text'), send = document.getElementById('send');
const cells = [...stage.querySelectorAll('.cell')]; // as many as there can be letters, because smear.js wants them from the start

const upright = matchMedia('(max-width: 700px) and (orientation: portrait)');

let shown = []; // each letter in turn, and the element it is drawn over
let text, laid;

// Puts the letters where they belong. Those that were there before keep their elements, so that they move and are not written again.
function lay() {
  // On a phone the alphabet is larger than the screen, and scrolls.
  const scrolls = !text && upright.matches;
  field.toggleAttribute('data-scrolls', scrolls);
  const width = stage.clientWidth, height = scrolls ? Infinity : stage.clientHeight;
  if (!width || !height || laid === `${text}|${width}|${height}`) return;
  laid = `${text}|${width}|${height}`;
  const { lines, tall } = fit(text, width, height);
  const chars = [...lines.join('').replaceAll(' ', '')];
  let same = 0, end = 0;
  while (same < Math.min(chars.length, shown.length) && chars[same] === shown[same].char) same++;
  while (end < Math.min(chars.length, shown.length) - same && chars.at(-1 - end) === shown.at(-1 - end).char) end++;
  const kept = shown.slice(shown.length - end), free = cells.filter((cell) => !shown.slice(0, same).concat(kept).some(({ el }) => el === cell));
  const fresh = chars.slice(same, chars.length - end).map((char) => {
    const el = isCell(char) ? free.pop() : document.createElement('i');
    if (!isCell(char)) el.style.width = `calc(var(--tall) * ${widthOf(char)})`;
    return { char, el };
  });
  shown = [...shown.slice(0, same), ...fresh, ...kept];
  let at = 0;
  const rows = lines.map((line) => {
    const row = document.createElement('div');
    for (const word of line.split(' ')) {
      const span = document.createElement('span');
      for (const _ of word) span.append(shown[at++].el);
      row.append(span);
    }
    return row;
  });
  stage.style.setProperty('--tall', `${tall}px`);
  stage.replaceChildren(...rows, ...cells.filter((cell) => !shown.some(({ el }) => el === cell)));
  tubes(shown.filter(({ char }) => !isCell(char)).map(({ char, el }) => ({ el, strokes: look(char).strokes })), text ? .12 : .06);
  if (calm.matches) field.dispatchEvent(new Event('change')); // smear.js then draws once
}

const link = () => address(text && input.value.trim());

function show(typed) {
  text = clean(typed);
  stage.setAttribute('aria-label', text || 'The letters A to Z');
  lay();
}

input.value = (new URLSearchParams(location.search).get('text') ?? '').slice(0, MOST);
show(input.value);
new ResizeObserver(lay).observe(stage);
input.addEventListener('input', () => {
  show(input.value);
  history.replaceState(null, '', link());
});
input.form.addEventListener('submit', (e) => {
  e.preventDefault();
  input.blur(); // puts a phone's keyboard away
});

// A phone offers its own ways to send the link. Elsewhere it is copied.
const shares = !!navigator.share && matchMedia('(pointer: coarse)').matches, label = send.textContent = shares ? 'Send link' : 'Copy link';
let back;
send.addEventListener('click', async () => {
  const url = new URL(link(), location.href).href;
  let said = '';
  try {
    if (shares) await navigator.share({ url });
    else {
      await navigator.clipboard.writeText(url);
      said = 'Copied';
    }
  } catch (e) {
    if (e.name !== 'AbortError') said = 'Copy the address';
  }
  if (!said) return;
  send.textContent = said;
  clearTimeout(back);
  back = setTimeout(() => { send.textContent = label; }, 2000);
});

// Keeps the letters above a phone's keyboard, which covers the page without making it smaller.
const view = window.visualViewport;
view?.addEventListener('resize', () => {
  const covered = view.scale === 1 && innerHeight - view.height > 120;
  field.style.height = covered ? `${view.height}px` : '';
});

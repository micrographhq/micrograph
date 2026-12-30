// The letters of /alphabet, made of the same tubes as the numbers on the pages for errors. They show A to Z, or what is
// typed or in the address, as in /alphabet?text=james. Each O and zero is a blood cell, which smear.js draws.
import { DIGITS } from './digits.js';
import { calm, field } from './field.js';
import { tubes } from './tubes.js';

const TOP = .08, FOOT = .92, STEM = .1; // in a box 1 tall
const STEP = .11; // about how far apart the nodes are

// A straight limb through the points given.
function line(...points) {
  const nodes = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], steps = Math.ceil(Math.hypot(bx - ax, by - ay) / STEP);
    for (let k = 1; k <= steps; k++) nodes.push([ax + (bx - ax) * k / steps, ay + (by - ay) * k / steps]);
  }
  return nodes;
}

// Part of an ellipse, in degrees clockwise from the right.
function arc(x, y, rx, ry, from, to) {
  const turn = (to - from) * Math.PI / 180, steps = Math.ceil(Math.abs(turn) * Math.max(rx, ry) / (STEP * .8));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const a = from * Math.PI / 180 + turn * k / steps;
    return [x + rx * Math.cos(a), y + ry * Math.sin(a)];
  });
}

// One limb that runs on smoothly from part to part, each starting where the last one ended.
const smooth = (...parts) => parts.flatMap((part, i) => i ? part.slice(1) : part);
const stem = (x = STEM) => [line([x, TOP], [x, FOOT])];
// The round part of a B, D, P or R, from the stem and back to it.
const bowl = (top, foot, x, rx) => {
  const y = (top + foot) / 2;
  return [smooth(line([STEM, top], [x, top]), arc(x, y, rx, foot - y, -90, 90), line([x, foot], [STEM, foot]))];
};
// Limbs that meet at corners.
const corners = (...points) => points.slice(1).map((point, i) => line(points[i], point));

const dot = (x) => [line([x, FOOT - .01], [x, FOOT])];

// Each letter is a list of strokes, and a stroke is a list of limbs.
const SHAPES = {
  A: [corners([.1, FOOT], [.4, TOP], [.7, FOOT]), corners([.2, .64], [.6, .64])],
  B: [stem(), bowl(TOP, .48, .34, .2), bowl(.48, FOOT, .36, .22)],
  C: [[arc(.46, .5, .36, .42, -48, -312)]],
  D: [stem(), bowl(TOP, FOOT, .28, .36)],
  E: [corners([.52, TOP], [STEM, TOP], [STEM, FOOT], [.52, FOOT]), corners([STEM, .5], [.45, .5])],
  F: [corners([.52, TOP], [STEM, TOP], [STEM, FOOT]), corners([STEM, .5], [.45, .5])],
  G: [[arc(.46, .5, .36, .42, -48, -355), line([.819, .537], [.52, .537])]],
  H: [stem(), stem(.66), corners([STEM, .5], [.66, .5])],
  I: [stem()],
  J: [[smooth(line([.48, TOP], [.48, .7]), arc(.29, .7, .19, .22, 0, 165))]],
  K: [stem(), corners([.58, TOP], [STEM, .58]), corners([.27, .42], [.6, FOOT])],
  L: [corners([STEM, TOP], [STEM, FOOT], [.5, FOOT])],
  M: [corners([.1, FOOT], [.1, TOP], [.45, .62], [.8, TOP], [.8, FOOT])],
  N: [corners([.1, FOOT], [.1, TOP], [.66, FOOT], [.66, TOP])],
  P: [stem(), bowl(TOP, .54, .34, .23)],
  Q: [[arc(.46, .5, .36, .42, -90, -450)], corners([.55, .67], [.82, .94])],
  R: [stem(), bowl(TOP, .54, .34, .23), corners([.32, .54], [.58, FOOT])],
  S: [[smooth(arc(.34, .285, .22, .205, -25, -270), arc(.34, .705, .24, .215, -90, 155))]],
  T: [corners([.1, TOP], [.66, TOP]), stem(.38)],
  U: [[smooth(line([.1, TOP], [.1, .64]), arc(.38, .64, .28, .28, 180, 0), line([.66, .64], [.66, TOP]))]],
  V: [corners([.1, TOP], [.4, FOOT], [.7, TOP])],
  W: [corners([.1, TOP], [.3, FOOT], [.52, .3], [.74, FOOT], [.94, TOP])],
  X: [corners([.1, TOP], [.64, FOOT]), corners([.64, TOP], [.1, FOOT])],
  Y: [corners([.1, TOP], [.38, .5], [.66, TOP]), corners([.38, .5], [.38, FOOT])],
  Z: [corners([.1, TOP], [.6, TOP], [.1, FOOT], [.6, FOOT])],
  1: [corners([STEM, .25], [.32, TOP], [.32, FOOT])],
  2: [[smooth(arc(.34, .32, .24, .24, -165, 38), line([.529, .468], [STEM, FOOT])), line([STEM, FOOT], [.6, FOOT])]],
  3: [[arc(.32, .285, .21, .205, -155, 90), arc(.32, .705, .24, .215, -90, 155)]],
  6: [[smooth(arc(.54, .68, .44, .6, -95, -180), arc(.34, .68, .24, .24, -180, -540))]],
  7: [corners([STEM, TOP], [.6, TOP], [.28, FOOT])],
  8: [[arc(.34, .285, .2, .205, 90, 450)], [arc(.34, .705, .24, .215, -90, 270)]],
  9: [[smooth(arc(.34, .32, .24, .24, 0, -360), arc(.14, .32, .44, .6, 0, 85))]],
  '!': [[line([STEM, TOP], [STEM, .62])], dot(STEM)],
  '?': [[smooth(arc(.32, .3, .22, .22, -165, 60), line([.43, .49], [.32, .66]))], dot(.32)],
  '.': [dot(STEM)],
  ',': [[line([.16, .88], [STEM, 1])]],
  "'": [[line([STEM, TOP], [STEM, .24])]],
  '-': [[line([STEM, .52], [.4, .52])]],
  '&': [[smooth(line([.66, FOOT], [.21, .35]), arc(.35, .25, .17, .17, 145, 395), line([.489, .348], [.17, .58]), arc(.32, .71, .22, .21, 220, 25), line([.519, .799], [.66, .56]))]],
};

// What tubes.js draws: the nodes of each stroke, where its limbs change, and its share of the time.
function strokes(letter) {
  const all = letter.reduce((sum, limbs) => sum + limbs.flat().length, 0);
  let from = 0;
  return letter.map((limbs) => {
    const turns = [];
    let at = 0;
    for (const limb of limbs.slice(0, -1)) turns.push(at += limb.length - 1);
    const takes = limbs.flat().length / all, stroke = { from, takes, turns, nodes: smooth(...limbs) };
    from += takes;
    return stroke;
  });
}

const drawn = new Map(); // the strokes and width of each glyph that has been used
function look(char) {
  if (!drawn.has(char)) {
    const found = DIGITS[char] ?? strokes(SHAPES[char]);
    // As wide as the glyph, with the room at its left on its right too.
    drawn.set(char, { strokes: found, width: Math.max(...found.flatMap(({ nodes }) => nodes.map(([x]) => x))) + STEM });
  }
  return drawn.get(char);
}
const isCell = (char) => char === 'O' || char === '0';
const widthOf = (char) => isCell(char) ? .92 : look(char).width;

const GAP = .17, SPACE = .5, LINE = 1.27; // between letters, words and the tops of lines, for letters 1 tall
const TALLEST = 300, SPLITS = 60; // CSS pixels. Words are only broken where they would otherwise be smaller than this.
const ALPHABET = [['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ'], ['ABCD', 'EFGHI', 'JKLMN', 'OPQR', 'STUV', 'WXYZ']];

const stage = document.getElementById('letters'), input = document.getElementById('text'), send = document.getElementById('send');
const cells = [...stage.querySelectorAll('.cell')]; // as many as there can be letters, because smear.js wants them from the start
const MOST = input.maxLength;

// What can be drawn of a text.
function clean(text) {
  return [...text.normalize('NFD').replace(/[‘’`]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').toUpperCase()]
    .filter((char) => char === ' ' || isCell(char) || Object.hasOwn(DIGITS, char) || Object.hasOwn(SHAPES, char)).slice(0, MOST).join('').trim();
}

const measure = (line) => [...line].reduce((sum, char) => sum + (char === ' ' ? SPACE - GAP : widthOf(char) + GAP), -GAP);

// Lines no wider than `most`, or nothing if a word is.
function wrap(text, most, split) {
  const lines = [];
  let line = '';
  for (let word of text.split(' ')) {
    if (line && measure(`${line} ${word}`) <= most) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (measure(word) > most) {
      if (!split) return;
      let end = word.length - 1;
      while (end > 1 && measure(word.slice(0, end)) > most) end--;
      if (end < 1) break;
      lines.push(word.slice(0, end));
      word = word.slice(end);
    }
    line = word;
  }
  return [...lines, line];
}

// The lines that fill the room best, and how tall their letters can be.
function fit(text, width, height) {
  const tallest = (lines) => Math.min(TALLEST, width / Math.max(...lines.map(measure)), height / (lines.length * LINE));
  if (!text) return ALPHABET.map((lines) => ({ lines, tall: tallest(lines) })).reduce((a, b) => b.tall > a.tall ? b : a);
  for (let tall = TALLEST; tall > 8; tall -= 2) {
    const lines = wrap(text, width / tall, tall <= SPLITS);
    if (lines && lines.length * LINE * tall <= height) return { lines, tall };
  }
  return { lines: [text], tall: 8 };
}

let shown = []; // each letter in turn, and the element it is drawn over
let text, laid;

// Puts the letters where they belong. Those that were there before keep their elements, so that they move and are not written again.
function lay() {
  const width = stage.clientWidth, height = stage.clientHeight;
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

const link = () => text ? `/alphabet?text=${encodeURIComponent(input.value.trim()).replaceAll('%20', '+')}` : '/alphabet';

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

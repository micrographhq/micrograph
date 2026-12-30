// The time series on /compare: memory and speed while each library resizes the same 5,000 images on a small server. Each panel's lines are an
// SVG stretched to its width, and the words and dots over them are placed by percentage, so it needs no script to draw.
// worker/public/timeline.js adds the readout under the mouse.
import { runs } from './long-run.js';

const NAMES = { native: 'Micrograph, native', micrograph: 'Micrograph, Wasm', sharp: 'sharp', 'sharp-mozjpeg': 'sharp, mozjpeg' };
const PANELS = [
  { key: 'memory', title: 'Memory in use', unit: 'MiB', about: 'MiB, the highest in each 50 images. Lower is better.' },
  { key: 'speed', title: 'Images a second', unit: '/s', about: 'Over each 250 images. Higher is better.' },
];
const end = Math.max(...runs.map(({ seconds }) => seconds));
const every = 30;
const long = Math.ceil(end / 10) * 10;

const percent = (value) => `${value.toFixed(2)}%`;
const nice = (most) => {
  const step = [10, 20, 25, 50, 100, 200, 250, 500].find((s) => most * 1.12 / s <= 5);
  return { step, top: Math.ceil(most * 1.12 / step) * step };
};

const ticks = `<svg class="ticks" aria-hidden="true">${Array.from({ length: Math.floor(long / every) + 1 }, (_, i) => i * every).map((second) => `<text x="${percent(second / long * 100)}" y="16" text-anchor="middle">${second ? `${second} s` : '0'}</text>`).join('')}</svg>`;

function panel({ key, title, unit, about }) {
  const { step, top } = nice(Math.max(...runs.flatMap((run) => run[key].map(([, value]) => value))));
  const y = (value) => 100 - value / top * 100;
  const rules = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const peaks = runs.map((run) => ({ name: run.name, at: run[key].reduce((best, point) => point[1] > best[1] ? point : best) }));
  const label = runs.map((run, i) => `${NAMES[run.name]} peaks at ${peaks[i].at[1]} ${unit}`).join(', ');
  return `<figure data-key="${key}" data-unit="${unit}" data-top="${top}">
<figcaption><b>${title}</b>${about}</figcaption>
<div class="plot"><svg role="img" aria-label="${title} over time. ${label}.">
${rules.map((value) => `<line class="rule" x2="100%" y1="${percent(y(value))}" y2="${percent(y(value))}"/>`).join('')}
<svg viewBox="0 0 ${long} 100" preserveAspectRatio="none" width="100%" height="100%">
${runs.map((run) => `<polyline class="${run.name}" points="${run[key].map(([at, value]) => `${at},${y(value).toFixed(2)}`).join(' ')}"/>`).join('\n')}
</svg>
${rules.map((value) => `<text x="-8" y="${percent(y(value))}" dy="5" text-anchor="end">${value}</text>`).join('')}
${peaks.map(({ name, at: [at, value] }) => {
    const x = at / long * 100, anchor = x > 95 ? 'end' : 'middle';
    // Under its dot when another peak's number is just above.
    const crowded = peaks.some(({ at: [other, higher] }) => higher > value && higher - value < top * 0.12 && Math.abs(other - at) < long * 0.15);
    return `<circle class="${name}" cx="${percent(x)}" cy="${percent(y(value))}" r="5"/><text class="peak" x="${percent(x)}" y="${percent(y(value))}" dy="${crowded ? 25 : -12}" text-anchor="${anchor}">${Math.round(value)}</text>`;
  }).join('\n')}
</svg></div>
${ticks}
</figure>`;
}

export const timeline = `<div class="timeline" data-long="${long}">
<div class="pair">${PANELS.map(panel).join('\n')}</div>
<ul class="key">${runs.map(({ name }) => `<li><i class="${name}"></i>${NAMES[name]}</li>`).join('')}</ul>
</div>
<script type="application/json" id="long-run">${JSON.stringify(runs.map(({ name, memory, speed }) => ({ name, title: NAMES[name], memory, speed })))}</script>`;

export const longRows = {
  whole: runs.map((run) => [NAMES[run.name], run.seconds, run.peak, run.jemalloc]),
  slow: runs.map((run) => [NAMES[run.name], Math.round(run.images / run.seconds), Math.round(run.slowest)]),
};

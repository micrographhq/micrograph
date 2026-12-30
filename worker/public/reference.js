// What /quality compares the engine with: the original at the same size and crop, shrunk with plain Lanczos3 from every
// pixel and never compressed. It shares no code with the engine, only its rules for placing a crop.
import { cropPoint } from './engine/micrograph.mjs';

/** Where a result of `w` x `h` pixels comes from in an upright image: its first source pixel and the step between two. */
export function place(image, { w, h }, options, focus = cropPoint(options.position ?? 'center')) {
  const crops = options.width && options.height && options.fit !== 'inside';
  if (!crops) return { w, h, left: 0, top: 0, across: image.width / w, down: image.height / h };
  const step = Math.min(image.width / w, image.height / h);
  const { orientation = 1 } = image;
  const start = (length, shown, at, flipped) => {
    const room = Math.max(0, length - shown);
    const from = Math.min(Math.max(room / 2 + (at - 0.5) * length, 0), room);
    if (step !== 1) return from;
    // At full size the engine starts on an even pixel of the image as stored.
    return flipped ? room - Math.floor((room - from) / 2) * 2 : Math.floor(from / 2) * 2;
  };
  return {
    w, h, across: step, down: step,
    left: start(image.width, w * step, focus[0], [2, 3, 6, 7].includes(orientation)),
    top: start(image.height, h * step, focus[1], [3, 4, 7, 8].includes(orientation)),
  };
}

/**
 * The points a smart crop can be centred on. The engine looks for one in a copy of the image at most 96 pixels long, so
 * there are at most 96, plus the middle.
 */
export function smartPoints({ width, height }, { width: w, height: h }) {
  const shrink = Math.min(1, 96 / Math.max(width, height));
  const small = [width, height].map(n => Math.max(1, Math.round(n * shrink)));
  const wide = small[0] / small[1] > w / h;
  const length = wide ? small[0] : small[1];
  const span = Math.max(1, Math.round(wide ? small[1] * w / h : small[0] * h / w));
  const points = [[0.5, 0.5]];
  for (let start = 0; start <= length - span; start++) {
    const at = (start + span / 2) / length;
    points.push(wide ? [at, 0.5] : [0.5, at]);
  }
  return points;
}

/** For each output pixel, the first source pixel it uses and how much of each it takes. */
function kernels(count, first, step, length) {
  const stretch = Math.max(1, step), reach = 3 * stretch;
  const sinc = x => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  return Array.from({ length: count }, (_, i) => {
    const middle = first + (i + 0.5) * step - 0.5;
    const from = Math.max(0, Math.ceil(middle - reach)), to = Math.min(length - 1, Math.floor(middle + reach));
    const weights = new Float32Array(to - from + 1);
    let sum = 0;
    for (let n = 0; n < weights.length; n++) {
      const x = (from + n - middle) / stretch;
      sum += weights[n] = sinc(x) * sinc(x / 3);
    }
    for (let n = 0; n < weights.length; n++) weights[n] /= sum;
    return { from, weights };
  });
}

/** Shrinks to RGBA. `read(x, y, width, height)` gives RGBA from the image, which is asked for a few rows at a time. */
export function shrink(read, image, { w, h, left, top, across, down }) {
  const columns = kernels(w, left, across, image.width), rows = kernels(h, top, down, image.height);
  const x0 = columns[0].from, x1 = Math.max(...columns.map(c => c.from + c.weights.length));
  const y0 = rows[0].from, y1 = Math.max(...rows.map(r => r.from + r.weights.length));
  const out = new Uint8ClampedArray(w * h * 4);
  const sums = new Map(); // rows of the output in progress
  const line = new Float32Array(w * 4), source = new Float32Array((x1 - x0) * 4);
  let opened = 0;
  const STRIP = 256;
  for (let y = y0; y < y1; y += STRIP) {
    const tall = Math.min(STRIP, y1 - y), pixels = read(x0, y, x1 - x0, tall);
    for (let row = 0; row < tall; row++) {
      // Colour counts by how opaque it is, so what is behind a transparent pixel doesn't bleed in.
      for (let i = 0, p = row * source.length; i < source.length; i += 4, p += 4) {
        const alpha = pixels[p + 3], share = alpha / 255;
        source[i] = pixels[p] * share;
        source[i + 1] = pixels[p + 1] * share;
        source[i + 2] = pixels[p + 2] * share;
        source[i + 3] = alpha;
      }
      for (let x = 0; x < w; x++) {
        const { from, weights } = columns[x];
        let r = 0, g = 0, b = 0, a = 0;
        for (let n = 0, p = (from - x0) * 4; n < weights.length; n++, p += 4) {
          const weight = weights[n];
          r += source[p] * weight;
          g += source[p + 1] * weight;
          b += source[p + 2] * weight;
          a += source[p + 3] * weight;
        }
        line[x * 4] = r; line[x * 4 + 1] = g; line[x * 4 + 2] = b; line[x * 4 + 3] = a;
      }
      const at = y + row;
      while (opened < h && rows[opened].from <= at) sums.set(opened++, new Float32Array(w * 4));
      for (const [o, sum] of sums) {
        const { from, weights } = rows[o], weight = weights[at - from];
        for (let i = 0; i < sum.length; i++) sum[i] += line[i] * weight;
        if (at < from + weights.length - 1) continue;
        for (let i = 0, p = o * w * 4; i < sum.length; i += 4, p += 4) {
          const alpha = sum[i + 3], share = alpha > 0 ? 255 / alpha : 0;
          out[p] = sum[i] * share;
          out[p + 1] = sum[i + 1] * share;
          out[p + 2] = sum[i + 2] * share;
          out[p + 3] = alpha;
        }
        sums.delete(o);
      }
    }
  }
  return out;
}

/** How far apart two sets of RGBA are, from 0. */
export function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) sum += (a[i + c] - b[i + c]) ** 2;
  return sum;
}

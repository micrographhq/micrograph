import { longRows, timeline } from './timeline.js';

// Linux comparison measurements recorded on 2026-12-28. Each row contains the library and measured columns.
const NATIVE = 'Micrograph, native';
const WASM = 'Micrograph, Wasm';
const MOZJPEG = 'sharp, mozjpeg'; // its option for smaller files
const COST = [['Time', 'ms'], ['Peak RSS growth', 'MiB']];
const JPEG_COST = [['Time', 'ms'], ['Quality score', 'pts']];
// Times are from bench/bench.mjs, at the per-image qualities bench/equal-quality.mjs found where a chart says the same
// quality. Memory for one image is from bench/memory.mjs.
const groups = [
  {
    name: 'Full-size web JPEGs, matched for quality',
    about: '50 camera photos resized to 2048 px JPEG at matched perceptual quality.',
    tests: [
      {
        title: 'Time and memory',
        note: 'Mean per image over 50 images.',
        rows: [[NATIVE, 86.1, 7.6], [WASM, 119.6, 37.8], ['sharp', 186.6, 62.3], [MOZJPEG, 476.3, 63.2], ['wasm-vips', 321.5, 138.3], ['jSquash', 1336, 362.6]],
      },
      {
        title: 'File size and quality',
        note: 'The same files, scored out of 100 for visual similarity.',
        columns: [['JPEG', 'KB'], ['Quality score', 'pts']],
        rows: [[NATIVE, 390.7, 77.3], [WASM, 390.7, 77.3], ['sharp', 444.7, 77.3], [MOZJPEG, 386.6, 77.2], ['wasm-vips', 454.1, 77.3], ['jSquash', 418, 78.1]],
      },
    ],
  },
  // From bench/long-server.sh, by way of bench/long-sum.mjs.
  {
    name: '5,000 different images on a small server',
    about: 'Two images at a time on 2 CPUs and 2 GB of memory, with random crops, sizes and formats and nothing cached. Each library reads the files itself. Micrograph finishes 100 images a second in native and 76 in Wasm.',
    chart: timeline,
    tests: [
      {
        title: 'The whole run',
        note: 'Highest memory reached, also with jemalloc.',
        columns: [['Time', 's'], ['Memory', 'MiB'], ['jemalloc', 'MiB']],
        rows: longRows.whole,
      },
      {
        title: 'Speed and slowest image',
        note: 'Average throughput (higher is better) and the worst single image.',
        columns: [['Speed', '/s'], ['Slowest', 'ms']],
        rows: longRows.slow,
      },
    ],
  },
  {
    name: 'Everyday thumbnails at 512 px',
    about: 'At quality setting 80, native is 2.3× as fast as default Sharp with 93% less peak memory growth, and Wasm is 1.9× as fast. At matched perceptual quality, both Micrograph builds produce 13% smaller JPEGs.',
    tests: [
      {
        title: 'Time and memory at quality 80',
        note: 'Mean across 50 photos. Output quality and size may vary by encoder.',
        rows: [[NATIVE, 31.7, 2.3], [WASM, 39.2, 28.8], ['sharp', 73.5, 31.8], [MOZJPEG, 96.1, 31.7], ['wasm-vips', 125.4, 126.7], ['jSquash', 540.7, 226.6]],
      },
      {
        title: 'File size at the same quality',
        note: 'Matched to sharp’s default JPEG at quality 80.',
        columns: [['JPEG', 'KB'], ['Quality score', 'pts']],
        rows: [[NATIVE, 34.2, 75.8], [WASM, 34.2, 75.8], ['sharp', 39.1, 75.7], [MOZJPEG, 35.5, 75.8], ['wasm-vips', 38.7, 75.7], ['jSquash', 34.8, 76.1]],
      },
    ],
  },
  {
    name: '24-megapixel progressive JPEG, one photo',
    about: 'On this 24 MP demo photo, native is 10.3× as fast as default Sharp with 97% less peak memory growth. Wasm is 6.4× as fast. Both use reduced-resolution JPEG decoding.',
    tests: [
      {
        title: 'To 512 px JPEG',
        note: 'Fit inside 512 × 512, quality setting 80.',
        rows: [[NATIVE, 14.9, 3.1], [WASM, 23.8, 22.6], ['sharp', 152.9, 98.4], [MOZJPEG, 158.6, 96.6], ['wasm-vips', 216, 182.8], ['jSquash', 828.8, 401.4]],
      },
      {
        title: 'Cropped to 512 × 512 JPEG',
        note: 'Center crop, quality setting 80.',
        rows: [[NATIVE, 24.5, 5], [WASM, 33.6, 29.5], ['sharp', 166.7, 101.3], [MOZJPEG, 181.6, 100.2], ['wasm-vips', 262.1, 182.5], ['jSquash', 741.1, 434.2]],
      },
    ],
  },
  {
    name: 'Fast WebP output, same single engine',
    about: 'At matched perceptual quality, native is 2.6× as fast as Sharp and Wasm is 2× as fast at 2048 px. Micrograph’s WebP files average 7% larger.',
    tests: [
      {
        title: '50 images at the same quality',
        note: 'Mean to 2048 px, matched to default Sharp at quality 80.',
        columns: [['Time', 'ms'], ['Quality score', 'pts']],
        rows: [[NATIVE, 197.9, 73.1], [WASM, 262.5, 73.1], ['sharp', 515.3, 72.8], ['wasm-vips', 746.3, 72.8]],
      },
      {
        title: 'The large image',
        note: '24 MP photo to 512 px, quality 80.',
        rows: [[NATIVE, 18.5, 3], [WASM, 28.6, 29.3], ['sharp', 161.4, 95.3], ['wasm-vips', 233.7, 177]],
      },
    ],
  },
  // From bench/jpeg.mjs, five bundled images.
  {
    name: 'Even faster on progressive JPEGs',
    about: 'Five photos resized to 512 px at quality 80. On progressive JPEGs, Micrograph skips unused passes and runs 8.9× as fast as Sharp natively (6.3× in Wasm).',
    tests: [
      {
        title: 'Baseline',
        note: 'Baseline JPEG input.',
        columns: JPEG_COST,
        rows: [[NATIVE, 20.5, 73.5], [WASM, 26.3, 73.5], ['sharp', 44, 70.9], ['wasm-vips', 84.4, 72.7], ['jSquash', 581.6, 75]],
      },
      {
        title: 'Progressive',
        note: 'Progressive JPEG input.',
        columns: JPEG_COST,
        rows: [[NATIVE, 18.3, 73.5], [WASM, 25.9, 73.5], ['sharp', 162.2, 70.9], ['wasm-vips', 250, 72.7], ['jSquash', 739.6, 75]],
      },
    ],
  },
];

// Bars are SVG because the page's security policy blocks style attributes.
const cell = (value, most, unit) => `<td><div class="measure"><span>${value.toLocaleString('en')} ${unit}</span><svg aria-hidden="true"><rect width="${(value / most * 100).toFixed(1)}%" height="100%" rx="2"/></svg></div></td>`;

function row([name, ...values], columns, most) {
  return `<tr${[NATIVE, WASM].includes(name) ? ' class="us"' : ''}><th scope="row">${name}</th>${columns.map(([, unit], k) => cell(values[k], most[unit], unit)).join('')}</tr>`;
}

function chart({ title, note, rows, columns = COST }) {
  const most = {}; // Columns with the same unit share one scale.
  columns.forEach(([, unit], k) => { most[unit] = Math.max(unit === 'pts' ? 100 : 0, most[unit] ?? 0, ...rows.map((values) => values[k + 1])); });
  return `<div class="chart${columns.length > 2 ? ' wide' : ''}"><table>
<caption><b>${title}</b>${note}</caption>
<thead><tr><th scope="col">Library</th>${columns.map(([name]) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
<tbody>${rows.map((values) => row(values, columns, most)).join('\n')}</tbody>
</table></div>`;
}

export const charts = groups.map(({ name, about, chart: drawing = '', tests }) => `<section>
<h2>${name}</h2>
<p>${about}</p>
${drawing}
<div class="pair">${tests.map(chart).join('\n')}</div>
</section>`).join('\n');

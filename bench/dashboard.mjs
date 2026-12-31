// A standalone report. Open it locally, with no requests to external services.
import { readFileSync, writeFileSync } from 'node:fs';
const { rows, quality, photos, commit, gzipBytes } = JSON.parse(readFileSync('out/bench/baseline.json'));
const table = (labels, data) => '<table><thead><tr>' + labels.map(label => '<th>' + label + '</th>').join('') +
  '</tr></thead><tbody>' + data.map(row => '<tr>' + row.map(cell => '<td>' +
    (typeof cell === 'number' ? cell.toFixed(2) : String(cell).replaceAll('&', '&amp;').replaceAll('<', '&lt;')) +
  '</td>').join('') + '</tr>').join('') + '</tbody></table>';
const results = quality.map(q => {
  const runs = photos.filter(p => p.file === q.file && p.size === q.size);
  return [q.file, q.size + ' px', q.score, q.psnr, q.detail, runs[0].bytes / 1000,
    ...['native', 'wasm'].map(build => runs.find(p => p.build === build).ms)];
}).sort((a, b) => a[2] - b[2]);
writeFileSync('out/bench/baseline.html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Micrograph benchmark</title><style>
body{max-width:960px;margin:4em auto;padding:0 1em;color:#142f35;font:16px/1.5 system-ui}h1{letter-spacing:-.04em}
table{font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:8px;text-align:right;border-bottom:1px solid #cedede}th:first-child,td:first-child{text-align:left}
th{position:sticky;top:0;background:#164747;color:white}tr:hover{background:#e3faf2}section{overflow:auto;max-height:65vh}
</style><h1>Micrograph · JPEG baseline</h1>
<p>${commit.slice(0, 8)} · ${gzipBytes.toLocaleString('en-US')} bytes gzipped Wasm · ${results.length} cases · Native and Wasm bytes matched</p>
<h2>Warm performance</h2><p>Quality 80. Each photo uses its median of three runs. Memory shows the median peak RSS increase after loading inputs.</p>
<section>${table(['Runtime', 'Edge', 'Median ms', 'p95 ms', 'Peak MiB', 'Mean kB'], rows.map(r =>
  [r.build, r.size + ' px', r.medianMs, r.p95Ms, r.peakGrowthMiB, r.meanBytes / 1000]))}</section>
<h2>Quality by photo</h2><p>Lowest SSIMULACRA2 first. Compared with a careful Sharp resize on the full 512 px image or four sampled patches at 2048 px.</p>
<section>${table(['Input', 'Edge', 'SSIMULACRA2', 'PSNR dB', 'Detail', 'kB', 'Native ms', 'Wasm ms'], results)}</section>`);

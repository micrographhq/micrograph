const $ = (id) => document.getElementById(id);
function say(detail, sizes = '') {
  $('sizes').textContent = sizes;
  $('detail').textContent = detail;
}
const kb = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB';
let shown, source; // the resized image's address, and what it came from: a file, or a sample's name
let own = false; // whether the image is the visitor's, not a sample
let sent; // the visitor's image that they have let go to Cloudflare
let working = false, stale = false; // stale: something changed during a resize, so it has to run again
const examples = document.querySelectorAll('#examples button');
// Samples resized in the browser are downloaded once, then kept until the page closes.
const samples = new Map();
function sample(name) {
  if (!samples.has(name)) samples.set(name, fetch('/examples/' + name).then((response) => {
    if (!response.ok) throw new Error();
    return response.blob();
  }).catch(() => {
    samples.delete(name);
    throw new Error('Could not load this example. Try again or choose an image.');
  }));
  return samples.get(name);
}
function busy(on) {
  working = on;
  for (const el of [$('image'), $('again'), ...examples]) el.disabled = on;
  $('scope').classList.toggle('busy', on);
}
// Shows the one button there is, for when a resize can't just start by itself.
function offer(text) {
  $('again').textContent = text;
  $('again').hidden = !text;
}
// Takes away a result that no longer matches the settings. Its picture stays until the next one.
function clearResult() {
  $('timings').hidden = true;
  say('');
}
// A small copy of a whole sample, to show at once while the real one is resized. Its button may show only a close-up.
const preview = (button) => button.dataset.preview;
function choose(next, button) {
  source = next;
  own = !!next && !button;
  $('status').classList.toggle('used', !!next);
  clearResult();
  offer('');
  if (shown) URL.revokeObjectURL(shown);
  shown = undefined;
  for (const example of examples) example.setAttribute('aria-pressed', example === button);
  if (button) $('out').src = preview(button);
  $('out').hidden = !button;
  $('prompt').hidden = !!button;
  $('scope').classList.toggle('waiting', !!button);
}
$('image').onchange = () => {
  const file = $('image').files[0];
  if (!file) return;
  choose(file);
  if ($('f').elements.mode.value === 'cloud') sent = file; // chosen with Cloudflare already on
  run();
};
// Also stops a resize that is still going, as its image is no longer the chosen one.
$('clear').onclick = () => {
  choose();
  $('image').value = ''; // so that the same file can be chosen again
  $('image').focus({ preventScroll: true });
};
for (const button of examples) {
  const { name } = button.dataset;
  button.onclick = (e) => {
    if (e.detail > 1) return; // the next sample has slid under a double click
    choose(name, button);
    run();
  };
  // Pointing at a sample is a good sign that it is about to be picked. Cloudflare has its own copies.
  button.onpointerenter = button.onfocus = () => {
    new Image().src = preview(button);
    if (local()) sample(name).catch(() => {});
  };
}
if ($('make')) $('make').onclick = async () => {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  $('key').value = key;
  try { await navigator.clipboard.writeText(key); say('New key copied. Save it as the MICROGRAPH_KEY secret in Cloudflare, then come back.'); }
  catch { $('key').type = 'text'; say('Copy the key above and save it as the MICROGRAPH_KEY secret in Cloudflare.'); }
};
let worker;
const cdn = () => $('f').elements.mode.value === 'cdn';
const stored = new Set([...document.querySelectorAll('#examples .far button')].map(button => button.dataset.name));
const local = () => $('f').elements.mode.value === 'local';
// Starts the engine, which then loads by itself. If that fails, the next call starts a new one.
function warm() {
  if (worker) return;
  const started = worker = window.micrographWorker ?? new Worker('/local.js', { type: 'module' });
  delete window.micrographWorker;
  started.onerror = null;
  started.addEventListener('error', () => {
    started.terminate();
    if (worker === started) worker = undefined;
  });
}
// The first image should not have to wait for the engine. Visitors who save data get it once they pick one.
function warmEarly() {
  if (!local() || !$('warm').checked || navigator.connection?.saveData) return;
  warm();
  if (scheduled === worker) return;
  const target = worker;
  scheduled = target;
  const run = () => {
    if (worker !== target) return;
    if (!local() || !$('warm').checked || navigator.connection?.saveData) {
      scheduled = undefined;
      return;
    }
    target.postMessage({ warm: $('f').elements.format.value });
  };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 1000 });
  else setTimeout(run, 0);
}
// Whether to also run a sample photo through the engine, which makes the first real one faster. Remembered between visits.
let scheduled;
try { $('warm').checked = localStorage.getItem('warm') !== 'off'; } catch {} // storage can be blocked
$('warm').onchange = () => {
  try { localStorage.setItem('warm', $('warm').checked ? 'on' : 'off'); } catch {}
  warmEarly();
};
warmEarly();
function inBrowser(file, options) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    warm();
    worker.onerror = () => reject(new Error('Local processing failed. Your file was not uploaded.'));
    worker.onmessage = ({ data }) => {
      if (data.error) return reject(new Error(data.error));
      const total = performance.now() - start;
      const { blob, setup, read, bloodMs } = data;
      const wait = Math.max(0, (data.started ?? 0) - performance.timeOrigin - start);
      resolve({ blob, size: file.size, timing: {
        'Worker wait': wait, 'Engine setup': setup, 'Read file': read, 'Blood processing': bloodMs,
        'Copies and overhead': Math.max(0, total - wait - setup - read - bloodMs),
      }, total });
    };
    worker.postMessage({ file, options });
  });
}

function onCloud(file, options, cached) {
  return new Promise((resolve, reject) => {
    const named = typeof file === 'string'; // a sample, which the Worker has already
    const params = new URLSearchParams(options);
    if (cached) params.set('demo', '1');
    else if (named) params.set('example', file.replace(/\.jpg$/, ''));
    const request = new XMLHttpRequest();
    if (cached) request.open('GET', '/img/' + encodeURIComponent(file) + '?' + params);
    else request.open('POST', '/?' + params);
    request.responseType = 'blob';
    if (!cached && $('key')) request.setRequestHeader('Authorization', 'Bearer ' + $('key').value.trim());
    let uploaded, headers;
    request.upload.onload = () => { uploaded = performance.now(); };
    request.onreadystatechange = () => {
      if (request.readyState === XMLHttpRequest.HEADERS_RECEIVED) headers = performance.now();
    };
    request.onerror = () => reject(new Error('Network error. Try again.'));
    request.onload = () => {
      const end = performance.now();
      const blob = request.response;
      if (request.status === 401) return reject(new Error('That key was refused. Check that MICROGRAPH_KEY is saved in Cloudflare and matches.'));
      if (request.status !== 200) {
        blob.slice(0, 200).text().then(text => reject(new Error('HTTP ' + request.status + ' · ' + text)), reject);
        return;
      }
      const timing = {};
      let sending = 0; // depends on the visitor's connection, so it has its own line and stays out of the total
      if (headers != null) {
        sending = uploaded != null && uploaded <= headers ? uploaded - start : 0;
        if (sending) timing.Upload = sending;
        // The Worker can time its own loading, but not the resize, so that stays with the trip there and back.
        const server = request.getResponseHeader('server-timing') || '';
        const image = Number(server.match(/image;dur=(\d+)/)?.[1]) || 0;
        const limiter = Number(server.match(/limiter;dur=(\d+)/)?.[1]) || 0;
        const lookup = Number(server.match(/lookup;dur=(\d+)/)?.[1]) || 0;
        if (lookup) timing['Result lookup'] = lookup;
        if (limiter) timing['Rate limit'] = limiter;
        const hit = request.getResponseHeader('x-result-cache') === 'HIT';
        if (named && !hit && server) {
          const find = server.match(/originalLookup;dur=(\d+)/);
          const body = server.match(/originalBody;dur=(\d+)/);
          if (find && body) {
            timing['Original lookup'] = Number(find[1]);
            timing['Read original'] = Number(body[1]);
            const extra = image - Number(find[1]) - Number(body[1]);
            if (extra > 0) timing['Other load time'] = extra;
          } else timing['Load image'] = image;
        }
        timing[hit ? 'Request and network' : sending || named ? 'Resize and network' : 'Upload and resize'] = Math.max(0, headers - start - sending - image - limiter - lookup);
        timing.Download = end - headers;
      }
      const metrics = {};
      for (const [label, header] of [['Edge', 'x-edge'], ['Original cache', 'x-original-cache'], ['Result cache', 'x-result-cache'], ['Original source', 'x-original-tier'], ['Decode cache', 'x-decode-cache'], ['Result source', 'x-result-tier'], ['Engine', 'x-engine']]) {
        const value = request.getResponseHeader(header);
        if (value) metrics[label] = value;
      }
      const memory = request.getResponseHeader('x-wasm-mb');
      if (memory) metrics['Wasm memory'] = Number(memory).toFixed(1) + ' MiB';
      resolve({ blob, metrics, size: named ? Number(request.getResponseHeader('x-input-bytes')) : file.size, timing, total: end - start - sending });
    };
    const start = performance.now();
    request.send(named ? null : file);
  });
}

const ms = (n) => n < 0.1 ? '<0.1 ms' : n.toFixed(1) + ' ms';
function steps(list) {
  $('steps').replaceChildren(...Object.entries(list).flatMap(([name, text]) => {
    const label = document.createElement('dt'), value = document.createElement('dd');
    label.textContent = name;
    value.textContent = text;
    return [label, value];
  }));
}

async function run() {
  if (!source) return;
  if (working) { stale = true; return; }
  stale = false;
  if (cdn() && !stored.has(source)) {
    clearResult();
    offer('');
    $('scope').classList.remove('waiting');
    say('Choose a CDN sample. Your image stays on this device.');
    return;
  }
  offer('');
  $('status').style.minHeight = $('status').offsetHeight + 'px'; // so that the page holds still
  clearResult();
  if (!$('f').checkValidity()) {
    $('options').open = true;
    $('f').reportValidity();
    $('scope').classList.remove('waiting');
    $('status').style.minHeight = '';
    return;
  }
  const from = source;
  const options = { size: $('edge').valueAsNumber, quality: $('quality').valueAsNumber, format: $('f').elements.format.value };
  const here = local(), cached = !here && stored.has(from);
  if (here) warm(); // while a sample downloads
  busy(true);
  say('Resizing');
  dispatchEvent(new Event('resizing'));
  let done = false;
  try {
    const file = here && typeof from === 'string' ? await sample(from) : from;
    if (source !== from) return;
    const { blob, size, timing, total, metrics } = await (here ? inBrowser(file, options) : onCloud(file, options, cached));
    if (source !== from) return;
    const url = URL.createObjectURL(blob), before = shown;
    const out = $('out');
    out.src = url;
    try {
      await out.decode();
      if (source !== from) return;
      shown = url;
    } finally {
      URL.revokeObjectURL(shown === url ? before : url);
    }
    out.hidden = false;
    $('prompt').hidden = true;
    $('scope').classList.remove('waiting');
    done = true;
    const change = size ? Math.max(-99, Math.round(100 * (blob.size / size - 1))) : 0;
    say('', size ? kb(size) + ' → ' + kb(blob.size) : kb(blob.size));
    $('took').textContent = (!size ? 'Delivered' : change ? Math.abs(change) + '% ' + (change < 0 ? 'smaller' : 'larger') : 'Same size') + ' in ' + ms(total);
    const durations = Object.entries(timing).filter(([, n]) => Number.isFinite(n));
    steps({ ...Object.fromEntries(durations.map(([name, n]) => [name, ms(n)])), ...metrics });
    $('timings').hidden = false;
    if (cached) offer('Request again');
  } catch (e) {
    if (source !== from) return;
    if (shown) URL.revokeObjectURL(shown);
    shown = undefined;
    $('scope').classList.remove('waiting');
    $('out').hidden = true;
    $('prompt').hidden = false;
    say(e.message);
    offer('Try again');
  } finally {
    busy(false);
    $('status').style.minHeight = '';
    dispatchEvent(new CustomEvent('resized', { detail: done }));
    if (stale) refresh();
  }
}

// Resizes again after a setting changed. A visitor's own image goes to Cloudflare only once they say so.
function refresh() {
  if (!source) return;
  if (working) { stale = true; return; }
  if (cdn() || local() || !own || sent === source) return run();
  stale = false;
  clearResult();
  offer('Send to Cloudflare');
}

function describe() {
  $('chosen').textContent = ($('edge').value || '?') + ' px ' + $('f').elements.format.selectedOptions[0].text + ', ' + (local() ? 'in browser' : cdn() ? 'via CDN' : 'on Cloudflare');
  $('where').textContent = cdn() ? 'Cached delivery · public samples only' : local() ? 'Your image stays on this device' : 'Cached samples · uploads up to 25 MB';
  if ($('key')) $('auth').hidden = $('key').disabled = local() || cdn();
}
describe();
$('mode').onchange = () => { describe(); warmEarly(); refresh(); };
$('settings').oninput = describe;
let typing;
$('f').elements.format.onchange = () => { $('quality').disabled = $('f').elements.format.value === 'png'; };
$('settings').addEventListener('change', () => { clearTimeout(typing); typing = setTimeout(refresh, 250); });
if ($('key')) $('key').onchange = refresh;
$('f').onsubmit = (e) => e.preventDefault();
$('again').onclick = () => {
  if (!local() && !cdn()) sent = source;
  refresh();
};
// An image can be dropped anywhere on the page.
addEventListener('dragover', (e) => { e.preventDefault(); $('dish').classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('dish').classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('dish').classList.remove('over');
  if (!e.dataTransfer.files.length || $('image').disabled) return;
  $('image').files = e.dataTransfer.files;
  $('image').onchange();
});

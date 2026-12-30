// npm run stages [-- input ...]. Where the time goes in the engine, by stage, on the 12 MP example.
// The names come from a build with symbols, in which small functions count towards the one that calls them.
import { readFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { load } from '../micrograph.mjs';
import { inputs } from './inputs.mjs';

// The first match wins. Reading a baseline JPEG is inlined into `make_output`, and a lossy WebP's into `vp8_feed`.
const stages = [
  ['write', /vp8_(encode|assemble|block_cost|record|refresh_costs|mode4|predict_square)|encode_(planes|block)|picture_codes|count_block|fitted_code|huff_enc|webp_photo|png_output|deflate/],
  ['resample', /push_rows|blend_rows|squeeze_row|weights|std\.f64/],
  ['shrink', /emit_block|render_coefficients|feed_(row|flush|pixels|decoded|mix)|shrinker/],
  ['read', /image_image|thumb_thumb|crc32|calloc/],
];

const engine = await load(readFileSync('out/stages.wasm'));
const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.setSamplingInterval', { interval: 200 });

/** Milliseconds for each stage, averaged over `rounds`. */
async function profile(work, rounds = 6) {
  for (let i = 0; i < 3; i++) work();
  await session.post('Profiler.start');
  for (let i = 0; i < rounds; i++) work();
  const { profile: { nodes, samples, timeDeltas } } = await session.post('Profiler.stop');
  const names = new Map(nodes.map(({ id, callFrame }) => [id, callFrame.functionName]));
  const times = { read: 0, shrink: 0, resample: 0, write: 0, other: 0 };
  for (const [i, id] of samples.entries()) {
    const name = names.get(id);
    if (name === '(program)' || name === '(idle)' || name === 'post') continue;
    const [stage] = stages.find(([, match]) => match.test(name)) ?? ['other'];
    times[stage] += timeDeltas[i] / 1000 / rounds;
  }
  return times;
}

for (const [name, bytes] of await inputs(process.argv.length > 2 ? process.argv.slice(2) : undefined)) {
  console.log('\n' + name);
  const rows = {};
  for (const format of ['jpeg', 'webp']) for (const size of [320, 640, 1280]) {
    const times = await profile(() => engine.thumbnail(bytes, { size, format }));
    const total = Object.values(times).reduce((a, b) => a + b);
    rows[`${format} ${size}`] = Object.fromEntries(Object.entries({ ...times, total }).map(([k, ms]) => [k, +ms.toFixed(1)]));
  }
  console.table(rows);
}
session.disconnect();

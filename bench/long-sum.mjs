// Turns the results of bench/long-run.mjs into the time series on /compare: node bench/long-sum.mjs [results folder]
// Needs each library's results twice, the second time with jemalloc: sharp.json and sharp-jemalloc.json, for example.
// Memory is the highest in each group of images. Speed is a group's images over the time they took.
import { readFileSync, writeFileSync } from 'node:fs';

const folder = process.argv[2] ?? 'out/bench/long/results';
const GROUP = 50, SPEED_GROUPS = 5;
const round = (value, digits = 0) => Number(value.toFixed(digits));

const runs = ['native', 'micrograph', 'sharp', 'sharp-mozjpeg'].map(name => {
  const { at, ms, peak, loaded, failed, seconds } = JSON.parse(readFileSync(`${folder}/${name}.json`));
  if (failed.length) throw new Error(`${name} failed on ${failed.length} images`);
  const jemalloc = JSON.parse(readFileSync(`${folder}/${name}-jemalloc.json`));
  const memory = [[0, round(loaded)]], speed = [];
  for (let i = 0, since = 0; i < ms.length; i += GROUP) {
    const elapsed = at[Math.min(i + GROUP, at.length) - 1];
    memory.push([round(elapsed, 1), round(Math.max(...peak.slice(i, i + GROUP)))]);
    if ((i / GROUP + 1) % SPEED_GROUPS) continue;
    speed.push([round(elapsed, 1), round(GROUP * SPEED_GROUPS / (elapsed - since), 1)]);
    since = elapsed;
  }
  const sorted = ms.toSorted((a, b) => a - b);
  return {
    name, images: ms.length, seconds: round(seconds, 1), peak: round(Math.max(loaded, ...peak)),
    jemalloc: round(Math.max(jemalloc.loaded, ...jemalloc.peak)),
    p99: round(sorted[Math.floor(ms.length * 0.99)], 1), slowest: round(sorted.at(-1), 1), memory, speed,
  };
});
const lines = runs.map(({ memory, speed, ...rest }) => `  { ${JSON.stringify(rest).slice(1, -1)},\n    "memory": ${JSON.stringify(memory)},\n    "speed": ${JSON.stringify(speed)} },`);
writeFileSync('worker/src/long-run.js', `// Written by bench/long-sum.mjs. Points are [seconds since the start, MiB] and [seconds since the start, images a second].\nexport const runs = [\n${lines.join('\n')}\n];\n`);
for (const { memory, speed, ...rest } of runs) console.log(JSON.stringify(rest));

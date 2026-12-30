// The engine at a Git ref, given on the command line or origin/main, and the one here.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { load } from '../micrograph.mjs';

export const BASE = 'out/bench/base/';

/** Copies the engine at `ref` to out/bench/base/. */
export function checkOut(ref) {
  mkdirSync(BASE, { recursive: true });
  for (const file of ['micrograph.mjs', 'micrograph.wasm']) {
    writeFileSync(BASE + file, execFileSync('git', ['show', `${ref}:${file}`], { maxBuffer: 1 << 26 }));
  }
}

/** `{ load, wasm, module }` for the engine that `checkOut` copied, then for the one here. */
export async function sides() {
  const base = await import(pathToFileURL(BASE + 'micrograph.mjs'));
  return Promise.all([[base.load, BASE + 'micrograph.wasm'], [load, 'micrograph.wasm']].map(async ([load, path]) => {
    const wasm = readFileSync(path);
    return { load, wasm, module: await WebAssembly.compile(wasm) };
  }));
}

export const change = (from, to) => (to / from * 100 - 100).toFixed(1) + '%';

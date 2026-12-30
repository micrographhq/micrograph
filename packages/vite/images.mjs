import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, release } from '@micrograph/core';
import * as node from '@micrograph/core/node';

const MAX_EDGE = 4096; // the longest side the engine writes
const VERSION = 2; // of what is stored. Raise it when the same options should give different files.
export const EXTENSIONS = { webp: 'webp', jpeg: 'jpg', png: 'png' };

/** Resizes images, and keeps the results in `directory` for the next build. */
export function createImages(directory) {
  const pending = new Map(); // so a client and a server build in one process share the work
  let engine;

  return async function prepare(file, options) {
    // Read under the limit too, so a site's images are not all in memory at once.
    return limit(async () => {
      const input = await readFile(file);
      const inputBytes = input.length;
      try {
        engine ??= loadEngine();
        const { hash, inspect } = await engine;
        const key = createHash('sha256').update(JSON.stringify([VERSION, hash, options])).update(input).digest('hex').slice(0, 32);
        if (!pending.has(key)) {
          const job = prepareOnce(join(directory, key), input, options, inspect, key).finally(() => pending.delete(key));
          pending.set(key, job);
        }
        return { key, inputBytes, ...await pending.get(key) };
      } finally {
        release(input);
      }
    });
  };
}

/** `hash` covers everything that decides what the engine writes: its code and the Wasm. */
async function loadEngine() {
  const [code, wasm] = await Promise.all(['@micrograph/core/internal', '@micrograph/core/micrograph.wasm']
    .map(name => readFile(fileURLToPath(import.meta.resolve(name)))));
  const { inspect } = await load(wasm);
  return { inspect, hash: digest(digest(code) + digest(wasm)) };
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Include the cache key in the checksum so a misplaced manifest cannot serve another image.
async function manifest(directory, key) {
  try {
    const record = JSON.parse(await readFile(join(directory, 'image.json'), 'utf8'));
    if (record?.key !== key || record.checksum !== digest(JSON.stringify([key, record.image]))) return;
    const sources = record.image?.sources;
    if (!sources || !Object.keys(sources).length || !Object.values(sources).every(list =>
      Array.isArray(list) && list.length && list.every(file => /^\d+\.(jpg|png|webp)$/.test(file?.name)))) return;
    return record.image;
  } catch (error) {
    if (!(error instanceof SyntaxError) && error.code !== 'ENOENT') throw error;
  }
}

async function prepareOnce(directory, input, options, inspect, key) {
  const saved = await manifest(directory, key);
  if (saved) {
    const files = new Map();
    try {
      for (const { name, hash } of Object.values(saved.sources).flat()) {
        const bytes = await readFile(join(directory, name));
        if (digest(bytes) !== hash) break;
        files.set(name, bytes);
      }
      if (files.size === Object.values(saved.sources).flat().length) return { ...saved, files, hit: true };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  const { image, files } = await resize(input, options, inspect);
  await mkdir(directory, { recursive: true });
  // A concurrent writer for this key produces the same bytes. Replace individual
  // files atomically and publish the manifest last, including on repair.
  async function publish(name, data) {
    const target = join(directory, name);
    const temp = target + '.' + randomUUID();
    try {
      await writeFile(temp, data);
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }
  await Promise.all(files.map(({ name, bytes }) => publish(name, bytes)));
  const checksum = digest(JSON.stringify([key, image]));
  await publish('image.json', JSON.stringify({ key, image, checksum }));
  return { ...image, files: new Map(files.map(({ name, bytes }) => [name, bytes])), hit: false };
}

/** Run between builds. Only remove known files in verified entries, never the cache root. */
export async function cleanCache(directory, { olderThanDays = 30, dryRun = false } = {}) {
  if (!Number.isFinite(olderThanDays) || olderThanDays < 0) throw new RangeError('Expected non-negative days');
  const cutoff = Date.now() - olderThanDays * 86400000;
  let count = 0;
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-f0-9]{32}$/.test(entry.name)) continue;
    const folder = join(directory, entry.name);
    const image = await manifest(folder, entry.name);
    if (!image || (await stat(join(folder, 'image.json'))).mtimeMs > cutoff) continue;
    const names = Object.values(image.sources).flat().map(file => file.name);
    const contents = await readdir(folder);
    if (contents.some(name => name !== 'image.json' && !names.includes(name))) continue;
    if (!dryRun) {
      for (const name of contents) await rm(join(folder, name));
      await rmdir(folder);
    }
    count++;
  }
  return count;
}

async function resize(input, { widths, quality, formats, placeholder, aspect, position }, inspect) {
  const source = inspect(input);
  const turned = source.orientation > 4;
  const [width, height] = turned ? [source.height, source.width] : [source.width, source.height];
  // Images are not enlarged, so the widest copy may be the image's own width. A tall crop stops at the engine's highest.
  const widest = Math.max(1, Math.floor(aspect ? Math.min(width, height * aspect, MAX_EDGE * aspect) : width));
  const wanted = [...new Set(widths.map(w => Math.min(w, widest)))].sort((a, b) => a - b);
  const requests = formats.flatMap(format => wanted.map(width => ({
    width, format, quality,
    ...aspect && { height: Math.min(MAX_EDGE, Math.max(1, Math.round(width / aspect))), position },
  })));
  // A source preview represents an uncropped image. Crops need the actual framing.
  const placeholderNeeded = placeholder !== 'none' && !source.hasAlpha;
  const fromSource = placeholderNeeded && !aspect && placeholder === 'source-blurhash';
  const outputs = await node.variants(input, fromSource ? [...requests, { format: 'blurhash' }] : requests);
  const sourceHash = fromSource ? outputs.pop() : undefined;

  const files = [], sources = {};
  let largest;
  for (const [i, bytes] of outputs.entries()) {
    const { format } = requests[i];
    const copy = inspect(bytes); // a very tall image can come out narrower than asked
    const list = sources[format] ??= [];
    if (list.some(({ width }) => width === copy.width)) continue;
    const name = `${copy.width}.${EXTENSIONS[format]}`;
    files.push({ name, bytes });
    list.push({ name, width: copy.width, hash: digest(bytes) });
    if (!largest || copy.width > largest.width) largest = copy;
  }
  // A placeholder would show through an image with transparent parts.
  const hash = placeholderNeeded ? sourceHash ?? await node.blurhash(outputs[0]) : undefined;
  return { files, image: { width: largest.width, height: largest.height, sources, blurhash: hash } };
}

const waiting = [];
let free = availableParallelism();
async function limit(job) {
  if (free) free--;
  else await new Promise(resolve => waiting.push(resolve));
  try {
    return await job();
  } finally {
    if (waiting.length) waiting.shift()();
    else free++;
  }
}

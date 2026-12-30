import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { isInside } from './storage.mjs';

// Names of our own, since these are the only files that are ever deleted.
const DONE = '.micrograph', UNFINISHED = '.micrograph-unfinished';
const NAME = /^[\da-f]{64}(\.[\da-f-]{36})?\.micrograph(-unfinished)?$/;
const MOST_HEAD = 4096;

/**
 * Results in a folder outside `root`, one file each: a line of JSON, then the image. The results used longest ago are
 * deleted to stay under `maxBytes`.
 */
export async function openCache(path, maxBytes, root) {
  // Before anything is made or deleted.
  if (root && isInside(root, await placeOf(path))) throw new Error('cache must be outside root');
  await mkdir(path, { recursive: true, mode: 0o700 });
  const folder = await realpath(path);
  const entries = new Map(); // { size, tag } by key, the least recently used first. The tag is known once it was read
  const fileOf = key => join(folder, key + DONE);
  let total = 0;

  const found = [];
  for (const name of await readdir(folder)) {
    if (!NAME.test(name)) continue;
    const file = join(folder, name);
    if (name.endsWith(UNFINISHED)) await rm(file, { force: true }); // from a server that was stopped
    else found.push({ key: name.slice(0, 64), ...await stat(file) });
  }
  for (const { key, size } of found.sort((a, b) => a.mtimeMs - b.mtimeMs)) note(key, { size });
  await trim();

  return {
    /** The tag of the original that a kept result was made from, or nothing if there is no result. */
    async tagOf(key) {
      const known = entries.get(key)?.tag;
      if (known) return known;
      const entry = await read(key);
      await entry?.file.close();
      return entry?.tag;
    },
    /** A kept result as { tag, format, size, start, file }. The caller closes the file, where the image begins at `start`. */
    read,
    async put(key, { tag, format, image }) {
      const head = Buffer.from(JSON.stringify({ tag, format, size: image.length }) + '\n');
      const size = head.length + image.length;
      if (size > maxBytes || head.length > MOST_HEAD) return;
      // Renamed once whole, so that nobody reads half a file.
      const unfinished = join(folder, `${key}.${randomUUID()}${UNFINISHED}`);
      try {
        const file = await open(unfinished, 'wx', 0o600);
        try {
          await file.writeFile(head);
          await file.writeFile(image);
        } finally {
          await file.close();
        }
        await rename(unfinished, fileOf(key));
      } catch (error) {
        await rm(unfinished, { force: true });
        throw error;
      }
      note(key, { size, tag });
      await trim();
    },
  };

  async function read(key) {
    if (!entries.has(key)) return;
    let file;
    try {
      file = await open(fileOf(key));
      const { size: whole } = await file.stat();
      const { buffer, bytesRead } = await file.read(Buffer.alloc(MOST_HEAD), 0, MOST_HEAD, 0);
      const start = buffer.subarray(0, bytesRead).indexOf('\n') + 1;
      const { tag, format, size } = parse(buffer.toString('utf8', 0, start));
      if (tag && start + size === whole) {
        if (entries.has(key)) note(key, { size: whole, tag });
        return { tag, format, size, start, file };
      }
    } catch (error) {
      await file?.close();
      if (error.code !== 'ENOENT') throw error;
      file = undefined;
    }
    await file?.close();
    await forget(key); // damaged, or deleted by someone else
  }

  function note(key, entry) {
    total += entry.size - (entries.get(key)?.size ?? 0);
    entries.delete(key);
    entries.set(key, entry);
  }

  async function forget(key) {
    total -= entries.get(key)?.size ?? 0;
    entries.delete(key);
    await rm(fileOf(key), { force: true });
  }

  async function trim() {
    while (total > maxBytes) await forget(entries.keys().next().value);
  }
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** The real path that a folder has, or would have once it is made. */
async function placeOf(path) {
  path = resolve(path);
  try {
    return await realpath(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return join(await placeOf(dirname(path)), basename(path));
  }
}

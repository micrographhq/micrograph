import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { addAbortSignal } from 'node:stream';
import { openS3 } from '@micrograph/core/internal/s3';

const DEADLINE = 15_000; // for an answer from the bucket, and again for the image itself
const MISSING = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'EINVAL']);

/** Whether `path` is `folder` or in it. Both must be real paths. */
export function isInside(folder, path) {
  const between = relative(folder, path);
  return between !== '..' && !between.startsWith('..' + sep) && !isAbsolute(between);
}

// Both kinds of storage have `find(name, tag)`. It gives null when there is no such image, `{ unchanged: true }` when it
// still has that tag, or its tag and size. `read` then gives what the engine takes, and `close` is for when nobody will read it.

/** Images in a folder. Links are followed only to places inside it. */
export async function folder(root) {
  root = await realpath(root);
  if (!(await stat(root)).isDirectory()) throw new Error(`${root} is not a folder`);
  return {
    id: ['folder', root],
    root,
    async find(name, known) {
      let path, info;
      try {
        path = await realpath(join(root, name));
        if (!isInside(root, path)) return null;
        info = await stat(path, { bigint: true });
      } catch (error) {
        if (MISSING.has(error.code)) return null;
        throw error;
      }
      if (!info.isFile()) return null;
      // Taken before the thread reads the file, so a result can be newer than its tag but never older.
      const tag = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('-');
      if (tag === known) return { unchanged: true };
      return { tag, size: Number(info.size), read: async () => ({ path }), close() {} };
    },
    close() {},
  };
}

/** Images in an S3 bucket, or in another store that speaks S3, such as R2. */
export async function bucket(options) {
  const { bucket: Bucket, endpoint } = options;
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3'); // only for those who use it
  const { client, prefix, get } = openS3(S3Client, GetObjectCommand, options, {
    requestHandler: { connectionTimeout: 5000, httpAgent: { maxSockets: 256 }, httpsAgent: { maxSockets: 256 } },
  });
  const region = await client.config.region(); // throws now, not on the first request, when there is none
  return {
    id: ['s3', endpoint, region, Bucket, prefix],
    async find(name, known) {
      const object = await get(name, known);
      if (!object || object.unchanged) return object;
      const { Body: body, ETag: tag, ContentLength: size } = object;
      body.on('error', () => {}); // `read` reports it, and after `close` nobody needs to know
      const close = () => body.destroy();
      if (known && tag === known) { // a store that ignores IfNoneMatch
        close();
        return { unchanged: true };
      }
      return { tag, size, close, read: async () => ({ bytes: await collect(body, size) }) };
    },
    close() { client.destroy(); },
  };
}

/** A stream's bytes in one buffer of their own, which the engine can take without a copy. */
async function collect(body, size) {
  addAbortSignal(AbortSignal.timeout(DEADLINE), body);
  const bytes = new Uint8Array(size);
  let at = 0;
  for await (const chunk of body) {
    if (at + chunk.length > size) break;
    bytes.set(chunk, at);
    at += chunk.length;
  }
  if (at !== size) throw new Error(`expected ${size} bytes from the bucket`);
  return bytes;
}

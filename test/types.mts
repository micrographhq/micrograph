import { load, type ThumbnailOptions } from '@micrograph/core';
import { createPool, inspect, variants, type ImageInfo } from '@micrograph/core/node';

declare const bytes: Uint8Array;
const engine = await load(new Uint8Array(), { maxRasterPixels: 1e6 });

const [small, hash]: [Uint8Array, string] = engine.variants(bytes, [{ size: 400 }, { format: 'blurhash' }]);
engine.inspect(small);
hash.length;
const sizes: ThumbnailOptions[] = [400, 800].map(size => ({ size }));
const files: Uint8Array[] = engine.variants(bytes, sizes);
const [, detailed] = await variants({ path: 'a.jpg' }, [{ width: 400, format: 'webp' }, { format: 'blurhash', componentsX: 3 }]);
detailed.toUpperCase();
const mixed: (Uint8Array | string)[] = engine.variants(bytes, [...sizes, { format: 'blurhash' }]);
const used: number = engine.memoryBytes;

const pool = createPool({ threads: 2, maxQueuedImages: 32, maxQueuedBytes: 1e8, maxRetainedBytes: 1e8, maxEstimatedBytes: 1e8, maxRasterPixels: 1e6 });
const info: ImageInfo = await pool.inspect({ path: 'a.jpg' });
await inspect(bytes);

// @ts-expect-error a BlurHash has no size
engine.variants(bytes, [{ format: 'blurhash', size: 400 }]);
// @ts-expect-error one image is not a BlurHash
engine.thumbnail(bytes, { format: 'blurhash' });
// @ts-expect-error a string has no bytes
const wrong: Uint8Array = hash;

async function disposePool() {
  await using owned = createPool();
  await owned.inspect(bytes);
}
void disposePool;

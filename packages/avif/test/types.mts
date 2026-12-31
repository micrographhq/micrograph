import { load } from '@micrograph/core';
import { loadAvif } from '@micrograph/avif';

declare const bytes: Uint8Array<ArrayBuffer>;
declare const canvas: ImageData;
const avif = await loadAvif({ wasm: bytes, engine: await load(bytes) });
const file: Uint8Array = await avif.thumbnail(bytes, { width: 400, height: 300, position: 'smart', quality: 60 });
avif.encode(canvas, { quality: 60, profile: file }).length.toFixed(avif.memoryBytes);
// @ts-expect-error the format is always AVIF
avif.thumbnail(bytes, { format: 'webp' });
// @ts-expect-error the Wasm file is needed
loadAvif({});

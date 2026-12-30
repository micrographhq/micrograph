import { isRaw, rawToJpeg } from '@micrograph/core/raw';
import type { Engine } from '@micrograph/core';

declare const engine: Engine;
declare const file: File;

const bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
const input: Uint8Array = isRaw(bytes) ? rawToJpeg(bytes) : bytes;
engine.thumbnail(input, { size: 800 });

// @ts-expect-error bytes, not a file
rawToJpeg(file);

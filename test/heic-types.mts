import { canDecode, heicToJpeg, heicToPng, isHeic } from '@micrograph/core/heic';
import type { Engine } from '@micrograph/core';

declare const engine: Engine;
declare const file: File;

const bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
const input: Uint8Array = isHeic(bytes) && await canDecode(bytes) ? await heicToPng(bytes) : bytes;
engine.thumbnail(input, { size: 800 });

// @ts-expect-error bytes, not a file
heicToPng(file);

const made: Uint8Array = await heicToJpeg(bytes, engine);
engine.inspect(made);
heicToJpeg(bytes, engine, { size: 100, quality: 90 });
// @ts-expect-error a size is a number
heicToJpeg(bytes, engine, { size: 'big' });
// @ts-expect-error a JPEG only
heicToJpeg(bytes, engine, { format: 'webp' });
// @ts-expect-error the engine is needed
heicToJpeg(bytes);

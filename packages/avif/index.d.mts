import type { ThumbnailOptions } from '@micrograph/core';

export interface AvifOptions {
  /** 1 to 100, 80 by default. The same number looks about the same as in the engine's WebP. */
  quality?: number;
}
/** Pixels as rows of 3 (RGB) or 4 (RGBA) bytes. An `ImageData` fits. */
export interface Pixels {
  data: Uint8Array | Uint8ClampedArray;
  /** 1 to 16384. */
  width: number;
  /** 1 to 16384. */
  height: number;
}
export interface Avif {
  /** Reads, crops and resizes an image like the engine's `thumbnail`, and gives an AVIF file. */
  thumbnail(input: Uint8Array, options?: Omit<ThumbnailOptions, 'format'>): Promise<Uint8Array>;
  /** Encodes pixels you already have. It blocks the thread. `profile` is an ICC profile, for colours other than sRGB. */
  encode(image: Pixels, options?: AvifOptions & { profile?: Uint8Array }): Uint8Array;
  /** What the encoder's memory takes now, in bytes, besides the engine's. */
  readonly memoryBytes: number;
}
export interface LoadAvifOptions {
  /** This package's `avif.wasm`. */
  wasm: BufferSource | WebAssembly.Module;
  /** An engine from `load` in `@micrograph/core`, which `thumbnail` needs. */
  engine?: { thumbnail(input: Uint8Array, options?: ThumbnailOptions): Uint8Array };
}
/** Loads the encoder. Keep the result and use it again. */
export function loadAvif(options: LoadAvifOptions): Promise<Avif>;

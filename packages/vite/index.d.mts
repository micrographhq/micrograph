import type { OutputFormat } from '@micrograph/core/responsive';
import type { Plugin } from 'vite';

export interface MicrographOptions {
  /** Widths in pixels to make. Images are never enlarged. Default 400, 800, 1200 and 1600. */
  widths?: number[];
  /** 1 to 100. Default 80. PNG ignores it. */
  quality?: number;
  /** Best first. The last is for browsers that read none of the others. Default WebP, then JPEG. */
  formats?: OutputFormat[];
  /** 'blurhash' (default), 'source-blurhash' or 'none'. Images with transparency never get one. */
  placeholder?: 'blurhash' | 'source-blurhash' | 'none';
  /** Where to keep finished images between builds. Default 'micrograph' in Vite's own cache folder. */
  cacheDir?: string;
  /** Log a summary of generated and cached files during builds. Default true. */
  report?: boolean;
}
/** Turns `import hero from './hero.jpg?micrograph'` into responsive copies of the image. */
export default function micrograph(options?: MicrographOptions): Plugin;

/** Count or remove completed cache entries older than the given number of days. */
export function cleanCache(directory: string, options?: {
  olderThanDays?: number;
  dryRun?: boolean;
}): Promise<number>;

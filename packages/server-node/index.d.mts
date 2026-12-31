import type { IncomingMessage, ServerResponse } from 'node:http';

import type { S3Options } from '@micrograph/core/internal/s3';
export type { S3Options } from '@micrograph/core/internal/s3';

export type ImageServerOptions = {
  /** Require an expiring signature. Responses to browsers are private and uncacheable. */
  private?: boolean;
  /** Upper bound on the signed lifetime in seconds or e.g. '48h'. Requires expiry. */
  maxUrlLifetime?: number | string;
  /** Where image addresses start. Default '/img'. */
  path?: string;
  /**
   * The only sizes to make, in device pixels from 16 to 2000. Others are rounded up to the next one, or down to the largest.
   * The height of a crop follows its width. Default any size.
   */
  widths?: readonly number[];
  /** Seconds that browsers keep a result. Default one day. Addresses with a version, such as &v=2, are kept for a year. 0 turns both off. */
  maxAge?: number;
  /** A folder to keep results in, for this server only and outside `root`. Default none. */
  cache?: string;
  /** How much to keep in `cache`. The results used longest ago make room for new ones. Default 1 GiB. */
  maxCacheBytes?: number;
  /** How many images to resize at once. Default one for each core. */
  threads?: number;
  /**
   * What resizes the images. 'auto', the default, picks 'native' if it can run on this system and 'wasm' if not, once at
   * the start. 'native' throws if it can't. Both give the same images, and native is faster.
   */
  engine?: 'auto' | 'native' | 'wasm';
  /** Gets errors that are the server's or the storage's, not the visitor's. Default console.error. */
  onError?: (error: unknown) => void;
} & (
  /** A folder of images, or a bucket. */
  | { root: string; s3?: undefined }
  | { s3: S3Options; root?: undefined }
) & (
  /** At least 32 bytes. Only addresses signed with it work. Make them with `signedUrls` from '@micrograph/core/sign'. */
  | { signingKey: string; public?: false }
  /** Lets anyone who knows an image's name ask for it at any size. */
  | { public: true; signingKey?: undefined }
);

export interface ImageServer {
  /** Answers a request, in `createServer(images.handler)` or `app.use(images.handler)`. */
  handler(request: IncomingMessage, response: ServerResponse, next?: () => void): Promise<void>;
  /** Finishes the images already asked for, then stops the threads. Close the server first. */
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
  /** What resizes the images. */
  engine: 'native' | 'wasm';
  /** Why 'auto' didn't pick the native engine. */
  nativeError?: Error;
}

/**
 * GET /img/<name>?width=800&format=webp answers with that image from the folder or bucket, resized. Takes size, or
 * width and height with fit and position, and crop, enlarge, dpr, quality and format, which can be 'auto' to follow the browser.
 */
export function createImageServer(options: ImageServerOptions): Promise<ImageServer>;

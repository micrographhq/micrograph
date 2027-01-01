import type { S3Options } from '@micrograph/core/internal/s3';
export type { S3Options } from '@micrograph/core/internal/s3';

export type ResizerOptions = {
  /** Require an expiring signature. Responses to browsers are private and uncacheable. */
  private?: boolean;
  /** Upper bound on the signed lifetime in seconds or e.g. '48h'. Requires expiry. */
  maxUrlLifetime?: number | string;
  /** Name of a rate limit binding, counted per visitor for results that are not cached yet. Default 'IMAGE_LIMITER', used only if it exists. */
  limiter?: string;
  /** Dedicated R2 binding for durable invalidation state and optional derivatives. */
  management?: string;
  /** Keep versioned derivatives in the management bucket. */
  persist?: boolean;
  /** Where image addresses start. Default '/img'. */
  path?: string;
  /** Your custom domain. When set, image addresses on workers.dev redirect to it, because results are not cached on workers.dev. */
  host?: string;
  /** Seconds that browsers and Cloudflare keep a result. Default one day. Addresses with a version, such as &v=2, are kept for a year, unless this is 0. */
  maxAge?: number;
  /** Browser seconds, including versioned URLs. Zero disables browser caching. */
  browserTtl?: number;
  /** Edge seconds for resized images, including versioned URLs. Zero disables result caching at the edge. */
  edgeTtl?: number;
  /** Edge seconds for originals. Defaults to maxAge. Zero skips the original cache. */
  originalTtl?: number;
  /**
   * The only sizes to make, in device pixels from 16 to 2000. Others are rounded up to the next one, or down to the largest.
   * The height of a crop follows its width. Default any size.
   */
  widths?: readonly number[];
  /** Name of a Worker secret, not the key itself. When set, only addresses signed with its value work. Make them with `signedUrls` from '@micrograph/core/sign'. */
  signingKeyBinding?: string;
  /**
   * Name under which the Worker exports `cached`. When set, Cloudflare's locations share results. That export needs
   * `"cache": { "enabled": true }` in wrangler.jsonc, or nothing is cached.
   */
  entrypoint?: string;
} & (
  /** Name of the R2 bucket binding. Default 'IMAGES'. */
  | { bucket?: string; s3?: undefined }
  /** S3-compatible storage. Credentials and region default to AWS_* Worker bindings. */
  | { s3: S3Options; bucket?: undefined }
);
export interface Resizer {
  purge(name: string, env: any, options?: { revoke?: boolean }): Promise<void>;
  revoke(name: string, env: any): Promise<void>;
  /** Makes the results, for `entrypoint`. */
  cached: { fetch(request: Request, env: any, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> };
  fetch(request: Request, env: any, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response>;
}
/**
 * GET /img/<name>?width=800&format=webp answers with that image from the bucket, resized. Takes size, or width and
 * height with fit and position, and crop, enlarge, dpr, quality and format,
 * which can be 'auto' to follow the browser. Without `signingKeyBinding`, anyone who knows an image's name can see it.
 */
export function resizer(options?: ResizerOptions): Resizer;

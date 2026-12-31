import type { ImageProvider } from './index.mjs';

/**
 * A provider for `createMicrograph` whose addresses only work as they are, for a server that
 * checks them: `@micrograph/server-node` with `signingKey`, or `@micrograph/cloudflare` with `signingKeyBinding`.
 * Use it on a server only: anyone with `signingKey` can sign any address.
 */
export function signedUrls(options: {
  /** Where the server has its images, with its path. Default '/img', on the same site. */
  endpoint?: string;
  /** The same value as the server's. */
  signingKey: string;
  /** Positive seconds or a duration such as '24h'. Omit for legacy links. */
  expiresIn?: number | string;
}): ImageProvider;

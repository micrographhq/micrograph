import { createHmac } from 'node:crypto';
import { micrographProvider } from './index.mjs';

/**
 * A provider for `createMicrograph` whose addresses only work as they are, for a server that
 * checks them: `@micrograph/server-node` with `signingKey`, or `@micrograph/cloudflare` with `signingKeyBinding`.
 * Use it on a server only: anyone with `signingKey` can sign any address.
 */
export function signedUrls({ endpoint, signingKey }) {
  if (!signingKey) throw new TypeError('signedUrls needs a signingKey');
  const provider = micrographProvider({ endpoint });
  return request => {
    const address = provider(request);
    if (address === null) return null;
    // Signed as the server will read it. The host is left out, so the same address works on another one.
    const { pathname, search } = new URL(address, 'https://localhost');
    return `${address}&s=${createHmac('sha256', signingKey).update(pathname + search).digest('base64url')}`;
  };
}

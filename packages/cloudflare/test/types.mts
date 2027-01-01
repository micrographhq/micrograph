import { resizer } from '@micrograph/cloudflare';
import { signedUrls } from '@micrograph/core/sign';
import { createMicrograph } from '@micrograph/core/responsive';

resizer({ widths: [400, 800], signingKeyBinding: 'SIGNING_KEY', browserTtl: 60, edgeTtl: 600, originalTtl: 120 }).fetch(new Request('https://example.com'), {}, { waitUntil() {} });
// @ts-expect-error the setting before 0.4
resizer({ secret: 'SIGNING_KEY' });
createMicrograph({ provider: signedUrls({ signingKey: 'x' }), formats: ['auto'] }).getImageProps({ src: 'a.jpg', version: 2 });

resizer({ s3: { bucket: 'images', region: 'auto', endpoint: 'https://storage.example.com', prefix: 'originals', pathStyle: true } });
// @ts-expect-error supply either a native R2 binding or S3 options
resizer({ bucket: 'IMAGES', s3: { bucket: 'images' } });
// @ts-expect-error S3 requires a bucket name
resizer({ s3: { region: 'auto' } });

const managed = resizer({ private: true, signingKeyBinding: 'KEY', management: 'STATE', persist: true, maxUrlLifetime: '48h' });
await managed.purge('photo.jpg', {}, { revoke: true });
await managed.revoke('photo.jpg', {});
signedUrls({ signingKey: 'example', expiresIn: '24h' });

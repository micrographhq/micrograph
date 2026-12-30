import { resizer } from '@micrograph/cloudflare';
import { signedUrls } from '@micrograph/core/sign';
import { createMicrograph } from '@micrograph/core/responsive';

resizer({ widths: [400, 800], signingKeyBinding: 'SIGNING_KEY', maxAge: 60 }).fetch(new Request('https://example.com'), {}, { waitUntil() {} });
// @ts-expect-error the setting before 0.4
resizer({ secret: 'SIGNING_KEY' });
createMicrograph({ provider: signedUrls({ signingKey: 'x' }), formats: ['auto'] }).getImageProps({ src: 'a.jpg', version: 2 });

import { createServer } from 'node:http';
import { createImageServer } from '@micrograph/server-node';
import { signedUrls } from '@micrograph/core/sign';
import { createMicrograph } from '@micrograph/core/responsive';

const images = await createImageServer({ root: 'images', public: true, widths: [400, 800], cache: 'cache' });
createServer(images.handler).listen(8080);
await images.close();
await createImageServer({ s3: { bucket: 'images', region: 'auto', endpoint: 'https://example.com' }, signingKey: 'x' });
// @ts-expect-error a key or public: true is needed
await createImageServer({ root: 'images' });
// @ts-expect-error not both
await createImageServer({ root: 'images', s3: { bucket: 'images' }, public: true });
createMicrograph({ provider: signedUrls({ signingKey: 'x' }) });

async function disposeServer() {
  await using server = await createImageServer({ root: 'images', public: true });
  server.engine;
}
void disposeServer;

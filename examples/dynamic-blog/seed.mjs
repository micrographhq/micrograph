// Puts the example images in the bucket: the local one, or the real one with `npm run seed -- --remote`.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const where = process.argv.includes('--remote') ? '--remote' : '--local';
const images = new URL('../../worker/public/examples/', import.meta.url);
for (const name of ['greenhouse', 'lookout', 'railway']) {
  const file = fileURLToPath(new URL(name + '.jpg', images));
  const { status } = spawnSync('npx', ['wrangler', 'r2', 'object', 'put', `dynamic-blog-images/covers/${name}.jpg`, '--file', file, where], { stdio: 'inherit' });
  if (status) process.exit(status);
}

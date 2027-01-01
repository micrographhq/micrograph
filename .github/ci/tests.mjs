import { execFileSync } from 'node:child_process';
import { fast, localChanges, plan } from './plan.mjs';

const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
const [, , mode, ref = 'origin/main'] = process.argv;
let files;
if (mode === '--fast') {
  files = fast.map(name => `test/${name}.test.mjs`);
} else if (mode === '--changed') {
  const paths = localChanges(ref);
  if (!paths.length) {
    console.log('No changes relative to', ref);
    process.exit(0);
  }
  const selected = plan(paths);
  files = selected.files;
  if (selected.site) {
    run('worker/prepare.mjs');
    run('scripts/check-demo.mjs');
    files.push('test/worker.test.mjs');
  }
  if (!files.length) {
    console.log('No affected Node tests.');
    process.exit(0);
  }
} else {
  files = JSON.parse(process.env.TEST_FILES);
  if (!files.length) throw Error('No tests selected');
}
console.log('Running', files.join(', '));
run('--test', ...files);

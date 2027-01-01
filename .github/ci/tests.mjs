import { execFileSync } from 'node:child_process';
import { fast } from './plan.mjs';

const files = process.argv[2] === '--fast'
  ? fast.map(name => `test/${name}.test.mjs`)
  : JSON.parse(process.env.TEST_FILES);
if (!files.length) throw Error('No tests selected');
console.log('Running', files.join(', '));
execFileSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });

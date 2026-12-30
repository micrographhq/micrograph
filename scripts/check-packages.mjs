import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from '../micrograph.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const dirs = ['.', ...readdirSync('packages', { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name !== 'node_modules')
  .map(entry => join('packages', entry.name)).filter(dir => existsSync(join(dir, 'package.json')))];

function* targets(value) {
  if (typeof value === 'string') yield value.replace(/^\.\//, '');
  else if (value) for (const item of Object.values(value)) yield* targets(item);
}

for (const cwd of dirs) {
  const pkg = read(join(cwd, 'package.json'));
  if (pkg.private) continue;
  const args = ['pack', '--dry-run', '--ignore-scripts', '--json', '--workspaces=false'];
  const npm = process.env.npm_execpath;
  const [pack] = JSON.parse(execFileSync(npm ? process.execPath : 'npm', npm ? [npm, ...args] : args, { cwd }));
  const paths = new Set(pack.files.map(file => file.path));
  assert.equal(pack.name, pkg.name);
  for (const path of targets(pkg.exports)) assert.ok(paths.has(path), pkg.name + ' missing ' + path);
  for (const file of pkg.files) {
    assert.ok(paths.has(file) || [...paths].some(path => path.startsWith(file + '/')), pkg.name + ' missing ' + file);
  }
  if (cwd === '.') assert.ok(paths.has('node/worker.mjs'), 'missing Node worker');
  console.log(pkg.name, paths.size, 'files');
}

const engine = await load(readFileSync('micrograph.wasm'));
const input = readFileSync('test/fixtures/grey.jpg');
const options = [{ size: 16 }, { size: 32, format: 'webp' }];
assert.deepEqual(engine.variants(input, options), options.map(one => engine.thumbnail(input, one)));

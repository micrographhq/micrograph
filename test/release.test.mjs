import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';

// Stands in for npm, so that nothing here reaches the registry. `state` says what is on npm and what goes wrong.
const fakeNpm = `#!${process.execPath}
const { readFileSync, writeFileSync } = require('node:fs');
const { basename, join } = require('node:path');
const [command, ...args] = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.STATE, 'utf8'));
const save = () => writeFileSync(process.env.STATE, JSON.stringify(state));
if (command === 'view') {
  const error = state.offline ? 'ECONNREFUSED' : state.published.includes(args[0]) ? null : 'E404';
  console.log(JSON.stringify(error ? { error: { code: error } } : args[0].split('@').at(-1)));
  process.exit(error ? 1 : 0);
}
if (command === 'run') {
  state.verified++;
  save();
  if (state.editDuringChecks) writeFileSync('packages/server-node/index.mjs', 'changed');
  process.exit(state.broken ? 1 : 0);
}
if (command === 'pack') {
  const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const filename = name + '@' + version + '.tgz';
  console.log(JSON.stringify([{ filename: filename.replace('/', '+'), files: [{ path: 'index.mjs' }] }]));
}
if (command === 'publish') {
  const id = basename(args[0], '.tgz').replace('+', '/');
  const dryRun = args.includes('--dry-run');
  const tag = args.indexOf('--tag');
  if (id.includes('/moderation@') ? tag < 0 || args[tag + 1] !== 'alpha' : tag >= 0) process.exit(1);
  if (id === (dryRun ? state.refused : state.failing)) process.exit(1);
  if (!dryRun) state.published.push(id);
  save();
}
`;

const dirs = ['.', ...['vite', 'react', 'vue', 'cloudflare', 'server-node', 'moderation'].map(name => 'packages/' + name)];
const all = dirs.map(dir => `@micrograph/${dir === '.' ? 'core' : dir.slice(9)}@${dir === 'packages/moderation' ? '0.1.0-alpha.0' : '1.0.0'}`);
const old = all.slice(0, -3);
const [cloudflare, server, moderation] = all.slice(-3);

function checkout(t, state) {
  const root = mkdtempSync(join(tmpdir(), 'release-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  for (const dir of [bin, join(repo, 'scripts'), ...dirs.map(dir => join(repo, dir))]) mkdirSync(dir, { recursive: true });
  cpSync(new URL('../scripts/publish.mjs', import.meta.url), join(repo, 'scripts/publish.mjs'));
  dirs.forEach((dir, index) => {
    const [, name, version] = all[index].match(/(.+)@(.+)/);
    writeFileSync(join(repo, dir, 'package.json'), JSON.stringify({ name, version }));
    writeFileSync(join(repo, dir, 'index.mjs'), '');
  });
  writeFileSync(join(bin, 'npm'), fakeNpm);
  chmodSync(join(bin, 'npm'), 0o755);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Test');

  const file = join(root, 'state.json');
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  const set = changes => writeFileSync(file, JSON.stringify({ ...(existsSync(file) ? read() : { published: [], verified: 0 }), ...changes }));
  set(state);
  const env = { ...process.env, STATE: file, PATH: bin + delimiter + process.env.PATH };
  const release = (...args) => spawnSync(process.execPath, ['scripts/publish.mjs', ...args], { cwd: repo, env, encoding: 'utf8' });
  return { repo, read, set, release };
}

const skip = process.platform === 'win32' && 'needs a shell script for npm';

test('a release checks once, then publishes what npm does not have, in order', { skip }, t => {
  const { release, read } = checkout(t, { published: ['@micrograph/vue@1.0.0'] });
  const { status, stderr } = release();
  assert.equal(status, 0, stderr);
  assert.equal(read().verified, 1);
  assert.deepEqual(read().published, ['@micrograph/vue@1.0.0', ...all.filter(id => id !== '@micrograph/vue@1.0.0')]);
});

test('names choose the packages, and with nothing new there is nothing to check', { skip }, t => {
  const { release, read } = checkout(t, {});
  assert.equal(release('server-node').status, 0);
  assert.deepEqual(read().published, [server]);
  assert.equal(release('server-node').status, 0);
  assert.equal(read().verified, 1);
  assert.equal(release('nothing').status, 1);
});

for (const [name, state] of Object.entries({
  'the checks fail': { broken: true },
  'npm cannot be reached': { offline: true },
  'npm would refuse a later package': { refused: server },
  'a file changes during the checks': { editDuringChecks: true },
})) {
  test(`nothing is published when ${name}`, { skip }, t => {
    const { release, read } = checkout(t, state);
    const { status, stderr } = release();
    assert.equal(status, 1);
    assert.match(stderr, /nothing was published/);
    assert.deepEqual(read().published, []);
  });
}

test('uncommitted changes stop a release before the checks', { skip }, t => {
  const { release, read, repo } = checkout(t, {});
  writeFileSync(join(repo, 'packages/cloudflare/index.mjs'), 'changed');
  assert.equal(release().status, 1);
  assert.deepEqual([read().published, read().verified], [[], 0]);
});

test('--dry-run checks everything and publishes nothing', { skip }, t => {
  const { release, read } = checkout(t, {});
  assert.equal(release('--dry-run').status, 0);
  assert.deepEqual([read().published, read().verified], [[], 1]);
});

test('a release that stopped partway says what is left and can be run again', { skip }, t => {
  const { release, read, set } = checkout(t, { published: old, failing: server });
  const { status, stderr } = release();
  assert.equal(status, 1);
  assert.match(stderr, /pnpm release server-node moderation$/m);
  assert.deepEqual(read().published, [...old, cloudflare]);
  set({ failing: null });
  assert.equal(release().status, 0);
  assert.deepEqual(read().published, [...old, cloudflare, server, moderation]);
});

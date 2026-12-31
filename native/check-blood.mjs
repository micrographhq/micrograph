import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function pin(path) {
  const pins = [...read(path).matchAll(/\btoolchain\s*:\s*"(\d+\.\d+\.\d+)"/g)];
  if (pins.length !== 1) throw Error(path + ' needs one exact Blood toolchain pin');
  return pins[0][1];
}

const version = pin('workspace.blood');
function expect(where, actual, expected) {
  if (actual !== expected) throw Error(where + ' expected ' + expected + ', found ' + actual);
}

if (process.argv.includes('--version')) {
  console.log(version);
  process.exit(0);
}

// The historical benchmark archive contains only native/, engine/ and the root pin.
if (!process.argv.includes('--compiler-only')) {
  const { checkRelease } = await import('../scripts/release-policy.mjs');
  checkRelease(JSON.parse(read('package.json')).version, version);
  const workspaces = new Set(['packages/moderation/engine/workspace.blood', 'server-blood/workspace.blood']);
  if (process.argv.includes('--tracked')) {
    const paths = execFileSync('git', ['ls-files', '-z', '*/workspace.blood'], { encoding: 'utf8' });
    for (const path of paths.split('\0')) if (path) workspaces.add(path);
  }
  for (const path of workspaces) {
    expect(path, pin(path), version);
  }
  const lock = read('server-blood/package.lock');
  const commits = new Set();
  const direct = new Set(['http', 'tls']);
  for (const [, block] of lock.matchAll(/LockedDep\s*\{([^}]*)\}/g)) {
    const field = key => block.match(new RegExp('\\b' + key + '\\s*:\\s*"([^"]+)"'))?.[1];
    const name = field('name');
    const required = direct.delete(name);
    if (!required && field('url') !== 'https://github.com/anomalyco/blood.git') continue;
    const where = 'server-blood/package.lock ' + name;
    expect(where, field('url'), 'https://github.com/anomalyco/blood.git');
    if (required || field('ref')) expect(where, field('ref'), 'refs/tags/v' + version);
    if (!/^[a-f0-9]{40}$/.test(field('commit'))) throw Error(where + ' needs a commit');
    commits.add(field('commit'));
  }
  if (direct.size) throw Error('Missing locked Blood dependencies ' + [...direct]);
  expect('Blood dependency commit count', commits.size, 1);
}
if (process.argv.includes('--compiler') || process.argv.includes('--compiler-only')) {
  const output = execFileSync('blood', ['--version'], { encoding: 'utf8' });
  expect('Active Blood compiler', output.match(/^blood (\S+)/)?.[1], version);
}

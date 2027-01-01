// Publishes the packages in this checkout to npm: all of them, or those named, as in `pnpm release react vue`.
// Nothing is uploaded until every version has been looked up, `npm run verify` has passed and every package is ready.
// Versions already on npm are skipped, so a run that stopped partway can be run again. --dry-run uploads nothing.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// In this order, because later packages need the earlier ones.
const packages = {
  core: '.', vite: 'packages/vite', react: 'packages/react', vue: 'packages/vue', cloudflare: 'packages/cloudflare',
  'server-node': 'packages/server-node', moderation: 'packages/moderation',
};
const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2).filter(arg => arg !== '--');
const dryRun = args.includes('--dry-run');
const names = args.filter(arg => arg !== '--dry-run');
const unknown = names.filter(name => !Object.hasOwn(packages, name));
if (unknown.length) stop(`Unknown: ${unknown.join(', ')}. Choose from ${Object.keys(packages).join(', ')}.`);

if (!dryRun && npm(['whoami']).status !== 0) stop('Sign in first with npm login.');

const out = mkdtempSync(join(tmpdir(), 'micrograph-'));
process.on('exit', () => rmSync(out, { recursive: true, force: true }));

const waiting = [];
for (const [name, dir] of Object.entries(packages)) {
  if (names.length && !names.includes(name)) continue;
  const cwd = join(root, dir);
  const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const id = `${pkg.name}@${pkg.version}`;
  if (isPublished(id)) console.log(`${id} is already on npm`);
  else waiting.push({ name, id, cwd, tag: pkg.version.match(/-([a-z]+)/)?.[1] });
}
if (!waiting.length) process.exit();

// Before the checks, to say at once what isn't committed, and after them, because the files may have changed meanwhile.
waiting.forEach(pack);
console.log(`\nChecking everything before publishing ${waiting.map(one => one.id).join(', ')}`);
if (npm(['run', 'verify'], { stdio: 'inherit' }).status !== 0) {
  stop('\nThe checks failed, so nothing was published. If a package or command was not found, run npm install first.');
}
for (const one of waiting) {
  one.file = pack(one);
  const publishArgs = ['publish', one.file, '--access', 'public', ...(one.tag ? ['--tag', one.tag] : [])];
  const { status, stderr } = npm([...publishArgs, '--dry-run'], { cwd: out });
  if (status !== 0) stop(`${stderr}\nnpm would refuse ${one.id}, so nothing was published.`);
}
if (dryRun) {
  console.log('\nEverything is ready. Nothing was published, because of --dry-run.');
  process.exit();
}

console.log('\nEverything is ready. npm may ask you to approve each package in the browser, and stops waiting after about five minutes.');
for (const [index, { id, file, tag }] of waiting.entries()) {
  console.log(`\nPublishing ${id}, ${index + 1} of ${waiting.length}`);
  if (npm(['publish', file, '--access', 'public', ...(tag ? ['--tag', tag] : [])], { cwd: out, stdio: 'inherit' }).status === 0) continue;
  const left = waiting.slice(index);
  console.error(`\n${id} was not published, see npm's message above. ${index} of ${waiting.length} packages were published.`);
  console.error(`To publish the rest, run pnpm release ${left.map(one => one.name).join(' ')}`);
  if (left.length > 1) console.error(`If npm says that ${id} was published before, leave out ${left[0].name}: npm can take minutes to show a new version.`);
  process.exit(1);
}
console.log(`\nPublished ${waiting.map(one => one.id).join(', ')}`);

function npm(args, options) {
  return spawnSync('npm', args, { cwd: root, encoding: 'utf8', ...options });
}

// Only npm's own "not found" means that a version is new. Anything else, such as no connection, stops the release.
function isPublished(id) {
  const { status, stdout, stderr } = npm(['view', id, 'version', '--json', '--prefer-online']);
  if (status === 0) return stdout.trim() !== '';
  let code;
  try {
    code = JSON.parse(stdout).error.code;
  } catch {}
  if (code !== 'E404') stop(`${stderr}\nCould not find out whether ${id} is on npm, so nothing was published.`);
  return false;
}

// Makes the file to publish, from committed files only.
function pack({ id, cwd }) {
  const { status, stdout, stderr } = npm(['pack', '--json', '--ignore-scripts', '--workspaces=false', '--pack-destination', out], { cwd });
  if (status !== 0) stop(`${stderr}\n${id} could not be packed, so nothing was published.`);
  const [{ filename, files }] = JSON.parse(stdout);
  const changed = execFileSync('git', ['status', '--porcelain', '--', ...files.map(file => file.path)], { cwd, encoding: 'utf8' });
  if (changed) stop(`${id} has uncommitted changes, so nothing was published:\n${changed}`);
  return join(out, filename);
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

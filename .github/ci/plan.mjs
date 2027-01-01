// Use the complete merge diff, including deletions and both sides of renames.
// No API pagination, token or interpolation of filenames into shell commands.
import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';

export const fast = ['ci', 'blood-version', 'node', 'gif', 'responsive', 'edge'];
export const suites = () => globSync(['test/*.test.mjs', 'packages/*/test/*.test.mjs']).sort();

export function plan(paths, full = false) {
  const available = suites();
  const tests = new Set();
  const add = (...names) => names.forEach(name => tests.add(name));
  let all = full || !paths.length;
  let site = false, blood = false, rebuild = false, runtime = false, install = false, types = false;
  for (const path of paths) {
    if (available.includes(path)) {
      if (path === 'test/worker.test.mjs') site = true;
      else tests.add(path);
      continue;
    }
    if (/^(site\/|worker\/prepare\.mjs$)/.test(path)) { site = true; continue; }
    if (/^(README|CONTRIBUTING|SECURITY|CODE_OF_CONDUCT|CLAUDE)\.md$/.test(path)) continue;
    if (/^server-blood\//.test(path)) { blood = true; continue; }
    if (/^packages\/moderation\//.test(path)) {
      add('moderation');
      types = install = site = true;
      if (path.includes('/engine/') || path.endsWith('.wasm') || path.endsWith('build.sh')) blood = true;
      if (path.endsWith('package.json')) all = true;
      continue;
    }
    if (/^worker\/(src\/|wrangler\.jsonc$)/.test(path)) {
      add('edge');
      site = runtime = true;
      continue;
    }
    if (path === 'worker/public/reference.js') { add('reference'); site = true; continue; }
    if (/^packages\/(react|vue|vite|server-node)\/(?!package\.json$|native\/)/.test(path)) {
      add(path.split('/')[1]);
      install = types = true;
      continue;
    }
    if (/^raw\//.test(path)) { add('raw'); install = types = true; continue; }
    if (/^heic\//.test(path)) { add('heic', 'samples'); install = types = true; continue; }
    if (/^responsive\/(index|base83|blurhash)(\.d)?\.m[jt]s$/.test(path)) {
      add('responsive', 'react', 'vue', 'cloudflare', 'server-node');
      install = types = true;
      continue;
    }
    if (path === 'server/s3.mjs' || path === 'server/s3.d.mts') {
      add('cloudflare', 'server-node');
      install = types = true;
      continue;
    }
    if (/^node\//.test(path)) {
      add('node', 'gif', 'shared-preview', 'analysis', 'server-node', 'vite');
      install = types = site = true;
      continue;
    }
    if (/^packages\/cloudflare\//.test(path) && !path.endsWith('package.json')) {
      add('cloudflare', 'responsive', 'edge');
      site = runtime = install = types = true;
      continue;
    }
    if (/^scripts\/(publish|release-policy)\.mjs$/.test(path)) {
      add('release', 'blood-version');
      install = true;
      continue;
    }
    // Shared modules, fixtures, new paths, build configuration and CI changes.
    all = true;
  }
  if (all) site = blood = rebuild = runtime = install = types = true;
  const files = available.filter(file => {
    if (file === 'test/worker.test.mjs') return false; // needs the generated site
    return all || tests.has(file) || tests.has(file.startsWith('packages/')
      ? file.split('/')[1] : file.slice(5, -9));
  });
  // Full image sweeps run once on PRs. Exercise the worker pool and Node bindings
  // on both supported runtimes, and repeat the non-site suites after merging.
  const second = full ? files : files.filter(file =>
    /^(test\/(node|shared-preview|edge|release)|packages\/(server-node|vite)\/test\/.*)\.test\.mjs$/.test(file));
  return { nodes: second.length ? [24, 26] : [24], files, second, site, blood, rebuild, runtime, install, types, full };
}

export function localChanges(ref) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
  return [...git('diff', '--name-only', '-z', '--no-renames', '--merge-base', ref, '--'),
    ...git('ls-files', '--others', '--exclude-standard', '-z')];
}

if (import.meta.main) {
  const full = process.env.GITHUB_EVENT_NAME !== 'pull_request';
  const paths = full ? [] : execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', 'HEAD^1', 'HEAD'],
    { encoding: 'utf8' }).split('\0').filter(Boolean);
  console.log('plan=' + JSON.stringify(plan(paths, full)));
}

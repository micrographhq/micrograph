import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, suites } from '../.github/ci/plan.mjs';

test('site changes need no compiler or unrelated codec tests', () => {
  const docs = plan(['site/src/content/docs/install.md']);
  assert.deepEqual(docs.siteFiles, ['test/worker.test.mjs']);
  assert.deepEqual(plan(['test/reference.test.mjs']).siteFiles, ['test/reference.test.mjs']);
  assert(!docs.blood && !docs.rebuild && !docs.runtime && !docs.install);
  assert.deepEqual(docs.files, []);
});

test('changes accumulate coverage across packages, including indirect consumers', () => {
  const mixed = plan(['packages/react/index.mjs', 'node/worker.mjs', 'server-blood/build.sh']);
  assert(mixed.blood && mixed.install && mixed.types && !mixed.rebuild);
  for (const name of ['react', 'vite', 'server-node']) assert(mixed.files.includes(`packages/${name}/test/${name}.test.mjs`));
  assert(mixed.second.includes('test/node.test.mjs'));
  assert(!mixed.files.includes('test/quality.test.mjs'));
});

test('engine, CI, empty and unknown diffs include every suite and artifact check', () => {
  for (const paths of [[], ['engine/image/vp8/decode.blood'], ['.github/workflows/verify.yml'], ['new/path']]) {
    const p = plan(paths);
    assert(p.site && p.blood && p.rebuild && p.runtime && p.install && p.types);
    assert.deepEqual([...p.files, ...p.siteFiles].sort(), suites());
  }
  const main = plan(['README.md'], true);
  assert.deepEqual(main.files, main.second);
});

test('single test edits run that file, and Cloudflare changes skip the codec sweeps', () => {
  assert.deepEqual(plan(['test/quality.test.mjs']).files, ['test/quality.test.mjs']);
  const cf = plan(['packages/cloudflare/body.mjs']);
  assert(cf.site && cf.runtime);
  assert.deepEqual(cf.files, ['packages/cloudflare/test/cloudflare.test.mjs', 'test/edge.test.mjs', 'test/responsive.test.mjs']);
  assert(plan(['node/index.mjs']).files.includes('test/gif.test.mjs'));
  assert.deepEqual(plan(['packages/react/index.mjs']).nodes, [24]);
});

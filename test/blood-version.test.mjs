import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

test('version checks reject drift without needing a compiler', async t => {
  const root = mkdtempSync(join(tmpdir(), 'blood-pins-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['native', 'server-blood', 'packages/moderation/engine']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  const script = 'native/check-blood.mjs';
  mkdirSync(join(root, 'scripts'));
  for (const file of ['scripts/release-policy.mjs', 'package.json']) copyFileSync(file, join(root, file));
  const lock = 'server-blood/package.lock';
  const pins = ['server-blood/workspace.blood', 'packages/moderation/engine/workspace.blood'];
  for (const path of [script, 'workspace.blood', lock, ...pins]) copyFileSync(path, join(root, path));
  const check = pathToFileURL(join(root, script));
  await import(check);
  let run = 0;
  for (const [path, pattern, replacement, error] of [
    ...pins.map(path => [path, /toolchain: "[^"]+"/, 'toolchain: "99.0.0"', /workspace.blood expected/]),
    [lock, /refs\/tags\/v[\d.]+/, 'refs/tags/v99.0.0', /package.lock .* expected/],
    [lock, /commit: "[a-f0-9]+"/, 'commit: "' + '0'.repeat(40) + '"', /commit count/],
  ]) {
    const original = readFileSync(path, 'utf8');
    writeFileSync(join(root, path), original.replace(pattern, replacement));
    await assert.rejects(import(check.href + '?' + ++run), error);
    copyFileSync(path, join(root, path));
  }
});

test('Micrograph stays pre-1.0 until the pinned Blood release is confirmed stable', async () => {
  const { checkRelease } = await import('../scripts/release-policy.mjs');
  checkRelease('0.10.0', '0.0.28');
  const approved = new Set(['1.2.3']);
  for (const version of ['1.0.0-rc.1', '1.0.0', '1.1.0']) {
    assert.throws(() => checkRelease(version, '1.2.4', approved), /stable Blood/);
    checkRelease(version, '1.2.3', approved);
  }
});

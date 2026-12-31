import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { load } from '@micrograph/core';
import { loadModerator } from '../index.mjs';

const read = path => readFile(new URL(path, import.meta.url));
const engine = await load(await read('../../../micrograph.wasm'));
const wasm = await read('../moderation.wasm');
const model = await read('../model.bin');
const moderator = await loadModerator({ engine, wasm, model });
const railway = await read('../../../worker/public/examples/railway.jpg');

test('scores stay close to those of the original model', async () => {
  const original = { glasses: 0.0469, lookout: 0.0603, pachinko: 0.0887, railway: 0.0496, redlight: 0.0547 };
  for (const [name, expected] of Object.entries(original)) {
    const { score, verdict } = moderator.check(await read(`../../../worker/public/examples/${name}.jpg`));
    assert.ok(Math.abs(score - expected) < 0.03, `${name}: ${score}, not ${expected}`);
    assert.equal(verdict, 'clear');
  }
});

test('a transparent image is seen on white', async () => {
  const [clear, white] = await Promise.all(['clear', 'white'].map(name => read(`../../../test/fixtures/${name}.webp`)));
  assert.equal(moderator.check(clear).score, moderator.check(white).score);
});

test('the limits decide the verdict', () => {
  const { score } = moderator.check(railway);
  assert.equal(moderator.check(railway, { clear: score / 2 }).verdict, 'unsure');
  assert.equal(moderator.check(railway, { clear: 0, explicit: score / 2 }).verdict, 'explicit');
  for (const limits of [{ clear: 0.9 }, { clear: -1 }, { explicit: 2 }, { clear: NaN }]) {
    assert.throws(() => moderator.check(railway, limits), RangeError);
  }
});

test('checks do not add up in memory, or change each other', () => {
  const first = moderator.check(railway).score;
  const memory = moderator.memoryBytes;
  for (let i = 0; i < 3; i++) {
    assert.throws(() => moderator.check(new Uint8Array(100)));
    assert.equal(moderator.check(railway).score, first);
  }
  assert.equal(moderator.memoryBytes, memory);
});

test('a damaged model is refused', async () => {
  for (const broken of [new Uint8Array(), model.subarray(0, 1000), model.subarray(0, model.length / 2), new Uint8Array(5000)]) {
    await assert.rejects(loadModerator({ engine, wasm, model: broken }), /damaged model/);
  }
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { crc32 } from 'node:zlib';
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

test('raw pixels and the last block preserve pre-change scores', async () => {
  for (const [name, score] of [['grey.jpg', 0.0498984009], ['clear.webp', 0.1903062314], ['bands.jpg', 0.1214774922]]) {
    const input = await read('../../../test/fixtures/' + name);
    assert.ok(Math.abs(moderator.check(input).score - score) < 1e-5);
  }
});

test('retry uses the unmerged score only for uncertain images', () => {
  const reference = moderator.check(railway, { merges: 0 });
  const retried = moderator.check(railway, { clear: 0, explicit: 1, retry: true });
  assert.equal(retried.score, reference.score);
  assert.deepEqual(moderator.check(railway, { retry: true }), moderator.check(railway));
  for (const merges of [-1, 45, 0.5, NaN]) assert.throws(() => moderator.check(railway, { merges }), RangeError);
});

test('same-size model damage is refused', async () => {
  const changed = model.slice().map((byte, i) => i === 100 ? byte ^ 1 : byte);
  await assert.rejects(loadModerator({ engine, wasm, model: changed }), /damaged model/);
});

test('a second GIF frame prevents automatic clearance', () => {
  const single = Buffer.from('47494638396101000100800000000000ffffff2c00000000010001000002024401003b', 'hex');
  const twice = Buffer.concat([single.subarray(0, -1), single.subarray(19)]);
  const limits = { clear: 1, explicit: 1 };
  assert.equal(moderator.check(single, limits).verdict, 'clear');
  const comment = Buffer.from('21fe022c3b00', 'hex');
  const frame = single.subarray(0, -1);
  assert.equal(moderator.check(Buffer.concat([frame, comment, single.subarray(-1)]), limits).verdict, 'clear');
  assert.equal(moderator.check(Buffer.concat([frame, comment]), limits).verdict, 'unsure');
  assert.equal(moderator.check(twice, limits).verdict, 'unsure');
});

test('an animated WebP is never cleared, and a still one can be', async () => {
  const limits = { clear: 1, explicit: 1 };
  // The same picture, as the first frame of an animation and as a still image.
  const [animated, still] = await Promise.all(['frame', 'framed'].map(name => read(`../../../test/fixtures/${name}.webp`)));
  assert.equal(moderator.check(animated, limits).verdict, 'unsure');
  assert.equal(moderator.check(still, limits).verdict, 'clear');
  assert.equal(moderator.check(animated).score, moderator.check(still).score);
});

test('an animated PNG is never cleared, and a still one can be', () => {
  const limits = { clear: 1, explicit: 1 };
  const still = Buffer.from(engine.thumbnail(railway, { size: 64, format: 'png' }));
  const control = Buffer.alloc(20); // says there are two frames
  control.writeUInt32BE(8, 0);
  control.write('acTL', 4);
  control.writeUInt32BE(2, 8);
  control.writeUInt32BE(crc32(control.subarray(4, 16)), 16);
  const animated = Buffer.concat([still.subarray(0, 33), control, still.subarray(33)]); // after the header
  assert.equal(moderator.check(still, limits).verdict, 'clear');
  assert.equal(moderator.check(animated, limits).verdict, 'unsure');
});

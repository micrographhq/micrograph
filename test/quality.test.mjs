import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { careful, detail, pixels, sample, smartFocus } from '../bench/looks.mjs';

const engine = await load(readFileSync('micrograph.wasm'));
const example = name => readFileSync(`worker/public/examples/${name}.jpg`);
const lookout = example('lookout'); // 4000x3000

/** The share of the finest detail a JPEG shrunk to `size` keeps, before any compression. */
async function kept(input, expected, options) {
  const actual = sample(await pixels(sharp(engine.thumbnail(input, { ...options, format: 'png' }))));
  assert.deepEqual(actual.info, expected.info);
  return detail(expected.data, actual.data, expected.info.width, expected.info.height);
}

test('JPEG stays sharp on both sides of each decode size', async () => {
  const baseline = await sharp(lookout).jpeg({ quality: 90 }).toBuffer();
  for (const size of [450, 500, 515, 550, 900, 1000, 1030, 1100, 1800, 2000, 2060, 2200]) { // 1/8, 1/4 and 1/2 of 4000
    const expected = sample(await careful(lookout, size));
    for (const input of [lookout, baseline]) {
      const actual = await kept(input, expected, { size });
      // Just under a decode size, resampling costs a little.
      assert.ok(actual > ([450, 900, 1800].includes(size) ? 0.8 : 0.93), `${size}: ${actual} of the detail`);
      if (![515, 1030, 2060].includes(size)) continue;
      const { width, height } = engine.inspect(engine.thumbnail(input, { size }));
      const reference = sample(await pixels(sharp(input).resize(width, height, { fit: 'fill' })));
      const sharpDetail = detail(expected.data, reference.data, expected.info.width, expected.info.height);
      assert.ok(actual >= sharpDetail - 0.02, `${size}: Micrograph keeps ${actual}, Sharp keeps ${sharpDetail}`);
    }
  }
});

test('smart crops keep a face, in every kind of file and shape', async () => {
  // How far down the eyes and mouth are.
  for (const [name, top, bottom] of [['glasses', 0.4, 0.5], ['redlight', 0.29, 0.4]]) {
    const input = example(name);
    const { width, height } = engine.inspect(input);
    const image = sharp(input).resize(1200);
    for (const bytes of [input, await image.clone().webp().toBuffer(), await image.clone().png().toBuffer(), await image.clone().grayscale().jpeg().toBuffer()]) {
      for (const box of [[96, 96], [160, 60]]) {
        const middle = await smartFocus(engine, bytes, ...box);
        const half = width / height * box[1] / box[0] / 2;
        assert.ok(middle - half < top && middle + half > bottom, `${name}: the ${box} crop is centred ${middle} of the way down`);
      }
    }
  }
});

test('smart crops follow a face from side to side, turned upright, and share the search', async () => {
  const face = await sharp(example('redlight')).extract({ left: 1300, top: 900, width: 1800, height: 1800 }).resize(300, 300).toBuffer();
  const box = { width: 100, height: 200, position: 'smart' };
  for (const left of [40, 600]) {
    const wide = sharp({ create: { width: 900, height: 340, channels: 3, background: '#777' } }).composite([{ input: face, left, top: 20 }]);
    const upright = await wide.png().toBuffer();
    const middle = await smartFocus(engine, upright, box.width, box.height);
    assert.ok(Math.abs(middle * 900 - left - 150) < 45, `the face at ${left} gives ${middle}`);
    const turned = await sharp(await sharp(upright).rotate(270).toBuffer()).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    assert.ok(Math.abs(await smartFocus(engine, turned, box.width, box.height) - middle) < 0.03);
    const limited = await load(readFileSync('micrograph.wasm'), { maxRasterPixels: 1e8 });
    assert.deepEqual(limited.thumbnail(upright, box), engine.thumbnail(upright, box));
    assert.deepEqual(engine.variants(upright, [box, { ...box, format: 'webp' }])[0], engine.thumbnail(upright, box));
  }
});

test('variants match independent calls around each JPEG decode size, at any quality and position', async () => {
  const sizes = [485, 500, 501, 515, 1000, 1030, 2000, 2060];
  const requests = [
    ...sizes.flatMap(size => [{ size }, { size, format: 'webp', quality: 95 }]),
    ...['smart', 'top-left', [0.7, 0.2]].flatMap(position => ['jpeg', 'webp', 'png'].map(format => ({ width: 500, height: 700, position, format, quality: 100 }))),
    { width: 1030, height: 600, position: 'top-left', format: 'png' }, { size: 1030, margin: 200 }, { size: 640, format: 'png' },
  ];
  const turned = await sharp(lookout).jpeg({ quality: 78 }).withMetadata({ orientation: 6 }).toBuffer();
  for (const input of [lookout, turned]) {
    for (const [i, bytes] of engine.variants(input, requests).entries()) {
      assert.ok(Buffer.compare(bytes, engine.thumbnail(input, requests[i])) === 0, JSON.stringify(requests[i]));
    }
  }
});

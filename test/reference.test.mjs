// The original on /quality has to line up with the engine's result, or the page would show differences that aren't there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { load } from '../micrograph.mjs';
import { careful, compare, pixels } from '../bench/looks.mjs';
import { distance, place, shrink, smartPoints } from '../worker/public/reference.js';

const engine = await load(readFileSync('micrograph.wasm'));
const input = await sharp('worker/public/examples/redlight.jpg').resize(450).jpeg({ quality: 95 }).toBuffer(); // 450x600

async function open(bytes) {
  const { orientation } = engine.inspect(bytes);
  const { data, info: { width, height } } = await sharp(bytes).autoOrient().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const read = (x, y, w, h) => {
    const out = new Uint8Array(w * h * 4);
    for (let row = 0; row < h; row++) out.set(data.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), row * w * 4);
    return out;
  };
  return { read, image: { width, height, orientation } };
}
const opaque = (data, width, height) => ({ data: data.filter((_, i) => i % 4 < 3), info: { width, height, channels: 3 } });

test('the original is shrunk as carefully as sharp does it', async () => {
  const { read, image } = await open(input);
  const expected = await careful(input, 200);
  const { width, height } = expected.info;
  const { score } = compare(expected, opaque(shrink(read, image, place(image, { w: width, h: height }, { size: 200 })), width, height));
  assert.ok(score > 95, `${score}`);
});

test('the original is cropped where the engine crops, however the file is turned', async () => {
  for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const bytes = await sharp(input).withMetadata({ orientation }).jpeg({ quality: 95 }).toBuffer();
    const { read, image } = await open(bytes);
    for (const options of [{ width: 250, height: 100, position: 'top-left' }, { width: 151, height: 105, position: [0.3, 0.6] }, { width: 4000, height: 3000, position: [0.4, 0.37] }]) {
      const ours = await pixels(sharp(engine.thumbnail(bytes, { ...options, format: 'png' })));
      const { width: w, height: h } = ours.info;
      const at = place(image, { w, h }, options);
      const score = (x, y) => compare(opaque(shrink(read, image, { ...at, left: at.left + x, top: at.top + y }), w, h), ours).score;
      const near = Math.max(score(at.across / 2, 0), score(-at.across / 2, 0), score(0, at.down / 2), score(0, -at.down / 2));
      assert.ok(score(0, 0) > near, `${JSON.stringify(options)} turned ${orientation}: ${score(0, 0)}, and ${near} half a pixel off`);
    }
  }
});

test('one of the points tried is where a smart crop went', async () => {
  const { read, image } = await open(input);
  const options = { width: 300, height: 120, position: 'smart' };
  const ours = await pixels(sharp(engine.thumbnail(input, { ...options, format: 'png' })));
  const wanted = await sharp(ours.data, { raw: ours.info }).ensureAlpha().raw().toBuffer();
  const tried = smartPoints(image, options).map(point => {
    const data = shrink(read, image, place(image, { w: 300, h: 120 }, options, point));
    return { data, far: distance(wanted, data) };
  });
  const best = tried.reduce((a, b) => a.far < b.far ? a : b);
  const { score } = compare(opaque(best.data, 300, 120), ours);
  assert.ok(score > 85, `${score}`);
});

test('a crop box shows the same as cutting it out with sharp first', async () => {
  const box = { left: 120, top: 80, width: 200, height: 160 };
  const upright = await sharp(input).autoOrient().toColourspace('srgb').png().toBuffer();
  const { width: W, height: H } = await sharp(upright).metadata();
  const crop = { left: box.left / W, top: box.top / H, width: box.width / W, height: box.height / H };
  const whole = await sharp(upright).extract(box).png().toBuffer();
  const files = [];
  for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
    // Undoing 6 is applying 8, and the other way round. Every other orientation undoes itself.
    const tagged = await sharp(upright).withMetadata({ orientation: { 6: 8, 8: 6 }[orientation] ?? orientation }).png().toBuffer();
    const stored = await sharp(tagged).autoOrient().png().toBuffer();
    for (const progressive of [false, true]) files.push([`jpeg ${orientation} ${progressive}`, await sharp(stored).withMetadata({ orientation }).jpeg({ quality: 100, progressive, chromaSubsampling: '4:4:4' }).toBuffer()]);
  }
  files.push(['png', upright], ['interlaced png', await sharp(upright).png({ progressive: true }).toBuffer()]);
  files.push(['webp', await sharp(upright).webp({ quality: 100 }).toBuffer()], ['lossless webp', await sharp(upright).webp({ lossless: true }).toBuffer()]);
  const options = { width: 60, height: 60, format: 'png' };
  const expected = await pixels(sharp(engine.thumbnail(whole, options)));
  const shifted = await pixels(sharp(engine.thumbnail(await sharp(upright).extract({ ...box, left: box.left + 3 }).png().toBuffer(), options)));
  const least = compare(expected, shifted).score;
  for (const [name, bytes] of files) {
    const ours = await pixels(sharp(engine.thumbnail(bytes, { ...options, crop })));
    const { score } = compare(expected, ours);
    assert.ok(score > 85 && score > least, `${name}: ${score}, and ${least} for a box three pixels off`);
  }
});

test('an enlarged image or crop lines up with what sharp makes', async () => {
  // Scores at this size are low for fine noise and red edges, so what matters is that no other place fits better.
  const box = { left: 180, top: 200, width: 90, height: 90 };
  const cut = (left, top) => sharp(input).extract({ ...box, left: box.left + left, top: box.top + top }).png().toBuffer();
  const larger = async (left, top) => pixels(sharp(await cut(left, top)).resize(400, 400, { kernel: 'lanczos3' }));
  const crop = { left: box.left / 450, top: box.top / 600, width: box.width / 450, height: box.height / 600 };
  for (const [name, bytes, rest] of [['whole', await cut(0, 0), {}], ['crop', input, { crop }]]) {
    const ours = await pixels(sharp(engine.thumbnail(bytes, { width: 400, height: 400, enlarge: true, format: 'png', ...rest })));
    const score = async (x, y) => compare(await larger(x, y), ours).score;
    const here = await score(0, 0);
    const near = Math.max(await score(1, 0), await score(-1, 0), await score(0, 1), await score(0, -1));
    assert.ok(here > 50 && here > near + 5, `${name}: ${here}, and ${near} a pixel off`);
  }
});

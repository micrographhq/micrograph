// How an output looks next to a careful resize of the same file by sharp. Shared by the quality check and the tests.
import sharp from 'sharp';
import { ssimulacra2 } from './ssimulacra2.mjs';

const PATCH = { width: 320, height: 240 };

/** 8-bit sRGB pixels, `{ data, info }`. */
export const pixels = image => image.removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });

/** Four patches, one from the middle of each quarter, side by side. An image too small for that comes back whole. */
export function sample({ data, info: { width, height } }) {
  const w = PATCH.width, h = PATCH.height;
  if (width < 2 * w || height < 2 * h) return { data, info: { width, height, channels: 3 } };
  const out = Buffer.alloc(w * h * 12);
  for (let y = 0; y < 2 * h; y++) {
    const top = Math.floor(height * (y < h ? 0.25 : 0.75) - h / 2) + y % h;
    for (const [half, middle] of [0.25, 0.75].entries()) {
      const from = (top * width + Math.floor(width * middle - w / 2)) * 3;
      data.copy(out, (y * 2 + half) * w * 3, from, from + w * 3);
    }
  }
  return { data: out, info: { width: 2 * w, height: 2 * h, channels: 3 } };
}

/** The same resize by sharp, without its shortcuts. */
export const careful = (bytes, width, height = width, options) =>
  pixels(sharp(bytes, { failOn: 'none' }).autoOrient().resize(width, height, { fit: 'inside', fastShrinkOnLoad: false, ...options }));

const luma = data => Float32Array.from({ length: data.length / 3 }, (_, i) =>
  0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2]);

/**
 * The share of the expected image's finest detail that an output still has: 1 is all of it, and less is softer.
 * Noise and compression marks do not count as detail, since they do not line up with the expected image.
 */
export function detail(expected, actual, width, height) {
  const a = luma(expected), b = luma(actual);
  const edge = (plane, i) => 4 * plane[i] - plane[i - 1] - plane[i + 1] - plane[i - width] - plane[i + width];
  let kept = 0, all = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x, wanted = edge(a, i);
      kept += wanted * edge(b, i);
      all += wanted ** 2;
    }
  }
  return all ? kept / all : 1;
}

/** `{ score, detail }` of two sets of pixels, which must have the same size. */
export function compare(expected, actual) {
  const { width, height } = expected.info;
  if (actual.info.width !== width || actual.info.height !== height) {
    throw new Error(`The output is ${actual.info.width}x${actual.info.height}, not ${width}x${height}`);
  }
  return {
    score: ssimulacra2(expected.data, actual.data, width, height),
    detail: detail(expected.data, actual.data, width, height),
  };
}

/** Where a smart crop's middle lies along the side it cuts, from 0 to 1, to about 0.02. */
export async function smartFocus(engine, bytes, width, height) {
  const { autoOrient: upright } = await sharp(bytes).metadata();
  const shape = width / height * upright.height / upright.width;
  const across = shape < 1;
  const half = Math.min(shape, 1 / shape) / 2; // of the part it keeps
  const places = Array.from({ length: 51 }, (_, i) => half + (1 - 2 * half) * i / 50);
  const box = { width, height, format: 'png' };
  const [smart, ...others] = await Promise.all(engine.variants(bytes, [
    { ...box, position: 'smart' }, ...places.map(at => ({ ...box, position: across ? [at, 0.5] : [0.5, at] })),
  ]).map(file => pixels(sharp(file))));
  const distance = others.map(({ data }) => data.reduce((sum, v, i) => sum + Math.abs(v - smart.data[i]), 0));
  return places[distance.indexOf(Math.min(...distance))];
}

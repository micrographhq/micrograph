import sharp from 'sharp';

const raw = (bytes) => sharp(bytes).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });

/** Peak signal-to-noise ratio of two encoded images, in decibels. */
export async function psnr(first, second) {
  const [a, b] = await Promise.all([raw(first), raw(second)]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) {
    throw new Error(`size ${a.info.width}x${a.info.height}, not ${b.info.width}x${b.info.height}`);
  }
  let error = 0;
  for (let i = 0; i < a.data.length; i++) error += (a.data[i] - b.data[i]) ** 2;
  return 10 * Math.log10(65025 * a.data.length / (error || 1));
}

/** The same resize by sharp, without its shortcuts. */
export const reference = (bytes, size) => sharp(bytes, { failOn: 'none', limitInputPixels: false }).rotate()
  .resize(size, size, { fit: 'inside', withoutEnlargement: true, fastShrinkOnLoad: false })
  .toColourspace('srgb').jpeg({ quality: 95 }).toBuffer();

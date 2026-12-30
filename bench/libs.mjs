// Benchmark resizers. make(name, options) defaults to an 800 x 800 inside JPEG.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const SIZE = 800;

function fit(width, height, targetWidth = SIZE, targetHeight = SIZE) {
  const scale = Math.min(1, targetWidth / width, targetHeight / height);
  return [Math.round(width * scale), Math.round(height * scale)];
}

const libraries = {
  // micrograph-200 is the same with `margin: 200`.
  async micrograph(margin = '100', { width = SIZE, height = SIZE, fit = 'inside', format = 'jpeg' } = {}) {
    const { load } = await import('../micrograph.mjs');
    const engine = await load(fs.readFileSync('micrograph.wasm'));
    const resize = (bytes, quality) => engine.thumbnail(bytes, { width, height, fit, format, quality, margin: Number(margin) });
    resize.mem = () => engine.memoryBytes;
    return resize;
  },

  async native(_, { width = SIZE, height = SIZE, fit = 'inside', format = 'jpeg' } = {}) {
    const { thumbnail } = createRequire(import.meta.url)('../out/micrograph-bench.node');
    return (bytes, quality) => thumbnail(bytes, width, height, quality, fit === 'cover', ['jpeg', 'webp', 'png'].indexOf(format));
  },

  // jsquash-default keeps the encoder's own settings, and jsquash-magic shrinks with magicKernel.
  async jsquash(variant, { width = SIZE, height = SIZE, fit: mode = 'inside' } = {}) {
    globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
    const [decoder, encoder, resizer] = await Promise.all([
      import('@jsquash/jpeg/decode.js'), import('@jsquash/jpeg/encode.js'), import('@jsquash/resize'),
    ]);
    const compile = (path) => new WebAssembly.Module(fs.readFileSync('node_modules/@jsquash/' + path));
    await decoder.init(compile('jpeg/codec/dec/mozjpeg_dec.wasm'));
    await encoder.init(compile('jpeg/codec/enc/mozjpeg_enc.wasm'));
    await resizer.initMagicKernel(compile('resize/lib/magic-kernel/pkg/jsquash_magic_kernel_bg.wasm'));
    await resizer.initResize(compile('resize/lib/resize/pkg/squoosh_resize_bg.wasm'));
    const plain = variant === 'default' ? {} : { progressive: false, baseline: true, optimize_coding: false, quant_table: 0 };
    const method = variant === 'magic' ? 'magicKernel' : 'lanczos3';
    const prepare = async bytes => {
      const photo = await decoder.default(bytes, { preserveOrientation: true });
      const [targetWidth, targetHeight] = mode === 'cover' ? [width, height] : fit(photo.width, photo.height, width, height);
      let input = photo;
      if (mode === 'cover') {
        const cropWidth = Math.min(photo.width, Math.round(photo.height * width / height));
        const cropHeight = Math.min(photo.height, Math.round(photo.width * height / width));
        const left = Math.floor((photo.width - cropWidth) / 2), top = Math.floor((photo.height - cropHeight) / 2);
        const data = new Uint8ClampedArray(cropWidth * cropHeight * 4);
        for (let y = 0; y < cropHeight; y++) {
          const from = ((top + y) * photo.width + left) * 4;
          data.set(photo.data.subarray(from, from + cropWidth * 4), y * cropWidth * 4);
        }
        input = new ImageData(data, cropWidth, cropHeight);
      }
      const small = await resizer.default(input, { width: targetWidth, height: targetHeight, method, premultiply: false, linearRGB: false, fitMethod: 'stretch' });
      return async quality => new Uint8Array(await encoder.default(small, { quality, ...plain }));
    };
    const resize = async (bytes, quality) => (await prepare(bytes))(quality);
    resize.prepare = prepare;
    return resize;
  },

  async wasm(_, { width = SIZE, height = SIZE, fit = 'inside', format = 'jpeg' } = {}) { // wasm-vips
    const vips = await createRequire(import.meta.url)('wasm-vips')({ dynamicLibraries: [] });
    vips.concurrency(1);
    vips.Cache.max(0);
    return (bytes, quality) => {
      const image = vips.Image.thumbnailBuffer(bytes, width, { height, size: 'down', ...(fit === 'cover' ? { crop: 'centre' } : {}) });
      // Without keep, wasm-vips copies the camera's metadata into the result, which the others drop.
      const save = { Q: quality, keep: 'icc' };
      const result = format === 'webp' ? image.webpsaveBuffer(save) : image.jpegsaveBuffer(save);
      image.delete();
      return result;
    };
  },

  async photon() {
    const { PhotonImage, resize } = await import('@silvia-odwyer/photon-node');
    return (bytes, quality) => {
      const photo = PhotonImage.new_from_byteslice(bytes);
      const small = resize(photo, ...fit(photo.get_width(), photo.get_height()), 5);
      const result = small.get_bytes_jpeg(quality);
      photo.free();
      small.free();
      return result;
    };
  },

  // sharp-full decodes the whole photo first, and sharp-mozjpeg makes smaller files.
  async sharp(variant, { width = SIZE, height = SIZE, fit = 'inside', format = 'jpeg' } = {}) {
    const { default: sharp } = await import('sharp');
    sharp.cache(false);
    sharp.concurrency(Number(process.env.SHARP_THREADS ?? 1)); // 0 is one for each core
    return (bytes, quality) => {
      const image = sharp(bytes, { failOn: 'none' }).rotate().resize(width, height, { fit, withoutEnlargement: true, fastShrinkOnLoad: variant !== 'full' });
      return (format === 'webp' ? image.webp({ quality }) : image.jpeg({ quality, mozjpeg: variant === 'mozjpeg' })).toBuffer();
    };
  },
};

export function make(name, options) {
  const [library, variant] = name.split('-');
  if (!Object.hasOwn(libraries, library)) throw new Error('Unknown library: ' + name);
  return libraries[library](variant, options);
}

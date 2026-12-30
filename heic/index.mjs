import { isHeic, malformed, readHeic, unsupported } from './container.mjs';
import { codecName, isPlain, plainConfig } from './stream.mjs';
import { emptyPng, openPng, storedAt } from './png.mjs';

export { isHeic };

// As many as the engine takes.
const MAX_PIXELS = 100_000_000;
// How many tiles wait for the decoder at once.
const WAITING = 8;
// Red and blue's share of brightness, by the matrix's number in the file. The rest are taken for BT.601, as other readers do.
const WEIGHTS = { 1: [0.2126, 0.0722], 9: [0.2627, 0.0593] };

/** The main image and what a decoder needs to know, or an error if it is a kind not read here. */
function open(input) {
  if (!(input instanceof Uint8Array)) throw new TypeError('expected Uint8Array');
  const image = readHeic(input), { colour, config, crop, profile } = image;
  if (!isPlain(config)) throw unsupported();
  // Without a profile the PNG would pass for sRGB, so its colours have to be near that.
  if (!profile && colour && (colour.primaries > 7 || [16, 18].includes(colour.transfer))) throw unsupported();
  if (crop.width * crop.height > MAX_PIXELS) throw new Error('image too large');
  const stream = plainConfig(config);
  return {
    ...image, colour: colour ?? stream,
    settings: { codec: codecName(config), codedWidth: image.tileWidth, codedHeight: image.tileHeight, description: stream.config },
  };
}

const canPlay = async settings => typeof VideoDecoder === 'function' && (await VideoDecoder.isConfigSupported(settings)).supported === true;

/** Whether this browser, on this device, has a decoder for a HEIC image. */
export async function canDecode(input) {
  try {
    return await canPlay(open(input).settings);
  } catch {
    return false;
  }
}

/** Decodes every tile and passes each to `take`, one at a time, with its index. */
async function decode({ settings, tiles }, take) {
  let failure, count = 0, taken = Promise.resolve(), wake = () => {};
  const fail = error => {
    failure ??= error;
    wake();
  };
  const decoder = new VideoDecoder({
    output(frame) {
      count++;
      // Decoders have few frames to spare, so each is given back before the next is read.
      taken = taken.then(() => failure ? undefined : take(frame.timestamp, frame)).catch(fail).finally(() => frame.close());
    },
    error: fail,
  });
  try {
    decoder.ondequeue = () => wake();
    decoder.configure(settings);
    for (const [timestamp, data] of tiles.entries()) {
      decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp, data }));
      // Tabs in the background get few timers, so one is only there in case the event never comes.
      while (!failure && decoder.decodeQueueSize > WAITING) {
        let timer;
        await new Promise(done => {
          wake = done;
          timer = setTimeout(done, 100);
        });
        clearTimeout(timer);
      }
      if (failure) break;
    }
    if (!failure) await decoder.flush();
  } catch (error) {
    fail(error);
  } finally {
    await taken;
    if (decoder.state !== 'closed') decoder.close();
  }
  if (!failure && count !== tiles.length) fail(malformed());
  if (failure) throw failure.message === 'unsupported image' ? failure : new Error('malformed image', { cause: failure });
}

/**
 * What turns samples into RGB, in 16.16 but the first: what is taken off brightness and what it is multiplied by, cr's
 * share of red, cb's and cr's of green, and cb's of blue.
 */
function factors({ matrix, full }) {
  const [r, b] = WEIGHTS[matrix] ?? [0.299, 0.114], g = 1 - r - b;
  // Limited range keeps brightness from 16 to 235 and colour from 16 to 240.
  const wide = full === false ? 255 / 224 : 1, light = full === false ? 255 / 219 : 1;
  const shares = [light, 2 * (1 - r) * wide, 2 * b * (1 - b) / g * wide, 2 * r * (1 - r) / g * wide, 2 * (1 - b) * wide];
  return [full === false ? 16 : 0, ...shares.map(n => Math.round(n * 65536))];
}

/** Reads a tile's samples from a frame, and says where its planes are and how far apart two samples of a colour are. */
function sampler({ tileWidth, tileHeight }) {
  let samples;
  return async frame => {
    const { format, visibleRect: rect } = frame;
    if (format !== 'NV12' && format !== 'I420') throw unsupported();
    if (rect.width < tileWidth || rect.height < tileHeight) throw malformed();
    const size = frame.allocationSize({ rect });
    if (samples?.length !== size) samples = new Uint8Array(size);
    const planes = await frame.copyTo(samples, { rect });
    const [y, cb] = planes, step = format === 'NV12' ? 2 : 1;
    return { samples, y, cb, cr: step === 2 ? { offset: cb.offset + 1, stride: cb.stride } : planes[2], step };
  };
}

/** Writes tiles as RGB into a PNG whose rows start at `start`. */
function painter(image, { out, start }) {
  const { colour, columns, crop, tileWidth, tileHeight } = image, read = sampler(image);
  const [base, light, crRed, cbGreen, crGreen, cbBlue] = factors(colour);
  const rowSize = crop.width * 3 + 1;

  return async (index, frame) => {
    const { samples, y, cb, cr, step } = await read(frame);
    // Where the tile goes in the image, and the part of it that stays.
    const left = index % columns * tileWidth - crop.left, top = Math.floor(index / columns) * tileHeight - crop.top;
    const x0 = Math.max(0, -left), x1 = Math.min(tileWidth, crop.width - left);
    const y0 = Math.max(0, -top), y1 = Math.min(tileHeight, crop.height - top);
    if (x0 >= x1) return;
    for (let row = y0; row < y1; row++) {
      const yAt = y.offset + row * y.stride, cbAt = cb.offset + (row >> 1) * cb.stride, crAt = cr.offset + (row >> 1) * cr.stride;
      const n = (top + row) * rowSize + 1 + (left + x0) * 3;
      let at = start + storedAt(n), room = 65535 - n % 65535;
      for (let x = x0; x < x1; x++) {
        const l = (samples[yAt + x] - base) * light + 32768, u = samples[cbAt + (x >> 1) * step] - 128, v = samples[crAt + (x >> 1) * step] - 128;
        let red = l + crRed * v >> 16, green = l - cbGreen * u - crGreen * v >> 16, blue = l + cbBlue * u >> 16;
        red = red < 0 ? 0 : red > 255 ? 255 : red;
        green = green < 0 ? 0 : green > 255 ? 255 : green;
        blue = blue < 0 ? 0 : blue > 255 ? 255 : blue;
        if (room > 3) {
          out[at] = red;
          out[at + 1] = green;
          out[at + 2] = blue;
          at += 3;
          room -= 3;
        } else {
          // Skips the header between two stored blocks.
          for (const value of [red, green, blue]) {
            out[at++] = value;
            if (--room === 0) {
              at += 5;
              room = 65535;
            }
          }
        }
      }
    }
  };
}

/** HEIC bytes in, an uncompressed PNG of every pixel out, with the same colour profile and orientation. */
export async function heicToPng(input) {
  return toPng(open(input));
}

async function toPng(image) {
  if (!await canPlay(image.settings)) throw new Error('no HEIC decoder');
  const png = openPng(image.crop.width, image.crop.height, image.orientation, image.profile);
  await decode(image, painter(image, png));
  png.close();
  return png.out;
}

/** Passes tiles to the engine, a row of them at a time. */
function writer(image, work) {
  const { columns, crop, tileWidth, tileHeight } = image, read = sampler(image);
  const stride = columns * tileWidth + (columns * tileWidth & 1), waiting = new Map();
  let next = 0, spare;

  return async (index, frame) => {
    const { samples, y, cb, cr, step } = await read(frame);
    const row = Math.floor(index / columns), left = index % columns * tileWidth;
    if (!waiting.has(row)) {
      waiting.set(row, spare ?? { luma: new Uint8Array(stride * tileHeight), pairs: new Uint8Array(stride * (tileHeight + 1 >> 1)) });
      waiting.get(row).missing = columns;
      spare = undefined;
    }
    const { luma, pairs } = waiting.get(row), width = tileWidth + (tileWidth & 1);
    for (let i = 0; i < tileHeight; i++) luma.set(samples.subarray(y.offset + i * y.stride, y.offset + i * y.stride + tileWidth), i * stride + left);
    for (let i = 0; i < tileHeight + 1 >> 1; i++) {
      const from = cb.offset + i * cb.stride, to = i * stride + left;
      if (step === 2) pairs.set(samples.subarray(from, from + width), to);
      else for (let x = 0, other = cr.offset + i * cr.stride; x < width >> 1; x++) {
        pairs[to + x * 2] = samples[from + x];
        pairs[to + x * 2 + 1] = samples[other + x];
      }
    }
    waiting.get(row).missing--;
    // Decoders give tiles in order, but if one doesn't, its rows wait for those above.
    for (let full; (full = waiting.get(next))?.missing === 0; next++) {
      const top = Math.max(0, crop.top - next * tileHeight), rows = Math.min(tileHeight, crop.top + crop.height - next * tileHeight) - top;
      if (rows > 0) work.write({ luma: full.luma, pairs: full.pairs, stride, left: crop.left, top, rows });
      waiting.delete(next);
      spare = full;
    }
  };
}

// Where the engine keeps `samples`, which only this package uses.
const INTERNAL = Symbol.for('micrograph.internal');

/**
 * HEIC bytes in, a JPEG out, upright and with the same colour profile. The engine makes it, and takes the options of
 * `engine.thumbnail` but for the format. Without a size the image keeps its own, up to the engine's limit of 4096 pixels.
 */
export async function heicToJpeg(input, engine, options = {}) {
  const internal = engine?.[INTERNAL];
  if (!internal) throw new TypeError('expected an engine from @micrograph/core');
  if (![undefined, 'jpeg'].includes(options.format)) throw new RangeError('heicToJpeg only makes a jpeg; use heicToPng for other formats');
  if ([options.size, options.width, options.height].every(side => side === undefined)) options = { ...options, size: 4096 };
  const image = open(input), { width, height } = image.crop;
  // Pairs of colours would not line up from one tile to the next.
  if (image.tiles.length > 1 && (image.tileWidth & 1 || image.tileHeight & 1)) {
    return engine.thumbnail(await toPng(image), options);
  }
  if (!await canPlay(image.settings)) throw new Error('no HEIC decoder');
  const work = internal.samples(emptyPng(width, height, image.orientation, image.profile), factors(image.colour), options);
  try {
    for (;;) {
      await decode(image, writer(image, work));
      const file = work.finish();
      if (file) return file;
    }
  } finally {
    work.close();
  }
}

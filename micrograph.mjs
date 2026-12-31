// Works anywhere WebAssembly does: pass the .wasm bytes or a compiled WebAssembly.Module.
// index.mjs says which of this is public. The rest is for the other packages, by way of @micrograph/core/internal.
const ERR = { '-1': 'unsupported image', '-2': 'malformed image', '-3': 'image too large', '-4': 'output buffer too small' };
const FULL = -4;
// A smart crop would keep too much of the image while it looks for its point.
const POINT_FIRST = -5;
const MAX_EDGE = 4096;
const FORMATS = ['jpeg', 'webp', 'png'];
const PREVIEW = 3;
const PIXELS = 5;
// A 64-pixel preview, which a BlurHash is made from.
const HASH_PLAN = [64, 64, 0, 0.5, 0.5, 80, 100, PREVIEW, 0, 0, 1, 1];
// Where an engine keeps what only our own packages and site use. Registered, so that they need not import it.
const INTERNAL = Symbol.for('micrograph.internal');
// Only a smart crop's point, as two numbers.
const POINT = 4;
// All of the image, as the left, top, width and height of the part to use.
const WHOLE = [0, 0, 1, 1];
// The numbers for one request, and the bytes they take with the length of its file.
const NUMBERS = 12;
const REQUEST = NUMBERS * 8 + 4;
// What one decode may produce at most, so that the results' working memory stays bounded.
const SHARED_PIXELS = 12 << 20;
const SHARED_FILES = 64;
// Room for the files of one decode, by the most they are expected to need, and what is set aside for them at once.
const SHARED_ROOM = 128 << 20;
const RESERVED = 32 << 20;
// How much of a PNG's image data is copied in at once, and an IDAT chunk with nothing in it.
const PIECE = 65536;
const NO_DATA = [0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, 0x35, 0xaf, 0x06, 0x1e];
const POINTS = {
  'top-left': [0, 0], top: [0.5, 0], 'top-right': [1, 0],
  left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5],
  'bottom-left': [0, 1], bottom: [0.5, 1], 'bottom-right': [1, 1],
};

/** The [x, y] point to centre a crop on, from one of the names above or a point from 0 to 1. Null if it is neither. Always a new array. */
export function cropPoint(position) {
  if (typeof position === 'string') return Object.hasOwn(POINTS, position) ? [...POINTS[position]] : null;
  if (!Array.isArray(position) || position.length !== 2) return null;
  // Spread first, since `every` skips the gaps in a sparse array.
  const point = [...position];
  return point.every(n => typeof n === 'number' && n >= 0 && n <= 1) ? point : null;
}

/** The left, top, width and height of the part of an image to use. Null unless it is inside the image, from 0 to 1. */
function cropPart(crop) {
  if (crop === undefined) return WHOLE;
  if (crop === null || typeof crop !== 'object') return null;
  const { left, top, width, height } = crop;
  const inside = (from, share) => Number.isFinite(from) && Number.isFinite(share) && from >= 0 && share > 0 && from + share <= 1 + 1e-9;
  return inside(left, width) && inside(top, height) ? [left, top, width, height] : null;
}

/**
 * Frees the memory of images you have finished with now, not whenever garbage is next collected. They are empty
 * afterwards. Leaves alone bytes that share a larger buffer, and does nothing where the platform can't free early.
 */
export function release(...images) {
  for (const { buffer, byteLength } of images) {
    if (byteLength && byteLength === buffer.byteLength) buffer.transfer?.(0);
  }
}

/** Where the IDAT chunks of a PNG start and end. Nothing for another format, or a file too damaged to tell. */
function imageData(input) {
  if (input[0] !== 0x89) return;
  const view = new DataView(input.buffer, input.byteOffset, input.length);
  let start, at = 8;
  while (at + 8 <= input.length) {
    const isData = view.getUint32(at + 4) === 0x49444154;
    if (start !== undefined && !isData) break;
    if (isData) start ??= at;
    at += 12 + view.getUint32(at);
  }
  if (start !== undefined && at <= input.length) return { start, end: at };
}

export async function load(source, { maxRasterPixels = Infinity, maxEstimatedBytes = Infinity } = {}) {
  if (maxRasterPixels !== Infinity && (!Number.isSafeInteger(maxRasterPixels) || maxRasterPixels < 1)) {
    throw new RangeError('maxRasterPixels must be a positive integer');
  }
  if (maxEstimatedBytes !== Infinity && (!Number.isSafeInteger(maxEstimatedBytes) || maxEstimatedBytes < 0)) {
    throw new RangeError('maxEstimatedBytes must be a non-negative safe integer or Infinity');
  }
  const budgeted = maxEstimatedBytes !== Infinity || maxRasterPixels !== Infinity;
  const r = await WebAssembly.instantiate(source, {});
  const e = (r.instance ?? r).exports;
  e.__wasm_call_ctors?.();
  function check(n) {
    if (n < 0) throw new Error(ERR[n] ?? 'error ' + n);
    return n;
  }

  function allocate(length) {
    const p = e.blood_alloc(length, 16) >>> 0;
    if (!p) throw new Error('out of memory');
    return p;
  }

  /** Sets aside places of these sizes for the length of one call. */
  function borrow(sizes, use) {
    const places = [];
    try {
      for (const size of sizes) places.push(allocate(size));
      return use(...places);
    } finally {
      for (const [i, p] of places.entries()) e.blood_free(p, sizes[i]);
    }
  }

  /** Copies in a whole file, or a PNG without its image data, which `tryAt` then feeds to the engine in pieces. */
  function copyIn(input) {
    const data = imageData(input);
    const length = data ? input.length - (data.end - data.start) + NO_DATA.length : input.length;
    const p = allocate(length);
    const copy = new Uint8Array(e.memory.buffer, p, length);
    if (data) {
      copy.set(input.subarray(0, data.start));
      copy.set(NO_DATA, data.start);
      copy.set(input.subarray(data.end), data.start + NO_DATA.length);
    } else copy.set(input);
    return { input, data, p, length };
  }

  function inspectAt({ p, length }) {
    return borrow([24], info => {
      check(e.thumb_inspect(p, length, info, 6));
      const [width, height, orientation, alpha, progressive, whole] = new Uint32Array(e.memory.buffer, info, 6);
      const first = new Uint8Array(e.memory.buffer, p, 1)[0];
      const format = first === 0xff ? 'jpeg' : first === 0x89 ? 'png' : first === 0x47 ? 'gif' : 'webp';
      return { format, width, height, orientation, hasAlpha: !!alpha, progressive: !!progressive, fullRaster: !!whole };
    });
  }

  /** Several results from one image, which is decoded once for as many of them as fit in memory. */
  function variants(input, requests) {
    if (!(input instanceof Uint8Array) || !Array.isArray(requests)) throw new TypeError('expected bytes and an array of options');
    // Requests for the same file share one plan. A PNG has no quality.
    const unique = new Map();
    const wanted = requests.map(options => {
      const components = options?.format === 'blurhash' ? hashOptions(options) : undefined;
      // It is always of the whole image, so a size or crop beside it would be ignored.
      const extra = components && Object.keys(options).find(name => !['format', 'componentsX', 'componentsY'].includes(name));
      if (extra) throw new RangeError(`${extra} can't go with format: 'blurhash'`);
      const one = components ? HASH_PLAN : plan(input, options);
      const key = one.map((n, i) => i === 5 && one[7] === 2 ? 0 : n).join();
      if (!unique.has(key)) unique.set(key, { one, file: undefined });
      return { result: unique.get(key), components };
    });
    const jobs = [...unique.values()];
    if (jobs.length) {
      const file = copyIn(input);
      try {
        makeAll(file, jobs);
      } finally {
        e.blood_free(file.p, file.length);
      }
    }
    // Each request gets bytes of its own.
    const seen = new Set();
    return wanted.map(({ result, components }) => {
      if (components) return encodeBlurhash(result.file, ...components);
      if (seen.has(result)) return result.file.slice();
      seen.add(result);
      return result.file;
    });
  }

  /** Sets `file` on each of `results`, from as few decodes as fit in memory. */
  function makeAll(file, results) {
    const decode = (plans, batch) => makeAt(file, plans, undefined, batch);
    // Budgets are for one result at a time.
    if (results.length < 2 || budgeted) {
      if (budgeted) findPoints(results.map(({ one }) => one), decode);
      for (const result of results) [result.file] = decode([result.one]);
      return;
    }
    const sizes = results.map(({ one }) => pixelsOf(file, one));
    // Results that differ only in quality and format go together, since the engine resizes once for all of them.
    const waiting = results.map((result, index) => ({ result, index, pixels: sizes[index], key: result.one.filter((_, i) => i !== 5 && i !== 7).join() }))
      .sort((a, b) => a.pixels - b.pixels || (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index));
    let most = SHARED_FILES, limit = SHARED_ROOM, careful = false;
    while (waiting.length) {
      let count = 0, total = 0, bytes = 0;
      for (const { result, key, pixels } of waiting) {
        const more = key === waiting[count - 1]?.key ? 0 : pixels;
        const space = room(result.one, pixels, careful);
        if (count && (total + more > SHARED_PIXELS || bytes + space > limit || count === most)) break;
        total += more;
        bytes += space;
        count++;
      }
      // Several decodes look for the points of smart crops only once.
      if (careful || count < waiting.length) findPoints(waiting.map(({ result }) => result.one), decode);
      const batch = waiting.slice(0, count);
      const files = decode(batch.map(({ result }) => result.one), batch);
      for (const [i, { result }] of waiting.splice(0, files.length).entries()) result.file = files[i];
      if (files.length < count) {
        // They came out too big. Keep those that fit, and give the rest all the room they could need.
        careful = true;
        limit = RESERVED;
        if (!files.length) most = 1;
      }
    }
  }

  return {
    /** A result for each of `requests`, in order: an image, or a string for `{ format: 'blurhash' }`. */
    variants,
    blurhash(input, options) {
      if (!(input instanceof Uint8Array)) throw new TypeError('expected JPEG, WebP, PNG or GIF bytes as Uint8Array');
      const components = hashOptions(options);
      return encodeBlurhash(make(input, [HASH_PLAN])[0], ...components);
    },
    inspect(input) {
      if (!(input instanceof Uint8Array)) throw new TypeError('expected Uint8Array');
      const file = copyIn(input);
      try {
        return inspectAt(file);
      } finally {
        e.blood_free(file.p, file.length);
      }
    },
    /** What the engine's memory takes now. It grows for large images and never shrinks. */
    get memoryBytes() { return e.memory.buffer.byteLength; },
    /**
     * JPEG, WebP, PNG or GIF bytes in, upright bytes out in `format` ('jpeg', 'webp' or 'png').
     * `size` fits the image inside a square. `width` and `height` together crop it to fill that box, or fit it
     * inside with `fit: 'inside'`. `position` says which part a crop keeps.
     * `crop` cuts out a part of the upright image first, and the rest then works as if that were the image.
     * A smaller image is not enlarged without `enlarge`. Either one alone keeps the image's shape. All are CSS pixels, at `dpr` device pixels each.
     */
    thumbnail(input, options) {
      return make(input, [plan(input, options)])[0];
    },
    [INTERNAL]: {
      moderationPixels(input) {
        return make(input, [[448, 448, 0, 0.5, 0.5, 80, 100, PIXELS, ...WHOLE]])[0];
      },
      /**
       * A result from an image whose pixels you have as 8-bit 4:2:0 samples, as video decoders give them. `head` is a PNG of
       * the whole image's size in 8-bit RGB, with its profile and orientation but no image data. `factors` turn samples into
       * RGB, in 16.16 but the first: what is taken off brightness and what it is multiplied by, the second colour's share of
       * red, the first and second's of green, and the first's of blue. Always call `close` at the end.
       */
      samples(head, factors, options) { return fromSamples(head, factors, plan(head, options)); },
      measure(input, options) {
        const timing = {};
        const [bytes] = make(input, [plan(input, options)], timing);
        return { bytes, bloodMs: timing.bloodMs };
      },
    },
  };

  /** How many components a BlurHash has, across and down. */
  function hashOptions({ componentsX = 4, componentsY = 3 } = {}) {
    for (const n of [componentsX, componentsY]) {
      if (!Number.isInteger(n) || n < 1 || n > 9) throw new RangeError('BlurHash components must be 1..9');
    }
    return [componentsX, componentsY];
  }

  /** How many pixels a result has. */
  function pixelsOf({ p, length }, [w, h, cover, , , , , , ...part]) {
    return check(e.thumb_pixels(p, length, w, h, cover, ...part));
  }

  /**
   * The options as the engine takes them: width, height, cover, x, y, quality, margin and format, and then the left, top,
   * width and height of the part to use. A smart crop's x and y are -1.
   */
  function plan(input, { size, width, height, fit, position, crop, enlarge = false, dpr = 1, quality = 80, margin = 100, format = 'jpeg' } = {}) {
    if (!(input instanceof Uint8Array)) throw new TypeError('expected JPEG, WebP, PNG or GIF bytes as Uint8Array');
    const both = width !== undefined && height !== undefined;
    if (width === undefined && height === undefined) size = size === undefined ? 800 : size;
    else if (size !== undefined) throw new RangeError('pass either size, or width and height');
    if (fit !== undefined && fit !== 'cover' && fit !== 'inside') throw new RangeError("fit must be 'cover' or 'inside'");
    if (fit === 'cover' && !both) throw new RangeError("fit: 'cover' needs both width and height");
    if (!Number.isFinite(dpr) || dpr <= 0) throw new RangeError('dpr must be a positive number');
    const pixels = (name, value) => {
      if (!Number.isInteger(value) || value < 1 || value > MAX_EDGE) throw new RangeError(`${name} must be 1..${MAX_EDGE}`);
      const n = Math.round(value * dpr);
      if (n < 1 || n > MAX_EDGE) throw new RangeError(`${name} x dpr must be 1..${MAX_EDGE}`);
      return n;
    };
    const square = size === undefined ? MAX_EDGE : pixels('size', size);
    const w = width === undefined ? square : pixels('width', width);
    const h = height === undefined ? square : pixels('height', height);
    const cover = both && fit !== 'inside' ? 1 : 0;
    if (position !== undefined && !cover) throw new RangeError('position needs both width and height, and no fit but cover');
    const point = position === 'smart' ? [-1, -1] : cropPoint(position === undefined ? 'center' : position);
    if (!point) throw new RangeError("position must be 'smart', 'center', an edge such as 'top', a corner such as 'top-left', or [x, y] from 0 to 1");
    const part = cropPart(crop);
    if (!part) throw new RangeError('crop must be { left, top, width, height } inside the image, from 0 to 1');
    if (crop !== undefined && position === 'smart') throw new RangeError("position: 'smart' looks at the whole image, so it can't go with crop");
    if (typeof enlarge !== 'boolean') throw new RangeError('enlarge must be true or false');
    if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new RangeError('quality must be 1..100');
    if (!Number.isInteger(margin) || margin < 100 || margin > 200) throw new RangeError('margin must be 100..200');
    if (!FORMATS.includes(format)) throw new RangeError("format must be 'jpeg', 'webp' or 'png'");
    return [w, h, cover + (enlarge ? 2 : 0), ...point, quality, margin, FORMATS.indexOf(format), ...part];
  }

  /** Bytes to set aside for a file. Most need far less than the `careful` amount. */
  function room([, , , , , quality, , format], pixels, careful) {
    return format === POINT ? 16 : pixels * (format === 2 || format === PIXELS ? 5 : careful || quality > 90 || format === PREVIEW ? 3 : 1) + 65536;
  }

  /** Gives each smart crop in `plans` its point, from a decode of its own. */
  function findPoints(plans, decode) {
    const smart = plans.filter(([, , , x]) => x < 0);
    if (!smart.length) return;
    const found = decode(smart.map(one => [...one.slice(0, 7), POINT, ...WHOLE]));
    for (const [i, one] of smart.entries()) [one[3], one[4]] = new Float64Array(found[i].buffer);
  }

  /** The files for `plans`, from one decode. Of several, only the first ones if the rest do not fit. */
  function make(input, plans, timing) {
    if (budgeted) findPoints(plans.filter(([, , , , , , , format]) => format !== POINT), points => make(input, points, timing));
    const file = copyIn(input);
    try {
      return makeAt(file, plans, timing);
    } finally {
      e.blood_free(file.p, file.length);
    }
  }

  function makeAt(file, plans, timing, batch) {
    const files = tryAt(file, plans, timing, batch);
    if (files) return files;
    // The first try has given back its memory by now, so that this can use it again.
    findPoints(plans, points => makeAt(file, points, timing));
    return tryAt(file, plans, timing, batch);
  }

  /** The files for `plans`, or nothing if the points of smart crops have to be found first. */
  function tryAt(file, plans, timing, batch) {
    const { data, p, length } = file, alone = plans.length === 1;
    let cap = 0;
    for (const [i, one] of plans.entries()) {
      const pixels = batch?.[i].pixels ?? pixelsOf(file, one);
      cap += room(one, pixels, alone);
      checkBudget(file, pixels, one[7], cap + spare(file));
    }
    cap += spare(file);
    if (!alone) cap = Math.min(cap, RESERVED);
    return borrow([plans.length * REQUEST, cap], (t, o) => {
      new Float64Array(e.memory.buffer, t, plans.length * NUMBERS).set(plans.flat());
      const lengths = t + plans.length * NUMBERS * 8;
      const start = timing && performance.now();
      new Uint32Array(e.memory.buffer, lengths, plans.length).fill(0);
      const status = data ? makePiecewise(file, t, lengths, plans.length, o, cap)
        : e.thumb_make(p, length, t, plans.length * NUMBERS, lengths, plans.length, o, cap);
      if (timing) timing.bloodMs = (timing.bloodMs ?? 0) + (performance.now() - start);
      if (status === POINT_FIRST) return;
      if (alone || status !== FULL) check(status);
      let at = o;
      // The engine leaves the length of a file that did not fit at 0.
      return Array.from(new Uint32Array(e.memory.buffer, lengths, plans.length).filter(length => length), length => {
        const bytes = new Uint8Array(e.memory.buffer, at, length).slice();
        at += length;
        return bytes;
      });
    });
  }

  /** `thumb_make` for a PNG, copying its image data to the start of the output buffer a piece at a time. */
  function makePiecewise({ input, data: { start, end }, p, length }, t, lengths, count, o, cap) {
    let status = e.thumb_open(p, length, t, count * NUMBERS, o, 1);
    if (status < 0) return status;
    let handle = new BigUint64Array(e.memory.buffer, o, 1)[0];
    const most = Math.min(PIECE, cap);
    try {
      for (let at = start; at < end; at += status) {
        const piece = input.subarray(at, Math.min(end, at + most));
        new Uint8Array(e.memory.buffer, o, piece.length).set(piece);
        status = e.thumb_feed(handle, o, piece.length);
        if (status < 0) return status;
      }
      const last = handle;
      handle = undefined;
      return e.thumb_finish(last, lengths, count, o, cap);
    } finally {
      if (handle !== undefined) e.thumb_close(handle);
    }
  }

  /** Copies `list` in for the length of one call. */
  function lend(list, use) {
    return borrow(list.map(one => one.byteLength), (...places) => {
      for (const [i, { buffer, byteOffset, byteLength }] of list.entries()) {
        new Uint8Array(e.memory.buffer, places[i], byteLength).set(new Uint8Array(buffer, byteOffset, byteLength));
      }
      return use(...places);
    });
  }

  function fromSamples(head, factors, wanted) {
    if (!imageData(head)) throw new Error(ERR[-2]);
    // A smart crop looks for its point first where a budget or its size asks for that, and then needs the image again.
    let handle, cap, remaining, looking = budgeted && wanted[3] < 0;
    const close = () => {
      if (handle !== undefined) e.thumb_close(handle);
      handle = undefined;
    };
    const open = () => {
      const file = copyIn(head);
      try {
        borrow([NUMBERS * 8, 8], (t, h) => {
          for (;;) {
            const one = looking ? [...wanted.slice(0, 7), POINT, ...WHOLE] : wanted, pixels = pixelsOf(file, one);
            cap = room(one, pixels, true) + spare(file);
            remaining = checkBudget(file, pixels, one[7], cap);
            new Float64Array(e.memory.buffer, t, NUMBERS).set(one);
            const status = e.thumb_open(file.p, file.length, t, NUMBERS, h, 1);
            if (status === POINT_FIRST && !looking) {
              looking = true;
              continue;
            }
            check(status);
            [handle] = new BigUint64Array(e.memory.buffer, h, 1);
            return;
          }
        });
      } finally {
        e.blood_free(file.p, file.length);
      }
    };
    const given = [...factors], numbers = Int32Array.from(given);
    if (given.length !== 6 || !given.every((n, i) => n === numbers[i])) throw new RangeError('factors must be six 32-bit whole numbers');
    open();
    return {
      /**
       * The image's next `rows` rows. `luma` has their brightness and `pairs` both colours by turns, each with `stride`
       * bytes to a row. They start at column `left` and row `top` of these.
       */
      write({ luma, pairs, stride, left = 0, top = 0, rows }) {
        if (handle === undefined) throw new Error('already finished');
        const place = [stride, left, top, rows];
        if (!place.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff)) throw new Error(ERR[-2]);
        // The engine borrows these copies for one write, even when only a few rows are used.
        const buffers = [luma, pairs, Uint32Array.from(place), numbers];
        if (buffers.reduce((sum, b) => sum + b.byteLength, 0) > remaining) throw new RangeError('image exceeds the estimated memory budget');
        lend(buffers,
          (l, p, place, f) => check(e.thumb_samples(handle, l, luma.length, p, pairs.length, place, 4, f, numbers.length)));
      },
      /** The file, or nothing if every row has to be written once more, from the first. */
      finish() {
        if (handle === undefined) throw new Error('already finished');
        const bytes = borrow([cap, 4], (o, n) => {
          const last = handle;
          handle = undefined;
          check(e.thumb_finish(last, n, 1, o, cap));
          return new Uint8Array(e.memory.buffer, o, new Uint32Array(e.memory.buffer, n, 1)[0]).slice();
        });
        if (!looking) return bytes;
        [wanted[3], wanted[4]] = new Float64Array(bytes.buffer);
        looking = false;
        open();
      },
      close,
    };
  }

  /** Room for a colour profile. A PNG's is compressed, by 1032 times at most, and can grow to a megabyte. */
  function spare({ input, length }) {
    return Math.min(length, 4 << 20) + (input[0] === 0x89 ? Math.min(length * 1032, 1 << 20) : 0);
  }

  function checkBudget(file, pixels, format, cap) {
    if (!budgeted) return Infinity;
    const info = inspectAt(file);
    const source = info.width * info.height;
    if (info.fullRaster && source > maxRasterPixels) {
      throw new RangeError('image exceeds the full-raster pixel budget');
    }
    // Estimate both input copies, output reservation, planes and encoder scratch.
    // Whole rasters need four bytes per pixel. Progressive coefficient storage
    // varies with reduction level, so this is an admission estimate, not a cap.
    const decode = info.fullRaster ? 4 * source : info.progressive ? source : 0;
    const estimate = file.input.length + file.length + cap + decode + pixels * (format === 2 || format === PIXELS ? 18 : format === 1 ? 12 : 5);
    if (estimate > maxEstimatedBytes) throw new RangeError('image exceeds the estimated memory budget');
    return maxEstimatedBytes - estimate;
  }
}

const base83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
function digits(value, length) {
  let result = '';
  for (let i = length - 1; i >= 0; i--) result += base83[Math.floor(value / 83 ** i) % 83];
  return result;
}

function srgb(v) {
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
}

// BlurHash uses cosine coefficients in linear light and Base83 quantization.
let linear;
function encodeBlurhash(rgb, nx, ny) {
  const w = rgb[0], h = rgb[2];
  linear ??= Float64Array.from({ length: 256 }, (_, byte) => {
    const v = byte / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const pixels = new Float64Array(rgb.length - 4);
  for (let i = 0; i < pixels.length; i++) pixels[i] = linear[rgb[i + 4]];
  const cosX = new Float64Array(nx * w);
  for (let i = 0; i < nx; i++) {
    for (let x = 0; x < w; x++) cosX[i * w + x] = Math.cos(Math.PI * i * x / w);
  }
  const factors = [];
  let peak = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const sums = [0, 0, 0];
    const scale = (i || j ? 2 : 1) / (w * h);
    for (let y = 0; y < h; y++) {
      const cy = Math.cos(Math.PI * j * y / h);
      for (let x = 0; x < w; x++) {
        const basis = cy * cosX[i * w + x];
        const p = (y * w + x) * 3;
        for (let c = 0; c < 3; c++) sums[c] += basis * pixels[p + c];
      }
    }
    const factor = sums.map(v => v * scale);
    if (i || j) for (const v of factor) peak = Math.max(peak, Math.abs(v));
    factors.push(factor);
  }
  const max = Math.max(0, Math.min(82, Math.floor(peak * 166 - 0.5)));
  const [r, g, b] = factors.shift().map(srgb);
  let result = digits(nx - 1 + (ny - 1) * 9, 1) + digits(max, 1) + digits(r * 65536 + g * 256 + b, 4);
  for (const factor of factors) {
    let code = 0;
    for (const value of factor) {
      const v = value * 166 / (max + 1);
      code = 19 * code + Math.max(0, Math.min(18, Math.floor(Math.sign(v) * Math.sqrt(Math.abs(v)) * 9 + 9.5)));
    }
    result += digits(code, 2);
  }
  return result;
}

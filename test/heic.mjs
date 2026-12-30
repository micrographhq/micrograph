import { setTimeout as later } from 'node:timers';

// Builds small HEIC files whose "HEVC" is the samples themselves, and a stand-in for the browser's decoder that reads them.
const bytes = (...parts) => Uint8Array.from(parts.flatMap(part => typeof part === 'string' ? [...part].map(c => c.charCodeAt(0)) : typeof part === 'number' ? [part] : [...part]));
export const u16 = n => [n >> 8 & 255, n & 255];
export const u32 = n => [...u16(n >>> 16), ...u16(n & 65535)];
export const box = (type, ...parts) => {
  const body = bytes(...parts);
  return bytes(u32(body.length + 8), type, body);
};

/** Real decoder settings from x265 for 8-bit 4:2:0 samples, marked as full range BT.601, or as limited range with no matrix. */
export const CONFIGS = {
  full: 'AQQIAAAAn6gAAAAAWvAA/P34+AAADwOgAAEAF0ABDAH//wQIAAADAJ+oAAADAABaugJAoQABACtCAQEECAAAAwCfqAAAAwAAWqAEAgCAWW6kkyubgQEDAgAAAwACAAADADIQogABAAZEAcFxgxI=',
  limited: 'AQQIAAAAn6gAAAAAWvAA/P34+AAADwOgAAEAF0ABDAH//wQIAAADAJ+oAAADAABaugJAoQABAChCAQEECAAAAwCfqAAAAwAAWqAEAgCAWW6kkyuaAgAAAwACAAADADIQogABAAZEAcFxgxI=',
};
const config = name => Buffer.from(CONFIGS[name], 'base64');

export const irot = turns => box('irot', turns);
export const imir = axis => box('imir', axis);
export const icc = profile => box('colr', 'prof', profile);
export const nclx = (primaries, transfer, matrix, full) => box('colr', 'nclx', u16(primaries), u16(transfer), u16(matrix), full ? 128 : 0);
export const clap = (width, height, x = 0, y = 0) => box('clap', [width, 1, height, 1, x, 1, y, 1].flatMap(u32));

/** Tiles of 4:2:0 samples as one image. `extra` holds properties of the whole image, in order. */
export function heic({ width, height, tile, tiles, extra = [], settings = config('full'), type = 'hvc1', brand = 'heic', pieces = false }) {
  const columns = Math.ceil(width / tile), rows = Math.ceil(height / tile), alone = tiles.length === 1;
  const list = [box('ispe', u32(0), u32(tile), u32(tile)), box('hvcC', settings), box('ispe', u32(0), u32(width), u32(height)), ...extra];
  const own = extra.map((_, i) => 4 + i), grid = tiles.length + 1;
  const main = alone ? 1 : grid;
  const items = tiles.map((_, i) => i + 1);
  const uses = items.map(id => [id, alone ? [3, 2, ...own] : [1, 2]]);
  if (!alone) uses.push([grid, [3, ...own]]);
  const data = alone ? tiles : [...tiles, bytes(0, 0, rows - 1, columns - 1, u16(width), u16(height))];
  const entry = (id, kind) => box('infe', 2, 0, 0, 0, u16(id), u16(0), kind, 0);
  // `pieces` splits every item in two.
  const build = start => {
    let at = start;
    const places = data.flatMap((one, i) => {
      const from = at;
      at += one.length;
      const half = one.length >> 1;
      const parts = pieces ? [[from, half], [from + half, one.length - half]] : [[from, one.length]];
      return [...u16(i + 1), ...u16(0), ...u16(parts.length), ...parts.flatMap(([place, length]) => [...u32(place), ...u32(length)])];
    });
    return bytes(
      box('ftyp', brand, u32(0), 'mif1'),
      box('meta', u32(0), box('hdlr', u32(0), u32(0), 'pict', new Uint8Array(13)), box('pitm', u32(0), u16(main)),
        box('iinf', u32(0), u16(data.length), ...items.map(id => entry(id, type)), ...alone ? [] : [entry(grid, 'grid')]),
        ...alone ? [] : [box('iref', u32(0), box('dimg', u16(grid), u16(items.length), items.flatMap(u16)))],
        box('iprp', box('ipco', ...list), box('ipma', u32(0), u32(uses.length), uses.flatMap(([id, props]) => [...u16(id), props.length, ...props]))),
        box('iloc', u32(0), 0x44, 0, u16(data.length), places)),
      u32(8 + data.reduce((n, one) => n + one.length, 0)), 'mdat');
  };
  return bytes(build(build(0).length), ...data);
}

/** 4:2:0 samples of a tile, from what `at` gives for each pixel: brightness and two colours. */
export function samples(size, at) {
  const out = new Uint8Array(size * size * 1.5), half = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [l, u, v] = at(x, y);
    out[y * size + x] = l;
    if (x % 2 || y % 2) continue;
    out[size * size + y / 2 * half + x / 2] = u;
    out[size * size * 1.25 + y / 2 * half + x / 2] = v;
  }
  return out;
}

/** Puts a decoder in place for one test. `seen` collects the settings it gets. */
export function fakeDecoder(t, { format = 'NV12', supported = true, fail, drop = 0, shuffle = false } = {}) {
  const seen = [], open = { frames: 0 };
  globalThis.EncodedVideoChunk = class { constructor(init) { Object.assign(this, init); } };
  globalThis.VideoDecoder = class {
    static async isConfigSupported(settings) { return { supported, config: settings }; }
    state = 'unconfigured';
    decodeQueueSize = 0;
    #left = 0;
    held = [];
    constructor(callbacks) { this.callbacks = callbacks; }
    configure(settings) {
      seen.push(settings);
      this.state = 'configured';
    }
    decode({ timestamp, data }) {
      this.decodeQueueSize++;
      later(() => {
        this.decodeQueueSize--;
        this.ondequeue?.();
        if (fail) this.callbacks.error(new Error(fail));
        else if (shuffle) this.held.push({ timestamp, data });
        else if (this.#left++ >= drop) this.callbacks.output(this.#frame(timestamp, data));
      });
    }
    #frame(timestamp, data) {
      const size = Math.sqrt(data.length / 1.5), half = size / 2, stride = size + 16;
      open.frames++;
      return {
        timestamp, format, visibleRect: { x: 0, y: 0, width: size, height: size },
        allocationSize: () => stride * size * 2,
        async copyTo(out) {
          const cb = size * size, cr = cb * 1.25, start = stride * size;
          for (let y = 0; y < size; y++) out.set(data.subarray(y * size, (y + 1) * size), y * stride);
          for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
            const u = data[cb + y * half + x], v = data[cr + y * half + x];
            if (format === 'NV12') out.set([u, v], start + y * stride + x * 2);
            else {
              out[start + y * stride + x] = u;
              out[start + half * stride + y * stride + x] = v;
            }
          }
          return [{ offset: 0, stride }, { offset: start, stride }, ...format === 'NV12' ? [] : [{ offset: start + half * stride, stride }]];
        },
        close: () => { open.frames--; },
      };
    }
    async flush() {
      while (this.decodeQueueSize) await new Promise(done => later(done));
      for (const { timestamp, data } of this.held.reverse()) this.callbacks.output(this.#frame(timestamp, data));
      this.held = [];
    }
    close() { this.state = 'closed'; }
  };
  t.after(() => {
    delete globalThis.VideoDecoder;
    delete globalThis.EncodedVideoChunk;
  });
  return { seen, open };
}

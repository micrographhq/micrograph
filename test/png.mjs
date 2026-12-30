import { crc32, deflateSync } from 'node:zlib';

export const chunk = (name, data) => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  out.write(name, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
};

/**
 * Writes a PNG. `sample(x, y)` gives a pixel's samples, and `filter(y)` its row's filter. `before` and `after` are chunks
 * around the image data, which is cut every `cut` bytes.
 */
export const png = (width, height, color, depth, sample, { filter = () => 0, interlace = 0, deflate = {}, cut = Infinity, before = [], after = [] } = {}) => {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  const bpp = Math.max(1, channels * depth / 8);
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  const rows = [];
  for (const [x0, y0, dx, dy] of passes) {
    const w = Math.ceil((width - x0) / dx), h = Math.ceil((height - y0) / dy);
    if (w <= 0 || h <= 0) continue;
    let above = Buffer.alloc(Math.ceil(w * channels * depth / 8));
    for (let y = 0; y < h; y++) {
      const row = Buffer.alloc(above.length);
      for (let x = 0; x < w; x++) {
        sample(x0 + x * dx, y0 + y * dy).forEach((v, c) => {
          const at = (x * channels + c) * depth;
          if (depth === 16) row.writeUInt16BE(v, at / 8);
          else row[at >> 3] |= v << (8 - depth - (at & 7));
        });
      }
      const type = filter(y);
      const out = Buffer.alloc(row.length + 1);
      out[0] = type;
      for (let i = 0; i < row.length; i++) {
        const a = i < bpp ? 0 : row[i - bpp], b = above[i], c = i < bpp ? 0 : above[i - bpp];
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        out[i + 1] = row[i] - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      }
      rows.push(out);
      above = row;
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([depth, color, 0, 0, interlace], 8);
  const data = deflateSync(Buffer.concat(rows), deflate);
  const parts = [];
  for (let at = 0; at < data.length; at += cut) parts.push(chunk('IDAT', data.subarray(at, at + cut)));
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), ...before, ...parts, ...after, chunk('IEND', Buffer.alloc(0))]);
};

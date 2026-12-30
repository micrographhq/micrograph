// Writes an uncompressed PNG, the quickest file to hand the engine every pixel in.
const MOST = 65535;
const TABLES = Array.from({ length: 8 }, () => new Uint32Array(256));
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
  TABLES[0][i] = c;
}
for (let i = 0; i < 256; i++) for (let t = 1; t < 8; t++) TABLES[t][i] = TABLES[t - 1][i] >>> 8 ^ TABLES[0][TABLES[t - 1][i] & 255];
const [T0, T1, T2, T3, T4, T5, T6, T7] = TABLES;

function crc32(b, at, end) {
  let c = -1;
  for (; at + 8 <= end; at += 8) {
    c ^= b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24;
    c = T7[c & 255] ^ T6[c >>> 8 & 255] ^ T5[c >>> 16 & 255] ^ T4[c >>> 24] ^ T3[b[at + 4]] ^ T2[b[at + 5]] ^ T1[b[at + 6]] ^ T0[b[at + 7]];
  }
  for (; at < end; at++) c = c >>> 8 ^ T0[(c ^ b[at]) & 255];
  return ~c >>> 0;
}

/** The size of `n` bytes as zlib data in stored blocks. */
const storedSize = n => 6 + n + 5 * Math.ceil(n / MOST);
/** Where byte `n` of such data is, from its start. */
export const storedAt = n => 2 + n + 5 * (Math.floor(n / MOST) + 1);

/** Writes the headers of `length` stored bytes at `at`. */
function openStored(out, v, at, length) {
  out[at] = 0x78;
  out[at + 1] = 1;
  for (let i = 0; i < length; i += MOST) {
    const p = at + storedAt(i) - 5, n = Math.min(MOST, length - i);
    out[p] = i + n === length ? 1 : 0;
    v.setUint16(p + 1, n, true);
    v.setUint16(p + 3, n ^ MOST, true);
  }
}

/** Writes the checksum of `length` stored bytes at `at`, once they are in. */
function closeStored(out, v, at, length) {
  let a = 1, b = 0;
  for (let i = 0; i < length; i += MOST) {
    let p = at + storedAt(i);
    const end = p + Math.min(MOST, length - i);
    while (p < end) {
      // As many as fit before the sums could pass 32 bits.
      const stop = Math.min(end, p + 3800);
      for (; p < stop; p++) b += a += out[p];
      a %= 65521;
      b %= 65521;
    }
  }
  v.setUint32(at + storedSize(length) - 4, (b << 16 | a) >>> 0);
}

/** An RGB PNG with no image data, for the engine to take the size, orientation and profile from. */
export function emptyPng(width, height, orientation, profile) {
  const { out, close } = openPng(width, height, orientation, profile, 0);
  close();
  return out;
}

/**
 * An RGB PNG with its pixels still to come. Byte `n` of its rows, which each start with a zero, goes at
 * `start + storedAt(n)` in `out`. Then call `close`.
 */
export function openPng(width, height, orientation, profile, length = (width * 3 + 1) * height) {
  const chunks = [
    ['IHDR', 13], ...(profile ? [['iCCP', 5 + storedSize(profile.length)]] : []), ['eXIf', 26], ['IDAT', storedSize(length)], ['IEND', 0],
  ];
  const out = new Uint8Array(8 + chunks.reduce((n, [, size]) => n + 12 + size, 0)), v = new DataView(out.buffer), at = {};
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let next = 8;
  for (const [type, size] of chunks) {
    v.setUint32(next, size);
    for (let i = 0; i < 4; i++) out[next + 4 + i] = type.charCodeAt(i);
    at[type] = next + 8;
    next += 12 + size;
  }
  v.setUint32(at.IHDR, width);
  v.setUint32(at.IHDR + 4, height);
  out.set([8, 2], at.IHDR + 8);
  if (profile) {
    const from = at.iCCP + 5;
    out.set([73, 67, 67], at.iCCP);
    openStored(out, v, from, profile.length);
    for (let i = 0; i < profile.length; i += MOST) out.set(profile.subarray(i, i + MOST), from + storedAt(i));
    closeStored(out, v, from, profile.length);
  }
  // One big-endian entry: orientation.
  out.set([77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, orientation], at.eXIf);
  openStored(out, v, at.IDAT, length);
  return {
    out, start: at.IDAT,
    close() {
      closeStored(out, v, at.IDAT, length);
      for (const [type, size] of chunks) v.setUint32(at[type] + size, crc32(out, at[type] - 4, at[type] + size));
    },
  };
}

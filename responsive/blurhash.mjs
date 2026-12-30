import { decode83 } from './base83.mjs';

const SIDE = 16; // pixels, stretched by the browser
// A 24-bit BMP needs no compression or checksums. Its rows go from the bottom up, 48 bytes each.
const HEADER = [
  0x42, 0x4d, 54 + SIDE * SIDE * 3 & 255, 54 + SIDE * SIDE * 3 >> 8, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0,
  40, 0, 0, 0, SIDE, 0, 0, 0, SIDE, 0, 0, 0, 1, 0, 24, 0, ...new Array(24).fill(0),
];

/** Draws a BlurHash as a small image in a data: address, or null if it is malformed. Works in browsers and on servers. */
export function decodeBlurhash(blurhash) {
  const size = decode83(blurhash[0]);
  const nx = size % 9 + 1, ny = Math.floor(size / 9) + 1;
  if (blurhash.length !== 4 + 2 * nx * ny) return null;
  const peak = (decode83(blurhash[1]) + 1) / 166;
  const average = decode83(blurhash.slice(2, 6));
  const colors = [[average >> 16, average >> 8 & 255, average & 255].map(linear)];
  for (let i = 6; i < blurhash.length; i += 2) {
    const code = decode83(blurhash.slice(i, i + 2));
    colors.push([Math.floor(code / 361), Math.floor(code / 19) % 19, code % 19].map(v => {
      const part = (v - 9) / 9;
      return part * Math.abs(part) * peak;
    }));
  }

  const bytes = [...HEADER];
  for (let y = SIDE - 1; y >= 0; y--) for (let x = 0; x < SIDE; x++) for (const channel of [2, 1, 0]) {
    let value = 0;
    colors.forEach((color, i) => {
      value += color[channel] * Math.cos(Math.PI * (x + 0.5) * (i % nx) / SIDE) * Math.cos(Math.PI * (y + 0.5) * Math.floor(i / nx) / SIDE);
    });
    bytes.push(srgb(value));
  }
  return 'data:image/bmp;base64,' + btoa(String.fromCharCode(...bytes));
}

function linear(byte) {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function srgb(value) {
  const v = Math.max(0, Math.min(1, value));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
}

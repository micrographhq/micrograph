// What a HEVC stream says about itself, and how to get its samples back as they were stored.
import { malformed } from './container.mjs';

/** Reads bits from a NAL unit without its escape bytes. */
function reader(b) {
  let at = 0;
  const u = count => {
    let n = 0;
    while (count--) {
      if (at >= b.length * 8) throw malformed();
      n = n * 2 + (b[at >> 3] >> 7 - (at & 7) & 1);
      at++;
    }
    return n;
  };
  const ue = () => {
    let zeros = 0;
    while (!u(1)) if (++zeros > 32) throw malformed();
    return 2 ** zeros - 1 + u(zeros);
  };
  const skip = count => {
    at += count;
    if (at > b.length * 8) throw malformed();
  };
  return { u, ue, skip, at: () => at };
}

/** Drops the 3 that a NAL unit has after every two zeros, or puts it back where it is needed. */
function escapes(b, put) {
  const out = [];
  let zeros = 0;
  for (const n of b) {
    if (zeros > 1 && (put ? n < 4 : n === 3)) {
      zeros = 0;
      if (!put) continue;
      out.push(3);
    }
    out.push(n);
    zeros = n ? 0 : zeros + 1;
  }
  return Uint8Array.from(out);
}

/** Where the full-range flag is in a sequence parameter set, in bits, with its value and matrix. Nothing if it is not written. */
function signal(sps) {
  const { u, ue, skip, at } = reader(sps);
  skip(16 + 4);
  const layers = u(3);
  skip(1 + 96);
  const flags = Array.from({ length: layers }, () => [u(1), u(1)]);
  if (layers) skip(2 * (8 - layers));
  for (const [profile, level] of flags) skip(profile * 88 + level * 8);
  ue();
  if (ue() === 3) skip(1);
  ue(); ue();
  if (u(1)) { ue(); ue(); ue(); ue(); }
  ue(); ue();
  const poc = ue() + 4;
  for (let i = u(1) ? 0 : layers; i <= layers; i++) { ue(); ue(); ue(); }
  for (let i = 0; i < 6; i++) ue();
  // Scaling lists.
  if (u(1) && u(1)) {
    for (let size = 0; size < 4; size++) for (let m = 0; m < 6; m += size === 3 ? 3 : 1) {
      if (!u(1)) ue();
      else for (let n = Math.min(64, 1 << 4 + size * 2) + (size > 1 ? 1 : 0); n--;) ue();
    }
  }
  skip(2);
  if (u(1)) { skip(8); ue(); ue(); skip(1); }
  // Sets of reference pictures, which a still image has no use for.
  const counts = [];
  for (let i = 0, sets = ue(); i < sets; i++) {
    let n = 0;
    if (i && u(1)) {
      skip(1);
      ue();
      for (let j = 0; j <= counts[i - 1]; j++) if (u(1) || u(1)) n++;
    } else {
      n = ue() + ue();
      for (let j = 0; j < n; j++) { ue(); skip(1); }
    }
    counts.push(n);
  }
  if (u(1)) for (let n = ue(); n--;) skip(poc + 1);
  skip(2);
  if (!u(1)) return;
  if (u(1) && u(8) === 255) skip(32);
  if (u(1)) skip(1);
  if (!u(1)) return;
  skip(3);
  const place = at(), full = u(1) === 1;
  if (!u(1)) return { place, full };
  skip(16);
  return { place, full, matrix: u(8) };
}

/** The codec's name for WebCodecs, from the file's decoder settings. */
export function codecName(c) {
  // The compatibility flags go in backwards.
  let flags = 0;
  for (let i = 0; i < 32; i++) if (c[2 + (i >> 3)] >> 7 - (i & 7) & 1) flags |= 1 << i;
  const rest = [...c.subarray(6, 12)];
  while (rest.length && !rest.at(-1)) rest.pop();
  const profile = ['', 'A', 'B', 'C'][c[1] >> 6] + (c[1] & 31), tier = c[1] & 32 ? 'H' : 'L';
  return ['hvc1', profile, (flags >>> 0).toString(16), tier + c[12], ...rest.map(n => n.toString(16).toUpperCase())].join('.');
}

/** Whether samples are 8-bit with a quarter of the colour, the only kind read here. */
export const isPlain = c => c.length > 22 && (c[16] & 3) === 1 && !(c[17] & 7) && !(c[18] & 7);

/**
 * The stream's range and matrix, and decoder settings without the full-range flag. Decoders on a Mac squeeze samples
 * marked as full range into the limited one, which loses levels. Unmarked samples come out as they were stored.
 */
export function plainConfig(config) {
  const parts = [config.slice(0, 23)];
  let found, at = 23;
  for (let i = 0; i < config[22]; i++) {
    const type = config[at] & 63;
    let count = config[at + 1] << 8 | config[at + 2];
    parts.push(config.subarray(at, at + 3));
    at += 3;
    while (count--) {
      const length = config[at] << 8 | config[at + 1];
      let nal = config.subarray(at + 2, at + 2 + length);
      at += 2 + length;
      if (type === 33) {
        const raw = escapes(nal, false), s = signal(raw);
        found ??= s;
        if (s?.full) {
          raw[s.place >> 3] &= ~(128 >> (s.place & 7));
          nal = escapes(raw, true);
        }
      }
      parts.push(Uint8Array.of(nal.length >> 8, nal.length & 255), nal);
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return { config: out, full: found?.full, matrix: found?.matrix };
}

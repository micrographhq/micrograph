const LINEAR = 34892, CFA = 32803;
// How many broken starts of a JPEG to follow before giving up, so that no file can take for ever.
const TRIES = 100;
// More directories, or values in one of their entries, than any camera writes.
const MOST_DIRECTORIES = 100, MOST_VALUES = 65535;

const text = (b, at, length) => String.fromCharCode(...b.subarray(at, at + length));

/** The parts that matter here of a TIFF, the layout that most RAW files and all EXIF data have. Damaged parts are left out. */
function readTiff(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), little = b[0] === 73, found = { sensor: false, data: new Set(), orientation: undefined };
  if (b.length < 8) return found;
  const waiting = [v.getUint32(4, little)], seen = new Set();
  while (waiting.length && seen.size < MOST_DIRECTORIES) {
    const at = waiting.shift();
    if (!at || at + 2 > b.length || seen.has(at)) continue;
    seen.add(at);
    const tags = new Map(), end = at + 2 + v.getUint16(at, little) * 12;
    if (end > b.length) continue;
    for (let entry = at + 2; entry < end; entry += 12) {
      const size = { 3: 2, 4: 4, 13: 4 }[v.getUint16(entry + 2, little)], count = v.getUint32(entry + 4, little);
      if (!size || count > MOST_VALUES) continue;
      const from = size * count > 4 ? v.getUint32(entry + 8, little) : entry + 8;
      if (from + size * count > b.length) continue;
      tags.set(v.getUint16(entry, little), () => Array.from({ length: count }, (_, i) => size === 2 ? v.getUint16(from + i * 2, little) : v.getUint32(from + i * 4, little)));
    }
    const values = tag => tags.get(tag)?.() ?? [];
    if (seen.size === 1) [found.orientation] = values(0x112);
    const [kind] = values(0x106);
    if (kind === CFA || kind === LINEAR) found.sensor = true;
    // Sensor data, depth and masks can be stored as JPEG too.
    if (kind > 10) for (const place of [...values(0x111), ...values(0x144)]) found.data.add(place);
    waiting.push(...values(0x14a));
    if (end + 4 <= b.length) waiting.push(v.getUint32(end, little));
  }
  return found;
}

/** What kind of RAW file this is, with what its TIFF part says. Nothing if it is not one. */
function open(b) {
  if (!(b instanceof Uint8Array) || b.length < 16) return;
  const start = text(b, 0, 4);
  if (text(b, 0, 15) === 'FUJIFILMCCD-RAW' || text(b, 6, 8) === 'HEAPCCDR') return {};
  if (text(b, 4, 8) === 'ftypcrx ') {
    // Canon's CR3 is a film file with a TIFF near its start.
    const at = text(b, 0, 4096).indexOf('CMT1');
    return at < 0 ? {} : readTiff(b.subarray(at + 4));
  }
  // Olympus and Panasonic have their own version of the TIFF signature.
  if (['IIRO', 'IIRS', 'MMOR', 'IIU\0'].includes(start)) return readTiff(b);
  if (start !== 'II*\0' && start !== 'MM\0*') return;
  const tiff = readTiff(b);
  if (tiff.sensor || text(b, 8, 2) === 'CR') return tiff;
}

/** Whether these bytes are a camera's RAW file. An ordinary TIFF is not. */
export const isRaw = input => open(input) !== undefined;

/** The JPEG that starts at `start`: its end, size and kind. Nothing if it is broken or cut short. */
function readJpeg(b, start) {
  const jpeg = { start };
  let at = start + 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 255) return;
    const marker = b[at + 1];
    if (marker === 255) {
      at++;
      continue;
    }
    if (marker === 0xd9) return jpeg.width ? { ...jpeg, end: at + 2 } : undefined;
    if (marker < 0xc0 || marker >= 0xd0 && marker <= 0xd8) return;
    const next = at + 2 + (b[at + 2] << 8 | b[at + 3]);
    if (next > b.length) return;
    if (marker < 0xd0 && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      // Baseline and progressive, in 8 bits. The rest are for sensor data.
      jpeg.usable = marker <= 0xc2 && b[at + 4] === 8;
      jpeg.height = b[at + 5] << 8 | b[at + 6];
      jpeg.width = b[at + 7] << 8 | b[at + 8];
    } else if (marker === 0xe1 && text(b, at + 4, 4) === 'Exif') jpeg.orientation ??= readTiff(b.subarray(at + 10, next)).orientation;
    at = next;
    if (marker !== 0xda) continue;
    if (!jpeg.width) return;
    // Past the picture's data, where 0 or a restart number after 255 is not a marker.
    do at = b.indexOf(255, at) + 1; while (at && (b[at] === 0 || b[at] >= 0xd0 && b[at] <= 0xd7));
    if (!at--) return;
  }
  // The end marker can be the last two bytes of the file.
  if (jpeg.width && b[at] === 255 && b[at + 1] === 0xd9) return { ...jpeg, end: at + 2 };
}

/** The largest JPEG in the file that is a picture. */
function largest(b, data) {
  let best, area = 0, tries = TRIES;
  // A JPEG starts with 255, 216, 255. Looking at every third byte finds one of them.
  for (let i = 2; i < b.length; i += 3) {
    const n = b[i];
    if (n !== 255 && n !== 216) continue;
    const start = n === 216 ? i - 1 : b[i - 1] === 216 ? i - 2 : i;
    if (b[start] !== 255 || b[start + 1] !== 216 || b[start + 2] !== 255) continue;
    const jpeg = readJpeg(b, start);
    if (!jpeg) {
      if (!--tries) break;
      continue;
    }
    if (jpeg.usable && jpeg.width * jpeg.height > area && !data?.has(start)) {
      best = jpeg;
      area = jpeg.width * jpeg.height;
    }
    // On to the byte after it, past any smaller JPEG inside.
    i = jpeg.end - 1;
  }
  return best;
}

/** RAW bytes in, the largest JPEG that the camera put in the file out, with the file's orientation. */
export function rawToJpeg(input) {
  if (!(input instanceof Uint8Array)) throw new TypeError('expected Uint8Array');
  const raw = open(input);
  if (!raw) throw new Error('unsupported image');
  const jpeg = largest(input, raw.data);
  if (!jpeg) throw new Error('no JPEG in the RAW file');
  const { start, end } = jpeg, { orientation } = raw;
  // A copy, since a Buffer's own `slice` would share the whole file's memory.
  if (jpeg.orientation || !(orientation > 1 && orientation < 9)) return new Uint8Array(input.subarray(start, end));
  // After the JPEG's first two bytes, an EXIF segment with one entry.
  const exif = [255, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const out = new Uint8Array(end - start + exif.length);
  out.set([255, 216, ...exif]);
  out.set(input.subarray(start + 2, end), 2 + exif.length);
  return out;
}

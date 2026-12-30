// Reads the structure of a HEIC file: where its HEVC data is, and how the image is put together from it.
const BRANDS = ['heic', 'heix', 'heim', 'heis'];
export const unsupported = () => new Error('unsupported image');
export const malformed = () => new Error('malformed image');

const text = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The boxes in `b` from `at` to `end`, or only as far as the first of type `last`. */
function boxes(b, at, end, last) {
  const v = new DataView(b.buffer, b.byteOffset, b.length), out = [];
  while (at + 8 <= end) {
    let size = v.getUint32(at), head = 8;
    if (size === 1) {
      size = Number(v.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = end - at;
    if (size < head || at + size > end) throw malformed();
    out.push({ type: text(b, at + 4), at: at + head, end: at + size });
    if (out.at(-1).type === last) break;
    at += size;
  }
  return out;
}

/** Whether these bytes start as a HEIC file does. AVIF has the same container and is not one. */
export function isHeic(b) {
  if (!(b instanceof Uint8Array) || b.length < 16 || text(b, 4) !== 'ftyp') return false;
  const end = Math.min(new DataView(b.buffer, b.byteOffset).getUint32(0), b.length);
  // The brand, then its version, then the others the file is compatible with.
  for (let at = 8; at + 4 <= end; at += 4) if (at !== 12 && BRANDS.includes(text(b, at))) return true;
  return false;
}

/** Where each item's bytes are. */
function locations(b, v, box, wide) {
  const places = new Map(), version = b[box.iloc.at];
  let at = box.iloc.at + 4;
  const offsetSize = b[at] >> 4, lengthSize = b[at] & 15, baseSize = b[at + 1] >> 4, indexSize = version ? b[at + 1] & 15 : 0;
  if (!lengthSize) throw unsupported();
  const number = size => {
    if (![0, 4, 8].includes(size)) throw malformed();
    const n = size === 0 ? 0 : size === 4 ? v.getUint32(at) : Number(v.getBigUint64(at));
    at += size;
    return n;
  };
  const id = () => {
    const n = wide(at, version > 1);
    at += version > 1 ? 4 : 2;
    return n;
  };
  at += 2;
  for (let count = id(); count--;) {
    const item = id();
    const method = version ? v.getUint16(at) & 15 : 0;
    at += version ? 4 : 2;
    const base = number(baseSize) + (method === 1 ? box.idat.at : 0);
    let extents = v.getUint16(at);
    at += 2;
    const parts = [];
    while (extents--) {
      at += indexSize;
      const from = base + number(offsetSize);
      parts.push([from, number(lengthSize)]);
    }
    places.set(item, { parts, method });
  }
  return places;
}

/** The properties of each item, in the order they apply. */
function properties(b, v, box, wide) {
  const parts = boxes(b, box.iprp.at, box.iprp.end), props = new Map();
  const ipco = parts.find(part => part.type === 'ipco');
  const list = boxes(b, ipco.at, ipco.end);
  for (const ipma of parts.filter(part => part.type === 'ipma')) {
    const long = b[ipma.at] > 0, big = b[ipma.at + 3] & 1;
    let at = ipma.at + 8;
    for (let count = v.getUint32(ipma.at + 4); count--;) {
      const id = wide(at, long), own = [];
      at += long ? 4 : 2;
      for (let n = b[at++]; n--; at += big ? 2 : 1) {
        const property = list[(big ? v.getUint16(at) & 0x7fff : b[at] & 0x7f) - 1];
        if (property) own.push(property);
      }
      props.set(id, own);
    }
  }
  return props;
}

/** The part of a `width` x `height` image that a `clap` property keeps. */
function clean(v, at, width, height) {
  const ratio = i => v.getInt32(at + i * 8) / v.getInt32(at + i * 8 + 4);
  const w = Math.round(ratio(0)), h = Math.round(ratio(1));
  const left = Math.round((width - w) / 2 + ratio(2)), top = Math.round((height - h) / 2 + ratio(3));
  if (!(w > 0 && h > 0 && left >= 0 && top >= 0 && left + w <= width && top + h <= height)) throw malformed();
  return { left, top, width: w, height: h };
}

function read(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const wide = (at, long) => long ? v.getUint32(at) : v.getUint16(at);
  // Whatever comes after it is found by its place, so stray bytes at the end do no harm.
  const meta = boxes(b, 0, b.length, 'meta').find(part => part.type === 'meta');
  const box = Object.fromEntries(boxes(b, meta.at + 4, meta.end).map(part => [part.type, part]));
  const primary = wide(box.pitm.at + 4, b[box.pitm.at] > 0);

  const types = new Map();
  for (const entry of boxes(b, box.iinf.at + (b[box.iinf.at] ? 8 : 6), box.iinf.end)) {
    const long = b[entry.at] > 2;
    if (b[entry.at] > 1) types.set(wide(entry.at + 4, long), text(b, entry.at + (long ? 10 : 8)));
  }

  const places = locations(b, v, box, wide), props = properties(b, v, box, wide);
  let copied = 0;
  const data = id => {
    const { parts, method } = places.get(id);
    if (method > 1) throw unsupported();
    let length = 0;
    for (const [from, size] of parts) {
      if (from + size > b.length) throw malformed();
      length += size;
    }
    if (parts.length === 1) return b.subarray(parts[0][0], parts[0][0] + length);
    // Items made to share their bytes could otherwise fill the memory from a small file.
    if ((copied += length) > b.length) throw malformed();
    const out = new Uint8Array(length);
    let at = 0;
    for (const [from, size] of parts) {
      out.set(b.subarray(from, from + size), at);
      at += size;
    }
    return out;
  };
  const property = (id, type) => props.get(id).find(one => one.type === type);
  const size = id => {
    const { at } = property(id, 'ispe');
    return [v.getUint32(at + 4), v.getUint32(at + 8)];
  };

  let ids = [primary], columns = 1, rows = 1, [width, height] = size(primary);
  if (types.get(primary) === 'grid') {
    const grid = data(primary), g = new DataView(grid.buffer, grid.byteOffset, grid.length), long = grid[1] & 1;
    rows = grid[2] + 1;
    columns = grid[3] + 1;
    width = long ? g.getUint32(4) : g.getUint16(4);
    height = long ? g.getUint32(8) : g.getUint16(6);
    const wider = b[box.iref.at] > 0, step = wider ? 4 : 2;
    const from = boxes(b, box.iref.at + 4, box.iref.end).find(ref => ref.type === 'dimg' && wide(ref.at, wider) === primary);
    ids = Array.from({ length: v.getUint16(from.at + step) }, (_, i) => wide(from.at + step + 2 + i * step, wider));
    if (ids.length !== columns * rows) throw malformed();
  }
  if (ids.some(id => types.get(id) !== 'hvc1')) throw unsupported();

  // One decoder reads every tile, so they have to be alike.
  const [tileWidth, tileHeight] = size(ids[0]), settings = property(ids[0], 'hvcC');
  const config = b.subarray(settings.at, settings.end);
  for (const id of ids) {
    const [w, h] = size(id), other = property(id, 'hvcC');
    if (w !== tileWidth || h !== tileHeight) throw unsupported();
    if (other !== settings && (other.end - other.at !== config.length || config.some((n, i) => n !== b[other.at + i]))) throw unsupported();
  }
  if (!width || !height || columns * tileWidth < width || rows * tileHeight < height) throw malformed();

  let crop = { left: 0, top: 0, width, height }, turns = 0, mirrored = false;
  for (const { type, at } of props.get(primary)) {
    if (type === 'clap') {
      if (turns || mirrored) throw unsupported();
      crop = clean(v, at, width, height);
    } else if (type === 'irot') turns = turns + b[at] & 3;
    else if (type === 'imir') {
      // Mirroring turned pixels is the same as turning mirrored ones the other way. 0 swaps top and bottom, 1 left and right.
      turns = (b[at] & 1 ? 0 : 2) - turns & 3;
      mirrored = !mirrored;
    }
  }

  let profile, colour;
  for (const id of new Set([primary, ids[0]])) for (const { type, at, end } of props.get(id)) {
    if (type !== 'colr') continue;
    const kind = text(b, at);
    if (kind === 'prof' || kind === 'rICC') profile ??= b.subarray(at + 4, end);
    else if (kind === 'nclx') colour ??= { primaries: v.getUint16(at + 4), transfer: v.getUint16(at + 6), matrix: v.getUint16(at + 8), full: b[at + 10] > 127 };
  }
  return {
    columns, tileWidth, tileHeight, crop, profile, colour, config, tiles: ids.map(data),
    // By quarter turns anticlockwise, after any mirroring from left to right.
    orientation: (mirrored ? [2, 5, 4, 7] : [1, 8, 3, 6])[turns],
  };
}

/** The main image of a HEIC file. */
export function readHeic(b) {
  if (!isHeic(b)) throw unsupported();
  try {
    return read(b);
  } catch (error) {
    // A missing box, or one that ends too soon.
    throw error instanceof TypeError || error instanceof RangeError ? malformed() : error;
  }
}

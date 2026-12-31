// The server's side of the addresses that micrographProvider makes, for our own servers: @micrograph/cloudflare and @micrograph/server-node.
const POINTS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
const MAX_EDGE = 2000; // device pixels, to bound the work that one address can ask for
const clamp = (n, low, high) => Math.min(Math.max(n, low), high);

/** A relative image name whose path will not be normalized by a filesystem or HTTP client. */
export function validImageName(name) {
  return !/[\\\0]/.test(name) && name.split('/').every(part => part && part !== '.' && part !== '..');
}

/**
 * Reads ?size=800&dpr=2&quality=80&format=webp, or width and height with an optional fit in place of size, clamped
 * to what the servers allow. A crop also takes position, as a name or as x,y. Null for text that is not a number, for a
 * number that is not whole (dpr can be a fraction), for another format, fit or position, or for options that do not go
 * together. With `widths`, the size is rounded up to one of them. `auto` allows format=auto, for a caller that then chooses one.
 */
export function readOptions(query, { widths, auto = false } = {}) {
  const quality = query.get('format') === 'png' ? 80 : clamp(readNumber(query, 'quality', 80), 1, 100);
  const format = query.get('format') || 'jpeg';
  if (!Number.isInteger(quality) || !(['jpeg', 'webp', 'png'].includes(format) || (auto && format === 'auto'))) return null;
  const ratio = readNumber(query, 'dpr', 1);
  let box = readBox(query);
  if (!box || Number.isNaN(ratio)) return null;
  // Ratios are often fractional, such as 2.625. When an edge x dpr is too large, the ratio gives way.
  const longest = Math.max(box.size ?? 0, box.width ?? 0, box.height ?? 0);
  let dpr = Math.min(clamp(ratio, 1, 4), MAX_EDGE / longest);
  if (widths) [box, dpr] = [roundUp(box, dpr, widths), 1];
  if (box.size === undefined && (box.width === undefined || box.height === undefined)) {
    // The library would let the other side reach its own, higher limit.
    const free = Math.floor(MAX_EDGE / dpr);
    return { width: free, height: free, ...box, fit: 'inside', dpr, quality, format };
  }
  return { ...box, dpr, quality, format };
}

// A missing or blank value takes the default. NaN for text that is not a number.
function readNumber(query, name, missing) {
  const text = query.get(name)?.trim();
  return text ? Number(text) : missing;
}

function readBox(query) {
  const fit = query.get('fit') || undefined;
  if (fit !== undefined && fit !== 'cover' && fit !== 'inside') return null;
  const width = query.get('width'), height = query.get('height');
  const position = query.get('position') || undefined;
  if (position && (!(width && height) || fit === 'inside')) return null;
  if (!width && !height) {
    const size = clamp(readNumber(query, 'size', 800), 16, MAX_EDGE);
    return Number.isInteger(size) && fit !== 'cover' ? { size } : null;
  }
  if (query.get('size') || (fit === 'cover' && !(width && height))) return null;
  const box = {};
  for (const [name, text] of [['width', width], ['height', height]]) {
    if (!text) continue;
    const value = Number(text);
    if (!Number.isInteger(value)) return null;
    box[name] = clamp(value, 16, MAX_EDGE);
  }
  if (width && height) box.fit = fit ?? 'cover';
  if (position) {
    box.position = readPosition(position);
    if (!box.position) return null;
  }
  return box;
}

// A name becomes its point, as the engine reads it, so that both spellings share one cached result.
function readPosition(text) {
  if (text === 'smart') return text;
  const index = POINTS.indexOf(text);
  if (index >= 0) return [index % 3 / 2, Math.floor(index / 3) / 2];
  const point = /^[\d.]+,[\d.]+$/.test(text) ? text.split(',').map(Number) : [];
  return point.length && point.every(n => n >= 0 && n <= 1) ? point : null;
}

// A box keeps its shape: its width is rounded, and its height follows.
function roundUp({ size, width, height, ...box }, dpr, widths) {
  const next = (edge, allowed = widths) => allowed.find(w => w >= edge) ?? allowed.at(-1);
  if (size) return { size: next(size * dpr) };
  if (!height) return { width: next(width * dpr) };
  if (!width) return { height: next(height * dpr) };
  const ratio = height / width;
  const fitting = widths.filter(w => w * ratio <= MAX_EDGE);
  const rounded = fitting.length ? next(width * dpr, fitting) : Math.floor(MAX_EDGE / ratio);
  return { ...box, width: rounded, height: Math.max(1, Math.round(rounded * ratio)) };
}

/** `widths` in order and without repeats, for `readOptions`. */
export function checkWidths(widths) {
  if (!widths) return;
  widths = [...new Set(widths)].sort((a, b) => a - b);
  if (!widths.length || !widths.every(w => Number.isInteger(w) && w >= 16 && w <= MAX_EDGE)) {
    throw new RangeError(`widths must be whole numbers from 16 to ${MAX_EDGE}`);
  }
  return widths;
}

// Only if WebP is named, since browsers without it send */* too. A quality of 0 refuses it.
export function acceptsWebp(accept) {
  return (accept ?? '').toLowerCase().split(',').some(entry => {
    const [type, ...parameters] = entry.split(';').map(part => part.trim());
    return type === 'image/webp' && !parameters.some(parameter => /^q\s*=\s*0(\.0*)?$/.test(parameter));
  });
}

// Match the rounded device pixels passed to thumb_make. Only cover crops have a position.
export function variantKey({ size, width, height, dpr, fit = 'inside', position = [0.5, 0.5], quality, format }) {
  const key = new URLSearchParams({
    width: Math.round((width ?? size) * dpr),
    height: Math.round((height ?? size) * dpr),
    fit, quality, format,
  });
  if (fit === 'cover') key.set('position', position === 'smart' ? position : position.join(','));
  return key;
}

// Durations are seconds unless a suffix is supplied. Reject accidental fractions and zero.
export function lifetime(value) {
  if (typeof value === 'string') {
    const match = /^([1-9]\d*)([smhd])$/.exec(value);
    value = match && Number(match[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 })[match[2]];
  }
  if (!Number.isSafeInteger(value) || value <= 0 || value > Number.MAX_SAFE_INTEGER / 2) {
    throw new RangeError('Expected a positive lifetime in seconds or a duration such as 24h');
  }
  return value;
}

// Call only after signature verification. Legacy signatures have neither time field.
export function linkAllowed(query, required, maximum, revoked = 0) {
  if (!query.has('iat') && !query.has('exp')) return !required && !maximum && !revoked;
  const issued = query.getAll('iat'), expires = query.getAll('exp');
  if (issued.length !== 1 || expires.length !== 1) return false;
  const start = Number(issued[0]), end = Number(expires[0]);
  const now = Math.floor(Date.now() / 1000);
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    String(start) === issued[0] && String(end) === expires[0] &&
    start > revoked && start <= now && now < end && (!maximum || end - start <= maximum);
}

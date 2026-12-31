import { decode83 } from './base83.mjs';

/** Image addresses for `@micrograph/cloudflare`, or null for an address that is not under `endpoint`. */
export function micrographProvider({ endpoint = '/img' } = {}) {
  let end = endpoint.length;
  while (end > 0 && endpoint.charCodeAt(end - 1) === 47) end--;
  const base = endpoint.slice(0, end) + '/';
  return ({ src, version, crop, ...options }) => {
    let name = src;
    if (src.startsWith(base)) {
      // Already an address of this Worker, so its name is encoded and its old options are replaced, except its version.
      const [path, query] = src.slice(base.length).split('#')[0].split('?');
      name = path;
      version ??= new URLSearchParams(query).get('v');
      try {
        name = decodeURIComponent(name);
      } catch {
        return null;
      }
    } else if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(src)) {
      return null; // another site, or a data: or blob: address
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value !== undefined) query.set(key, value);
    if (crop) query.set('crop', [crop.left, crop.top, crop.width, crop.height].join(','));
    if (version || version === 0) query.set('v', version);
    return base + name.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/') + '?' + query;
  };
}

/** Shares settings between images. Every option has a default that suits a Worker on the same site. */
export function createMicrograph({
  endpoint,
  provider: defaultProvider = micrographProvider({ endpoint }),
  widths: only,
  quality: defaultQuality = 80,
  formats = ['webp', 'jpeg'],
  maxEdge = 2000,
  decodeBlurhash,
} = {}) {
  if (only && !(only.length && only.every(w => Number.isInteger(w) && w > 0))) throw new RangeError('widths must be whole numbers above 0');
  const widths = only ?? [400, 800, 1200, 1600];
  if (!formats.length) throw new RangeError('formats must name at least one format');
  if (formats.length > 1 && formats.includes('auto')) throw new RangeError("'auto' must be the only format");
  return { getImageProps };

  function getImageProps({
    src, alt, width, height, sizes, quality = defaultQuality, format = 'auto', fit, position,
    placeholder = 'blurhash', blurhash, version, loading, priority, unoptimized,
    provider = defaultProvider,
  }) {
    width = Math.round(width) || undefined; // templates and content systems often give text
    height = Math.round(height) || undefined;
    const isStatic = !!src && typeof src === 'object';
    const boxed = !!(width && height);
    const crops = boxed && fit !== 'inside';

    // One entry for each format, best first. The last is for the <img>.
    let outputs = [];
    if (src && !unoptimized) outputs = isStatic ? staticOutputs() : dynamicOutputs();
    const sources = outputs.map(({ format, images }) => ({
      type: 'image/' + format,
      srcset: images.map(image => image.src + ' ' + image.at).join(', '),
      sizes: images[0].at.endsWith('w') ? imageSizes() : undefined,
    }));
    const fallback = sources.pop();

    const style = {};
    // The server crops dynamic images. For the others, the browser does it.
    if (boxed && (isStatic || !fallback || !crops)) {
      style.objectFit = crops ? 'cover' : 'contain';
      if (crops && position && position !== 'smart') {
        style.objectPosition = typeof position === 'string' ? position.replace('-', ' ') : position.map(n => n * 100 + '%').join(' ');
      }
    }
    addPlaceholder(style);

    return {
      sources,
      img: clean({
        alt,
        width: isStatic ? width ?? (height ? Math.round(height * src.width / src.height) : src.width) : width,
        height: isStatic ? height ?? (width ? Math.round(width * src.height / src.width) : src.height) : height,
        loading: loading ?? (priority ? 'eager' : 'lazy'),
        decoding: 'async',
        fetchpriority: priority ? 'high' : undefined,
        style,
        // Last, because a browser can start loading as soon as it is given one of these.
        sizes: fallback?.sizes,
        srcset: fallback?.srcset,
        src: fallback ? outputs.at(-1).images.at(-1).src : (isStatic ? src.src : src) || undefined,
      }),
    };

    function staticOutputs() {
      const available = Object.keys(src.sources);
      return (available.includes(format) ? [format] : available).map(format => ({
        format,
        images: src.sources[format].map(image => ({ src: image.src, at: image.width + 'w' })),
      }));
    }

    function dynamicOutputs() {
      // An image shown at a known width needs that and twice as many pixels, for dense screens. The widths rarely include
      // exactly that, so the next one up is offered too.
      let wanted = widths;
      if (width) {
        const enough = Math.min(...widths.filter(w => w >= width * 2)); // Infinity if none is
        wanted = sizes && widths.some(w => w <= width * 2) ? widths.filter(w => w <= enough) : [width, width * 2];
      }
      const ratio = boxed ? height / width : 0;
      const limit = Math.floor(ratio > 1 ? maxEdge / ratio : maxEdge);
      const byHeight = height && !width;
      if (byHeight) wanted = [height, height * 2];
      // Configured widths are the only ones asked for, as in the Worker: the next one up whose crop is not too high. Keep
      // this the same as roundUp in address.mjs. A test compares the two.
      const allowed = only?.filter(w => w * ratio <= maxEdge).sort((a, b) => a - b);
      const round = edge => {
        if (!allowed) return Math.min(edge, limit);
        return allowed.length ? allowed.find(w => w >= edge) ?? allowed.at(-1) : limit;
      };
      const edges = [...new Set(wanted.map(round))].sort((a, b) => a - b);

      const outputs = (format === 'auto' ? formats : [format]).map(format => ({
        format,
        images: edges.map(edge => ({
          src: provider({
            src,
            width: byHeight ? undefined : edge,
            height: byHeight ? edge : boxed ? Math.max(1, Math.round(edge * ratio)) : undefined,
            fit: boxed ? fit : undefined,
            position: crops ? position : undefined,
            quality: format === 'png' ? undefined : quality,
            format,
            version,
          }),
          // With only a height, the width is unknown, so the browser chooses by screen density.
          at: byHeight ? edge / (allowed ? height : edges[0]) + 'x' : edge + 'w',
        })),
      }));
      // A provider that can't serve an image leaves it as it is.
      return outputs.some(output => output.images.some(image => !image.src)) ? [] : outputs;
    }

    function imageSizes() {
      if (sizes) return sizes;
      if (!isStatic) return width ? width + 'px' : '100vw';
      if (!width && !height) return `(max-width: ${src.width}px) 100vw, ${src.width}px`;
      // The whole image is behind a crop, so it can be drawn wider than its box.
      const across = height ? height * src.width / src.height : width;
      return Math.round(!width ? across : crops ? Math.max(width, across) : Math.min(width, across)) + 'px';
    }

    function addPlaceholder(style) {
      if (placeholder === 'none') return;
      if (placeholder !== 'blurhash') {
        style.backgroundColor = placeholder;
        return;
      }
      const hash = blurhash ?? (isStatic ? src.blurhash : undefined);
      // It would show around an image that does not fill its box.
      if (!hash || (boxed && !crops)) return;
      const blurred = decodeBlurhash?.(hash);
      if (blurred) {
        style.backgroundImage = `url("${blurred}")`;
        style.backgroundSize = '100% 100%';
      } else {
        style.backgroundColor = averageColor(hash);
      }
    }
  }
}

/** Attributes for an <img>, and for the <source> elements before it in a <picture>. */
export const { getImageProps } = /* @__PURE__ */ createMicrograph();

/** The average colour in a BlurHash, as #rrggbb. */
function averageColor(blurhash) {
  return '#' + decode83(blurhash.slice(2, 6)).toString(16).padStart(6, '0');
}

function clean(props) {
  return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));
}

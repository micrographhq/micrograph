import { createReadStream } from 'node:fs';
export { cleanCache } from './images.mjs';
import { basename, extname, join, resolve } from 'node:path';
import { cropPoint } from '@micrograph/core/internal';
import { createImages, EXTENSIONS } from './images.mjs';

const DEV_PATH = '@micrograph/';

/** Turns `import hero from './hero.jpg?micrograph'` into responsive copies of the image. */
export default function micrograph({ cacheDir, report = true, ...options } = {}) {
  const defaults = readOptions({ widths: [400, 800, 1200, 1600], quality: 80, formats: ['webp', 'jpeg'], placeholder: 'blurhash', ...options });
  let config, directory, prepare, started;
  const builds = new Map();

  return {
    name: 'micrograph',
    enforce: 'pre', // before Vite's own handling of image files

    configResolved(resolved) {
      config = resolved;
      directory = cacheDir ? resolve(config.root, cacheDir) : join(config.cacheDir, 'micrograph');
      prepare = createImages(directory);
    },

    buildStart() {
      builds.clear();
      started = performance.now();
    },

    buildEnd(error) {
      if (error || !builds.size) return;
      let generated = 0, hits = 0, input = 0, output = 0;
      for (const row of builds.values()) {
        if (row.hit) hits += row.count;
        else generated += row.count;
        input += row.input;
        output += row.output;
      }
      const elapsed = Math.round(performance.now() - started);
      config.logger.info('[micrograph] ' + builds.size + (builds.size === 1 ? ' image set, ' : ' image sets, ') + generated + ' generated files, ' +
        hits + ' cached files, ' + input + ' input bytes, ' + output + ' output bytes, ' + elapsed + ' ms build phase');
    },

    async load(id) {
      const at = id.indexOf('?');
      if (at < 0) return;
      const file = id.slice(0, at), query = new URLSearchParams(id.slice(at));
      if (!query.has('micrograph')) return;
      this.addWatchFile(file);

      let image;
      try {
        image = await prepare(file, readOptions({ ...defaults, ...readQuery(query) }));
      } catch (error) {
        this.error(`Can't prepare ${id}: ${error.message}`);
      }
      const { key, width, height, blurhash } = image;
      const address = config.command === 'serve' ? devAddress : buildAddress.bind(this);
      if (report && config.command === 'build' && !builds.has(key)) {
        builds.set(key, {
          hit: image.hit, count: image.files.size, input: image.inputBytes,
          output: [...image.files.values()].reduce((sum, bytes) => sum + bytes.length, 0),
        });
      }
      const sources = {};
      for (const [format, copies] of Object.entries(image.sources)) {
        sources[format] = await Promise.all(copies.map(async ({ name, width }) => ({ src: await address(name), width })));
      }
      const src = Object.values(sources)[0].at(-1).src;
      return {
        code: `export default ${JSON.stringify({ src, width, height, sources, blurhash })}`,
        map: null,
        moduleSideEffects: false,
        moduleType: 'js', // Rolldown would go by the file's extension
      };

      function devAddress(name) {
        return `${config.server.origin ?? ''}${config.base}${DEV_PATH}${key}/${name}`;
      }
      async function buildAddress(name) {
        const [width, extension] = name.split('.');
        const reference = this.emitFile({
          type: 'asset',
          // Spaces and commas separate the entries of a srcset.
          name: `${basename(file, extname(file)).replace(/[\s,]+/g, '-')}-${width}.${extension}`,
          source: image.files.get(name),
        });
        return `__VITE_ASSET__${reference}__`; // Vite replaces it, following `base` and `renderBuiltUrl`
      }
    },

    configureServer(server) {
      const types = Object.fromEntries(Object.entries(EXTENSIONS).map(([format, extension]) => [extension, 'image/' + format]));
      server.middlewares.use((request, response, next) => {
        const path = request.url.split('?')[0];
        if (!path.startsWith(config.base + DEV_PATH)) return next();
        const [, name, extension] = path.slice((config.base + DEV_PATH).length).match(/^([\da-f]{32}\/\d+\.(webp|jpg|png))$/) ?? [];
        if (!name) return next();
        createReadStream(join(directory, name))
          .on('open', () => response.writeHead(200, { 'content-type': types[extension], 'cache-control': 'max-age=31536000, immutable' }))
          .on('error', () => response.writeHead(404).end())
          .pipe(response);
      });
    },
  };
}

function readQuery(query) {
  const options = {};
  const list = value => value.split(',');
  for (const [name, read] of Object.entries({
    widths: value => list(value).map(Number),
    quality: Number,
    formats: list,
    placeholder: String,
    aspect(value) {
      const [across, down = 1] = value.split(/[:/]/).map(Number);
      return across / down;
    },
    position: value => value.includes(',') ? list(value).map(Number) : value,
  })) if (query.has(name)) options[name] = read(query.get(name));
  return options;
}

/** Checks options, and puts them in one order for the cache's key. */
function readOptions({ widths, quality, formats, placeholder, aspect, position }) {
  const whole = (n, high) => Number.isInteger(n) && n >= 1 && n <= high;
  const check = (valid, message) => {
    if (!valid) throw new RangeError(message);
  };
  check(Array.isArray(widths) && widths.length && widths.every(w => whole(w, 4096)), 'widths must be whole numbers from 1 to 4096');
  check(whole(quality, 100), 'quality must be a whole number from 1 to 100');
  check(Array.isArray(formats) && formats.length && formats.every(f => Object.hasOwn(EXTENSIONS, f)), "formats must be 'webp', 'jpeg' or 'png'");
  check(['blurhash', 'source-blurhash', 'none'].includes(placeholder), "placeholder must be 'blurhash', 'source-blurhash' or 'none'");
  check(aspect === undefined || (Number.isFinite(aspect) && aspect > 0), 'aspect must be a shape such as 16:9');
  check(position === undefined || aspect !== undefined, 'position needs aspect');
  check(position === undefined || position === 'smart' || cropPoint(position), "position must be 'smart', 'center', an edge, a corner, or x,y from 0 to 1");
  return { widths: [...new Set(widths)].sort((a, b) => a - b), quality, formats: [...new Set(formats)], placeholder, aspect, position };
}
